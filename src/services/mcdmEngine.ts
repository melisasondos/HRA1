import type {
  ActionSuggestionCandidate,
  ControlHierarchyCode,
  McdmCriterionContribution,
  McdmCriterionKey,
  McdmMethod,
  McdmRankedCandidate,
  McdmRankingResponse,
} from '../types.ts';

export const MCDM_CRITERIA_META: ReadonlyArray<{
  key: McdmCriterionKey;
  labelFa: string;
  direction: 'benefit' | 'cost';
  defaultWeight: number;
}> = [
  {
    key: 'riskReduction',
    labelFa: 'کاهش ریسک مورد انتظار',
    direction: 'benefit',
    defaultWeight: 0.3,
  },
  {
    key: 'hierarchy',
    labelFa: 'سطح سلسله‌مراتب کنترل',
    direction: 'benefit',
    defaultWeight: 0.2,
  },
  {
    key: 'coverage',
    labelFa: 'تعداد مشاغل/ردیف‌های تحت پوشش',
    direction: 'benefit',
    defaultWeight: 0.15,
  },
  {
    key: 'feasibility',
    labelFa: 'امکان‌پذیری اجرا',
    direction: 'benefit',
    defaultWeight: 0.1,
  },
  {
    key: 'speed',
    labelFa: 'سرعت اجرا',
    direction: 'benefit',
    defaultWeight: 0.1,
  },
  {
    key: 'cost',
    labelFa: 'هزینه نسبی',
    direction: 'cost',
    defaultWeight: 0.15,
  },
];

export const DEFAULT_MCDM_WEIGHTS: Record<McdmCriterionKey, number> = {
  riskReduction: 0.3,
  hierarchy: 0.2,
  coverage: 0.15,
  feasibility: 0.1,
  speed: 0.1,
  cost: 0.15,
};

export const MCDM_LABELS_FA: Record<McdmCriterionKey, string> = {
  riskReduction: 'کاهش ریسک مورد انتظار',
  hierarchy: 'سطح سلسله‌مراتب کنترل',
  coverage: 'تعداد مشاغل/ردیف‌های تحت پوشش',
  feasibility: 'امکان‌پذیری اجرا',
  speed: 'سرعت اجرا',
  cost: 'هزینه نسبی',
};

export const MCDM_DIRECTIONS: Record<McdmCriterionKey, 'benefit' | 'cost'> = {
  riskReduction: 'benefit',
  hierarchy: 'benefit',
  coverage: 'benefit',
  feasibility: 'benefit',
  speed: 'benefit',
  cost: 'cost',
};

export const HIERARCHY_RANK_SCORE: Record<ControlHierarchyCode, number> = {
  eliminate: 6,
  substitute: 5,
  engineering: 4,
  administrative: 3,
  ppe: 2,
  monitoring: 1,
};

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

/**
 * Normalizes a partial weight dictionary so every weight is >= 0 and total sum equals exactly 1.0000.
 */
export function normalizeMcdmWeights(
  rawWeights?: Partial<Record<McdmCriterionKey, number>> | null
): Record<McdmCriterionKey, number> {
  const keys = MCDM_CRITERIA_META.map((m) => m.key);
  const clamped: Record<McdmCriterionKey, number> = { ...DEFAULT_MCDM_WEIGHTS };
  let sum = 0;

  if (rawWeights) {
    for (const k of keys) {
      const candidate = Number(rawWeights[k]);
      const val = Number.isFinite(candidate) && candidate >= 0 ? candidate : DEFAULT_MCDM_WEIGHTS[k];
      clamped[k] = val;
      sum += val;
    }
  } else {
    sum = keys.reduce((acc, k) => acc + clamped[k], 0);
  }

  if (sum <= 0) {
    return { ...DEFAULT_MCDM_WEIGHTS };
  }

  const normalized: Record<McdmCriterionKey, number> = { ...DEFAULT_MCDM_WEIGHTS };
  let running = 0;
  let maxKey: McdmCriterionKey = keys[0];
  let maxRaw = -1;

  for (const k of keys) {
    if (clamped[k] > maxRaw) {
      maxRaw = clamped[k];
      maxKey = k;
    }
    const w = round4(clamped[k] / sum);
    normalized[k] = w;
    running += w;
  }

  const drift = round4(1 - running);
  if (drift !== 0) {
    normalized[maxKey] = round4(Math.max(0, normalized[maxKey] + drift));
  }

  return normalized;
}

