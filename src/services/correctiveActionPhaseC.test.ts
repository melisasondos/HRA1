import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import {
  DEFAULT_CONTROL_RULES_SEED,
  getControlLevelLabelFa,
} from './correctiveActionRulesEngine.ts';
import {
  DEFAULT_MCDM_WEIGHTS,
  computeExpectedResidualCohra,
  normalizeMcdmWeights,
  rankActions,
} from './mcdmEngine.ts';
import type {
  ActionSuggestionCandidate,
  ControlRuleRecord,
} from '../types.ts';
import type { BookTextSearchHit } from './bookIngestor.ts';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  ensureRelationalCohraSchema,
  resetRelationalSchemaReadyForTest,
} from '../db/relationalCohraSync.ts';
import {
  FALLBACK_NOTICE_FA,
  buildProfileCandidatesForRisk,
  buildRagQueryForRisk,
  buildRuleBasedSuggestionsForRisk,
  checkAndConsumeSuggestionRateLimit,
  getMcdmWeightsConfig,
  getOrGenerateAgentGroupSuggestions,
  getOrGenerateRiskRowSuggestions,
  rankActionsForRiskRow,
  resetSuggestionRateLimitForTest,
  updateMcdmWeightsConfig,
  validateAndMergeSuggestions,
  type RiskSuggestionInputContext,
} from '../server/correctiveActionSuggestionsService.ts';
import { getTopPriorityRiskRows } from '../server/correctiveActionsPhaseBService.ts';

function buildSeedRules(): ControlRuleRecord[] {
  return DEFAULT_CONTROL_RULES_SEED.map((r, idx) => ({
    id: idx + 1,
    code: r.code,
    title: r.title,
    conditionJson: r.conditionJson,
    messageFa: r.messageFa,
    kind: r.kind,
    appliesTo: r.appliesTo,
    isActive: r.isActive,
  }));
}

