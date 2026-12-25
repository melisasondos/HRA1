import { executeSql, withDbTransaction } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { localDb } from '../db/localDb.ts';
import { parseFlexibleDateToGregorianAndJalali } from '../db/jalaliDate.ts';
import {
  ALLOWED_RESPONSIBLE_ROLES,
  CORRECTIVE_ACTION_STATUS_LABELS,
  calculateCohraResidualRisk,
  computeAutoDueDateIso,
  evaluateRulesForActionFromDb,
  getControlLevelLabelFa,
  isAboveOel,
  loadActiveControlRulesFromDb,
  mapStatusCodeToLegacyPgStatus,
  normalizeActionStatusCode,
  normalizeControlLevelCode,
  resolveResponsibleRole,
  validateStatusTransition,
} from '../services/correctiveActionRulesEngine.ts';
import type {
  ActionRiskLinkRecord,
  AuditLogRecord,
  ControlHierarchyCode,
  ControlRuleRecord,
  ControlRuleViolation,
  CorrectiveActionItem,
  CorrectiveActionScopeType,
  CorrectiveActionStatusCode,
  FiveHazardCategory,
  HazardCategory,
  ResidualRiskRecord,
} from '../types.ts';
import { resolveFilteredFactorIdsForAgent } from './correctiveActionsPhaseBService.ts';

export class CorrectiveActionWorkflowError extends Error {
  public readonly statusCode: number;
  public readonly blocked?: boolean;
  public readonly violations?: ControlRuleViolation[];

  constructor(
    message: string,
    statusCode = 400,
    options: { blocked?: boolean; violations?: ControlRuleViolation[] } = {}
  ) {
    super(message);
    this.name = 'CorrectiveActionWorkflowError';
    this.statusCode = statusCode;
    this.blocked = options.blocked;
    this.violations = options.violations;
  }
}

async function ensureReady(): Promise<void> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();
}

function sanitizeActorRole(rawRole?: string | null): string {
  const clean = (rawRole || '').trim();
  if (!clean) return 'system';
  return clean;
}

export async function recordAuditLog(params: {
  entity: string;
  entityId: string;
  action: string;
  actorRole: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
  batchId?: string | null;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  origin?: 'human' | 'llm' | 'system';
}): Promise<AuditLogRecord> {
  await ensureReady();
  const rows = await executeSql<{
    id: number;
    entity: string;
    entity_id: string;
    action: string;
    actor_role: string;
    before_json: Record<string, unknown> | null;
    after_json: Record<string, unknown> | null;
    origin: string;
    created_at: string;
  }>(
    `
    INSERT INTO audit_log (entity, entity_id, action, actor_role, actor_user_id, actor_username, before_json, after_json, origin, batch_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
    RETURNING id, entity, entity_id, action, actor_role, before_json, after_json, origin, created_at;
    `,
    [
      params.entity,
      params.entityId,
      params.action,
      sanitizeActorRole(params.actorRole),
      params.actorUserId ?? null,
      params.actorUsername ?? null,
      params.beforeJson ? JSON.stringify(params.beforeJson) : null,
      params.afterJson ? JSON.stringify(params.afterJson) : null,
      params.origin || 'human',
      params.batchId ?? null,
    ]
  );
  const r = rows[0];
  return {
    id: Number(r.id),
    entity: r.entity,
    entityId: r.entity_id,
    action: r.action,
    actorRole: r.actor_role,
    beforeJson: r.before_json,
    afterJson: r.after_json,
    origin: (r.origin as AuditLogRecord['origin']) || 'human',
    createdAt: r.created_at,
  };
}

function formatRoleLabel(roleCode: string): string {
  const found = ALLOWED_RESPONSIBLE_ROLES.find((r) => r.code === roleCode);
  return found ? found.labelFa : roleCode;
}

async function computeScopeLabel(
  scopeType: CorrectiveActionScopeType,
  scopeId: string | null
): Promise<string | null> {
  if (!scopeId) return null;
  if (scopeType === 'complex') {
    const rows = await executeSql<{ name: string }>(
      `SELECT name FROM exposure_complexes WHERE id = $1 LIMIT 1;`,
      [scopeId]
    );
    return rows[0]?.name ? `مجتمع: ${rows[0].name}` : scopeId;
  }
  if (scopeType === 'unit') {
    const rows = await executeSql<{ name: string; complex_name: string }>(
      `
      SELECT u.name, c.name AS complex_name
      FROM exposure_units u
      INNER JOIN exposure_complexes c ON c.id = u.complex_id
      WHERE u.id = $1
      LIMIT 1;
      `,
      [scopeId]
    );
    return rows[0]?.name ? `واحد: ${rows[0].name} (${rows[0].complex_name})` : scopeId;
  }
  const rows = await executeSql<{ title: string; unit_name: string }>(
    `
    SELECT j.title, u.name AS unit_name
    FROM exposure_jobs j
    INNER JOIN exposure_units u ON u.id = j.unit_id
    WHERE j.id = $1
    LIMIT 1;
    `,
    [scopeId]
  );
  return rows[0]?.title ? `شغل: ${rows[0].title} (${rows[0].unit_name})` : scopeId;
}

async function resolveAutoDueDateForFactorIds(params: {
  factorResultIds: number[];
  controlLevelCode: ControlHierarchyCode;
  baseDate?: Date | string;
}): Promise<{ dueDays: number; dueDateAuto: string }> {
  if (params.factorResultIds.length === 0) {
    return computeAutoDueDateIso({
      initialScore: 3,
      initialLevelRank: 3,
      controlLevelCode: params.controlLevelCode,
      baseDate: params.baseDate,
    });
  }

  const rows = await executeSql<{
    initial_score: string | number | null;
    initial_level_rank: number | null;
    measured_value: string | number | null;
    oel: string | number | null;
  }>(
    `
    SELECT initial_score, initial_level_rank, measured_value, oel
    FROM risk_factor_results
    WHERE id = ANY($1::int[]);
    `,
    [params.factorResultIds]
  );

  if (rows.length === 0) {
    return computeAutoDueDateIso({
      initialScore: 3,
      initialLevelRank: 3,
      controlLevelCode: params.controlLevelCode,
      baseDate: params.baseDate,
    });
  }

  let maxRiskScore = 1;
  let maxRiskRank = 1;
  let anyAboveOel = false;
  let sampleMeasured: number | null = null;
  let sampleOel: number | null = null;

  for (const r of rows) {
    const s = r.initial_score !== null && r.initial_score !== undefined ? Number(r.initial_score) : 0;
    const rk =
      r.initial_level_rank !== null && r.initial_level_rank !== undefined
        ? Number(r.initial_level_rank)
        : 1;
    if (s > maxRiskScore) maxRiskScore = s;
    if (rk > maxRiskRank) maxRiskRank = rk;
    const mv = r.measured_value !== null && r.measured_value !== undefined ? Number(r.measured_value) : null;
    const oel = r.oel !== null && r.oel !== undefined ? Number(r.oel) : null;
    if (isAboveOel(mv, oel)) {
      anyAboveOel = true;
      sampleMeasured = mv;
      sampleOel = oel;
    }
  }

  const activeRules = await loadActiveControlRulesFromDb();
  const applyLimitOelCap = activeRules.some((r) => r.code === 'R-LIM-02');

  return computeAutoDueDateIso({
    initialScore: maxRiskScore,
    initialLevelRank: maxRiskRank,
    controlLevelCode: params.controlLevelCode,
    measuredValue: anyAboveOel ? sampleMeasured : null,
    oel: anyAboveOel ? sampleOel : null,
    applyLimitOelCap,
    baseDate: params.baseDate,
  });
}

