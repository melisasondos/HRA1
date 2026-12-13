import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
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
import { closeDbConnections, executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  ensureRelationalCohraSchema,
  resetRelationalSchemaReadyForTest,
} from '../db/relationalCohraSync.ts';
import {
  buildProfileCandidatesForRisk,
  buildRagQueryForRisk,
  buildRuleBasedSuggestionsForRisk,
  checkAndConsumeSuggestionRateLimit,
  createControlActionLibraryItem,
  getMcdmWeightsConfig,
  getOrGenerateAgentGroupSuggestions,
  getOrGenerateRiskRowSuggestions,
  importControlActionLibraryJson,
  listControlActionAgents,
  listControlActionLibrary,
  listControlLevelReductionDefaults,
  matchLibraryCandidatesForRisk,
  normalizeLibraryAgentName,
  rankActionsForRiskRow,
  resetSuggestionRateLimitForTest,
  resolveAgentForRiskFactor,
  retrieveBookChunksForSuggestion,
  toggleControlActionLibraryStatus,
  updateControlActionLibraryItem,
  updateControlLevelReductionDefaults,
  updateMcdmWeightsConfig,
  validateAndMergeSuggestions,
  type RiskSuggestionInputContext,
} from '../server/correctiveActionSuggestionsService.ts';
import { getTopPriorityRiskRows } from '../server/correctiveActionsPhaseBService.ts';
import { ensureBookRagSchema } from './bookIngestor.ts';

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
// 1. Offline RAG Query Builder + Merge/Rule Validator + R-PPE-04 + Dedup
// ---------------------------------------------------------------------------

test('Phase C Offline: buildRagQueryForRisk builds domain-aware Persian query and caps length', () => {
  const qChem = buildRagQueryForRisk({
    factorName: 'بنزن',
    category: 'chemical',
    hazardCode: 'H350',
  });
  assert.ok(qChem.includes('بنزن'));
  assert.ok(qChem.includes('شیمیایی'));
  assert.ok(qChem.includes('H350'));
  assert.ok(qChem.length <= 220);

  const qNoise = buildRagQueryForRisk({
    factorName: 'صدا',
    category: 'physical',
  });
  assert.ok(qNoise.includes('صدا'));
  assert.ok(qNoise.includes('تراز فشار صوت'));

  const qErgo = buildRagQueryForRisk({
    factorName: 'حمل بار',
    category: 'ergonomic',
  });
  assert.ok(qErgo.includes('ارگونومی'));
});

