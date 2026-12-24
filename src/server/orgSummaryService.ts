import crypto from 'node:crypto';
import { executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';

export const ARCHIVE_COMPLEX_SOURCE_LABEL = 'برگه‌ی خلاصه (آرشیو)';
export const ASSESSMENT_SOURCE_LABEL = 'org_summary_assessment';

export interface OrgSummaryComplexRowDto {
  id: number;
  complex: string;
  matchedComplexId: string | null;
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  source: string | null;
  updatedAt: string | null;
  archiveJobsUpdated?: number;
  archiveRisksTotal?: number;
  archiveAcceptable?: number;
  archiveLow?: number;
  archiveMedium?: number;
}

export interface OrgSummaryComplexTotalsDto {
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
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
  sourceTable: 'org_summary_assessment';
  archiveSourceLabel: string;
  rows: OrgSummaryComplexRowDto[];
  totals: OrgSummaryComplexTotalsDto;
  filteredTotals: OrgSummaryComplexTotalsDto;
  archiveRows: OrgSummaryComplexRowDto[];
  archiveTotals: OrgSummaryComplexTotalsDto;
  lastUpdatedAt: string | null;
  lastEditedBy: string | null;
  lastEditBatchId: string | null;
  recentEdits: OrgSummaryAuditEntryDto[];
}

export interface OrgSummaryAssessmentRowDto {
  id: number;
  complex: string;
  unit: string | null;
  job: string;
  matchedComplexId: string | null;
  matchedUnitId: string | null;
  matchedJobId: string | null;
  matchStatus: string;
  employeesOfficial: number;
  employeesContract: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  source: string | null;
  updatedAt: string | null;
}

function toInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

function roundPct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/**
 * Computes 3-segment percentages for acceptable/low/medium.
 * Uses levelSum (= acceptable + low + medium) as denominator so bars always stay within 100%
 * even when source Excel rows have acceptable + low + medium != risks_total (e.g. پشتیبانی خدمات).
 */
export function computeOrgSummaryPercentages(counts: {
  acceptable: number;
  low: number;
  medium: number;
  risksTotal: number;
}): { acceptablePct: number; lowPct: number; mediumPct: number } {
  const levelSum = counts.acceptable + counts.low + counts.medium;
  const denom = levelSum > 0 ? levelSum : counts.risksTotal;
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

  const levelSum = acceptable + low + medium;
  const levelSumDiff = levelSum - risksTotal;
  const pcts = computeOrgSummaryPercentages({ acceptable, low, medium, risksTotal });
  return {
    jobsUpdated,
    risksTotal,
    acceptable,
    low,
    medium,
    levelSum,
    levelSumDiff,
    ...pcts,
    complexCount: rows.length,
  };
}

/**
 * Returns Official View aggregated dynamically from `org_summary_assessment` (primary source of truth),
 * plus `archiveRows`/`archiveTotals` from `org_summary_complex` strictly for side-by-side comparison.
 */
export async function getOrgSummaryComplexReport(options?: {
  complexId?: string | null;
  allowedComplexIds?: string[] | null;
}): Promise<OrgSummaryComplexReportDto> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const [assessmentAggRows, archiveRawRows, auditRows, rolledBackRows] = await Promise.all([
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
        MIN(id)::int AS id,
        complex,
        matched_complex_id,
        COUNT(*)::int AS jobs_updated,
        SUM(COALESCE(risks_total, 0))::int AS risks_total,
        SUM(COALESCE(acceptable, 0))::int AS acceptable,
        SUM(COALESCE(low, 0))::int AS low,
        SUM(COALESCE(medium, 0))::int AS medium,
        MAX(source) AS source,
        MAX(updated_at)::text AS updated_at
      FROM org_summary_assessment
      GROUP BY complex, matched_complex_id
      ORDER BY MIN(id) ASC;
    `),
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
      WHERE entity = 'org_summary_assessment'
        AND action = 'update_org_summary_assessment'
      ORDER BY id DESC
      LIMIT 20;
    `),
    executeSql<{ batch_id: string | null }>(`
      SELECT batch_id
      FROM audit_log
      WHERE entity = 'org_summary_assessment'
        AND action = 'rollback_org_summary_assessment';
    `),
  ]);

  const rolledBackBatches = new Set<string>();
  for (const rb of rolledBackRows) {
    if (rb.batch_id) {
      rolledBackBatches.add(rb.batch_id.replace(/^rollback:/, ''));
    }
  }

  const archiveRows: OrgSummaryComplexRowDto[] = archiveRawRows.map((r) => {
    const jobsUpdated = toInt(r.jobs_updated);
    const risksTotal = toInt(r.risks_total);
    const acceptable = toInt(r.acceptable);
    const low = toInt(r.low);
    const medium = toInt(r.medium);
    const levelSum = acceptable + low + medium;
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
      levelSum,
      levelSumDiff: levelSum - risksTotal,
      ...pcts,
      source: r.source || ARCHIVE_COMPLEX_SOURCE_LABEL,
      updatedAt: r.updated_at || null,
    };
  });

  const archiveByComplexId = new Map<string, OrgSummaryComplexRowDto>();
  const archiveByComplexName = new Map<string, OrgSummaryComplexRowDto>();
  for (const ar of archiveRows) {
    if (ar.matchedComplexId) archiveByComplexId.set(ar.matchedComplexId, ar);
    archiveByComplexName.set(ar.complex, ar);
  }

  const rows: OrgSummaryComplexRowDto[] = assessmentAggRows.map((r) => {
    const complexName = String(r.complex || '').trim();
    const matchedComplexId = r.matched_complex_id || null;
    const jobsUpdated = toInt(r.jobs_updated);
    const risksTotal = toInt(r.risks_total);
    const acceptable = toInt(r.acceptable);
    const low = toInt(r.low);
    const medium = toInt(r.medium);
    const levelSum = acceptable + low + medium;
    const pcts = computeOrgSummaryPercentages({ acceptable, low, medium, risksTotal });
    const arch =
      (matchedComplexId ? archiveByComplexId.get(matchedComplexId) : undefined) ||
      archiveByComplexName.get(complexName);

    return {
      id: toInt(r.id),
      complex: complexName,
      matchedComplexId,
      jobsUpdated,
      risksTotal,
      acceptable,
      low,
      medium,
      levelSum,
      levelSumDiff: levelSum - risksTotal,
      ...pcts,
      source: 'ردیف‌های شیت مجتمع‌ها (org_summary_assessment)',
      updatedAt: r.updated_at || null,
      archiveJobsUpdated: arch?.jobsUpdated,
      archiveRisksTotal: arch?.risksTotal,
      archiveAcceptable: arch?.acceptable,
      archiveLow: arch?.low,
      archiveMedium: arch?.medium,
    };
  });

  const allowedSet = Array.isArray(options?.allowedComplexIds)
    ? new Set(options.allowedComplexIds)
    : null;
  const scopedRows = allowedSet
    ? rows.filter((r) => Boolean(r.matchedComplexId && allowedSet.has(r.matchedComplexId)))
    : rows;
  const scopedArchiveRows = allowedSet
    ? archiveRows.filter((r) => Boolean(r.matchedComplexId && allowedSet.has(r.matchedComplexId)))
    : archiveRows;

  const totals = computeOrgSummaryTotals(scopedRows);
  const archiveTotals = computeOrgSummaryTotals(scopedArchiveRows);
  const filterId = options?.complexId ? String(options.complexId).trim() : '';
  const filteredRows = filterId
    ? scopedRows.filter((r) => r.matchedComplexId === filterId || String(r.id) === filterId)
    : scopedRows;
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
  if (
    latestActiveEdit?.createdAt &&
    (!lastUpdatedAt || new Date(latestActiveEdit.createdAt) > new Date(lastUpdatedAt))
  ) {
    lastUpdatedAt = latestActiveEdit.createdAt;
  }

  return {
    sourceTable: 'org_summary_assessment',
    archiveSourceLabel: ARCHIVE_COMPLEX_SOURCE_LABEL,
    rows: scopedRows,
    totals,
    filteredTotals,
    archiveRows: scopedArchiveRows,
    archiveTotals,
    lastUpdatedAt,
    lastEditedBy: latestActiveEdit?.actorRole || null,
    lastEditBatchId: latestActiveEdit?.batchId || null,
    recentEdits,
  };
}

