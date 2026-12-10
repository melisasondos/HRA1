import crypto from 'crypto';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { checkpointDatabase, executeSql } from '../db/index.ts';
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
  ControlHierarchyCode,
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

export const SUGGESTION_GEMINI_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_NOTICE_FA =
  'پیشنهاد هوشمند در دسترس نیست؛ پیشنهادهای قاعده‌محور نمایش داده شد';
export const ALLOWED_MCDM_WEIGHT_EDITOR_ROLES: ReadonlySet<string> = new Set([
  'admin',
  'hse_manager',
  'occupational_hygienist',
]);

const CATEGORY_LABEL_FA: Record<FiveHazardCategory, string> = {
  physical: 'فیزیکی',
  chemical: 'شیمیایی',
  ergonomic: 'ارگونومیک',
  biological: 'زیستی',
  psychosocial: 'روانی',
};

const SOURCE_LABEL_FA: Record<SuggestionSourceType, string> = {
  rule: 'قاعده',
  profile: 'شناسنامه‌ی شغل',
  book: 'کتاب مرجع',
};

export const SUGGESTION_SYSTEM_INSTRUCTION = `شما مهندس ارشد بهداشت حرفه‌ای و ارگونومی در صنعت پتروشیمی هستید.
وظیفه‌ی شما ارائه‌ی ۲ تا ۴ اقدام اصلاحی عملی، مهندسی و دقیق به زبان فارسی برای عامل زیان‌آور داده‌شده است؛ فقط بر اساس متن «بخش‌های کتاب مرجع» (chunkهای ارسال‌شده)، قواعد کنترل، و شناسنامه‌ی شغل.
قواعد اجباری:
1. هیچ نام شخصی ذکر نکنید (فقط نقش سازمانی مجاز است).
2. فقط در صورتی source_type را "book" بگذارید و chunk_id را بنویسید که آن اقدام مستقیماً از همان chunk ارسال‌شده استخراج شده باشد و شناسه‌ی عددی chunk_id دقیقاً در لیست chunkهای ارسال‌شده موجود باشد.
3. اگر اقدام پیشنهادی مستند به قطعه‌ی خاصی از کتاب نبود، chunk_id را 0 بگذارید و source_type را "rule" یا "profile" انتخاب کنید؛ هرگز شماره‌ی قطعه یا فصل جعلی نسازید.
4. سلسله‌مراتب کنترل را رعایت کنید: یکی از مقادیر دقیق زیر را برای control_level_code انتخاب کنید: "eliminate", "substitute", "engineering", "administrative", "ppe", "monitoring". در ریسک ۴ یا ۵ هرگز اقدام صرفاً PPE پیشنهاد ندهید.
5. برآورد عددی معقول بدهید: er_reduction (۰ تا ۴)، hr_reduction (۰ تا ۴)، feasibility (۱ تا ۵)، speed (۱ تا ۵)، relative_cost (۱ بسیار کم‌هزینه تا ۵ بسیار پرهزینه).
6. خروجی باید دقیقاً JSON معتبر مطابق schema باشد و پاسخ‌های تکراری یا کلیشه‌ای ننویسید.`;

export const SUGGESTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'عنوان کوتاه و اجرایی اقدام اصلاحی به فارسی',
          },
          description: {
            type: Type.STRING,
            description: 'شرح فنی دقیق مداخله و نحوه‌ی اجرای آن در واحد صنعتی',
          },
          control_level_code: {
            type: Type.STRING,
            description:
              'یکی از مقادیر دقیق: eliminate | substitute | engineering | administrative | ppe | monitoring',
          },
          suggested_scope_type: {
            type: Type.STRING,
            description: 'دامنه پیشنهادی: job | unit | complex',
          },
          source_type: {
            type: Type.STRING,
            description: 'منشأ پیشنهاد: book | rule | profile',
          },
          chunk_id: {
            type: Type.INTEGER,
            description:
              'شناسه عددی دقیق chunk از لیست قطعات ارسال‌شده (اگر منبع کتاب است؛ در غیر این صورت 0)',
          },
          er_reduction: {
            type: Type.INTEGER,
            description: 'کاهش مورد انتظار شاخص ER (بین ۰ تا ۴)',
          },
          hr_reduction: {
            type: Type.INTEGER,
            description: 'کاهش مورد انتظار شاخص HR (بین ۰ تا ۴)',
          },
          feasibility: {
            type: Type.INTEGER,
            description: 'امکان‌پذیری اجرا از ۱ (سخت) تا ۵ (بسیار آسان)',
          },
          speed: {
            type: Type.INTEGER,
            description: 'سرعت اجرا از ۱ (بلندمدت) تا ۵ (فوری)',
          },
          relative_cost: {
            type: Type.INTEGER,
            description: 'هزینه نسبی از ۱ (کم‌هزینه) تا ۵ (پرهزینه)',
          },
          rationale: {
            type: Type.STRING,
            description: 'توجیه کوتاه فنی و انطباق با کتاب مرجع یا شناسنامه (حداکثر ۲ جمله)',
          },
        },
        required: [
          'title',
          'description',
          'control_level_code',
          'suggested_scope_type',
          'source_type',
          'chunk_id',
          'er_reduction',
          'hr_reduction',
          'feasibility',
          'speed',
          'relative_cost',
          'rationale',
        ],
      },
    },
  },
  required: ['suggestions'],
};

