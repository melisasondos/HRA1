import crypto from 'crypto';
import { checkpointDatabase, executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import type { BiApiTokenSummary } from '../types.ts';

interface BiApiTokenRow {
  [key: string]: unknown;
  id: string;
  name: string;
  token_prefix: string;
  token_hash: string;
  created_by: string;
  is_active: boolean;
  created_at: string | Date;
  last_used_at: string | Date | null;
  revoked_at: string | Date | null;
}

export interface VerifiedBiTokenContext {
  id: string;
  name: string;
  tokenPrefix: string;
  createdBy: string;
}

function hashStaticBiToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function toIsoStringOrNull(val: string | Date | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
}

function mapRowToSummary(row: BiApiTokenRow): BiApiTokenSummary {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    createdBy: row.created_by,
    isActive: Boolean(row.is_active),
    createdAt: toIsoStringOrNull(row.created_at) ?? new Date().toISOString(),
    lastUsedAt: toIsoStringOrNull(row.last_used_at),
    revokedAt: toIsoStringOrNull(row.revoked_at),
  };
}

export async function listBiApiTokens(): Promise<BiApiTokenSummary[]> {
  await initLocalPostgresDatabase();
  const rows = await executeSql<BiApiTokenRow>(`
    SELECT
      id,
      name,
      token_prefix,
      created_by,
      is_active,
      created_at,
      last_used_at,
      revoked_at
    FROM bi_api_tokens
    ORDER BY is_active DESC, created_at DESC;
  `);
  return rows.map(mapRowToSummary);
}

export async function createBiApiToken(input: {
  name: string;
  createdBy: string;
}): Promise<{ token: string; record: BiApiTokenSummary }> {
  await initLocalPostgresDatabase();

  const cleanName = input.name.trim();
  if (!cleanName || cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('نام توکن باید بین ۲ تا ۱۰۰ کاراکتر باشد.');
  }

  const randomPart = crypto
    .randomBytes(32)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const plaintextToken = `pbi_${randomPart}`;
  const tokenPrefix = `${plaintextToken.slice(0, 12)}...`;
  const tokenHash = hashStaticBiToken(plaintextToken);
  const id = `BI-TOK-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  const rows = await executeSql<BiApiTokenRow>(
    `
    INSERT INTO bi_api_tokens (id, name, token_prefix, token_hash, created_by, is_active)
    VALUES ($1, $2, $3, $4, $5, TRUE)
    RETURNING
      id,
      name,
      token_prefix,
      token_hash,
      created_by,
      is_active,
      created_at,
      last_used_at,
      revoked_at;
    `,
    [id, cleanName, tokenPrefix, tokenHash, input.createdBy]
  );

  await checkpointDatabase();

  return {
    token: plaintextToken,
    record: mapRowToSummary(rows[0]),
  };
}

export async function revokeBiApiToken(tokenId: string): Promise<BiApiTokenSummary | null> {
  await initLocalPostgresDatabase();
  const cleanId = tokenId.trim();
  if (!cleanId) return null;

  const rows = await executeSql<BiApiTokenRow>(
    `
    UPDATE bi_api_tokens
    SET
      is_active = FALSE,
      revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
    WHERE id = $1
    RETURNING
      id,
      name,
      token_prefix,
      token_hash,
      created_by,
      is_active,
      created_at,
      last_used_at,
      revoked_at;
    `,
    [cleanId]
  );

  if (rows.length === 0) return null;
  await checkpointDatabase();
  return mapRowToSummary(rows[0]);
}

export async function verifyBiApiToken(rawToken: string): Promise<VerifiedBiTokenContext | null> {
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith('pbi_') || trimmed.length < 24 || trimmed.length > 200) {
    return null;
  }

  await initLocalPostgresDatabase();
  const candidateHash = hashStaticBiToken(trimmed);
  const rows = await executeSql<BiApiTokenRow>(
    `
    SELECT id, name, token_prefix, token_hash, created_by, is_active
    FROM bi_api_tokens
    WHERE token_hash = $1 AND is_active = TRUE
    LIMIT 1;
    `,
    [candidateHash]
  );

  if (rows.length === 0) return null;
  const row = rows[0];
  const expectedBuf = Buffer.from(row.token_hash, 'utf8');
  const providedBuf = Buffer.from(candidateHash, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) return null;

  await executeSql(
    `UPDATE bi_api_tokens SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1;`,
    [row.id]
  );

  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    createdBy: row.created_by,
  };
}
