import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import {
  DEFAULT_CONTROL_RULES_SEED,
  calculateCohraResidualRisk,
  computeAutoDueDateIso,
  computeAutoDueDays,
  evaluateControlRulesForRiskRow,
  evaluateRulesForActionFromDb,
  resolveResponsibleRole,
  validateStatusTransition,
  type RiskRowForRules,
} from './correctiveActionRulesEngine.ts';
import type { ControlRuleRecord, CorrectiveActionStatusCode } from '../types.ts';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  ensureRelationalCohraSchema,
  resetRelationalSchemaReadyForTest,
} from '../db/relationalCohraSync.ts';
import { compareTopPriorityRiskRows } from './riskPriorityRanking.ts';
import {
  getRiskMapData,
  getRiskRowDetail,
  getTopPriorityRiskRows,
  listAgentGroupRiskRows,
  listAgentRiskGroups,
} from '../server/correctiveActionsPhaseBService.ts';
import {
  createCorrectiveActionWorkflow,
  deleteCorrectiveActionWorkflow,
  updateCorrectiveActionWorkflow,
} from '../server/correctiveActionsService.ts';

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

function baseRiskRow(overrides: Partial<RiskRowForRules> = {}): RiskRowForRules {
  return {
    factorResultId: 101,
    category: 'chemical',
    factorKey: 'chem_toluene',
    factorName: 'تولوئن',
    measuredValue: 10,
    measuredText: '10 ppm',
    oel: 20,
    unitOfMeasure: 'ppm',
    initialScore: 2,
    initialLevelRank: 2,
    hazardCode: 'H225',
    consequence: 'سردرد و تحریک تنفسی',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. All 6 Mandatory Rules + Auto Due Date + Role-only Enforcement
// ---------------------------------------------------------------------------

test('Rule R-HIER-01 & R-PPE-04 block PPE-only action on risk >= 4 and allow engineering+', () => {
  const rules = buildSeedRules();
  const highRisk = baseRiskRow({ initialScore: 4, initialLevelRank: 4 });

  const ppeViolations = evaluateControlRulesForRiskRow({
    rules,
    riskRow: highRisk,
    actionsForRisk: [
      {
        id: 'TEST-PPE-1',
        title: 'تأمین ماسک نیم‌صورت',
        controlLevelCode: 'ppe',
        statusCode: 'proposed',
        dueDateAuto: '2026-06-01',
        createdAt: '2026-05-01',
      },
    ],
  });
  const codes = ppeViolations.map((v) => v.ruleCode);
  assert.ok(codes.includes('R-HIER-01'), 'Expected R-HIER-01 violation for risk >= 4 without engineering+');
  assert.ok(codes.includes('R-PPE-04'), 'Expected R-PPE-04 violation for PPE-only on risk >= 4');

  const okViolations = evaluateControlRulesForRiskRow({
    rules,
    riskRow: highRisk,
    actionsForRisk: [
      {
        id: 'TEST-ENG-1',
        title: 'نصب تهویه موضعی LEV',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDateAuto: '2026-07-01',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.equal(okViolations.length, 0);
});

test('Rule R-LIM-02 blocks actions > 30 days when measuredValue > oel and passes <= 30 days', () => {
  const rules = buildSeedRules();
  const aboveOelRow = baseRiskRow({
    measuredValue: 35,
    oel: 20,
    initialScore: 3,
    initialLevelRank: 3,
  });

  const lateViolations = evaluateControlRulesForRiskRow({
    rules,
    riskRow: aboveOelRow,
    actionsForRisk: [
      {
        id: 'TEST-LATE-1',
        title: 'بهبود تهویه',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDate: '2026-07-15',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.ok(lateViolations.some((v) => v.ruleCode === 'R-LIM-02'));

  const timelyViolations = evaluateControlRulesForRiskRow({
    rules,
    riskRow: aboveOelRow,
    actionsForRisk: [
      {
        id: 'TEST-TIMELY-1',
        title: 'بهبود فوری تهویه',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDate: '2026-05-25',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.equal(timelyViolations.length, 0);
});

test('Rule R-CARC-01 requires source control (eliminate/substitute/engineering) for carcinogens', () => {
  const rules = buildSeedRules();
  const benzeneRow = baseRiskRow({
    factorKey: 'chem_benzene',
    factorName: 'بنزن',
    hazardCode: 'H350',
    initialScore: 3,
    initialLevelRank: 3,
  });

  const adminOnlyViolations = evaluateControlRulesForRiskRow({
    rules,
    riskRow: benzeneRow,
    actionsForRisk: [
      {
        id: 'TEST-CARC-ADMIN',
        title: 'چرخش شغلی پرسنل',
        controlLevelCode: 'administrative',
        statusCode: 'proposed',
        dueDate: '2026-05-20',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.ok(adminOnlyViolations.some((v) => v.ruleCode === 'R-CARC-01'));

  const sourceControlOk = evaluateControlRulesForRiskRow({
    rules,
    riskRow: benzeneRow,
    actionsForRisk: [
      {
        id: 'TEST-CARC-ENG',
        title: 'نمونه‌گیری حلقه بسته Closed-Loop',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDate: '2026-05-20',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.equal(sourceControlOk.length, 0);
});

test('Rule R-NOISE-03 requires monitoring + hearing PPE when noise >= 85 dBA', () => {
  const rules = buildSeedRules();
  const loudNoiseRow = baseRiskRow({
    category: 'physical',
    factorKey: 'phys_noise',
    factorName: 'صدا (تراز فشار صوت)',
    measuredValue: 88,
    measuredText: '88 dBA',
    oel: 85,
    unitOfMeasure: 'dBA',
    initialScore: 3,
    initialLevelRank: 3,
    hazardCode: null,
  });

  const missingBoth = evaluateControlRulesForRiskRow({
    rules,
    riskRow: loudNoiseRow,
    actionsForRisk: [
      {
        id: 'TEST-NOISE-ENG',
        title: 'عایق صوتی پمپ',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDate: '2026-05-20',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.ok(missingBoth.some((v) => v.ruleCode === 'R-NOISE-03'));

  const monitoringOnlyWithAudiometryTitle = evaluateControlRulesForRiskRow({
    rules,
    riskRow: loudNoiseRow,
    actionsForRisk: [
      {
        id: 'TEST-NOISE-MON-ONLY',
        title: 'پایش شنوایی‌سنجی دوره‌ای',
        controlLevelCode: 'monitoring',
        statusCode: 'proposed',
        dueDate: '2026-05-20',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.ok(
    monitoringOnlyWithAudiometryTitle.some((v) => v.ruleCode === 'R-NOISE-03'),
    'Monitoring-only audiometry action must not satisfy hearing PPE requirement without separate/PPE action'
  );

  const compliant = evaluateControlRulesForRiskRow({
    rules,
    riskRow: loudNoiseRow,
    actionsForRisk: [
      {
        id: 'TEST-NOISE-MON',
        title: 'شنوایی‌سنجی دوره‌ای ادیومتری',
        controlLevelCode: 'monitoring',
        statusCode: 'proposed',
        dueDate: '2026-05-20',
        createdAt: '2026-05-01',
      },
      {
        id: 'TEST-NOISE-PPE',
        title: 'الزام استفاده از گوشی حفاظتی ایرماف',
        controlLevelCode: 'ppe',
        statusCode: 'proposed',
        dueDate: '2026-05-20',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.equal(compliant.length, 0);
});

test('Rule R-ERGO-01 enforces <= 60 day deadline for ergonomic risks >= 3', () => {
  const rules = buildSeedRules();
  const ergoRow = baseRiskRow({
    category: 'ergonomic',
    factorKey: 'erg_lifting',
    factorName: 'حمل دستی بار (NIOSH)',
    measuredValue: 2.2,
    oel: 1,
    unitOfMeasure: 'LI',
    initialScore: 3,
    initialLevelRank: 3,
    hazardCode: null,
  });

  const lateErgo = evaluateControlRulesForRiskRow({
    rules,
    riskRow: ergoRow,
    actionsForRisk: [
      {
        id: 'TEST-ERGO-LATE',
        title: 'طراحی ایستگاه کار',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDate: '2026-08-20',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.ok(lateErgo.some((v) => v.ruleCode === 'R-ERGO-01'));

  const okErgo = evaluateControlRulesForRiskRow({
    rules,
    riskRow: ergoRow,
    actionsForRisk: [
      {
        id: 'TEST-ERGO-OK',
        title: 'تأمین جک پالت برقی',
        controlLevelCode: 'engineering',
        statusCode: 'proposed',
        dueDate: '2026-05-25',
        createdAt: '2026-05-01',
      },
    ],
  });
  assert.equal(okErgo.length, 0);
});

test('Auto due date calculation (30/90 for risk>=4, 60/120 for <4, 30-day cap when >OEL) and role-only validation', () => {
  assert.equal(computeAutoDueDays({ initialScore: 4, controlLevelCode: 'administrative' }), 30);
  assert.equal(computeAutoDueDays({ initialScore: 4, controlLevelCode: 'engineering' }), 90);
  assert.equal(computeAutoDueDays({ initialScore: 2, controlLevelCode: 'ppe' }), 60);
  assert.equal(computeAutoDueDays({ initialScore: 3, controlLevelCode: 'eliminate' }), 120);
  assert.equal(
    computeAutoDueDays({ initialScore: 4, controlLevelCode: 'engineering', measuredValue: 25, oel: 10 }),
    30
  );
  assert.equal(
    computeAutoDueDays({
      initialScore: 4,
      controlLevelCode: 'engineering',
      measuredValue: 25,
      oel: 10,
      applyLimitOelCap: false,
    }),
    90
  );
  assert.equal(
    computeAutoDueDays({
      initialScore: 3,
      controlLevelCode: 'eliminate',
      measuredValue: 25,
      oel: 10,
      applyLimitOelCap: false,
    }),
    120
  );

  const iso = computeAutoDueDateIso({
    initialScore: 4,
    controlLevelCode: 'engineering',
    baseDate: '2026-01-01T00:00:00Z',
  });
  assert.equal(iso.dueDays, 90);
  assert.equal(iso.dueDateAuto, '2026-04-01');

  const validRole = resolveResponsibleRole('hse_expert');
  assert.equal(validRole.valid, true);
  assert.equal(validRole.code, 'hse_expert');

  const personalName = resolveResponsibleRole('علی رضایی');
  assert.equal(personalName.valid, false);
});

// ---------------------------------------------------------------------------
// 2. Status Transitions (Allowed & Disallowed)
// ---------------------------------------------------------------------------

test('Status workflow transitions enforce proposed -> approved -> in_progress -> done and reject invalid jumps', () => {
  const validPairs: Array<[CorrectiveActionStatusCode, CorrectiveActionStatusCode]> = [
    ['proposed', 'approved'],
    ['proposed', 'rejected'],
    ['approved', 'in_progress'],
    ['approved', 'rejected'],
    ['in_progress', 'done'],
  ];
  for (const [from, to] of validPairs) {
    assert.equal(validateStatusTransition(from, to).allowed, true, `Expected ${from} -> ${to} allowed`);
  }

  const invalidPairs: Array<[CorrectiveActionStatusCode, CorrectiveActionStatusCode]> = [
    ['proposed', 'in_progress'],
    ['proposed', 'done'],
    ['approved', 'done'],
    ['in_progress', 'rejected'],
    ['in_progress', 'approved'],
    ['done', 'proposed'],
    ['done', 'in_progress'],
    ['rejected', 'approved'],
    ['rejected', 'proposed'],
  ];
  for (const [from, to] of invalidPairs) {
    assert.equal(validateStatusTransition(from, to).allowed, false, `Expected ${from} -> ${to} rejected`);
  }
});

// ---------------------------------------------------------------------------
// 3. COHRA Residual Risk Calculation & ALARP Warning
// ---------------------------------------------------------------------------

test('COHRA residual risk R = ceil(sqrt(ER * HR)) triggers ALARP warning when R > 2', () => {
  const low = calculateCohraResidualRisk(1, 2); // ceil(sqrt(2)) = 2
  assert.equal(low.score, 2);
  assert.equal(low.alarpWarning, false);
  assert.equal(low.alarpWarningMessage, null);

  const moderate = calculateCohraResidualRisk(2, 3); // ceil(sqrt(6)) = 3
  assert.equal(moderate.score, 3);
  assert.equal(moderate.alarpWarning, true);
  assert.ok(moderate.alarpWarningMessage?.includes('ALARP'));

  const high = calculateCohraResidualRisk(4, 4); // ceil(4) = 4
  assert.equal(high.score, 4);
  assert.equal(high.alarpWarning, true);

  assert.throws(() => calculateCohraResidualRisk(0, 2));
  assert.throws(() => calculateCohraResidualRisk(3, 6));
});

// ---------------------------------------------------------------------------
// 4. Idempotent Migration Repeatability & DB-backed Audit Log / Link / Residual
//    (100% isolated in-memory PGlite — never touches data/postgres_local or JSON)
// ---------------------------------------------------------------------------

test('Incremental SQL migrations are repeatable (idempotent) and support control_rule, action_risk_link, residual_risk, and audit_log', async () => {
  await closeDbConnections();
  global._pgliteClient = new PGlite();
  global._drizzleDbInstance = undefined;
  resetRelationalSchemaReadyForTest();

  // First full init + migration
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  // Second run of ensureRelationalCohraSchema() must succeed cleanly without errors
  resetRelationalSchemaReadyForTest();
  await ensureRelationalCohraSchema();

  // Verify new tables exist and control_rule has 6 seeded rows
  const tables = await executeSql<{ tablename: string }>(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN ('control_rule', 'action_risk_link', 'residual_risk', 'audit_log')
    ORDER BY tablename;
  `);
  assert.deepEqual(
    tables.map((t) => t.tablename),
    ['action_risk_link', 'audit_log', 'control_rule', 'residual_risk']
  );

  const cols = await executeSql<{ column_name: string }>(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'corrective_actions'
      AND column_name IN (
        'control_level_code', 'scope_type', 'scope_id', 'responsible_role',
        'status_code', 'due_date_auto', 'approved_by_role', 'approved_at'
      );
  `);
  assert.equal(cols.length, 8);

  const rulesCount = await executeSql<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM control_rule;`);
  assert.equal(Number(rulesCount[0]?.cnt), 6);

  // Create synthetic sample complex -> unit -> job -> risk_assessment -> risk_factor_results
  await executeSql(`INSERT INTO companies (id, name, code, industry_type, doc_prefix) VALUES ('ORG-TEST', 'Test Co', 'TST', 'Petrochemical', 'TST') ON CONFLICT DO NOTHING;`);
  await executeSql(`INSERT INTO exposure_complexes (id, name) VALUES ('CMP-TEST', 'مجتمع آزمایشی') ON CONFLICT DO NOTHING;`);
  await executeSql(`INSERT INTO exposure_units (id, complex_id, name) VALUES ('UNIT-TEST', 'CMP-TEST', 'واحد آزمایشی') ON CONFLICT DO NOTHING;`);
  await executeSql(`INSERT INTO exposure_jobs (id, complex_id, unit_id, title) VALUES ('JOB-TEST', 'CMP-TEST', 'UNIT-TEST', 'شغل آزمایشی') ON CONFLICT DO NOTHING;`);
  const raRes = await executeSql<{ id: number }>(`
    INSERT INTO risk_assessments (job_id, version, assessment_date, source_hash)
    VALUES ('JOB-TEST', 1, '2026-05-01', 'hash-test')
    RETURNING id;
  `);
  const assessmentId = Number(raRes[0].id);
  const factorRes = await executeSql<{ id: number }>(`
    INSERT INTO risk_factor_results (
      assessment_id, category, factor_key, factor_name,
      measured_value, oel, unit_of_measure, initial_er, initial_hr, initial_score, initial_level_rank, level_source
    ) VALUES (
      ${assessmentId}, 'chemical', 'chem_benzene', 'بنزن',
      2.5, 0.5, 'ppm', 4, 4, 4, 4, 'measured'
    ) RETURNING id;
  `);
  const factorResultId = Number(factorRes[0].id);

  // Create temporary PPE action linked to factorResultId and test DB rule evaluation
  await executeSql(`
    INSERT INTO corrective_actions (
      id, company_id, chapter_number, chapter_title, hazard_category, hazard_source,
      control_level, control_level_code, scope_type, scope_id,
      title, description, responsible_party, responsible_role, target_timeline,
      estimated_cost, risk_reduction_percent, alarp_impact,
      status, status_code, status_label, reference_standard,
      job_id, factor_result_id, due_date, due_date_auto
    ) VALUES (
      'CAP-TEST-01', 'ORG-TEST', 5, 'فصل ۵', 'chemical', 'بنزن',
      'تجهیزات حفاظت فردی (PPE)', 'ppe', 'job', 'JOB-TEST',
      'تأمین ماسک فیلتردار', 'تست', 'کارشناس HSE', 'hse_expert', '2026-06-01',
      'پایین', 30, 'کاهش محدود',
      'open', 'proposed', 'پیشنهادی', 'کتاب مرجع',
      'JOB-TEST', ${factorResultId}, '2026-06-01', '2026-06-01'
    );
  `);
  await executeSql(`
    INSERT INTO action_risk_link (action_id, factor_result_id, job_id, note)
    VALUES ('CAP-TEST-01', ${factorResultId}, 'JOB-TEST', 'sample test link');
  `);

  const dbViolations = await evaluateRulesForActionFromDb('CAP-TEST-01');
  const dbRuleCodes = dbViolations.map((v) => v.ruleCode);
  assert.ok(dbRuleCodes.includes('R-HIER-01'));
  assert.ok(dbRuleCodes.includes('R-PPE-04'));
  assert.ok(dbRuleCodes.includes('R-CARC-01'));

  // Record residual risk and audit log in DB
  const rr = calculateCohraResidualRisk(2, 3);
  await executeSql(
    `
    INSERT INTO residual_risk (action_id, factor_result_id, er, hr, score, level_rank, alarp_warning, source, notes)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'expert', 'test residual');
    `,
    ['CAP-TEST-01', factorResultId, rr.er, rr.hr, rr.score, rr.levelRank, rr.alarpWarning]
  );
  await executeSql(
    `
    INSERT INTO audit_log (entity, entity_id, action, actor_role, before_json, after_json, origin)
    VALUES ('corrective_action', 'CAP-TEST-01', 'create', 'hse_expert', NULL, '{"statusCode":"proposed"}'::jsonb, 'human');
    `
  );

  const auditRows = await executeSql<{ entity_id: string; actor_role: string; origin: string }>(
    `SELECT entity_id, actor_role, origin FROM audit_log WHERE entity_id = 'CAP-TEST-01';`
  );
  assert.equal(auditRows.length, 1);
  assert.equal(auditRows[0].actor_role, 'hse_expert');
  assert.equal(auditRows[0].origin, 'human');

  // Clean up test action from Phase A test
  await executeSql(`DELETE FROM corrective_actions WHERE id = 'CAP-TEST-01';`);

  // Phase B DB Integration Checks inside the same isolated in-memory PGlite DB
  await executeSql(`INSERT INTO exposure_complexes (id, name) VALUES ('CMP-1', 'مجتمع الف'), ('CMP-2', 'مجتمع ب') ON CONFLICT DO NOTHING;`);
  await executeSql(`
    INSERT INTO exposure_units (id, complex_id, name) VALUES
      ('U-A1', 'CMP-1', 'واحد الف-۱'),
      ('U-A2', 'CMP-1', 'واحد الف-۲'),
      ('U-B1', 'CMP-2', 'واحد ارزیابی‌نشده')
    ON CONFLICT DO NOTHING;
  `);
  await executeSql(`
    INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, existing_controls) VALUES
      ('J-1', 'CMP-1', 'U-A1', 'اپراتور کمپرسور', 12, 'تهویه عمومی'),
      ('J-2', 'CMP-1', 'U-A2', 'تکنسین آزمایشگاه', 4, 'هود'),
      ('J-3', 'CMP-2', 'U-B1', 'تعمیرکار پمپ', 8, NULL)
    ON CONFLICT DO NOTHING;
  `);

  // Add activity & passport controls for J-1
  await executeSql(`
    INSERT INTO exposure_job_activities (id, job_id, title, task_type)
    VALUES ('ACT-1', 'J-1', 'پایش کمپرسورها', 'روتین')
    ON CONFLICT DO NOTHING;
  `);
  await executeSql(`
    INSERT INTO exposure_activity_exposures (
      id, activity_id, job_id, category, agent_name, normalized_agent_name,
      catalog_key, exposure_duration_text, existing_controls, required_controls
    ) VALUES (
      'EAE-TEST-1', 'ACT-1', 'J-1', 'physical', 'صدا', 'صدا', 'phys_noise', '۸ ساعت', 'گوشی ایمنی', 'عایق‌بندی صوتی'
    );
  `);

  const ra1 = await executeSql<{ id: number }>(
    `INSERT INTO risk_assessments (job_id, version, assessment_date, worker_count, prepared_by, reviewed_by, approved_by, source_hash)
     VALUES ('J-1', 1, '2026-05-01', 12, 'شخص محرمانه یک', 'شخص محرمانه دو', 'شخص محرمانه سه', 'h1') RETURNING id;`
  );
  const ra2 = await executeSql<{ id: number }>(
    `INSERT INTO risk_assessments (job_id, version, assessment_date, worker_count, source_hash)
     VALUES ('J-2', 1, '2026-05-01', 4, 'h2') RETURNING id;`
  );
  const a1 = Number(ra1[0].id);
  const a2 = Number(ra2[0].id);

  const frRows = await executeSql<{ id: number; factor_name: string }>(`
    INSERT INTO risk_factor_results (
      assessment_id, category, factor_key, factor_name,
      measured_value, measured_text, oel, unit_of_measure,
      initial_er, initial_hr, initial_score, initial_level_rank, level_source
    ) VALUES
      (${a1}, 'physical', 'phys_noise', 'صدا', 94, '94 dBA', 85, 'dBA', 4, 4, 4, 4, 'measured'),
      (${a2}, 'physical', 'phys_noise', 'صدا', 88, '88 dBA', 85, 'dBA', 4, 4, 4, 4, 'measured'),
      (${a1}, 'chemical', 'chem_toluene', 'تولوئن', 18, '18 ppm', 20, 'ppm', 3, 3, 3, 3, 'measured'),
      (${a2}, 'ergonomic', 'erg_posture', 'پوسچر نامناسب', 2, '2', 1, 'score', 2, 2, 2, 2, 'measured')
    RETURNING id, factor_name;
  `);
  const noiseIds = frRows.filter((r) => r.factor_name === 'صدا').map((r) => Number(r.id));
  assert.equal(noiseIds.length, 2);

  // 1) Risk Map assertions (plus JOB-TEST's benzene row => 5 total rows, 3 high, 3 assessed units, 1 unassessed unit)
  const riskMap = await getRiskMapData();
  assert.equal(riskMap.summary.assessedUnitsCount, 3);
  assert.equal(riskMap.summary.unassessedUnitsCount, 1);
  assert.equal(riskMap.summary.totalRiskRows, 5);
  assert.equal(riskMap.summary.totalHighRows, 3);
  assert.equal(riskMap.summary.unmappedCategoriesCount, 0);

  const unassessedComplex = riskMap.complexes.find((c) => c.complexId === 'CMP-2');
  assert.ok(unassessedComplex);
  assert.equal(unassessedComplex.hasAssessments, false);
  assert.equal(unassessedComplex.units[0].hasAssessments, false);
  assert.equal(unassessedComplex.units[0].totalFactors, 0);

  // 2) Agent grouping, filters & pagination
  const allGroups = await listAgentRiskGroups({ riskLevel: 'all', page: 1, pageSize: 5 });
  assert.equal(allGroups.totalGroups, 4);
  assert.equal(allGroups.totalMatchingRows, 5);

  const highOnlyGroups = await listAgentRiskGroups({ complexId: 'CMP-1', riskLevel: 'high', page: 1, pageSize: 5 });
  assert.equal(highOnlyGroups.totalGroups, 1);
  assert.equal(highOnlyGroups.groups[0].factorName, 'صدا');
  assert.equal(highOnlyGroups.groups[0].highCount, 2);

  const noiseRowsPage1 = await listAgentGroupRiskRows({
    factorName: 'صدا',
    category: 'physical',
    page: 1,
    pageSize: 5,
  });
  assert.equal(noiseRowsPage1.totalRows, 2);
  // First row should be J-1 (12 workers > 4 workers)
  assert.equal(noiseRowsPage1.rows[0].jobId, 'J-1');

  // 3) Top-10 Priority Queue before action approval
  const topBefore = await getTopPriorityRiskRows(10);
  assert.equal(topBefore.items.length, 5);
  assert.equal(topBefore.items[0].factorResultId, noiseIds[0]);

  // 4) Joint Action with selectAllFilteredForAgent (PPE -> blocked on approve -> upgrade to engineering -> approved)
  const jointPpeAction = await createCorrectiveActionWorkflow({
    actorRole: 'hse_expert',
    payload: {
      title: 'اقدام مشترک کنترل صدا',
      hazardSource: 'صدا',
      hazardCategory: 'physical',
      controlLevelCode: 'ppe',
      scopeType: 'complex',
      scopeId: 'CMP-1',
      responsibleRole: 'hse_expert',
      selectAllFilteredForAgent: {
        factorName: 'صدا',
        category: 'physical',
        filters: { riskLevel: 'high' },
      },
    },
  });
  assert.equal(jointPpeAction.links?.length, 2);

  // Approval must fail with 422 due to R-HIER-01 / R-PPE-04 / R-NOISE-03
  await assert.rejects(
    async () =>
      updateCorrectiveActionWorkflow({
        id: jointPpeAction.id,
        payload: { statusCode: 'approved' },
        actorRole: 'hse_manager',
      }),
    (err: unknown) => {
      const e = err as { statusCode?: number; blocked?: boolean };
      return e?.statusCode === 422 && e?.blocked === true;
    }
  );

  // Update joint action to engineering + add monitoring & PPE actions so R-NOISE-03 is satisfied
  await updateCorrectiveActionWorkflow({
    id: jointPpeAction.id,
    actorRole: 'hse_expert',
    payload: {
      controlLevelCode: 'engineering',
      title: 'نصب عایق صوتی و سایلنسر کمپرسورها',
    },
  });
  const noiseMonAction = await createCorrectiveActionWorkflow({
    actorRole: 'hse_expert',
    payload: {
      title: 'پایش ادیومتری و الزام گوشی حفاظتی ایرماف برای محیط‌های بالای ۸۵ دسی‌بل',
      hazardSource: 'صدا',
      hazardCategory: 'physical',
      controlLevelCode: 'monitoring',
      scopeType: 'complex',
      scopeId: 'CMP-1',
      responsibleRole: 'occupational_hygienist',
      factorResultIds: noiseIds,
    },
  });
  const noisePpeAction = await createCorrectiveActionWorkflow({
    actorRole: 'hse_expert',
    payload: {
      title: 'تأمین و الزام استفاده از گوشی حفاظتی ایمنی (PPE)',
      hazardSource: 'صدا',
      hazardCategory: 'physical',
      controlLevelCode: 'ppe',
      scopeType: 'complex',
      scopeId: 'CMP-1',
      responsibleRole: 'hse_expert',
      factorResultIds: noiseIds,
    },
  });
  assert.ok(noiseMonAction.id && noisePpeAction.id);

  // Approve the engineering joint action -> now Top-10 Priority Queue must exclude both noise rows!
  const approvedJoint = await updateCorrectiveActionWorkflow({
    id: jointPpeAction.id,
    payload: { statusCode: 'approved' },
    actorRole: 'hse_manager',
  });
  assert.equal(approvedJoint.statusCode, 'approved');

  const topAfter = await getTopPriorityRiskRows(10);
  assert.equal(topAfter.items.length, 3);
  assert.ok(!topAfter.items.some((r) => noiseIds.includes(r.factorResultId)));

  // withoutActionOnly filter must also exclude the noise group
  const withoutActionGroups = await listAgentRiskGroups({
    riskLevel: 'all',
    withoutActionOnly: true,
    page: 1,
    pageSize: 10,
  });
  assert.ok(!withoutActionGroups.groups.some((g) => g.factorName === 'صدا'));

  // 5) Risk Row Detail View: passport controls, rules, linked actions, and zero personal names
  const detail = await getRiskRowDetail(noiseIds[0]);
  assert.ok(detail);
  assert.equal(detail.passportControls.length, 1);
  assert.equal(detail.passportControls[0].requiredControls, 'عایق‌بندی صوتی');
  assert.ok(detail.linkedActions.length >= 3);
  const serializedDetail = JSON.stringify(detail);
  assert.ok(!serializedDetail.includes('شخص محرمانه'));

  // Clean up synthetic actions from JSON mirror & in-memory DB
  await deleteCorrectiveActionWorkflow({ id: jointPpeAction.id, actorRole: 'system' });
  await deleteCorrectiveActionWorkflow({ id: noiseMonAction.id, actorRole: 'system' });
  await deleteCorrectiveActionWorkflow({ id: noisePpeAction.id, actorRole: 'system' });

  await closeDbConnections();
});

// ---------------------------------------------------------------------------
// 5. Phase B: Top-10 Priority Comparator Unit Test
// ---------------------------------------------------------------------------

test('Phase B standalone priority comparator sorts by R DESC, worker_count DESC, measured/OEL ratio DESC', () => {
  const rows = [
    { factorResultId: 1, initialLevelRank: 4, initialScore: 4, workerCount: 1, measuredValue: 90, oel: 85 },
    { factorResultId: 2, initialLevelRank: 4, initialScore: 4, workerCount: 5, measuredValue: 2, oel: 1 },
    { factorResultId: 3, initialLevelRank: 4, initialScore: 5, workerCount: 4, measuredValue: 1, oel: 1 },
    { factorResultId: 4, initialLevelRank: 4, initialScore: 4, workerCount: 5, measuredValue: 6, oel: 1 },
    // Psychosocial raw count score (e.g. 22) in rank 3 must NOT outrank COHRA rank 4
    { factorResultId: 5, initialLevelRank: 3, initialScore: 22, workerCount: 80, measuredValue: null, oel: null },
  ];
  const sorted = [...rows].sort(compareTopPriorityRiskRows);
  assert.deepEqual(
    sorted.map((r) => r.factorResultId),
    [3, 4, 2, 1, 5]
  );
});

