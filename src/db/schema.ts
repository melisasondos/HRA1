import {
  pgTable,
  pgEnum,
  serial,
  text,
  boolean,
  timestamp,
  jsonb,
  integer,
  numeric,
  date,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// =========================================================================
// FIXED ENUMS FOR NORMALIZED RISK & CORRECTIVE ACTION TABLES
// =========================================================================

export const assessmentStatusEnum = pgEnum('assessment_status', [
  'draft',
  'reviewed',
  'approved',
]);

export const hazardCategoryEnum = pgEnum('hazard_category', [
  'physical',
  'chemical',
  'ergonomic',
  'biological',
  'psychosocial',
]);

export const correctiveActionStatusEnum = pgEnum('corrective_action_status', [
  'open',
  'in_progress',
  'done',
  'overdue',
]);

// =========================================================================
// EXISTING CORE APPLICATION TABLES
// =========================================================================

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  title: text('title').notNull(),
  description: text('description'),
  allowedTabs: jsonb('allowed_tabs').notNull().$type<string[]>(),
  permissions: jsonb('permissions').notNull().$type<string[]>(),
  isSystem: boolean('is_system').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  email: text('email'),
  phone: text('phone'),
  department: text('department'),
  roleKey: text('role_key').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  lastLogin: timestamp('last_login'),
});

