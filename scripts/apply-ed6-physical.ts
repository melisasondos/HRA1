import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { APP_ROOT_DIR, closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { normalizeAliasName, QUARANTINE_SOURCE_LABEL, RISK_PENDING_MEASUREMENT_LABEL } from './apply-ed6-29agents.ts';

export const ED6_PHYSICAL_BATCH_ID = 'ed6-physical-20270101';
export const DEFAULT_HEAT_CSV_PATH = path.resolve(
  APP_ROOT_DIR,
  'public/assets/aistudio/OEL-ed6-heat-WBGT-table5_6e1c2313.csv'
);

export const HAV_SOURCE_REF = 'کتابچه ویرایش ۶ ۱۴۰۵، بخش ارتعاش دست و بازو، جدول ۱';
export const HAV_NOTATIONS =
  'A(8)، OEL=3 m/s²، AL=1.5 m/s²، برای مدت‌های دیگر: OEL(T)=3·√(8/T) و AL(T)=1.5·√(8/T)';
export const HAV_SOURCE_NOTE =
  'OEL = 3 m/s² برای A(8) (شتاب وزن‌یافته فرکانسی معادل ۸ ساعته)، حد اقدام (AL) = 1.5 m/s². برای مدت‌های دیگر: OEL(T)=3·√(8/T) و AL(T)=1.5·√(8/T) (T به ساعت). مقدار 12 m/s² شناسنامه مبنا نیست.';
export const HAV_QUARANTINE_NOTE =
  'حد رسمی ویرایش ۶ اعمال شد: OEL A(8) 3 m/s² / AL 1.5 m/s²';

export const HEAT_SOURCE_REF =
  'کتابچه ویرایش ۶ ۱۴۰۵، بخش عوامل فیزیکی، جدول ۵ (تنش گرمایی)';
export const HEAT_NOTATIONS = 'شرطی: جدول ۵ WBGT مؤثر، وابسته به بارکاری';
export const HEAT_SOURCE_NOTE =
  'شرطی: جدول ۵ WBGT مؤثر، وابسته به بارکاری (نه یک عدد ثابت). مبنای ۸ ساعت کار روزانه؛ WBGT مؤثر = WBGT پایه + ضریب لباس (CAV). مرجع عددی: جدول heat_stress_limit (۱۳ ردیف بارکاری/کار-استراحت + ۱ ردیف فرمول روابط ۱ و ۲).';
export const HEAT_QUARANTINE_NOTE =
  'حد رسمی از جدول ۵ کتابچه ویرایش ۶ (WBGT مؤثر)؛ حد هر شغل بر پایه بارکاری تعیین می‌شود';
export const HEAT_RISK_PENDING_LABEL = 'در انتظار بارکاری و مواجهه اندازه‌گیری‌شده';

export const UNTOUCHED_DRAFT_AGENTS = [
  'phys_light',
  'phys_magnetic',
  'phys_uv',
  'phys_ir',
  'chem_dust',
] as const;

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

export interface ParsedHeatStressRow {
  agentCode: string;
  workloadClass: string;
  workRestPattern: string;
  actionLimitC: number | null;
  oelC: number | null;
  unit: string;
  sourceRef: string;
  note: string | null;
}

export function parseHeatStressCsv(csvPath: string = DEFAULT_HEAT_CSV_PATH): ParsedHeatStressRow[] {
  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error(`فایل CSV جدول ۵ تنش گرمایی خالی یا ناقص است: ${csvPath}`);
  }
  const rows: ParsedHeatStressRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 7) {
      throw new Error(`تعداد ستون‌های ردیف ${i + 1} فایل جدول ۵ نامعتبر است (${cols.length}).`);
    }
    const [
      agentCode,
      workloadClass,
      workRestPattern,
      alRaw,
      oelRaw,
      unit,
      sourceRef,
      note = '',
    ] = cols;

    const alVal = alRaw.trim() === '' ? null : Number(alRaw.trim());
    const oelVal = oelRaw.trim() === '' ? null : Number(oelRaw.trim());
    if (alVal !== null && !Number.isFinite(alVal)) {
      throw new Error(`مقدار AL نامعتبر در ردیف ${i + 1}: ${alRaw}`);
    }
    if (oelVal !== null && !Number.isFinite(oelVal)) {
      throw new Error(`مقدار OEL نامعتبر در ردیف ${i + 1}: ${oelRaw}`);
    }

    rows.push({
      agentCode: agentCode.trim(),
      workloadClass: workloadClass.trim(),
      workRestPattern: workRestPattern.trim(),
      actionLimitC: alVal,
      oelC: oelVal,
      unit: unit.trim() || '°C WBGT مؤثر',
      sourceRef: sourceRef.trim(),
      note: note.trim() || null,
    });
  }
  return rows;
}