function baseCtx(overrides: Partial<RiskSuggestionInputContext> = {}): RiskSuggestionInputContext {
  return {
    targetType: 'risk_row',
    factorResultId: 501,
    category: 'chemical',
    factorKey: 'chem_benzene',
    factorName: 'بنزن',
    jobTitle: 'اپراتور واحد الفین',
    unitName: 'واحد الفین',
    complexName: 'مجتمع آزمایشی',
    initialEr: 4,
    initialHr: 4,
    initialScore: 4,
    initialLevelRank: 4,
    measuredValue: 2.5,
    measuredText: '2.5 ppm',
    oel: 0.5,
    unitOfMeasure: 'ppm',
    hazardCode: 'H350',
    consequence: 'لوسمی و اختلالات خونی',
    recommendedControls: 'ایزولاسیون و تهویه موضعی (LEV)',
    existingControlsFromJob: 'تهویه عمومی',
    coverageCount: 12,
    defaultScopeType: 'job',
    passportControls: [
      {
        activityTitle: 'نمونه‌برداری روزانه',
        existingControls: 'ماسک نیم‌صورت',
        requiredControls: 'نصب سیستم نمونه‌برداری حلقه بسته Closed-Loop',
      },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. RAG Query Builder + Verified vs Hallucinated Chunk ID + R-PPE-04 + Dedup
// ---------------------------------------------------------------------------

test('Phase C: buildRagQueryForRisk builds domain-aware Persian query and caps length', () => {
  const qChem = buildRagQueryForRisk({
    factorName: 'بنزن',
    category: 'chemical',
    hazardCode: 'H350',
  });
  assert.ok(qChem.includes('بنزن'));
  assert.ok(qChem.includes('تهویه موضعی'));
  assert.ok(qChem.includes('H350'));
  assert.ok(qChem.length <= 220);

  const qNoise = buildRagQueryForRisk({
    factorName: 'صدا (تراز فشار صوت)',
    category: 'physical',
  });
  assert.ok(qNoise.includes('صدا'));
  assert.ok(qNoise.includes('ایزولاسیون'));

  const qErgo = buildRagQueryForRisk({
    factorName: 'حمل دستی بار',
    category: 'ergonomic',
  });
  assert.ok(qErgo.includes('ارگونومی'));
});

test('Phase C: validateAndMergeSuggestions validates chunk_id, flags R-PPE-04 forbiddenByRules, and deduplicates', () => {
  const ctx = baseCtx();
  const rules = buildSeedRules();

  const verifiedHit: BookTextSearchHit = {
    id: 42,
    bookVersion: 2,
    chunkKey: 'ch03-04-42',
    chapterNumber: 3,
    chapterTitle: 'ارزیابی ریسک مواد شیمیایی',
    sectionPath: '3.4',
    sectionTitle: 'کنترل مهندسی',
    level: 2,
    kind: 'section',
    bookPage: 78,
    pageKind: 'exact',
    sectionPage: 78,
    hasImage: false,
    contextHint: null,
    chunkType: 'prose',
    label: 'فصل ۳ - بخش ۳.۴',
    caption: null,
    content: 'برای کنترل بخارات بنزن استفاده از تهویه موضعی و سیستم‌های بسته الزامی است.',
    score: 0.89,
    rawCoverage: 0.8,
    idfCoverage: 0.85,
    matchedTokenCount: 4,
    totalTokenCount: 5,
    contentPreview: 'برای کنترل بخارات بنزن استفاده از تهویه موضعی و سیستم‌های بسته الزامی است.',
  };
  const verifiedChunksById = new Map<number, BookTextSearchHit>([[42, verifiedHit]]);

  const ruleCandidates = buildRuleBasedSuggestionsForRisk(ctx, ['بنزن']);
  const profileCandidates = buildProfileCandidatesForRisk(ctx);

  // Use the exact title of the first rule candidate to verify deduplication
  const duplicateTitle = ruleCandidates[0].title;

  const merged = validateAndMergeSuggestions({
    ctx,
    llmItems: [
      {
        title: 'راه‌اندازی تهویه موضعی در نقطه نمونه‌گیری',
        description: 'طراحی هود مکش موضعی مطابق توصیه فصل سوم کتاب مرجع.',
        control_level_code: 'engineering',
        suggested_scope_type: 'job',
        source_type: 'book',
        chunk_id: 42,
        er_reduction: 2,
        hr_reduction: 1,
        feasibility: 3,
        speed: 3,
        relative_cost: 3,
        rationale: 'مستند به فصل ۳ کتاب مرجع',
      },
      {
        title: 'اقدام با مرجع جعلی کتاب',
        description: 'این قطعه وجود خارجی ندارد و باید رد شود.',
        control_level_code: 'engineering',
        suggested_scope_type: 'job',
        source_type: 'book',
        chunk_id: 9999999,
        er_reduction: 1,
        hr_reduction: 0,
        feasibility: 4,
        speed: 4,
        relative_cost: 2,
        rationale: 'مرجع آزمایشی نامعتبر',
      },
      {
        title: 'الزام صرف به ماسک فیلتردار',
        description: 'تأمین ماسک تنفسی برای اپراتور',
        control_level_code: 'ppe',
        suggested_scope_type: 'job',
        source_type: 'rule',
        chunk_id: 0,
        er_reduction: 1,
        hr_reduction: 0,
        feasibility: 5,
        speed: 5,
        relative_cost: 1,
        rationale: 'آیتم صرفاً PPE جهت تست قاعده',
      },
      {
        // Duplicate of ruleCandidates[0].title should be skipped cleanly
        title: duplicateTitle,
        description: 'عنوان تکراری',
        control_level_code: 'substitute',
        suggested_scope_type: 'job',
        source_type: 'rule',
        chunk_id: 0,
        er_reduction: 2,
        hr_reduction: 1,
        feasibility: 2,
        speed: 2,
        relative_cost: 4,
        rationale: 'تکراری',
      },
    ],
    verifiedChunksById,
    ruleCandidates,
    profileCandidates,
    activeRules: rules,
    carcinogenKeywords: ['بنزن'],
  });

  const validBookItem = merged.find((m) => m.title.includes('تهویه موضعی در نقطه نمونه‌گیری'));
  assert.ok(validBookItem);
  assert.equal(validBookItem.sourceType, 'book');
  assert.equal(validBookItem.chunkId, 42);
  assert.equal(validBookItem.chapterNumber, 3);
  assert.equal(validBookItem.referenceStatus, 'verified');

  const fakeBookItem = merged.find((m) => m.title.includes('مرجع جعلی'));
  assert.ok(fakeBookItem);
  assert.equal(fakeBookItem.sourceType, 'book');
  assert.equal(fakeBookItem.chunkId, null);
  assert.equal(fakeBookItem.chapterNumber, null);
  assert.equal(fakeBookItem.referenceStatus, 'not_found');

  const ppeItem = merged.find((m) => m.title.includes('ماسک فیلتردار'));
  assert.ok(ppeItem);
  assert.equal(ppeItem.forbiddenByRules, true);
  assert.ok(ppeItem.ruleWarnings.some((w) => w.includes('R-PPE-04')));

  // Forbidden item must sort after allowed candidates
  assert.equal(merged[merged.length - 1].id, ppeItem.id);

  // Deduplication check: duplicateTitle appears at most once
  const dupOccurrences = merged.filter((m) => m.title === duplicateTitle);
  assert.equal(dupOccurrences.length, 1);

  // Profile candidate preserved
  assert.ok(merged.some((m) => m.sourceType === 'profile'));
});

// ---------------------------------------------------------------------------
// 2. MCDM Normalization, Exact WSM & TOPSIS Numeric Calculations + ALARP
// ---------------------------------------------------------------------------

test('Phase C: normalizeMcdmWeights handles negatives/unscaled numbers and sums to 1.0000', () => {
  const n1 = normalizeMcdmWeights({
    riskReduction: 60,
    hierarchy: 40,
    coverage: 0,
    feasibility: -5,
    speed: 10,
    cost: 15,
  });
  const sum1 = Object.values(n1).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum1 - 1) < 1e-9, `Expected sum 1, got ${sum1}`);
  assert.ok(Object.values(n1).every((w) => w >= 0));

  const nAllZero = normalizeMcdmWeights({
    riskReduction: 0,
    hierarchy: 0,
    coverage: 0,
    feasibility: 0,
    speed: 0,
    cost: 0,
  });
  assert.deepEqual(nAllZero, DEFAULT_MCDM_WEIGHTS);
});

test('Phase C: computeExpectedResidualCohra uses ceil(sqrt(ER * HR)) and triggers ALARP warning for R >= 4', () => {
  const stillHigh = computeExpectedResidualCohra({
    initialEr: 5,
    initialHr: 5,
    initialScore: 5,
    erReduction: 1,
    hrReduction: 1,
  });
  assert.equal(stillHigh.predictedResidualEr, 4);
  assert.equal(stillHigh.predictedResidualHr, 4);
  assert.equal(stillHigh.predictedResidualScore, 4); // ceil(sqrt(16)) = 4
  assert.equal(stillHigh.expectedRiskReduction, 1);
  assert.equal(stillHigh.alarpWarning, true);
  assert.ok(stillHigh.complementaryActionHint?.includes('ALARP'));

  const safeLow = computeExpectedResidualCohra({
    initialEr: 4,
    initialHr: 4,
    initialScore: 4,
    erReduction: 2,
    hrReduction: 1,
  });
  // ER' = 2, HR' = 3 => ceil(sqrt(6)) = 3 -> no ALARP (>=4) warning
  assert.equal(safeLow.predictedResidualScore, 3);
  assert.equal(safeLow.expectedRiskReduction, 1);
  assert.equal(safeLow.alarpWarning, false);
});

test('Phase C: rankActions matches exact hand-calculated WSM and TOPSIS scores', () => {
  const makeCand = (
    id: string,
    controlLevelCode: 'engineering' | 'administrative',
    erReduction: number,
    hrReduction: number,
    coverageCount: number,
    feasibility: number,
    speed: number,
    relativeCost: number
  ): ActionSuggestionCandidate => ({
    id,
    targetType: 'risk_row',
    factorResultId: 100,
    title: id,
    description: id,
    controlLevelCode,
    controlLevelLabelFa: getControlLevelLabelFa(controlLevelCode),
    suggestedScopeType: 'job',
    sourceType: 'rule',
    sourceLabelFa: 'قاعده',
    chunkId: null,
    chapterNumber: null,
    referenceStatus: 'not_applicable',
    erReduction,
    hrReduction,
    feasibility,
    speed,
    relativeCost,
    coverageCount,
    rationale: '',
    ruleWarnings: [],
    forbiddenByRules: false,
  });

  // Initial ER=4, HR=4, R=4:
  // Cand A: erRed=2, hrRed=1 => ER'=2, HR'=3 => R'=3 => riskReduction = 1; hierarchy=4, cov=20, feas=4, speed=3, cost=4
  // Cand B: erRed=0, hrRed=0 => ER'=4, HR'=4 => R'=4 => riskReduction = 0; hierarchy=3, cov=10, feas=5, speed=5, cost=1
  const candA = makeCand('A', 'engineering', 2, 1, 20, 4, 3, 4);
  const candB = makeCand('B', 'administrative', 0, 0, 10, 5, 5, 1);

  const weights = {
    riskReduction: 0.4,
    hierarchy: 0.2,
    coverage: 0.1,
    feasibility: 0.1,
    speed: 0.1,
    cost: 0.1,
  };

  // For A: norm = [1, 1, 1, 0, 0, 0] => WSM(A) = 0.4*1 + 0.2*1 + 0.1*1 = 0.7000
  // For B: norm = [0, 0, 0, 1, 1, 1] => WSM(B) = 0.1*1 + 0.1*1 + 0.1*1 = 0.3000
  const wsmResult = rankActions([candA, candB], weights, 'wsm', {
    initialEr: 4,
    initialHr: 4,
    initialScore: 4,
    initialLevelRank: 4,
  });
  assert.equal(wsmResult.rankedItems[0].candidate.id, 'A');
  assert.equal(wsmResult.rankedItems[0].score, 0.7);
  assert.equal(wsmResult.rankedItems[0].predictedResidualScore, 3);
  assert.equal(wsmResult.rankedItems[0].alarpWarning, false);

  assert.equal(wsmResult.rankedItems[1].candidate.id, 'B');
  assert.equal(wsmResult.rankedItems[1].score, 0.3);
  assert.equal(wsmResult.rankedItems[1].predictedResidualScore, 4);
  assert.equal(wsmResult.rankedItems[1].alarpWarning, true);

  // Hand-calculated TOPSIS with two complementary items:
  // Weighted vector A = [0.4, 0.2, 0.1, 0, 0, 0], B = [0, 0, 0, 0.1, 0.1, 0.1]
  // Ideal A+ = [0.4, 0.2, 0.1, 0.1, 0.1, 0.1], Anti-ideal A- = [0, 0, 0, 0, 0, 0]
  // d+(A) = sqrt(0.1^2 * 3) = sqrt(0.03), d-(A) = sqrt(0.4^2 + 0.2^2 + 0.1^2) = sqrt(0.21)
  // C*(A) = sqrt(0.21) / (sqrt(0.21) + sqrt(0.03)) ~= 0.7258
  // C*(B) = sqrt(0.03) / (sqrt(0.21) + sqrt(0.03)) ~= 0.2742
  const expectedTopsisA = Math.round((Math.sqrt(0.21) / (Math.sqrt(0.21) + Math.sqrt(0.03))) * 10000) / 10000;
  const expectedTopsisB = Math.round((Math.sqrt(0.03) / (Math.sqrt(0.21) + Math.sqrt(0.03))) * 10000) / 10000;

  const topsisResult = rankActions([candA, candB], weights, 'topsis', {
    initialEr: 4,
    initialHr: 4,
    initialScore: 4,
    initialLevelRank: 4,
  });
  assert.equal(topsisResult.rankedItems[0].candidate.id, 'A');
  assert.equal(topsisResult.rankedItems[0].score, expectedTopsisA);
  assert.equal(topsisResult.rankedItems[1].candidate.id, 'B');
  assert.equal(topsisResult.rankedItems[1].score, expectedTopsisB);
});

// ---------------------------------------------------------------------------
// 3. DB Integration (Isolated In-Memory PGlite):
//    - Repeatable migrations for action_suggestion & mcdm_weight
//    - Missing GEMINI_API_KEY graceful fallback (rule + profile + notice)
//    - Rate limiting (15 calls per window -> 429 on 16th)
//    - MCDM weight persistence, RBAC 403 enforcement, audit_log, Top-10 toggle
// ---------------------------------------------------------------------------

test('Phase C DB integration: fallback when API key missing, RBAC weights CRUD, audit log, rate limit, and Top-10 MCDM vs Simple', async () => {
  await closeDbConnections();
  global._pgliteClient = new PGlite();
  global._drizzleDbInstance = undefined;
  resetRelationalSchemaReadyForTest();
  resetSuggestionRateLimitForTest();

  const prevApiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = '';

  try {
    await initLocalPostgresDatabase();
    await ensureRelationalCohraSchema();
    // Run migration twice to confirm idempotency
    resetRelationalSchemaReadyForTest();
    await ensureRelationalCohraSchema();

    // Verify new tables exist & mcdm_weight seeded with 6 rows summing to 1.00
    const weightConfig = await getMcdmWeightsConfig();
    const weightSum = Object.values(weightConfig.weights).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(weightSum - 1) < 1e-9);
    assert.equal(weightConfig.weights.riskReduction, 0.3);

    // Seed synthetic complex -> unit -> jobs -> activities -> assessments -> risk rows -> book chunk
    await executeSql(`INSERT INTO companies (id, name, code, industry_type, doc_prefix) VALUES ('ORG-C', 'Test', 'TC', 'Petro', 'TC') ON CONFLICT DO NOTHING;`);
    await executeSql(`INSERT INTO exposure_complexes (id, name) VALUES ('CMP-C', 'مجتمع تست ج');`);
    await executeSql(`INSERT INTO exposure_units (id, complex_id, name) VALUES ('U-C1', 'CMP-C', 'واحد ج۱');`);
    await executeSql(`
      INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, existing_controls) VALUES
        ('J-C1', 'CMP-C', 'U-C1', 'اپراتور بنزن', 4, 'ماسک'),
        ('J-C2', 'CMP-C', 'U-C1', 'انباردار ارگونومی', 45, 'پالت');
    `);
    await executeSql(`
      INSERT INTO exposure_job_activities (id, job_id, title, task_type)
      VALUES ('ACT-C1', 'J-C1', 'تخلیه مخزن', 'روتین');
    `);
    await executeSql(`
      INSERT INTO exposure_activity_exposures (
        id, activity_id, job_id, category, agent_name, normalized_agent_name,
        catalog_key, exposure_duration_text, existing_controls, required_controls
      ) VALUES (
        'EAE-C1', 'ACT-C1', 'J-C1', 'chemical', 'بنزن', 'بنزن',
        'chem_benzene', '۴ ساعت', 'تهویه عمومی', 'ایزولاسیون پمپ و نصب تهویه موضعی LEV'
      );
    `);

    const ra1 = await executeSql<{ id: number }>(
      `INSERT INTO risk_assessments (job_id, version, assessment_date, worker_count, source_hash) VALUES ('J-C1', 1, '2026-06-01', 4, 'hc1') RETURNING id;`
    );
    const ra2 = await executeSql<{ id: number }>(
      `INSERT INTO risk_assessments (job_id, version, assessment_date, worker_count, source_hash) VALUES ('J-C2', 1, '2026-06-01', 45, 'hc2') RETURNING id;`
    );
    const frRows = await executeSql<{ id: number; factor_name: string }>(`
      INSERT INTO risk_factor_results (
        assessment_id, category, factor_key, factor_name,
        measured_value, measured_text, oel, unit_of_measure,
        initial_er, initial_hr, initial_score, initial_level_rank,
        hazard_code, recommended_controls
      ) VALUES
        (${Number(ra1[0].id)}, 'chemical', 'chem_benzene', 'بنزن', 3, '3 ppm', 0.5, 'ppm', 5, 4, 5, 4, 'H350', 'نصب تهویه موضعی در محل تخلیه'),
        (${Number(ra2[0].id)}, 'ergonomic', 'erg_lifting', 'حمل دستی بار', 1.8, '1.8 LI', 1, 'LI', 4, 3, 4, 4, NULL, 'تأمین لیفتراک برقی')
      RETURNING id, factor_name;
    `);
    const benzeneId = Number(frRows.find((r) => r.factor_name === 'بنزن')!.id);
    const ergoId = Number(frRows.find((r) => r.factor_name === 'حمل دستی بار')!.id);

    // 1) Missing GEMINI_API_KEY triggers graceful rule + profile fallback
    const sugResp = await getOrGenerateRiskRowSuggestions({
      factorResultId: benzeneId,
      regenerate: false,
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(sugResp);
    assert.equal(sugResp.llmStatus, 'fallback');
    assert.equal(sugResp.fallbackNotice, FALLBACK_NOTICE_FA);
    assert.ok(sugResp.items.some((i) => i.sourceType === 'rule'));
    assert.ok(sugResp.items.some((i) => i.sourceType === 'profile'));

    // Cached retrieval must return cached: true
    const cachedResp = await getOrGenerateRiskRowSuggestions({
      factorResultId: benzeneId,
      regenerate: false,
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(cachedResp);
    assert.equal(cachedResp.cached, true);
    assert.equal(cachedResp.items.length, sugResp.items.length);

    // Joint agent group suggestion + ranking works
    const groupSug = await getOrGenerateAgentGroupSuggestions({
      factorName: 'بنزن',
      category: 'chemical',
      regenerate: false,
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-2',
    });
    assert.ok(groupSug);
    assert.equal(groupSug.targetType, 'agent_group');
    assert.ok(groupSug.items.length >= 2);

    // Rank risk row actions in WSM & TOPSIS modes
    const rankedWsm = await rankActionsForRiskRow({
      factorResultId: benzeneId,
      method: 'wsm',
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(rankedWsm && rankedWsm.rankedItems.length >= 2);
    assert.equal(rankedWsm.method, 'wsm');

    const rankedTopsis = await rankActionsForRiskRow({
      factorResultId: benzeneId,
      method: 'topsis',
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(rankedTopsis && rankedTopsis.rankedItems.length >= 2);
    assert.equal(rankedTopsis.method, 'topsis');

    // 2) RBAC on MCDM weights: non-allowed roles throw 403
    await assert.rejects(
      async () =>
        updateMcdmWeightsConfig({
          weights: { coverage: 0.9 },
          actorRole: 'unit_supervisor',
        }),
      (err: unknown) => (err as { statusCode?: number })?.statusCode === 403
    );

    // Allowed role saves weights and logs audit_log before/after
    const updatedWeights = await updateMcdmWeightsConfig({
      weights: {
        riskReduction: 0.05,
        hierarchy: 0.05,
        coverage: 0.75,
        feasibility: 0.05,
        speed: 0.05,
        cost: 0.05,
      },
      actorRole: 'occupational_hygienist',
    });
    assert.equal(updatedWeights.weights.coverage, 0.75);
    assert.equal(updatedWeights.updatedByRole, 'occupational_hygienist');

    const auditWeightRows = await executeSql<{
      action: string;
      actor_role: string;
      before_json: { riskReduction?: number };
      after_json: { coverage?: number };
    }>(
      `SELECT action, actor_role, before_json, after_json FROM audit_log WHERE entity = 'mcdm_weight' ORDER BY id DESC LIMIT 1;`
    );
    assert.equal(auditWeightRows.length, 1);
    assert.equal(auditWeightRows[0].action, 'update_weights');
    assert.equal(auditWeightRows[0].before_json.riskReduction, 0.3);
    assert.equal(auditWeightRows[0].after_json.coverage, 0.75);

    // 3) Top-10 Priority Queue: MCDM vs Simple toggle reacts to coverage weight
    const topMcdm = await getTopPriorityRiskRows(10, 'mcdm');
    assert.equal(topMcdm.method, 'mcdm');
    assert.equal(topMcdm.items.length, 2);
    // Because coverage=0.75, J-C2 (45 workers, ergoId) must outrank J-C1 (4 workers, benzeneId) in MCDM mode
    assert.equal(topMcdm.items[0].factorResultId, ergoId);
    assert.ok(typeof topMcdm.items[0].mcdmScore === 'number');

    const topSimple = await getTopPriorityRiskRows(10, 'simple');
    assert.equal(topSimple.method, 'simple');
    // In Phase B simple mode, R=5 (benzeneId) outranks R=4 (ergoId)
    assert.equal(topSimple.items[0].factorResultId, benzeneId);

    // Restore default weights
    await updateMcdmWeightsConfig({
      weights: DEFAULT_MCDM_WEIGHTS,
      actorRole: 'admin',
    });

    // 4) Rate limit check: 15 calls allowed per window, 16th rejected
    resetSuggestionRateLimitForTest();
    for (let i = 0; i < 15; i++) {
      assert.equal(checkAndConsumeSuggestionRateLimit('rl-user').allowed, true);
    }
    assert.equal(checkAndConsumeSuggestionRateLimit('rl-user').allowed, false);
  } finally {
    process.env.GEMINI_API_KEY = prevApiKey;
    resetSuggestionRateLimitForTest();
    await closeDbConnections();
  }
});
