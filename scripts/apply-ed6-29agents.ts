import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { APP_ROOT_DIR, closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';

export const ED6_29AGENTS_BATCH_ID = 'ed6-29agents-20270101';
export const DEFAULT_CSV_PATH = path.resolve(
  APP_ROOT_DIR,
  'public/assets/aistudio/OEL-ed6-29-multilimit-agents_c90f6dc8.csv'
);
export const SOURCE_REF_ED6 = 'کتابچه ویرایش ۶ ۱۴۰۵';
export const SOURCE_LABEL_ED6 = 'وزارت بهداشت - ویرایش ششم (۱۴۰۵)';
export const VERIFIED_NOTE_BASE = 'مقدار از متن کتابچه ویرایش ششم؛ بر اساس اعلام کارشناس HRA';
export const DRAFT_NOTE_BASE = 'حد طبق بخش ویژه کتابچه؛ نیازمند خوانش صفحه';
export const ASSUMPTION_NOTE = 'فرض، نیازمند تأیید کارشناس';
export const QUARANTINE_SOURCE_LABEL = 'ثبت‌شده در شناسنامه، مبنا نیست';
export const RISK_PENDING_MEASUREMENT_LABEL = 'در انتظار مواجهه اندازه‌گیری';

export const CATEGORY_C_AGENT_IDS = new Set([
  'phys_heat',
  'phys_light',
  'chem_h2so4',
  'chem_naoh',
  'chem_hcl',
  'chem_dust',
  'chem_nh3',
  'chem_butadiene',
  'chem_cl2',
  'chem_styrene',
  'chem_hexane',
  'chem_morpholine',
  'chem_cyclohexylamine',
  'chem_pentane',
  'chem_fe',
  'chem_zn',
]);

export const ASSUMPTION_AGENT_IDS = new Set(['chem_fe', 'chem_zn']);

export interface ParsedCsvAgentRow {
  category: string;
  agentId: string;
  agentNameFa: string;
  queueRows: number;
  profileSamples: string;
  twaRaw: string;
  stelCeilingRaw: string;
  unitRaw: string;
  casRaw: string;
  suggestedStatus: 'verified' | 'draft';
  noteRaw: string;
  twa8hValue: number | null;
  twa8hUnit: string | null;
  stelValue: number | null;
  stelUnit: string | null;
  ceilingValue: number | null;
  ceilingUnit: string | null;
  particulateFraction: 'total' | 'respirable' | 'inhalable' | 'thoracic' | null;
  skin: boolean;
  notations: string | null;
  cas: string | null;
  limitSummaryLabel: string;
  extraNotes: string[];
}

export interface AgentChangeRecord {
  agentId: string;
  agentNameFa: string;
  action: 'inserted' | 'promoted' | 'updated' | 'draft_inserted' | 'draft_updated' | 'unchanged';
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}

export interface ApplyEd629AgentsReport {
  batchId: string;
  csvPath: string;
  oelBeforeByStatus: Record<string, number>;
  oelAfterByStatus: Record<string, number>;
  agentChanges: AgentChangeRecord[];
  multiLimitBeforeByStatus: Record<string, number>;
  multiLimitAfterByStatus: Record<string, number>;
  resolvedByAgent: Array<{ agentId: string; agentNameFa: string; count: number; limitSummary: string }>;
  openDraftByAgent: Array<{ agentId: string; agentNameFa: string; count: number; reason: string }>;
  aliasesRegistered: Array<{ rawName: string; rawNameNorm: string; agentId: string; isAssumption: boolean; note: string | null }>;
  aliasesAlreadyPresent: number;
  rawVariantsByAgent: Record<string, string[]>;
  riskFactorRowsFlagged: number;
  auditEntriesCreated: number;
}

const AUDIT_CHUNK_SIZE = 25;

function chunkArray<T>(items: T[], size: number = AUDIT_CHUNK_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeUnit(unitRaw: string): string | null {
  const cleaned = unitRaw.trim();
  if (!cleaned || cleaned === '—' || cleaned === '-') return null;
  return cleaned;
}

function normalizeCas(casRaw: string): string | null {
  const cleaned = casRaw.trim();
  if (!cleaned || cleaned === '—' || cleaned === '-') return null;
  return cleaned;
}

export function normalizeAliasName(raw: string): string {
  return raw
    .replace(/\u200c/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function parseFirstNumber(raw: string): number | null {
  const m = raw.replace(/٫/g, '.').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function formatNumCompact(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(4)));
}

function extractNotations(noteRaw: string, twaRaw: string, stelCeilingRaw: string): string | null {
  const tags: string[] = [];
  const combined = `${noteRaw} ${twaRaw} ${stelCeilingRaw}`;
  if (noteRaw.includes('پوست')) tags.push('پوست');
  for (const a of ['A1', 'A2', 'A3', 'A4', 'A5']) {
    if (new RegExp(`\\b${a}\\b`).test(noteRaw)) tags.push(a);
  }
  if (noteRaw.includes('BEI')) tags.push('BEI');
  if (noteRaw.includes('خفگی‌آور ساده')) tags.push('خفگی‌آور ساده');
  if (noteRaw.includes('سقف')) tags.push('سقف');
  if (noteRaw.includes('همه ایزومرها')) tags.push('همه ایزومرها');
  if (combined.includes('کسر قابل تنفس')) tags.push('کسر قابل تنفس (R)');
  if (combined.includes('کسر استنشاقی')) tags.push('کسر استنشاقی (I)');
  if (combined.includes('کسر توراسیک')) tags.push('کسر توراسیک (T)');
  if (combined.includes('Fe2O3')) tags.push('اکسید آهن Fe2O3');
  if (combined.includes('اکسید روی')) tags.push('اکسید روی ZnO');
  const unique = [...new Set(tags)];
  return unique.length ? unique.join('، ') : null;
}

function buildLimitSummary(row: {
  twa8hValue: number | null;
  twa8hUnit: string | null;
  stelValue: number | null;
  stelUnit: string | null;
  ceilingValue: number | null;
  ceilingUnit: string | null;
  agentId: string;
}): string {
  const parts: string[] = [];
  if (row.twa8hValue !== null) {
    if (row.agentId === 'chem_mn') {
      parts.push(`TWA ${formatNumCompact(row.twa8hValue)} ${row.twa8hUnit || ''} (R)`.trim());
    } else if (row.agentId === 'chem_h2so4') {
      parts.push(`TWA ${formatNumCompact(row.twa8hValue)} ${row.twa8hUnit || ''} (T)`.trim());
    } else if (row.agentId === 'chem_fe') {
      parts.push(`TWA ${formatNumCompact(row.twa8hValue)} ${row.twa8hUnit || ''} (Fe2O3, R)`.trim());
    } else if (row.agentId === 'chem_zn') {
      parts.push(`TWA ${formatNumCompact(row.twa8hValue)} ${row.twa8hUnit || ''} (ZnO, R)`.trim());
    } else {
      parts.push(`TWA ${formatNumCompact(row.twa8hValue)} ${row.twa8hUnit || ''}`.trim());
    }
  }
  if (row.stelValue !== null) {
    if (row.agentId === 'chem_mn') {
      parts.push(`TWA-I ${formatNumCompact(row.stelValue)} ${row.stelUnit || ''} (استنشاقی)`.trim());
    } else {
      parts.push(`STEL ${formatNumCompact(row.stelValue)} ${row.stelUnit || ''}`.trim());
    }
  }
  if (row.ceilingValue !== null) {
    parts.push(`C ${formatNumCompact(row.ceilingValue)} ${row.ceilingUnit || ''}`.trim());
  }
  return parts.join(' / ') || '—';
}

export function parseEd6CsvFile(csvPath: string = DEFAULT_CSV_PATH): ParsedCsvAgentRow[] {
  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error(`فایل CSV خالی یا ناقص است: ${csvPath}`);
  }

  const rows: ParsedCsvAgentRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 10) {
      throw new Error(`تعداد ستون‌های ردیف ${i + 1} فایل CSV نامعتبر است (${cols.length}).`);
    }
    const [
      category,
      agentId,
      agentNameFa,
      queueRowsRaw,
      profileSamples,
      twaRaw,
      stelCeilingRaw,
      unitRaw,
      casRaw,
      suggestedRaw,
      noteRaw = '',
    ] = cols;

    const suggestedStatus = suggestedRaw.trim() === 'verified' ? 'verified' : 'draft';
    const unit = normalizeUnit(unitRaw);
    const cas = normalizeCas(casRaw);
    const skin = noteRaw.includes('پوست');

    let twa8hValue: number | null = null;
    let twa8hUnit: string | null = null;
    let stelValue: number | null = null;
    let stelUnit: string | null = null;
    let ceilingValue: number | null = null;
    let ceilingUnit: string | null = null;
    let particulateFraction: 'total' | 'respirable' | 'inhalable' | 'thoracic' | null = null;
    const extraNotes: string[] = [];

    if (suggestedStatus === 'verified') {
      if (twaRaw && twaRaw !== '—' && twaRaw !== '-') {
        twa8hValue = parseFirstNumber(twaRaw);
        twa8hUnit = unit;
      }
      if (stelCeilingRaw && stelCeilingRaw !== '—' && stelCeilingRaw !== '-') {
        if (/^C\s+/i.test(stelCeilingRaw)) {
          ceilingValue = parseFirstNumber(stelCeilingRaw);
          ceilingUnit = unit;
        } else {
          stelValue = parseFirstNumber(stelCeilingRaw);
          stelUnit = unit;
        }
      }

      if (twaRaw.includes('قابل تنفس')) {
        particulateFraction = 'respirable';
      } else if (twaRaw.includes('توراسیک')) {
        particulateFraction = 'thoracic';
      } else if (twaRaw.includes('استنشاقی')) {
        particulateFraction = 'inhalable';
      }

      if (agentId === 'chem_mn') {
        extraNotes.push(
          'در کتابچه دو حد مجزا دارد: 0.02 mg/m3 (کسر قابل تنفس) و 0.1 mg/m3 (کسر استنشاقی I — به‌صورت موقت در فیلد دوم ثبت شد).'
        );
      }
      if (ASSUMPTION_AGENT_IDS.has(agentId)) {
        extraNotes.push(ASSUMPTION_NOTE);
      }
      if (noteRaw.trim()) {
        extraNotes.push(noteRaw.trim());
      }
    } else {
      twa8hUnit = unit;
      if (twaRaw && twaRaw !== '—') {
        extraNotes.push(twaRaw.trim());
      }
      if (noteRaw.trim()) {
        extraNotes.push(noteRaw.trim());
      }
    }

    const notations = extractNotations(noteRaw, twaRaw, stelCeilingRaw);
    const limitSummaryLabel = buildLimitSummary({
      twa8hValue,
      twa8hUnit,
      stelValue,
      stelUnit,
      ceilingValue,
      ceilingUnit,
      agentId,
    });

    rows.push({
      category,
      agentId,
      agentNameFa,
      queueRows: Number(queueRowsRaw) || 0,
      profileSamples,
      twaRaw,
      stelCeilingRaw,
      unitRaw,
      casRaw,
      suggestedStatus,
      noteRaw,
      twa8hValue,
      twa8hUnit,
      stelValue,
      stelUnit,
      ceilingValue,
      ceilingUnit,
      particulateFraction,
      skin,
      notations,
      cas,
      limitSummaryLabel,
      extraNotes,
    });
  }

  return rows;
}

