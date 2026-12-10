export const TOP_PRIORITY_SORT_LABEL_FA =
  'مرتب‌سازی بر اساس سطح ریسک، تعداد افراد در معرض و نسبت به حد مجاز';

export interface PrioritySortableRiskRow {
  factorResultId: number;
  initialLevelRank: number;
  initialScore: number | null;
  workerCount: number;
  measuredValue: number | null;
  oel: number | null;
  exposureToOelRatio?: number | null;
}

/**
 * Computes effective risk priority metric so COHRA levels (1..5, where rank 4 covers R=4 and R=5)
 * are strictly ordered before worker count and OEL ratio.
 */
export function computeEffectiveRiskPriorityValue(row: {
  initialLevelRank: number;
  initialScore: number | null;
}): number {
  const rank = Number(row.initialLevelRank) || 1;
  const score =
    row.initialScore !== null && row.initialScore !== undefined && Number.isFinite(Number(row.initialScore))
      ? Number(row.initialScore)
      : rank;
  // Rank 4 includes COHRA scores 4 and 5; normalize score <= 5 within rank to avoid
  // raw stress count scores outranking higher-severity rank 4 rows.
  const boundedScore = Math.min(5, Math.max(1, score));
  return rank * 10 + boundedScore;
}

export function computeExposureToOelRatio(
  measuredValue: number | null | undefined,
  oel: number | null | undefined,
  precomputedRatio?: number | null
): number {
  if (
    precomputedRatio !== null &&
    precomputedRatio !== undefined &&
    Number.isFinite(Number(precomputedRatio))
  ) {
    return Number(precomputedRatio);
  }
  const m =
    measuredValue !== null && measuredValue !== undefined && Number.isFinite(Number(measuredValue))
      ? Number(measuredValue)
      : null;
  const limit = oel !== null && oel !== undefined && Number.isFinite(Number(oel)) ? Number(oel) : null;
  if (m === null || limit === null || limit <= 0) return 0;
  return m / limit;
}

/**
 * Dedicated, standalone priority comparator for Phase B Top-10 Priority Queue.
 * Designed to be replaced cleanly by MCDM ranking in Phase C.
 */
export function compareTopPriorityRiskRows(
  a: PrioritySortableRiskRow,
  b: PrioritySortableRiskRow
): number {
  const riskA = computeEffectiveRiskPriorityValue(a);
  const riskB = computeEffectiveRiskPriorityValue(b);
  if (riskB !== riskA) return riskB - riskA;

  const workersA = Number(a.workerCount) || 0;
  const workersB = Number(b.workerCount) || 0;
  if (workersB !== workersA) return workersB - workersA;

  const ratioA = computeExposureToOelRatio(a.measuredValue, a.oel, a.exposureToOelRatio);
  const ratioB = computeExposureToOelRatio(b.measuredValue, b.oel, b.exposureToOelRatio);
  if (ratioB !== ratioA) return ratioB - ratioA;

  return Number(a.factorResultId) - Number(b.factorResultId);
}

/**
 * Matching PostgreSQL ORDER BY clause for server-side Top-10 Priority selection.
 * Kept alongside compareTopPriorityRiskRows so SQL & in-memory sorting never diverge.
 */
export function getTopPrioritySqlOrderClause(alias = 'fr'): string {
  const p = alias ? `${alias}.` : '';
  return `
    ${p}initial_level_rank DESC,
    COALESCE(LEAST(${p}initial_score, 5), ${p}initial_level_rank::numeric) DESC,
    COALESCE(${p}worker_count, 0) DESC,
    CASE
      WHEN ${p}oel IS NOT NULL AND ${p}oel > 0 AND ${p}measured_value IS NOT NULL
        THEN (${p}measured_value / ${p}oel)
      ELSE 0
    END DESC,
    ${p}factor_result_id ASC
  `.trim();
}
