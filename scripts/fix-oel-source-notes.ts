import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';

export const OEL_SRC_FIX_BATCH_ID = 'oel-src-fix-20261228';
export const SOURCE_NOTE_DEFAULT = 'پیش‌نویس از دفترچهٔ ویرایش ۶ — نیازمند تأیید کارشناس';
export const SOURCE_NOTE_VERIFIED_ENTRIES =
  'دفترچهٔ ویرایش ۶ (ورودی ۳۷، ۲۲۰، ۵۷۱) — نیازمند تأیید کارشناس';
export const VERIFIED_ENTRY_AGENT_IDS = new Set([
  'chem_nh3',
  'chem_cyclohexylamine',
  'chem_morpholine',
]);

// All 12 chemical rows in oel_official have CAS, MW, or skin/notations without a verified project source.
// Values are NEVER nulled out; instead source_status flags them for Excel import verification.
export const PENDING_EXCEL_AGENT_IDS = new Set([
  'chem_benzene',
  'chem_formaldehyde',
  'chem_heptane',
  'chem_propane',
  'chem_butane',
  'chem_lpg',
  'chem_pentane',
  'chem_nh3',
  'chem_cyclohexylamine',
  'chem_morpholine',
  'chem_hcl',
  'chem_naoh',
]);

export interface OelSourceFixReport {
  batchId: string;
  oelOfficialTotal: number;
  oelOfficialUpdated: number;
  oelOfficialPendingExcel: number;
  oelOfficialDraftCount: number;
  oelOfficialEd5Total: number;
  oelOfficialEd5Updated: number;
  oelOfficialEd5PendingExcel: number;
  oelOfficialEd5DraftCount: number;
  auditEntriesCreated: number;
  stalePhraseCount: number;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

function computeTargetSourceNote(agentId: string | null): string {
  if (agentId && VERIFIED_ENTRY_AGENT_IDS.has(agentId)) {
    return SOURCE_NOTE_VERIFIED_ENTRIES;
  }
  return SOURCE_NOTE_DEFAULT;
}

export async function applyOelSourceFix(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<OelSourceFixReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || OEL_SRC_FIX_BATCH_ID;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-fix-oel-source-notes',
  };

  // Ensure additive columns exist even when invoked directly against an older snapshot.
  await executeSql(`
    ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_status TEXT;
    ALTER TABLE oel_official_ed5 ADD COLUMN IF NOT EXISTS source_status TEXT;
    ALTER TABLE oel_official_ed5 ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft'
      CHECK (status IN ('draft', 'expert_verified', 'rejected'));
  `);

  let oelOfficialUpdated = 0;
  let oelOfficialEd5Updated = 0;
  let auditEntriesCreated = 0;

  // 1) Update oel_official (13 rows) — never delete, never NULL CAS/MW/skin/notations, keep status='draft'.
  const ed6Rows = await executeSql<{
    id: number;
    agent_id: string | null;
    source_note: string | null;
    notes: string | null;
    source_status: string | null;
    status: string;
    cas: string | null;
    mw: string | null;
    skin: boolean;
    notations: string | null;
  }>(`
    SELECT id, agent_id, source_note, notes, source_status, status, cas, mw, skin, notations
    FROM oel_official
    ORDER BY id ASC;
  `);