const RATE_LIMIT_MAX_CALLS = 15;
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

function normalizeScopeType(
  raw: unknown,
  fallback: CorrectiveActionScopeType = 'job'
): CorrectiveActionScopeType {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'complex' || s === 'unit' || s === 'job') return s;
  return fallback;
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
  initialLevelRank: number;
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

/**
 * Pure RAG query builder for book_chunks search.
 */
export function buildRagQueryForRisk(ctx: {
  factorName: string;
  category: FiveHazardCategory;
  hazardCode?: string | null;
  consequence?: string | null;
}): string {
  const catLabel = CATEGORY_LABEL_FA[ctx.category] || 'بهداشت حرفه‌ای';
  const parts = [ctx.factorName.trim(), `کنترل ${catLabel}`, 'اقدام اصلاحی کاهش مواجهه'];
  const factorLower = ctx.factorName.toLowerCase();
  if (ctx.category === 'chemical' || /بنزن|حلال|گاز|بخار|گرد/.test(factorLower)) {
    parts.push('تهویه موضعی جایگزینی');
  } else if (ctx.category === 'physical' && /صدا|دسی‌بل|noise/.test(factorLower)) {
    parts.push('صدا ایزولاسیون شنوایی');
  } else if (ctx.category === 'physical' && /گرما|حرارت|wbgt/.test(factorLower)) {
    parts.push('تنش حرارتی WBGT');
  } else if (ctx.category === 'physical' && /ارتعاش|vibration/.test(factorLower)) {
    parts.push('ارتعاش میراگر');
  } else if (ctx.category === 'ergonomic') {
    parts.push('ارگونومی حمل بار ایستگاه کار');
  } else if (ctx.category === 'biological') {
    parts.push('زیستی پاتوژن گندزدایی');
  } else if (ctx.category === 'psychosocial') {
    parts.push('استرس شغلی روانی سازمانی');
  }
  if (ctx.hazardCode) parts.push(ctx.hazardCode);
  return parts.filter(Boolean).join(' ').slice(0, 220);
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
      erReduction: 2,
      hrReduction: 1,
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
      hrReduction: 0,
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
      erReduction: 1,
      hrReduction: 0,
      feasibility: 4,
      speed: 4,
      relativeCost: 2,
      coverageCount: ctx.coverageCount,
      rationale: 'قاعده R-ERGO-01 مهلت حداکثر ۶۰ روز را برای ریسک ارگونومی ۳ و بالاتر تعیین کرده است.',
      ruleWarnings: [],
      forbiddenByRules: false,
    });
  }

  // Always guarantee at least 1 administrative/monitoring rule action for moderate/low rows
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
 * Extracts action candidates recorded in job passport (exposure_activity_exposures / worksheet).
 */