export async function getOrgSummaryAssessmentRows(options?: {
  complexId?: string | null;
  allowedComplexIds?: string[] | null;
}): Promise<{ rows: OrgSummaryAssessmentRowDto[]; totalCount: number }> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const filterComplexId = options?.complexId ? String(options.complexId).trim() : '';
  const conds: string[] = [];
  const params: Array<string | string[]> = [];
  let pIdx = 1;
  if (Array.isArray(options?.allowedComplexIds)) {
    if (options.allowedComplexIds.length === 0) {
      conds.push(`1 = 0`);
    } else {
      conds.push(`matched_complex_id = ANY($${pIdx++}::text[])`);
      params.push(options.allowedComplexIds);
    }
  }
  if (filterComplexId) {
    conds.push(`matched_complex_id = $${pIdx++}`);
    params.push(filterComplexId);
  }
  const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';

  const rawRows = await executeSql<{
    id: number | string;
    complex: string;
    unit: string | null;
    job: string;
    matched_complex_id: string | null;
    matched_unit_id: string | null;
    matched_job_id: string | null;
    match_status: string;
    employees_official: number | string;
    employees_contract: number | string;
    risks_total: number | string;
    acceptable: number | string;
    low: number | string;
    medium: number | string;
    source: string | null;
    updated_at: string | null;
  }>(
    `
      SELECT
        id, complex, unit, job,
        matched_complex_id, matched_unit_id, matched_job_id, match_status,
        employees_official, employees_contract,
        risks_total, acceptable, low, medium,
        source, updated_at::text AS updated_at
      FROM org_summary_assessment
      ${whereClause}
      ORDER BY complex ASC, unit ASC NULLS LAST, job ASC, id ASC;
    `,
    params
  );

  const rows: OrgSummaryAssessmentRowDto[] = rawRows.map((r) => {
    const risksTotal = toInt(r.risks_total);
    const acceptable = toInt(r.acceptable);
    const low = toInt(r.low);
    const medium = toInt(r.medium);
    const levelSum = acceptable + low + medium;
    return {
      id: toInt(r.id),
      complex: String(r.complex || '').trim(),
      unit: r.unit ? String(r.unit).trim() : null,
      job: String(r.job || '').trim(),
      matchedComplexId: r.matched_complex_id || null,
      matchedUnitId: r.matched_unit_id || null,
      matchedJobId: r.matched_job_id || null,
      matchStatus: String(r.match_status || 'unmatched'),
      employeesOfficial: toInt(r.employees_official),
      employeesContract: toInt(r.employees_contract),
      risksTotal,
      acceptable,
      low,
      medium,
      levelSum,
      levelSumDiff: levelSum - risksTotal,
      source: r.source || null,
      updatedAt: r.updated_at || null,
    };
  });

  return { rows, totalCount: rows.length };
}

