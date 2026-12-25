import { withDbTransaction, type SqlRow } from '../db/index.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import {
  buildJobFieldDiffEntries,
  loadJobFullSnapshotWithRunner,
  recordJobChange,
} from './jobChangeHistoryService.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import {
  computeStringSimilarity,
  normalizeBasicPersianText,
  normalizeJobTitleForMatching,
} from '../services/jobDeduplicationMatcher.ts';
import { ForbiddenScopeError } from './authService.ts';

export interface IncomingSafeImportRow {
  complex: string;
  unit: string;
  jobTitle: string;
  roleType?: string;
  workType?: string;
  workerCount?: number;
  segGroup?: string;
  exposureAgents?: string[];
  exposureDurationHours?: string;
  existingControls?: string;
  exposureNotes?: string;
}

export interface SafeImportResult {
  batchId: string;
  matchedJobsCount: number;
  queuedUnitsCount: number;
  queuedJobsCount: number;
  unmatchedComplexes: Array<{ rowIndex: number; complexName: string; unitName: string; jobTitle: string }>;
  queuedUnits: Array<{
    rowIndex: number;
    complexId: string;
    complexName: string;
    unitName: string;
    suggestedUnitName: string | null;
    queueId: number;
  }>;
  queuedJobs: Array<{
    rowIndex: number;
    complexName: string;
    unitName: string;
    jobTitle: string;
    candidateJobTitle: string | null;
    score: number;
    reason: string;
    queueId: number;
  }>;
  createdCount: number;
}

type ComplexRow = SqlRow & { id: string; name: string };
type ComplexAliasRow = SqlRow & { complex_id: string; alias_name: string };
type UnitRow = SqlRow & { id: string; complex_id: string; name: string };
type UnitAliasRow = SqlRow & { unit_id: string; alias_name: string; source_complex_id: string | null };
type JobRow = SqlRow & {
  id: string;
  complex_id: string;
  unit_id: string;
  title: string;
  worker_count: number;
  is_official: boolean;
};
type JobAliasRow = SqlRow & { job_id: string; alias_title: string; source_unit_id: string | null };