export function buildProfileCandidatesForRisk(
  ctx: RiskSuggestionInputContext
): ActionSuggestionCandidate[] {
  const rawTexts: Array<{ text: string; originLabel: string }> = [];
  for (const pc of ctx.passportControls) {
    if (pc.requiredControls && pc.requiredControls.trim().length > 3) {
      rawTexts.push({
        text: pc.requiredControls.trim(),
        originLabel: `کنترل مورد نیاز ثبت‌شده در فعالیت «${pc.activityTitle}»`,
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
      erReduction: code === 'eliminate' || code === 'substitute' || code === 'engineering' ? 2 : 1,
      hrReduction: 0,
      feasibility: 4,
      speed: code === 'engineering' ? 3 : 4,
      relativeCost: code === 'engineering' ? 3 : 2,
      coverageCount: ctx.coverageCount,
      rationale: `${item.originLabel} در شناسنامه‌ی شغل.`,
      ruleWarnings: [],
      forbiddenByRules: false,
    });
    if (out.length >= 2) break;
  }

  return out;
}

export interface RawLlmSuggestionItem {
  title?: unknown;
  description?: unknown;
  control_level_code?: unknown;
  suggested_scope_type?: unknown;
  source_type?: unknown;
  chunk_id?: unknown;
  er_reduction?: unknown;
  hr_reduction?: unknown;
  feasibility?: unknown;
  speed?: unknown;
  relative_cost?: unknown;
  rationale?: unknown;
}

/**
 * Pure validator & merger:
 * - Verifies every book chunk_id against retrieved & DB-verified chunk map (rejects fake IDs -> "مرجع یافت نشد")
 * - Evaluates every candidate through Phase A rulesEngine (`evaluateControlRulesForRiskRow`) to flag `forbiddenByRules`
 * - Deduplicates against rule & profile candidates
 */
export function validateAndMergeSuggestions(params: {
  ctx: RiskSuggestionInputContext;
  llmItems: RawLlmSuggestionItem[];
  verifiedChunksById: Map<number, BookTextSearchHit>;
  ruleCandidates: ActionSuggestionCandidate[];
  profileCandidates: ActionSuggestionCandidate[];
  activeRules: ReadonlyArray<ControlRuleRecord>;
  carcinogenKeywords?: ReadonlyArray<string>;
}): ActionSuggestionCandidate[] {
  const {
    ctx,
    llmItems,
    verifiedChunksById,
    ruleCandidates,
    profileCandidates,
    activeRules,
    carcinogenKeywords = [],
  } = params;

  const merged: ActionSuggestionCandidate[] = [];
  const seenKeys = new Set<string>();

  const attachRuleCheck = (cand: ActionSuggestionCandidate): ActionSuggestionCandidate => {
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
      id: `SIM-${cand.id}`,
      title: cand.title,
      description: cand.description,
      controlLevelCode: cand.controlLevelCode,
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
      ...cand,
      ruleWarnings,
      forbiddenByRules: Boolean(ppeViolation),
    };
  };

  // 1. Validate LLM-produced suggestions first
  for (let i = 0; i < llmItems.length; i++) {
    const raw = llmItems[i] || {};
    const title = String(raw.title || '').replace(/\s+/g, ' ').trim();
    const description = String(raw.description || '').replace(/\s+/g, ' ').trim();
    if (!title || !description) continue;

    const titleKey = normalizeTextKey(title);
    if (!titleKey || seenKeys.has(titleKey)) continue;
    seenKeys.add(titleKey);

    const controlLevelCode = normalizeControlLevelCode(
      String(raw.control_level_code || ''),
      `${title} ${description}`
    );

    const requestedSource = String(raw.source_type || '').trim().toLowerCase();
    const parsedChunkId = clampInt(raw.chunk_id, 0, 10_000_000, 0);
    const verifiedChunk = parsedChunkId > 0 ? verifiedChunksById.get(parsedChunkId) : undefined;

    let sourceType: SuggestionSourceType = 'book';
    let chunkId: number | null = null;
    let chapterNumber: number | null = null;
    let referenceStatus: 'verified' | 'not_found' | 'not_applicable' = 'not_found';

    if (requestedSource === 'profile') {
      sourceType = 'profile';
      referenceStatus = 'not_applicable';
    } else if (requestedSource === 'rule') {
      sourceType = 'rule';
      referenceStatus = 'not_applicable';
    } else {
      sourceType = 'book';
      if (verifiedChunk) {
        chunkId = verifiedChunk.id;
        chapterNumber = verifiedChunk.chapterNumber;
        referenceStatus = 'verified';
      } else {
        chunkId = null;
        chapterNumber = null;
        referenceStatus = 'not_found';
      }
    }

    const cand = attachRuleCheck({
      id: `llm-${ctx.factorResultId ?? 'group'}-${i + 1}`,
      targetType: ctx.targetType,
      factorResultId: ctx.factorResultId,
      title,
      description,
      controlLevelCode,
      controlLevelLabelFa: getControlLevelLabelFa(controlLevelCode),
      suggestedScopeType: normalizeScopeType(raw.suggested_scope_type, ctx.defaultScopeType),
      sourceType,
      sourceLabelFa: SOURCE_LABEL_FA[sourceType],
      chunkId,
      chapterNumber,
      referenceStatus,
      erReduction: clampInt(raw.er_reduction, 0, 4, 1),
      hrReduction: clampInt(raw.hr_reduction, 0, 4, 0),
      feasibility: clampInt(raw.feasibility, 1, 5, 3),
      speed: clampInt(raw.speed, 1, 5, 3),
      relativeCost: clampInt(raw.relative_cost, 1, 5, 3),
      coverageCount: ctx.coverageCount,
      rationale: String(raw.rationale || '').trim(),
      ruleWarnings: [],
      forbiddenByRules: false,
    });

    merged.push(cand);
  }

  // 2. Append deterministic rule candidates & profile candidates (deduplicated)
  for (const rc of [...ruleCandidates, ...profileCandidates]) {
    const key = normalizeTextKey(rc.title);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push(attachRuleCheck(rc));
  }

  // Put allowed suggestions before any forbidden PPE-only suggestion
  merged.sort((a, b) => {
    if (a.forbiddenByRules !== b.forbiddenByRules) {
      return a.forbiddenByRules ? 1 : -1;
    }
    return 0;
  });

  return merged.slice(0, 7);
}