export function resolveInitialCohraDimensions(params: {
  initialEr?: number | null;
  initialHr?: number | null;
  initialScore?: number | null;
  initialLevelRank?: number | null;
}): { initialEr: number; initialHr: number; initialScore: number } {
  const fallbackRank = clampNumber(Math.round(Number(params.initialLevelRank) || 3), 1, 5);
  const boundedScore =
    params.initialScore !== null &&
    params.initialScore !== undefined &&
    Number.isFinite(Number(params.initialScore))
      ? clampNumber(Math.round(Number(params.initialScore)), 1, 5)
      : fallbackRank;

  const initialEr =
    params.initialEr !== null &&
    params.initialEr !== undefined &&
    Number.isFinite(Number(params.initialEr))
      ? clampNumber(Math.round(Number(params.initialEr)), 1, 5)
      : boundedScore;

  const initialHr =
    params.initialHr !== null &&
    params.initialHr !== undefined &&
    Number.isFinite(Number(params.initialHr))
      ? clampNumber(Math.round(Number(params.initialHr)), 1, 5)
      : boundedScore;

  const initialScore = Math.max(
    1,
    Math.min(5, Math.ceil(Math.sqrt(initialEr * initialHr)))
  );

  return { initialEr, initialHr, initialScore };
}

export function computeExpectedResidualCohra(params: {
  initialEr?: number | null;
  initialHr?: number | null;
  initialScore?: number | null;
  initialLevelRank?: number | null;
  erReduction: number;
  hrReduction: number;
}): {
  initialEr: number;
  initialHr: number;
  initialScore: number;
  predictedResidualEr: number;
  predictedResidualHr: number;
  predictedResidualScore: number;
  predictedResidualLevelFa: string;
  expectedRiskReduction: number;
  alarpWarning: boolean;
  complementaryActionHint: string | null;
} {
  const { initialEr, initialHr, initialScore } = resolveInitialCohraDimensions(params);
  const safeErRed = clampNumber(Number(params.erReduction) || 0, 0, 4);
  const safeHrRed = clampNumber(Number(params.hrReduction) || 0, 0, 4);

  const predictedResidualEr = clampNumber(Math.round(initialEr - safeErRed), 1, 5);
  const predictedResidualHr = clampNumber(Math.round(initialHr - safeHrRed), 1, 5);
  const predictedResidualScore = clampNumber(
    Math.ceil(Math.sqrt(predictedResidualEr * predictedResidualHr)),
    1,
    5
  );

  const predictedResidualLevelFa =
    predictedResidualScore >= 5
      ? 'خیلی بالا'
      : predictedResidualScore === 4
      ? 'بالا'
      : predictedResidualScore === 3
      ? 'متوسط'
      : predictedResidualScore === 2
      ? 'پایین'
      : 'ناچیز';

  const expectedRiskReduction = Math.max(0, initialScore - predictedResidualScore);
  const alarpWarning = predictedResidualScore >= 4;
  const complementaryActionHint = alarpWarning
    ? `هشدار ALARP: با این اقدام به‌تنهایی، ریسک باقی‌مانده پیش‌بینی‌شده ${predictedResidualScore} (${predictedResidualLevelFa}) خواهد بود؛ اقدام تکمیلی یا کنترل در سطح بالاتر لازم است.`
    : null;

  return {
    initialEr,
    initialHr,
    initialScore,
    predictedResidualEr,
    predictedResidualHr,
    predictedResidualScore,
    predictedResidualLevelFa,
    expectedRiskReduction,
    alarpWarning,
    complementaryActionHint,
  };
}

export interface RankActionsRiskContext {
  initialEr?: number | null;
  initialHr?: number | null;
  initialScore?: number | null;
  initialLevelRank?: number | null;
}

/**
 * Pure Multi-Criteria Decision Making (MCDM) engine supporting WSM (default) and TOPSIS.
 * Normalizes all 6 criteria to [0, 1] using min-max normalization.
 */