test('Phase C Offline: validateAndMergeSuggestions evaluates R-PPE-04 across library/rule/profile and deduplicates', () => {
  const ctx = baseCtx();
  const rules = buildSeedRules();

  const ruleCandidates = buildRuleBasedSuggestionsForRisk(ctx, ['بنزن']);
  const profileCandidates = buildProfileCandidatesForRisk(ctx);
  const duplicateTitle = ruleCandidates[0].title;

  const libraryCandidates: ActionSuggestionCandidate[] = [
    {
      id: 'LIB-101',
      targetType: 'risk_row',
      factorResultId: ctx.factorResultId,
      title: 'راه‌اندازی تهویه موضعی در نقطه نمونه‌گیری',
      description: 'طراحی هود مکش موضعی مطابق توصیه فصل سوم کتاب مرجع.',
      controlLevelCode: 'engineering',
      controlLevelLabelFa: getControlLevelLabelFa('engineering'),
      suggestedScopeType: 'job',
      sourceType: 'library',
      sourceLabelFa: 'کتابخانه‌ی اقدامات',
      chunkId: 42,
      chapterNumber: 3,
      referenceStatus: 'verified',
      erReduction: 2,
      hrReduction: 1,
      feasibility: 3,
      speed: 3,
      relativeCost: 3,
      coverageCount: ctx.coverageCount,
      rationale: 'مستند به فصل ۳ کتاب مرجع',
      ruleWarnings: [],
      forbiddenByRules: false,
    },
    {
      id: 'LIB-PPE',
      targetType: 'risk_row',
      factorResultId: ctx.factorResultId,
      title: 'الزام صرف به ماسک فیلتردار',
      description: 'تأمین ماسک تنفسی برای اپراتور',
      controlLevelCode: 'ppe',
      controlLevelLabelFa: getControlLevelLabelFa('ppe'),
      suggestedScopeType: 'job',
      sourceType: 'library',
      sourceLabelFa: 'کتابخانه‌ی اقدامات',
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: 1,
      hrReduction: 0,
      feasibility: 5,
      speed: 5,
      relativeCost: 1,
      coverageCount: ctx.coverageCount,
      rationale: 'آیتم صرفاً PPE جهت تست قاعده',
      ruleWarnings: [],
      forbiddenByRules: false,
    },
    {
      id: 'LIB-DUP',
      targetType: 'risk_row',
      factorResultId: ctx.factorResultId,
      title: duplicateTitle,
      description: 'عنوان تکراری',
      controlLevelCode: 'substitute',
      controlLevelLabelFa: getControlLevelLabelFa('substitute'),
      suggestedScopeType: 'job',
      sourceType: 'library',
      sourceLabelFa: 'کتابخانه‌ی اقدامات',
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: 2,
      hrReduction: 1,
      feasibility: 2,
      speed: 2,
      relativeCost: 4,
      coverageCount: ctx.coverageCount,
      rationale: 'تکراری',
      ruleWarnings: [],
      forbiddenByRules: false,
    },
  ];

  const merged = validateAndMergeSuggestions({
    ctx,
    libraryCandidates,
    ruleCandidates,
    profileCandidates,
    activeRules: rules,
    carcinogenKeywords: ['بنزن'],
  });

  const libItem = merged.find((m) => m.title.includes('تهویه موضعی در نقطه نمونه‌گیری'));
  assert.ok(libItem);
  assert.equal(libItem.sourceType, 'library');
  assert.equal(libItem.chunkId, 42);
  assert.equal(libItem.chapterNumber, 3);
  assert.equal(libItem.referenceStatus, 'verified');

  const ppeItem = merged.find((m) => m.title.includes('ماسک فیلتردار'));
  assert.ok(ppeItem);
  assert.equal(ppeItem.forbiddenByRules, true);
  assert.ok(ppeItem.ruleWarnings.some((w) => w.includes('R-PPE-04')));

  // All allowed items must sort strictly before any forbiddenByRules item
  const firstForbiddenIdx = merged.findIndex((m) => m.forbiddenByRules);
  assert.ok(firstForbiddenIdx >= 0);
  assert.ok(merged.slice(firstForbiddenIdx).every((m) => m.forbiddenByRules));
  assert.ok(merged.slice(firstForbiddenIdx).some((m) => m.id === ppeItem.id));

  // Deduplication check: duplicateTitle appears once
  assert.equal(merged.filter((m) => m.title === duplicateTitle).length, 1);

  // Profile candidate preserved
  assert.ok(merged.some((m) => m.sourceType === 'profile'));
});

// ---------------------------------------------------------------------------
// 2. MCDM Normalization, Exact WSM & TOPSIS Numeric Calculations + ALARP
// ---------------------------------------------------------------------------

