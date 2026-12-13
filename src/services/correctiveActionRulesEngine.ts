import type {
  ControlHierarchyCode,
  ControlHierarchyType,
  ControlRuleRecord,
  ControlRuleViolation,
  CorrectiveActionStatusCode,
} from '../types.ts';
import { executeSql } from '../db/index.ts';

export interface ControlLevelMeta {
  code: ControlHierarchyCode;
  labelFa: ControlHierarchyType;
  rank: number; // 6 = highest (eliminate), 1 = lowest (monitoring / ppe)
  isEngineeringOrHigher: boolean;
}

export const CONTROL_HIERARCHY_LEVELS: readonly ControlLevelMeta[] = [
  {
    code: 'eliminate',
    labelFa: 'حذف خطر (Elimination)',
    rank: 6,
    isEngineeringOrHigher: true,
  },
  {
    code: 'substitute',
    labelFa: 'جایگزینی (Substitution)',
    rank: 5,
    isEngineeringOrHigher: true,
  },
  {
    code: 'engineering',
    labelFa: 'کنترل‌های مهندسی و فنی (Engineering)',
    rank: 4,
    isEngineeringOrHigher: true,
  },
  {
    code: 'administrative',
    labelFa: 'کنترل‌های مدیریتی و اجرایی (Administrative)',
    rank: 3,
    isEngineeringOrHigher: false,
  },
  {
    code: 'ppe',
    labelFa: 'تجهیزات حفاظت فردی (PPE)',
    rank: 2,
    isEngineeringOrHigher: false,
  },
  {
    code: 'monitoring',
    labelFa: 'پایش و اندازه‌گیری (Monitoring)',
    rank: 1,
    isEngineeringOrHigher: false,
  },
];

export const ENGINEERING_OR_HIGHER_CODES: ReadonlySet<ControlHierarchyCode> = new Set([
  'eliminate',
  'substitute',
  'engineering',
]);

export function normalizeControlLevelCode(
  rawCode?: string | null,
  rawLabel?: string | null
): ControlHierarchyCode {
  const codeClean = (rawCode || '').trim().toLowerCase();
  if (
    codeClean === 'eliminate' ||
    codeClean === 'substitute' ||
    codeClean === 'engineering' ||
    codeClean === 'administrative' ||
    codeClean === 'ppe' ||
    codeClean === 'monitoring'
  ) {
    return codeClean;
  }
  const label = (rawLabel || rawCode || '').trim().toLowerCase();
  if (label.includes('حذف') || label.includes('eliminat')) return 'eliminate';
  if (label.includes('جایگزین') || label.includes('substitut')) return 'substitute';
  if (label.includes('مهندس') || label.includes('فنی') || label.includes('engineer')) {
    return 'engineering';
  }
  if (label.includes('مدیریت') || label.includes('اداری') || label.includes('اجرایی') || label.includes('admin')) {
    return 'administrative';
  }
  if (label.includes('پایش') || label.includes('اندازه‌گیری') || label.includes('شنوایی‌سنجی') || label.includes('monitor')) {
    return 'monitoring';
  }
  if (label.includes('حفاظت فردی') || label.includes('ppe') || label.includes('گوشی') || label.includes('ماسک')) {
    return 'ppe';
  }
  return 'engineering';
}

export function getControlLevelLabelFa(code: ControlHierarchyCode): ControlHierarchyType {
  return (
    CONTROL_HIERARCHY_LEVELS.find((l) => l.code === code)?.labelFa ??
    'کنترل‌های مهندسی و فنی (Engineering)'
  );
}

// =========================================================================
// ROLE-ONLY RESPONSIBILITY (Strictly NO personal names)
// =========================================================================

export interface ResponsibleRoleOption {
  code: string;
  labelFa: string;
  synonyms: string[];
}