function buildSourceNote(row: ParsedCsvAgentRow): string {
  const base = row.suggestedStatus === 'verified' ? VERIFIED_NOTE_BASE : DRAFT_NOTE_BASE;
  if (!row.extraNotes.length) return base;
  const deduped = [...new Set(row.extraNotes)];
  return `${base} | ${deduped.join(' — ')}`;
}

function numEq(a: unknown, b: number | null): boolean {
  if (a === null || a === undefined) return b === null;
  if (b === null) return false;
  return Math.abs(Number(a) - b) < 1e-6;
}

function strEq(a: unknown, b: string | null): boolean {
  const sa = a === null || a === undefined ? null : String(a).trim();
  const sb = b === null || b === undefined ? null : String(b).trim();
  return (sa || null) === (sb || null);
}

async function getOelCountsByStatus(): Promise<Record<string, number>> {
  const rows = await executeSql<{ status: string; cnt: string }>(
    `SELECT status, COUNT(*)::text AS cnt FROM oel_official GROUP BY status ORDER BY status;`
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[r.status] = Number(r.cnt);
  return out;
}

async function getMultiLimitCountsByStatus(): Promise<Record<string, number>> {
  const rows = await executeSql<{ review_status: string; cnt: string }>(
    `SELECT review_status, COUNT(*)::text AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' GROUP BY review_status ORDER BY review_status;`
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[r.review_status] = Number(r.cnt);
  return out;
}

export async function applyEd6TwentyNineAgents(options?: {
  batchId?: string;
  csvPath?: string;
  actor?: AuditActor;
}): Promise<ApplyEd629AgentsReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || ED6_29AGENTS_BATCH_ID;
  const csvPath = options?.csvPath || DEFAULT_CSV_PATH;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-apply-ed6-29agents',
  };

  // Ensure additive schema exists even on older snapshots
  await executeSql(`
    ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_ref TEXT;
    ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS oel_eval_status TEXT;
    ALTER TABLE profile_limit_quarantine ADD COLUMN IF NOT EXISTS source_label TEXT;
    CREATE TABLE IF NOT EXISTS agent_alias (
      id SERIAL PRIMARY KEY,
      raw_name TEXT NOT NULL,
      raw_name_norm TEXT NOT NULL,
      agent_id TEXT NOT NULL REFERENCES agent_catalog(id) ON DELETE RESTRICT,
      note TEXT,
      is_assumption BOOLEAN NOT NULL DEFAULT FALSE,
      batch_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT uq_agent_alias_raw_norm UNIQUE (raw_name_norm)
    );
    CREATE INDEX IF NOT EXISTS idx_agent_alias_agent_id ON agent_alias(agent_id);
    DO $$
    DECLARE
      cname TEXT;
    BEGIN
      FOR cname IN
        SELECT con.conname
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = 'public'
          AND rel.relname = 'profile_limit_quarantine'
          AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) LIKE '%review_status%'
          AND pg_get_constraintdef(con.oid) NOT LIKE '%resolved%'
      LOOP
        EXECUTE format('ALTER TABLE public.profile_limit_quarantine DROP CONSTRAINT %I', cname);
      END LOOP;
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
        WHERE nsp.nspname = 'public'
          AND rel.relname = 'profile_limit_quarantine'
          AND con.contype = 'c'
          AND pg_get_constraintdef(con.oid) LIKE '%review_status%'
          AND pg_get_constraintdef(con.oid) LIKE '%resolved%'
      ) THEN
        ALTER TABLE public.profile_limit_quarantine
          ADD CONSTRAINT chk_profile_limit_quarantine_review_status
          CHECK (review_status IN ('needs_review', 'accepted_as_note', 'ignored', 'resolved'));
      END IF;
    END $$;
  `);

  const parsedRows = parseEd6CsvFile(csvPath);
  const oelBeforeByStatus = await getOelCountsByStatus();
  const multiLimitBeforeByStatus = await getMultiLimitCountsByStatus();

  const agentCatalogRows = await executeSql<{
    id: string;
    name_fa: string;
    name_en: string | null;
    cas_no: string | null;
  }>(`SELECT id, name_fa, name_en, cas_no FROM agent_catalog;`);
  const catalogById = new Map(agentCatalogRows.map((r) => [r.id, r]));

  const agentChanges: AgentChangeRecord[] = [];
  let auditEntriesCreated = 0;

  // =========================================================================
  // STEP 1: Upsert all 29 CSV agents into oel_official (edition = 6)
  // =========================================================================
  for (const row of parsedRows) {
    const cat = catalogById.get(row.agentId);
    if (!cat) {
      throw new Error(`کد عامل ${row.agentId} در جدول agent_catalog یافت نشد.`);
    }

    const existingRows = await executeSql<{
      id: number;
      agent_id: string | null;
      substance_name: string;
      original_name: string | null;
      cas_number: string | null;
      cas: string | null;
      name_fa: string | null;
      name_en: string | null;
      twa: string | null;
      twa_8h_value: string | null;
      twa_8h_unit: string | null;
      stel: string | null;
      stel_value: string | null;
      stel_unit: string | null;
      ceiling: string | null;
      ceiling_value: string | null;
      ceiling_unit: string | null;
      unit: string | null;
      notations: string | null;
      skin: boolean;
      particulate_fraction: string | null;
      source: string | null;
      source_ref: string | null;
      source_note: string | null;
      notes: string | null;
      source_status: string | null;
      status: string;
      edition_year: string | null;
      import_batch_id: string | null;
      verified_at: string | null;
    }>(
      `
      SELECT id, agent_id, substance_name, original_name, cas_number, cas, name_fa, name_en,
             twa, twa_8h_value, twa_8h_unit, stel, stel_value, stel_unit,
             ceiling, ceiling_value, ceiling_unit, unit, notations, skin,
             particulate_fraction, source, source_ref, source_note, notes,
             source_status, status, edition_year, import_batch_id, verified_at
      FROM oel_official
      WHERE agent_id = $1 AND edition = 6 AND status <> 'rejected'
      LIMIT 1;
      `,
      [row.agentId]
    );

    const targetStatus = row.suggestedStatus === 'verified' ? 'expert_verified' : 'draft';
    const targetSourceNote = buildSourceNote(row);
    const targetSourceStatus =
      row.suggestedStatus === 'verified' ? 'ed6_booklet_verified' : 'pending_page_read';
    const targetLegacyUnit = row.twa8hUnit || row.ceilingUnit || row.stelUnit || null;
    const targetCas = row.cas ?? (existingRows[0]?.cas ?? cat.cas_no ?? null);
    const targetNameFa = existingRows[0]?.name_fa || cat.name_fa || row.agentNameFa;
    const targetNameEn = existingRows[0]?.name_en || cat.name_en || null;

    const afterSnapshot = {
      agent_id: row.agentId,
      edition: 6,
      edition_year: '1405',
      name_fa: targetNameFa,
      name_en: targetNameEn,
      cas: targetCas,
      twa_8h_value: row.twa8hValue,
      twa_8h_unit: row.twa8hUnit,
      stel_value: row.stelValue,
      stel_unit: row.stelUnit,
      ceiling_value: row.ceilingValue,
      ceiling_unit: row.ceilingUnit,
      unit: targetLegacyUnit,
      notations: row.notations,
      skin: row.skin,
      particulate_fraction: row.particulateFraction,
      source: SOURCE_LABEL_ED6,
      source_ref: SOURCE_REF_ED6,
      source_note: targetSourceNote,
      notes: targetSourceNote,
      source_status: targetSourceStatus,
      status: targetStatus,
      import_batch_id: batchId,
    };

    if (existingRows.length > 0) {
      const ex = existingRows[0];
      const valuesSame =
        numEq(ex.twa_8h_value, row.twa8hValue) &&
        strEq(ex.twa_8h_unit, row.twa8hUnit) &&
        numEq(ex.stel_value, row.stelValue) &&
        strEq(ex.stel_unit, row.stelUnit) &&
        numEq(ex.ceiling_value, row.ceilingValue) &&
        strEq(ex.ceiling_unit, row.ceilingUnit) &&
        strEq(ex.cas, targetCas) &&
        strEq(ex.notations, row.notations) &&
        Boolean(ex.skin) === row.skin &&
        strEq(ex.particulate_fraction, row.particulateFraction);

      const metaSame =
        ex.status === targetStatus &&
        strEq(ex.source_ref, SOURCE_REF_ED6) &&
        strEq(ex.source_note, targetSourceNote) &&
        strEq(ex.source_status, targetSourceStatus);

      if (valuesSame && metaSame) {
        agentChanges.push({
          agentId: row.agentId,
          agentNameFa: targetNameFa,
          action: 'unchanged',
          before: null,
          after: afterSnapshot,
        });
        continue;
      }

      const beforeSnapshot = {
        id: ex.id,
        agent_id: ex.agent_id,
        cas: ex.cas,
        cas_number: ex.cas_number,
        twa: ex.twa,
        twa_8h_value: ex.twa_8h_value,
        twa_8h_unit: ex.twa_8h_unit,
        stel: ex.stel,
        stel_value: ex.stel_value,
        stel_unit: ex.stel_unit,
        ceiling: ex.ceiling,
        ceiling_value: ex.ceiling_value,
        ceiling_unit: ex.ceiling_unit,
        unit: ex.unit,
        notations: ex.notations,
        skin: ex.skin,
        particulate_fraction: ex.particulate_fraction,
        source: ex.source,
        source_ref: ex.source_ref,
        source_note: ex.source_note,
        notes: ex.notes,
        source_status: ex.source_status,
        status: ex.status,
        edition_year: ex.edition_year,
        import_batch_id: ex.import_batch_id,
        verified_at: ex.verified_at,
      };

      await executeSql(
        `
        UPDATE oel_official
        SET
          cas = $2,
          cas_number = $2,
          twa = $3,
          twa_8h_value = $3,
          twa_8h_unit = $4,
          stel = $5,
          stel_value = $5,
          stel_unit = $6,
          ceiling = $7,
          ceiling_value = $7,
          ceiling_unit = $8,
          unit = $9,
          notations = $10,
          skin = $11,
          particulate_fraction = $12,
          source = $13,
          source_ref = $14,
          source_note = $15,
          notes = $15,
          source_status = $16,
          status = $17,
          edition_year = '1405',
          import_batch_id = $18,
          verified_at = CASE WHEN $17 = 'expert_verified' THEN COALESCE(verified_at, CURRENT_TIMESTAMP) ELSE verified_at END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          ex.id,
          targetCas,
          row.twa8hValue,
          row.twa8hUnit,
          row.stelValue,
          row.stelUnit,
          row.ceilingValue,
          row.ceilingUnit,
          targetLegacyUnit,
          row.notations,
          row.skin,
          row.particulateFraction,
          SOURCE_LABEL_ED6,
          SOURCE_REF_ED6,
          targetSourceNote,
          targetSourceStatus,
          targetStatus,
          batchId,
        ]
      );

      await recordAuditEvent({
        entity: 'oel_official',
        entityId: String(ex.id),
        action: 'update',
        fieldName: 'ed6_29agents_upsert',
        actor,
        beforeJson: beforeSnapshot,
        afterJson: afterSnapshot,
        reason:
          targetStatus === 'expert_verified'
            ? `ارتقا/به‌روزرسانی حد رسمی ویرایش ۶ (${row.agentId})`
            : `ثبت یادداشت بخش ویژه ویرایش ۶ (${row.agentId})`,
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;

      agentChanges.push({
        agentId: row.agentId,
        agentNameFa: targetNameFa,
        action:
          row.suggestedStatus === 'verified'
            ? valuesSame && ex.status === 'draft'
              ? 'promoted'
              : 'updated'
            : 'draft_updated',
        before: beforeSnapshot,
        after: afterSnapshot,
      });
    } else {
      // Check unique substance_name collision cleanly
      const subName = cat.name_fa || row.agentNameFa;
      const dupSub = await executeSql<{ id: number }>(
        `SELECT id FROM oel_official WHERE substance_name = $1 LIMIT 1;`,
        [subName]
      );
      const safeSubstanceName = dupSub.length ? `${subName} (${row.agentId})` : subName;

      const inserted = await executeSql<{ id: number }>(
        `
        INSERT INTO oel_official (
          substance_name, original_name, aliases, cas_number,
          twa, stel, ceiling, unit, edition_year, source, notes,
          agent_id, edition, cas, name_fa, name_en,
          twa_8h_value, twa_8h_unit, stel_value, stel_unit,
          ceiling_value, ceiling_unit, notations, skin,
          particulate_fraction, source_ref, source_note, source_status,
          status, verified_at, import_batch_id
        ) VALUES (
          $1, $2, '[]'::jsonb, $3,
          $4, $5, $6, $7, '1405', $8, $9,
          $10, 6, $3, $11, $2,
          $4, $12, $5, $13,
          $6, $14, $15, $16,
          $17, $18, $9, $19,
          $20, CASE WHEN $20 = 'expert_verified' THEN CURRENT_TIMESTAMP ELSE NULL END, $21
        )
        RETURNING id;
        `,
        [
          safeSubstanceName,
          targetNameEn,
          targetCas,
          row.twa8hValue,
          row.stelValue,
          row.ceilingValue,
          targetLegacyUnit,
          SOURCE_LABEL_ED6,
          targetSourceNote,
          row.agentId,
          targetNameFa,
          row.twa8hUnit,
          row.stelUnit,
          row.ceilingUnit,
          row.notations,
          row.skin,
          row.particulateFraction,
          SOURCE_REF_ED6,
          targetSourceStatus,
          targetStatus,
          batchId,
        ]
      );

      const newId = inserted[0].id;
      await recordAuditEvent({
        entity: 'oel_official',
        entityId: String(newId),
        action: 'insert',
        fieldName: 'ed6_29agents_insert',
        actor,
        beforeJson: null,
        afterJson: { id: newId, ...afterSnapshot },
        reason:
          targetStatus === 'expert_verified'
            ? `درج حد رسمی ویرایش ۶ (${row.agentId})`
            : `درج پیش‌نویس بخش ویژه ویرایش ۶ (${row.agentId})`,
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;

      agentChanges.push({
        agentId: row.agentId,
        agentNameFa: targetNameFa,
        action: row.suggestedStatus === 'verified' ? 'inserted' : 'draft_inserted',
        before: null,
        after: { id: newId, ...afterSnapshot },
      });
    }
  }

  // =========================================================================
  // STEP 2: Name normalization for Category ج agents in agent_alias
  // =========================================================================
  const catCIds = [...CATEGORY_C_AGENT_IDS];
  const rawNameRows = await executeSql<{ agent_id: string; agent_name: string }>(
    `
    SELECT DISTINCT agent_id, agent_name
    FROM exposure_activity_exposures
    WHERE agent_id = ANY($1::text[])
      AND agent_name IS NOT NULL
      AND BTRIM(agent_name) <> ''
    ORDER BY agent_id ASC, agent_name ASC;
    `,
    [catCIds]
  );

  // Also include canonical Persian names for chem_fe / chem_zn ('آهن' -> اکسید آهن, 'روی' -> اکسید روی)
  // only as documented assumption aliases if not already conflicting.
  const candidateAliases: Array<{ agentId: string; rawName: string; isAssumption: boolean; note: string | null }> = [];
  const rawVariantsByAgent: Record<string, string[]> = {};

  for (const r of rawNameRows) {
    if (!rawVariantsByAgent[r.agent_id]) rawVariantsByAgent[r.agent_id] = [];
    if (!rawVariantsByAgent[r.agent_id].includes(r.agent_name)) {
      rawVariantsByAgent[r.agent_id].push(r.agent_name);
    }
    const isAssumption = ASSUMPTION_AGENT_IDS.has(r.agent_id);
    candidateAliases.push({
      agentId: r.agent_id,
      rawName: r.agent_name,
      isAssumption,
      note: isAssumption ? ASSUMPTION_NOTE : 'یکسان‌سازی نام خام دسته ج',
    });
  }

  // Explicit assumption mappings requested by prompt: آهن -> اکسید آهن، روی -> اکسید روی
  candidateAliases.push(
    { agentId: 'chem_fe', rawName: 'آهن', isAssumption: true, note: `${ASSUMPTION_NOTE} (آهن → اکسید آهن Fe2O3)` },
    { agentId: 'chem_zn', rawName: 'روی', isAssumption: true, note: `${ASSUMPTION_NOTE} (روی → اکسید روی ZnO)` }
  );

  const aliasesRegistered: ApplyEd629AgentsReport['aliasesRegistered'] = [];
  let aliasesAlreadyPresent = 0;

  for (const cand of candidateAliases) {
    const rawNameNorm = normalizeAliasName(cand.rawName);
    if (!rawNameNorm) continue;

    const inserted = await executeSql<{ id: number }>(
      `
      INSERT INTO agent_alias (raw_name, raw_name_norm, agent_id, note, is_assumption, batch_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (raw_name_norm) DO NOTHING
      RETURNING id;
      `,
      [cand.rawName, rawNameNorm, cand.agentId, cand.note, cand.isAssumption, batchId]
    );

    if (inserted.length > 0) {
      const id = inserted[0].id;
      await recordAuditEvent({
        entity: 'agent_alias',
        entityId: String(id),
        action: 'insert',
        fieldName: 'raw_name->agent_id',
        actor,
        beforeJson: null,
        afterJson: {
          id,
          raw_name: cand.rawName,
          raw_name_norm: rawNameNorm,
          agent_id: cand.agentId,
          note: cand.note,
          is_assumption: cand.isAssumption,
          batch_id: batchId,
        },
        reason: `نگاشت نام خام دسته ج به ${cand.agentId}`,
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
      aliasesRegistered.push({
        rawName: cand.rawName,
        rawNameNorm,
        agentId: cand.agentId,
        isAssumption: cand.isAssumption,
        note: cand.note,
      });
    } else {
      aliasesAlreadyPresent++;
    }
  }

  // =========================================================================
  // STEP 3: Close resolvable multi_limit rows & annotate draft rows & flag unmeasured risks
  // =========================================================================
  const verifiedParsed = parsedRows.filter((r) => r.suggestedStatus === 'verified');
  const draftParsed = parsedRows.filter((r) => r.suggestedStatus === 'draft');

  // Verify DB actually has status = 'expert_verified' for these agents
  const verifiedDbRows = await executeSql<{ agent_id: string }>(
    `SELECT agent_id FROM oel_official WHERE edition = 6 AND status = 'expert_verified' AND agent_id IS NOT NULL;`
  );
  const verifiedDbSet = new Set(verifiedDbRows.map((r) => r.agent_id));

  const resolvedByAgent: ApplyEd629AgentsReport['resolvedByAgent'] = [];
  let riskFactorRowsFlagged = 0;

  for (const row of verifiedParsed) {
    if (!verifiedDbSet.has(row.agentId)) continue;
    const targetReviewerNote = `حد رسمی ویرایش ۶ اعمال شد: ${row.limitSummaryLabel}`;

    const qRows = await executeSql<{
      id: number;
      review_status: string;
      source_label: string | null;
      reviewer_note: string | null;
      reviewed_at: string | null;
    }>(
      `
      SELECT id, review_status, source_label, reviewer_note, reviewed_at
      FROM profile_limit_quarantine
      WHERE issue = 'multi_limit'
        AND agent_id = $1
        AND (
          review_status <> 'resolved'
          OR COALESCE(source_label, '') <> $2
          OR COALESCE(reviewer_note, '') <> $3
        )
      ORDER BY id ASC;
      `,
      [row.agentId, QUARANTINE_SOURCE_LABEL, targetReviewerNote]
    );

    if (qRows.length > 0) {
      const ids = qRows.map((r) => r.id);
      await executeSql(
        `
        UPDATE profile_limit_quarantine
        SET
          review_status = 'resolved',
          source_label = $2,
          reviewer_note = $3,
          reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ANY($1::int[]);
        `,
        [ids, QUARANTINE_SOURCE_LABEL, targetReviewerNote]
      );

      const chunks = chunkArray(qRows, AUDIT_CHUNK_SIZE);
      for (let ci = 0; ci < chunks.length; ci++) {
        const chunk = chunks[ci];
        await recordAuditEvent({
          entity: 'profile_limit_quarantine',
          entityId: chunks.length === 1 ? `multi_limit:${row.agentId}` : `multi_limit:${row.agentId}:p${ci + 1}`,
          action: 'update',
          fieldName: 'review_status,source_label,reviewer_note',
          actor,
          beforeJson: {
            agent_id: row.agentId,
            count: chunk.length,
            total_agent_count: qRows.length,
            rows: chunk.map((r) => ({
              id: r.id,
              review_status: r.review_status,
              source_label: r.source_label,
              reviewer_note: r.reviewer_note,
              reviewed_at: r.reviewed_at,
            })),
          },
          afterJson: {
            agent_id: row.agentId,
            count: chunk.length,
            total_agent_count: qRows.length,
            review_status: 'resolved',
            source_label: QUARANTINE_SOURCE_LABEL,
            reviewer_note: targetReviewerNote,
          },
          reason: `بستن ردیف‌های چندحدی با حد رسمی ویرایش ۶ (${row.agentId})`,
          origin: 'system',
          batchId,
        });
        auditEntriesCreated++;
      }
    }

    const totalForAgent = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id = $1 AND review_status = 'resolved';`,
      [row.agentId]
    );
    resolvedByAgent.push({
      agentId: row.agentId,
      agentNameFa: catalogById.get(row.agentId)?.name_fa || row.agentNameFa,
      count: Number(totalForAgent[0]?.cnt || 0),
      limitSummary: row.limitSummaryLabel,
    });

    // Flag OEL-dependent risk_factor_results with no exposure_measurement rows — DO NOT recalculate ER/HR/R!
    const rfrToFlag = await executeSql<{ id: number; oel_eval_status: string | null }>(
      `
      SELECT rfr.id, rfr.oel_eval_status
      FROM risk_factor_results rfr
      WHERE rfr.agent_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM exposure_measurement em WHERE em.agent_id = rfr.agent_id
        )
        AND COALESCE(rfr.oel_eval_status, '') <> $2
      ORDER BY rfr.id ASC;
      `,
      [row.agentId, RISK_PENDING_MEASUREMENT_LABEL]
    );

    if (rfrToFlag.length > 0) {
      const rfrIds = rfrToFlag.map((r) => r.id);
      await executeSql(
        `
        UPDATE risk_factor_results
        SET oel_eval_status = $2
        WHERE id = ANY($1::int[]);
        `,
        [rfrIds, RISK_PENDING_MEASUREMENT_LABEL]
      );
      riskFactorRowsFlagged += rfrIds.length;

      const chunks = chunkArray(rfrToFlag, AUDIT_CHUNK_SIZE);
      for (let ci = 0; ci < chunks.length; ci++) {
        const chunk = chunks[ci];
        await recordAuditEvent({
          entity: 'risk_factor_results',
          entityId: chunks.length === 1 ? `oel_pending:${row.agentId}` : `oel_pending:${row.agentId}:p${ci + 1}`,
          action: 'update',
          fieldName: 'oel_eval_status',
          actor,
          beforeJson: {
            agent_id: row.agentId,
            count: chunk.length,
            total_agent_count: rfrToFlag.length,
            rows: chunk.map((r) => ({ id: r.id, oel_eval_status: r.oel_eval_status })),
          },
          afterJson: {
            agent_id: row.agentId,
            count: chunk.length,
            total_agent_count: rfrToFlag.length,
            oel_eval_status: RISK_PENDING_MEASUREMENT_LABEL,
          },
          reason: `علامت‌گذاری ارزیابی‌های وابسته به OEL بدون مواجهه اندازه‌گیری (${row.agentId}) — بدون بازمحاسبه ER/HR/R`,
          origin: 'system',
          batchId,
        });
        auditEntriesCreated++;
      }
    }
  }

  // Keep draft agents open ('needs_review') with explicit note
  const openDraftByAgent: ApplyEd629AgentsReport['openDraftByAgent'] = [];
  for (const row of draftParsed) {
    const qRows = await executeSql<{ id: number; reviewer_note: string | null }>(
      `
      SELECT id, reviewer_note
      FROM profile_limit_quarantine
      WHERE issue = 'multi_limit'
        AND agent_id = $1
        AND review_status = 'needs_review'
        AND COALESCE(reviewer_note, '') <> $2
      ORDER BY id ASC;
      `,
      [row.agentId, DRAFT_NOTE_BASE]
    );

    if (qRows.length > 0) {
      const ids = qRows.map((r) => r.id);
      await executeSql(
        `
        UPDATE profile_limit_quarantine
        SET reviewer_note = $2
        WHERE id = ANY($1::int[]);
        `,
        [ids, DRAFT_NOTE_BASE]
      );

      const chunks = chunkArray(qRows, AUDIT_CHUNK_SIZE);
      for (let ci = 0; ci < chunks.length; ci++) {
        const chunk = chunks[ci];
        await recordAuditEvent({
          entity: 'profile_limit_quarantine',
          entityId: chunks.length === 1 ? `multi_limit-draft:${row.agentId}` : `multi_limit-draft:${row.agentId}:p${ci + 1}`,
          action: 'update',
          fieldName: 'reviewer_note',
          actor,
          beforeJson: {
            agent_id: row.agentId,
            count: chunk.length,
            total_agent_count: qRows.length,
            rows: chunk.map((r) => ({ id: r.id, reviewer_note: r.reviewer_note })),
          },
          afterJson: {
            agent_id: row.agentId,
            count: chunk.length,
            total_agent_count: qRows.length,
            reviewer_note: DRAFT_NOTE_BASE,
          },
          reason: `ثبت یادداشت بخش ویژه و باز ماندن در صف (${row.agentId})`,
          origin: 'system',
          batchId,
        });
        auditEntriesCreated++;
      }
    }

    const totalOpen = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id = $1 AND review_status = 'needs_review';`,
      [row.agentId]
    );
    openDraftByAgent.push({
      agentId: row.agentId,
      agentNameFa: catalogById.get(row.agentId)?.name_fa || row.agentNameFa,
      count: Number(totalOpen[0]?.cnt || 0),
      reason: row.noteRaw || DRAFT_NOTE_BASE,
    });
  }

  const oelAfterByStatus = await getOelCountsByStatus();
  const multiLimitAfterByStatus = await getMultiLimitCountsByStatus();

  return {
    batchId,
    csvPath,
    oelBeforeByStatus,
    oelAfterByStatus,
    agentChanges,
    multiLimitBeforeByStatus,
    multiLimitAfterByStatus,
    resolvedByAgent,
    openDraftByAgent,
    aliasesRegistered,
    aliasesAlreadyPresent,
    rawVariantsByAgent,
    riskFactorRowsFlagged,
    auditEntriesCreated,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'apply-ed6-29agents.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || ED6_29AGENTS_BATCH_ID;
  const csvPath = getArg('csv') || DEFAULT_CSV_PATH;
  const actorUsername = getArg('actor') || 'cli-apply-ed6-29agents';

  applyEd6TwentyNineAgents({
    batchId,
    csvPath,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error('[apply-ed6-29agents ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