test('Phase C Offline: normalizeMcdmWeights handles negatives/unscaled numbers and sums to 1.0000', () => {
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

test('Phase C Offline: computeExpectedResidualCohra uses ceil(sqrt(ER * HR)) and triggers ALARP warning for R >= 4', () => {
  const stillHigh = computeExpectedResidualCohra({
    initialEr: 5,
    initialHr: 5,
    initialScore: 5,
    erReduction: 1,
    hrReduction: 1,
  });
  assert.equal(stillHigh.predictedResidualEr, 4);
  assert.equal(stillHigh.predictedResidualHr, 4);
  assert.equal(stillHigh.predictedResidualScore, 4);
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
  assert.equal(safeLow.predictedResidualScore, 3);
  assert.equal(safeLow.expectedRiskReduction, 1);
  assert.equal(safeLow.alarpWarning, false);
});

test('Phase C Offline: rankActions matches exact hand-calculated WSM and TOPSIS scores', () => {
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
    sourceType: 'library',
    sourceLabelFa: 'کتابخانه‌ی اقدامات',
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

  const wsmResult = rankActions([candA, candB], weights, 'wsm', {
    initialEr: 4,
    initialHr: 4,
    initialScore: 4,
    initialLevelRank: 4,
  });
  assert.equal(wsmResult.rankedItems[0].candidate.id, 'A');
  assert.equal(wsmResult.rankedItems[0].score, 0.7);
  assert.equal(wsmResult.rankedItems[1].candidate.id, 'B');
  assert.equal(wsmResult.rankedItems[1].score, 0.3);

  const expectedTopsisA =
    Math.round((Math.sqrt(0.21) / (Math.sqrt(0.21) + Math.sqrt(0.03))) * 10000) / 10000;
  const expectedTopsisB =
    Math.round((Math.sqrt(0.03) / (Math.sqrt(0.21) + Math.sqrt(0.03))) * 10000) / 10000;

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
//    - Seeded library across all 5 categories + generic fallback
//    - Offline suggestions (llm_status='offline', fallbackNotice=null)
//    - Local FTS top-3 book chunks & empty match handling
//    - Library CRUD + bulk JSON import + Reduction defaults monotonic check + RBAC + audit_log
//    - Top-10 default 'simple' method
// ---------------------------------------------------------------------------

test('Phase C Offline DB integration: library, defaults, FTS top-3, RBAC, audit_log, and Top-10 simple default', async () => {
  await closeDbConnections();
  global._pgliteClient = new PGlite({ extensions: { pg_trgm } });
  global._drizzleDbInstance = undefined;
  resetRelationalSchemaReadyForTest();
  resetSuggestionRateLimitForTest();

  try {
    await initLocalPostgresDatabase();
    await ensureBookRagSchema();
    await ensureRelationalCohraSchema();
    // Idempotency re-run check
    resetRelationalSchemaReadyForTest();
    await ensureRelationalCohraSchema();

    // 1) Control action library covers all 5 hazard categories and generic fallback rows
    const libAll = await listControlActionLibrary();
    assert.ok(libAll.length >= 20);
    for (const cat of ['physical', 'chemical', 'ergonomic', 'biological', 'psychosocial']) {
      assert.ok(libAll.some((r) => r.category === cat), `Missing library rows for ${cat}`);
      assert.ok(
        libAll.some((r) => r.category === cat && r.factorName === null),
        `Missing category generic row for ${cat}`
      );
    }

    // 2) Control level reduction defaults has 6 ordered hierarchy rows
    const defaultsList = await listControlLevelReductionDefaults();
    assert.equal(defaultsList.length, 6);
    assert.equal(defaultsList[0].controlLevelCode, 'eliminate');
    assert.equal(defaultsList[5].controlLevelCode, 'monitoring');

    // RBAC 403 check on defaults & library mutations
    await assert.rejects(
      async () =>
        updateControlLevelReductionDefaults({
          items: defaultsList.map((d) => ({ ...d })),
          actorRole: 'unit_supervisor',
        }),
      (err: unknown) => (err as { statusCode?: number })?.statusCode === 403
    );
    await assert.rejects(
      async () =>
        createControlActionLibraryItem({
          input: {
            category: 'chemical',
            title: 'تست غیرمجاز',
            description: 'تست',
            controlLevelCode: 'engineering',
          },
          actorRole: 'unit_supervisor',
        }),
      (err: unknown) => (err as { statusCode?: number })?.statusCode === 403
    );

    // Monotonicity validation check (ppe > eliminate erReduction must reject with 400)
    await assert.rejects(
      async () =>
        updateControlLevelReductionDefaults({
          items: defaultsList.map((d) =>
            d.controlLevelCode === 'ppe' ? { ...d, erReduction: 3 } : { ...d }
          ),
          actorRole: 'occupational_hygienist',
        }),
      (err: unknown) => (err as { statusCode?: number })?.statusCode === 400
    );

    // Valid reduction defaults edit updates table and writes audit_log
    const savedDefaults = await updateControlLevelReductionDefaults({
      items: defaultsList.map((d) =>
        d.controlLevelCode === 'engineering' ? { ...d, feasibility: 5 } : { ...d }
      ),
      actorRole: 'occupational_hygienist',
    });
    assert.equal(
      savedDefaults.find((d) => d.controlLevelCode === 'engineering')?.feasibility,
      5
    );

    // CRUD + status toggle + bulk JSON import on library
    const createdLib = await createControlActionLibraryItem({
      input: {
        category: 'chemical',
        factorKey: 'chem_h2s',
        factorName: 'سولفید هیدروژن',
        title: 'نصب سیستم پایش ثابت H2S',
        description: 'نصب سنسورهای ثابت و هشداردهنده',
        controlLevelCode: 'engineering',
        suggestedScopeType: 'unit',
        status: 'active',
      },
      actorRole: 'hse_manager',
    });
    assert.equal(createdLib.factorName, 'سولفید هیدروژن');

    const updatedLib = await updateControlActionLibraryItem({
      id: createdLib.id,
      updates: { title: 'نصب سیستم پایش ثابت و اینترلاک H2S' },
      actorRole: 'hse_manager',
    });
    assert.equal(updatedLib.title, 'نصب سیستم پایش ثابت و اینترلاک H2S');

    const draftedLib = await toggleControlActionLibraryStatus({
      id: createdLib.id,
      status: 'draft',
      actorRole: 'admin',
    });
    assert.equal(draftedLib.status, 'draft');

    const importedRes = await importControlActionLibraryJson({
      items: [
        {
          category: 'chemical',
          factorName: 'گاز کلر',
          title: 'اسکرابر قلیایی خنثی‌سازی نشت کلر',
          description: 'جمع‌آوری و اسکرابر اضطراری گاز کلر',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          status: 'active',
        },
      ],
      actorRole: 'admin',
    });
    assert.equal(importedRes.inserted, 1);

    // 3) Seed synthetic data + 4 book chunks for local FTS & offline suggestion pipeline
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

    await executeSql(`
      INSERT INTO book_chapters (chapter_number, title, chunk_count)
      VALUES (2, 'کنترل مهندسی مواد شیمیایی', 4)
      ON CONFLICT (chapter_number) DO NOTHING;
    `);
    await executeSql(`
      INSERT INTO book_chunks (
        book_version, chunk_key, chapter_number, chapter_title, section_path, section_title,
        level, kind, chunk_type, ordinal_start, ordinal_end, content, normalized_content, content_hash, token_count, search_tsv
      ) VALUES
        (2, 't-ch2-1', 2, 'کنترل مهندسی مواد شیمیایی', '2.1', 'تهویه موضعی بنزن', 2, NULL, 'text', 1, 10, 'استفاده از تهویه موضعی LEV برای بخارات بنزن در پالایشگاه ضروری است.', 'استفاده از تهویه موضعی بنزن در پالایشگاه', 'h1', 12, to_tsvector('simple', 'تهویه موضعی بنزن پالایشگاه شیمیایی')),
        (2, 't-ch2-2', 2, 'کنترل مهندسی مواد شیمیایی', '2.2', 'سیستم بسته نمونه‌گیری', 2, NULL, 'text', 11, 20, 'سیستم نمونه‌برداری حلقه بسته برای مواد سرطان‌زا مانند بنزن پیشنهاد می‌شود.', 'سیستم نمونه برداری حلقه بسته بنزن', 'h2', 12, to_tsvector('simple', 'نمونه برداری حلقه بسته بنزن سرطان زا')),
        (2, 't-ch2-3', 2, 'کنترل مهندسی مواد شیمیایی', '2.3', 'پایش محیطی بنزن', 2, NULL, 'text', 21, 30, 'اندازه‌گیری دوره‌ای غلظت بنزن و مقایسه با حد مجاز شغلی انجام شود.', 'اندازه گیری دوره ای بنزن', 'h3', 12, to_tsvector('simple', 'اندازه گیری بنزن حد مجاز شغلی')),
        (2, 't-ch2-4', 2, 'کنترل مهندسی مواد شیمیایی', '2.4', 'تجهیزات ایمنی بنزن', 2, NULL, 'text', 31, 40, 'پایش بخارات بنزن در مخازن نگهداری پتروشیمی.', 'پایش بخارات بنزن', 'h4', 10, to_tsvector('simple', 'پایش بخارات بنزن مخازن'));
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
        level_source, hazard_code, recommended_controls
      ) VALUES
        (${Number(ra1[0].id)}, 'chemical', 'chem_benzene', 'بنزن', 3, '3 ppm', 0.5, 'ppm', 5, 4, 5, 4, 'measured', 'H350', 'نصب تهویه موضعی در محل تخلیه'),
        (${Number(ra2[0].id)}, 'ergonomic', 'erg_lifting', 'حمل دستی بار', 1.8, '1.8 LI', 1, 'LI', 4, 3, 4, 4, 'measured', NULL, 'تأمین لیفتراک برقی')
      RETURNING id, factor_name;
    `);
    const benzeneId = Number(frRows.find((r) => r.factor_name === 'بنزن')!.id);
    const ergoId = Number(frRows.find((r) => r.factor_name === 'حمل دستی بار')!.id);

    // 4) Offline suggestions run: llmStatus='offline', fallbackNotice=null, top 3 book chunks
    const sugResp = await getOrGenerateRiskRowSuggestions({
      factorResultId: benzeneId,
      regenerate: false,
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(sugResp);
    assert.equal(sugResp.llmStatus, 'offline');
    assert.equal(sugResp.fallbackNotice, null);
    assert.ok(sugResp.items.some((i) => i.sourceType === 'library'));
    assert.ok(sugResp.items.some((i) => i.sourceType === 'rule'));
    assert.ok(sugResp.items.some((i) => i.sourceType === 'profile'));
    assert.ok(sugResp.retrievedChunksPreview.length <= 3 && sugResp.retrievedChunksPreview.length >= 1);

    // Unknown factor falls back to generic category rows (factor_name IS NULL) and returns 0 book chunks
    const unknownLib = await matchLibraryCandidatesForRisk(
      baseCtx({
        factorKey: 'chem_exotic_unknown',
        factorName: 'ماده شیمیایی ناشناخته تست۹۹',
        category: 'chemical',
      })
    );
    assert.ok(unknownLib.length >= 1, 'Expected generic chemical library fallback actions');

    const noBookRes = await retrieveBookChunksForSuggestion({
      factorName: 'zzzz_nonexistent_token_xyz987',
      category: 'chemical',
    });
    assert.equal(noBookRes.chunks.length, 0);

    // Cached retrieval must return cached: true
    const cachedResp = await getOrGenerateRiskRowSuggestions({
      factorResultId: benzeneId,
      regenerate: false,
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(cachedResp);
    assert.equal(cachedResp.cached, true);
    assert.equal(cachedResp.llmStatus, 'offline');

    // Agent group offline suggestions & WSM/TOPSIS ranking
    const groupSug = await getOrGenerateAgentGroupSuggestions({
      factorName: 'بنزن',
      category: 'chemical',
      regenerate: false,
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-2',
    });
    assert.ok(groupSug && groupSug.llmStatus === 'offline' && groupSug.items.length >= 2);

    const rankedWsm = await rankActionsForRiskRow({
      factorResultId: benzeneId,
      method: 'wsm',
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(rankedWsm && rankedWsm.rankedItems.length >= 2 && rankedWsm.method === 'wsm');

    const rankedTopsis = await rankActionsForRiskRow({
      factorResultId: benzeneId,
      method: 'topsis',
      actorRole: 'occupational_hygienist',
      userRateKey: 'test-user-1',
    });
    assert.ok(rankedTopsis && rankedTopsis.rankedItems.length >= 2 && rankedTopsis.method === 'topsis');

    // 5) RBAC on MCDM weights + audit_log + Top-10 Default Simple vs MCDM
    await assert.rejects(
      async () =>
        updateMcdmWeightsConfig({
          weights: { coverage: 0.9 },
          actorRole: 'unit_supervisor',
        }),
      (err: unknown) => (err as { statusCode?: number })?.statusCode === 403
    );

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

    const topDefault = await getTopPriorityRiskRows(10);
    assert.equal(topDefault.method, 'simple', 'Default Top-10 method must be simple');
    assert.equal(topDefault.items[0].factorResultId, benzeneId);

    const topMcdm = await getTopPriorityRiskRows(10, 'mcdm');
    assert.equal(topMcdm.method, 'mcdm');
    assert.equal(topMcdm.items[0].factorResultId, ergoId);

    await updateMcdmWeightsConfig({
      weights: DEFAULT_MCDM_WEIGHTS,
      actorRole: 'admin',
    });

    // Rate limit check (60 calls/window in offline mode)
    resetSuggestionRateLimitForTest();
    for (let i = 0; i < 60; i++) {
      assert.equal(checkAndConsumeSuggestionRateLimit('rl-user').allowed, true);
    }
    assert.equal(checkAndConsumeSuggestionRateLimit('rl-user').allowed, false);
  } finally {
    resetSuggestionRateLimitForTest();
    await closeDbConnections();
  }
});

test('Phase C Offline: structured control-action-library JSON import, idempotency, normalization, cross-category & fallback', async () => {
  await closeDbConnections();
  global._pgliteClient = new PGlite({ extensions: { pg_trgm } });
  global._drizzleDbInstance = undefined;
  resetRelationalSchemaReadyForTest();
  resetSuggestionRateLimitForTest();

  try {
    await initLocalPostgresDatabase();
    await ensureBookRagSchema();
    await ensureRelationalCohraSchema();

    const beforeSeedRows = await listControlActionLibrary();
    assert.equal(beforeSeedRows.filter((r) => r.status === 'active').length, 35);

    const jsonPath = path.resolve(process.cwd(), 'public/assets/aistudio/control-action-library_2bed7e09.json');
    const payload = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

    // First import: deactivates 35 legacy seed rows, imports 45 agents, 138 aliases, 166 active actions
    const firstImport = await importControlActionLibraryJson({
      payload,
      actorRole: 'admin',
    });
    assert.equal(firstImport.agentsUpserted, 45);
    assert.equal(firstImport.aliasesSynced, 138);
    assert.equal(firstImport.legacyDeactivated, 35);
    assert.equal(firstImport.inserted, 166);
    assert.equal(firstImport.updated, 0);

    const agents = await listControlActionAgents();
    assert.equal(agents.length, 45);
    const totalAliases = agents.reduce((sum, a) => sum + a.aliases.length, 0);
    assert.equal(totalAliases, 138);

    const allLibraryAfterFirst = await listControlActionLibrary();
    const activeAfterFirst = allLibraryAfterFirst.filter((r) => r.status === 'active');
    const inactiveAfterFirst = allLibraryAfterFirst.filter((r) => r.status === 'inactive');
    assert.equal(activeAfterFirst.length, 166);
    assert.equal(inactiveAfterFirst.length, 35);
    assert.equal(allLibraryAfterFirst.length, 201);

    // Second import (idempotency): 0 inserted, 166 updated, 0 legacyDeactivated, no duplicates
    const secondImport = await importControlActionLibraryJson({
      payload,
      actorRole: 'admin',
    });
    assert.equal(secondImport.agentsUpserted, 45);
    assert.equal(secondImport.inserted, 0);
    assert.equal(secondImport.updated, 166);
    assert.equal(secondImport.legacyDeactivated, 0);

    const allLibraryAfterSecond = await listControlActionLibrary();
    assert.equal(allLibraryAfterSecond.filter((r) => r.status === 'active').length, 166);
    assert.equal(allLibraryAfterSecond.filter((r) => r.status === 'inactive').length, 35);
    assert.equal(allLibraryAfterSecond.length, 201);

    // Normalization check
    assert.equal(
      normalizeLibraryAgentName('اسيد‌سولفوريک (H2SO4)'),
      normalizeLibraryAgentName('اسید سولفوریک h2so4')
    );

    // Different spellings of Sulfuric Acid resolve to chem_h2so4
    for (const variant of ['H2SO4', 'h2so4', 'اسید سولفوریک', 'اسيد سولفوريک']) {
      const res = await resolveAgentForRiskFactor(variant, 'chemical');
      assert.ok(res, `Expected resolution for ${variant}`);
      assert.equal(res.agentKey, 'chem_h2so4');
      assert.equal(res.matchMode, 'exact_alias');
      const matched = await matchLibraryCandidatesForRisk(
        baseCtx({
          factorKey: 'chem_h2so4_test',
          factorName: variant,
          category: 'chemical',
        })
      );
      assert.ok(matched.length >= 1);
      assert.ok(matched.every((m) => m.sourceType === 'library'));
    }

    // Cross-category match: "بنزن" recorded under "physical" resolves to chem_benzene
    const crossRes = await resolveAgentForRiskFactor('بنزن', 'physical');
    assert.ok(crossRes);
    assert.equal(crossRes.agentKey, 'chem_benzene');
    assert.equal(crossRes.agentCategory, 'chemical');
    assert.equal(crossRes.matchMode, 'exact_alias');
    const crossMatches = await matchLibraryCandidatesForRisk(
      baseCtx({
        factorKey: 'phys_benzene_misclassified',
        factorName: 'بنزن',
        category: 'physical',
      })
    );
    assert.ok(crossMatches.length >= 1);
    assert.ok(crossMatches.some((m) => m.rationale.includes('بنزن')));

    // Inclusion match (>= 4 chars) picks longest alias_norm
    const inclusionRes = await resolveAgentForRiskFactor('بخارات غلیظ اسید سولفوریک صنعتی', 'chemical');
    assert.ok(inclusionRes);
    assert.equal(inclusionRes.agentKey, 'chem_h2so4');
    assert.equal(inclusionRes.matchMode, 'inclusion_alias');

    // Short (< 4 chars) unmapped name does NOT false-match via inclusion; falls back to category generic
    const shortRes = await resolveAgentForRiskFactor('n', 'psychosocial');
    assert.ok(shortRes);
    assert.equal(shortRes.agentKey, 'psy_gen');
    assert.equal(shortRes.matchMode, 'category_generic');

    const lmpRes = await resolveAgentForRiskFactor('LMP', 'chemical');
    assert.ok(lmpRes);
    assert.equal(lmpRes.agentKey, 'chem_gen');
    assert.equal(lmpRes.matchMode, 'category_generic');

    // Unknown factor falls back to generic agent of its category
    const unknownRes = await resolveAgentForRiskFactor('ماده آزمایشی کاملاً ناشناخته', 'ergonomic');
    assert.ok(unknownRes);
    assert.equal(unknownRes.agentKey, 'erg_gen');
    assert.equal(unknownRes.matchMode, 'category_generic');
    const unknownMatches = await matchLibraryCandidatesForRisk(
      baseCtx({
        factorKey: 'erg_unknown_test',
        factorName: 'ماده آزمایشی کاملاً ناشناخته',
        category: 'ergonomic',
      })
    );
    assert.ok(unknownMatches.length >= 1);
  } finally {
    resetSuggestionRateLimitForTest();
    await closeDbConnections();
  }
});

