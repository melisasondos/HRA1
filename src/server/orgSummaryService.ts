import crypto from 'node:crypto';
import { executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';

export interface OrgSummaryComplexRowDto {
  id: number;
  complex: string;
  matchedComplexId: string | null;
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  source: string | null;
  updatedAt: string | null;
}

export interface OrgSummaryComplexTotalsDto {
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  complexCount: number;
}

export interface OrgSummaryAuditEntryDto {
  id: number;
  batchId: string | null;
  entityId: string;
  action: string;
  actorRole: string;
  reason: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  createdAt: string;
  isRolledBack: boolean;
}

export interface OrgSummaryComplexReportDto {
  rows: OrgSummaryComplexRowDto[];
  totals: OrgSummaryComplexTotalsDto;
  filteredTotals: OrgSummaryComplexTotalsDto;
  lastUpdatedAt: string | null;
  lastEditedBy: string | null;
  lastEditBatchId: string | null;
  recentEdits: OrgSummaryAuditEntryDto[];
}

function toInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

function roundPct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function computeOrgSummaryPercentages(counts: {
  acceptable: number;
  low: number;
  medium: number;
  risksTotal: number;
}): { acceptablePct: number; lowPct: number; mediumPct: number } {
  const denom = counts.risksTotal > 0
    ? counts.risksTotal
    : counts.acceptable + counts.low + counts.medium;
  return {
    acceptablePct: roundPct(counts.acceptable, denom),
    lowPct: roundPct(counts.low, denom),
    mediumPct: roundPct(counts.medium, denom),
  };
}

export function computeOrgSummaryTotals(rows: OrgSummaryComplexRowDto[]): OrgSummaryComplexTotalsDto {
  let jobsUpdated = 0;
  let risksTotal = 0;
  let acceptable = 0;
  let low = 0;
  let medium = 0;

  for (const r of rows) {
    jobsUpdated += r.jobsUpdated;
    risksTotal += r.risksTotal;
    acceptable += r.acceptable;
    low += r.low;
    medium += r.medium;
  }

  const pcts = computeOrgSummaryPercentages({ acceptable, low, medium, risksTotal });
  return {
    jobsUpdated,
    risksTotal,
    acceptable,
    low,
    medium,
    ...pcts,
    complexCount: rows.length,
  };
}

export async function getOrgSummaryComplexReport(options?: {
  complexId?: string | null;
}): Promise<OrgSummaryComplexReportDto> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const [rawRows, auditRows, rolledBackRows] = await Promise.all([
    executeSql<{
      id: number | string;
      complex: string;
      matched_complex_id: string | null;
      jobs_updated: number | string;
      risks_total: number | string;
      acceptable: number | string;
      low: number | string;
      medium: number | string;
      source: string | null;
      updated_at: string | null;
    }>(`
      SELECT
        id,
        complex,
        matched_complex_id,
        jobs_updated,
        risks_total,
        acceptable,
        low,
        medium,
        source,
        updated_at::text AS updated_at
      FROM org_summary_complex
      ORDER BY id ASC;
    `),
    executeSql<{
      id: number | string;
      batch_id: string | null;
      entity_id: string;
      action: string;
      actor_role: string;
      reason: string | null;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
      created_at: string;
    }>(`
      SELECT
        id,
        batch_id,
        entity_id,
        action,
        actor_role,
        reason,
        before_json,
        after_json,
        created_at::text AS created_at
      FROM audit_log
      WHERE entity = 'org_summary_complex'
        AND action = 'update_org_summary_complex'
      ORDER BY id DESC
      LIMIT 15;
    `),
    executeSql<{ batch_id: string | null }>(`
      SELECT batch_id
      FROM audit_log
      WHERE entity = 'org_summary_complex'
        AND action = 'rollback_org_summary_complex';
    `),
  ]);

  const rolledBackBatches = new Set<string>();
  for (const rb of rolledBackRows) {
    if (rb.batch_id) {
      rolledBackBatches.add(rb.batch_id.replace(/^rollback:/, ''));
    }
  }

  const rows: OrgSummaryComplexRowDto[] = rawRows.map((r) => {
    const jobsUpdated = toInt(r.jobs_updated);
    const risksTotal = toInt(r.risks_total);
    const acceptable = toInt(r.acceptable);
    const low = toInt(r.low);
    const medium = toInt(r.medium);
    const pcts = computeOrgSummaryPercentages({ acceptable, low, medium, risksTotal });
    return {
      id: toInt(r.id),
      complex: String(r.complex || '').trim(),
      matchedComplexId: r.matched_complex_id || null,
      jobsUpdated,
      risksTotal,
      acceptable,
      low,
      medium,
      ...pcts,
      source: r.source || null,
      updatedAt: r.updated_at || null,
    };
  });

  const totals = computeOrgSummaryTotals(rows);
  const filterId = options?.complexId ? String(options.complexId).trim() : '';
  const filteredRows = filterId
    ? rows.filter((r) => r.matchedComplexId === filterId || String(r.id) === filterId)
    : rows;
  const filteredTotals = computeOrgSummaryTotals(filteredRows);

  let lastUpdatedAt: string | null = null;
  for (const r of rows) {
    if (r.updatedAt && (!lastUpdatedAt || new Date(r.updatedAt) > new Date(lastUpdatedAt))) {
      lastUpdatedAt = r.updatedAt;
    }
  }

  const recentEdits: OrgSummaryAuditEntryDto[] = auditRows.map((a) => ({
    id: toInt(a.id),
    batchId: a.batch_id || null,
    entityId: String(a.entity_id),
    action: a.action,
    actorRole: a.actor_role,
    reason: a.reason || null,
    beforeJson: a.before_json || null,
    afterJson: a.after_json || null,
    createdAt: a.created_at,
    isRolledBack: a.batch_id ? rolledBackBatches.has(a.batch_id) : false,
  }));

  const latestActiveEdit = recentEdits[0] || null;
  if (latestActiveEdit?.createdAt && (!lastUpdatedAt || new Date(latestActiveEdit.createdAt) > new Date(lastUpdatedAt))) {
    lastUpdatedAt = latestActiveEdit.createdAt;
  }

  return {
    rows,
    totals,
    filteredTotals,
    lastUpdatedAt,
    lastEditedBy: latestActiveEdit?.actorRole || null,
    lastEditBatchId: latestActiveEdit?.batchId || null,
    recentEdits,
  };
}

