import crypto from 'crypto';
import { checkpointDatabase, executeSql, withDbTransaction, type SqlRow } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { searchBookChunksForRag, type BookTextSearchHit } from '../services/bookIngestor.ts';
import {
  DEFAULT_CONTROL_RULES_SEED,
  evaluateControlRulesForRiskRow,
  getControlLevelLabelFa,
  isAboveOel,
  loadActiveControlRulesFromDb,
  loadCarcinogenNamesFromAgentsTable,
  normalizeControlLevelCode,
  type RiskRowForRules,
} from '../services/correctiveActionRulesEngine.ts';
import {
  DEFAULT_MCDM_WEIGHTS,
  MCDM_CRITERIA_META,
  MCDM_DIRECTIONS,
  MCDM_LABELS_FA,
  normalizeMcdmWeights,
  rankActions,
} from '../services/mcdmEngine.ts';
import type {
  ActionSuggestionCandidate,
  ControlActionAgentRecord,
  ControlActionLibraryInput,
  ControlActionLibraryItem,
  ControlActionLibraryStatus,
  ControlHierarchyCode,
  ControlLevelReductionDefaultItem,
  ControlRuleRecord,
  CorrectiveActionScopeType,
  FiveHazardCategory,
  McdmCriterionKey,
  McdmMethod,
  McdmRankingResponse,
  McdmWeightsConfig,
  RagRetrievedChunkPreview,
  RiskRowDetailResponse,
  SuggestionSourceType,
  SuggestionsGenerationResponse,
} from '../types.ts';
import {
  CorrectiveActionWorkflowError,
  recordAuditLog,
} from './correctiveActionsService.ts';
import {
  getRiskRowDetail,
  listAgentGroupRiskRows,
  type AgentGroupFilterParams,
} from './correctiveActionsPhaseBService.ts';

export const OFFLINE_ENGINE_VERSION = 'offline-library-rules-fts-v1';

export const ALLOWED_MCDM_WEIGHT_EDITOR_ROLES: ReadonlySet<string> = new Set([
  'admin',
  'hse_manager',
  'occupational_hygienist',
]);

const VALID_CATEGORIES: ReadonlySet<FiveHazardCategory> = new Set([
  'physical',
  'chemical',
  'ergonomic',
  'biological',
  'psychosocial',
]);

const HIERARCHY_ORDER: readonly ControlHierarchyCode[] = [
  'eliminate',
  'substitute',
  'engineering',
  'administrative',
  'ppe',
  'monitoring',
];

const BUILTIN_CONTROL_LEVEL_REDUCTIONS: Record<
  ControlHierarchyCode,
  { erReduction: number; hrReduction: number; feasibility: number; speed: number; relativeCost: number; labelFa: string }
> = {
  eliminate: { erReduction: 4, hrReduction: 2, feasibility: 1, speed: 1, relativeCost: 5, labelFa: 'حذف خطر' },
  substitute: { erReduction: 3, hrReduction: 2, feasibility: 2, speed: 2, relativeCost: 4, labelFa: 'جایگزینی' },
  engineering: { erReduction: 2, hrReduction: 1, feasibility: 3, speed: 3, relativeCost: 3, labelFa: 'کنترل مهندسی' },
  administrative: { erReduction: 1, hrReduction: 0, feasibility: 4, speed: 4, relativeCost: 2, labelFa: 'کنترل مدیریتی' },
  ppe: { erReduction: 1, hrReduction: 0, feasibility: 5, speed: 5, relativeCost: 1, labelFa: 'تجهیزات حفاظت فردی (PPE)' },
  monitoring: { erReduction: 1, hrReduction: 0, feasibility: 5, speed: 5, relativeCost: 1, labelFa: 'پایش و معاینات دوره‌ای' },
};

const CATEGORY_LABEL_FA: Record<FiveHazardCategory, string> = {
  physical: 'فیزیکی',
  chemical: 'شیمیایی',
  ergonomic: 'ارگونومیک',
  biological: 'زیستی',
  psychosocial: 'روانی',
};

const SOURCE_LABEL_FA: Record<SuggestionSourceType, string> = {
  library: 'کتابخانه‌ی اقدامات',
  rule: 'قاعده',
  profile: 'شناسنامه‌ی شغل',
  book: 'کتاب مرجع',
};

const RATE_LIMIT_MAX_CALLS = 60;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const rateLimitStore = new Map<string, number[]>();

export function checkAndConsumeSuggestionRateLimit(userRateKey: string): {
  allowed: boolean;
  remaining: number;
} {
  const now = Date.now();
  const prev = (rateLimitStore.get(userRateKey) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  if (prev.length >= RATE_LIMIT_MAX_CALLS) {
    rateLimitStore.set(userRateKey, prev);
    return { allowed: false, remaining: 0 };
  }
  prev.push(now);
  rateLimitStore.set(userRateKey, prev);
  return { allowed: true, remaining: Math.max(0, RATE_LIMIT_MAX_CALLS - prev.length) };
}

export function resetSuggestionRateLimitForTest(): void {
  rateLimitStore.clear();
}

async function ensureReady(): Promise<void> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();
}

/**
 * Normalizes agent/factor names for deterministic library matching:
 * - Unifies Arabic Yeh/Alef Maksura -> ی and Kaf -> ک
 * - Strips ZWNJ, directional marks, whitespace, and punctuation/symbols
 * - Lowercases Latin characters
 */
export function normalizeLibraryAgentName(val: string): string {
  return String(val || '')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\u200e\u200f\s]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

function normalizeTextKey(val: string): string {
  return val
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\u200f]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num * 100) / 100));
}

function normalizeScopeType(
  raw: unknown,
  fallback: CorrectiveActionScopeType = 'job'
): CorrectiveActionScopeType {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'complex' || s === 'unit' || s === 'job') return s;
  return fallback;
}

function normalizeCategory(raw: unknown): FiveHazardCategory | null {
  const s = String(raw || '').trim().toLowerCase() as FiveHazardCategory;
  return VALID_CATEGORIES.has(s) ? s : null;
}

function requireAllowedEditorRole(actorRole: string): void {
  if (!ALLOWED_MCDM_WEIGHT_EDITOR_ROLES.has(actorRole)) {
    throw new CorrectiveActionWorkflowError(
      'فقط نقش‌های ادمین، مدیر HSE و کارشناس بهداشت حرفه‌ای مجاز به ویرایش این بخش هستند.',
      403
    );
  }
}

export interface RiskSuggestionInputContext {
  targetType: 'risk_row' | 'agent_group';
  factorResultId: number | null;
  category: FiveHazardCategory;
  factorKey: string;
  factorName: string;
  jobTitle?: string | null;
  unitName?: string | null;
  complexName?: string | null;
  initialEr: number | null;
  initialHr: number | null;
  initialScore: number | null;
  initialLevelRank: number | null;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  unitOfMeasure: string | null;
  hazardCode: string | null;
  consequence: string | null;
  recommendedControls: string | null;
  existingControlsFromJob: string | null;
  coverageCount: number;
  defaultScopeType: CorrectiveActionScopeType;
  passportControls: Array<{
    activityTitle: string;
    existingControls: string | null;
    requiredControls: string | null;
  }>;
}

// =========================================================================
// CONTROL LEVEL REDUCTION DEFAULTS (EDITABLE DB TABLE)
// =========================================================================

export async function listControlLevelReductionDefaults(): Promise<
  ControlLevelReductionDefaultItem[]
> {
  await ensureReady();
  const rows = await executeSql<{
    control_level_code: string;
    label_fa: string;
    sort_order: number;
    er_reduction: string | number;
    hr_reduction: string | number;
    feasibility: number;
    speed: number;
    relative_cost: number;
    updated_by_role: string | null;
    updated_at: string | null;
  }>(`
    SELECT control_level_code, label_fa, sort_order, er_reduction, hr_reduction,
           feasibility, speed, relative_cost, updated_by_role, updated_at
    FROM control_level_reduction_defaults
    ORDER BY sort_order ASC;
  `);

  const byCode = new Map<ControlHierarchyCode, ControlLevelReductionDefaultItem>();
  for (const r of rows) {
    const code = normalizeControlLevelCode(r.control_level_code, '');
    byCode.set(code, {
      controlLevelCode: code,
      labelFa: r.label_fa || BUILTIN_CONTROL_LEVEL_REDUCTIONS[code].labelFa,
      sortOrder: Number(r.sort_order) || HIERARCHY_ORDER.indexOf(code) + 1,
      erReduction: Number(r.er_reduction),
      hrReduction: Number(r.hr_reduction),
      feasibility: Number(r.feasibility),
      speed: Number(r.speed),
      relativeCost: Number(r.relative_cost),
      updatedByRole: r.updated_by_role,
      updatedAt: r.updated_at,
    });
  }

  return HIERARCHY_ORDER.map((code, idx) => {
    const found = byCode.get(code);
    if (found) return found;
    const def = BUILTIN_CONTROL_LEVEL_REDUCTIONS[code];
    return {
      controlLevelCode: code,
      labelFa: def.labelFa,
      sortOrder: idx + 1,
      erReduction: def.erReduction,
      hrReduction: def.hrReduction,
      feasibility: def.feasibility,
      speed: def.speed,
      relativeCost: def.relativeCost,
      updatedByRole: null,
      updatedAt: null,
    };
  });
}

export async function updateControlLevelReductionDefaults(params: {
  items: Array<{
    controlLevelCode: ControlHierarchyCode;
    erReduction: number;
    hrReduction: number;
    feasibility: number;
    speed: number;
    relativeCost: number;
  }>;
  actorRole: string;
}): Promise<ControlLevelReductionDefaultItem[]> {
  await ensureReady();
  requireAllowedEditorRole(params.actorRole);

  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new CorrectiveActionWorkflowError('لیست سطوح کنترل برای بروزرسانی ارسال نشده است.', 400);
  }

  const currentItems = await listControlLevelReductionDefaults();
  const mergedByCode = new Map<ControlHierarchyCode, ControlLevelReductionDefaultItem>();
  for (const item of currentItems) {
    mergedByCode.set(item.controlLevelCode, { ...item });
  }

  for (const raw of params.items) {
    const codeStr = String(raw?.controlLevelCode || '').trim().toLowerCase();
    if (!HIERARCHY_ORDER.includes(codeStr as ControlHierarchyCode)) {
      throw new CorrectiveActionWorkflowError(`کد سطح کنترل نامعتبر است: ${codeStr}`, 400);
    }
    const code = codeStr as ControlHierarchyCode;
    const existing = mergedByCode.get(code)!;
    mergedByCode.set(code, {
      ...existing,
      erReduction: clampNum(raw.erReduction, 0, 4, existing.erReduction),
      hrReduction: clampNum(raw.hrReduction, 0, 4, existing.hrReduction),
      feasibility: clampInt(raw.feasibility, 1, 5, existing.feasibility),
      speed: clampInt(raw.speed, 1, 5, existing.speed),
      relativeCost: clampInt(raw.relativeCost, 1, 5, existing.relativeCost),
    });
  }

  // Validate monotonic decreasing hierarchy: eliminate >= substitute >= engineering >= administrative >= ppe >= monitoring
  for (let i = 0; i < HIERARCHY_ORDER.length - 1; i++) {
    const higher = mergedByCode.get(HIERARCHY_ORDER[i])!;
    const lower = mergedByCode.get(HIERARCHY_ORDER[i + 1])!;
    if (higher.erReduction < lower.erReduction || higher.hrReduction < lower.hrReduction) {
      throw new CorrectiveActionWorkflowError(
        `ترتیب کاهشی یکنواخت سلسله‌مراتب کنترل رعایت نشده است (${higher.labelFa} باید >= ${lower.labelFa} باشد).`,
        400
      );
    }
  }

  const beforeJson = { items: currentItems };

  await withDbTransaction(async (run) => {
    for (let i = 0; i < HIERARCHY_ORDER.length; i++) {
      const code = HIERARCHY_ORDER[i];
      const item = mergedByCode.get(code)!;
      await run(
        `
        INSERT INTO control_level_reduction_defaults (
          control_level_code, label_fa, sort_order, er_reduction, hr_reduction,
          feasibility, speed, relative_cost, updated_by_role, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
        ON CONFLICT (control_level_code) DO UPDATE SET
          er_reduction = EXCLUDED.er_reduction,
          hr_reduction = EXCLUDED.hr_reduction,
          feasibility = EXCLUDED.feasibility,
          speed = EXCLUDED.speed,
          relative_cost = EXCLUDED.relative_cost,
          updated_by_role = EXCLUDED.updated_by_role,
          updated_at = CURRENT_TIMESTAMP;
        `,
        [
          item.controlLevelCode,
          item.labelFa,
          i + 1,
          item.erReduction,
          item.hrReduction,
          item.feasibility,
          item.speed,
          item.relativeCost,
          params.actorRole,
        ]
      );
    }
  });

  const afterItems = await listControlLevelReductionDefaults();
  await recordAuditLog({
    entity: 'control_level_reduction_defaults',
    entityId: 'global',
    action: 'update',
    actorRole: params.actorRole,
    beforeJson: beforeJson as unknown as Record<string, unknown>,
    afterJson: { items: afterItems } as unknown as Record<string, unknown>,
    origin: 'human',
  });

  await checkpointDatabase();
  return afterItems;
}