export interface UpdateOrgSummaryAssessmentInput {
  id: number;
  employeesOfficial: number;
  employeesContract: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  reason: string;
  actorRole: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
}

export async function updateOrgSummaryAssessmentRow(
  input: UpdateOrgSummaryAssessmentInput
): Promise<{
  row: OrgSummaryAssessmentRowDto;
  batchId: string;
  auditId: number;
}> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const id = Math.floor(Number(input.id));
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('شناسه ردیف شغل نامعتبر است.');
  }

  const employeesOfficial = Number(input.employeesOfficial);
  const employeesContract = Number(input.employeesContract);
  const risksTotal = Number(input.risksTotal);
  const acceptable = Number(input.acceptable);
  const low = Number(input.low);
  const medium = Number(input.medium);

  for (const [label, val] of [
    ['نفرات رسمی', employeesOfficial],
    ['نفرات پیمانکاری', employeesContract],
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
    unit: string | null;
    job: string;
    matched_complex_id: string | null;
    matched_unit_id: string | null;
    matched_job_id: string | null;
    match_status: string;
    employees_official: number;
    employees_contract: number;
    risks_total: number;
    acceptable: number;
    low: number;
    medium: number;
    source: string | null;
    updated_at: string | null;
  }>(
    `
      SELECT id, complex, unit, job, matched_complex_id, matched_unit_id, matched_job_id, match_status,
             employees_official, employees_contract, risks_total, acceptable, low, medium, source,
             updated_at::text AS updated_at
      FROM org_summary_assessment
      WHERE id = $1
      LIMIT 1;
    `,
    [id]
  );

  const before = existingRows[0];
  if (!before) {
    throw new Error(`ردیف org_summary_assessment با شناسه ${id} یافت نشد.`);
  }

  const batchId = `org-assessment-edit-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const actorRole = String(input.actorRole || 'admin').trim() || 'admin';

  await executeSql('BEGIN;');
  let updatedRow: typeof before;
  let auditId = 0;

  try {
    const updatedRes = await executeSql<typeof before>(
      `
        UPDATE org_summary_assessment
        SET
          employees_official = $1,
          employees_contract = $2,
          risks_total = $3,
          acceptable = $4,
          low = $5,
          medium = $6,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $7
        RETURNING id, complex, unit, job, matched_complex_id, matched_unit_id, matched_job_id, match_status,
                  employees_official, employees_contract, risks_total, acceptable, low, medium, source,
                  updated_at::text AS updated_at;
      `,
      [employeesOfficial, employeesContract, risksTotal, acceptable, low, medium, id]
    );
    updatedRow = updatedRes[0];

    const auditRes = await executeSql<{ id: number }>(
      `
        INSERT INTO audit_log (
          entity,
          entity_id,
          action,
          actor_role,
          actor_user_id,
          actor_username,
          before_json,
          after_json,
          reason,
          origin,
          batch_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, 'human', $10)
        RETURNING id;
      `,
      [
        'org_summary_assessment',
        String(id),
        'update_org_summary_assessment',
        actorRole,
        input.actorUserId ?? null,
        input.actorUsername ?? null,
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

  const levelSum = toInt(updatedRow.acceptable) + toInt(updatedRow.low) + toInt(updatedRow.medium);
  return {
    row: {
      id: toInt(updatedRow.id),
      complex: String(updatedRow.complex || '').trim(),
      unit: updatedRow.unit ? String(updatedRow.unit).trim() : null,
      job: String(updatedRow.job || '').trim(),
      matchedComplexId: updatedRow.matched_complex_id || null,
      matchedUnitId: updatedRow.matched_unit_id || null,
      matchedJobId: updatedRow.matched_job_id || null,
      matchStatus: String(updatedRow.match_status || 'unmatched'),
      employeesOfficial: toInt(updatedRow.employees_official),
      employeesContract: toInt(updatedRow.employees_contract),
      risksTotal: toInt(updatedRow.risks_total),
      acceptable: toInt(updatedRow.acceptable),
      low: toInt(updatedRow.low),
      medium: toInt(updatedRow.medium),
      levelSum,
      levelSumDiff: levelSum - toInt(updatedRow.risks_total),
      source: updatedRow.source || null,
      updatedAt: updatedRow.updated_at || null,
    },
    batchId,
    auditId,
  };
}

export async function rollbackOrgSummaryAssessmentBatch(input: {
  batchId: string;
  actorRole: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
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
      WHERE entity = 'org_summary_assessment'
        AND action = 'rollback_org_summary_assessment'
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
      WHERE entity = 'org_summary_assessment'
        AND action = 'update_org_summary_assessment'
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
          UPDATE org_summary_assessment
          SET
            employees_official = $1,
            employees_contract = $2,
            risks_total = $3,
            acceptable = $4,
            low = $5,
            medium = $6,
            updated_at = COALESCE($7::timestamptz, CURRENT_TIMESTAMP)
          WHERE id = $8
          RETURNING id, complex, unit, job, employees_official, employees_contract, risks_total, acceptable, low, medium, source, updated_at::text AS updated_at;
        `,
        [
          toInt(before.employees_official),
          toInt(before.employees_contract),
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
              actor_user_id,
              actor_username,
              before_json,
              after_json,
              reason,
              origin,
              batch_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, 'human', $10);
          `,
          [
            'org_summary_assessment',
            String(targetId),
            'rollback_org_summary_assessment',
            actorRole,
            input.actorUserId ?? null,
            input.actorUsername ?? null,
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

// =========================================================================
// Legacy archive helpers for org_summary_complex (kept intact for rollback)
// =========================================================================

export interface UpdateOrgSummaryInput {
  id: number;
  jobsUpdated: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  reason: string;
  actorRole: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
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
    throw new Error(`ردیف آرشیو برای شناسه ${id} یافت نشد.`);
  }

  const batchId = `org-summary-edit-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const actorRole = String(input.actorRole || 'admin').trim() || 'admin';

  await executeSql('BEGIN;');
  let updatedRow: typeof before;
  let auditId = 0;

  try {
    const updatedRes = await executeSql<typeof before>(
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
          actor_user_id,
          actor_username,
          before_json,
          after_json,
          reason,
          origin,
          batch_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, 'human', $10)
        RETURNING id;
      `,
      [
        'org_summary_complex',
        String(id),
        'update_org_summary_complex',
        actorRole,
        input.actorUserId ?? null,
        input.actorUsername ?? null,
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

  const levelSum = acceptable + low + medium;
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
      levelSum,
      levelSumDiff: levelSum - toInt(updatedRow.risks_total),
      ...pcts,
      source: updatedRow.source || ARCHIVE_COMPLEX_SOURCE_LABEL,
      updatedAt: updatedRow.updated_at || null,
    },
    batchId,
    auditId,
  };
}

export async function rollbackOrgSummaryComplexBatch(input: {
  batchId: string;
  actorRole: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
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
        AND action IN ('update_org_summary_complex', 'archive_org_summary_complex_label')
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
            source = COALESCE($6, source),
            updated_at = COALESCE($7::timestamptz, CURRENT_TIMESTAMP)
          WHERE id = $8
          RETURNING id, complex, matched_complex_id, jobs_updated, risks_total, acceptable, low, medium, source, updated_at::text AS updated_at;
        `,
        [
          toInt(before.jobs_updated),
          toInt(before.risks_total),
          toInt(before.acceptable),
          toInt(before.low),
          toInt(before.medium),
          typeof before.source === 'string' ? before.source : null,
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
              actor_user_id,
              actor_username,
              before_json,
              after_json,
              reason,
              origin,
              batch_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, 'human', $10);
          `,
          [
            'org_summary_complex',
            String(targetId),
            'rollback_org_summary_complex',
            actorRole,
            input.actorUserId ?? null,
            input.actorUsername ?? null,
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