export interface UpdateOrgSummaryInput {
  id: number;
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  reason: string;
  actorRole: string;
}

export async function updateOrgSummaryComplexRow(input: UpdateOrgSummaryInput): Promise<{
  row: OrgSummaryComplexRowDto;
  batchId: string;
  auditId: number;
}> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const id = Math.floor(Number(input.id));
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('شناسه مجتمع نامعتبر است.');
  }

  const jobsUpdated = Number(input.jobsUpdated);
  const risksTotal = Number(input.risksTotal);
  const acceptable = Number(input.acceptable);
  const low = Number(input.low);
  const medium = Number(input.medium);

  for (const [label, val] of [
    ['تعداد مشاغل', jobsUpdated],
    ['کل ریسک‌ها', risksTotal],
    ['قابل قبول', acceptable],
    ['کم‌اهمیت', low],
    ['اهمیت متوسط', medium],
  ] as const) {
    if (!Number.isInteger(val) || val < 0) {
      throw new Error(`مقدار «${label}» باید عدد صحیح نامنفی باشد.`);
    }
  }

  if (acceptable + low + medium !== risksTotal) {
    throw new Error(
      `جمع سطوح (قابل قبول + کم‌اهمیت + اهمیت متوسط = ${acceptable + low + medium}) باید دقیقاً برابر کل ریسک‌ها (${risksTotal}) باشد.`
    );
  }

  const reason = String(input.reason || '').trim();
  if (!reason) {
    throw new Error('ثبت دلیل ویرایش الزامی است.');
  }

  const existingRows = await executeSql<{
    id: number;
    complex: string;
    matched_complex_id: string | null;
    jobs_updated: number;
    risks_total: number;
    acceptable: number;
    low: number;
    medium: number;
    source: string | null;
    updated_at: string | null;
  }>(
    `
      SELECT id, complex, matched_complex_id, jobs_updated, risks_total, acceptable, low, medium, source, updated_at::text AS updated_at
      FROM org_summary_complex
      WHERE id = $1
      LIMIT 1;
    `,
    [id]
  );

  const before = existingRows[0];
  if (!before) {
    throw new Error(`ردیف خلاصه رسمی برای شناسه ${id} یافت نشد.`);
  }

  const batchId = `org-summary-edit-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const actorRole = String(input.actorRole || 'admin').trim() || 'admin';

  await executeSql('BEGIN;');
  let updatedRow: {
    id: number;
    complex: string;
    matched_complex_id: string | null;
    jobs_updated: number;
    risks_total: number;
    acceptable: number;
    low: number;
    medium: number;
    source: string | null;
    updated_at: string | null;
  };
  let auditId = 0;

  try {
    const updatedRes = await executeSql<typeof updatedRow>(
      `
        UPDATE org_summary_complex
        SET
          jobs_updated = $1,
          risks_total = $2,
          acceptable = $3,
          low = $4,
          medium = $5,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $6
        RETURNING id, complex, matched_complex_id, jobs_updated, risks_total, acceptable, low, medium, source, updated_at::text AS updated_at;
      `,
      [jobsUpdated, risksTotal, acceptable, low, medium, id]
    );
    updatedRow = updatedRes[0];

    const auditRes = await executeSql<{ id: number }>(
      `
        INSERT INTO audit_log (
          entity,
          entity_id,
          action,
          actor_role,
          before_json,
          after_json,
          reason,
          origin,
          batch_id
        )
        VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, 'human', $8)
        RETURNING id;
      `,
      [
        'org_summary_complex',
        String(id),
        'update_org_summary_complex',
        actorRole,
        JSON.stringify(before),
        JSON.stringify(updatedRow),
        reason,
        batchId,
      ]
    );
    auditId = toInt(auditRes[0]?.id);
    await executeSql('COMMIT;');
  } catch (err) {
    await executeSql('ROLLBACK;').catch(() => undefined);
    throw err;
  }

  const pcts = computeOrgSummaryPercentages({ acceptable, low, medium, risksTotal });
  return {
    row: {
      id: toInt(updatedRow.id),
      complex: String(updatedRow.complex || '').trim(),
      matchedComplexId: updatedRow.matched_complex_id || null,
      jobsUpdated: toInt(updatedRow.jobs_updated),
      risksTotal: toInt(updatedRow.risks_total),
      acceptable: toInt(updatedRow.acceptable),
      low: toInt(updatedRow.low),
      medium: toInt(updatedRow.medium),
      ...pcts,
      source: updatedRow.source || null,
      updatedAt: updatedRow.updated_at || null,
    },
    batchId,
    auditId,
  };
}

export async function rollbackOrgSummaryComplexBatch(input: {
  batchId: string;
  actorRole: string;
  reason?: string;
}): Promise<{
  restoredCount: number;
  rolledBackBatchId: string;
  rollbackAuditBatchId: string;
}> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = String(input.batchId || '').trim();
  if (!batchId) {
    throw new Error('شناسه بسته (batch_id) برای بازگردانی الزامی است.');
  }

  const existingRollback = await executeSql<{ cnt: number | string }>(
    `
      SELECT COUNT(*)::int AS cnt
      FROM audit_log
      WHERE entity = 'org_summary_complex'
        AND action = 'rollback_org_summary_complex'
        AND batch_id = $1;
    `,
    [`rollback:${batchId}`]
  );
  if (toInt(existingRollback[0]?.cnt) > 0) {
    throw new Error(`بسته ${batchId} قبلاً بازگردانی شده است.`);
  }

  const logs = await executeSql<{
    id: number;
    entity_id: string;
    before_json: Record<string, unknown> | null;
    after_json: Record<string, unknown> | null;
  }>(
    `
      SELECT id, entity_id, before_json, after_json
      FROM audit_log
      WHERE entity = 'org_summary_complex'
        AND action = 'update_org_summary_complex'
        AND batch_id = $1
      ORDER BY id DESC;
    `,
    [batchId]
  );

  if (logs.length === 0) {
    throw new Error(`هیچ ویرایشی با شناسه ${batchId} یافت نشد.`);
  }

  const rollbackAuditBatchId = `rollback:${batchId}`;
  const actorRole = String(input.actorRole || 'admin').trim() || 'admin';
  const reason = String(input.reason || `بازگردانی ویرایش ${batchId}`).trim();

  let restoredCount = 0;
  await executeSql('BEGIN;');
  try {
    for (const log of logs) {
      const before = log.before_json;
      if (!before) continue;
      const targetId = toInt(log.entity_id);
      if (targetId <= 0) continue;

      const restoredRes = await executeSql<Record<string, unknown>>(
        `
          UPDATE org_summary_complex
          SET
            jobs_updated = $1,
            risks_total = $2,
            acceptable = $3,
            low = $4,
            medium = $5,
            updated_at = COALESCE($6::timestamptz, CURRENT_TIMESTAMP)
          WHERE id = $7
          RETURNING id, complex, matched_complex_id, jobs_updated, risks_total, acceptable, low, medium, source, updated_at::text AS updated_at;
        `,
        [
          toInt(before.jobs_updated),
          toInt(before.risks_total),
          toInt(before.acceptable),
          toInt(before.low),
          toInt(before.medium),
          typeof before.updated_at === 'string' ? before.updated_at : null,
          targetId,
        ]
      );

      if (restoredRes[0]) {
        restoredCount += 1;
        await executeSql(
          `
            INSERT INTO audit_log (
              entity,
              entity_id,
              action,
              actor_role,
              before_json,
              after_json,
              reason,
              origin,
              batch_id
            )
            VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, 'human', $8);
          `,
          [
            'org_summary_complex',
            String(targetId),
            'rollback_org_summary_complex',
            actorRole,
            JSON.stringify(log.after_json || null),
            JSON.stringify(restoredRes[0]),
            reason,
            rollbackAuditBatchId,
          ]
        );
      }
    }
    await executeSql('COMMIT;');
  } catch (err) {
    await executeSql('ROLLBACK;').catch(() => undefined);
    throw err;
  }

  return {
    restoredCount,
    rolledBackBatchId: batchId,
    rollbackAuditBatchId,
  };
}
