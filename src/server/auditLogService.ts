import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { executeSql } from '../db/index.ts';
import type { AuthenticatedRequest } from './authMiddleware.ts';

const SENSITIVE_KEY_REGEX =
  /password|passwd|pwd|passwordhash|password_hash|token|tokenhash|token_hash|secret|authorization|cookie|credential|session/i;

export interface AuditActor {
  userId?: number | null;
  username?: string | null;
  roleKey?: string | null;
}

export interface AuditEventInput {
  entity: string;
  entityId: string;
  action: string;
  fieldName?: string | null;
  actor?: AuditActor | null;
  actorRole?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  reason?: string | null;
  origin?: 'human' | 'llm' | 'system';
  batchId?: string | null;
}

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('scrypt$') || value.startsWith('$2b$') || value.startsWith('$2a$') || value.startsWith('pbi_')) {
      return '[REDACTED]';
    }
    return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => redactSensitiveValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_REGEX.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactSensitiveValue(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function buildAuditBatchId(prefix = 'op'): string {
  const rand = crypto.randomBytes(4).toString('hex');
  return `${prefix}-${Date.now()}-${rand}`;
}

export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  const actorUserId =
    typeof input.actor?.userId === 'number' && Number.isInteger(input.actor.userId)
      ? input.actor.userId
      : null;
  const actorUsername = input.actor?.username ? String(input.actor.username).slice(0, 120) : null;
  const actorRole = String(input.actor?.roleKey || input.actorRole || 'system').slice(0, 120);

  const safeBefore =
    input.beforeJson === undefined || input.beforeJson === null
      ? null
      : JSON.stringify(redactSensitiveValue(input.beforeJson));
  const safeAfter =
    input.afterJson === undefined || input.afterJson === null
      ? null
      : JSON.stringify(redactSensitiveValue(input.afterJson));

  try {
    await executeSql(
      `
      INSERT INTO audit_log (
        entity,
        entity_id,
        action,
        field_name,
        actor_role,
        actor_user_id,
        actor_username,
        before_json,
        after_json,
        reason,
        origin,
        batch_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12);
      `,
      [
        String(input.entity || 'system').slice(0, 120),
        String(input.entityId || '-').slice(0, 200),
        String(input.action || 'unknown').slice(0, 120),
        input.fieldName ? String(input.fieldName).slice(0, 120) : null,
        actorRole,
        actorUserId,
        actorUsername,
        safeBefore,
        safeAfter,
        input.reason ? String(input.reason).slice(0, 500) : null,
        input.origin || 'human',
        input.batchId ? String(input.batchId).slice(0, 120) : null,
      ]
    );
  } catch (err) {
    console.warn('[AuditLog Warning] Failed to record audit event:', err instanceof Error ? err.message : err);
  }
}

export interface AuditLogQueryFilters {
  actorUsername?: string;
  actorRole?: string;
  action?: string;
  entity?: string;
  entityId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export async function queryAuditLogs(filters: AuditLogQueryFilters = {}) {
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.actorUsername && filters.actorUsername.trim()) {
    params.push(`%${filters.actorUsername.trim().toLowerCase()}%`);
    where.push(`LOWER(COALESCE(actor_username, actor_role, '')) LIKE $${params.length}`);
  }
  if (filters.actorRole && filters.actorRole.trim()) {
    params.push(filters.actorRole.trim());
    where.push(`actor_role = $${params.length}`);
  }
  if (filters.action && filters.action.trim()) {
    params.push(`%${filters.action.trim().toLowerCase()}%`);
    where.push(`LOWER(action) LIKE $${params.length}`);
  }
  if (filters.entity && filters.entity.trim()) {
    params.push(filters.entity.trim());
    where.push(`entity = $${params.length}`);
  }
  if (filters.entityId && filters.entityId.trim()) {
    params.push(filters.entityId.trim());
    where.push(`entity_id = $${params.length}`);
  }
  if (filters.dateFrom && filters.dateFrom.trim()) {
    params.push(filters.dateFrom.trim());
    where.push(`created_at >= $${params.length}::timestamptz`);
  }
  if (filters.dateTo && filters.dateTo.trim()) {
    params.push(filters.dateTo.trim());
    where.push(`created_at <= $${params.length}::timestamptz`);
  }
  if (filters.search && filters.search.trim()) {
    params.push(`%${filters.search.trim().toLowerCase()}%`);
    const idx = params.length;
    where.push(
      `(LOWER(entity) LIKE $${idx} OR LOWER(entity_id) LIKE $${idx} OR LOWER(action) LIKE $${idx} OR LOWER(COALESCE(actor_username, '')) LIKE $${idx} OR LOWER(COALESCE(reason, '')) LIKE $${idx})`
    );
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(500, Number(filters.limit || 100)));
  const offset = Math.max(0, Number(filters.offset || 0));