async function getActionRowById(id: string) {
  const rows = await executeSql<{
    id: string;
    company_id: string;
    chapter_number: number;
    chapter_title: string;
    hazard_category: string;
    hazard_source: string;
    control_level: string;
    control_level_code: string | null;
    scope_type: string | null;
    scope_id: string | null;
    title: string;
    description: string;
    responsible_party: string;
    responsible_role: string | null;
    target_timeline: string;
    estimated_cost: string;
    risk_reduction_percent: number;
    alarp_impact: string;
    status: string;
    status_code: string | null;
    status_label: string | null;
    reference_standard: string;
    initial_risk_score: string | null;
    residual_risk_score: string | null;
    disproportion_factor: string | null;
    ai_rationale: string | null;
    source_assessment_id: string | null;
    job_id: string | null;
    factor_result_id: number | null;
    due_date: string | null;
    due_date_auto: string | null;
    approved_by_role: string | null;
    approved_at: string | null;
    completed_at: string | null;
    is_demo: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `
    SELECT
      id, company_id, chapter_number, chapter_title, hazard_category, hazard_source,
      control_level, control_level_code, scope_type, scope_id,
      title, description, responsible_party, responsible_role, target_timeline,
      estimated_cost, risk_reduction_percent, alarp_impact,
      status::text AS status, status_code, status_label,
      reference_standard, initial_risk_score, residual_risk_score,
      disproportion_factor, ai_rationale, source_assessment_id,
      job_id, factor_result_id,
      TO_CHAR(due_date, 'YYYY-MM-DD') AS due_date,
      TO_CHAR(due_date_auto, 'YYYY-MM-DD') AS due_date_auto,
      approved_by_role, approved_at, completed_at, is_demo, created_at, updated_at
    FROM corrective_actions
    WHERE id = $1
    LIMIT 1;
    `,
    [id]
  );
  return rows[0] || null;
}