function normalizeOrgKey(raw: string): string {
  return normalizeBasicPersianText(raw)
    .replace(/^[;:،,.\-–—_/\\]+/, '')
    .replace(/[;:،,.\-–—_/\\]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Safe Stage-3 import pipeline:
 * - Resolves complexes via active `exposure_complexes` + `complex_alias`
 * - Resolves units via active `exposure_units` + `unit_alias`
 * - Resolves jobs via `normalizeJobTitleForMatching` + `job_alias`
 * - NEVER silently creates a new complex, unit, or job. Unmatched/ambiguous entries go to review queues.
 */
export async function safeImportExposureRows(
  rows: IncomingSafeImportRow[],
  options?: {
    actorRole?: string;
    actorUserId?: number | null;
    actorUsername?: string | null;
    allowedComplexIds?: string[] | null;
  }
): Promise<SafeImportResult> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const batchId = `import-review-${stamp}`;
  const actorRole = options?.actorRole || 'expert';
  const actorUserId = options?.actorUserId ?? null;
  const actorUsername = options?.actorUsername ?? null;

  const result: SafeImportResult = {
    batchId,
    matchedJobsCount: 0,
    queuedUnitsCount: 0,
    queuedJobsCount: 0,
    unmatchedComplexes: [],
    queuedUnits: [],
    queuedJobs: [],
    createdCount: 0,
  };

  await withDbTransaction(async (run) => {
    const complexes = await run<ComplexRow>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE;`
    );
    const complexAliases = await run<ComplexAliasRow>(
      `SELECT complex_id, alias_name FROM complex_alias;`
    );
    const units = await run<UnitRow>(
      `SELECT id, complex_id, name FROM exposure_units WHERE is_active = TRUE;`
    );
    const unitAliases = await run<UnitAliasRow>(
      `SELECT unit_id, alias_name, source_complex_id FROM unit_alias;`
    );
    const jobs = await run<JobRow>(
      `SELECT id, complex_id, unit_id, title, worker_count, is_official FROM exposure_jobs WHERE is_active = TRUE;`
    );
    const jobAliases = await run<JobAliasRow>(
      `SELECT job_id, alias_title, source_unit_id FROM job_alias;`
    );

    const complexByKey = new Map<string, ComplexRow>();
    const complexById = new Map<string, ComplexRow>();
    for (const c of complexes) {
      complexById.set(c.id, c);
      complexByKey.set(normalizeOrgKey(c.name), c);
    }
    for (const ca of complexAliases) {
      const target = complexById.get(ca.complex_id);
      if (target) complexByKey.set(normalizeOrgKey(ca.alias_name), target);
    }

    const unitById = new Map<string, UnitRow>();
    const unitByComplexAndKey = new Map<string, UnitRow>();
    for (const u of units) {
      unitById.set(u.id, u);
      unitByComplexAndKey.set(`${u.complex_id}::${normalizeOrgKey(u.name)}`, u);
    }
    for (const ua of unitAliases) {
      const target = unitById.get(ua.unit_id);
      if (target) {
        const key = normalizeOrgKey(ua.alias_name);
        unitByComplexAndKey.set(`${target.complex_id}::${key}`, target);
        if (ua.source_complex_id) {
          unitByComplexAndKey.set(`${ua.source_complex_id}::${key}`, target);
        }
      }
    }

    const jobById = new Map<string, JobRow>();
    const jobsByUnit = new Map<string, JobRow[]>();
    const jobAliasKeysByUnit = new Map<string, Map<string, JobRow[]>>();
    const companyNames = complexes.map((c) => c.name);

    for (const j of jobs) {
      jobById.set(j.id, j);
      const list = jobsByUnit.get(j.unit_id) || [];
      list.push(j);
      jobsByUnit.set(j.unit_id, list);
    }
    for (const ja of jobAliases) {
      const target = jobById.get(ja.job_id);
      if (!target) continue;
      const unitObj = unitById.get(target.unit_id);
      const norm = normalizeJobTitleForMatching(ja.alias_title, {
        unitNames: unitObj ? [unitObj.name] : [],
        companyNames,
      });
      if (!norm) continue;
      const map = jobAliasKeysByUnit.get(target.unit_id) || new Map<string, JobRow[]>();
      const existing = map.get(norm) || [];
      if (!existing.some((x) => x.id === target.id)) existing.push(target);
      map.set(norm, existing);
      jobAliasKeysByUnit.set(target.unit_id, map);
    }

    // Atomic pre-flight complex scope validation for scoped users:
    // If ANY row resolves to a complex outside allowedComplexIds (or cannot be resolved),
    // abort the entire import with 403 before ANY row is written.
    if (Array.isArray(options?.allowedComplexIds)) {
      const allowedSet = new Set(options.allowedComplexIds);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const rawComplex = String(row.complex || '').trim();
        const rawUnit = String(row.unit || '').trim();
        const rawJob = String(row.jobTitle || '').trim();
        if (!rawComplex && !rawUnit && !rawJob) continue;
        if (!rawComplex) {
          throw new ForbiddenScopeError(
            `ردیف ${i + 1}: نام مجتمع مشخص نیست؛ برای کاربر محدودشده کل عملیات لغو شد.`
          );
        }
        const matchedComplex =
          complexById.get(rawComplex) || complexByKey.get(normalizeOrgKey(rawComplex));
        if (!matchedComplex || !allowedSet.has(matchedComplex.id)) {
          throw new ForbiddenScopeError(
            `ردیف ${i + 1}: مجتمع «${rawComplex}» خارج از دامنهٔ مجاز شماست؛ هیچ داده‌ای ذخیره نشد.`
          );
        }
      }
    }

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const rawComplex = String(row.complex || '').trim();
      const rawUnit = String(row.unit || '').trim();
      const rawJob = String(row.jobTitle || '').trim();
      if (!rawComplex || !rawUnit || !rawJob) continue;

      // 1. Strict complex resolution (active complexes + complex_alias)
      const matchedComplex = complexByKey.get(normalizeOrgKey(rawComplex));
      if (!matchedComplex) {
        result.unmatchedComplexes.push({
          rowIndex: i + 1,
          complexName: rawComplex,
          unitName: rawUnit,
          jobTitle: rawJob,
        });
        await run(
          `
          INSERT INTO audit_log (entity, entity_id, action, actor_role, actor_user_id, actor_username, after_json, reason, origin, batch_id)
          VALUES ('import_row', $1, 'skip_unknown_complex', $2, $3, $4, $5::jsonb, $6, 'safe_import', $7);
          `,
          [
            `row-${i + 1}`,
            actorRole,
            actorUserId,
            actorUsername,
            JSON.stringify({ complex: rawComplex, unit: rawUnit, jobTitle: rawJob }),
            `مجتمع «${rawComplex}» در فهرست فعال یا complex_alias یافت نشد؛ از ساخت بی‌صدا جلوگیری شد.`,
            batchId,
          ]
        );
        continue;
      }

      // 2. Unit resolution (active units + unit_alias) — unmatched goes to unit_mapping_review_queue
      const matchedUnit = unitByComplexAndKey.get(`${matchedComplex.id}::${normalizeOrgKey(rawUnit)}`);
      if (!matchedUnit) {
        const complexUnits = units.filter((u) => u.complex_id === matchedComplex.id);
        let bestUnit: { unit: UnitRow; score: number } | null = null;
        for (const cand of complexUnits) {
          const score = computeStringSimilarity(normalizeOrgKey(rawUnit), normalizeOrgKey(cand.name));
          if (!bestUnit || score > bestUnit.score) {
            bestUnit = { unit: cand, score };
          }
        }
        const suggestedUnit = bestUnit && bestUnit.score >= 0.45 ? bestUnit.unit : null;

        const reason = `واحد «${rawUnit}» در مجتمع «${matchedComplex.name}» یا unit_alias یافت نشد؛ از ساخت بی‌صدا جلوگیری و برای بررسی ثبت شد.`;
        const [qInserted] = await run<SqlRow & { id: number }>(
          `
          INSERT INTO audit_log (
            entity, entity_id, action, actor_role, actor_user_id, actor_username, after_json, reason, origin, batch_id
          ) VALUES ('import_review_queue', $1, 'queue_unmatched_unit', $2, $3, $4, $5::jsonb, $6, 'safe_import', $7)
          RETURNING id;
          `,
          [
            `IMP-UNIT-${stamp}-${i + 1}`,
            actorRole,
            actorUserId,
            actorUsername,
            JSON.stringify({
              complexId: matchedComplex.id,
              complexName: matchedComplex.name,
              unitName: rawUnit,
              jobTitle: rawJob,
              suggestedUnitId: suggestedUnit?.id ?? null,
              suggestedUnitName: suggestedUnit?.name ?? null,
              status: 'pending',
            }),
            reason,
            batchId,
          ]
        );

        result.queuedUnits.push({
          rowIndex: i + 1,
          complexId: matchedComplex.id,
          complexName: matchedComplex.name,
          unitName: rawUnit,
          suggestedUnitName: suggestedUnit?.name ?? null,
          queueId: Number(qInserted?.id ?? 0),
        });
        result.queuedUnitsCount += 1;
        continue;
      }

      // 3. Job resolution (normalizeJobTitleForMatching + job_alias)
      const normJobTitle = normalizeJobTitleForMatching(rawJob, {
        unitNames: [matchedUnit.name],
        companyNames,
      });
      const unitJobs = jobsByUnit.get(matchedUnit.id) || [];
      const exactTitleMatches = unitJobs.filter(
        (j) =>
          normalizeJobTitleForMatching(j.title, {
            unitNames: [matchedUnit.name],
            companyNames,
          }) === normJobTitle
      );
      const aliasMatches = jobAliasKeysByUnit.get(matchedUnit.id)?.get(normJobTitle) || [];

      const uniqueMatchesMap = new Map<string, JobRow>();
      for (const m of [...exactTitleMatches, ...aliasMatches]) {
        uniqueMatchesMap.set(m.id, m);
      }
      const uniqueMatches = Array.from(uniqueMatchesMap.values());

      if (uniqueMatches.length === 1) {
        const matchedJob = uniqueMatches[0];
        // Safe update of non-destructive fields only (preserve official worker_count)
        if (row.roleType || row.workType || row.existingControls || row.exposureNotes) {
          const beforeSnap = await loadJobFullSnapshotWithRunner(run, matchedJob.id);
          await run(
            `
            UPDATE exposure_jobs
            SET role_type = COALESCE(NULLIF($2, ''), role_type),
                work_type = COALESCE(NULLIF($3, ''), work_type),
                existing_controls = COALESCE(NULLIF($4, ''), existing_controls),
                exposure_notes = COALESCE(NULLIF($5, ''), exposure_notes),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [
              matchedJob.id,
              String(row.roleType || '').trim(),
              String(row.workType || '').trim(),
              String(row.existingControls || '').trim(),
              String(row.exposureNotes || '').trim(),
            ]
          );
          const afterSnap = await loadJobFullSnapshotWithRunner(run, matchedJob.id);
          if (beforeSnap.job && afterSnap.job) {
            const diffEntries = buildJobFieldDiffEntries(beforeSnap.job, afterSnap.job);
            if (diffEntries.length > 0) {
              await recordJobChange(run, {
                jobId: matchedJob.id,
                entries: diffEntries,
                source: 'excel_import',
                batchId,
                actorUserId,
                actorUsername,
                actorRole,
                reason: `درون‌ریزی امن از فایل اکسل (ردیف ${i + 1}: «${rawJob}»)`,
              });
            }
          }
          await run(
            `
            INSERT INTO audit_log (entity, entity_id, action, actor_role, actor_user_id, actor_username, after_json, reason, origin, batch_id)
            VALUES ('exposure_jobs', $1, 'safe_import_update', $2, $3, $4, $5::jsonb, $6, 'safe_import', $7);
            `,
            [
              matchedJob.id,
              actorRole,
              actorUserId,
              actorUsername,
              JSON.stringify({ incomingTitle: rawJob, normalized: normJobTitle }),
              `تطبیق خودکار درون‌ریزی «${rawJob}» با شغل موجود «${matchedJob.title}» (بدون ساخت تکراری).`,
              batchId,
            ]
          );
        }
        result.matchedJobsCount += 1;
        continue;
      }

      // Ambiguous or unmatched job -> queue in job_matching_review_queue (NO silent creation!)
      const scored = unitJobs
        .map((cand) => ({
          job: cand,
          score: computeStringSimilarity(
            normJobTitle,
            normalizeJobTitleForMatching(cand.title, {
              unitNames: [matchedUnit.name],
              companyNames,
            })
          ),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 4);

      const best = uniqueMatches.length > 1
        ? { job: uniqueMatches[0], score: 1 }
        : scored[0] || null;
      const reason =
        uniqueMatches.length > 1
          ? `درون‌ریزی (نیازمند بررسی): ${uniqueMatches.length} کاندیدا با عنوان نرمال‌شده‌ی «${normJobTitle}» — کاندیداها: ${uniqueMatches
              .map((j) => `${j.title} [${j.worker_count} نفر، امتیاز 1.00]`)
              .join(' | ')}`
          : best
          ? `درون‌ریزی (نیازمند بررسی): عدم تطبیق قطعی برای «${rawJob}»؛ از ساخت بی‌صدا جلوگیری شد — کاندیداها: ${scored
              .filter((s) => s.score >= 0.35)
              .map((s) => `${s.job.title} [${s.job.worker_count} نفر، امتیاز ${s.score.toFixed(2)}]`)
              .join(' | ') || `${best.job.title} [${best.job.worker_count} نفر، امتیاز ${best.score.toFixed(2)}]`}`
          : `درون‌ریزی (نیازمند بررسی): هیچ شغلی در واحد «${matchedUnit.name}» برای تطبیق با «${rawJob}» یافت نشد؛ از ساخت بی‌صدا جلوگیری شد.`;

      const [jqInserted] = await run<SqlRow & { id: number }>(
        `
        INSERT INTO audit_log (
          entity, entity_id, action, actor_role, actor_user_id, actor_username, after_json, reason, origin, batch_id
        ) VALUES ('import_review_queue', $1, 'queue_unmatched_or_ambiguous_job', $2, $3, $4, $5::jsonb, $6, 'safe_import', $7)
        RETURNING id;
        `,
        [
          `IMP-JOB-${stamp}-${i + 1}`,
          actorRole,
          actorUserId,
          actorUsername,
          JSON.stringify({
            complexId: matchedComplex.id,
            complexName: matchedComplex.name,
            unitId: matchedUnit.id,
            unitName: matchedUnit.name,
            profileJobTitle: rawJob,
            profileHeadcount: Math.max(0, Number(row.workerCount) || 0),
            candidateOfficialJobId: best?.job.id ?? null,
            candidateOfficialJobTitle: best?.job.title ?? null,
            candidateOfficialHeadcount: best?.job.worker_count ?? null,
            matchScore: best ? Number(best.score.toFixed(3)) : 0,
            status: 'pending',
          }),
          reason,
          batchId,
        ]
      );

      result.queuedJobs.push({
        rowIndex: i + 1,
        complexName: matchedComplex.name,
        unitName: matchedUnit.name,
        jobTitle: rawJob,
        candidateJobTitle: best?.job.title ?? null,
        score: best ? Number(best.score.toFixed(3)) : 0,
        reason,
        queueId: Number(jqInserted?.id ?? 0),
      });
      result.queuedJobsCount += 1;
    }
  });

  return result;
}