  const countRows = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM audit_log ${whereSql};`,
    params
  );
  const total = Number(countRows[0]?.cnt ?? 0);

  params.push(limit);
  const limitIdx = params.length;
  params.push(offset);
  const offsetIdx = params.length;

  const rows = await executeSql<{
    id: number;
    entity: string;
    entity_id: string;
    action: string;
    field_name: string | null;
    actor_role: string;
    actor_user_id: number | null;
    actor_username: string | null;
    before_json: Record<string, unknown> | null;
    after_json: Record<string, unknown> | null;
    reason: string | null;
    origin: string;
    batch_id: string | null;
    created_at: string | Date;
  }>(
    `
    SELECT
      id, entity, entity_id, action, field_name,
      actor_role, actor_user_id, actor_username,
      before_json, after_json, reason, origin, batch_id, created_at
    FROM audit_log
    ${whereSql}
    ORDER BY id DESC
    LIMIT $${limitIdx} OFFSET $${offsetIdx};
    `,
    params
  );

  return {
    total,
    limit,
    offset,
    logs: rows.map((r) => ({
      id: r.id,
      entity: r.entity,
      entityId: r.entity_id,
      action: r.action,
      fieldName: r.field_name,
      actorRole: r.actor_role,
      actorUserId: r.actor_user_id,
      actorUsername: r.actor_username,
      beforeJson: r.before_json ? (redactSensitiveValue(r.before_json) as Record<string, unknown>) : null,
      afterJson: r.after_json ? (redactSensitiveValue(r.after_json) as Record<string, unknown>) : null,
      reason: r.reason,
      origin: r.origin,
      batchId: r.batch_id,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    })),
  };
}

function inferEntityFromApiPath(reqPath: string): { entity: string; entityId: string } {
  const clean = reqPath.replace(/^\/api\//, '').split('?')[0];
  const segments = clean.split('/').filter(Boolean);
  const entity = segments.slice(0, 2).join('/') || 'api';
  const idCandidate =
    segments.find((s, i) => i >= 1 && /^[A-Za-z0-9_.:-]{2,}$/.test(s) && !['import', 'rollback', 'revoke', 'activate', 'deactivate', 'reset-password', 'bulk-approve', 'preview', 'commit', 'extract-single', 'resolve-target', 'suggestions', 'rank', 'transition', 'residual-risk', 'ai-recommend', 'ask', 'ask-stream', 'feedback', 'settings', 'permissions'].includes(s)) ||
    '-';
  return { entity, entityId: idCandidate };
}

const SKIP_AUTO_MUTATION_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/change-password',
  '/api/auth/bootstrap-admin',
  '/api/rag/ask',
  '/api/rag/ask-stream',
  '/api/ai/analyze',
]);

/**
 * Central middleware that logs every successful POST/PUT/PATCH/DELETE data mutation
 * with actor_user_id, actor_username, role, route, entity, entity_id, timestamp, and batch_id.
 * Sensitive fields (passwords, tokens, hashes, secrets) are strictly redacted.
 */
export function centralMutationAuditMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const method = req.method.toUpperCase();
  if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
    next();
    return;
  }

  const fullPath = `${req.baseUrl || ''}${req.path || ''}`.split('?')[0];
  if (SKIP_AUTO_MUTATION_PATHS.has(fullPath)) {
    next();
    return;
  }

  // Skip dedicated user/role/bi-token/settings endpoints that already log explicit semantic audit events
  if (
    fullPath.startsWith('/api/users') ||
    fullPath.startsWith('/api/roles') ||
    fullPath.startsWith('/api/admin/bi-tokens') ||
    fullPath === '/api/system/settings'
  ) {
    next();
    return;
  }

  const batchId = buildAuditBatchId('http');

  res.on('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;

    const authReq = req as AuthenticatedRequest;
    const authCtx = authReq.authContext;
    const { entity, entityId } = inferEntityFromApiPath(fullPath);

    // Summarize payload keys safely without copying large blobs or sensitive secrets
    const bodyKeys =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? Object.keys(req.body as Record<string, unknown>).filter((k) => !SENSITIVE_KEY_REGEX.test(k)).slice(0, 20)
        : [];

    void recordAuditEvent({
      entity,
      entityId: String(req.params?.id || req.params?.key || req.params?.tableType || entityId || '-'),
      action: `${method.toLowerCase()}:${fullPath}`,
      actor: {
        userId: authCtx?.userId ?? null,
        username: authCtx?.username ?? null,
        roleKey: authCtx?.roleKey ?? 'anonymous',
      },
      afterJson: {
        method,
        path: fullPath,
        statusCode: res.statusCode,
        changedFields: bodyKeys,
      },
      origin: 'human',
      batchId,
    });
  });

  next();
}