export async function hydrateActionItem(id: string): Promise<CorrectiveActionItem | null> {
  const row = await getActionRowById(id);
  if (!row) return null;

  const [linksRows, residualRows, ruleViolations] = await Promise.all([
    executeSql<{
      id: number;
      action_id: string;
      factor_result_id: number | null;
      job_id: string | null;
      note: string | null;
      created_at: string;
      factor_name: string | null;
      category: string | null;
      initial_score: string | number | null;
      initial_level_rank: number | null;
      job_title: string | null;
      unit_name: string | null;
      complex_id: string | null;
      complex_name: string | null;
    }>(
      `
      SELECT
        arl.id, arl.action_id, arl.factor_result_id, arl.job_id, arl.note, arl.created_at,
        rfr.factor_name, rfr.category::text AS category, rfr.initial_score, rfr.initial_level_rank,
        COALESCE(j.title, j2.title) AS job_title,
        COALESCE(u.name, u2.name) AS unit_name,
        COALESCE(c.id, c2.id) AS complex_id,
        COALESCE(c.name, c2.name) AS complex_name
      FROM action_risk_link arl
      LEFT JOIN risk_factor_results rfr ON rfr.id = arl.factor_result_id
      LEFT JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      LEFT JOIN exposure_jobs j ON j.id = COALESCE(arl.job_id, ra.job_id)
      LEFT JOIN exposure_units u ON u.id = j.unit_id
      LEFT JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN exposure_jobs j2 ON j2.id = arl.job_id
      LEFT JOIN exposure_units u2 ON u2.id = j2.unit_id
      LEFT JOIN exposure_complexes c2 ON c2.id = j2.complex_id
      WHERE arl.action_id = $1
      ORDER BY arl.id ASC;
      `,
      [id]
    ),
    executeSql<{
      id: number;
      action_id: string;
      factor_result_id: number | null;
      er: number;
      hr: number;
      score: string | number;
      level_rank: number;
      alarp_warning: boolean;
      measured_at: string;
      source: string;
      notes: string | null;
      created_at: string;
    }>(
      `
      SELECT id, action_id, factor_result_id, er, hr, score, level_rank, alarp_warning, measured_at, source, notes, created_at
      FROM residual_risk
      WHERE action_id = $1
      ORDER BY measured_at DESC, id DESC;
      `,
      [id]
    ),
    evaluateRulesForActionFromDb(id),
  ]);

  const scopeType: CorrectiveActionScopeType =
    row.scope_type === 'unit' || row.scope_type === 'complex' ? row.scope_type : 'job';
  const scopeId = row.scope_id || row.job_id || null;
  const scopeLabel = await computeScopeLabel(scopeType, scopeId);
  const controlLevelCode = normalizeControlLevelCode(row.control_level_code, row.control_level);
  const statusCode = normalizeActionStatusCode(row.status_code, row.status_label || row.status);
  const responsibleRole = row.responsible_role || 'hse_expert';
  const responsibleRoleLabel = formatRoleLabel(responsibleRole);

  const links: ActionRiskLinkRecord[] = linksRows.map((l) => ({
    id: Number(l.id),
    actionId: l.action_id,
    factorResultId: l.factor_result_id !== null ? Number(l.factor_result_id) : null,
    jobId: l.job_id,
    jobTitle: l.job_title,
    unitName: l.unit_name,
    complexId: l.complex_id,
    complexName: l.complex_name,
    factorName: l.factor_name,
    category: l.category,
    initialScore: l.initial_score !== null && l.initial_score !== undefined ? Number(l.initial_score) : null,
    initialLevelRank: l.initial_level_rank !== null && l.initial_level_rank !== undefined ? Number(l.initial_level_rank) : null,
    note: l.note || '',
    createdAt: l.created_at,
  }));

  const residualRisks: ResidualRiskRecord[] = residualRows.map((rr) => {
    const score = Number(rr.score);
    const alarpWarning = Boolean(rr.alarp_warning) || score > 2;
    return {
      id: Number(rr.id),
      actionId: rr.action_id,
      factorResultId: rr.factor_result_id !== null ? Number(rr.factor_result_id) : null,
      er: Number(rr.er),
      hr: Number(rr.hr),
      score,
      levelRank: (Math.min(5, Math.max(1, Number(rr.level_rank) || 1))) as 1 | 2 | 3 | 4 | 5,
      levelLabelFa:
        score >= 5
          ? 'خیلی بالا'
          : score === 4
          ? 'بالا'
          : score === 3
          ? 'متوسط'
          : score === 2
          ? 'پایین'
          : 'ناچیز',
      alarpWarning,
      alarpWarningMessage: alarpWarning
        ? 'بازبرآورد و بررسی ALARP: امتیاز ریسک باقی‌مانده بالاتر از ۲ است.'
        : null,
      measuredAt: rr.measured_at,
      source: rr.source === 'measurement' ? 'measurement' : 'expert',
      notes: rr.notes || '',
      createdAt: rr.created_at,
    };
  });

  return {
    id: row.id,
    chapterNumber: Number(row.chapter_number),
    chapterTitle: row.chapter_title,
    hazardCategory: (row.hazard_category as HazardCategory) || 'chemical',
    hazardSource: row.hazard_source,
    controlLevel: getControlLevelLabelFa(controlLevelCode),
    controlLevelCode,
    scopeType,
    scopeId,
    scopeLabel,
    title: row.title,
    description: row.description,
    responsibleParty: responsibleRoleLabel,
    responsibleRole,
    responsibleRoleLabel,
    targetTimeline: row.target_timeline,
    dueDateAuto: row.due_date_auto,
    estimatedCost: row.estimated_cost,
    riskReductionPercent: Number(row.risk_reduction_percent) || 0,
    alarpImpact: row.alarp_impact,
    status: CORRECTIVE_ACTION_STATUS_LABELS[statusCode],
    statusCode,
    approvedByRole: row.approved_by_role,
    approvedAt: row.approved_at,
    referenceStandard: row.reference_standard,
    initialRiskScore: row.initial_risk_score || undefined,
    residualRiskScore: row.residual_risk_score || undefined,
    disproportionFactor: row.disproportion_factor || undefined,
    aiRationale: row.ai_rationale || undefined,
    sourceAssessmentId: row.source_assessment_id || undefined,
    jobId: row.job_id || undefined,
    factorResultId: row.factor_result_id !== null ? Number(row.factor_result_id) : undefined,
    dueDate: row.due_date || undefined,
    completedAt: row.completed_at || undefined,
    isDemo: row.is_demo,
    links,
    residualRisks,
    ruleViolations,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listCorrectiveActionsWithDetails(): Promise<CorrectiveActionItem[]> {
  await ensureReady();
  const rows = await executeSql<{ id: string }>(
    `SELECT id FROM corrective_actions ORDER BY created_at DESC, id DESC;`
  );
  const results: CorrectiveActionItem[] = [];
  for (const r of rows) {
    const item = await hydrateActionItem(r.id);
    if (item) results.push(item);
  }
  return results;
}

export async function getCorrectiveActionLinkedComplexIds(
  actionId: string
): Promise<{ exists: boolean; complexIds: string[] }> {
  await ensureReady();
  const actionRows = await executeSql<{
    id: string;
    factor_result_id: number | null;
    job_id: string | null;
  }>(
    `SELECT id, factor_result_id, job_id FROM corrective_actions WHERE id = $1 LIMIT 1;`,
    [actionId]
  );
  if (actionRows.length === 0) {
    return { exists: false, complexIds: [] };
  }
  const linkedRows = await executeSql<{ complex_id: string | null }>(
    `
    SELECT DISTINCT COALESCE(j.complex_id, j2.complex_id, j3.complex_id) AS complex_id
    FROM corrective_actions ca
    LEFT JOIN action_risk_link arl ON arl.action_id = ca.id
    LEFT JOIN risk_factor_results rfr ON rfr.id = COALESCE(arl.factor_result_id, ca.factor_result_id)
    LEFT JOIN risk_assessments ra ON ra.id = rfr.assessment_id
    LEFT JOIN exposure_jobs j ON j.id = ra.job_id
    LEFT JOIN exposure_jobs j2 ON j2.id = arl.job_id
    LEFT JOIN exposure_jobs j3 ON j3.id = ca.job_id
    WHERE ca.id = $1;
    `,
    [actionId]
  );
  const complexIds = Array.from(
    new Set(
      linkedRows
        .map((r) => (r.complex_id ? String(r.complex_id).trim() : ''))
        .filter(Boolean)
    )
  );
  return { exists: true, complexIds };
}

export interface CreateCorrectiveActionInputPayload {
  id?: string;
  chapterNumber?: number | string;
  chapterTitle?: string;
  hazardCategory?: string;
  hazardSource?: string;
  controlLevel?: string;
  controlLevelCode?: string;
  scopeType?: string;
  scopeId?: string | null;
  title?: string;
  description?: string;
  responsibleRole?: string;
  responsibleParty?: string;
  targetTimeline?: string;
  dueDate?: string | null;
  estimatedCost?: string;
  riskReductionPercent?: number | string;
  alarpImpact?: string;
  statusCode?: string;
  status?: string;
  referenceStandard?: string;
  initialRiskScore?: string;
  residualRiskScore?: string;
  disproportionFactor?: string;
  aiRationale?: string;
  sourceAssessmentId?: string | null;
  jobId?: string | null;
  factorResultId?: number | null;
  factorResultIds?: number[];
  jobIds?: string[];
  linkNote?: string;
  selectAllFilteredForAgent?: {
    factorName: string;
    category?: string;
    filters?: {
      search?: string;
      riskLevel?: 'all' | 'high' | 'moderate';
      category?: 'all' | FiveHazardCategory;
      complexId?: string;
      unitId?: string;
      withoutActionOnly?: boolean;
    };
  };
}

async function resolveValidFactorIdsAndJobs(
  factorIdsRaw: number[],
  jobIdsRaw: string[]
): Promise<{
  factorLinks: Array<{ factorResultId: number; jobId: string | null }>;
  extraJobIds: string[];
}> {
  const cleanFactorIds = Array.from(
    new Set(factorIdsRaw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))
  );
  const factorLinks: Array<{ factorResultId: number; jobId: string | null }> = [];
  if (cleanFactorIds.length > 0) {
    const rows = await executeSql<{ id: number; job_id: string | null }>(
      `
      SELECT rfr.id, ra.job_id
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      WHERE rfr.id = ANY($1::int[]);
      `,
      [cleanFactorIds]
    );
    for (const r of rows) {
      factorLinks.push({ factorResultId: Number(r.id), jobId: r.job_id });
    }
  }

  const cleanJobIds = Array.from(
    new Set(jobIdsRaw.map((s) => (s || '').trim()).filter(Boolean))
  );
  const extraJobIds: string[] = [];
  if (cleanJobIds.length > 0) {
    const rows = await executeSql<{ id: string }>(
      `SELECT id FROM exposure_jobs WHERE id = ANY($1::text[]);`,
      [cleanJobIds]
    );
    for (const r of rows) extraJobIds.push(r.id);
  }
  return { factorLinks, extraJobIds };
}

export async function createCorrectiveActionWorkflow(params: {
  payload: CreateCorrectiveActionInputPayload;
  actorRole: string;
}): Promise<CorrectiveActionItem> {
  await ensureReady();
  const { payload, actorRole } = params;

  const title = (payload.title || '').trim();
  const hazardSource = (payload.hazardSource || '').trim();
  if (!title || !hazardSource) {
    throw new CorrectiveActionWorkflowError('عنوان اقدام اصلاحی و منبع خطر الزامی است.', 400);
  }

  const roleCheck = resolveResponsibleRole(payload.responsibleRole || payload.responsibleParty);
  if (!roleCheck.valid) {
    throw new CorrectiveActionWorkflowError(roleCheck.error || 'نقش مسئول نامعتبر است.', 400);
  }

  const scopeType: CorrectiveActionScopeType =
    payload.scopeType === 'unit' || payload.scopeType === 'complex' ? payload.scopeType : 'job';
  const controlLevelCode = normalizeControlLevelCode(
    payload.controlLevelCode,
    payload.controlLevel
  );
  const controlLevelLabel = getControlLevelLabelFa(controlLevelCode);

  const requestedStatusCode = payload.statusCode
    ? normalizeActionStatusCode(payload.statusCode, payload.status)
    : 'proposed';
  if (requestedStatusCode !== 'proposed') {
    throw new CorrectiveActionWorkflowError(
      'اقدام جدید فقط با وضعیت اولیه «پیشنهادی (proposed)» ثبت می‌شود و سپس باید تأیید شود.',
      400
    );
  }

  let extraFilteredFactorIds: number[] = [];
  if (payload.selectAllFilteredForAgent?.factorName) {
    extraFilteredFactorIds = await resolveFilteredFactorIdsForAgent({
      factorName: payload.selectAllFilteredForAgent.factorName,
      category: payload.selectAllFilteredForAgent.category,
      filters: payload.selectAllFilteredForAgent.filters,
    });
  }

  const candidateFactorIds = [
    ...(Array.isArray(payload.factorResultIds) ? payload.factorResultIds : []),
    ...(payload.factorResultId ? [payload.factorResultId] : []),
    ...extraFilteredFactorIds,
  ];
  const candidateJobIds = [
    ...(Array.isArray(payload.jobIds) ? payload.jobIds : []),
    ...(payload.jobId ? [payload.jobId] : []),
    ...(scopeType === 'job' && payload.scopeId ? [payload.scopeId] : []),
  ];

  const { factorLinks, extraJobIds } = await resolveValidFactorIdsAndJobs(
    candidateFactorIds,
    candidateJobIds
  );

  const primaryFactorResultId = factorLinks[0]?.factorResultId ?? null;
  const primaryJobId = factorLinks[0]?.jobId ?? extraJobIds[0] ?? null;
  const resolvedScopeId =
    (payload.scopeId || '').trim() ||
    (scopeType === 'job' ? primaryJobId : null);

  const nowIso = new Date().toISOString();
  const { dueDateAuto } = await resolveAutoDueDateForFactorIds({
    factorResultIds: factorLinks.map((f) => f.factorResultId),
    controlLevelCode,
    baseDate: nowIso,
  });

  const parsedManualDue = payload.dueDate || payload.targetTimeline
    ? parseFlexibleDateToGregorianAndJalali(payload.dueDate || payload.targetTimeline)
    : null;
  const dueDate = parsedManualDue?.gregorianDate || dueDateAuto;
  const targetTimeline = (payload.targetTimeline || '').trim() || dueDateAuto;

  const id =
    (payload.id || '').trim() ||
    `CAP-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

  const chapterNumber =
    payload.chapterNumber !== undefined && Number.isFinite(Number(payload.chapterNumber))
      ? Number(payload.chapterNumber)
      : 1;
  const chapterTitle = (payload.chapterTitle || '').trim() || `فصل ${chapterNumber} کتاب دکتر جهانگیری`;
  const hazardCategory = (payload.hazardCategory || 'chemical').trim();

  await withDbTransaction(async (run) => {
    await run(
      `
      INSERT INTO corrective_actions (
        id, company_id, chapter_number, chapter_title, hazard_category, hazard_source,
        control_level, control_level_code, scope_type, scope_id,
        title, description, responsible_party, responsible_role, target_timeline,
        estimated_cost, risk_reduction_percent, alarp_impact,
        status, status_code, status_label, reference_standard,
        initial_risk_score, residual_risk_score, disproportion_factor, ai_rationale,
        source_assessment_id, job_id, factor_result_id,
        due_date, due_date_auto, is_demo, created_at, updated_at
      )
      VALUES (
        $1, 'ORG-BIPC', $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, $12, $13, $14,
        $15, $16, $17,
        $18, $19, $20, $21,
        $22, $23, $24, $25,
        $26, $27, $28,
        $29, $30, FALSE, $31, $31
      );
      `,
      [
        id,
        chapterNumber,
        chapterTitle,
        hazardCategory,
        hazardSource,
        controlLevelLabel,
        controlLevelCode,
        scopeType,
        resolvedScopeId,
        title,
        (payload.description || '').trim(),
        roleCheck.labelFa,
        roleCheck.code,
        targetTimeline,
        (payload.estimatedCost || 'متوسط (سرمایه‌ای محدود)').trim(),
        Number(payload.riskReductionPercent) || 80,
        (payload.alarpImpact || 'کاهش ریسک در چارچوب ALARP').trim(),
        mapStatusCodeToLegacyPgStatus('proposed'),
        'proposed',
        CORRECTIVE_ACTION_STATUS_LABELS.proposed,
        (payload.referenceStandard || 'کتاب دکتر جهانگیری').trim(),
        payload.initialRiskScore || null,
        payload.residualRiskScore || null,
        payload.disproportionFactor || null,
        payload.aiRationale || null,
        payload.sourceAssessmentId || null,
        primaryJobId,
        primaryFactorResultId,
        dueDate,
        dueDateAuto,
        nowIso,
      ]
    );

    for (const fl of factorLinks) {
      await run(
        `
        INSERT INTO action_risk_link (action_id, factor_result_id, job_id, note)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (action_id, factor_result_id) WHERE factor_result_id IS NOT NULL DO NOTHING;
        `,
        [id, fl.factorResultId, fl.jobId, payload.linkNote || '']
      );
    }

    const linkedJobsSet = new Set(factorLinks.map((f) => f.jobId).filter(Boolean));
    for (const jId of extraJobIds) {
      if (!linkedJobsSet.has(jId)) {
        await run(
          `
          INSERT INTO action_risk_link (action_id, factor_result_id, job_id, note)
          VALUES ($1, NULL, $2, $3);
          `,
          [id, jId, payload.linkNote || '']
        );
      }
    }
  });

  const hydrated = await hydrateActionItem(id);
  if (hydrated) {
    localDb.upsertCorrectiveActionInJsonOnly(hydrated);
  }

  await recordAuditLog({
    entity: 'corrective_action',
    entityId: id,
    action: 'create',
    actorRole,
    beforeJson: null,
    afterJson: {
      id,
      title,
      scopeType,
      scopeId: resolvedScopeId,
      controlLevelCode,
      responsibleRole: roleCheck.code,
      statusCode: 'proposed',
      dueDateAuto,
      factorResultIds: factorLinks.map((f) => f.factorResultId),
    },
    origin: 'human',
  });

  return hydrated!;
}

export async function updateCorrectiveActionWorkflow(params: {
  id: string;
  payload: Partial<CreateCorrectiveActionInputPayload>;
  actorRole: string;
}): Promise<CorrectiveActionItem> {
  await ensureReady();
  const { id, payload, actorRole } = params;

  const existingRow = await getActionRowById(id);
  if (!existingRow) {
    throw new CorrectiveActionWorkflowError('اقدام اصلاحی مورد نظر یافت نشد.', 404);
  }

  const currentStatusCode = normalizeActionStatusCode(
    existingRow.status_code,
    existingRow.status_label || existingRow.status
  );
  const nextStatusCode =
    payload.statusCode !== undefined || payload.status !== undefined
      ? normalizeActionStatusCode(payload.statusCode, payload.status)
      : currentStatusCode;

  const transitionCheck = validateStatusTransition(currentStatusCode, nextStatusCode);
  if (!transitionCheck.allowed) {
    throw new CorrectiveActionWorkflowError(
      transitionCheck.message || 'تغییر وضعیت غیرمجاز است.',
      400
    );
  }

  let nextResponsibleRole = existingRow.responsible_role || 'hse_expert';
  let nextResponsibleLabel = formatRoleLabel(nextResponsibleRole);
  if (payload.responsibleRole !== undefined || payload.responsibleParty !== undefined) {
    const roleCheck = resolveResponsibleRole(payload.responsibleRole || payload.responsibleParty);
    if (!roleCheck.valid) {
      throw new CorrectiveActionWorkflowError(roleCheck.error || 'نقش مسئول نامعتبر است.', 400);
    }
    nextResponsibleRole = roleCheck.code;
    nextResponsibleLabel = roleCheck.labelFa;
  }

  const nextControlLevelCode =
    payload.controlLevelCode !== undefined || payload.controlLevel !== undefined
      ? normalizeControlLevelCode(payload.controlLevelCode, payload.controlLevel)
      : normalizeControlLevelCode(existingRow.control_level_code, existingRow.control_level);
  const nextControlLevelLabel = getControlLevelLabelFa(nextControlLevelCode);

  const nextScopeType: CorrectiveActionScopeType =
    payload.scopeType === 'unit' || payload.scopeType === 'complex' || payload.scopeType === 'job'
      ? payload.scopeType
      : existingRow.scope_type === 'unit' || existingRow.scope_type === 'complex'
        ? existingRow.scope_type
        : 'job';

  let factorLinksToSync: Array<{ factorResultId: number; jobId: string | null }> | null = null;
  let extraJobsToSync: string[] = [];
  if (payload.factorResultIds !== undefined || payload.factorResultId !== undefined) {
    const rawFids = [
      ...(Array.isArray(payload.factorResultIds) ? payload.factorResultIds : []),
      ...(payload.factorResultId ? [payload.factorResultId] : []),
    ];
    const rawJids = [
      ...(Array.isArray(payload.jobIds) ? payload.jobIds : []),
      ...(payload.jobId ? [payload.jobId] : []),
    ];
    const resolved = await resolveValidFactorIdsAndJobs(rawFids, rawJids);
    factorLinksToSync = resolved.factorLinks;
    extraJobsToSync = resolved.extraJobIds;
  }

  const existingLinkRows = await executeSql<{ factor_result_id: number | null }>(
    `SELECT factor_result_id FROM action_risk_link WHERE action_id = $1 AND factor_result_id IS NOT NULL;`,
    [id]
  );
  const effectiveFactorIds = factorLinksToSync
    ? factorLinksToSync.map((f) => f.factorResultId)
    : Array.from(
        new Set([
          ...existingLinkRows.map((r) => Number(r.factor_result_id)).filter((n) => n > 0),
          ...(existingRow.factor_result_id ? [Number(existingRow.factor_result_id)] : []),
        ])
      );

  const { dueDateAuto } = await resolveAutoDueDateForFactorIds({
    factorResultIds: effectiveFactorIds,
    controlLevelCode: nextControlLevelCode,
    baseDate: existingRow.created_at || new Date(),
  });

  const nextTitle = payload.title !== undefined ? payload.title.trim() : existingRow.title;
  const nextDescription =
    payload.description !== undefined ? payload.description.trim() : existingRow.description;
  const parsedDue =
    payload.dueDate !== undefined || payload.targetTimeline !== undefined
      ? parseFlexibleDateToGregorianAndJalali(payload.dueDate || payload.targetTimeline)
      : null;
  const nextDueDate = parsedDue?.gregorianDate ?? existingRow.due_date ?? dueDateAuto;
  const nextTargetTimeline =
    payload.targetTimeline !== undefined ? payload.targetTimeline.trim() : existingRow.target_timeline;

  // Enforce mandatory control rules before approval or final completion!
  const isApprovalOrCompletion =
    (nextStatusCode === 'approved' && currentStatusCode !== 'approved') ||
    (nextStatusCode === 'done' && currentStatusCode !== 'done');

  if (isApprovalOrCompletion) {
    const violations = await evaluateRulesForActionFromDb(id, {
      title: nextTitle,
      description: nextDescription,
      controlLevelCode: nextControlLevelCode,
      statusCode: nextStatusCode,
      dueDate: nextDueDate,
      dueDateAuto,
      createdAt: existingRow.created_at,
      factorResultIds: effectiveFactorIds,
    });
    const blockingViolations = violations.filter((v) => v.blocking);
    if (blockingViolations.length > 0) {
      await recordAuditLog({
        entity: 'corrective_action',
        entityId: id,
        action: 'rule_blocked',
        actorRole,
        beforeJson: {
          statusCode: currentStatusCode,
          controlLevelCode: existingRow.control_level_code,
        },
        afterJson: {
          attemptedStatusCode: nextStatusCode,
          controlLevelCode: nextControlLevelCode,
          violations: blockingViolations.map((v) => ({
            ruleCode: v.ruleCode,
            messageFa: v.messageFa,
          })),
        },
        origin: 'human',
      });

      throw new CorrectiveActionWorkflowError(
        `ثبت نهایی/تأیید به دلیل نقض قواعد الزامی مسدود شد: ${blockingViolations.map((v) => `[${v.ruleCode}] ${v.messageFa}`).join(' | ')}`,
        422,
        { blocked: true, violations: blockingViolations }
      );
    }
  }

  const nextApprovedByRole =
    nextStatusCode === 'approved' && currentStatusCode !== 'approved'
      ? sanitizeActorRole(actorRole)
      : existingRow.approved_by_role;
  const nextApprovedAt =
    nextStatusCode === 'approved' && currentStatusCode !== 'approved'
      ? new Date().toISOString()
      : existingRow.approved_at;
  const nextCompletedAt =
    nextStatusCode === 'done' && currentStatusCode !== 'done'
      ? new Date().toISOString()
      : existingRow.completed_at;
  const nextScopeId =
    payload.scopeId !== undefined
      ? payload.scopeId || null
      : existingRow.scope_id ||
        (factorLinksToSync?.[0]?.jobId ?? existingRow.job_id ?? null);

  await withDbTransaction(async (run) => {
    await run(
      `
      UPDATE corrective_actions
      SET
        title = $2,
        description = $3,
        hazard_source = $4,
        hazard_category = $5,
        control_level = $6,
        control_level_code = $7,
        scope_type = $8,
        scope_id = $9,
        responsible_party = $10,
        responsible_role = $11,
        target_timeline = $12,
        due_date = $13,
        due_date_auto = $14,
        status = $15,
        status_code = $16,
        status_label = $17,
        approved_by_role = $18,
        approved_at = $19,
        completed_at = $20,
        estimated_cost = $21,
        risk_reduction_percent = $22,
        alarp_impact = $23,
        reference_standard = $24,
        job_id = COALESCE($25, job_id),
        factor_result_id = COALESCE($26, factor_result_id),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [
        id,
        nextTitle,
        nextDescription,
        payload.hazardSource !== undefined ? payload.hazardSource.trim() : existingRow.hazard_source,
        payload.hazardCategory !== undefined ? payload.hazardCategory.trim() : existingRow.hazard_category,
        nextControlLevelLabel,
        nextControlLevelCode,
        nextScopeType,
        nextScopeId,
        nextResponsibleLabel,
        nextResponsibleRole,
        nextTargetTimeline,
        nextDueDate,
        dueDateAuto,
        mapStatusCodeToLegacyPgStatus(nextStatusCode),
        nextStatusCode,
        CORRECTIVE_ACTION_STATUS_LABELS[nextStatusCode],
        nextApprovedByRole,
        nextApprovedAt,
        nextCompletedAt,
        payload.estimatedCost !== undefined ? payload.estimatedCost.trim() : existingRow.estimated_cost,
        payload.riskReductionPercent !== undefined
          ? Number(payload.riskReductionPercent)
          : Number(existingRow.risk_reduction_percent),
        payload.alarpImpact !== undefined ? payload.alarpImpact.trim() : existingRow.alarp_impact,
        payload.referenceStandard !== undefined
          ? payload.referenceStandard.trim()
          : existingRow.reference_standard,
        factorLinksToSync?.[0]?.jobId ?? (payload.jobId || null),
        factorLinksToSync?.[0]?.factorResultId ?? (payload.factorResultId || null),
      ]
    );

    if (factorLinksToSync) {
      await run(`DELETE FROM action_risk_link WHERE action_id = $1;`, [id]);
      for (const fl of factorLinksToSync) {
        await run(
          `
          INSERT INTO action_risk_link (action_id, factor_result_id, job_id, note)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (action_id, factor_result_id) WHERE factor_result_id IS NOT NULL DO NOTHING;
          `,
          [id, fl.factorResultId, fl.jobId, payload.linkNote || '']
        );
      }
      const linkedJobsSet = new Set(factorLinksToSync.map((f) => f.jobId).filter(Boolean));
      for (const jId of extraJobsToSync) {
        if (!linkedJobsSet.has(jId)) {
          await run(
            `INSERT INTO action_risk_link (action_id, factor_result_id, job_id, note) VALUES ($1, NULL, $2, $3);`,
            [id, jId, payload.linkNote || '']
          );
        }
      }
    }
  });

  const hydrated = await hydrateActionItem(id);
  if (hydrated) {
    localDb.upsertCorrectiveActionInJsonOnly(hydrated);
  }

  const auditActionName =
    nextStatusCode !== currentStatusCode
      ? nextStatusCode === 'approved'
        ? 'approve'
        : nextStatusCode === 'rejected'
          ? 'reject'
          : 'status_change'
      : 'update';

  await recordAuditLog({
    entity: 'corrective_action',
    entityId: id,
    action: auditActionName,
    actorRole,
    beforeJson: {
      title: existingRow.title,
      controlLevelCode: existingRow.control_level_code,
      responsibleRole: existingRow.responsible_role,
      statusCode: currentStatusCode,
      dueDateAuto: existingRow.due_date_auto,
    },
    afterJson: {
      title: nextTitle,
      controlLevelCode: nextControlLevelCode,
      responsibleRole: nextResponsibleRole,
      statusCode: nextStatusCode,
      dueDateAuto,
      approvedByRole: nextApprovedByRole,
    },
    origin: 'human',
  });

  return hydrated!;
}