async function retrieveBookChunksForSuggestion(ctx: {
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
      limit: 8,
      includeReferences: false,
    });

    const collected = new Map<number, BookTextSearchHit>();
    for (const ch of firstSearch.chunks) {
      if (!collected.has(ch.id)) collected.set(ch.id, ch);
    }

    if (collected.size < 5) {
      const secondaryQuery = `${ctx.factorName} ${CATEGORY_LABEL_FA[ctx.category] || ''} کنترل`;
      const secondSearch = await searchBookChunksForRag({
        query: secondaryQuery,
        limit: 8,
        includeReferences: false,
        thresholdsOverride: { uncertainMinScore: 0.08, foundMinScore: 0.15 },
      });
      for (const ch of secondSearch.chunks) {
        if (!collected.has(ch.id)) collected.set(ch.id, ch);
      }
    }

    if (collected.size === 0) {
      const catControlQuery =
        ctx.category === 'chemical'
          ? 'کنترل مهندسی مواد شیمیایی تهویه'
          : ctx.category === 'physical'
          ? 'کنترل صدا گرما عوامل فیزیکی'
          : ctx.category === 'ergonomic'
          ? 'ارگونومی حمل بار ایستگاه کار'
          : ctx.category === 'biological'
          ? 'عوامل بیولوژیک گندزدایی ایمنی'
          : 'استرس شغلی کنترل روانی';
      const thirdSearch = await searchBookChunksForRag({
        query: catControlQuery,
        limit: 6,
        includeReferences: false,
        thresholdsOverride: { uncertainMinScore: 0.05, foundMinScore: 0.12 },
      });
      for (const ch of thirdSearch.chunks) {
        if (!collected.has(ch.id)) collected.set(ch.id, ch);
      }
    }

    const candidateIds = Array.from(collected.keys()).slice(0, 6);
    if (candidateIds.length === 0) {
      return { ragQuery, chunks: [] };
    }

    // Strictly verify IDs directly against non-archived book_chunks in DB
    const verifiedRows = await executeSql<{
      id: number;
      chapter_number: number;
    }>(
      `SELECT id, chapter_number FROM book_chunks WHERE id = ANY($1::int[]) AND NOT is_archived;`,
      [candidateIds]
    );
    const validIdSet = new Set(verifiedRows.map((r) => Number(r.id)));
    const verifiedChunks = candidateIds
      .filter((id) => validIdSet.has(id))
      .map((id) => collected.get(id)!)
      .slice(0, 6);

    return { ragQuery, chunks: verifiedChunks };
  } catch (err) {
    console.warn('[CorrectiveActions Phase C] Book RAG lookup skipped/unavailable:', err);
    return { ragQuery, chunks: [] };
  }
}