export function rankActions(
  candidates: ReadonlyArray<ActionSuggestionCandidate>,
  rawWeights?: Partial<Record<McdmCriterionKey, number>> | null,
  method: McdmMethod = 'wsm',
  riskContext: RankActionsRiskContext = {}
): McdmRankingResponse {
  const weights = normalizeMcdmWeights(rawWeights);
  if (candidates.length === 0) {
    return {
      method,
      weights,
      labels: MCDM_LABELS_FA,
      directions: MCDM_DIRECTIONS,
      rankedItems: [],
    };
  }

  const residuals = candidates.map((c) =>
    computeExpectedResidualCohra({
      initialEr: riskContext.initialEr,
      initialHr: riskContext.initialHr,
      initialScore: riskContext.initialScore,
      initialLevelRank: riskContext.initialLevelRank,
      erReduction: c.erReduction,
      hrReduction: c.hrReduction,
    })
  );

  const rawMatrix: Array<Record<McdmCriterionKey, number>> = candidates.map((c, idx) => ({
    riskReduction: residuals[idx].expectedRiskReduction,
    hierarchy: HIERARCHY_RANK_SCORE[c.controlLevelCode] ?? 3,
    coverage: Math.max(1, Number(c.coverageCount) || 1),
    feasibility: clampNumber(Number(c.feasibility) || 3, 1, 5),
    speed: clampNumber(Number(c.speed) || 3, 1, 5),
    cost: clampNumber(Number(c.relativeCost) || 3, 1, 5),
  }));

  const keys = MCDM_CRITERIA_META.map((m) => m.key);
  const minByKey: Record<McdmCriterionKey, number> = { ...DEFAULT_MCDM_WEIGHTS };
  const maxByKey: Record<McdmCriterionKey, number> = { ...DEFAULT_MCDM_WEIGHTS };

  for (const k of keys) {
    const vals = rawMatrix.map((row) => row[k]);
    minByKey[k] = Math.min(...vals);
    maxByKey[k] = Math.max(...vals);
  }

  const normalizedMatrix: Array<Record<McdmCriterionKey, number>> = rawMatrix.map((row) => {
    const out = {} as Record<McdmCriterionKey, number>;
    for (const k of keys) {
      const minV = minByKey[k];
      const maxV = maxByKey[k];
      const v = row[k];
      if (maxV === minV) {
        out[k] = MCDM_DIRECTIONS[k] === 'cost' ? 1 : v > 0 ? 1 : 0;
      } else if (MCDM_DIRECTIONS[k] === 'cost') {
        out[k] = round4((maxV - v) / (maxV - minV));
      } else {
        out[k] = round4((v - minV) / (maxV - minV));
      }
    }
    return out;
  });

  // Weighted matrix u_{ij} = w_j * norm_{ij}
  const weightedMatrix = normalizedMatrix.map((normRow) => {
    const out = {} as Record<McdmCriterionKey, number>;
    for (const k of keys) {
      out[k] = round4(weights[k] * normRow[k]);
    }
    return out;
  });

  // Compute ideal best A+ and anti-ideal A- for TOPSIS (all already benefit-oriented via min-max)
  const idealBest = {} as Record<McdmCriterionKey, number>;
  const antiIdeal = {} as Record<McdmCriterionKey, number>;
  for (const k of keys) {
    const wVals = weightedMatrix.map((row) => row[k]);
    idealBest[k] = Math.max(...wVals);
    antiIdeal[k] = Math.min(...wVals);
  }

  const scoredItems: McdmRankedCandidate[] = candidates.map((candidate, idx) => {
    const res = residuals[idx];
    const contributions: McdmCriterionContribution[] = MCDM_CRITERIA_META.map((meta) => {
      const rawValue = rawMatrix[idx][meta.key];
      const normalizedValue = normalizedMatrix[idx][meta.key];
      const weight = weights[meta.key];
      const weightedContribution = weightedMatrix[idx][meta.key];
      return {
        key: meta.key,
        labelFa: meta.labelFa,
        direction: meta.direction,
        rawValue,
        normalizedValue,
        weight,
        weightedContribution,
      };
    });

    let score: number;
    if (method === 'topsis') {
      let sumSqPos = 0;
      let sumSqNeg = 0;
      for (const k of keys) {
        const u = weightedMatrix[idx][k];
        sumSqPos += (u - idealBest[k]) ** 2;
        sumSqNeg += (u - antiIdeal[k]) ** 2;
      }
      const dPos = Math.sqrt(sumSqPos);
      const dNeg = Math.sqrt(sumSqNeg);
      score = dPos + dNeg > 0 ? round4(dNeg / (dPos + dNeg)) : 1;
    } else {
      score = round4(contributions.reduce((acc, c) => acc + c.weightedContribution, 0));
    }

    return {
      candidate,
      rank: 0,
      score,
      initialEr: res.initialEr,
      initialHr: res.initialHr,
      initialScore: res.initialScore,
      predictedResidualEr: res.predictedResidualEr,
      predictedResidualHr: res.predictedResidualHr,
      predictedResidualScore: res.predictedResidualScore,
      predictedResidualLevelFa: res.predictedResidualLevelFa,
      expectedRiskReduction: res.expectedRiskReduction,
      alarpWarning: res.alarpWarning,
      complementaryActionHint: res.complementaryActionHint,
      criterionContributions: contributions,
    };
  });

  scoredItems.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // Forbidden PPE-only items break ties below valid higher controls
    if (a.candidate.forbiddenByRules !== b.candidate.forbiddenByRules) {
      return a.candidate.forbiddenByRules ? 1 : -1;
    }
    const hDiff =
      (HIERARCHY_RANK_SCORE[b.candidate.controlLevelCode] ?? 0) -
      (HIERARCHY_RANK_SCORE[a.candidate.controlLevelCode] ?? 0);
    if (hDiff !== 0) return hDiff;
    return b.expectedRiskReduction - a.expectedRiskReduction;
  });

  scoredItems.forEach((item, index) => {
    item.rank = index + 1;
  });

  return {
    method,
    weights,
    labels: MCDM_LABELS_FA,
    directions: MCDM_DIRECTIONS,
    rankedItems: scoredItems,
  };
}