export async function recordResidualRiskForAction(params: {
  actionId: string;
  factorResultId?: number | null;
  er: number;
  hr: number;
  source: string;
  measuredAt?: string;
  notes?: string;
  actorRole: string;
}): Promise<{
  residualRisk: ResidualRiskRecord;
  alarpWarning: boolean;
  alarpWarningMessage: string | null;
  action: CorrectiveActionItem | null;
}> {
  await ensureReady();
  const { actionId, er, hr, source, notes, actorRole } = params;

  const existingAction = await getActionRowById(actionId);
  if (!existingAction) {
    throw new CorrectiveActionWorkflowError('اقدام اصلاحی مورد نظر یافت نشد.', 404);
  }

  if (source !== 'expert' && source !== 'measurement') {
    throw new CorrectiveActionWorkflowError(
      'منبع ER/HR ریسک باقی‌مانده فقط باید کارشناس (expert) یا نتیجه‌ی اندازه‌گیری (measurement) باشد.',
      400
    );
  }

  let calc;
  try {
    calc = calculateCohraResidualRisk(er, hr);
  } catch (err: unknown) {
    throw new CorrectiveActionWorkflowError(
      err instanceof Error ? err.message : 'مقادیر ER و HR نامعتبر هستند.',
      400
    );
  }

  let resolvedFactorResultId: number | null = params.factorResultId ?? existingAction.factor_result_id ?? null;
  if (resolvedFactorResultId) {
    const check = await executeSql<{ id: number }>(
      `SELECT id FROM risk_factor_results WHERE id = $1 LIMIT 1;`,
      [resolvedFactorResultId]
    );
    if (check.length === 0) resolvedFactorResultId = null;
  }

  const measuredAtIso = params.measuredAt ? new Date(params.measuredAt).toISOString() : new Date().toISOString();
  const inserted = await executeSql<{
    id: number;
    action_id: string;
    factor_result_id: number | null;
    er: number;
    hr: number;
    score: string | number;
    level_rank: number;
    alarp_warning: boolean;
    measured_at: string;
    source: string;
    notes: string | null;
    created_at: string;
  }>(
    `
    INSERT INTO residual_risk (
      action_id, factor_result_id, er, hr, score, level_rank, alarp_warning, measured_at, source, notes
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    RETURNING id, action_id, factor_result_id, er, hr, score, level_rank, alarp_warning, measured_at, source, notes, created_at;
    `,
    [
      actionId,
      resolvedFactorResultId,
      calc.er,
      calc.hr,
      calc.score,
      calc.levelRank,
      calc.alarpWarning,
      measuredAtIso,
      source,
      (notes || '').trim(),
    ]
  );

  const summaryText = `R = ${calc.score} (${calc.levelLabelFa})${calc.alarpWarning ? ' — هشدار بازبرآورد و ALARP' : ''}`;
  await executeSql(
    `UPDATE corrective_actions SET residual_risk_score = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
    [actionId, summaryText]
  );

  const row = inserted[0];
  const residualRiskRecord: ResidualRiskRecord = {
    id: Number(row.id),
    actionId: row.action_id,
    factorResultId: row.factor_result_id !== null ? Number(row.factor_result_id) : null,
    er: Number(row.er),
    hr: Number(row.hr),
    score: Number(row.score),
    levelRank: Number(row.level_rank) as 1 | 2 | 3 | 4,
    levelLabelFa: calc.levelLabelFa,
    alarpWarning: calc.alarpWarning,
    alarpWarningMessage: calc.alarpWarningMessage,
    measuredAt: row.measured_at,
    source: source as 'expert' | 'measurement',
    notes: row.notes || '',
    createdAt: row.created_at,
  };

  await recordAuditLog({
    entity: 'residual_risk',
    entityId: `${actionId}:${row.id}`,
    action: 'residual_risk_record',
    actorRole,
    beforeJson: { residualRiskScore: existingAction.residual_risk_score },
    afterJson: {
      actionId,
      factorResultId: resolvedFactorResultId,
      er: calc.er,
      hr: calc.hr,
      score: calc.score,
      levelRank: calc.levelRank,
      alarpWarning: calc.alarpWarning,
      source,
    },
    origin: 'human',
  });

  const hydratedAction = await hydrateActionItem(actionId);
  if (hydratedAction) {
    localDb.upsertCorrectiveActionInJsonOnly(hydratedAction);
  }

  return {
    residualRisk: residualRiskRecord,
    alarpWarning: calc.alarpWarning,
    alarpWarningMessage: calc.alarpWarningMessage,
    action: hydratedAction,
  };
}

export async function deleteCorrectiveActionWorkflow(params: {
  id: string;
  actorRole: string;
}): Promise<void> {
  await ensureReady();
  const existing = await getActionRowById(params.id);
  if (!existing) {
    throw new CorrectiveActionWorkflowError('اقدام اصلاحی یافت نشد.', 404);
  }

  await executeSql(`DELETE FROM corrective_actions WHERE id = $1;`, [params.id]);
  localDb.removeCorrectiveActionInJsonOnly(params.id);

  await recordAuditLog({
    entity: 'corrective_action',
    entityId: params.id,
    action: 'delete',
    actorRole: params.actorRole,
    beforeJson: {
      id: existing.id,
      title: existing.title,
      statusCode: existing.status_code,
      responsibleRole: existing.responsible_role,
    },
    afterJson: null,
    origin: 'human',
  });
}

export async function listControlRules(): Promise<ControlRuleRecord[]> {
  await ensureReady();
  const rows = await executeSql<{
    id: number;
    code: string;
    title: string;
    condition_json: Record<string, unknown>;
    message_fa: string;
    kind: string;
    applies_to: string;
    is_active: boolean;
    created_at: string;
    updated_at: string;
  }>(`
    SELECT id, code, title, condition_json, message_fa, kind, applies_to, is_active, created_at, updated_at
    FROM control_rule
    ORDER BY id ASC;
  `);
  return rows.map((r) => ({
    id: Number(r.id),
    code: r.code,
    title: r.title,
    conditionJson: r.condition_json || {},
    messageFa: r.message_fa,
    kind: r.kind === 'restriction' ? 'restriction' : 'requirement',
    appliesTo: r.applies_to || 'all',
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function updateControlRule(params: {
  id: number;
  updates: {
    title?: string;
    messageFa?: string;
    conditionJson?: Record<string, unknown>;
    kind?: 'requirement' | 'restriction';
    appliesTo?: string;
    isActive?: boolean;
  };
  actorRole: string;
}): Promise<ControlRuleRecord> {
  await ensureReady();
  const existingRows = await executeSql<{
    id: number;
    code: string;
    title: string;
    condition_json: Record<string, unknown>;
    message_fa: string;
    kind: string;
    applies_to: string;
    is_active: boolean;
  }>(`SELECT * FROM control_rule WHERE id = $1 LIMIT 1;`, [params.id]);

  if (existingRows.length === 0) {
    throw new CorrectiveActionWorkflowError('قاعده مورد نظر یافت نشد.', 404);
  }
  const ex = existingRows[0];
  const nextTitle = params.updates.title?.trim() || ex.title;
  const nextMessage = params.updates.messageFa?.trim() || ex.message_fa;
  const nextCondition = params.updates.conditionJson ?? ex.condition_json;
  const nextKind =
    params.updates.kind === 'restriction' || params.updates.kind === 'requirement'
      ? params.updates.kind
      : (ex.kind as 'requirement' | 'restriction');
  const nextAppliesTo = params.updates.appliesTo?.trim() || ex.applies_to;
  const nextActive = params.updates.isActive !== undefined ? Boolean(params.updates.isActive) : Boolean(ex.is_active);

  const updated = await executeSql<{
    id: number;
    code: string;
    title: string;
    condition_json: Record<string, unknown>;
    message_fa: string;
    kind: string;
    applies_to: string;
    is_active: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `
    UPDATE control_rule
    SET title = $2, message_fa = $3, condition_json = $4::jsonb, kind = $5, applies_to = $6, is_active = $7, updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *;
    `,
    [params.id, nextTitle, nextMessage, JSON.stringify(nextCondition), nextKind, nextAppliesTo, nextActive]
  );

  await recordAuditLog({
    entity: 'control_rule',
    entityId: String(ex.code),
    action: 'update',
    actorRole: params.actorRole,
    beforeJson: {
      title: ex.title,
      messageFa: ex.message_fa,
      isActive: ex.is_active,
      conditionJson: ex.condition_json,
    },
    afterJson: {
      title: nextTitle,
      messageFa: nextMessage,
      isActive: nextActive,
      conditionJson: nextCondition,
    },
    origin: 'human',
  });

  const u = updated[0];
  return {
    id: Number(u.id),
    code: u.code,
    title: u.title,
    conditionJson: u.condition_json || {},
    messageFa: u.message_fa,
    kind: u.kind === 'restriction' ? 'restriction' : 'requirement',
    appliesTo: u.applies_to,
    isActive: Boolean(u.is_active),
    createdAt: u.created_at,
    updatedAt: u.updated_at,
  };
}

export async function listRiskRowsForLinking(params: {
  search?: string;
  limit?: number;
} = {}): Promise<{
  riskRows: Array<{
    factorResultId: number;
    jobId: string;
    jobTitle: string;
    unitId: string;
    unitName: string;
    complexId: string;
    complexName: string;
    category: string;
    factorName: string;
    initialEr: number | null;
    initialHr: number | null;
    initialScore: number | null;
    initialLevelRank: number | null;
    initialLevelFa: string;
    measuredValue: number | null;
    oel: number | null;
    unitOfMeasure: string | null;
  }>;
  complexes: Array<{ id: string; name: string }>;
  units: Array<{ id: string; complexId: string; name: string }>;
  jobs: Array<{ id: string; unitId: string; complexId: string; title: string }>;
}> {
  await ensureReady();
  const limit = Math.min(200, Math.max(10, Number(params.limit) || 100));
  const searchClean = (params.search || '').trim();
  const sqlParams: Array<string | number> = [];
  let whereSql = '';
  if (searchClean) {
    sqlParams.push(`%${searchClean}%`);
    whereSql = `WHERE (factor_name ILIKE $1 OR job_title ILIKE $1 OR unit_name ILIKE $1 OR complex_name ILIKE $1)`;
  }
  sqlParams.push(limit);
  const limitIdx = sqlParams.length;

  const [riskRows, complexes, units, jobs] = await Promise.all([
    executeSql<{
      factor_result_id: number;
      job_id: string;
      job_title: string;
      unit_id: string;
      unit_name: string;
      complex_id: string;
      complex_name: string;
      category: string;
      factor_name: string;
      initial_er: number | null;
      initial_hr: number | null;
      initial_score: string | number | null;
      initial_level_rank: number | null;
      initial_level_fa: string;
      measured_value: string | number | null;
      oel: string | number | null;
      unit_of_measure: string | null;
    }>(
      `
      SELECT
        factor_result_id, job_id, job_title, unit_id, unit_name, complex_id, complex_name,
        category, factor_name, initial_er, initial_hr, initial_score, initial_level_rank,
        initial_level_fa, measured_value, oel, unit_of_measure
      FROM vw_fact_risk
      ${whereSql}
      ORDER BY initial_level_rank DESC NULLS LAST, COALESCE(initial_score, initial_level_rank, 0) DESC, factor_result_id DESC
      LIMIT $${limitIdx};
      `,
      sqlParams
    ),
    executeSql<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE ORDER BY name ASC;`
    ),
    executeSql<{ id: string; complex_id: string; name: string }>(
      `
      SELECT u.id, u.complex_id, u.name
      FROM exposure_units u
      INNER JOIN exposure_complexes c ON c.id = u.complex_id
      WHERE u.is_active = TRUE AND c.is_active = TRUE
      ORDER BY u.name ASC;
      `
    ),
    executeSql<{ id: string; unit_id: string; complex_id: string; title: string }>(
      `
      SELECT j.id, j.unit_id, j.complex_id, j.title
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE
      ORDER BY j.title ASC
      LIMIT 500;
      `
    ),
  ]);

  return {
    riskRows: riskRows.map((r) => ({
      factorResultId: Number(r.factor_result_id),
      jobId: r.job_id,
      jobTitle: r.job_title,
      unitId: r.unit_id,
      unitName: r.unit_name,
      complexId: r.complex_id,
      complexName: r.complex_name,
      category: r.category,
      factorName: r.factor_name,
      initialEr: r.initial_er !== null ? Number(r.initial_er) : null,
      initialHr: r.initial_hr !== null ? Number(r.initial_hr) : null,
      initialScore: r.initial_score !== null ? Number(r.initial_score) : null,
      initialLevelRank:
        r.initial_level_rank !== null && r.initial_level_rank !== undefined
          ? Number(r.initial_level_rank)
          : null,
      initialLevelFa: r.initial_level_fa || 'ارزیابی‌نشده',
      measuredValue: r.measured_value !== null ? Number(r.measured_value) : null,
      oel: r.oel !== null ? Number(r.oel) : null,
      unitOfMeasure: r.unit_of_measure,
    })),
    complexes,
    units: units.map((u) => ({ id: u.id, complexId: u.complex_id, name: u.name })),
    jobs: jobs.map((j) => ({ id: j.id, unitId: j.unit_id, complexId: j.complex_id, title: j.title })),
  };
}