// =========================================================================
// CONTROL ACTION LIBRARY CRUD + BULK JSON IMPORT
// =========================================================================

interface LibraryDbRow extends SqlRow {
  id: number;
  category: string;
  agent_key: string | null;
  agent_canonical_name?: string | null;
  factor_key: string | null;
  factor_name: string | null;
  title: string;
  description: string;
  control_level_code: string;
  suggested_scope_type: string;
  er_reduction: string | number;
  hr_reduction: string | number;
  feasibility: number;
  speed: number;
  relative_cost: number;
  reference_chapter: number | null;
  reference_chunk_id: number | null;
  status: string;
  updated_by_role: string | null;
  created_at: string;
  updated_at: string;
}

const GENERIC_AGENT_KEY_BY_CATEGORY: Record<FiveHazardCategory, string> = {
  physical: 'phys_gen',
  chemical: 'chem_gen',
  ergonomic: 'erg_gen',
  biological: 'bio_gen',
  psychosocial: 'psy_gen',
};

function normalizeLibraryStatus(raw: unknown): ControlActionLibraryStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'inactive') return 'inactive';
  if (s === 'draft') return 'draft';
  return 'active';
}

function mapLibraryRow(r: LibraryDbRow): ControlActionLibraryItem {
  const levelCode = normalizeControlLevelCode(r.control_level_code, r.title);
  return {
    id: Number(r.id),
    category: normalizeCategory(r.category) ?? 'physical',
    agentKey: r.agent_key || null,
    agentCanonicalName: r.agent_canonical_name ?? null,
    factorKey: r.factor_key || null,
    factorName: r.factor_name || null,
    title: r.title,
    description: r.description,
    controlLevelCode: levelCode,
    controlLevelLabelFa: getControlLevelLabelFa(levelCode),
    suggestedScopeType: normalizeScopeType(r.suggested_scope_type, 'job'),
    erReduction: Number(r.er_reduction),
    hrReduction: Number(r.hr_reduction),
    feasibility: Number(r.feasibility),
    speed: Number(r.speed),
    relativeCost: Number(r.relative_cost),
    referenceChapter: r.reference_chapter !== null ? Number(r.reference_chapter) : null,
    referenceChunkId: r.reference_chunk_id !== null ? Number(r.reference_chunk_id) : null,
    status: normalizeLibraryStatus(r.status),
    updatedByRole: r.updated_by_role || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function validateAndSanitizeLibraryInput(
  raw: Partial<ControlActionLibraryInput>,
  defaultsMap: Map<ControlHierarchyCode, ControlLevelReductionDefaultItem>
): {
  category: FiveHazardCategory;
  agentKey: string | null;
  factorKey: string | null;
  factorName: string | null;
  title: string;
  description: string;
  controlLevelCode: ControlHierarchyCode;
  suggestedScopeType: CorrectiveActionScopeType;
  erReduction: number;
  hrReduction: number;
  feasibility: number;
  speed: number;
  relativeCost: number;
  referenceChapter: number | null;
  referenceChunkId: number | null;
  status: ControlActionLibraryStatus;
} {
  const category = normalizeCategory(raw.category);
  if (!category) {
    throw new CorrectiveActionWorkflowError(
      'دسته عامل زیان‌آور نامعتبر است (physical | chemical | ergonomic | biological | psychosocial).',
      400
    );
  }
  const title = typeof raw.title === 'string' ? raw.title.replace(/\s+/g, ' ').trim() : '';
  const description =
    typeof raw.description === 'string' ? raw.description.replace(/\s+/g, ' ').trim() : '';
  if (!title || !description) {
    throw new CorrectiveActionWorkflowError('عنوان و شرح اقدام کنترلی در کتابخانه الزامی است.', 400);
  }
  const rawLevel = String(raw.controlLevelCode || '').trim().toLowerCase();
  const controlLevelCode: ControlHierarchyCode = HIERARCHY_ORDER.includes(
    rawLevel as ControlHierarchyCode
  )
    ? (rawLevel as ControlHierarchyCode)
    : normalizeControlLevelCode(rawLevel, `${title} ${description}`);

  const levelDefault =
    defaultsMap.get(controlLevelCode) ||
    ({
      ...BUILTIN_CONTROL_LEVEL_REDUCTIONS[controlLevelCode],
      controlLevelCode,
      sortOrder: 1,
      updatedByRole: null,
      updatedAt: null,
    } as ControlLevelReductionDefaultItem);

  const agentKey =
    typeof raw.agentKey === 'string' && raw.agentKey.trim() ? raw.agentKey.trim() : null;
  const factorKey =
    typeof raw.factorKey === 'string' && raw.factorKey.trim() ? raw.factorKey.trim() : agentKey;
  const factorName =
    typeof raw.factorName === 'string' && raw.factorName.trim() ? raw.factorName.trim() : null;

  const refChapRaw =
    raw.referenceChapter !== undefined && raw.referenceChapter !== null && raw.referenceChapter !== ('' as unknown)
      ? Number(raw.referenceChapter)
      : null;
  const referenceChapter =
    refChapRaw !== null && Number.isInteger(refChapRaw) && refChapRaw >= 1 && refChapRaw <= 16
      ? refChapRaw
      : null;

  const refChunkRaw =
    raw.referenceChunkId !== undefined && raw.referenceChunkId !== null && raw.referenceChunkId !== ('' as unknown)
      ? Number(raw.referenceChunkId)
      : null;
  const referenceChunkId =
    refChunkRaw !== null && Number.isInteger(refChunkRaw) && refChunkRaw > 0 ? refChunkRaw : null;

  return {
    category,
    agentKey,
    factorKey,
    factorName,
    title,
    description,
    controlLevelCode,
    suggestedScopeType: normalizeScopeType(raw.suggestedScopeType, 'job'),
    erReduction:
      raw.erReduction !== undefined && raw.erReduction !== null
        ? clampNum(raw.erReduction, 0, 4, levelDefault.erReduction)
        : levelDefault.erReduction,
    hrReduction:
      raw.hrReduction !== undefined && raw.hrReduction !== null
        ? clampNum(raw.hrReduction, 0, 4, levelDefault.hrReduction)
        : levelDefault.hrReduction,
    feasibility:
      raw.feasibility !== undefined && raw.feasibility !== null
        ? clampInt(raw.feasibility, 1, 5, levelDefault.feasibility)
        : levelDefault.feasibility,
    speed:
      raw.speed !== undefined && raw.speed !== null
        ? clampInt(raw.speed, 1, 5, levelDefault.speed)
        : levelDefault.speed,
    relativeCost:
      raw.relativeCost !== undefined && raw.relativeCost !== null
        ? clampInt(raw.relativeCost, 1, 5, levelDefault.relativeCost)
        : levelDefault.relativeCost,
    referenceChapter,
    referenceChunkId,
    status: normalizeLibraryStatus(raw.status),
  };
}

export async function listControlActionAgents(): Promise<ControlActionAgentRecord[]> {
  await ensureReady();
  const agentRows = await executeSql<{
    key: string;
    category: string;
    canonical_name: string;
  }>(`
    SELECT key, category, canonical_name
    FROM control_action_agent
    ORDER BY category ASC, key ASC;
  `);

  const aliasRows = await executeSql<{
    agent_key: string;
    alias_raw: string;
  }>(`
    SELECT agent_key, alias_raw
    FROM control_action_alias
    ORDER BY id ASC;
  `);

  const aliasByAgent = new Map<string, string[]>();
  for (const al of aliasRows) {
    const list = aliasByAgent.get(al.agent_key) || [];
    list.push(al.alias_raw);
    aliasByAgent.set(al.agent_key, list);
  }

  return agentRows.map((a) => ({
    key: a.key,
    category: normalizeCategory(a.category) ?? 'chemical',
    canonicalName: a.canonical_name,
    aliases: aliasByAgent.get(a.key) || [],
  }));
}

export async function listControlActionLibrary(filters?: {
  category?: string;
  status?: string;
  search?: string;
}): Promise<ControlActionLibraryItem[]> {
  await ensureReady();
  const where: string[] = [];
  const params: Array<string> = [];
  let idx = 1;

  const cat = filters?.category && filters.category !== 'all' ? normalizeCategory(filters.category) : null;
  if (cat) {
    where.push(`l.category = $${idx++}`);
    params.push(cat);
  }
  if (filters?.status === 'active' || filters?.status === 'draft' || filters?.status === 'inactive') {
    where.push(`l.status = $${idx++}`);
    params.push(filters.status);
  }
  if (filters?.search && filters.search.trim()) {
    where.push(
      `(l.title ILIKE $${idx} OR l.description ILIKE $${idx} OR COALESCE(l.factor_name, '') ILIKE $${idx} OR COALESCE(l.factor_key, '') ILIKE $${idx} OR COALESCE(l.agent_key, '') ILIKE $${idx} OR COALESCE(a.canonical_name, '') ILIKE $${idx})`
    );
    params.push(`%${filters.search.trim()}%`);
    idx++;
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await executeSql<LibraryDbRow>(
    `
    SELECT l.*, a.canonical_name AS agent_canonical_name
    FROM control_action_library l
    LEFT JOIN control_action_agent a ON a.key = l.agent_key
    ${whereSql}
    ORDER BY
      CASE WHEN l.status = 'active' THEN 0 WHEN l.status = 'draft' THEN 1 ELSE 2 END ASC,
      l.category ASC,
      l.agent_key ASC NULLS LAST,
      l.factor_name NULLS LAST,
      l.er_reduction DESC,
      l.id ASC;
    `,
    params
  );

  return rows.map(mapLibraryRow);
}

export async function createControlActionLibraryItem(params: {
  input: Partial<ControlActionLibraryInput>;
  actorRole: string;
}): Promise<ControlActionLibraryItem> {
  await ensureReady();
  requireAllowedEditorRole(params.actorRole);

  const defaults = await listControlLevelReductionDefaults();
  const defaultsMap = new Map(defaults.map((d) => [d.controlLevelCode, d]));
  const clean = validateAndSanitizeLibraryInput(params.input, defaultsMap);

  const inserted = await executeSql<LibraryDbRow>(
    `
    INSERT INTO control_action_library (
      category, agent_key, factor_key, factor_name, title, description,
      control_level_code, suggested_scope_type, er_reduction, hr_reduction,
      feasibility, speed, relative_cost, reference_chapter, reference_chunk_id,
      status, updated_by_role, created_at, updated_at
    )
    VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10,
      $11, $12, $13, $14, $15,
      $16, $17, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    RETURNING *;
    `,
    [
      clean.category,
      clean.agentKey,
      clean.factorKey,
      clean.factorName,
      clean.title,
      clean.description,
      clean.controlLevelCode,
      clean.suggestedScopeType,
      clean.erReduction,
      clean.hrReduction,
      clean.feasibility,
      clean.speed,
      clean.relativeCost,
      clean.referenceChapter,
      clean.referenceChunkId,
      clean.status,
      params.actorRole,
    ]
  );

  const item = mapLibraryRow(inserted[0]);
  await recordAuditLog({
    entity: 'control_action_library',
    entityId: String(item.id),
    action: 'create',
    actorRole: params.actorRole,
    afterJson: item as unknown as Record<string, unknown>,
    origin: 'human',
  });
  await checkpointDatabase();
  return item;
}

export async function updateControlActionLibraryItem(params: {
  id: number;
  updates: Partial<ControlActionLibraryInput>;
  actorRole: string;
}): Promise<ControlActionLibraryItem> {
  await ensureReady();
  requireAllowedEditorRole(params.actorRole);

  const existingRows = await executeSql<LibraryDbRow>(
    `SELECT * FROM control_action_library WHERE id = $1;`,
    [params.id]
  );
  if (existingRows.length === 0) {
    throw new CorrectiveActionWorkflowError('ردیف کتابخانه مورد نظر یافت نشد.', 404);
  }
  const before = mapLibraryRow(existingRows[0]);
  const defaults = await listControlLevelReductionDefaults();
  const defaultsMap = new Map(defaults.map((d) => [d.controlLevelCode, d]));

  const clean = validateAndSanitizeLibraryInput(
    {
      category: params.updates.category ?? before.category,
      agentKey:
        params.updates.agentKey !== undefined ? params.updates.agentKey : before.agentKey,
      factorKey:
        params.updates.factorKey !== undefined ? params.updates.factorKey : before.factorKey,
      factorName:
        params.updates.factorName !== undefined ? params.updates.factorName : before.factorName,
      title: params.updates.title ?? before.title,
      description: params.updates.description ?? before.description,
      controlLevelCode: params.updates.controlLevelCode ?? before.controlLevelCode,
      suggestedScopeType: params.updates.suggestedScopeType ?? before.suggestedScopeType,
      erReduction: params.updates.erReduction ?? before.erReduction,
      hrReduction: params.updates.hrReduction ?? before.hrReduction,
      feasibility: params.updates.feasibility ?? before.feasibility,
      speed: params.updates.speed ?? before.speed,
      relativeCost: params.updates.relativeCost ?? before.relativeCost,
      referenceChapter:
        params.updates.referenceChapter !== undefined
          ? params.updates.referenceChapter
          : before.referenceChapter,
      referenceChunkId:
        params.updates.referenceChunkId !== undefined
          ? params.updates.referenceChunkId
          : before.referenceChunkId,
      status: params.updates.status ?? before.status,
    },
    defaultsMap
  );

  const updated = await executeSql<LibraryDbRow>(
    `
    UPDATE control_action_library
    SET category = $2,
        agent_key = $3,
        factor_key = $4,
        factor_name = $5,
        title = $6,
        description = $7,
        control_level_code = $8,
        suggested_scope_type = $9,
        er_reduction = $10,
        hr_reduction = $11,
        feasibility = $12,
        speed = $13,
        relative_cost = $14,
        reference_chapter = $15,
        reference_chunk_id = $16,
        status = $17,
        updated_by_role = $18,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *;
    `,
    [
      params.id,
      clean.category,
      clean.agentKey,
      clean.factorKey,
      clean.factorName,
      clean.title,
      clean.description,
      clean.controlLevelCode,
      clean.suggestedScopeType,
      clean.erReduction,
      clean.hrReduction,
      clean.feasibility,
      clean.speed,
      clean.relativeCost,
      clean.referenceChapter,
      clean.referenceChunkId,
      clean.status,
      params.actorRole,
    ]
  );

  const after = mapLibraryRow(updated[0]);
  await recordAuditLog({
    entity: 'control_action_library',
    entityId: String(params.id),
    action: 'update',
    actorRole: params.actorRole,
    beforeJson: before as unknown as Record<string, unknown>,
    afterJson: after as unknown as Record<string, unknown>,
    origin: 'human',
  });
  await checkpointDatabase();
  return after;
}

export async function toggleControlActionLibraryStatus(params: {
  id: number;
  status: ControlActionLibraryStatus;
  actorRole: string;
}): Promise<ControlActionLibraryItem> {
  return updateControlActionLibraryItem({
    id: params.id,
    updates: { status: normalizeLibraryStatus(params.status) },
    actorRole: params.actorRole,
  });
}

export async function importControlActionLibraryJson(params: {
  items?: unknown;
  payload?: unknown;
  actorRole: string;
}): Promise<{
  inserted: number;
  updated: number;
  agentsUpserted: number;
  aliasesSynced: number;
  legacyDeactivated: number;
  items: ControlActionLibraryItem[];
}> {
  await ensureReady();
  requireAllowedEditorRole(params.actorRole);

  const rawSource = params.payload !== undefined ? params.payload : params.items;
  const wrappedStructured =
    rawSource &&
    typeof rawSource === 'object' &&
    !Array.isArray(rawSource) &&
    Array.isArray((rawSource as Record<string, unknown>).agents) &&
    Array.isArray((rawSource as Record<string, unknown>).actions)
      ? (rawSource as { agents: unknown[]; actions: unknown[] })
      : null;

  const defaults = await listControlLevelReductionDefaults();
  const defaultsMap = new Map(defaults.map((d) => [d.controlLevelCode, d]));

  if (wrappedStructured) {
    if (wrappedStructured.agents.length === 0 || wrappedStructured.actions.length === 0) {
      throw new CorrectiveActionWorkflowError(
        'فایل ساختاریافته باید دارای آرایه‌های غیرخالی agents و actions باشد.',
        400
      );
    }
    if (wrappedStructured.actions.length > 2000) {
      throw new CorrectiveActionWorkflowError('حداکثر ۲۰۰۰ ردیف اقدام در هر ورود گروهی مجاز است.', 400);
    }

    const parsedAgents = wrappedStructured.agents.map((raw, idx) => {
      if (!raw || typeof raw !== 'object') {
        throw new CorrectiveActionWorkflowError(`عامل شماره ${idx + 1} معتبر نیست.`, 400);
      }
      const obj = raw as Record<string, unknown>;
      const key = typeof obj.key === 'string' ? obj.key.trim() : '';
      const category = normalizeCategory(obj.category);
      const canonicalName =
        typeof (obj.canonical_name ?? obj.canonicalName) === 'string'
          ? String(obj.canonical_name ?? obj.canonicalName).trim()
          : '';
      if (!key || !category || !canonicalName) {
        throw new CorrectiveActionWorkflowError(
          `عامل شماره ${idx + 1} باید دارای key، category و canonical_name معتبر باشد.`,
          400
        );
      }
      const rawAliases = Array.isArray(obj.aliases) ? obj.aliases : [];
      const seenRaw = new Set<string>();
      const aliases: Array<{ raw: string; norm: string }> = [];
      for (const al of rawAliases) {
        if (typeof al !== 'string') continue;
        const aliasRaw = al.trim();
        const aliasNorm = normalizeLibraryAgentName(aliasRaw);
        if (!aliasRaw || !aliasNorm || seenRaw.has(aliasRaw)) continue;
        seenRaw.add(aliasRaw);
        aliases.push({ raw: aliasRaw, norm: aliasNorm });
      }
      return { key, category, canonicalName, aliases };
    });

    const agentByKey = new Map(parsedAgents.map((a) => [a.key, a]));

    const sanitizedActions = wrappedStructured.actions.map((raw, idx) => {
      if (!raw || typeof raw !== 'object') {
        throw new CorrectiveActionWorkflowError(`اقدام شماره ${idx + 1} معتبر نیست.`, 400);
      }
      const obj = raw as Record<string, unknown>;
      const agentKey =
        typeof (obj.agent_key ?? obj.agentKey) === 'string'
          ? String(obj.agent_key ?? obj.agentKey).trim()
          : '';
      const agent = agentByKey.get(agentKey);
      if (!agent) {
        throw new CorrectiveActionWorkflowError(
          `اقدام شماره ${idx + 1}: عامل با کلید «${agentKey}» در فهرست agents یافت نشد.`,
          400
        );
      }
      try {
        return validateAndSanitizeLibraryInput(
          {
            category: agent.category,
            agentKey: agent.key,
            factorKey: agent.key,
            factorName: agent.canonicalName,
            title: obj.title as string,
            description: obj.description as string,
            controlLevelCode: (obj.controlLevelCode ?? obj.control_level_code) as ControlHierarchyCode,
            suggestedScopeType: (obj.suggestedScopeType ??
              obj.suggested_scope_type ??
              'job') as CorrectiveActionScopeType,
            erReduction: (obj.erReduction ?? obj.er_reduction) as number | undefined,
            hrReduction: (obj.hrReduction ?? obj.hr_reduction) as number | undefined,
            feasibility: obj.feasibility as number | undefined,
            speed: obj.speed as number | undefined,
            relativeCost: (obj.relativeCost ?? obj.relative_cost) as number | undefined,
            referenceChapter: (obj.referenceChapter ?? obj.reference_chapter) as number | null | undefined,
            referenceChunkId: (obj.referenceChunkId ?? obj.reference_chunk_id) as number | null | undefined,
            status: (obj.status as ControlActionLibraryStatus | undefined) ?? 'active',
          },
          defaultsMap
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'خطای اعتبارسنجی';
        throw new CorrectiveActionWorkflowError(`اقدام شماره ${idx + 1}: ${msg}`, 400);
      }
    });

    let agentsUpserted = 0;
    let aliasesSynced = 0;
    let legacyDeactivated = 0;
    let insertedCount = 0;
    let updatedCount = 0;
    const savedItems: ControlActionLibraryItem[] = [];

    await withDbTransaction(async (run) => {
      for (const ag of parsedAgents) {
        await run(
          `
          INSERT INTO control_action_agent (key, category, canonical_name, created_at, updated_at)
          VALUES ($1, $2, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON CONFLICT (key) DO UPDATE SET
            category = EXCLUDED.category,
            canonical_name = EXCLUDED.canonical_name,
            updated_at = CURRENT_TIMESTAMP;
          `,
          [ag.key, ag.category, ag.canonicalName]
        );
        agentsUpserted++;

        await run(`DELETE FROM control_action_alias WHERE agent_key = $1;`, [ag.key]);
        for (const al of ag.aliases) {
          await run(
            `
            INSERT INTO control_action_alias (alias_raw, alias_norm, agent_key)
            VALUES ($1, $2, $3)
            ON CONFLICT (agent_key, alias_raw) DO UPDATE SET
              alias_norm = EXCLUDED.alias_norm;
            `,
            [al.raw, al.norm, ag.key]
          );
          aliasesSynced++;
        }
      }

      // Deactivate legacy unlinked seed actions without deleting historical records
      const deactivatedRows = await run<{ id: number }>(
        `
        UPDATE control_action_library
        SET status = 'inactive',
            updated_by_role = $1,
            updated_at = CURRENT_TIMESTAMP
        WHERE agent_key IS NULL
          AND status = 'active'
        RETURNING id;
        `,
        [params.actorRole]
      );
      legacyDeactivated = deactivatedRows.length;

      for (const clean of sanitizedActions) {
        const existing = await run<LibraryDbRow>(
          `
          SELECT *
          FROM control_action_library
          WHERE agent_key = $1
            AND LOWER(TRIM(title)) = LOWER(TRIM($2))
          LIMIT 1;
          `,
          [clean.agentKey, clean.title]
        );

        if (existing.length > 0) {
          const upd = await run<LibraryDbRow>(
            `
            UPDATE control_action_library
            SET category = $2,
                factor_key = $3,
                factor_name = $4,
                title = $5,
                description = $6,
                control_level_code = $7,
                suggested_scope_type = $8,
                er_reduction = $9,
                hr_reduction = $10,
                feasibility = $11,
                speed = $12,
                relative_cost = $13,
                reference_chapter = $14,
                reference_chunk_id = $15,
                status = $16,
                updated_by_role = $17,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            RETURNING *;
            `,
            [
              existing[0].id,
              clean.category,
              clean.factorKey,
              clean.factorName,
              clean.title,
              clean.description,
              clean.controlLevelCode,
              clean.suggestedScopeType,
              clean.erReduction,
              clean.hrReduction,
              clean.feasibility,
              clean.speed,
              clean.relativeCost,
              clean.referenceChapter,
              clean.referenceChunkId,
              clean.status,
              params.actorRole,
            ]
          );
          updatedCount++;
          savedItems.push(mapLibraryRow(upd[0]));
        } else {
          const ins = await run<LibraryDbRow>(
            `
            INSERT INTO control_action_library (
              category, agent_key, factor_key, factor_name, title, description,
              control_level_code, suggested_scope_type, er_reduction, hr_reduction,
              feasibility, speed, relative_cost, reference_chapter, reference_chunk_id,
              status, updated_by_role, created_at, updated_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6,
              $7, $8, $9, $10,
              $11, $12, $13, $14, $15,
              $16, $17, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            )
            RETURNING *;
            `,
            [
              clean.category,
              clean.agentKey,
              clean.factorKey,
              clean.factorName,
              clean.title,
              clean.description,
              clean.controlLevelCode,
              clean.suggestedScopeType,
              clean.erReduction,
              clean.hrReduction,
              clean.feasibility,
              clean.speed,
              clean.relativeCost,
              clean.referenceChapter,
              clean.referenceChunkId,
              clean.status,
              params.actorRole,
            ]
          );
          insertedCount++;
          savedItems.push(mapLibraryRow(ins[0]));
        }
      }
    });

    await recordAuditLog({
      entity: 'control_action_library',
      entityId: 'bulk_import_structured',
      action: 'bulk_import',
      actorRole: params.actorRole,
      afterJson: {
        agentsUpserted,
        aliasesSynced,
        legacyDeactivated,
        inserted: insertedCount,
        updated: updatedCount,
        total: sanitizedActions.length,
      },
      origin: 'human',
    });
    await checkpointDatabase();

    return {
      inserted: insertedCount,
      updated: updatedCount,
      agentsUpserted,
      aliasesSynced,
      legacyDeactivated,
      items: savedItems,
    };
  }

  // Legacy flat-array import mode ([...] or { items: [...] })
  const flatItems = Array.isArray(rawSource)
    ? rawSource
    : rawSource && typeof rawSource === 'object' && Array.isArray((rawSource as { items?: unknown[] }).items)
    ? (rawSource as { items: unknown[] }).items
    : null;

  if (!flatItems || flatItems.length === 0) {
    throw new CorrectiveActionWorkflowError('آرایه یا ساختار JSON کتابخانه خالی یا نامعتبر است.', 400);
  }
  if (flatItems.length > 500) {
    throw new CorrectiveActionWorkflowError('حداکثر ۵۰۰ ردیف در هر ورود گروهی مجاز است.', 400);
  }

  const sanitizedItems = flatItems.map((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      throw new CorrectiveActionWorkflowError(`ردیف شماره ${idx + 1} در فایل JSON معتبر نیست.`, 400);
    }
    const obj = raw as Record<string, unknown>;
    try {
      return validateAndSanitizeLibraryInput(
        {
          category: obj.category as FiveHazardCategory,
          agentKey: (obj.agentKey ?? obj.agent_key ?? null) as string | null,
          factorKey: (obj.factorKey ?? obj.factor_key ?? null) as string | null,
          factorName: (obj.factorName ?? obj.factor_name ?? null) as string | null,
          title: obj.title as string,
          description: obj.description as string,
          controlLevelCode: (obj.controlLevelCode ?? obj.control_level_code) as ControlHierarchyCode,
          suggestedScopeType: (obj.suggestedScopeType ??
            obj.suggested_scope_type ??
            'job') as CorrectiveActionScopeType,
          erReduction: (obj.erReduction ?? obj.er_reduction) as number | undefined,
          hrReduction: (obj.hrReduction ?? obj.hr_reduction) as number | undefined,
          feasibility: obj.feasibility as number | undefined,
          speed: obj.speed as number | undefined,
          relativeCost: (obj.relativeCost ?? obj.relative_cost) as number | undefined,
          referenceChapter: (obj.referenceChapter ?? obj.reference_chapter) as number | null | undefined,
          referenceChunkId: (obj.referenceChunkId ?? obj.reference_chunk_id) as number | null | undefined,
          status: obj.status as ControlActionLibraryStatus | undefined,
        },
        defaultsMap
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطای اعتبارسنجی';
      throw new CorrectiveActionWorkflowError(`ردیف ${idx + 1}: ${msg}`, 400);
    }
  });

  let insertedCount = 0;
  let updatedCount = 0;
  const savedItems: ControlActionLibraryItem[] = [];

  await withDbTransaction(async (run) => {
    for (const clean of sanitizedItems) {
      const existing = clean.agentKey
        ? await run<LibraryDbRow>(
            `
            SELECT *
            FROM control_action_library
            WHERE agent_key = $1
              AND LOWER(TRIM(title)) = LOWER(TRIM($2))
            LIMIT 1;
            `,
            [clean.agentKey, clean.title]
          )
        : await run<LibraryDbRow>(
            `
            SELECT *
            FROM control_action_library
            WHERE agent_key IS NULL
              AND category = $1
              AND COALESCE(factor_name, '') = COALESCE($2, '')
              AND LOWER(TRIM(title)) = LOWER(TRIM($3))
            LIMIT 1;
            `,
            [clean.category, clean.factorName, clean.title]
          );

      if (existing.length > 0) {
        const upd = await run<LibraryDbRow>(
          `
          UPDATE control_action_library
          SET factor_key = $2,
              description = $3,
              control_level_code = $4,
              suggested_scope_type = $5,
              er_reduction = $6,
              hr_reduction = $7,
              feasibility = $8,
              speed = $9,
              relative_cost = $10,
              reference_chapter = $11,
              reference_chunk_id = $12,
              status = $13,
              updated_by_role = $14,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
          RETURNING *;
          `,
          [
            existing[0].id,
            clean.factorKey,
            clean.description,
            clean.controlLevelCode,
            clean.suggestedScopeType,
            clean.erReduction,
            clean.hrReduction,
            clean.feasibility,
            clean.speed,
            clean.relativeCost,
            clean.referenceChapter,
            clean.referenceChunkId,
            clean.status,
            params.actorRole,
          ]
        );
        updatedCount++;
        savedItems.push(mapLibraryRow(upd[0]));
      } else {
        const ins = await run<LibraryDbRow>(
          `
          INSERT INTO control_action_library (
            category, agent_key, factor_key, factor_name, title, description,
            control_level_code, suggested_scope_type, er_reduction, hr_reduction,
            feasibility, speed, relative_cost, reference_chapter, reference_chunk_id,
            status, updated_by_role, created_at, updated_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10,
            $11, $12, $13, $14, $15,
            $16, $17, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
          )
          RETURNING *;
          `,
          [
            clean.category,
            clean.agentKey,
            clean.factorKey,
            clean.factorName,
            clean.title,
            clean.description,
            clean.controlLevelCode,
            clean.suggestedScopeType,
            clean.erReduction,
            clean.hrReduction,
            clean.feasibility,
            clean.speed,
            clean.relativeCost,
            clean.referenceChapter,
            clean.referenceChunkId,
            clean.status,
            params.actorRole,
          ]
        );
        insertedCount++;
        savedItems.push(mapLibraryRow(ins[0]));
      }
    }
  });

  await recordAuditLog({
    entity: 'control_action_library',
    entityId: 'bulk_import',
    action: 'bulk_import',
    actorRole: params.actorRole,
    afterJson: {
      inserted: insertedCount,
      updated: updatedCount,
      total: sanitizedItems.length,
    },
    origin: 'human',
  });
  await checkpointDatabase();

  return {
    inserted: insertedCount,
    updated: updatedCount,
    agentsUpserted: 0,
    aliasesSynced: 0,
    legacyDeactivated: 0,
    items: savedItems,
  };
}

// =========================================================================
// AGENT / ALIAS RESOLUTION & OFFLINE SUGGESTION GENERATION
// =========================================================================

export interface AgentResolutionResult {
  agentKey: string;
  canonicalName: string;
  agentCategory: FiveHazardCategory;
  matchMode: 'exact_alias' | 'inclusion_alias' | 'category_generic';
  matchedAlias: string | null;
}

export function resolveAgentFromLists(
  factorName: string,
  rowCategory: FiveHazardCategory,
  agents: ReadonlyArray<{ key: string; category: string; canonical_name: string }>,
  aliases: ReadonlyArray<{ alias_raw: string; alias_norm: string; agent_key: string }>
): AgentResolutionResult | null {
  if (agents.length === 0) return null;

  const agentByKey = new Map(
    agents.map((a) => [
      a.key,
      {
        key: a.key,
        category: (normalizeCategory(a.category) ?? rowCategory) as FiveHazardCategory,
        canonicalName: a.canonical_name,
      },
    ])
  );

  const normInput = normalizeLibraryAgentName(factorName);

  // 1. Exact alias_norm match (category-independent)
  if (normInput) {
    const exactMatch = aliases.find((a) => a.alias_norm === normInput);
    if (exactMatch) {
      const ag = agentByKey.get(exactMatch.agent_key);
      if (ag) {
        return {
          agentKey: ag.key,
          canonicalName: ag.canonicalName,
          agentCategory: ag.category,
          matchMode: 'exact_alias',
          matchedAlias: exactMatch.alias_raw,
        };
      }
    }
  }

  // 2. Substring inclusion match ONLY for normalized input >= 4 chars, preferring longest alias_norm
  if (normInput.length >= 4) {
    const inclusionHits = aliases.filter(
      (a) =>
        a.alias_norm.length >= 4 &&
        (normInput.includes(a.alias_norm) || a.alias_norm.includes(normInput))
    );
    if (inclusionHits.length > 0) {
      inclusionHits.sort((a, b) => {
        if (b.alias_norm.length !== a.alias_norm.length) {
          return b.alias_norm.length - a.alias_norm.length;
        }
        const aContains = normInput.includes(a.alias_norm) ? 0 : 1;
        const bContains = normInput.includes(b.alias_norm) ? 0 : 1;
        if (aContains !== bContains) return aContains - bContains;
        return a.agent_key.localeCompare(b.agent_key);
      });
      const best = inclusionHits[0];
      const ag = agentByKey.get(best.agent_key);
      if (ag) {
        return {
          agentKey: ag.key,
          canonicalName: ag.canonicalName,
          agentCategory: ag.category,
          matchMode: 'inclusion_alias',
          matchedAlias: best.alias_raw,
        };
      }
    }
  }

  // 3. Generic fallback for the risk row's category
  const fallbackKey = GENERIC_AGENT_KEY_BY_CATEGORY[rowCategory] || 'chem_gen';
  const fallbackAgent = agentByKey.get(fallbackKey);
  if (fallbackAgent) {
    return {
      agentKey: fallbackAgent.key,
      canonicalName: fallbackAgent.canonicalName,
      agentCategory: fallbackAgent.category,
      matchMode: 'category_generic',
      matchedAlias: null,
    };
  }

  return null;
}

export async function resolveAgentForRiskFactor(
  factorName: string,
  rowCategory: FiveHazardCategory
): Promise<AgentResolutionResult | null> {
  await ensureReady();
  const [agents, aliases] = await Promise.all([
    executeSql<{ key: string; category: string; canonical_name: string }>(
      `SELECT key, category, canonical_name FROM control_action_agent ORDER BY key ASC;`
    ),
    executeSql<{ alias_raw: string; alias_norm: string; agent_key: string }>(
      `SELECT alias_raw, alias_norm, agent_key FROM control_action_alias ORDER BY id ASC;`
    ),
  ]);
  return resolveAgentFromLists(factorName, rowCategory, agents, aliases);
}

/**
 * Pure RAG query builder for local FTS/BM25 `book_chunks` retrieval.
 */
export function buildRagQueryForRisk(ctx: {
  factorName: string;
  category: FiveHazardCategory;
  hazardCode?: string | null;
  consequence?: string | null;
}): string {
  const catLabel = CATEGORY_LABEL_FA[ctx.category] || 'بهداشت حرفه‌ای';
  const rawName = ctx.factorName.trim();
  const normLower = rawName.toLowerCase();
  const parts = [rawName, catLabel];

  if (/h2so4|sulfuric/.test(normLower)) parts.push('اسید سولفوریک');
  else if (/benzene/.test(normLower)) parts.push('بنزن');
  else if (/ammonia|nh3/.test(normLower)) parts.push('آمونیاک');
  else if (/noise|دسی/.test(normLower) || rawName === 'صدا') parts.push('صدا تراز فشار صوت شنوایی');
  else if (/wbgt|حرارت|گرما/.test(normLower)) parts.push('استرس حرارتی WBGT');
  else if (/niosh|حمل بار/.test(normLower)) parts.push('ارگونومی حمل بار NIOSH');

  if (ctx.hazardCode) parts.push(ctx.hazardCode);
  return parts.filter(Boolean).join(' ').slice(0, 220);
}

/**
 * Matches curated actions from `control_action_library`:
 * 1) Uses `control_action_agent` + `control_action_alias` (exact -> inclusion >=4 -> category generic),
 *    independent of the risk row's recorded category.
 * 2) Falls back to legacy flat matching only when no agent definitions exist yet.
 */
export async function matchLibraryCandidatesForRisk(
  ctx: RiskSuggestionInputContext
): Promise<ActionSuggestionCandidate[]> {
  const resolved = await resolveAgentForRiskFactor(
    ctx.factorName || ctx.factorKey || '',
    ctx.category
  );

  let selectedRows: LibraryDbRow[] = [];
  let isSpecificMatch = false;

  if (resolved) {
    selectedRows = await executeSql<LibraryDbRow>(
      `
      SELECT l.*, a.canonical_name AS agent_canonical_name
      FROM control_action_library l
      LEFT JOIN control_action_agent a ON a.key = l.agent_key
      WHERE l.status = 'active'
        AND l.agent_key = $1
      ORDER BY l.er_reduction DESC, l.hr_reduction DESC, l.id ASC;
      `,
      [resolved.agentKey]
    );
    isSpecificMatch = resolved.matchMode !== 'category_generic';

    // If matched agent has no active actions at all, fall back to category generic active rows
    if (selectedRows.length === 0 && resolved.matchMode !== 'category_generic') {
      const genericKey = GENERIC_AGENT_KEY_BY_CATEGORY[ctx.category] || 'chem_gen';
      selectedRows = await executeSql<LibraryDbRow>(
        `
        SELECT l.*, a.canonical_name AS agent_canonical_name
        FROM control_action_library l
        LEFT JOIN control_action_agent a ON a.key = l.agent_key
        WHERE l.status = 'active'
          AND l.agent_key = $1
        ORDER BY l.er_reduction DESC, l.hr_reduction DESC, l.id ASC;
        `,
        [genericKey]
      );
      isSpecificMatch = false;
    }
  } else {
    // Legacy flat mode fallback (when control_action_agent is empty)
    const rows = await executeSql<LibraryDbRow>(
      `
      SELECT *
      FROM control_action_library
      WHERE status = 'active'
        AND category = $1
      ORDER BY factor_name NULLS LAST, er_reduction DESC, hr_reduction DESC, id ASC;
      `,
      [ctx.category]
    );

    if (rows.length === 0) return [];

    const targetFullKey = normalizeTextKey(ctx.factorKey || '');
    const targetShortKey = normalizeTextKey(
      ctx.factorKey.includes('::') ? ctx.factorKey.split('::').slice(1).join('::') : ctx.factorKey
    );
    const targetFactorName = normalizeTextKey(ctx.factorName || '');

    const isFactorSpecificMatch = (row: LibraryDbRow): boolean => {
      const rKey = normalizeTextKey(row.factor_key || '');
      const rShortKey = normalizeTextKey(
        (row.factor_key || '').includes('::')
          ? (row.factor_key || '').split('::').slice(1).join('::')
          : row.factor_key || ''
      );
      const rName = normalizeTextKey(row.factor_name || '');

      if (!rKey && !rName) return false;

      if (rKey && (rKey === targetFullKey || (rShortKey && rShortKey === targetShortKey))) {
        return true;
      }
      if (rName && targetFactorName) {
        if (rName === targetFactorName) return true;
        if (
          (rName.length >= 3 && targetFactorName.includes(rName)) ||
          (targetFactorName.length >= 3 && rName.includes(targetFactorName))
        ) {
          return true;
        }
      }
      return false;
    };

    const specificRows = rows.filter(isFactorSpecificMatch);
    const genericRows = rows.filter((r) => !r.factor_key && !r.factor_name);
    selectedRows = specificRows.length > 0 ? specificRows : genericRows;
    isSpecificMatch = specificRows.length > 0;
  }

  if (selectedRows.length === 0) return [];

  // Verify any explicit reference_chunk_id against non-archived book_chunks
  const chunkIds = selectedRows
    .map((r) => r.reference_chunk_id)
    .filter((id): id is number => id !== null && id > 0);
  const verifiedChunkMap = new Map<number, number>();
  if (chunkIds.length > 0) {
    const chunkRows = await executeSql<{ id: number; chapter_number: number }>(
      `SELECT id, chapter_number FROM book_chunks WHERE id = ANY($1::int[]) AND NOT is_archived;`,
      [chunkIds]
    );
    for (const cr of chunkRows) {
      verifiedChunkMap.set(Number(cr.id), Number(cr.chapter_number));
    }
  }

  return selectedRows.map((r) => {
    const mapped = mapLibraryRow(r);
    const hasVerifiedChunk =
      mapped.referenceChunkId !== null && verifiedChunkMap.has(mapped.referenceChunkId);
    const chapterNumber = hasVerifiedChunk
      ? verifiedChunkMap.get(mapped.referenceChunkId!)!
      : mapped.referenceChapter;

    const agentLabel = resolved?.canonicalName || mapped.factorName || ctx.factorName;
    const rationale = isSpecificMatch
      ? `پیشنهاد استاندارد از کتابخانه‌ی اقدامات برای «${agentLabel}»${
          resolved?.matchedAlias && resolved.matchedAlias !== ctx.factorName
            ? ` (تطبیق با عنوان «${resolved.matchedAlias}»)`
            : ''
        }${chapterNumber ? ` (ارجاع به فصل ${chapterNumber.toLocaleString('fa-IR')})` : ''}.`
      : `پیشنهاد عمومی دسته «${CATEGORY_LABEL_FA[ctx.category]}» از کتابخانه‌ی اقدامات (در نبود عامل اختصاصی برای «${ctx.factorName}»).`;

    return {
      id: `lib-${mapped.id}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title: mapped.title,
      description: mapped.description,
      controlLevelCode: mapped.controlLevelCode,
      controlLevelLabelFa: mapped.controlLevelLabelFa,
      suggestedScopeType: mapped.suggestedScopeType,
      sourceType: 'library',
      sourceLabelFa: SOURCE_LABEL_FA.library,
      chunkId: hasVerifiedChunk ? mapped.referenceChunkId : null,
      chapterNumber: chapterNumber ?? null,
      referenceStatus: hasVerifiedChunk ? 'verified' : 'not_applicable',
      erReduction: mapped.erReduction,
      hrReduction: mapped.hrReduction,
      feasibility: mapped.feasibility,
      speed: mapped.speed,
      relativeCost: mapped.relativeCost,
      coverageCount: ctx.coverageCount,
      rationale,
      ruleWarnings: [],
      forbiddenByRules: false,
    };
  });
}

/**
 * Deterministic rule-based candidate builder using active rules & factor properties.
 */
export function buildRuleBasedSuggestionsForRisk(
  ctx: RiskSuggestionInputContext,
  carcinogenKeywords: ReadonlyArray<string> = []
): ActionSuggestionCandidate[] {
  const out: ActionSuggestionCandidate[] = [];
  const effectiveRisk = Math.max(
    Number(ctx.initialScore) || 0,
    Number(ctx.initialLevelRank) || 1
  );
  const searchStr = `${ctx.factorName} ${ctx.factorKey} ${ctx.consequence || ''}`.toLowerCase();
  const hUpper = (ctx.hazardCode || '').toUpperCase();
  const isCarcinogen =
    hUpper.includes('H350') ||
    hUpper.includes('H340') ||
    carcinogenKeywords.some((kw) => kw && searchStr.includes(kw.toLowerCase()));
  const aboveOel = isAboveOel(ctx.measuredValue, ctx.oel);
  const isNoise =
    ctx.category === 'physical' &&
    (/صدا|تراز فشار صوت|noise|db/i.test(ctx.factorName) || ctx.factorKey.toLowerCase().includes('noise'));
  const measuredNum =
    ctx.measuredValue !== null && Number.isFinite(ctx.measuredValue) ? ctx.measuredValue : null;

  if (isCarcinogen) {
    out.push({
      id: `rule-carc-${ctx.factorResultId ?? 'group'}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title: `جایگزینی یا محصورسازی کامل منبع انتشار ${ctx.factorName}`,
      description: `مطابق الزام کنترل در منبع عوامل سرطان‌زا (R-CARC-01)، طراحی و اجرای سیستم بسته، جایگزینی ماده با ترکیب کم‌خطرتر یا نصب تهویه موضعی (LEV) در نقطه‌ی انتشار ${ctx.factorName}.`,
      controlLevelCode: 'substitute',
      controlLevelLabelFa: getControlLevelLabelFa('substitute'),
      suggestedScopeType: ctx.defaultScopeType,
      sourceType: 'rule',
      sourceLabelFa: SOURCE_LABEL_FA.rule,
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: 3,
      hrReduction: 2,
      feasibility: 2,
      speed: 2,
      relativeCost: 4,
      coverageCount: ctx.coverageCount,
      rationale: 'قاعده R-CARC-01 کنترل در منبع (حذف، جایگزینی یا مهندسی) را برای مواد سرطان‌زا الزامی می‌کند.',
      ruleWarnings: [],
      forbiddenByRules: false,
    });
  }

  if (effectiveRisk >= 4) {
    const title =
      ctx.category === 'chemical'
        ? `نصب یا ارتقای تهویه موضعی و آب‌بندی اتصالات برای کنترل ${ctx.factorName}`
        : ctx.category === 'ergonomic'
        ? `بازطراحی مهندسی ایستگاه کار و بکارگیری تجهیزات کمکی مکانیکی برای ${ctx.factorName}`
        : isNoise
        ? `نصب حفاظ آکوستیک و میراگر در منبع صوت برای کاهش ${ctx.factorName}`
        : `اجرای کنترل مهندسی در منبع برای کاهش مواجهه با ${ctx.factorName}`;
    out.push({
      id: `rule-hier-${ctx.factorResultId ?? 'group'}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title,
      description: `با توجه به سطح ریسک بالا (${effectiveRisk})، اجرای اقدام مهندسی پایدار جهت قطع یا کاهش مسیر انتقال ${ctx.factorName} به زیر آستانه مجاز${aboveOel ? ' ظرف حداکثر ۳۰ روز (الزام R-LIM-02)' : ''}.`,
      controlLevelCode: 'engineering',
      controlLevelLabelFa: getControlLevelLabelFa('engineering'),
      suggestedScopeType: ctx.defaultScopeType,
      sourceType: 'rule',
      sourceLabelFa: SOURCE_LABEL_FA.rule,
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: 2,
      hrReduction: 1,
      feasibility: 3,
      speed: aboveOel ? 4 : 3,
      relativeCost: 3,
      coverageCount: ctx.coverageCount,
      rationale: 'قاعده R-HIER-01 ثبت دست‌کم یک کنترل مهندسی یا بالاتر را برای ریسک ۴ و ۵ الزامی می‌داند.',
      ruleWarnings: [],
      forbiddenByRules: false,
    });
  }

  if (isNoise && measuredNum !== null && measuredNum >= 85) {
    out.push({
      id: `rule-noise-${ctx.factorResultId ?? 'group'}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title: `اجرای برنامه حفاظت شنوایی و ادیومتری دوره‌ای برای ${ctx.factorName}`,
      description: `در تراز فشار صوت ${measuredNum} dBA (≥۸۵)، اجرای پایش شنوایی‌سنجی دوره‌ای در کنار تأمین گوشی حفاظتی استاندارد و علائم هشدار (همراه با اقدام مهندسی بالا).`,
      controlLevelCode: 'monitoring',
      controlLevelLabelFa: getControlLevelLabelFa('monitoring'),
      suggestedScopeType: ctx.defaultScopeType,
      sourceType: 'rule',
      sourceLabelFa: SOURCE_LABEL_FA.rule,
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: 1,
      hrReduction: 0,
      feasibility: 5,
      speed: 5,
      relativeCost: 1,
      coverageCount: ctx.coverageCount,
      rationale: 'قاعده R-NOISE-03 پایش شنوایی‌سنجی و حفاظت شنوایی را برای تراز ≥ ۸۵ dBA الزام می‌کند.',
      ruleWarnings: [],
      forbiddenByRules: false,
    });
  }

  if (ctx.category === 'ergonomic' && effectiveRisk >= 3) {
    out.push({
      id: `rule-ergo-${ctx.factorResultId ?? 'group'}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title: `اصلاح روش کار و تعدیل چرخش وظایف ارگونومیک (${ctx.factorName}) ظرف ۶۰ روز`,
      description: `اجرای برنامه مداخله‌ای ظرف ۶۰ روز شامل آموزش پوسچر صحیح، چرخش شغلی و بازطراحی ابزار دستی برای کاهش فشار اسکلتی-عضلانی ناشی از ${ctx.factorName}.`,
      controlLevelCode: effectiveRisk >= 4 ? 'engineering' : 'administrative',
      controlLevelLabelFa: getControlLevelLabelFa(
        effectiveRisk >= 4 ? 'engineering' : 'administrative'
      ),
      suggestedScopeType: ctx.defaultScopeType,
      sourceType: 'rule',
      sourceLabelFa: SOURCE_LABEL_FA.rule,
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: effectiveRisk >= 4 ? 2 : 1,
      hrReduction: effectiveRisk >= 4 ? 1 : 0,
      feasibility: 4,
      speed: 4,
      relativeCost: 2,
      coverageCount: ctx.coverageCount,
      rationale: 'قاعده R-ERGO-01 مهلت حداکثر ۶۰ روز را برای ریسک ارگونومی ۳ و بالاتر تعیین کرده است.',
      ruleWarnings: [],
      forbiddenByRules: false,
    });
  }

  if (out.length === 0) {
    const code: ControlHierarchyCode = effectiveRisk >= 3 ? 'administrative' : 'monitoring';
    out.push({
      id: `rule-base-${ctx.factorResultId ?? 'group'}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title:
        effectiveRisk >= 3
          ? `تدوین دستورالعمل اجرایی و کاهش زمان مواجهه با ${ctx.factorName}`
          : `پایش دوره‌ای و استمرار کنترل‌های فعلی ${ctx.factorName}`,
      description:
        effectiveRisk >= 3
          ? `برنامه‌ریزی کنترل مدیریتی شامل چرخش شغلی، بازنگری دستورالعمل ایمنی و پایش دوره‌ای جهت نگهداری ریسک ${ctx.factorName} در محدوده قابل قبول.`
          : `تداوم اندازه‌گیری‌های دوره‌ای و ثبت وضعیت عملکرد کنترل‌های موجود برای ${ctx.factorName}.`,
      controlLevelCode: code,
      controlLevelLabelFa: getControlLevelLabelFa(code),
      suggestedScopeType: ctx.defaultScopeType,
      sourceType: 'rule',
      sourceLabelFa: SOURCE_LABEL_FA.rule,
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: 1,
      hrReduction: 0,
      feasibility: 5,
      speed: 4,
      relativeCost: 1,
      coverageCount: ctx.coverageCount,
      rationale: 'پیشنهاد قاعده‌محور متناسب با سطح ریسک فعلی و سلسله‌مراتب کنترل.',
      ruleWarnings: [],
      forbiddenByRules: false,
    });
  }

  return out;
}

/**
 * Extracts action candidates recorded in job passport (exposure_activity_exposures / worksheet),
 * filling default er/hr/criteria from `control_level_reduction_defaults`.
 */
export function buildProfileCandidatesForRisk(
  ctx: RiskSuggestionInputContext,
  reductionDefaultsMap?: Map<ControlHierarchyCode, ControlLevelReductionDefaultItem>
): ActionSuggestionCandidate[] {
  const rawTexts: Array<{ text: string; originLabel: string }> = [];
  for (const pc of ctx.passportControls) {
    if (pc.requiredControls && pc.requiredControls.trim().length > 3) {
      rawTexts.push({
        text: pc.requiredControls.trim(),
        originLabel: `کنترل مورد نیاز ثبت‌شده در فعالیت «${pc.activityTitle}»`,
      });
    }
    if (pc.existingControls && pc.existingControls.trim().length > 3) {
      rawTexts.push({
        text: pc.existingControls.trim(),
        originLabel: `کنترل موجود ثبت‌شده در فعالیت «${pc.activityTitle}»`,
      });
    }
  }
  if (ctx.recommendedControls && ctx.recommendedControls.trim().length > 3) {
    rawTexts.push({
      text: ctx.recommendedControls.trim(),
      originLabel: 'کنترل توصیه‌شده در کاربرگ ارزیابی ریسک',
    });
  }

  const seen = new Set<string>();
  const out: ActionSuggestionCandidate[] = [];

  for (const item of rawTexts) {
    const clean = item.text.replace(/\s+/g, ' ').trim();
    const key = normalizeTextKey(clean);
    if (!key || seen.has(key) || clean === 'ندارد' || clean === 'ثبت نشده' || clean === '-') {
      continue;
    }
    seen.add(key);

    const code = normalizeControlLevelCode(null, clean);
    const levelDef =
      reductionDefaultsMap?.get(code) || BUILTIN_CONTROL_LEVEL_REDUCTIONS[code];
    out.push({
      id: `profile-${ctx.factorResultId ?? 'group'}-${out.length + 1}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title: clean.length > 85 ? `${clean.slice(0, 82)}...` : clean,
      description: `${clean} (${item.originLabel} برای عامل «${ctx.factorName}»).`,
      controlLevelCode: code,
      controlLevelLabelFa: getControlLevelLabelFa(code),
      suggestedScopeType: ctx.defaultScopeType,
      sourceType: 'profile',
      sourceLabelFa: SOURCE_LABEL_FA.profile,
      chunkId: null,
      chapterNumber: null,
      referenceStatus: 'not_applicable',
      erReduction: levelDef.erReduction,
      hrReduction: levelDef.hrReduction,
      feasibility: levelDef.feasibility,
      speed: levelDef.speed,
      relativeCost: levelDef.relativeCost,
      coverageCount: ctx.coverageCount,
      rationale: `${item.originLabel} در شناسنامه‌ی شغل.`,
      ruleWarnings: [],
      forbiddenByRules: false,
    });
    if (out.length >= 2) break;
  }

  return out;
}

/**
 * Pure validator & merger for offline candidates:
 * - Applies editable control-level defaults when candidate lacks explicit metrics
 * - Evaluates every candidate through Phase A `evaluateControlRulesForRiskRow` (e.g., PPE forbidden on risk >= 4)
 * - Deduplicates across Library, Rules, and Job Profile
 */
export function validateAndMergeSuggestions(params: {
  ctx: RiskSuggestionInputContext;
  libraryCandidates: ActionSuggestionCandidate[];
  ruleCandidates: ActionSuggestionCandidate[];
  profileCandidates: ActionSuggestionCandidate[];
  reductionDefaultsMap?: Map<ControlHierarchyCode, ControlLevelReductionDefaultItem>;
  activeRules: ReadonlyArray<ControlRuleRecord>;
  carcinogenKeywords?: ReadonlyArray<string>;
}): ActionSuggestionCandidate[] {
  const {
    ctx,
    libraryCandidates,
    ruleCandidates,
    profileCandidates,
    reductionDefaultsMap,
    activeRules,
    carcinogenKeywords = [],
  } = params;

  const merged: ActionSuggestionCandidate[] = [];
  const seenKeys = new Set<string>();

  const attachDefaultsAndRuleCheck = (
    cand: ActionSuggestionCandidate
  ): ActionSuggestionCandidate => {
    const levelDef =
      reductionDefaultsMap?.get(cand.controlLevelCode) ||
      BUILTIN_CONTROL_LEVEL_REDUCTIONS[cand.controlLevelCode];

    const normalizedCand: ActionSuggestionCandidate = {
      ...cand,
      erReduction: Number.isFinite(cand.erReduction) ? cand.erReduction : levelDef.erReduction,
      hrReduction: Number.isFinite(cand.hrReduction) ? cand.hrReduction : levelDef.hrReduction,
      feasibility: Number.isFinite(cand.feasibility) ? cand.feasibility : levelDef.feasibility,
      speed: Number.isFinite(cand.speed) ? cand.speed : levelDef.speed,
      relativeCost: Number.isFinite(cand.relativeCost) ? cand.relativeCost : levelDef.relativeCost,
    };

    const riskRowForRules: RiskRowForRules = {
      factorResultId: ctx.factorResultId ?? 0,
      category: ctx.category,
      factorKey: ctx.factorKey,
      factorName: ctx.factorName,
      measuredValue: ctx.measuredValue,
      measuredText: ctx.measuredText,
      oel: ctx.oel,
      unitOfMeasure: ctx.unitOfMeasure,
      initialScore: ctx.initialScore,
      initialLevelRank: ctx.initialLevelRank,
      hazardCode: ctx.hazardCode,
      consequence: ctx.consequence,
    };

    const simulatedAction = {
      id: `SIM-${normalizedCand.id}`,
      title: normalizedCand.title,
      description: normalizedCand.description,
      controlLevelCode: normalizedCand.controlLevelCode,
      statusCode: 'proposed' as const,
      dueDateAuto: new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString().slice(0, 10),
    };

    const violations = evaluateControlRulesForRiskRow({
      rules: activeRules,
      riskRow: riskRowForRules,
      actionsForRisk: [simulatedAction],
      carcinogenKeywordsFromAgents: carcinogenKeywords,
    });

    const ppeViolation = violations.find((v) => v.ruleCode === 'R-PPE-04');
    const ruleWarnings = violations.map((v) => `[${v.ruleCode}] ${v.messageFa}`);

    return {
      ...normalizedCand,
      ruleWarnings,
      forbiddenByRules: Boolean(ppeViolation),
    };
  };

  for (const cand of [...libraryCandidates, ...ruleCandidates, ...profileCandidates]) {
    const key = normalizeTextKey(cand.title);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push(attachDefaultsAndRuleCheck(cand));
  }

  merged.sort((a, b) => {
    if (a.forbiddenByRules !== b.forbiddenByRules) {
      return a.forbiddenByRules ? 1 : -1;
    }
    return 0;
  });

  return merged.slice(0, 8);
}

/**
 * Local PostgreSQL FTS/BM25 retrieval returning strictly the Top 3 matching book chunks
 * (no LLM or embedding calls; returns `[]` if threshold is not met -> UI renders «مرجع یافت نشد»).
 */
export async function retrieveBookChunksForSuggestion(ctx: {
  factorName: string;
  category: FiveHazardCategory;
  hazardCode?: string | null;
  consequence?: string | null;
}): Promise<{ ragQuery: string; chunks: BookTextSearchHit[] }> {
  const ragQuery = buildRagQueryForRisk(ctx);
  try {
    const regCheck = await executeSql<{ exists: boolean }>(
      `SELECT to_regclass('public.book_chunks') IS NOT NULL AS exists;`
    );
    if (!regCheck[0]?.exists) {
      return { ragQuery, chunks: [] };
    }

    const firstSearch = await searchBookChunksForRag({
      query: ragQuery,
      limit: 6,
      includeReferences: false,
    });

    const collected = new Map<number, BookTextSearchHit>();
    if (!firstSearch.belowThreshold) {
      for (const ch of firstSearch.chunks) {
        if (!collected.has(ch.id)) collected.set(ch.id, ch);
      }
    }

    if (collected.size < 3) {
      const secondaryQuery = `${ctx.factorName} ${CATEGORY_LABEL_FA[ctx.category] || ''}`.trim();
      const secondSearch = await searchBookChunksForRag({
        query: secondaryQuery,
        limit: 6,
        includeReferences: false,
      });
      if (!secondSearch.belowThreshold) {
        for (const ch of secondSearch.chunks) {
          if (!collected.has(ch.id)) collected.set(ch.id, ch);
        }
      }
    }

    const candidateIds = Array.from(collected.keys()).slice(0, 3);
    if (candidateIds.length === 0) {
      return { ragQuery, chunks: [] };
    }

    const verifiedRows = await executeSql<{ id: number }>(
      `SELECT id FROM book_chunks WHERE id = ANY($1::int[]) AND NOT is_archived;`,
      [candidateIds]
    );
    const validIdSet = new Set(verifiedRows.map((r) => Number(r.id)));
    const verifiedChunks = candidateIds
      .filter((id) => validIdSet.has(id))
      .map((id) => collected.get(id)!)
      .slice(0, 3);

    return { ragQuery, chunks: verifiedChunks };
  } catch (err) {
    console.warn('[Offline CorrectiveActions] Local book FTS lookup failed:', err);
    return { ragQuery, chunks: [] };
  }
}

function buildContextFromDetail(detail: RiskRowDetailResponse): RiskSuggestionInputContext {
  const rr = detail.riskRow;
  return {
    targetType: 'risk_row',
    factorResultId: rr.factorResultId,
    category: rr.category,
    factorKey: rr.factorKey,
    factorName: rr.factorName,
    jobTitle: rr.jobTitle,
    unitName: rr.unitName,
    complexName: rr.complexName,
    initialEr: rr.initialEr,
    initialHr: rr.initialHr,
    initialScore: rr.initialScore,
    initialLevelRank: rr.initialLevelRank,
    measuredValue: rr.measuredValue,
    measuredText: rr.measuredText,
    oel: rr.oel,
    unitOfMeasure: rr.unitOfMeasure,
    hazardCode: rr.hazardCode,
    consequence: rr.consequence,
    recommendedControls: rr.recommendedControls,
    existingControlsFromJob: rr.existingControlsFromJob,
    coverageCount: Math.max(1, rr.workerCount || 1),
    defaultScopeType: 'job',
    passportControls: detail.passportControls.map((p) => ({
      activityTitle: p.activityTitle,
      existingControls: p.existingControls,
      requiredControls: p.requiredControls,
    })),
  };
}

export function buildAgentGroupTargetKey(params: {
  factorName: string;
  category: string;
  filters?: AgentGroupFilterParams;
}): string {
  const payload = JSON.stringify({
    factorName: params.factorName.trim(),
    category: params.category || 'all',
    filters: {
      search: params.filters?.search || '',
      riskLevel: params.filters?.riskLevel || 'all',
      complexId: params.filters?.complexId || '',
      unitId: params.filters?.unitId || '',
      withoutActionOnly: Boolean(params.filters?.withoutActionOnly),
    },
  });
  const hash = crypto.createHash('sha1').update(payload).digest('hex').slice(0, 12);
  return `agent:${params.category || 'all'}:${hash}`;
}

async function loadCachedSuggestionsByTargetKey(
  targetKey: string,
  coverageCount: number
): Promise<{
  items: ActionSuggestionCandidate[];
  modelVersion: string | null;
  ragQuery: string;
  generatedAt: string;
} | null> {
  const rows = await executeSql<{
    id: number;
    run_id: string;
    target_type: string;
    factor_result_id: number | null;
    title: string;
    description: string;
    control_level_code: string;
    suggested_scope_type: string;
    source_type: string;
    chunk_id: number | null;
    chapter_number: number | null;
    reference_status: string;
    er_reduction: string | number;
    hr_reduction: string | number;
    feasibility: number;
    speed: number;
    relative_cost: number;
    rationale: string;
    rule_warnings_json: unknown;
    forbidden_by_rules: boolean;
    model_version: string | null;
    llm_status: string;
    rag_query: string | null;
    created_at: string;
  }>(
    `
    WITH latest_run AS (
      SELECT run_id
      FROM action_suggestion
      WHERE target_key = $1
        AND llm_status = 'offline'
        AND created_at > NOW() - INTERVAL '24 hours'
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    )
    SELECT s.*
    FROM action_suggestion s
    INNER JOIN latest_run lr ON lr.run_id = s.run_id
    WHERE s.target_key = $1
    ORDER BY s.forbidden_by_rules ASC, s.id ASC;
    `,
    [targetKey]
  );

  if (rows.length === 0) return null;

  const first = rows[0];
  const items: ActionSuggestionCandidate[] = rows.map((r) => {
    const levelCode = normalizeControlLevelCode(r.control_level_code, r.title);
    const sourceType: SuggestionSourceType =
      r.source_type === 'library' ||
      r.source_type === 'rule' ||
      r.source_type === 'profile'
        ? r.source_type
        : 'book';
    const refStatus =
      r.reference_status === 'verified' || r.reference_status === 'not_found'
        ? r.reference_status
        : 'not_applicable';
    return {
      id: Number(r.id),
      targetType: r.target_type === 'agent_group' ? 'agent_group' : 'risk_row',
      factorResultId: r.factor_result_id !== null ? Number(r.factor_result_id) : null,
      title: r.title,
      description: r.description,
      controlLevelCode: levelCode,
      controlLevelLabelFa: getControlLevelLabelFa(levelCode),
      suggestedScopeType: normalizeScopeType(r.suggested_scope_type, 'job'),
      sourceType,
      sourceLabelFa: SOURCE_LABEL_FA[sourceType],
      chunkId: r.chunk_id !== null ? Number(r.chunk_id) : null,
      chapterNumber: r.chapter_number !== null ? Number(r.chapter_number) : null,
      referenceStatus: refStatus,
      erReduction: Number(r.er_reduction) || 0,
      hrReduction: Number(r.hr_reduction) || 0,
      feasibility: Number(r.feasibility) || 3,
      speed: Number(r.speed) || 3,
      relativeCost: Number(r.relative_cost) || 3,
      coverageCount,
      rationale: r.rationale || '',
      ruleWarnings: Array.isArray(r.rule_warnings_json)
        ? r.rule_warnings_json.map(String)
        : [],
      forbiddenByRules: Boolean(r.forbidden_by_rules),
      createdAt: r.created_at,
    };
  });

  return {
    items,
    modelVersion: first.model_version,
    ragQuery: first.rag_query || '',
    generatedAt: first.created_at,
  };
}

async function persistSuggestionRun(params: {
  runId: string;
  targetType: 'risk_row' | 'agent_group';
  targetKey: string;
  factorResultId: number | null;
  items: ActionSuggestionCandidate[];
  modelVersion: string;
  ragQuery: string;
  actorRole: string;
}): Promise<ActionSuggestionCandidate[]> {
  const saved: ActionSuggestionCandidate[] = [];
  for (const item of params.items) {
    const rows = await executeSql<{ id: number; created_at: string }>(
      `
      INSERT INTO action_suggestion (
        run_id, target_type, factor_result_id, target_key, title, description,
        control_level_code, suggested_scope_type, source_type, chunk_id, chapter_number,
        reference_status, er_reduction, hr_reduction, feasibility, speed, relative_cost,
        rationale, rule_warnings_json, forbidden_by_rules, model_version, llm_status, rag_query
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16, $17,
        $18, $19::jsonb, $20, $21, 'offline', $22
      )
      RETURNING id, created_at;
      `,
      [
        params.runId,
        params.targetType,
        params.factorResultId,
        params.targetKey,
        item.title,
        item.description,
        item.controlLevelCode,
        item.suggestedScopeType,
        item.sourceType,
        item.chunkId,
        item.chapterNumber,
        item.referenceStatus,
        item.erReduction,
        item.hrReduction,
        item.feasibility,
        item.speed,
        item.relativeCost,
        item.rationale,
        JSON.stringify(item.ruleWarnings || []),
        item.forbiddenByRules,
        params.modelVersion,
        params.ragQuery,
      ]
    );
    saved.push({
      ...item,
      id: Number(rows[0].id),
      createdAt: rows[0].created_at,
    });
  }

  await recordAuditLog({
    entity: 'action_suggestion',
    entityId: params.targetKey,
    action: 'generate_offline_suggestions',
    actorRole: params.actorRole,
    afterJson: {
      runId: params.runId,
      targetType: params.targetType,
      count: saved.length,
      llmStatus: 'offline',
      modelVersion: params.modelVersion,
    },
    origin: 'system',
  });

  await checkpointDatabase();
  return saved;
}

function toChunkPreviews(chunks: BookTextSearchHit[]): RagRetrievedChunkPreview[] {
  return chunks.slice(0, 3).map((c) => ({
    id: c.id,
    chapterNumber: c.chapterNumber,
    chapterTitle: c.chapterTitle,
    sectionPath: c.sectionPath,
    sectionTitle: c.sectionTitle,
    label: c.label,
    score: Math.round((c.score || 0) * 1000) / 1000,
    contentPreview: c.content.replace(/\s+/g, ' ').trim().slice(0, 220),
  }));
}

async function executeSuggestionGenerationForContext(params: {
  ctx: RiskSuggestionInputContext;
  targetKey: string;
  regenerate: boolean;
  actorRole: string;
  userRateKey: string;
}): Promise<SuggestionsGenerationResponse> {
  const { ctx, targetKey, regenerate, actorRole, userRateKey } = params;

  if (!regenerate) {
    const cached = await loadCachedSuggestionsByTargetKey(targetKey, ctx.coverageCount);
    if (cached) {
      const { chunks } = await retrieveBookChunksForSuggestion(ctx);
      return {
        targetType: ctx.targetType,
        targetKey,
        items: cached.items,
        retrievedChunksPreview: toChunkPreviews(chunks),
        ragQuery: cached.ragQuery || buildRagQueryForRisk(ctx),
        llmStatus: 'offline',
        fallbackNotice: null,
        cached: true,
        generatedAt: cached.generatedAt,
        modelVersion: cached.modelVersion || OFFLINE_ENGINE_VERSION,
      };
    }
  }

  const rateStatus = checkAndConsumeSuggestionRateLimit(userRateKey);
  if (!rateStatus.allowed) {
    throw new CorrectiveActionWorkflowError(
      'تعداد درخواست‌های تولید پیشنهاد در بازه زمانی به سقف مجاز رسیده است. چند دقیقه دیگر تلاش کنید.',
      429
    );
  }

  const [
    activeRules,
    carcinogenKeywords,
    reductionDefaults,
    libraryCandidates,
    ragResult,
  ] = await Promise.all([
    loadActiveControlRulesFromDb().catch(() =>
      DEFAULT_CONTROL_RULES_SEED.map((r, idx) => ({
        id: idx + 1,
        code: r.code,
        title: r.title,
        conditionJson: r.conditionJson,
        messageFa: r.messageFa,
        kind: r.kind,
        appliesTo: r.appliesTo,
        isActive: r.isActive,
        createdAt: '',
        updatedAt: '',
      }))
    ),
    loadCarcinogenNamesFromAgentsTable(),
    listControlLevelReductionDefaults(),
    matchLibraryCandidatesForRisk(ctx),
    retrieveBookChunksForSuggestion(ctx),
  ]);

  const reductionDefaultsMap = new Map(
    reductionDefaults.map((d) => [d.controlLevelCode, d])
  );
  const ruleCandidates = buildRuleBasedSuggestionsForRisk(ctx, carcinogenKeywords);
  const profileCandidates = buildProfileCandidatesForRisk(ctx, reductionDefaultsMap);

  const merged = validateAndMergeSuggestions({
    ctx,
    libraryCandidates,
    ruleCandidates,
    profileCandidates,
    reductionDefaultsMap,
    activeRules,
    carcinogenKeywords,
  });

  const runId = `SUG-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const savedItems = await persistSuggestionRun({
    runId,
    targetType: ctx.targetType,
    targetKey,
    factorResultId: ctx.factorResultId,
    items: merged,
    modelVersion: OFFLINE_ENGINE_VERSION,
    ragQuery: ragResult.ragQuery,
    actorRole,
  });

  return {
    targetType: ctx.targetType,
    targetKey,
    items: savedItems,
    retrievedChunksPreview: toChunkPreviews(ragResult.chunks),
    ragQuery: ragResult.ragQuery,
    llmStatus: 'offline',
    fallbackNotice: null,
    cached: false,
    generatedAt: new Date().toISOString(),
    modelVersion: OFFLINE_ENGINE_VERSION,
    rateLimitRemaining: rateStatus.remaining,
  };
}

export async function getOrGenerateRiskRowSuggestions(params: {
  factorResultId: number;
  regenerate?: boolean;
  actorRole: string;
  userRateKey: string;
}): Promise<SuggestionsGenerationResponse | null> {
  await ensureReady();
  const detail = await getRiskRowDetail(params.factorResultId);
  if (!detail) return null;

  const ctx = buildContextFromDetail(detail);
  const targetKey = `risk:${params.factorResultId}`;
  return executeSuggestionGenerationForContext({
    ctx,
    targetKey,
    regenerate: Boolean(params.regenerate),
    actorRole: params.actorRole,
    userRateKey: params.userRateKey,
  });
}

async function buildAgentGroupContext(params: {
  factorName: string;
  category?: string;
  filters?: AgentGroupFilterParams;
}): Promise<{ ctx: RiskSuggestionInputContext; targetKey: string } | null> {
  const validCat =
    params.category === 'physical' ||
    params.category === 'chemical' ||
    params.category === 'ergonomic' ||
    params.category === 'biological' ||
    params.category === 'psychosocial' ||
    params.category === 'all'
      ? params.category
      : undefined;
  const rowsResp = await listAgentGroupRiskRows({
    ...(params.filters || {}),
    factorName: params.factorName,
    category: validCat,
    page: 1,
    pageSize: 10,
  });

  if (rowsResp.totalRows === 0 || rowsResp.rows.length === 0) {
    return null;
  }

  const topRow = rowsResp.rows[0];
  const sampleDetail = await getRiskRowDetail(topRow.factorResultId);

  const targetKey = buildAgentGroupTargetKey({
    factorName: params.factorName,
    category: rowsResp.category,
    filters: params.filters,
  });

  const ctx: RiskSuggestionInputContext = {
    targetType: 'agent_group',
    factorResultId: null,
    category: rowsResp.category,
    factorKey: topRow.factorKey,
    factorName: rowsResp.factorName,
    jobTitle: null,
    unitName: rowsResp.suggestedScope.scopeType === 'unit' ? rowsResp.suggestedScope.scopeLabel : null,
    complexName: rowsResp.suggestedScope.scopeLabel,
    initialEr: topRow.initialEr,
    initialHr: topRow.initialHr,
    initialScore: topRow.initialScore,
    initialLevelRank: topRow.initialLevelRank,
    measuredValue: topRow.measuredValue,
    measuredText: topRow.measuredText,
    oel: topRow.oel,
    unitOfMeasure: topRow.unitOfMeasure,
    hazardCode: sampleDetail?.riskRow.hazardCode || null,
    consequence: sampleDetail?.riskRow.consequence || null,
    recommendedControls: sampleDetail?.riskRow.recommendedControls || null,
    existingControlsFromJob: sampleDetail?.riskRow.existingControlsFromJob || null,
    coverageCount: rowsResp.totalRows,
    defaultScopeType: rowsResp.suggestedScope.scopeType,
    passportControls: (sampleDetail?.passportControls || []).map((p) => ({
      activityTitle: p.activityTitle,
      existingControls: p.existingControls,
      requiredControls: p.requiredControls,
    })),
  };

  return { ctx, targetKey };
}

export async function getOrGenerateAgentGroupSuggestions(params: {
  factorName: string;
  category?: string;
  filters?: AgentGroupFilterParams;
  regenerate?: boolean;
  actorRole: string;
  userRateKey: string;
}): Promise<SuggestionsGenerationResponse | null> {
  await ensureReady();
  const built = await buildAgentGroupContext(params);
  if (!built) return null;

  return executeSuggestionGenerationForContext({
    ctx: built.ctx,
    targetKey: built.targetKey,
    regenerate: Boolean(params.regenerate),
    actorRole: params.actorRole,
    userRateKey: params.userRateKey,
  });
}

// =========================================================================
// PERSISTED MCDM WEIGHTS CRUD + RANKING ORCHESTRATION (PRESERVED)
// =========================================================================

export async function getMcdmWeightsConfig(): Promise<McdmWeightsConfig> {
  await ensureReady();
  const rows = await executeSql<{
    criterion_key: string;
    label_fa: string;
    direction: string;
    weight: string | number;
    updated_by_role: string | null;
    updated_at: string | null;
  }>(`
    SELECT criterion_key, label_fa, direction, weight, updated_by_role, updated_at
    FROM mcdm_weight
    ORDER BY sort_order ASC;
  `);

  const raw: Partial<Record<McdmCriterionKey, number>> = {};
  const labels = { ...MCDM_LABELS_FA };
  const directions = { ...MCDM_DIRECTIONS };
  let updatedAt: string | null = null;
  let updatedByRole: string | null = null;

  for (const r of rows) {
    const k = r.criterion_key as McdmCriterionKey;
    if (k in DEFAULT_MCDM_WEIGHTS) {
      raw[k] = Number(r.weight);
      if (r.label_fa) labels[k] = r.label_fa;
      directions[k] = r.direction === 'cost' ? 'cost' : 'benefit';
      if (r.updated_by_role) updatedByRole = r.updated_by_role;
      if (r.updated_at && (!updatedAt || r.updated_at > updatedAt)) {
        updatedAt = r.updated_at;
      }
    }
  }

  return {
    weights: normalizeMcdmWeights(raw),
    labels,
    directions,
    updatedAt,
    updatedByRole,
  };
}

export async function updateMcdmWeightsConfig(params: {
  weights: Partial<Record<McdmCriterionKey, number>>;
  actorRole: string;
}): Promise<McdmWeightsConfig> {
  await ensureReady();
  requireAllowedEditorRole(params.actorRole);

  const beforeConfig = await getMcdmWeightsConfig();
  const normalized = normalizeMcdmWeights(params.weights);

  for (const meta of MCDM_CRITERIA_META) {
    await executeSql(
      `
      INSERT INTO mcdm_weight (criterion_key, label_fa, direction, weight, sort_order, updated_by_role, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
      ON CONFLICT (criterion_key) DO UPDATE SET
        weight = EXCLUDED.weight,
        updated_by_role = EXCLUDED.updated_by_role,
        updated_at = CURRENT_TIMESTAMP;
      `,
      [
        meta.key,
        meta.labelFa,
        meta.direction,
        normalized[meta.key],
        MCDM_CRITERIA_META.indexOf(meta) + 1,
        params.actorRole,
      ]
    );
  }

  const afterConfig = await getMcdmWeightsConfig();

  await recordAuditLog({
    entity: 'mcdm_weight',
    entityId: 'global',
    action: 'update_weights',
    actorRole: params.actorRole,
    beforeJson: beforeConfig.weights as Record<string, unknown>,
    afterJson: afterConfig.weights as Record<string, unknown>,
    origin: 'human',
  });

  await checkpointDatabase();
  return afterConfig;
}

export async function rankActionsForRiskRow(params: {
  factorResultId: number;
  method?: McdmMethod;
  weightsOverride?: Partial<Record<McdmCriterionKey, number>> | null;
  actorRole: string;
  userRateKey: string;
}): Promise<McdmRankingResponse | null> {
  await ensureReady();
  const detail = await getRiskRowDetail(params.factorResultId);
  if (!detail) return null;

  const suggestionsResp = await getOrGenerateRiskRowSuggestions({
    factorResultId: params.factorResultId,
    regenerate: false,
    actorRole: params.actorRole,
    userRateKey: params.userRateKey,
  });

  const persistedWeights = await getMcdmWeightsConfig();
  const effectiveWeights = params.weightsOverride
    ? normalizeMcdmWeights(params.weightsOverride)
    : persistedWeights.weights;

  return rankActions(
    suggestionsResp?.items || [],
    effectiveWeights,
    params.method === 'topsis' ? 'topsis' : 'wsm',
    {
      initialEr: detail.riskRow.initialEr,
      initialHr: detail.riskRow.initialHr,
      initialScore: detail.riskRow.initialScore,
      initialLevelRank: detail.riskRow.initialLevelRank,
    }
  );
}

export async function rankActionsForAgentGroup(params: {
  factorName: string;
  category?: string;
  filters?: AgentGroupFilterParams;
  method?: McdmMethod;
  weightsOverride?: Partial<Record<McdmCriterionKey, number>> | null;
  actorRole: string;
  userRateKey: string;
}): Promise<McdmRankingResponse | null> {
  await ensureReady();
  const built = await buildAgentGroupContext(params);
  if (!built) return null;

  const suggestionsResp = await getOrGenerateAgentGroupSuggestions({
    factorName: params.factorName,
    category: params.category,
    filters: params.filters,
    regenerate: false,
    actorRole: params.actorRole,
    userRateKey: params.userRateKey,
  });

  const persistedWeights = await getMcdmWeightsConfig();
  const effectiveWeights = params.weightsOverride
    ? normalizeMcdmWeights(params.weightsOverride)
    : persistedWeights.weights;

  return rankActions(
    suggestionsResp?.items || [],
    effectiveWeights,
    params.method === 'topsis' ? 'topsis' : 'wsm',
    {
      initialEr: built.ctx.initialEr,
      initialHr: built.ctx.initialHr,
      initialScore: built.ctx.initialScore,
      initialLevelRank: built.ctx.initialLevelRank,
    }
  );
}