export const ALLOWED_RESPONSIBLE_ROLES: readonly ResponsibleRoleOption[] = [
  {
    code: 'hse_manager',
    labelFa: 'رئیس امور HSE',
    synonyms: ['مدیر HSE', 'اداره HSE مجتمع', 'مسئول ایمنی و بهداشت'],
  },
  {
    code: 'hse_expert',
    labelFa: 'کارشناس HSE',
    synonyms: ['واحد HSE', 'مسئول ایمنی و بهداشت حرفه‌ای واحد (HSE)', 'کارشناس بهداشت حرفه‌ای'],
  },
  {
    code: 'occupational_hygienist',
    labelFa: 'ارزیاب بهداشت حرفه‌ای',
    synonyms: ['کارشناس ارشد ارگونومی و طب کار مجتمع', 'بهداشت حرفه‌ای'],
  },
  {
    code: 'unit_manager',
    labelFa: 'مدیر واحد',
    synonyms: ['مدیریت واحد', 'رئیس واحد'],
  },
  {
    code: 'unit_supervisor',
    labelFa: 'سرپرست واحد',
    synonyms: ['سرپرست بهره‌برداری و عملیات واحد', 'واحد بهره‌برداری'],
  },
  {
    code: 'maintenance_engineering',
    labelFa: 'واحد تعمیرات و مهندسی نگهداری',
    synonyms: ['رئیس نگهداری و تعمیرات مکانیک مجتمع', 'واحد مهندسی و تعمیرات'],
  },
  {
    code: 'process_engineering',
    labelFa: 'مهندسی فرآیند و پروژه‌ها',
    synonyms: ['واحد مهندسی فرآیند و پروژه‌های سرمایه‌ای (CAPEX)', 'مهندسی فرآیند'],
  },
  {
    code: 'occupational_physician',
    labelFa: 'طب کار',
    synonyms: ['پزشک معتمد طب کار', 'کلینیک طب کار'],
  },
];

export function resolveResponsibleRole(input?: string | null): {
  valid: boolean;
  code: string;
  labelFa: string;
  error?: string;
} {
  const clean = (input || '').trim();
  if (!clean) {
    return {
      valid: false,
      code: '',
      labelFa: '',
      error: 'انتخاب نقش مسئول اقدام اصلاحی الزامی است (نام شخص مجاز نیست).',
    };
  }
  const lower = clean.toLowerCase();
  for (const role of ALLOWED_RESPONSIBLE_ROLES) {
    if (
      role.code.toLowerCase() === lower ||
      role.labelFa.toLowerCase() === lower ||
      role.synonyms.some((s) => s.toLowerCase() === lower)
    ) {
      return { valid: true, code: role.code, labelFa: role.labelFa };
    }
  }
  return {
    valid: false,
    code: '',
    labelFa: '',
    error: `فیلد مسئول فقط باید یکی از نقش‌های مجاز سازمانی باشد (ثبت نام افراد مجاز نیست): «${clean}» معتبر نیست.`,
  };
}

// =========================================================================
// 5-STATE WORKFLOW & STRICT ALLOWED TRANSITIONS
// =========================================================================

export const CORRECTIVE_ACTION_STATUS_LABELS: Record<CorrectiveActionStatusCode, string> = {
  proposed: 'پیشنهادی',
  approved: 'تأییدشده',
  in_progress: 'در حال اجرا',
  done: 'انجام‌شده',
  rejected: 'تأییدنشده',
};

export const ALLOWED_STATUS_TRANSITIONS: Record<
  CorrectiveActionStatusCode,
  ReadonlyArray<CorrectiveActionStatusCode>
> = {
  proposed: ['approved', 'rejected'],
  approved: ['in_progress', 'rejected'],
  in_progress: ['done'],
  done: [],
  rejected: [],
};

export function normalizeActionStatusCode(
  rawStatusCode?: string | null,
  rawStatusLabel?: string | null
): CorrectiveActionStatusCode {
  const code = (rawStatusCode || '').trim().toLowerCase();
  if (
    code === 'proposed' ||
    code === 'approved' ||
    code === 'in_progress' ||
    code === 'done' ||
    code === 'rejected'
  ) {
    return code;
  }
  const text = (rawStatusLabel || rawStatusCode || '').trim().toLowerCase();
  if (text.includes('تأییدنشده') || text.includes('رد') || text === 'rejected') return 'rejected';
  if (text.includes('تأییدشده') || text === 'approved') return 'approved';
  if (text.includes('در حال اجرا') || text === 'in_progress') return 'in_progress';
  if (text.includes('انجام') || text.includes('تکمیل') || text === 'done') return 'done';
  return 'proposed';
}

export function mapStatusCodeToLegacyPgStatus(
  statusCode: CorrectiveActionStatusCode
): 'open' | 'in_progress' | 'done' | 'overdue' {
  if (statusCode === 'done') return 'done';
  if (statusCode === 'in_progress') return 'in_progress';
  return 'open';
}