export async function listAuditLogs(params: {
  entity?: string;
  entityId?: string;
  limit?: number;
} = {}): Promise<AuditLogRecord[]> {
  await ensureReady();
  const conds: string[] = [];
  const sqlParams: Array<string | number> = [];
  let idx = 1;
  if (params.entity) {
    conds.push(`entity = $${idx++}`);
    sqlParams.push(params.entity);
  }
  if (params.entityId) {
    conds.push(`entity_id = $${idx++}`);
    sqlParams.push(params.entityId);
  }
  const limit = Math.min(200, Math.max(10, Number(params.limit) || 50));
  sqlParams.push(limit);
  const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = await executeSql<{
    id: number;
    entity: string;
    entity_id: string;
    action: string;
    actor_role: string;
    before_json: Record<string, unknown> | null;
    after_json: Record<string, unknown> | null;
    origin: string;
    created_at: string;
  }>(
    `
    SELECT id, entity, entity_id, action, actor_role, before_json, after_json, origin, created_at
    FROM audit_log
    ${whereSql}
    ORDER BY created_at DESC, id DESC
    LIMIT $${idx};
    `,
    sqlParams
  );

  return rows.map((r) => ({
    id: Number(r.id),
    entity: r.entity,
    entityId: r.entity_id,
    action: r.action,
    actorRole: r.actor_role,
    beforeJson: r.before_json,
    afterJson: r.after_json,
    origin: (r.origin as AuditLogRecord['origin']) || 'human',
    createdAt: r.created_at,
  }));
}