export interface ApplyEd6PhysicalReport {
  batchId: string;
  heatCsvPath: string;
  oelBeforeByStatus: Record<string, number>;
  oelAfterByStatus: Record<string, number>;
  multiLimitBeforeByStatus: Record<string, number>;
  multiLimitAfterByStatus: Record<string, number>;
  heatStressLimitInserted: number;
  heatStressLimitTotal: number;
  oelAgentsUpdated: Array<{
    agentId: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }>;
  resolvedByAgent: Array<{ agentId: string; count: number; note: string }>;
  openDraftByAgent: Array<{ agentId: string; count: number }>;
  aliasesRegistered: Array<{ rawName: string; rawNameNorm: string; agentId: string; note: string }>;
  aliasesAlreadyPresent: number;
  riskFactorRowsFlagged: Array<{ agentId: string; count: number; label: string }>;
  auditEntriesCreated: number;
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

export async function applyEd6Physical(options?: {
  batchId?: string;
  heatCsvPath?: string;
  actor?: AuditActor;
}): Promise<ApplyEd6PhysicalReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || ED6_PHYSICAL_BATCH_ID;
  const heatCsvPath = options?.heatCsvPath || DEFAULT_HEAT_CSV_PATH;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-apply-ed6-physical',
  };

  // Ensure additive schema exists even when run directly against an older snapshot
  await executeSql(`
    ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_ref TEXT;
    ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS action_limit_value NUMERIC(14, 4);
    ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS action_limit_unit TEXT;
    ALTER TABLE profile_limit_quarantine ADD COLUMN IF NOT EXISTS source_label TEXT;
    ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS oel_eval_status TEXT;
    CREATE TABLE IF NOT EXISTS heat_stress_limit (
      id SERIAL PRIMARY KEY,
      agent_code TEXT NOT NULL DEFAULT 'phys_heat' REFERENCES agent_catalog(id) ON DELETE RESTRICT,
      workload_class TEXT NOT NULL,
      work_rest_pattern TEXT NOT NULL,
      action_limit_c NUMERIC(6, 2),
      oel_c NUMERIC(6, 2),
      unit TEXT NOT NULL DEFAULT '°C WBGT مؤثر',
      source_ref TEXT NOT NULL,
      note TEXT,
      batch_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT uq_heat_stress_limit_key UNIQUE (agent_code, workload_class, work_rest_pattern)
    );
    CREATE INDEX IF NOT EXISTS idx_heat_stress_limit_agent_code ON heat_stress_limit(agent_code);
  `);

  const oelBeforeByStatus = await getOelCountsByStatus();
  const multiLimitBeforeByStatus = await getMultiLimitCountsByStatus();

  const oelAgentsUpdated: ApplyEd6PhysicalReport['oelAgentsUpdated'] = [];
  const resolvedByAgent: ApplyEd6PhysicalReport['resolvedByAgent'] = [];
  const aliasesRegistered: ApplyEd6PhysicalReport['aliasesRegistered'] = [];
  const riskFactorRowsFlagged: ApplyEd6PhysicalReport['riskFactorRowsFlagged'] = [];
  let aliasesAlreadyPresent = 0;
  let heatStressLimitInserted = 0;
  let auditEntriesCreated = 0;

  // =========================================================================
  // STEP 1: phys_hav (Hand-Arm Vibration)
  // =========================================================================
  const [havRow] = await executeSql<{
    id: number;
    agent_id: string;
    twa: string | null;
    twa_8h_value: string | null;
    twa_8h_unit: string | null;
    unit: string | null;
    action_limit_value: string | null;
    action_limit_unit: string | null;
    notations: string | null;
    source_ref: string | null;
    source_note: string | null;
    notes: string | null;
    source_status: string | null;
    status: string;
    import_batch_id: string | null;
    verified_at: string | null;
  }>(
    `
    SELECT id, agent_id, twa, twa_8h_value, twa_8h_unit, unit,
           action_limit_value, action_limit_unit, notations,
           source_ref, source_note, notes, source_status, status,
           import_batch_id, verified_at
    FROM oel_official
    WHERE agent_id = 'phys_hav' AND edition = 6 AND status <> 'rejected'
    LIMIT 1;
    `
  );
  if (!havRow) {
    throw new Error('ردیف phys_hav در جدول oel_official یافت نشد.');
  }

  const havAlreadySet =
    havRow.status === 'expert_verified' &&
    numEq(havRow.twa_8h_value, 3) &&
    strEq(havRow.twa_8h_unit, 'm/s²') &&
    numEq(havRow.action_limit_value, 1.5) &&
    strEq(havRow.action_limit_unit, 'm/s²') &&
    strEq(havRow.source_ref, HAV_SOURCE_REF) &&
    strEq(havRow.source_note, HAV_SOURCE_NOTE) &&
    strEq(havRow.notations, HAV_NOTATIONS);

  if (!havAlreadySet) {
    const beforeHav = { ...havRow };
    const afterHav = {
      id: havRow.id,
      agent_id: 'phys_hav',
      twa: 3,
      twa_8h_value: 3,
      twa_8h_unit: 'm/s²',
      unit: 'm/s²',
      action_limit_value: 1.5,
      action_limit_unit: 'm/s²',
      notations: HAV_NOTATIONS,
      source_ref: HAV_SOURCE_REF,
      source_note: HAV_SOURCE_NOTE,
      notes: HAV_SOURCE_NOTE,
      source_status: 'ed6_booklet_verified',
      status: 'expert_verified',
      import_batch_id: batchId,
    };

    await executeSql(
      `
      UPDATE oel_official
      SET
        twa = $2,
        twa_8h_value = $2,
        twa_8h_unit = $3,
        unit = $3,
        action_limit_value = $4,
        action_limit_unit = $5,
        notations = $6,
        source_ref = $7,
        source_note = $8,
        notes = $8,
        source_status = $9,
        status = 'expert_verified',
        import_batch_id = $10,
        verified_at = COALESCE(verified_at, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [
        havRow.id,
        3,
        'm/s²',
        1.5,
        'm/s²',
        HAV_NOTATIONS,
        HAV_SOURCE_REF,
        HAV_SOURCE_NOTE,
        'ed6_booklet_verified',
        batchId,
      ]
    );

    await recordAuditEvent({
      entity: 'oel_official',
      entityId: String(havRow.id),
      action: 'update',
      fieldName: 'ed6_physical_hav',
      actor,
      beforeJson: beforeHav,
      afterJson: afterHav,
      reason: 'ثبت حد رسمی ارتعاش دست و بازو (phys_hav) از جدول ۱ بخش عوامل فیزیکی ویرایش ۶',
      origin: 'system',
      batchId,
    });
    auditEntriesCreated++;
    oelAgentsUpdated.push({ agentId: 'phys_hav', before: beforeHav, after: afterHav });
  }

  // Close phys_hav multi_limit rows (raw 12 m/s² stays untouched!)
  const havQRows = await executeSql<{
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
      AND agent_id = 'phys_hav'
      AND (
        review_status <> 'resolved'
        OR COALESCE(source_label, '') <> $1
        OR COALESCE(reviewer_note, '') <> $2
      )
    ORDER BY id ASC;
    `,
    [QUARANTINE_SOURCE_LABEL, HAV_QUARANTINE_NOTE]
  );

  if (havQRows.length > 0) {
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
      [havQRows.map((r) => r.id), QUARANTINE_SOURCE_LABEL, HAV_QUARANTINE_NOTE]
    );
    for (const [ci, chunk] of chunkArray(havQRows).entries()) {
      await recordAuditEvent({
        entity: 'profile_limit_quarantine',
        entityId: chunkArray(havQRows).length === 1 ? 'multi_limit:phys_hav' : `multi_limit:phys_hav:p${ci + 1}`,
        action: 'update',
        fieldName: 'review_status,source_label,reviewer_note',
        actor,
        beforeJson: { agent_id: 'phys_hav', count: chunk.length, rows: chunk },
        afterJson: {
          agent_id: 'phys_hav',
          count: chunk.length,
          review_status: 'resolved',
          source_label: QUARANTINE_SOURCE_LABEL,
          reviewer_note: HAV_QUARANTINE_NOTE,
        },
        reason: 'بستن ردیف‌های چندحدی ارتعاش دست و بازو (phys_hav)',
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
    }
  }

  const [havTotalResolved] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id = 'phys_hav' AND review_status = 'resolved';`
  );
  resolvedByAgent.push({
    agentId: 'phys_hav',
    count: havTotalResolved.cnt,
    note: HAV_QUARANTINE_NOTE,
  });

  // Flag unmeasured phys_hav risk_factor_results (without altering ER/HR/R)
  const havRfrToFlag = await executeSql<{ id: number; oel_eval_status: string | null }>(
    `
    SELECT rfr.id, rfr.oel_eval_status
    FROM risk_factor_results rfr
    WHERE rfr.agent_id = 'phys_hav'
      AND NOT EXISTS (SELECT 1 FROM exposure_measurement em WHERE em.agent_id = rfr.agent_id)
      AND COALESCE(rfr.oel_eval_status, '') <> $1
    ORDER BY rfr.id ASC;
    `,
    [RISK_PENDING_MEASUREMENT_LABEL]
  );
  if (havRfrToFlag.length > 0) {
    await executeSql(
      `UPDATE risk_factor_results SET oel_eval_status = $2 WHERE id = ANY($1::int[]);`,
      [havRfrToFlag.map((r) => r.id), RISK_PENDING_MEASUREMENT_LABEL]
    );
    const chunks = chunkArray(havRfrToFlag);
    for (let ci = 0; ci < chunks.length; ci++) {
      await recordAuditEvent({
        entity: 'risk_factor_results',
        entityId: chunks.length === 1 ? 'oel_pending:phys_hav' : `oel_pending:phys_hav:p${ci + 1}`,
        action: 'update',
        fieldName: 'oel_eval_status',
        actor,
        beforeJson: { agent_id: 'phys_hav', count: chunks[ci].length, rows: chunks[ci] },
        afterJson: {
          agent_id: 'phys_hav',
          count: chunks[ci].length,
          oel_eval_status: RISK_PENDING_MEASUREMENT_LABEL,
        },
        reason: 'علامت‌گذاری ارزیابی phys_hav بدون مواجهه اندازه‌گیری (بدون بازمحاسبه ER/HR/R)',
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
    }
    riskFactorRowsFlagged.push({
      agentId: 'phys_hav',
      count: havRfrToFlag.length,
      label: RISK_PENDING_MEASUREMENT_LABEL,
    });
  }

  // =========================================================================
  // STEP 2: phys_heat (Heat Stress / تنش گرمایی)
  // =========================================================================
  const heatCsvRows = parseHeatStressCsv(heatCsvPath);
  for (const row of heatCsvRows) {
    const inserted = await executeSql<{ id: number }>(
      `
      INSERT INTO heat_stress_limit (
        agent_code, workload_class, work_rest_pattern,
        action_limit_c, oel_c, unit, source_ref, note, batch_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (agent_code, workload_class, work_rest_pattern) DO NOTHING
      RETURNING id;
      `,
      [
        row.agentCode,
        row.workloadClass,
        row.workRestPattern,
        row.actionLimitC,
        row.oelC,
        row.unit,
        row.sourceRef,
        row.note,
        batchId,
      ]
    );
    if (inserted.length > 0) {
      heatStressLimitInserted++;
      await recordAuditEvent({
        entity: 'heat_stress_limit',
        entityId: String(inserted[0].id),
        action: 'insert',
        fieldName: 'table5_wbgt',
        actor,
        beforeJson: null,
        afterJson: { id: inserted[0].id, ...row, batch_id: batchId },
        reason: `درج ردیف جدول ۵ تنش گرمایی (${row.workloadClass} / ${row.workRestPattern})`,
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
    }
  }

  const [heatLimitTotal] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM heat_stress_limit;`
  );

  // Update oel_official for phys_heat (conditional limit, NOT a fixed number; display name unchanged!)
  const [heatRow] = await executeSql<{
    id: number;
    agent_id: string;
    name_fa: string | null;
    twa: string | null;
    twa_8h_value: string | null;
    twa_8h_unit: string | null;
    unit: string | null;
    action_limit_value: string | null;
    action_limit_unit: string | null;
    notations: string | null;
    source_ref: string | null;
    source_note: string | null;
    notes: string | null;
    source_status: string | null;
    status: string;
    import_batch_id: string | null;
    verified_at: string | null;
  }>(
    `
    SELECT id, agent_id, name_fa, twa, twa_8h_value, twa_8h_unit, unit,
           action_limit_value, action_limit_unit, notations,
           source_ref, source_note, notes, source_status, status,
           import_batch_id, verified_at
    FROM oel_official
    WHERE agent_id = 'phys_heat' AND edition = 6 AND status <> 'rejected'
    LIMIT 1;
    `
  );
  if (!heatRow) {
    throw new Error('ردیف phys_heat در جدول oel_official یافت نشد.');
  }

  const heatAlreadySet =
    heatRow.status === 'expert_verified' &&
    heatRow.twa_8h_value === null &&
    strEq(heatRow.twa_8h_unit, '°C WBGT مؤثر') &&
    strEq(heatRow.notations, HEAT_NOTATIONS) &&
    strEq(heatRow.source_ref, HEAT_SOURCE_REF) &&
    strEq(heatRow.source_note, HEAT_SOURCE_NOTE);

  if (!heatAlreadySet) {
    const beforeHeat = { ...heatRow };
    const afterHeat = {
      id: heatRow.id,
      agent_id: 'phys_heat',
      name_fa: heatRow.name_fa, // display name MUST remain unchanged
      twa: null,
      twa_8h_value: null,
      twa_8h_unit: '°C WBGT مؤثر',
      unit: '°C WBGT مؤثر',
      action_limit_value: null,
      action_limit_unit: null,
      notations: HEAT_NOTATIONS,
      source_ref: HEAT_SOURCE_REF,
      source_note: HEAT_SOURCE_NOTE,
      notes: HEAT_SOURCE_NOTE,
      source_status: 'ed6_booklet_verified_conditional',
      status: 'expert_verified',
      import_batch_id: batchId,
    };

    await executeSql(
      `
      UPDATE oel_official
      SET
        twa = NULL,
        twa_8h_value = NULL,
        twa_8h_unit = $2,
        unit = $2,
        action_limit_value = NULL,
        action_limit_unit = NULL,
        notations = $3,
        source_ref = $4,
        source_note = $5,
        notes = $5,
        source_status = $6,
        status = 'expert_verified',
        import_batch_id = $7,
        verified_at = COALESCE(verified_at, CURRENT_TIMESTAMP),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [
        heatRow.id,
        '°C WBGT مؤثر',
        HEAT_NOTATIONS,
        HEAT_SOURCE_REF,
        HEAT_SOURCE_NOTE,
        'ed6_booklet_verified_conditional',
        batchId,
      ]
    );

    await recordAuditEvent({
      entity: 'oel_official',
      entityId: String(heatRow.id),
      action: 'update',
      fieldName: 'ed6_physical_heat',
      actor,
      beforeJson: beforeHeat,
      afterJson: afterHeat,
      reason: 'ثبت حد شرطی تنش گرمایی (phys_heat) بر پایه جدول ۵ WBGT مؤثر ویرایش ۶',
      origin: 'system',
      batchId,
    });
    auditEntriesCreated++;
    oelAgentsUpdated.push({ agentId: 'phys_heat', before: beforeHeat, after: afterHeat });
  }

  // Close 350 phys_heat multi_limit rows (raw profile values stay untouched!)
  const heatQRows = await executeSql<{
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
      AND agent_id = 'phys_heat'
      AND (
        review_status <> 'resolved'
        OR COALESCE(source_label, '') <> $1
        OR COALESCE(reviewer_note, '') <> $2
      )
    ORDER BY id ASC;
    `,
    [QUARANTINE_SOURCE_LABEL, HEAT_QUARANTINE_NOTE]
  );

  if (heatQRows.length > 0) {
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
      [heatQRows.map((r) => r.id), QUARANTINE_SOURCE_LABEL, HEAT_QUARANTINE_NOTE]
    );

    const chunks = chunkArray(heatQRows);
    for (let ci = 0; ci < chunks.length; ci++) {
      await recordAuditEvent({
        entity: 'profile_limit_quarantine',
        entityId: chunks.length === 1 ? 'multi_limit:phys_heat' : `multi_limit:phys_heat:p${ci + 1}`,
        action: 'update',
        fieldName: 'review_status,source_label,reviewer_note',
        actor,
        beforeJson: {
          agent_id: 'phys_heat',
          count: chunks[ci].length,
          total_agent_count: heatQRows.length,
          rows: chunks[ci],
        },
        afterJson: {
          agent_id: 'phys_heat',
          count: chunks[ci].length,
          total_agent_count: heatQRows.length,
          review_status: 'resolved',
          source_label: QUARANTINE_SOURCE_LABEL,
          reviewer_note: HEAT_QUARANTINE_NOTE,
        },
        reason: 'بستن ردیف‌های چندحدی استرس حرارتی (phys_heat) با مرجع جدول ۵ WBGT مؤثر',
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
    }
  }

  const [heatTotalResolved] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id = 'phys_heat' AND review_status = 'resolved';`
  );
  resolvedByAgent.push({
    agentId: 'phys_heat',
    count: heatTotalResolved.cnt,
    note: HEAT_QUARANTINE_NOTE,
  });

  // Flag phys_heat risk_factor_results (without altering ER/HR/R!)
  const heatRfrToFlag = await executeSql<{ id: number; oel_eval_status: string | null }>(
    `
    SELECT rfr.id, rfr.oel_eval_status
    FROM risk_factor_results rfr
    WHERE rfr.agent_id = 'phys_heat'
      AND NOT EXISTS (SELECT 1 FROM exposure_measurement em WHERE em.agent_id = rfr.agent_id)
      AND COALESCE(rfr.oel_eval_status, '') <> $1
    ORDER BY rfr.id ASC;
    `,
    [HEAT_RISK_PENDING_LABEL]
  );

  if (heatRfrToFlag.length > 0) {
    await executeSql(
      `UPDATE risk_factor_results SET oel_eval_status = $2 WHERE id = ANY($1::int[]);`,
      [heatRfrToFlag.map((r) => r.id), HEAT_RISK_PENDING_LABEL]
    );
    const chunks = chunkArray(heatRfrToFlag);
    for (let ci = 0; ci < chunks.length; ci++) {
      await recordAuditEvent({
        entity: 'risk_factor_results',
        entityId: chunks.length === 1 ? 'oel_pending:phys_heat' : `oel_pending:phys_heat:p${ci + 1}`,
        action: 'update',
        fieldName: 'oel_eval_status',
        actor,
        beforeJson: {
          agent_id: 'phys_heat',
          count: chunks[ci].length,
          total_agent_count: heatRfrToFlag.length,
          rows: chunks[ci],
        },
        afterJson: {
          agent_id: 'phys_heat',
          count: chunks[ci].length,
          total_agent_count: heatRfrToFlag.length,
          oel_eval_status: HEAT_RISK_PENDING_LABEL,
        },
        reason: 'علامت‌گذاری ارزیابی‌های phys_heat بدون بازمحاسبه ER/HR/R (در انتظار بارکاری و مواجهه اندازه‌گیری‌شده)',
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
    }
    riskFactorRowsFlagged.push({
      agentId: 'phys_heat',
      count: heatRfrToFlag.length,
      label: HEAT_RISK_PENDING_LABEL,
    });
  }

  // Register aliases: «تنش گرمایی» and «WBGT» -> phys_heat
  const newAliases = [
    {
      rawName: 'تنش گرمایی',
      agentId: 'phys_heat',
      note: 'نام هم‌معنی استرس حرارتی در کتابچه ویرایش ۶ (بخش عوامل فیزیکی)',
    },
    {
      rawName: 'WBGT',
      agentId: 'phys_heat',
      note: 'شاخص دمای تر گوی‌سان (WBGT) — تنش گرمایی ویرایش ۶',
    },
  ];
  for (const a of newAliases) {
    const rawNameNorm = normalizeAliasName(a.rawName);
    const inserted = await executeSql<{ id: number }>(
      `
      INSERT INTO agent_alias (raw_name, raw_name_norm, agent_id, note, is_assumption, batch_id)
      VALUES ($1, $2, $3, $4, FALSE, $5)
      ON CONFLICT (raw_name_norm) DO NOTHING
      RETURNING id;
      `,
      [a.rawName, rawNameNorm, a.agentId, a.note, batchId]
    );
    if (inserted.length > 0) {
      await recordAuditEvent({
        entity: 'agent_alias',
        entityId: String(inserted[0].id),
        action: 'insert',
        fieldName: 'raw_name->agent_id',
        actor,
        beforeJson: null,
        afterJson: {
          id: inserted[0].id,
          raw_name: a.rawName,
          raw_name_norm: rawNameNorm,
          agent_id: a.agentId,
          note: a.note,
          is_assumption: false,
          batch_id: batchId,
        },
        reason: `نگاشت نام هم‌معنی «${a.rawName}» به ${a.agentId}`,
        origin: 'system',
        batchId,
      });
      auditEntriesCreated++;
      aliasesRegistered.push({ rawName: a.rawName, rawNameNorm, agentId: a.agentId, note: a.note });
    } else {
      aliasesAlreadyPresent++;
    }
  }

  // =========================================================================
  // STEP 3: Read-only summary of untouched open draft agents
  // =========================================================================
  const openRows = await executeSql<{ agent_id: string; cnt: number }>(
    `
    SELECT agent_id, COUNT(*)::int AS cnt
    FROM profile_limit_quarantine
    WHERE issue = 'multi_limit'
      AND review_status = 'needs_review'
      AND agent_id = ANY($1::text[])
    GROUP BY agent_id
    ORDER BY COUNT(*) DESC, agent_id ASC;
    `,
    [[...UNTOUCHED_DRAFT_AGENTS]]
  );

  const oelAfterByStatus = await getOelCountsByStatus();
  const multiLimitAfterByStatus = await getMultiLimitCountsByStatus();

  return {
    batchId,
    heatCsvPath,
    oelBeforeByStatus,
    oelAfterByStatus,
    multiLimitBeforeByStatus,
    multiLimitAfterByStatus,
    heatStressLimitInserted,
    heatStressLimitTotal: heatLimitTotal.cnt,
    oelAgentsUpdated,
    resolvedByAgent,
    openDraftByAgent: openRows.map((r) => ({ agentId: r.agent_id, count: r.cnt })),
    aliasesRegistered,
    aliasesAlreadyPresent,
    riskFactorRowsFlagged,
    auditEntriesCreated,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'apply-ed6-physical.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || ED6_PHYSICAL_BATCH_ID;
  const heatCsvPath = getArg('csv') || DEFAULT_HEAT_CSV_PATH;
  const actorUsername = getArg('actor') || 'cli-apply-ed6-physical';

  applyEd6Physical({
    batchId,
    heatCsvPath,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error('[apply-ed6-physical ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
