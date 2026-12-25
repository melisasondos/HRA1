import {
  checkpointDatabase,
  executeSql,
  type SqlParam,
  withDbTransaction,
} from '../db/index.ts';
import { waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import {
  buildUnionKey,
  findCatalogItem,
} from '../db/cohraExposureCatalog.ts';
import { localDb } from '../db/localDb.ts';
import {
  computeAssessmentSourceHash,
  ensureRelationalCohraSchema,
  extractNormalizedFactorsForJob,
} from '../db/relationalCohraSync.ts';
import { calculateRealCohraFactorAssessment } from '../services/cohraExposureCalculator.ts';
import {
  isGarbageOrControlAgentName,
  matchAgentToCatalog,
} from '../services/hseFormPdfImportService.ts';
import { invalidateHomeSummaryCache } from './homeSummaryService.ts';
import {
  buildJobHistoryBatchId,
  formatRiskRankFa,
  recordJobChange,
  type JobChangeActorContext,
  type JobChangeEntryInput,
} from './jobChangeHistoryService.ts';
import type {
  ActivityExposureItem,
  CohraWorksheetRowValues,
  FiveHazardCategory,
} from '../types.ts';

function normalizeAgentKey(name: string): string {
  return String(name || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface CohraRecalculateDiagnostics {
  summary: {
    exposuresTotal: number;
    exposuresCatalogKeyUpdated: number;
    factorRowsTotal: number;
    factorRowsUpdated: number;
    factorRowsInsertedForSplitAgents: number;
    factorRowsManualPreserved: number;
    factorRowsMeasured: number;
    factorRowsCatalogDefault: number;
    assessmentsSourceHashUpdated: number;
    localJsonJobsUpdated: number;
  };
  crossTab: {
    rows: Array<{
      initialLevelRank: number | null;
      levelLabelFa: string;
      evaluationText: string;
      rowCount: number;
    }>;
    contradictionsCount: number;
    contradictionsSample: Array<{
      factorResultId: number;
      jobTitle: string;
      category: string;
      factorName: string;
      measuredText: string | null;
      oel: number | null;
      initialLevelRank: number | null;
      evaluationText: string;
      levelBasis: string | null;
      reason: string;
    }>;
  };
  categoryDistribution: Array<{
    category: string;
    rank1: number;
    rank2: number;
    rank3: number;
    rank4: number;
    rank5: number;
    unassessed: number;
    total: number;
  }>;
  unknownAgents: Array<{
    category: string;
    agentName: string;
    rowCount: number;
    isGarbageOrControl: boolean;
    sampleEvaluationText: string | null;
  }>;
  noiseSamples: Array<{
    factorResultId: number;
    jobTitle: string;
    complexName: string;
    measuredValue: number | null;
    measuredText: string | null;
    oel: number | null;
    initialEr: number | null;
    initialHr: number | null;
    initialScore: number | null;
    initialLevelRank: number | null;
    levelSource: string;
    levelBasis: string | null;
  }>;
  sulfuricAcidSamples: Array<{
    factorResultId: number;
    jobTitle: string;
    complexName: string;
    measuredValue: number | null;
    measuredText: string | null;
    oel: number | null;
    initialEr: number | null;
    initialHr: number | null;
    initialScore: number | null;
    initialLevelRank: number | null;
    levelSource: string;
    levelBasis: string | null;
  }>;
}

interface DbExposureRow {
  [key: string]: unknown;
  id: string;
  job_id: string;
  activity_id: string;
  category: FiveHazardCategory;
  catalog_key: string | null;
  agent_name: string;
  normalized_agent_name: string;
  unit_of_measure: string | null;
  source_or_details: string | null;
  consequence: string | null;
  exposure_duration_text: string | null;
  exposure_duration_hours: string | number | null;
  exposure_amount: string | null;
  oel_limit: string | null;
  evaluation_text: string | null;
  existing_controls: string | null;
  required_controls: string | null;
  needs_review: boolean;
  is_custom_agent: boolean;
}

interface DbFactorResultRow {
  [key: string]: unknown;
  id: number;
  assessment_id: number;
  job_id: string;
  category: FiveHazardCategory;
  factor_key: string;
  factor_name: string;
  level_source: string | null;
  level_basis: string | null;
  initial_er: number | null;
  initial_hr: number | null;
  initial_score: string | number | null;
  initial_level_rank: number | null;
  initial_er_default: number | null;
  initial_hr_default: number | null;
  initial_score_default: string | number | null;
  measured_value: string | number | null;
  measured_text: string | null;
  oel: string | number | null;
  al: string | number | null;
  unit_of_measure: string | null;
  is_demo: boolean;
}

export async function recalculateAllCohraRisksAndCollectDiagnostics(options?: {
  historyContext?: JobChangeActorContext;
}): Promise<CohraRecalculateDiagnostics> {
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();
  const historyCtx = options?.historyContext;
  const recalcBatchId = historyCtx?.batchId || buildJobHistoryBatchId('recalc');

  let exposuresTotal = 0;
  let exposuresCatalogKeyUpdated = 0;
  let factorRowsTotal = 0;
  let factorRowsUpdated = 0;
  let factorRowsInsertedForSplitAgents = 0;
  let factorRowsManualPreserved = 0;
  let factorRowsMeasured = 0;
  let factorRowsCatalogDefault = 0;
  let assessmentsSourceHashUpdated = 0;
  let localJsonJobsUpdated = 0;

  // 1. Update local JSON exposureJobs catalogKey assignments cleanly so startup sync stays 100% consistent
  const hasInMemoryLocalDb = localDb.isInitialized();
  const dbSnapshot = hasInMemoryLocalDb ? localDb.getDb() : null;
  const jobsById = new Map((dbSnapshot?.exposureJobs || []).map((j) => [j.id, j]));

  if (dbSnapshot && Array.isArray(dbSnapshot.exposureJobs)) {
    for (const job of dbSnapshot.exposureJobs) {
      let jobModified = false;
      for (const act of job.activities || []) {
        for (const exp of act.exposures || []) {
          const matched = matchAgentToCatalog(exp.category, exp.agentName, []);
          const nextCatalogKey = matched.catalogKey || undefined;
          if ((exp.catalogKey || undefined) !== nextCatalogKey) {
            exp.catalogKey = nextCatalogKey;
            jobModified = true;
          }
        }
      }
      if (jobModified) {
        localJsonJobsUpdated += 1;
      }
    }
    if (localJsonJobsUpdated > 0) {
      localDb.saveJsonOnlySync();
    }
  }

  // 2. Transactional relational recalculation (preserving all existing risk_factor_results.id and manual rows)
  await withDbTransaction(async (run) => {
    const historyByJob = new Map<string, JobChangeEntryInput[]>();
    const pushJobHist = (jobId: string, entry: JobChangeEntryInput) => {
      const list = historyByJob.get(jobId) || [];
      list.push(entry);
      historyByJob.set(jobId, list);
    };

    const dbExposures = await run<DbExposureRow>(`
      SELECT
        id, job_id, activity_id, category, catalog_key, agent_name, normalized_agent_name,
        unit_of_measure, source_or_details, consequence, exposure_duration_text,
        exposure_duration_hours, exposure_amount, oel_limit, evaluation_text,
        existing_controls, required_controls, needs_review, is_custom_agent
      FROM exposure_activity_exposures
      ORDER BY job_id ASC, activity_id ASC, id ASC;
    `);
    exposuresTotal = dbExposures.length;

    const exposuresByJobCategoryName = new Map<string, ActivityExposureItem[]>();
    const exposuresByJobUnionKey = new Map<string, ActivityExposureItem[]>();
    const exposuresByJob = new Map<string, DbExposureRow[]>();

    for (const row of dbExposures) {
      const matched = matchAgentToCatalog(row.category, row.agent_name, []);
      const nextCatalogKey = matched.catalogKey ?? null;
      if ((row.catalog_key ?? null) !== nextCatalogKey) {
        const oldCatalogKey = row.catalog_key ?? null;
        await run(
          `UPDATE exposure_activity_exposures SET catalog_key = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
          [nextCatalogKey, row.id]
        );
        pushJobHist(row.job_id, {
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: row.id,
          fieldName: 'catalog_key',
          oldValue: oldCatalogKey,
          newValue: nextCatalogKey,
          summaryFa: `به‌روزرسانی کد کاتالوگ مواجهه «${row.agent_name}»: ${oldCatalogKey ?? '—'} → ${nextCatalogKey ?? '—'}`,
        });
        exposuresCatalogKeyUpdated += 1;
        row.catalog_key = nextCatalogKey;
      }

      const expItem: ActivityExposureItem = {
        id: row.id,
        category: row.category,
        catalogKey: nextCatalogKey ?? undefined,
        agentName: row.agent_name,
        unit: row.unit_of_measure ?? undefined,
        sourceOrDetails: row.source_or_details ?? undefined,
        consequence: row.consequence ?? undefined,
        exposureDurationText: row.exposure_duration_text ?? undefined,
        exposureDurationHours:
          row.exposure_duration_hours !== null ? Number(row.exposure_duration_hours) : null,
        exposureAmount: row.exposure_amount ?? undefined,
        oelLimit: row.oel_limit ?? undefined,
        evaluation: row.evaluation_text ?? undefined,
        existingControls: row.existing_controls ?? undefined,
        requiredControls: row.required_controls ?? undefined,
        needsReview: row.needs_review,
        isCustomAgent: row.is_custom_agent,
      };

      const nameKey = `${row.job_id}::${row.category}::${normalizeAgentKey(row.agent_name)}`;
      const nameList = exposuresByJobCategoryName.get(nameKey);
      if (nameList) nameList.push(expItem);
      else exposuresByJobCategoryName.set(nameKey, [expItem]);

      const unionKey = `${row.job_id}::${buildUnionKey(expItem)}`;
      const unionList = exposuresByJobUnionKey.get(unionKey);
      if (unionList) unionList.push(expItem);
      else exposuresByJobUnionKey.set(unionKey, [expItem]);

      const jobList = exposuresByJob.get(row.job_id);
      if (jobList) jobList.push(row);
      else exposuresByJob.set(row.job_id, [row]);
    }

    const dbFactors = await run<DbFactorResultRow>(`
      SELECT
        rfr.id, rfr.assessment_id, ra.job_id, rfr.category, rfr.factor_key, rfr.factor_name,
        rfr.level_source, rfr.level_basis, rfr.initial_er, rfr.initial_hr, rfr.initial_score,
        rfr.initial_level_rank, rfr.initial_er_default, rfr.initial_hr_default, rfr.initial_score_default,
        rfr.measured_value, rfr.measured_text, rfr.oel, rfr.al, rfr.unit_of_measure, rfr.is_demo
      FROM risk_factor_results rfr
      JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      ORDER BY rfr.assessment_id ASC, rfr.id ASC;
    `);
    factorRowsTotal = dbFactors.length;

    const existingKeysByAssessment = new Map<number, Set<string>>();
    for (const f of dbFactors) {
      const set = existingKeysByAssessment.get(f.assessment_id) ?? new Set<string>();
      set.add(f.factor_key);
      existingKeysByAssessment.set(f.assessment_id, set);
    }

    for (const rfr of dbFactors) {
      const jobObj = jobsById.get(rfr.job_id);
      const savedValues: CohraWorksheetRowValues | undefined =
        jobObj?.cohraWorksheet?.rowsByKey?.[rfr.factor_key];

      const isManualRow = rfr.level_source === 'manual' || Boolean(savedValues?.isManualAssessment);
      if (isManualRow) {
        factorRowsManualPreserved += 1;
        const catalogRef = findCatalogItem(
          rfr.factor_key.includes('::') ? rfr.factor_key.split('::').slice(1).join('::') : undefined,
          rfr.category,
          rfr.factor_name
        );
        if (
          catalogRef &&
          (rfr.initial_er_default === null ||
            rfr.initial_hr_default === null ||
            rfr.initial_score_default === null)
        ) {
          const calcDefaults = calculateRealCohraFactorAssessment({
            category: rfr.category,
            agentName: rfr.factor_name,
            catalogKey: catalogRef.catalogKey,
            exposures: [],
          });
          await run(
            `
            UPDATE risk_factor_results
            SET
              initial_er_default = COALESCE(initial_er_default, $2),
              initial_hr_default = COALESCE(initial_hr_default, $3),
              initial_score_default = COALESCE(initial_score_default, $4)
            WHERE id = $1;
            `,
            [
              rfr.id,
              calcDefaults.initialErDefault,
              calcDefaults.initialHrDefault,
              calcDefaults.initialScoreDefault,
            ]
          );
        }
        continue;
      }

      const nameLookupKey = `${rfr.job_id}::${rfr.category}::${normalizeAgentKey(rfr.factor_name)}`;
      const unionLookupKey = `${rfr.job_id}::${rfr.factor_key}`;
      const matchedExposures =
        exposuresByJobCategoryName.get(nameLookupKey) ??
        exposuresByJobUnionKey.get(unionLookupKey) ??
        [];

      const calculated = calculateRealCohraFactorAssessment({
        category: rfr.category,
        agentName: rfr.factor_name,
        exposures: matchedExposures,
        savedValues: undefined,
      });

      const desiredFactorKey = buildUnionKey({
        category: rfr.category,
        catalogKey: calculated.catalogKey,
        agentName: rfr.factor_name,
      });
      const assessmentKeySet = existingKeysByAssessment.get(rfr.assessment_id);
      let effectiveFactorKey = rfr.factor_key;
      if (
        desiredFactorKey !== rfr.factor_key &&
        assessmentKeySet &&
        !assessmentKeySet.has(desiredFactorKey)
      ) {
        assessmentKeySet.delete(rfr.factor_key);
        assessmentKeySet.add(desiredFactorKey);
        effectiveFactorKey = desiredFactorKey;
      }

      const unitFallback = matchedExposures.find((e) => e.unit)?.unit || rfr.unit_of_measure;
      const effectiveUnit = calculated.unitOfMeasure || unitFallback || null;

      const sameNum = (a: unknown, b: number | null) =>
        (a === null || a === undefined ? null : Number(a)) === (b === null ? null : Number(b));
      const sameStr = (a: unknown, b: string | null) => (a ?? null) === (b ?? null);

      const isUnchanged =
        effectiveFactorKey === rfr.factor_key &&
        sameNum(rfr.measured_value, calculated.measuredValue) &&
        sameStr(rfr.measured_text, calculated.measuredText) &&
        sameNum(rfr.oel, calculated.oel) &&
        sameNum(rfr.al, calculated.al) &&
        sameStr(rfr.unit_of_measure, effectiveUnit) &&
        sameNum(rfr.initial_er, calculated.initialEr) &&
        sameNum(rfr.initial_hr, calculated.initialHr) &&
        sameNum(rfr.initial_score, calculated.initialScore) &&
        sameNum(rfr.initial_level_rank, calculated.initialLevelRank) &&
        sameStr(rfr.level_source, calculated.levelSource) &&
        sameStr(rfr.level_basis, calculated.levelBasis) &&
        sameNum(rfr.initial_er_default, calculated.initialErDefault) &&
        sameNum(rfr.initial_hr_default, calculated.initialHrDefault) &&
        sameNum(rfr.initial_score_default, calculated.initialScoreDefault);

      if (!isUnchanged) {
        await run(
          `
          UPDATE risk_factor_results
          SET
            factor_key = $2,
            measured_value = $3,
            measured_text = $4,
            oel = $5,
            al = $6,
            unit_of_measure = $7,
            initial_er = $8,
            initial_hr = $9,
            initial_score = $10,
            initial_level_rank = $11,
            level_source = $12,
            level_basis = $13,
            initial_er_default = $14,
            initial_hr_default = $15,
            initial_score_default = $16,
            residual_er = $17,
            residual_hr = $18,
            residual_score = $19,
            residual_level_rank = $20
          WHERE id = $1;
          `,
          [
            rfr.id,
            effectiveFactorKey,
            calculated.measuredValue,
            calculated.measuredText,
            calculated.oel,
            calculated.al,
            effectiveUnit,
            calculated.initialEr,
            calculated.initialHr,
            calculated.initialScore,
            calculated.initialLevelRank,
            calculated.levelSource,
            calculated.levelBasis,
            calculated.initialErDefault,
            calculated.initialHrDefault,
            calculated.initialScoreDefault,
            calculated.residualEr,
            calculated.residualHr,
            calculated.residualScore,
            calculated.residualLevelRank,
          ]
        );
        factorRowsUpdated += 1;
        const oldRank = rfr.initial_level_rank === null ? null : Number(rfr.initial_level_rank);
        const newRank = calculated.initialLevelRank === null ? null : Number(calculated.initialLevelRank);
        const rankChanged = oldRank !== newRank;
        const oldScore = rfr.initial_score === null ? null : Number(rfr.initial_score);
        const newScore = calculated.initialScore === null ? null : Number(calculated.initialScore);
        pushJobHist(rfr.job_id, {
          eventType: 'risk_recalculated',
          entityType: 'risk_result',
          entityId: String(rfr.id),
          fieldName: rankChanged ? 'initial_level_rank' : 'initial_score',
          oldValue: rankChanged ? formatRiskRankFa(oldRank) : oldScore,
          newValue: rankChanged ? formatRiskRankFa(newRank) : newScore,
          summaryFa: rankChanged
            ? `بازمحاسبه ریسک عامل «${rfr.factor_name}»: ${formatRiskRankFa(oldRank)} → ${formatRiskRankFa(newRank)}`
            : `بازمحاسبه مقادیر ریسک عامل «${rfr.factor_name}» (امتیاز: ${oldScore ?? '—'} → ${newScore ?? '—'})`,
          requireDiff: false,
        });
      }
      if (calculated.levelSource === 'measured') factorRowsMeasured += 1;
      else factorRowsCatalogDefault += 1;
    }

    // 3. For any agents split apart by strict catalog re-matching (e.g. H2S separated from H2SO4 in the same job),
    // insert missing factor rows into the latest assessment and align risk_assessments.source_hash so restarts stay idempotent.
    if (dbSnapshot && Array.isArray(dbSnapshot.exposureJobs)) {
      const latestAssessments = await run<{ id: number; job_id: string; is_demo: boolean; source_hash: string | null }>(`
        SELECT DISTINCT ON (job_id) id, job_id, is_demo, source_hash
        FROM risk_assessments
        ORDER BY job_id, version DESC, id DESC;
      `);
      const latestAssessmentByJob = new Map(latestAssessments.map((a) => [a.job_id, a]));

      for (const job of dbSnapshot.exposureJobs) {
        if (!job.cohraWorksheet) continue;
        const factors = extractNormalizedFactorsForJob(job, job.cohraWorksheet);
        const latestAssessment = latestAssessmentByJob.get(job.id);
        if (latestAssessment) {
          const existingSet =
            existingKeysByAssessment.get(latestAssessment.id) ?? new Set<string>();
          for (const f of factors) {
            if (!existingSet.has(f.factorKey)) {
              await run(
                `
                INSERT INTO risk_factor_results (
                  assessment_id, category, factor_key, factor_name,
                  measured_value, measured_text, oel, al, unit_of_measure,
                  initial_er, initial_hr, initial_score, initial_level_rank,
                  level_source, level_basis, initial_er_default, initial_hr_default, initial_score_default,
                  residual_er, residual_hr, residual_score, residual_level_rank,
                  hazard_code, hazard_group, consequence, recommended_controls, is_demo
                )
                VALUES (
                  $1, $2::hazard_category, $3, $4,
                  $5, $6, $7, $8, $9,
                  $10, $11, $12, $13,
                  $14, $15, $16, $17, $18,
                  $19, $20, $21, $22,
                  $23, $24, $25, $26, $27
                )
                ON CONFLICT (assessment_id, factor_key) DO NOTHING;
                `,
                [
                  latestAssessment.id,
                  f.category,
                  f.factorKey,
                  f.factorName,
                  f.measuredValue,
                  f.measuredText,
                  f.oel,
                  f.al,
                  f.unitOfMeasure,
                  f.initialEr,
                  f.initialHr,
                  f.initialScore,
                  f.initialLevelRank,
                  f.levelSource,
                  f.levelBasis,
                  f.initialErDefault,
                  f.initialHrDefault,
                  f.initialScoreDefault,
                  f.residualEr,
                  f.residualHr,
                  f.residualScore,
                  f.residualLevelRank,
                  f.hazardCode,
                  f.hazardGroup,
                  f.consequence,
                  f.recommendedControls,
                  Boolean(latestAssessment.is_demo),
                ] as SqlParam[]
              );
              existingSet.add(f.factorKey);
              factorRowsInsertedForSplitAgents += 1;
            }
          }

          const updatedHash = computeAssessmentSourceHash(job, job.cohraWorksheet, factors);
          if (latestAssessment.source_hash !== updatedHash) {
            await run(`UPDATE risk_assessments SET source_hash = $1 WHERE id = $2;`, [
              updatedHash,
              latestAssessment.id,
            ]);
            assessmentsSourceHashUpdated += 1;
          }
        }
      }
    }

    for (const [jobId, entries] of historyByJob.entries()) {
      await recordJobChange(run, {
        jobId,
        actorUserId: historyCtx?.actorUserId ?? null,
        actorUsername: historyCtx?.actorUsername ?? null,
        actorRole: historyCtx?.actorRole || 'system',
        source: historyCtx?.source || 'recalculate',
        batchId: recalcBatchId,
        reason: historyCtx?.reason || 'بازمحاسبه ریسک‌های COHRA',
        entries,
      });
    }
  });

  try {
    await executeSql(`
      REINDEX TABLE risk_assessments;
      REINDEX TABLE risk_factor_results;
      REINDEX TABLE exposure_activity_exposures;
      ANALYZE risk_assessments;
      ANALYZE risk_factor_results;
      ANALYZE exposure_activity_exposures;
    `);
  } catch (err) {
    console.warn('[Recalculate COHRA] Post-update REINDEX/ANALYZE skipped:', err);
  }
  await checkpointDatabase();
  invalidateHomeSummaryCache();

  // 4. Collect all 4 required diagnostic reports from updated database
  const categoryDistRows = await executeSql<{
    category: string;
    rank1: string | number;
    rank2: string | number;
    rank3: string | number;
    rank4: string | number;
    rank5: string | number;
    unassessed: string | number;
    total: string | number;
  }>(`
    SELECT
      category::text AS category,
      SUM(CASE WHEN initial_level_rank = 1 THEN 1 ELSE 0 END) AS rank1,
      SUM(CASE WHEN initial_level_rank = 2 THEN 1 ELSE 0 END) AS rank2,
      SUM(CASE WHEN initial_level_rank = 3 THEN 1 ELSE 0 END) AS rank3,
      SUM(CASE WHEN initial_level_rank = 4 THEN 1 ELSE 0 END) AS rank4,
      SUM(CASE WHEN initial_level_rank = 5 THEN 1 ELSE 0 END) AS rank5,
      SUM(CASE WHEN initial_level_rank IS NULL THEN 1 ELSE 0 END) AS unassessed,
      COUNT(*) AS total
    FROM vw_fact_risk
    GROUP BY category
    ORDER BY category ASC;
  `);

  const allFactExposures = await executeSql<{
    factor_result_id: number;
    job_id: string;
    job_title: string;
    complex_name: string;
    category: FiveHazardCategory;
    factor_name: string;
    measured_text: string | null;
    measured_value: string | number | null;
    oel: string | number | null;
    initial_level_rank: number | null;
    initial_level_fa: string;
    level_basis: string | null;
  }>(`
    SELECT
      factor_result_id,
      job_id,
      job_title,
      complex_name,
      category::text AS category,
      factor_name,
      measured_text,
      measured_value,
      oel,
      initial_level_rank,
      initial_level_fa,
      level_basis
    FROM vw_fact_risk
    ORDER BY factor_result_id ASC;
  `);

  const allExpEvalRows = await executeSql<{
    job_id: string;
    category: FiveHazardCategory;
    agent_name: string;
    evaluation_text: string | null;
  }>(`
    SELECT job_id, category::text AS category, agent_name, evaluation_text
    FROM exposure_activity_exposures;
  `);

  const evalsByJobCatName = new Map<string, string[]>();
  const unknownMap = new Map<
    string,
    {
      category: string;
      agentName: string;
      rowCount: number;
      isGarbageOrControl: boolean;
      sampleEvaluationText: string | null;
    }
  >();

  for (const e of allExpEvalRows) {
    const norm = normalizeAgentKey(e.agent_name);
    const k = `${e.job_id}::${e.category}::${norm}`;
    const evalClean = (e.evaluation_text || '').replace(/\s+/g, ' ').trim();
    if (evalClean) {
      const list = evalsByJobCatName.get(k) || [];
      list.push(evalClean);
      evalsByJobCatName.set(k, list);
    }

    const matched = matchAgentToCatalog(e.category, e.agent_name, []);
    const isGarbage = isGarbageOrControlAgentName(e.agent_name);
    if (!matched.catalogKey || isGarbage) {
      const uKey = `${e.category}::${e.agent_name.trim()}`;
      const existing = unknownMap.get(uKey);
      if (existing) {
        existing.rowCount += 1;
      } else {
        unknownMap.set(uKey, {
          category: e.category,
          agentName: e.agent_name.trim(),
          rowCount: 1,
          isGarbageOrControl: isGarbage,
          sampleEvaluationText: evalClean || null,
        });
      }
    }
  }

  const crossTabCounts = new Map<
    string,
    {
      initialLevelRank: number | null;
      levelLabelFa: string;
      evaluationText: string;
      rowCount: number;
    }
  >();
  const contradictionsSample: CohraRecalculateDiagnostics['crossTab']['contradictionsSample'] = [];
  let contradictionsCount = 0;

  for (const r of allFactExposures) {
    const k = `${r.job_id}::${r.category}::${normalizeAgentKey(r.factor_name)}`;
    const evals = evalsByJobCatName.get(k) || [];
    const distinctEvals = Array.from(new Set(evals));
    const evalSummary =
      distinctEvals.length > 0 ? distinctEvals.join(' | ') : '(بدون evaluation_text)';
    const ctKey = `${r.initial_level_rank ?? 'NULL'}::${evalSummary}`;
    const bucket = crossTabCounts.get(ctKey);
    if (bucket) {
      bucket.rowCount += 1;
    } else {
      crossTabCounts.set(ctKey, {
        initialLevelRank: r.initial_level_rank,
        levelLabelFa: r.initial_level_fa,
        evaluationText: evalSummary,
        rowCount: 1,
      });
    }

    const evalNorm = normalizeAgentKey(evalSummary);
    const saysPermissible =
      (evalNorm.includes('مجاز') && !evalNorm.includes('غیر')) ||
      evalNorm.includes('کمتر از حد') ||
      evalNorm.includes('قابل قبول');
    const saysActionNeeded =
      evalNorm.includes('نیازمند اقدام') ||
      evalNorm.includes('غیرمجاز') ||
      evalNorm.includes('فوق بحرانی') ||
      evalNorm.includes('بیش از حد') ||
      evalNorm.includes('غیرقابل قبول');

    if (r.initial_level_rank !== null) {
      if (saysPermissible && r.initial_level_rank >= 4) {
        contradictionsCount += 1;
        if (contradictionsSample.length < 30) {
          contradictionsSample.push({
            factorResultId: r.factor_result_id,
            jobTitle: r.job_title,
            category: r.category,
            factorName: r.factor_name,
            measuredText: r.measured_text,
            oel: r.oel !== null ? Number(r.oel) : null,
            initialLevelRank: r.initial_level_rank,
            evaluationText: evalSummary,
            levelBasis: r.level_basis,
            reason: 'evaluation_text مجاز است اما سطح محاسبه‌شده >= ۴ است',
          });
        }
      } else if (saysActionNeeded && r.initial_level_rank <= 2) {
        contradictionsCount += 1;
        if (contradictionsSample.length < 30) {
          contradictionsSample.push({
            factorResultId: r.factor_result_id,
            jobTitle: r.job_title,
            category: r.category,
            factorName: r.factor_name,
            measuredText: r.measured_text,
            oel: r.oel !== null ? Number(r.oel) : null,
            initialLevelRank: r.initial_level_rank,
            evaluationText: evalSummary,
            levelBasis: r.level_basis,
            reason: 'evaluation_text نیازمند اقدام است اما سطح محاسبه‌شده <= ۲ است',
          });
        }
      }
    }
  }

  const officeNoiseRows = await executeSql<{
    factor_result_id: number;
    job_title: string;
    complex_name: string;
    measured_value: string | number | null;
    measured_text: string | null;
    oel: string | number | null;
    initial_er: number | null;
    initial_hr: number | null;
    initial_score: string | number | null;
    initial_level_rank: number | null;
    level_source: string;
    level_basis: string | null;
  }>(`
    SELECT
      factor_result_id, job_title, complex_name, measured_value, measured_text, oel,
      initial_er, initial_hr, initial_score, initial_level_rank, level_source, level_basis
    FROM vw_fact_risk
    WHERE factor_key = 'physical::phy_noise'
      AND initial_level_rank IS NOT NULL
      AND oel <= 65
    ORDER BY measured_value DESC NULLS LAST, factor_result_id ASC
    LIMIT 2;
  `);

  const highNoiseRows = await executeSql<{
    factor_result_id: number;
    job_title: string;
    complex_name: string;
    measured_value: string | number | null;
    measured_text: string | null;
    oel: string | number | null;
    initial_er: number | null;
    initial_hr: number | null;
    initial_score: string | number | null;
    initial_level_rank: number | null;
    level_source: string;
    level_basis: string | null;
  }>(`
    SELECT
      factor_result_id, job_title, complex_name, measured_value, measured_text, oel,
      initial_er, initial_hr, initial_score, initial_level_rank, level_source, level_basis
    FROM vw_fact_risk
    WHERE factor_key = 'physical::phy_noise'
      AND initial_level_rank IS NOT NULL
      AND oel > 65
    ORDER BY initial_level_rank DESC, measured_value DESC NULLS LAST, factor_result_id ASC
    LIMIT 5;
  `);

  const noiseSeenIds = new Set<number>();
  const noiseCombined = [...officeNoiseRows, ...highNoiseRows].filter((r) => {
    if (noiseSeenIds.has(r.factor_result_id)) return false;
    noiseSeenIds.add(r.factor_result_id);
    return true;
  }).slice(0, 5);

  const sulfuricSamples = await executeSql<{
    factor_result_id: number;
    job_title: string;
    complex_name: string;
    measured_value: string | number | null;
    measured_text: string | null;
    oel: string | number | null;
    initial_er: number | null;
    initial_hr: number | null;
    initial_score: string | number | null;
    initial_level_rank: number | null;
    level_source: string;
    level_basis: string | null;
  }>(`
    SELECT
      factor_result_id, job_title, complex_name, measured_value, measured_text, oel,
      initial_er, initial_hr, initial_score, initial_level_rank, level_source, level_basis
    FROM vw_fact_risk
    WHERE factor_key = 'chemical::chem_h2so4'
    ORDER BY initial_level_rank DESC NULLS LAST, measured_value DESC NULLS LAST, factor_result_id ASC
    LIMIT 5;
  `);

  const toSample = (
    r: (typeof noiseCombined)[number]
  ): CohraRecalculateDiagnostics['noiseSamples'][number] => ({
    factorResultId: r.factor_result_id,
    jobTitle: r.job_title,
    complexName: r.complex_name,
    measuredValue: r.measured_value !== null ? Number(r.measured_value) : null,
    measuredText: r.measured_text,
    oel: r.oel !== null ? Number(r.oel) : null,
    initialEr: r.initial_er,
    initialHr: r.initial_hr,
    initialScore: r.initial_score !== null ? Number(r.initial_score) : null,
    initialLevelRank: r.initial_level_rank,
    levelSource: r.level_source,
    levelBasis: r.level_basis,
  });

  return {
    summary: {
      exposuresTotal,
      exposuresCatalogKeyUpdated,
      factorRowsTotal,
      factorRowsUpdated,
      factorRowsInsertedForSplitAgents,
      factorRowsManualPreserved,
      factorRowsMeasured,
      factorRowsCatalogDefault,
      assessmentsSourceHashUpdated,
      localJsonJobsUpdated,
    },
    crossTab: {
      rows: Array.from(crossTabCounts.values()).sort((a, b) => {
        const ra = a.initialLevelRank ?? -1;
        const rb = b.initialLevelRank ?? -1;
        if (rb !== ra) return rb - ra;
        return b.rowCount - a.rowCount;
      }),
      contradictionsCount,
      contradictionsSample,
    },
    categoryDistribution: categoryDistRows.map((c) => ({
      category: c.category,
      rank1: Number(c.rank1 ?? 0),
      rank2: Number(c.rank2 ?? 0),
      rank3: Number(c.rank3 ?? 0),
      rank4: Number(c.rank4 ?? 0),
      rank5: Number(c.rank5 ?? 0),
      unassessed: Number(c.unassessed ?? 0),
      total: Number(c.total ?? 0),
    })),
    unknownAgents: Array.from(unknownMap.values()).sort(
      (a, b) => b.rowCount - a.rowCount || a.category.localeCompare(b.category)
    ),
    noiseSamples: noiseCombined.map(toSample),
    sulfuricAcidSamples: sulfuricSamples.map(toSample),
  };
}