function buildGeminiUserPrompt(
  ctx: RiskSuggestionInputContext,
  chunks: BookTextSearchHit[],
  ruleCandidates: ActionSuggestionCandidate[],
  profileCandidates: ActionSuggestionCandidate[]
): string {
  const passportSummary =
    profileCandidates.length > 0
      ? profileCandidates.map((p, idx) => `${idx + 1}. ${p.title} (${p.description})`).join('\n')
      : 'موردی ثبت نشده است.';

  const rulesSummary = ruleCandidates
    .map((r, idx) => `${idx + 1}. [${r.controlLevelCode}] ${r.title}: ${r.rationale}`)
    .join('\n');

  const chunksBlock =
    chunks.length > 0
      ? chunks
          .slice(0, 6)
          .map(
            (c) =>
              `--- chunk_id=${c.id} | فصل ${c.chapterNumber} (${c.chapterTitle})${
                c.sectionPath ? ` | بخش ${c.sectionPath}` : ''
              } ---\n${c.content.slice(0, 600)}`
          )
          .join('\n\n')
      : 'هیچ قطعه‌ی مرتبطی از کتاب بازیابی نشد؛ بنابراین اگر اقدامی پیشنهاد می‌دهید source_type را "rule" یا "profile" بگذارید و chunk_id را 0 بدهید.';

  return `مشخصات ریسک هدف (${ctx.targetType === 'agent_group' ? 'گروه ردیف‌های هم‌عامل' : 'ردیف ریسک شغلی'}):
- عامل زیان‌آور: ${ctx.factorName} (دسته: ${CATEGORY_LABEL_FA[ctx.category]})
${ctx.jobTitle ? `- شغل: ${ctx.jobTitle}` : '- حالت گروهی مشترک'}
${ctx.complexName ? `- مجتمع/واحد: ${ctx.complexName}${ctx.unitName ? ` / ${ctx.unitName}` : ''}` : ''}
- امتیاز ریسک فعلی: ER=${ctx.initialEr ?? 'نامشخص'}، HR=${ctx.initialHr ?? 'نامشخص'}، R=${ctx.initialScore ?? ctx.initialLevelRank} (سطح ${ctx.initialLevelRank})
- مواجهه اندازه‌گیری‌شده: ${ctx.measuredText || (ctx.measuredValue !== null ? `${ctx.measuredValue} ${ctx.unitOfMeasure || ''}` : 'ثبت نشده')} | حد مجاز (OEL): ${ctx.oel ?? 'ثبت نشده'}
- کد خطر / پیامد: ${ctx.hazardCode || '—'} / ${ctx.consequence || '—'}
- تعداد ردیف‌های تحت پوشش: ${ctx.coverageCount}
- کنترل‌های شناسنامه و کاربرگ:
${passportSummary}
- الزامات قاعده‌محور فعال:
${rulesSummary}

بخش‌های کتاب مرجع (تنها شناسه‌های معتبر برای استناد):
${chunksBlock}`;
}

async function callGeminiSuggestionsWithTimeout(
  userPrompt: string,
  timeoutMs = 35000
): Promise<{ ok: true; items: RawLlmSuggestionItem[]; model: string } | { ok: false; reason: string }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return { ok: false, reason: 'GEMINI_API_KEY_MISSING' };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), timeoutMs)
    );

    const response = await Promise.race([
      ai.models.generateContent({
        model: SUGGESTION_GEMINI_MODEL,
        contents: userPrompt,
        config: {
          systemInstruction: SUGGESTION_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: SUGGESTION_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      timeoutPromise,
    ]);

    const rawText = (response.text || '').trim();
    if (!rawText) {
      return { ok: false, reason: 'EMPTY_LLM_RESPONSE' };
    }

    const parsed = JSON.parse(rawText) as { suggestions?: unknown };
    if (!parsed || !Array.isArray(parsed.suggestions) || parsed.suggestions.length === 0) {
      return { ok: false, reason: 'INVALID_JSON_SHAPE' };
    }

    return {
      ok: true,
      items: parsed.suggestions as RawLlmSuggestionItem[],
      model: SUGGESTION_GEMINI_MODEL,
    };
  } catch (err) {
    console.warn('[CorrectiveActions Phase C] Gemini suggestion generation fallback:', err);
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'GEMINI_CALL_FAILED',
    };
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
  llmStatus: 'llm' | 'fallback';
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
      r.source_type === 'rule' || r.source_type === 'profile' ? r.source_type : 'book';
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
    llmStatus: first.llm_status === 'fallback' ? 'fallback' : 'llm',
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
  modelVersion: string | null;
  llmStatus: 'llm' | 'fallback';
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
        $18, $19::jsonb, $20, $21, $22, $23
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
        params.llmStatus,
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
    action: params.llmStatus === 'llm' ? 'generate_ai_suggestions' : 'generate_rule_fallback',
    actorRole: params.actorRole,
    afterJson: {
      runId: params.runId,
      targetType: params.targetType,
      count: saved.length,
      llmStatus: params.llmStatus,
      modelVersion: params.modelVersion,
    },
    origin: params.llmStatus === 'llm' ? 'llm' : 'system',
  });

  await checkpointDatabase();
  return saved;
}