  for (const row of ed6Rows) {
    const targetNote = computeTargetSourceNote(row.agent_id);
    const needsPendingFlag =
      Boolean(row.agent_id && PENDING_EXCEL_AGENT_IDS.has(row.agent_id)) ||
      Boolean(row.cas || row.mw || row.skin || row.notations);
    const targetSourceStatus = needsPendingFlag ? 'pending_excel_import' : null;
    const targetStatus = 'draft';

    const alreadyClean =
      row.source_note === targetNote &&
      row.notes === targetNote &&
      (row.source_status ?? null) === targetSourceStatus &&
      row.status === targetStatus;

    if (alreadyClean) continue;

    const beforeJson = {
      source_note: row.source_note ?? null,
      notes: row.notes ?? null,
      source_status: row.source_status ?? null,
      status: row.status,
    };
    const afterJson = {
      source_note: targetNote,
      notes: targetNote,
      source_status: targetSourceStatus,
      status: targetStatus,
    };

    await executeSql(
      `
      UPDATE oel_official
      SET
        source_note = $2,
        notes = $2,
        source_status = $3,
        status = 'draft',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [row.id, targetNote, targetSourceStatus]
    );

    await recordAuditEvent({
      entity: 'oel_official',
      entityId: String(row.id),
      action: 'update',
      fieldName: 'source_note,notes,source_status',
      actor,
      beforeJson,
      afterJson,
      reason: 'اصلاح یادداشت منبع و افزودن وضعیت انتظار ایمپورت اکسل برای CAS/MW/نشان‌ها بدون حذف یا NULL کردن داده',
      origin: 'system',
      batchId,
    });

    oelOfficialUpdated++;
    auditEntriesCreated++;
  }

  // 2) Update oel_official_ed5 (11 rows) — never delete, never NULL existing columns, keep status='draft'.
  const ed5Rows = await executeSql<{
    id: number;
    agent_id: string | null;
    source_note: string | null;
    source_status: string | null;
    status: string;
    cas: string | null;
    mw: string | null;
    skin: boolean;
    notations: string | null;
  }>(`
    SELECT id, agent_id, source_note, source_status, status, cas, mw, skin, notations
    FROM oel_official_ed5
    ORDER BY id ASC;
  `);

  for (const row of ed5Rows) {
    const targetNote = computeTargetSourceNote(row.agent_id);
    const needsPendingFlag = Boolean(row.cas || row.mw || row.skin || row.notations);
    const targetSourceStatus = needsPendingFlag ? 'pending_excel_import' : null;
    const targetStatus = 'draft';

    const alreadyClean =
      row.source_note === targetNote &&
      (row.source_status ?? null) === targetSourceStatus &&
      row.status === targetStatus;

    if (alreadyClean) continue;

    const beforeJson = {
      source_note: row.source_note ?? null,
      source_status: row.source_status ?? null,
      status: row.status,
    };
    const afterJson = {
      source_note: targetNote,
      source_status: targetSourceStatus,
      status: targetStatus,
    };

    await executeSql(
      `
      UPDATE oel_official_ed5
      SET
        source_note = $2,
        source_status = $3,
        status = 'draft'
      WHERE id = $1;
      `,
      [row.id, targetNote, targetSourceStatus]
    );

    await recordAuditEvent({
      entity: 'oel_official_ed5',
      entityId: String(row.id),
      action: 'update',
      fieldName: 'source_note,source_status,status',
      actor,
      beforeJson,
      afterJson,
      reason: 'اصلاح یادداشت منبع ردیف مقایسه‌ای ویرایش ۵ و نگه‌داشتن وضعیت پیش‌نویس بدون حذف داده',
      origin: 'system',
      batchId,
    });

    oelOfficialEd5Updated++;
    auditEntriesCreated++;
  }

  // Verification summary queries
  const [ed6Stats] = await executeSql<{
    total: string;
    pending_excel: string;
    draft_cnt: string;
    stale_cnt: string;
  }>(`
    SELECT
      COUNT(*)::text AS total,
      COUNT(*) FILTER (WHERE source_status = 'pending_excel_import')::text AS pending_excel,
      COUNT(*) FILTER (WHERE status = 'draft')::text AS draft_cnt,
      COUNT(*) FILTER (
        WHERE COALESCE(source_note, '') LIKE '%شناسنامه تأییدنشده%'
           OR COALESCE(notes, '') LIKE '%شناسنامه تأییدنشده%'
      )::text AS stale_cnt
    FROM oel_official;
  `);

  const [ed5Stats] = await executeSql<{
    total: string;
    pending_excel: string;
    draft_cnt: string;
    stale_cnt: string;
  }>(`
    SELECT
      COUNT(*)::text AS total,
      COUNT(*) FILTER (WHERE source_status = 'pending_excel_import')::text AS pending_excel,
      COUNT(*) FILTER (WHERE status = 'draft')::text AS draft_cnt,
      COUNT(*) FILTER (WHERE COALESCE(source_note, '') LIKE '%شناسنامه تأییدنشده%')::text AS stale_cnt
    FROM oel_official_ed5;
  `);

  return {
    batchId,
    oelOfficialTotal: Number(ed6Stats?.total || 0),
    oelOfficialUpdated,
    oelOfficialPendingExcel: Number(ed6Stats?.pending_excel || 0),
    oelOfficialDraftCount: Number(ed6Stats?.draft_cnt || 0),
    oelOfficialEd5Total: Number(ed5Stats?.total || 0),
    oelOfficialEd5Updated,
    oelOfficialEd5PendingExcel: Number(ed5Stats?.pending_excel || 0),
    oelOfficialEd5DraftCount: Number(ed5Stats?.draft_cnt || 0),
    auditEntriesCreated,
    stalePhraseCount: Number(ed6Stats?.stale_cnt || 0) + Number(ed5Stats?.stale_cnt || 0),
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'fix-oel-source-notes.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || OEL_SRC_FIX_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-fix-oel-source-notes';
  applyOelSourceFix({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((report) => {
      console.log(JSON.stringify({ report }, null, 2));
    })
    .catch((err) => {
      console.error('[fix-oel-source-notes ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