export const workers = pgTable('workers', {
  id: text('id').primaryKey(),
  nationalCode: text('national_code'),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  jobTitle: text('job_title').notNull(),
  jobDescription: text('job_description'),
  hireDate: text('hire_date'),
  phone: text('phone'),
  email: text('email'),
  age: integer('age'),
  workYears: integer('work_years'),
  audiogramLeft: jsonb('audiogram_left').$type<number[]>(),
  audiogramRight: jsonb('audiogram_right').$type<number[]>(),
  spirometry: jsonb('spirometry').$type<{ fvc: number; fev1: number; ratio: number }>(),
  biologicalMonitoring: jsonb('biological_monitoring').$type<{
    chemical: string;
    biomarker?: string;
    value: string;
    status: string;
  }>(),
  fitnessStatus: text('fitness_status'),
  examDate: text('exam_date'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const assessments = pgTable('assessments', {
  id: text('id').primaryKey(),
  workerId: text('worker_id'),
  workerName: text('worker_name'),
  unit: text('unit').notNull(),
  jobTitle: text('job_title').notNull(),
  taskName: text('task_name').notNull(),
  assessorName: text('assessor_name'),
  assessorId: text('assessor_id'),
  methodName: text('method_name').notNull(),
  chapterNumber: integer('chapter_number').notNull(),
  hazardCategory: text('hazard_category').notNull(),
  inputs: jsonb('inputs').$type<Record<string, string | number | boolean | null>>(),
  results: jsonb('results').$type<Record<string, string | number | boolean | string[] | null>>(),
  alarpStatus: text('alarp_status').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// =========================================================================
// ORGANIZATIONAL EXPOSURE HIERARCHY (Complex -> Unit -> Job)
// =========================================================================

export const exposureComplexes = pgTable('exposure_complexes', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  themeColor: text('theme_color').notNull().default('teal'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const exposureUnits = pgTable(
  'exposure_units',
  {
    id: text('id').primaryKey(),
    complexId: text('complex_id')
      .notNull()
      .references(() => exposureComplexes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_exposure_units_complex_id').on(table.complexId)]
);

export const exposureJobs = pgTable(
  'exposure_jobs',
  {
    id: text('id').primaryKey(),
    complexId: text('complex_id')
      .notNull()
      .references(() => exposureComplexes.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => exposureUnits.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    roleType: text('role_type').notNull().default('سایر'),
    workType: text('work_type').default(''),
    workerCount: integer('worker_count').notNull().default(1),
    officialWorkerCount: integer('official_workers'),
    contractorWorkerCount: integer('contractor_workers'),
    subcontractorWorkerCount: integer('subcontractor_workers'),
    dailyWorkHours: numeric('daily_work_hours', { precision: 6, scale: 2 }),
    segGroup: text('seg_group').default(''),
    exposureDurationHours: text('exposure_duration_hours').default(''),
    existingControls: text('existing_controls').default(''),
    exposureNotes: text('exposure_notes').default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_exposure_jobs_complex_id').on(table.complexId),
    index('idx_exposure_jobs_unit_id').on(table.unitId),
  ]
);

export const exposureJobActivities = pgTable(
  'exposure_job_activities',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => exposureJobs.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    taskType: text('task_type').notNull().default('روتین'),
    frequency: text('frequency').notNull().default('روزانه'),
    durationMinutes: integer('duration_minutes').notNull().default(60),
    description: text('description').default(''),
    sourceTag: text('source_tag').default(''),
    importFlags: jsonb('import_flags').$type<string[]>().notNull().default([]),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_exposure_job_activities_job_id').on(table.jobId),
    index('idx_exposure_job_activities_source_tag').on(table.sourceTag),
  ]
);

export const exposureActivityExposures = pgTable(
  'exposure_activity_exposures',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => exposureJobs.id, { onDelete: 'cascade' }),
    activityId: text('activity_id')
      .notNull()
      .references(() => exposureJobActivities.id, { onDelete: 'cascade' }),
    category: hazardCategoryEnum('category').notNull(),
    catalogKey: text('catalog_key'),
    agentName: text('agent_name').notNull(),
    normalizedAgentName: text('normalized_agent_name').notNull(),
    unitOfMeasure: text('unit_of_measure'),
    sourceOrDetails: text('source_or_details'),
    consequence: text('consequence'),
    exposureDurationText: text('exposure_duration_text'),
    exposureDurationHours: numeric('exposure_duration_hours', { precision: 8, scale: 3 }),
    exposureAmount: text('exposure_amount'),
    oelLimit: text('oel_limit'),
    evaluationText: text('evaluation_text'),
    existingControls: text('existing_controls'),
    requiredControls: text('required_controls'),
    needsReview: boolean('needs_review').notNull().default(false),
    isCustomAgent: boolean('is_custom_agent').notNull().default(false),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_exposure_act_exp_job_id').on(table.jobId),
    index('idx_exposure_act_exp_activity_id').on(table.activityId),
    uniqueIndex('uq_exposure_act_exp_upsert').on(
      table.jobId,
      table.activityId,
      table.category,
      table.normalizedAgentName
    ),
  ]
);

// =========================================================================
// NORMALIZED COHRA RISK ASSESSMENT TABLES (For Power BI & BI Reporting)
// =========================================================================

export const riskLevels = pgTable('risk_levels', {
  rank: integer('rank').primaryKey(), // 5=خیلی بالا, 4=بالا, 3=متوسط, 2=پایین, 1=ناچیز
  code: text('code').notNull().unique(), // very_high | high | moderate | low | negligible
  labelFa: text('label_fa').notNull(),
  labelEn: text('label_en').notNull(),
  colorHex: text('color_hex').notNull(),
  sortOrder: integer('sort_order').notNull(),
});

export const riskAssessments = pgTable(
  'risk_assessments',
  {
    id: serial('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => exposureJobs.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    assessmentDate: date('assessment_date'),
    assessmentDateJalali: text('assessment_date_jalali'),
    shiftHours: text('shift_hours'),
    segCode: text('seg_code'),
    workerCount: integer('worker_count').notNull().default(1),
    status: assessmentStatusEnum('status').notNull().default('draft'),
    preparedBy: text('prepared_by'),
    reviewedBy: text('reviewed_by'),
    approvedBy: text('approved_by'),
    trainingCourses: jsonb('training_courses').$type<string[]>().notNull().default([]),
    sourceHash: text('source_hash'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_risk_assessments_job_version').on(table.jobId, table.version),
    index('idx_risk_assessments_job_id').on(table.jobId),
    index('idx_risk_assessments_date').on(table.assessmentDate),
    index('idx_risk_assessments_is_demo').on(table.isDemo),
  ]
);

export const riskFactorResults = pgTable(
  'risk_factor_results',
  {
    id: serial('id').primaryKey(),
    assessmentId: integer('assessment_id')
      .notNull()
      .references(() => riskAssessments.id, { onDelete: 'cascade' }),
    category: hazardCategoryEnum('category').notNull(),
    factorKey: text('factor_key').notNull(),
    factorName: text('factor_name').notNull(),
    measuredValue: numeric('measured_value', { precision: 14, scale: 4 }),
    measuredText: text('measured_text'),
    oel: numeric('oel', { precision: 14, scale: 4 }),
    al: numeric('al', { precision: 14, scale: 4 }),
    unitOfMeasure: text('unit_of_measure'),
    initialEr: integer('initial_er'),
    initialHr: integer('initial_hr'),
    initialScore: numeric('initial_score', { precision: 10, scale: 2 }),
    initialLevelRank: integer('initial_level_rank').references(() => riskLevels.rank),
    levelSource: text('level_source').notNull().default('catalog_default'),
    levelBasis: text('level_basis'),
    initialErDefault: integer('initial_er_default'),
    initialHrDefault: integer('initial_hr_default'),
    initialScoreDefault: numeric('initial_score_default', { precision: 10, scale: 2 }),
    residualEr: integer('residual_er'),
    residualHr: integer('residual_hr'),
    residualScore: numeric('residual_score', { precision: 10, scale: 2 }),
    residualLevelRank: integer('residual_level_rank').references(() => riskLevels.rank),
    hazardCode: text('hazard_code'),
    hazardGroup: text('hazard_group'),
    consequence: text('consequence'),
    recommendedControls: text('recommended_controls'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_risk_factor_results_assessment_id').on(table.assessmentId),
    index('idx_risk_factor_results_category').on(table.category),
    uniqueIndex('uq_risk_factor_results_assessment_key').on(table.assessmentId, table.factorKey),
    index('idx_risk_factor_results_is_demo').on(table.isDemo),
  ]
);

// =========================================================================
// CORRECTIVE ACTIONS (Extended cleanly without removing existing columns)
// =========================================================================

export const correctiveActions = pgTable(
  'corrective_actions',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id').notNull().default('ORG-BIPC'),
    chapterNumber: integer('chapter_number').notNull(),
    chapterTitle: text('chapter_title').notNull(),
    hazardCategory: text('hazard_category').notNull(),
    hazardSource: text('hazard_source').notNull(),
    controlLevel: text('control_level').notNull(),
    controlLevelCode: text('control_level_code').notNull().default('engineering'),
    scopeType: text('scope_type').notNull().default('job'),
    scopeId: text('scope_id'),
    title: text('title').notNull(),
    description: text('description').notNull(),
    responsibleParty: text('responsible_party').notNull(),
    responsibleRole: text('responsible_role').notNull().default('hse_expert'),
    targetTimeline: text('target_timeline').notNull(),
    estimatedCost: text('estimated_cost').notNull(),
    riskReductionPercent: integer('risk_reduction_percent').notNull(),
    alarpImpact: text('alarp_impact').notNull(),
    status: correctiveActionStatusEnum('status').notNull().default('open'),
    statusCode: text('status_code').notNull().default('proposed'),
    statusLabel: text('status_label'),
    referenceStandard: text('reference_standard').notNull(),
    initialRiskScore: text('initial_risk_score'),
    residualRiskScore: text('residual_risk_score'),
    disproportionFactor: text('disproportion_factor'),
    aiRationale: text('ai_rationale'),
    sourceAssessmentId: text('source_assessment_id'),
    jobId: text('job_id').references(() => exposureJobs.id, { onDelete: 'set null' }),
    factorResultId: integer('factor_result_id').references(() => riskFactorResults.id, {
      onDelete: 'set null',
    }),
    dueDate: date('due_date'),
    dueDateAuto: date('due_date_auto'),
    approvedByRole: text('approved_by_role'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  },
  (table) => [
    index('idx_corrective_actions_job_id').on(table.jobId),
    index('idx_corrective_actions_factor_result_id').on(table.factorResultId),
    index('idx_corrective_actions_status').on(table.status),
    index('idx_corrective_actions_status_code').on(table.statusCode),
    index('idx_corrective_actions_scope').on(table.scopeType, table.scopeId),
    index('idx_corrective_actions_is_demo').on(table.isDemo),
  ]
);

export const controlRule = pgTable(
  'control_rule',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    title: text('title').notNull(),
    conditionJson: jsonb('condition_json').$type<Record<string, unknown>>().notNull().default({}),
    messageFa: text('message_fa').notNull(),
    kind: text('kind').notNull().default('requirement'), // 'requirement' | 'restriction'
    appliesTo: text('applies_to').notNull().default('all'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_control_rule_applies_active').on(table.appliesTo, table.isActive)]
);

export const actionRiskLink = pgTable(
  'action_risk_link',
  {
    id: serial('id').primaryKey(),
    actionId: text('action_id')
      .notNull()
      .references(() => correctiveActions.id, { onDelete: 'cascade' }),
    factorResultId: integer('factor_result_id').references(() => riskFactorResults.id, {
      onDelete: 'cascade',
    }),
    jobId: text('job_id').references(() => exposureJobs.id, { onDelete: 'cascade' }),
    note: text('note').default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_action_risk_link_action_id').on(table.actionId),
    index('idx_action_risk_link_factor_result_id').on(table.factorResultId),
    index('idx_action_risk_link_job_id').on(table.jobId),
  ]
);

export const residualRisk = pgTable(
  'residual_risk',
  {
    id: serial('id').primaryKey(),
    actionId: text('action_id')
      .notNull()
      .references(() => correctiveActions.id, { onDelete: 'cascade' }),
    factorResultId: integer('factor_result_id').references(() => riskFactorResults.id, {
      onDelete: 'set null',
    }),
    er: integer('er').notNull(),
    hr: integer('hr').notNull(),
    score: numeric('score', { precision: 10, scale: 2 }).notNull(),
    levelRank: integer('level_rank')
      .notNull()
      .references(() => riskLevels.rank),
    alarpWarning: boolean('alarp_warning').notNull().default(false),
    measuredAt: timestamp('measured_at', { withTimezone: true }).defaultNow().notNull(),
    source: text('source').notNull().default('expert'), // 'expert' | 'measurement'
    notes: text('notes').default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_residual_risk_action_id').on(table.actionId),
    index('idx_residual_risk_factor_result_id').on(table.factorResultId),
  ]
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: serial('id').primaryKey(),
    entity: text('entity').notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    actorRole: text('actor_role').notNull(),
    beforeJson: jsonb('before_json').$type<Record<string, unknown> | null>(),
    afterJson: jsonb('after_json').$type<Record<string, unknown> | null>(),
    origin: text('origin').notNull().default('human'), // 'human' | 'llm' | 'system'
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_log_entity').on(table.entity, table.entityId),
    index('idx_audit_log_created_at').on(table.createdAt),
  ]
);

// =========================================================================
// DATE DIMENSION TABLE (Backing vw_dim_date for Power BI)
// =========================================================================

export const dimDate = pgTable('dim_date', {
  dateKey: date('date_key').primaryKey(),
  gregorianYear: integer('gregorian_year').notNull(),
  gregorianMonth: integer('gregorian_month').notNull(),
  gregorianDay: integer('gregorian_day').notNull(),
  jalaliDate: text('jalali_date').notNull(),
  jalaliYear: integer('jalali_year').notNull(),
  jalaliMonth: integer('jalali_month').notNull(),
  jalaliDay: integer('jalali_day').notNull(),
  jalaliMonthNameFa: text('jalali_month_name_fa').notNull(),
  jalaliSeasonNumber: integer('jalali_season_number').notNull(),
  jalaliSeasonFa: text('jalali_season_fa').notNull(),
  jalaliYearMonth: text('jalali_year_month').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// =========================================================================
// READ-ONLY POWER BI API TOKENS (Hashed, Revocable Static Tokens)
// =========================================================================

export const biApiTokens = pgTable('bi_api_tokens', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tokenPrefix: text('token_prefix').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdBy: text('created_by').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

// =========================================================================
// DR. JAHANGIRI BOOK RAG KNOWLEDGE BASE (v2 with book_version & printed pages)
// =========================================================================

export const bookChapters = pgTable('book_chapters', {
  chapterNumber: integer('chapter_number').primaryKey(),
  title: text('title').notNull(),
  chunkCount: integer('chunk_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bookChunks = pgTable(
  'book_chunks',
  {
    id: serial('id').primaryKey(),
    bookVersion: integer('book_version').notNull().default(1),
    isArchived: boolean('is_archived').notNull().default(false),
    chunkKey: text('chunk_key').notNull(),
    chapterNumber: integer('chapter_number')
      .notNull()
      .references(() => bookChapters.chapterNumber, { onDelete: 'cascade' }),
    chapterTitle: text('chapter_title').notNull(),
    sectionLabel: text('section_label'),
    sectionPath: text('section_path'),
    sectionPaths: jsonb('section_paths').$type<string[]>().notNull().default([]),
    sectionTitle: text('section_title'),
    level: integer('level'),
    kind: text('kind'), // null | 'appendix' | 'references' | 'other'
    bookPage: integer('book_page'),
    pageKind: text('page_kind'), // 'exact' | 'section_start' | null
    sectionPage: integer('section_page'),
    hasImage: boolean('has_image').notNull().default(false),
    contextHint: text('context_hint'),
    chunkType: text('chunk_type').notNull(), // text | table | formula | figure_caption | references
    label: text('label'),
    caption: text('caption'),
    ordinalStart: integer('ordinal_start').notNull(),
    ordinalEnd: integer('ordinal_end').notNull(),
    content: text('content').notNull(),
    normalizedContent: text('normalized_content').notNull(),
    contentHash: text('content_hash').notNull(),
    embeddingModel: text('embedding_model'),
    embeddingDims: integer('embedding_dims'),
    embedding: jsonb('embedding').$type<number[] | null>(),
    tokenCount: integer('token_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_book_chunks_version_key').on(table.bookVersion, table.chunkKey),
    index('idx_book_chunks_version').on(table.bookVersion),
    index('idx_book_chunks_archived').on(table.isArchived),
    index('idx_book_chunks_chapter').on(table.chapterNumber),
    index('idx_book_chunks_type').on(table.chunkType),
    index('idx_book_chunks_section_path').on(table.sectionPath),
  ]
);

// =========================================================================
// ADMIN-MANAGED REFERENCE VALUES (Vibration AL/OEL & Other Outside-Book Limits)
// =========================================================================

export const referenceValues = pgTable(
  'reference_values',
  {
    id: text('id').primaryKey(),
    category: text('category').notNull(), // 'vibration' | 'chemical_toxicity' | 'mdosh_rr' | 'other'
    factorType: text('factor_type').notNull(), // e.g. 'HAV' | 'WBV'
    title: text('title').notNull(),
    actionLimit: numeric('action_limit', { precision: 14, scale: 6 }),
    oel: numeric('oel', { precision: 14, scale: 6 }),
    unit: text('unit').notNull().default('m/s²'),
    source: text('source').notNull().default(''),
    approvedDate: text('approved_date').notNull().default(''),
    approvedBy: text('approved_by').notNull().default(''),
    status: text('status').notNull().default('unverified'),
    notes: text('notes').default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_reference_values_category').on(table.category),
    uniqueIndex('uq_reference_values_cat_factor').on(table.category, table.factorType),
  ]
);

// =========================================================================
// ADMIN-MANAGED NIOSH FM / CM REFERENCE TABLES (Outside Book)
// =========================================================================

export const nioshReferenceTables = pgTable('niosh_reference_tables', {
  id: text('id').primaryKey(), // 'FM' | 'CM'
  tableType: text('table_type').notNull(), // 'FM' | 'CM'
  title: text('title').notNull(),
  source: text('source').notNull().default(''),
  approvedDate: text('approved_date').notNull().default(''),
  approvedBy: text('approved_by').notNull().default(''),
  status: text('status').notNull().default('unverified'),
  csvText: text('csv_text').notNull().default(''),
  rowsJson: jsonb('rows_json').$type<Array<Record<string, unknown>>>().default([]).notNull(),
  notes: text('notes').default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// =========================================================================
// BOOK RAG ADMIN THRESHOLDS & ANONYMOUS SEARCH LOGS (ZERO PII)
// =========================================================================

export const ragSearchSettings = pgTable('rag_search_settings', {
  id: integer('id').primaryKey().default(1),
  uncertainMinScore: numeric('uncertain_min_score', { precision: 8, scale: 3 })
    .notNull()
    .default('3.200'),
  foundMinScore: numeric('found_min_score', { precision: 8, scale: 3 })
    .notNull()
    .default('5.500'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ragQueryLogs = pgTable(
  'rag_query_logs',
  {
    id: serial('id').primaryKey(),
    queryText: text('query_text').notNull(),
    chapterFilter: integer('chapter_filter'),
    retrievalMode: text('retrieval_mode').notNull().default('text-only'),
    topScore: numeric('top_score', { precision: 8, scale: 3 }).notNull().default('0'),
    resultState: text('result_state').notNull(), // 'found' | 'uncertain' | 'notFound'
    feedback: text('feedback'), // 'helpful' | 'not_helpful' | null
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_rag_query_logs_state').on(table.resultState),
    index('idx_rag_query_logs_created_at').on(table.createdAt),
  ]
);

// =========================================================================
// ORGANIZATIONAL SUMMARY IMPORT TABLES ("برگه خلاصه فایل مجتمع‌ها")
// =========================================================================

export const orgSummaryComplex = pgTable(
  'org_summary_complex',
  {
    id: serial('id').primaryKey(),
    complex: text('complex').notNull(),
    matchedComplexId: text('matched_complex_id').references(() => exposureComplexes.id, {
      onDelete: 'set null',
    }),
    jobsUpdated: integer('jobs_updated').notNull().default(0),
    risksTotal: integer('risks_total').notNull().default(0),
    acceptable: integer('acceptable').notNull().default(0),
    low: integer('low').notNull().default(0),
    medium: integer('medium').notNull().default(0),
    source: text('source').notNull().default('برگه خلاصه فایل مجتمع‌ها'),
    normalizedKey: text('normalized_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_org_summary_complex_norm_key').on(table.normalizedKey),
    index('idx_org_summary_complex_matched_id').on(table.matchedComplexId),
  ]
);

export const orgSummaryAssessment = pgTable(
  'org_summary_assessment',
  {
    id: serial('id').primaryKey(),
    complex: text('complex').notNull(),
    unit: text('unit'),
    job: text('job').notNull(),
    employeesOfficial: integer('employees_official').notNull().default(0),
    employeesContract: integer('employees_contract').notNull().default(0),
    risksTotal: integer('risks_total').notNull().default(0),
    acceptable: integer('acceptable').notNull().default(0),
    low: integer('low').notNull().default(0),
    medium: integer('medium').notNull().default(0),
    source: text('source').notNull().default('برگه خلاصه فایل مجتمع‌ها'),
    matchedComplexId: text('matched_complex_id').references(() => exposureComplexes.id, {
      onDelete: 'set null',
    }),
    matchedUnitId: text('matched_unit_id').references(() => exposureUnits.id, {
      onDelete: 'set null',
    }),
    matchedJobId: text('matched_job_id').references(() => exposureJobs.id, {
      onDelete: 'set null',
    }),
    matchStatus: text('match_status').notNull().default('unmatched'), // 'exact' | 'partial' | 'unmatched'
    matchReason: text('match_reason').notNull().default(''),
    normalizedKey: text('normalized_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_org_summary_assessment_norm_key').on(table.normalizedKey),
    index('idx_org_summary_assessment_status').on(table.matchStatus),
    index('idx_org_summary_assessment_job_id').on(table.matchedJobId),
    index('idx_org_summary_assessment_complex_id').on(table.matchedComplexId),
  ]
);

// =========================================================================
// PROPOSED OEL REFERENCE TABLE (Derived from exposure_activity_exposures)
// =========================================================================

export const oelReference = pgTable(
  'oel_reference',
  {
    id: serial('id').primaryKey(),
    agentKey: text('agent_key').notNull(),
    matchedControlAgentKey: text('matched_control_agent_key'),
    category: text('category').notNull(),
    canonicalName: text('canonical_name').notNull(),
    oelValue: numeric('oel_value', { precision: 14, scale: 4 }),
    unit: text('unit'),
    basis: text('basis').notNull().default('نامشخص'), // 'TWA' | 'STEL' | 'نامشخص'
    sourceRowCount: integer('source_row_count').notNull().default(0),
    totalExposureRows: integer('total_exposure_rows').notNull().default(0),
    topOelCount: integer('top_oel_count').notNull().default(0),
    conflict: boolean('conflict').notNull().default(false),
    conflictCandidates: text('conflict_candidates'),
    distinctOels: jsonb('distinct_oels')
      .$type<Array<{ value: number; unit: string | null; count: number }>>()
      .notNull()
      .default([]),
    distinctOelsText: text('distinct_oels_text').notNull().default(''),
    status: text('status').notNull().default('proposed'), // 'proposed' | 'approved'
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_oel_reference_agent_key').on(table.agentKey),
    index('idx_oel_reference_category').on(table.category),
    index('idx_oel_reference_conflict').on(table.conflict),
  ]
);

// =========================================================================
// OFFICIAL IRAN OEL REFERENCE TABLE (Populated solely from official file)
// =========================================================================

export const oelOfficial = pgTable(
  'oel_official',
  {
    id: serial('id').primaryKey(),
    substanceName: text('substance_name').notNull(),
    originalName: text('original_name'),
    aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
    casNumber: text('cas_number'),
    twa: numeric('twa', { precision: 14, scale: 4 }),
    stel: numeric('stel', { precision: 14, scale: 4 }),
    ceiling: numeric('ceiling', { precision: 14, scale: 4 }),
    unit: text('unit'),
    editionYear: text('edition_year'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_oel_official_substance_name').on(table.substanceName),
    index('idx_oel_official_cas_number').on(table.casNumber),
  ]
);