export function validateStatusTransition(
  fromStatus: CorrectiveActionStatusCode,
  toStatus: CorrectiveActionStatusCode
): { allowed: boolean; message?: string } {
  if (fromStatus === toStatus) {
    return { allowed: true };
  }
  const allowedTargets = ALLOWED_STATUS_TRANSITIONS[fromStatus] || [];
  if (allowedTargets.includes(toStatus)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    message: `تغییر وضعیت از «${CORRECTIVE_ACTION_STATUS_LABELS[fromStatus]}» به «${CORRECTIVE_ACTION_STATUS_LABELS[toStatus]}» مجاز نیست.`,
  };
}

// =========================================================================
// COHRA RESIDUAL RISK FORMULA & ALARP WARNING
// =========================================================================

export interface ResidualRiskCalculation {
  er: number;
  hr: number;
  score: number; // 1..5 via ceil(sqrt(ER * HR))
  levelRank: 1 | 2 | 3 | 4 | 5;
  levelLabelFa: string;
  alarpWarning: boolean;
  alarpWarningMessage: string | null;
}

export function calculateCohraResidualRisk(erInput: number, hrInput: number): ResidualRiskCalculation {
  const erNum = Number(erInput);
  const hrNum = Number(hrInput);
  if (!Number.isInteger(erNum) || erNum < 1 || erNum > 5) {
    throw new Error('مقدار ER باقی‌مانده باید عدد صحیح بین ۱ تا ۵ باشد.');
  }
  if (!Number.isInteger(hrNum) || hrNum < 1 || hrNum > 5) {
    throw new Error('مقدار HR باقی‌مانده باید عدد صحیح بین ۱ تا ۵ باشد.');
  }

  const rawScore = Math.ceil(Math.sqrt(erNum * hrNum));
  const score = Math.max(1, Math.min(5, rawScore));
  const levelRank = score as 1 | 2 | 3 | 4 | 5;
  const levelLabelFa =
    score >= 5
      ? 'خیلی بالا'
      : score === 4
      ? 'بالا'
      : score === 3
      ? 'متوسط'
      : score === 2
      ? 'پایین'
      : 'ناچیز';
  const alarpWarning = score > 2;
  const alarpWarningMessage = alarpWarning
    ? 'بازبرآورد و بررسی ALARP: امتیاز ریسک باقی‌مانده بالاتر از ۲ است.'
    : null;

  return {
    er: erNum,
    hr: hrNum,
    score,
    levelRank,
    levelLabelFa,
    alarpWarning,
    alarpWarningMessage,
  };
}

// =========================================================================
// AUTOMATIC DUE DATE (due_date_auto)
// =========================================================================

export function isAboveOel(measuredValue: number | null | undefined, oel: number | null | undefined): boolean {
  return (
    measuredValue !== null &&
    measuredValue !== undefined &&
    Number.isFinite(Number(measuredValue)) &&
    oel !== null &&
    oel !== undefined &&
    Number.isFinite(Number(oel)) &&
    Number(oel) > 0 &&
    Number(measuredValue) > Number(oel)
  );
}

export function computeAutoDueDays(params: {
  initialScore?: number | null;
  initialLevelRank?: number | null;
  controlLevelCode: ControlHierarchyCode;
  measuredValue?: number | null;
  oel?: number | null;
  applyLimitOelCap?: boolean;
}): number {
  const effectiveRisk = Math.max(
    Number(params.initialScore) || 0,
    Number(params.initialLevelRank) || 1
  );
  const isHighRisk = effectiveRisk >= 4;
  const isEngineeringOrHigher = ENGINEERING_OR_HIGHER_CODES.has(params.controlLevelCode);

  let days: number;
  if (isHighRisk) {
    days = isEngineeringOrHigher ? 90 : 30;
  } else {
    days = isEngineeringOrHigher ? 120 : 60;
  }

  const shouldApplyOelCap = params.applyLimitOelCap !== false;
  if (shouldApplyOelCap && isAboveOel(params.measuredValue, params.oel)) {
    days = Math.min(days, 30);
  }

  return days;
}