export interface PriorityRiskRowForMcdm {
  factorResultId: number;
  initialLevelRank: number | null;
  initialScore: number | null;
  workerCount: number;
  measuredValue: number | null;
  oel: number | null;
  exposureToOelRatio?: number | null;
  category?: string | null;
  hazardCode?: string | null;
}

/**
 * Computes MCDM priority score for Top-10 risk rows queue using persisted 6-criterion weights.
 */
export function rankPriorityRiskRowsMcdm<T extends PriorityRiskRowForMcdm>(
  rows: ReadonlyArray<T>,
  rawWeights?: Partial<Record<McdmCriterionKey, number>> | null
): Array<T & { mcdmScore: number }> {
  if (rows.length === 0) return [];
  const weights = normalizeMcdmWeights(rawWeights);
  const keys = MCDM_CRITERIA_META.map((m) => m.key);

  const rawRows: Array<Record<McdmCriterionKey, number>> = rows.map((row) => {
    const rank = Number(row.initialLevelRank) || 1;
    const boundedScore =
      row.initialScore !== null &&
      row.initialScore !== undefined &&
      Number.isFinite(Number(row.initialScore))
        ? clampNumber(Number(row.initialScore), 1, 5)
        : rank;
    const ratio =
      row.exposureToOelRatio !== null &&
      row.exposureToOelRatio !== undefined &&
      Number.isFinite(Number(row.exposureToOelRatio))
        ? Number(row.exposureToOelRatio)
        : row.oel && Number(row.oel) > 0 && row.measuredValue !== null
        ? Number(row.measuredValue) / Number(row.oel)
        : 0;
    const isCarcinogenOrHigh =
      rank >= 4 || (row.hazardCode || '').toUpperCase().includes('H350');

    return {
      // High severity & score carry greatest risk-reduction imperative
      riskReduction: rank * 10 + boundedScore,
      // Need for upper hierarchy control (elimination/substitution/engineering)
      hierarchy: isCarcinogenOrHigh ? 5 : rank === 3 ? 3 : 2,
      // Exposed worker count
      coverage: Math.max(1, Number(row.workerCount) || 1),
      // Feasibility of actionable control (higher when numeric measurement & OEL exist)
      feasibility: ratio > 0 ? 4 : row.category === 'ergonomic' ? 4 : 3,
      // Urgency/speed required (OEL exceedance requires 30-day action)
      speed: ratio >= 2 ? 5 : ratio > 1 ? 4.5 : rank >= 4 ? 4 : 3,
      // Relative cost efficiency (more workers covered per intervention + lower cost when high ROI)
      cost: ratio > 1 && (Number(row.workerCount) || 0) >= 10 ? 2 : rank >= 4 ? 2.5 : 3.5,
    };
  });

  const minByKey: Record<McdmCriterionKey, number> = { ...DEFAULT_MCDM_WEIGHTS };
  const maxByKey: Record<McdmCriterionKey, number> = { ...DEFAULT_MCDM_WEIGHTS };
  for (const k of keys) {
    const vals = rawRows.map((r) => r[k]);
    minByKey[k] = Math.min(...vals);
    maxByKey[k] = Math.max(...vals);
  }

  const scored = rows.map((row, idx) => {
    let total = 0;
    for (const k of keys) {
      const minV = minByKey[k];
      const maxV = maxByKey[k];
      const v = rawRows[idx][k];
      const norm =
        maxV === minV
          ? 1
          : MCDM_DIRECTIONS[k] === 'cost'
          ? (maxV - v) / (maxV - minV)
          : (v - minV) / (maxV - minV);
      total += weights[k] * norm;
    }
    return {
      ...row,
      mcdmScore: round4(total),
    };
  });

  scored.sort((a, b) => {
    if (b.mcdmScore !== a.mcdmScore) return b.mcdmScore - a.mcdmScore;
    return a.factorResultId - b.factorResultId;
  });

  return scored;
}
