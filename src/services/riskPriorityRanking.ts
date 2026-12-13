export const TOP_PRIORITY_SORT_LABEL_FA =
  'مرتب‌سازی بر اساس سطح ریسک، تعداد افراد در معرض و نسبت به حد مجاز';

export interface PrioritySortableRiskRow {
  factorResultId: number;
  initialLevelRank: number | null;
  initialScore: number | null;
  workerCount: number;
  measuredValue: number | null;
  oel: number | null;
  exposureToOelRatio?: number | null;
}

/**
 * Computes effective risk priority metric so COHRA levels (1..5)
 * are strictly ordered before worker count and OEL ratio.
 * Unassessed rows (null) sort after assessed rows.
 */
export function computeEffectiveRiskPriorityValue(row: {
  initialLevelRank: number | null;
  initialScore: number | null;
}): number {
  if (row.initialLevelRank === null || row.initialLevelRank === undefined) {
    return 0;
  }
  const rank = Number(row.initialLevelRank) || 1;
  const score =
    row.initialScore !== null && row.initialScore !== undefined && Number.isFinite(Number(row.initialScore))
      ? Number(row.initialScore)
      : rank;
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
    ${p}initial_level_rank DESC NULLS LAST,
    COALESCE(LEAST(${p}initial_score, 5), ${p}initial_level_rank::numeric, 0) DESC,
    COALESCE(${p}worker_count, 0) DESC,
    CASE
      WHEN ${p}oel IS NOT NULL AND ${p}oel > 0 AND ${p}measured_value IS NOT NULL
        THEN (${p}measured_value / ${p}oel)
      ELSE 0
    END DESC,
    ${p}factor_result_id ASC
  `.trim();
}