export function addDaysIso(baseDate: Date | string, days: number): string {
  const d = typeof baseDate === 'string' ? new Date(baseDate) : new Date(baseDate.getTime());
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function computeAutoDueDateIso(params: {
  initialScore?: number | null;
  initialLevelRank?: number | null;
  controlLevelCode: ControlHierarchyCode;
  measuredValue?: number | null;
  oel?: number | null;
  applyLimitOelCap?: boolean;
  baseDate?: Date | string;
}): { dueDays: number; dueDateAuto: string } {
  const dueDays = computeAutoDueDays(params);
  const dueDateAuto = addDaysIso(params.baseDate || new Date(), dueDays);
  return { dueDays, dueDateAuto };
}

// =========================================================================
// INITIAL SEEDED CONTROL RULES
// =========================================================================

export const DEFAULT_CARCINOGEN_KEYWORDS = [
  'بنزن',
  'benzene',
  'وینیل کلراید',
  'vinyl chloride',
  '1,3-butadiene',
  '1.3-butadiene',
  '1و3بوتادین',
  'بوتادین',
  'بوتا دی‌ان',
  'فرمالدئید',
  'formaldehyde',
  'هیدرازین',
  'hydrazine',
  'آسکارل',
  'ascarel',
  'pcb',
  'سیلیس',
  'silica',
  'آزبست',
  'asbestos',
];

export const DEFAULT_CONTROL_RULES_SEED: ReadonlyArray<{
  code: string;
  title: string;
  conditionJson: Record<string, unknown>;
  messageFa: string;
  kind: 'requirement' | 'restriction';
  appliesTo: string;
  isActive: boolean;
}> = [
  {
    code: 'R-HIER-01',
    title: 'الزام اقدام مهندسی یا بالاتر برای ریسک ۴ و بالاتر',
    conditionJson: {
      type: 'min_control_level_for_risk',
      minRiskScore: 4,
      requiredControlLevels: ['eliminate', 'substitute', 'engineering'],
    },
    messageFa:
      'برای ردیف ریسک با سطح ۴ یا بالاتر، دست‌کم یک اقدام با سطح کنترل حذف، جایگزینی یا مهندسی الزامی است.',
    kind: 'requirement',
    appliesTo: 'all',
    isActive: true,
  },
  {
    code: 'R-PPE-04',
    title: 'ممنوعیت بسنده‌کردن به PPE در ریسک ۴ و بالاتر',
    conditionJson: {
      type: 'forbid_ppe_only_for_risk',
      minRiskScore: 4,
      blockedControlLevel: 'ppe',
      higherControlLevels: ['eliminate', 'substitute', 'engineering', 'administrative'],
    },
    messageFa:
      'در ریسک ۴ یا بالاتر، تجهیزات حفاظت فردی (PPE) به‌تنهایی کافی نیست و ثبت نهایی بدون اقدام بالاتر ممنوع است.',
    kind: 'restriction',
    appliesTo: 'all',
    isActive: true,
  },
  {
    code: 'R-LIM-02',
    title: 'مهلت حداکثر ۳۰ روز در مواجهه بالاتر از حد مجاز (OEL)',
    conditionJson: {
      type: 'max_due_days_when_above_oel',
      maxDueDays: 30,
    },
    messageFa:
      'مواجهه بیشتر از حد مجاز (OEL) است؛ مهلت اقدام اولیه نباید از ۳۰ روز بیشتر باشد.',
    kind: 'requirement',
    appliesTo: 'all',
    isActive: true,
  },
  {
    code: 'R-CARC-01',
    title: 'الزام کنترل در منبع برای عوامل سرطان‌زا',
    conditionJson: {
      type: 'carcinogen_source_control',
      requiredControlLevels: ['eliminate', 'substitute', 'engineering'],
      hCodes: ['H350', 'H350I', 'H351', 'H340'],
      keywords: DEFAULT_CARCINOGEN_KEYWORDS,
    },
    messageFa:
      'برای عامل سرطان‌زا، ثبت دست‌کم یک اقدام کنترل در منبع (حذف، جایگزینی یا کنترل مهندسی) الزامی است.',
    kind: 'requirement',
    appliesTo: 'chemical',
    isActive: true,
  },
  {
    code: 'R-NOISE-03',
    title: 'الزام پایش شنوایی‌سنجی و حفاظت شنوایی در صدای ≥ ۸۵ dBA',
    conditionJson: {
      type: 'noise_threshold_monitoring_and_ppe',
      minDbA: 85,
      noiseKeywords: ['صدا', 'تراز فشار صوت', 'noise', 'db', 'dba'],
      hearingKeywords: ['شنوایی', 'گوشی', 'ایرمف', 'ایرپلاگ', 'ادیومتری', 'شنوایی‌سنجی', 'حفاظت شنوایی'],
    },
    messageFa:
      'در صدای ۸۵ دسی‌بل (dBA) یا بیشتر، تعریف اقدام پایش (شنوایی‌سنجی) و حفاظت شنوایی الزامی است.',
    kind: 'requirement',
    appliesTo: 'physical',
    isActive: true,
  },
  {
    code: 'R-ERGO-01',
    title: 'الزام اقدام اصلاحی ظرف ۶۰ روز برای ارگونومی با ریسک ۳+',
    conditionJson: {
      type: 'ergonomic_max_due_days',
      minRiskScore: 3,
      maxDueDays: 60,
    },
    messageFa:
      'برای ردیف‌های ارگونومی با سطح ریسک ۳ یا بالاتر، ثبت اقدام اصلاحی با مهلت حداکثر ۶۰ روز الزامی است.',
    kind: 'requirement',
    appliesTo: 'ergonomic',
    isActive: true,
  },
];

// =========================================================================
// PURE RULE EVALUATOR (Reads rule definitions from DB rows)
// =========================================================================

export interface RiskRowForRules {
  factorResultId: number;
  category: string;
  factorKey: string;
  factorName: string;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  unitOfMeasure: string | null;
  initialScore: number | null;
  initialLevelRank: number | null;
  hazardCode: string | null;
  consequence: string | null;
}

export interface ActionCandidateForRules {
  id: string;
  title: string;
  description?: string | null;
  controlLevelCode: ControlHierarchyCode;
  statusCode: CorrectiveActionStatusCode;
  dueDate?: string | null;
  dueDateAuto?: string | null;
  createdAt?: string | null;
}

function parseMeasuredDbA(riskRow: RiskRowForRules): number | null {
  if (riskRow.measuredValue !== null && riskRow.measuredValue !== undefined && Number.isFinite(Number(riskRow.measuredValue))) {
    return Number(riskRow.measuredValue);
  }
  const text = (riskRow.measuredText || '').trim();
  if (!text) return null;
  const m = text.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function normalizeDateOnlyInput(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function computeActionDueDaysFromCreation(action: ActionCandidateForRules): number | null {
  const effectiveDueStr = normalizeDateOnlyInput(action.dueDate || action.dueDateAuto);
  if (!effectiveDueStr) return null;
  const dueMs = new Date(effectiveDueStr + 'T00:00:00Z').getTime();
  const baseDateStr =
    normalizeDateOnlyInput(action.createdAt) || new Date().toISOString().slice(0, 10);
  const baseMs = new Date(baseDateStr + 'T00:00:00Z').getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(baseMs)) return null;
  return Math.round((dueMs - baseMs) / (24 * 60 * 60 * 1000));
}

export function evaluateControlRulesForRiskRow(params: {
  rules: ReadonlyArray<ControlRuleRecord>;
  riskRow: RiskRowForRules;
  actionsForRisk: ReadonlyArray<ActionCandidateForRules>;
  carcinogenKeywordsFromAgents?: ReadonlyArray<string>;
}): ControlRuleViolation[] {
  const { rules, riskRow, actionsForRisk, carcinogenKeywordsFromAgents = [] } = params;
  const activeActions = actionsForRisk.filter((a) => a.statusCode !== 'rejected');
  const effectiveRisk = Math.max(
    Number(riskRow.initialScore) || 0,
    Number(riskRow.initialLevelRank) || 1
  );

  const violations: ControlRuleViolation[] = [];

  for (const rule of rules) {
    if (!rule.isActive) continue;
    if (rule.appliesTo !== 'all' && rule.appliesTo !== riskRow.category) continue;

    const cond = (rule.conditionJson || {}) as Record<string, unknown>;
    const condType = String(cond.type || '');
    let violated = false;

    if (condType === 'min_control_level_for_risk') {
      const minRiskScore = Number(cond.minRiskScore ?? 4);
      const requiredLevels = Array.isArray(cond.requiredControlLevels)
        ? cond.requiredControlLevels.map(String)
        : ['eliminate', 'substitute', 'engineering'];

      if (effectiveRisk >= minRiskScore) {
        const hasHigher = activeActions.some((a) => requiredLevels.includes(a.controlLevelCode));
        if (!hasHigher) violated = true;
      }
    } else if (condType === 'forbid_ppe_only_for_risk') {
      const minRiskScore = Number(cond.minRiskScore ?? 4);
      const blockedLevel = String(cond.blockedControlLevel ?? 'ppe');
      const higherLevels = Array.isArray(cond.higherControlLevels)
        ? cond.higherControlLevels.map(String)
        : ['eliminate', 'substitute', 'engineering', 'administrative'];

      if (effectiveRisk >= minRiskScore && activeActions.length > 0) {
        const hasPpe = activeActions.some((a) => a.controlLevelCode === blockedLevel);
        const hasHigher = activeActions.some((a) => higherLevels.includes(a.controlLevelCode));
        if (hasPpe && !hasHigher) violated = true;
      }
    } else if (condType === 'max_due_days_when_above_oel') {
      const maxDueDays = Number(cond.maxDueDays ?? 30);
      if (isAboveOel(riskRow.measuredValue, riskRow.oel)) {
        if (activeActions.length === 0) {
          violated = true;
        } else {
          const hasTimelyInitialAction = activeActions.some((a) => {
            const dueDays = computeActionDueDaysFromCreation(a);
            return dueDays !== null && dueDays <= maxDueDays;
          });
          if (!hasTimelyInitialAction) violated = true;
        }
      }
    } else if (condType === 'carcinogen_source_control') {
      const requiredLevels = Array.isArray(cond.requiredControlLevels)
        ? cond.requiredControlLevels.map(String)
        : ['eliminate', 'substitute', 'engineering'];
      const hCodes = Array.isArray(cond.hCodes)
        ? cond.hCodes.map((x) => String(x).toUpperCase())
        : ['H350', 'H350I', 'H351', 'H340'];
      const keywords = Array.from(
        new Set([
          ...(Array.isArray(cond.keywords) ? cond.keywords.map((x) => String(x).toLowerCase()) : []),
          ...carcinogenKeywordsFromAgents.map((x) => x.toLowerCase()),
        ])
      ).filter(Boolean);

      const hCodeText = (riskRow.hazardCode || '').toUpperCase();
      const searchText = `${riskRow.factorName} ${riskRow.factorKey} ${riskRow.consequence || ''}`.toLowerCase();
      const isCarcinogen =
        hCodes.some((hc) => hCodeText.includes(hc)) ||
        keywords.some((kw) => searchText.includes(kw));

      if (isCarcinogen) {
        const hasSourceControl = activeActions.some((a) =>
          requiredLevels.includes(a.controlLevelCode)
        );
        if (!hasSourceControl) violated = true;
      }
    } else if (condType === 'noise_threshold_monitoring_and_ppe') {
      const minDbA = Number(cond.minDbA ?? 85);
      const noiseKeywords = Array.isArray(cond.noiseKeywords)
        ? cond.noiseKeywords.map((x) => String(x).toLowerCase())
        : ['صدا', 'تراز فشار صوت', 'noise', 'db', 'dba'];
      const hearingKeywords = Array.isArray(cond.hearingKeywords)
        ? cond.hearingKeywords.map((x) => String(x).toLowerCase())
        : ['شنوایی', 'گوشی', 'ایرمف', 'ایرپلاگ', 'ادیومتری', 'شنوایی‌سنجی'];

      const factorText = `${riskRow.factorName} ${riskRow.factorKey} ${riskRow.unitOfMeasure || ''}`.toLowerCase();
      const isNoise =
        riskRow.factorKey.toLowerCase().includes('noise') ||
        noiseKeywords.some((kw) => factorText.includes(kw));
      const dba = parseMeasuredDbA(riskRow);

      if (isNoise && dba !== null && dba >= minDbA) {
        const hasMonitoring = activeActions.some((a) => a.controlLevelCode === 'monitoring');
        const ppeProtectionKeywords = ['گوشی', 'ایرمف', 'ایرپلاگ', 'ایرماف', 'حفاظت شنوایی'];
        const hasHearingPpe = activeActions.some(
          (a) =>
            a.controlLevelCode === 'ppe' ||
            (a.controlLevelCode !== 'monitoring' &&
              (ppeProtectionKeywords.some((kw) => `${a.title} ${a.description || ''}`.toLowerCase().includes(kw)) ||
                hearingKeywords.some((kw) => `${a.title} ${a.description || ''}`.toLowerCase().includes(kw))))
        );
        if (!hasMonitoring || !hasHearingPpe) violated = true;
      }
    } else if (condType === 'ergonomic_max_due_days') {
      const minRiskScore = Number(cond.minRiskScore ?? 3);
      const maxDueDays = Number(cond.maxDueDays ?? 60);

      if (riskRow.category === 'ergonomic' && effectiveRisk >= minRiskScore) {
        if (activeActions.length === 0) {
          violated = true;
        } else {
          const hasTimelyAction = activeActions.some((a) => {
            const dueDays = computeActionDueDaysFromCreation(a);
            return dueDays !== null && dueDays <= maxDueDays;
          });
          if (!hasTimelyAction) violated = true;
        }
      }
    }

    if (violated) {
      violations.push({
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleTitle: rule.title,
        kind: rule.kind,
        appliesTo: rule.appliesTo,
        factorResultId: riskRow.factorResultId,
        factorName: riskRow.factorName,
        messageFa: rule.messageFa,
        blocking: rule.kind === 'requirement' || rule.code === 'R-PPE-04',
      });
    }
  }

  return violations;
}

// =========================================================================
// DB-BACKED RULE LOADING & EVALUATION
// =========================================================================

export async function loadActiveControlRulesFromDb(): Promise<ControlRuleRecord[]> {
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
    WHERE is_active = TRUE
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

export async function loadCarcinogenNamesFromAgentsTable(): Promise<string[]> {
  try {
    const rows = await executeSql<{
      name: string;
      english_name: string | null;
      cas_or_standard: string | null;
      default_consequences: unknown;
      description: string | null;
    }>(`
      SELECT name, english_name, cas_or_standard, default_consequences, description
      FROM harmful_agents;
    `);
    const names: string[] = [];
    for (const r of rows) {
      const hay = `${r.cas_or_standard || ''} ${JSON.stringify(r.default_consequences || [])} ${r.description || ''}`;
      if (/سرطان|iarc\s*group\s*1|carcin|h350|h340/i.test(hay)) {
        if (r.name) names.push(r.name.trim());
        if (r.english_name) names.push(r.english_name.trim());
      }
    }
    return names;
  } catch {
    return [];
  }
}

export async function evaluateRulesForRiskRowFromDb(
  factorResultId: number,
  extraCandidateActions: ReadonlyArray<ActionCandidateForRules> = []
): Promise<ControlRuleViolation[]> {
  const [rules, carcinogenNames, riskRows, linkedActions] = await Promise.all([
    loadActiveControlRulesFromDb(),
    loadCarcinogenNamesFromAgentsTable(),
    executeSql<{
      id: number;
      category: string;
      factor_key: string;
      factor_name: string;
      measured_value: string | number | null;
      measured_text: string | null;
      oel: string | number | null;
      unit_of_measure: string | null;
      initial_score: string | number | null;
      initial_level_rank: number | null;
      hazard_code: string | null;
      consequence: string | null;
    }>(
      `
      SELECT
        id, category::text AS category, factor_key, factor_name,
        measured_value, measured_text, oel, unit_of_measure,
        initial_score, initial_level_rank, hazard_code, consequence
      FROM risk_factor_results
      WHERE id = $1
      LIMIT 1;
      `,
      [factorResultId]
    ),
    executeSql<{
      id: string;
      title: string;
      description: string | null;
      control_level_code: string | null;
      control_level: string;
      status_code: string | null;
      status: string;
      due_date: string | null;
      due_date_auto: string | null;
      created_at: string | null;
    }>(
      `
      SELECT DISTINCT
        ca.id, ca.title, ca.description, ca.control_level_code, ca.control_level,
        ca.status_code, ca.status::text AS status,
        TO_CHAR(ca.due_date, 'YYYY-MM-DD') AS due_date,
        TO_CHAR(ca.due_date_auto, 'YYYY-MM-DD') AS due_date_auto,
        TO_CHAR(ca.created_at, 'YYYY-MM-DD') AS created_at
      FROM corrective_actions ca
      LEFT JOIN action_risk_link arl ON arl.action_id = ca.id
      WHERE ca.factor_result_id = $1 OR arl.factor_result_id = $1;
      `,
      [factorResultId]
    ),
  ]);

  if (riskRows.length === 0) return [];
  const rr = riskRows[0];
  const riskRow: RiskRowForRules = {
    factorResultId: Number(rr.id),
    category: rr.category,
    factorKey: rr.factor_key,
    factorName: rr.factor_name,
    measuredValue: rr.measured_value !== null && rr.measured_value !== undefined ? Number(rr.measured_value) : null,
    measuredText: rr.measured_text,
    oel: rr.oel !== null && rr.oel !== undefined ? Number(rr.oel) : null,
    unitOfMeasure: rr.unit_of_measure,
    initialScore: rr.initial_score !== null && rr.initial_score !== undefined ? Number(rr.initial_score) : null,
    initialLevelRank:
      rr.initial_level_rank !== null && rr.initial_level_rank !== undefined
        ? Number(rr.initial_level_rank)
        : null,
    hazardCode: rr.hazard_code,
    consequence: rr.consequence,
  };

  const mergedActionsMap = new Map<string, ActionCandidateForRules>();
  for (const a of linkedActions) {
    mergedActionsMap.set(a.id, {
      id: a.id,
      title: a.title,
      description: a.description,
      controlLevelCode: normalizeControlLevelCode(a.control_level_code, a.control_level),
      statusCode: normalizeActionStatusCode(a.status_code, a.status),
      dueDate: a.due_date,
      dueDateAuto: a.due_date_auto,
      createdAt: a.created_at,
    });
  }
  for (const c of extraCandidateActions) {
    mergedActionsMap.set(c.id, c);
  }

  return evaluateControlRulesForRiskRow({
    rules,
    riskRow,
    actionsForRisk: Array.from(mergedActionsMap.values()),
    carcinogenKeywordsFromAgents: carcinogenNames,
  });
}

export async function evaluateRulesForActionFromDb(
  actionId: string,
  candidateOverride?: Partial<ActionCandidateForRules> & { factorResultIds?: number[] }
): Promise<ControlRuleViolation[]> {
  const actionRows = await executeSql<{
    id: string;
    title: string;
    description: string | null;
    control_level_code: string | null;
    control_level: string;
    status_code: string | null;
    status: string;
    factor_result_id: number | null;
    due_date: string | null;
    due_date_auto: string | null;
    created_at: string | null;
  }>(
    `
    SELECT
      id, title, description, control_level_code, control_level,
      status_code, status::text AS status, factor_result_id,
      TO_CHAR(due_date, 'YYYY-MM-DD') AS due_date,
      TO_CHAR(due_date_auto, 'YYYY-MM-DD') AS due_date_auto,
      TO_CHAR(created_at, 'YYYY-MM-DD') AS created_at
    FROM corrective_actions
    WHERE id = $1
    LIMIT 1;
    `,
    [actionId]
  );

  const linkRows = await executeSql<{ factor_result_id: number | null }>(
    `SELECT factor_result_id FROM action_risk_link WHERE action_id = $1 AND factor_result_id IS NOT NULL;`,
    [actionId]
  );

  const factorIds = new Set<number>(candidateOverride?.factorResultIds || []);
  for (const lr of linkRows) {
    if (lr.factor_result_id) factorIds.add(Number(lr.factor_result_id));
  }
  if (actionRows[0]?.factor_result_id) {
    factorIds.add(Number(actionRows[0].factor_result_id));
  }

  if (factorIds.size === 0) return [];

  const overrideList: ActionCandidateForRules[] = actionRows[0]
    ? [
        {
          id: actionRows[0].id,
          title: candidateOverride?.title ?? actionRows[0].title,
          description: candidateOverride?.description ?? actionRows[0].description,
          controlLevelCode:
            candidateOverride?.controlLevelCode ??
            normalizeControlLevelCode(
              actionRows[0].control_level_code,
              actionRows[0].control_level
            ),
          statusCode:
            candidateOverride?.statusCode ??
            normalizeActionStatusCode(actionRows[0].status_code, actionRows[0].status),
          dueDate: candidateOverride?.dueDate ?? actionRows[0].due_date,
          dueDateAuto: candidateOverride?.dueDateAuto ?? actionRows[0].due_date_auto,
          createdAt: candidateOverride?.createdAt ?? actionRows[0].created_at,
        },
      ]
    : [];

  const allViolations: ControlRuleViolation[] = [];
  for (const fid of factorIds) {
    const v = await evaluateRulesForRiskRowFromDb(fid, overrideList);
    allViolations.push(...v);
  }
  return allViolations;
}