function toChunkPreviews(chunks: BookTextSearchHit[]): RagRetrievedChunkPreview[] {
  return chunks.slice(0, 6).map((c) => ({
    id: c.id,
    chapterNumber: c.chapterNumber,
    chapterTitle: c.chapterTitle,
    sectionPath: c.sectionPath,
    label: c.label,
    score: Math.round((c.score || 0) * 1000) / 1000,
    contentPreview: c.content.replace(/\s+/g, ' ').trim().slice(0, 160),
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
        llmStatus: cached.llmStatus,
        fallbackNotice: cached.llmStatus === 'fallback' ? FALLBACK_NOTICE_FA : null,
        cached: true,
        generatedAt: cached.generatedAt,
        modelVersion: cached.modelVersion,
      };
    }
  }

  const rateStatus = checkAndConsumeSuggestionRateLimit(userRateKey);
  if (!rateStatus.allowed) {
    throw new CorrectiveActionWorkflowError(
      'تعداد درخواست‌های تولید پیشنهاد هوشمند در بازه زمانی به سقف مجاز رسیده است. چند دقیقه دیگر تلاش کنید.',
      429
    );
  }

  const [activeRules, carcinogenKeywords, ragResult] = await Promise.all([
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
    retrieveBookChunksForSuggestion(ctx),
  ]);

  const ruleCandidates = buildRuleBasedSuggestionsForRisk(ctx, carcinogenKeywords);
  const profileCandidates = buildProfileCandidatesForRisk(ctx);
  const verifiedChunksById = new Map<number, BookTextSearchHit>();
  for (const ch of ragResult.chunks) {
    verifiedChunksById.set(ch.id, ch);
  }

  const userPrompt = buildGeminiUserPrompt(
    ctx,
    ragResult.chunks,
    ruleCandidates,
    profileCandidates
  );
  const llmResult = await callGeminiSuggestionsWithTimeout(userPrompt);

  const llmStatus: 'llm' | 'fallback' = llmResult.ok ? 'llm' : 'fallback';
  const modelVersion = llmResult.ok ? llmResult.model : null;
  const rawLlmItems = llmResult.ok ? llmResult.items : [];

  const merged = validateAndMergeSuggestions({
    ctx,
    llmItems: rawLlmItems,
    verifiedChunksById,
    ruleCandidates,
    profileCandidates,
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
    modelVersion,
    llmStatus,
    ragQuery: ragResult.ragQuery,
    actorRole,
  });

  return {
    targetType: ctx.targetType,
    targetKey,
    items: savedItems,
    retrievedChunksPreview: toChunkPreviews(ragResult.chunks),
    ragQuery: ragResult.ragQuery,
    llmStatus,
    fallbackNotice: llmStatus === 'fallback' ? FALLBACK_NOTICE_FA : null,
    cached: false,
    generatedAt: new Date().toISOString(),
    modelVersion,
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

  // Sum total exposed workers across top sample or use totalRows as coverage metric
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
// PERSISTED MCDM WEIGHTS CRUD + RANKING ORCHESTRATION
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
  if (!ALLOWED_MCDM_WEIGHT_EDITOR_ROLES.has(params.actorRole)) {
    throw new CorrectiveActionWorkflowError(
      'فقط نقش‌های کارشناس بهداشت حرفه‌ای، مدیر HSE یا ادمین مجاز به ویرایش وزن معیارهای MCDM هستند.',
      403
    );
  }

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
