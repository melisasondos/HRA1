import { ThinkingLevel, Type, type Schema } from '@google/genai';
import { getGeminiClient } from './geminiService.ts';
import { localDb } from '../db/localDb.ts';
import { executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  ensureRelationalCohraSchema,
  syncJobCohraWorksheetToRelational,
  syncSingleJobWithActivitiesToPostgres,
} from '../db/relationalCohraSync.ts';
import {
  applyPreviewJobToJobRecord,
  buildCreatedExposureUnit,
  buildPreviewJobItemFromRawForm,
  normalizeCompareKey,
  normalizePersianText,
  resolveComplexStrict,
  resolveUnitForComplex,
  type RawExtractedHseForm,
} from '../services/hseFormPdfImportService.ts';
import type {
  ExposureUnitItem,
  FiveHazardCategory,
  HsePdfCommitItemReport,
  HsePdfCommitReport,
  HsePdfPreviewJobItem,
  HsePdfPreviewResponse,
} from '../types.ts';
import {
  createInitialJobWorksheet,
  FIVE_CATEGORIES_ORDER,
} from '../db/cohraExposureCatalog.ts';

const GEMINI_PDF_MODEL = 'gemini-4-hydrogen';
const PER_PDF_TIMEOUT_MS = 60_000;
const MAX_FILES_PER_BATCH = 30;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const EXTRACTION_CONCURRENCY = 3;

export class HsePdfValidationError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'HsePdfValidationError';
    this.statusCode = statusCode;
  }
}

export class HsePdfServiceConfigError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'HsePdfServiceConfigError';
    this.statusCode = statusCode;
  }
}

export interface IncomingPdfFileInput {
  fileId?: string;
  fileName: string;
  base64Data: string;
  mimeType?: string;
}

const EXPOSURE_ROW_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    rowNumber: { type: Type.INTEGER, nullable: true },
    agentName: { type: Type.STRING, nullable: true },
    exposureType: { type: Type.STRING, nullable: true },
    durationText: { type: Type.STRING, nullable: true },
    exposureAmount: { type: Type.STRING, nullable: true },
    oelLimit: { type: Type.STRING, nullable: true },
    evaluation: { type: Type.STRING, nullable: true },
    existingControls: { type: Type.STRING, nullable: true },
    requiredControls: { type: Type.STRING, nullable: true },
  },
};

const SPECIAL_CONDITION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    factor: { type: Type.STRING },
    existingControls: { type: Type.STRING, nullable: true },
    requiredControls: { type: Type.STRING, nullable: true },
  },
  required: ['factor'],
};

const HSE_FORM_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    formCode: { type: Type.STRING, nullable: true },
    jobTitle: { type: Type.STRING, nullable: true },
    totalWorkers: { type: Type.INTEGER, nullable: true },
    maleWorkers: { type: Type.INTEGER, nullable: true },
    femaleWorkers: { type: Type.INTEGER, nullable: true },
    officialWorkers: { type: Type.INTEGER, nullable: true },
    contractorWorkers: { type: Type.INTEGER, nullable: true },
    subcontractorWorkers: { type: Type.INTEGER, nullable: true },
    dailyWorkHours: { type: Type.NUMBER, nullable: true },
    weeklyWorkHours: { type: Type.NUMBER, nullable: true },
    unitWorkType: { type: Type.STRING, nullable: true },
    dutiesText: { type: Type.STRING, nullable: true },
    physical: { type: Type.ARRAY, items: EXPOSURE_ROW_SCHEMA },
    chemical: { type: Type.ARRAY, items: EXPOSURE_ROW_SCHEMA },
    ergonomic: { type: Type.ARRAY, items: EXPOSURE_ROW_SCHEMA },
    biological: { type: Type.ARRAY, items: EXPOSURE_ROW_SCHEMA },
    psychosocial: { type: Type.ARRAY, items: EXPOSURE_ROW_SCHEMA },
    specialConditions: { type: Type.ARRAY, items: SPECIAL_CONDITION_SCHEMA },
    ppeItems: { type: Type.ARRAY, items: { type: Type.STRING } },
    workClothes: { type: Type.STRING, nullable: true },
    mainAccidentFactor: { type: Type.STRING, nullable: true },
    measurementReference: { type: Type.STRING, nullable: true },
    measurementCompany: { type: Type.STRING, nullable: true },
    measurementDate: { type: Type.STRING, nullable: true },
    occupationalDiseaseSummary: { type: Type.STRING, nullable: true },
    nonOccupationalDiseaseSummary: { type: Type.STRING, nullable: true },
    preparedDate: { type: Type.STRING, nullable: true },
    lastReviewDate: { type: Type.STRING, nullable: true },
  },
  required: [
    'physical',
    'chemical',
    'ergonomic',
    'biological',
    'psychosocial',
    'specialConditions',
    'ppeItems',
  ],
};

const HSE_FORM_SYSTEM_INSTRUCTION = [
  'شما متخصص استخراج دقیق داده‌های ساختاریافته از فرم استاندارد فارسی راست‌به‌چپ «شناسنامه بهداشت حرفه‌ای شغل (HSE-605-F02)» هستید.',
  'صفحه PDF را به‌صورت بصری و ستون‌به‌ستون بخوانید (لایه متنی خام ممکن است معکوس یا مخدوش باشد؛ ملاک فقط تصویر چیدمان جدول است).',
  'قواعد قطعی بدون توهم‌سازی:',
  '1) فقط مقادیری را استخراج کنید که واقعاً در فرم پر شده‌اند. ردیف‌های خالی یا دارای خط تیره (-، --، ---) یا نقطه‌چین (..، ...) را نادیده بگیرید.',
  '2) در جدول عوامل فیزیکی و شیمیایی: فقط ردیف‌هایی را برگردانید که حداقل یکی از ستون‌های مدت مواجهه، میزان مواجهه، حد مجاز، ارزیابی، اقدامات کنترلی موجود یا مورد نیاز آن پر باشد. اگر فقط نام عامل پیش‌چاپ‌شده باشد و بقیه ستون‌ها خالی/نقطه/خط‌تیره باشند، آن ردیف را برنگردانید.',
  '3) در جدول عوامل ارگونومیکی: فقط ستون‌های عامل زیان‌آور، مدت مواجهه، اقدامات کنترلی موجود و اقدامات کنترلی مورد نیاز وجود دارند؛ میزان مواجهه، حد مجاز و ارزیابی را خالی ("") بگذارید. ردیف‌هایی که در ستون مدت مواجهه و کنترل‌ها فقط عدد «0» یا خط تیره دارند را برنگردانید.',
  '4) در جدول عوامل بیولوژیکی: ستون‌ها شامل ردیف، عامل، نوع، میزان مواجهه، مدت مواجهه، اقدامات کنترلی موجود و مورد نیاز است.',
  '5) در جدول عوامل روانی (مانند کار انفرادی، نوبتکاری، اقماری، شبکاری دائم): مقدار مدت/وضعیت شیفت (مانند «2 ساعت ناپیوسته» یا «12 ساعته») را در durationText و متن ستون توضیح (مانند «جاب روتیشن») را در existingControls قرار دهید. ردیف‌های خالی یا دارای نقطه‌چین (..، ---) را برنگردانید.',
  '6) در بخش «سایر عوامل و یا شرایط ویژه» (مانند دید کامل رنگ‌ها، رانندگی، کار در ارتفاع): فقط زمانی ردیف برگردانید که ستون اقدامات کنترلی موجود یا مورد نیاز آن واقعاً پر شده باشد.',
  '7) مقدار ستون «ارزیابی» را عیناً و بدون تفسیر برگردانید (مثلاً "مطلوب"، "1"، "3"). هرگز "1" را به "مطلوب" تبدیل نکنید.',
  '8) برای «تجهیزات حفاظت فردی مورد نیاز این شغل» (ppeItems): فقط اقلامی را که واقعاً مقدار یا علامت دارند بنویسید (مثل «گوشی حفاظتی: ایر پلاگ-ایرماف»، «لباس کار: دوتیکه»، «کلاه ایمنی: معمولی»، «کفش ایمنی: معمولی»، «ماسک: سه لایه بهداشتی»). اقلام بدون مقدار یا دارای "-" (مثل «کمربند ایمنی: -») را نیاورید.',
  '9) برای «مهم‌ترین عامل حادثه‌ساز در شغل»: اگر کنار یکی از گزینه‌ها مقدار، تیک یا علامت ستاره (*، ***، ****) نوشته شده است، نام همان گزینه را بیاورید (مثلاً «پاشش مواد شیمیایی») و نه صرفاً علامت ستاره؛ اگر همه خالی هستند رشته خالی ("") برگردانید.',
  '10) منع مطلق اطلاعات هویتی (PII): هرگز نام و نام خانوادگی تهیه‌کننده، تأییدکننده یا نام پرسنل را نخوانید و در هیچ فیلدی وارد نکنید.',
  '11) اگر ردیفی دارای داده واقعی در ستون‌های مقدار/مدت/ارزیابی/کنترل است ولی نام عامل آن ناخوانا یا خالی است، agentName را "" بگذارید تا سیستم آن را علامت‌گذاری کند.',
].join('\n');

const HSE_FORM_USER_PROMPT =
  'تصویر فرم شناسنامه بهداشت حرفه‌ای شغل (HSE-605-F02) پیوست است. تمام بخش‌های هدر شغلی، شرح وظایف، پنج جدول عوامل زیان‌آور (فیزیکی، شیمیایی، ارگونومیکی، بیولوژیکی، روانی)، شرایط ویژه و فوتر غیرهویتی را دقیقاً مطابق اسکیمای JSON برگردانید.';

function stripDataUrlPrefix(rawBase64: string): string {
  const trimmed = String(rawBase64 || '').trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function decodeAndValidatePdfBase64(file: IncomingPdfFileInput): {
  fileName: string;
  cleanBase64: string;
} {
  const fileName = String(file.fileName || '').trim() || 'document.pdf';
  if (!file.base64Data || typeof file.base64Data !== 'string') {
    throw new HsePdfValidationError(`محتوای فایل «${fileName}» ارسال نشده است.`);
  }
  const cleanBase64 = stripDataUrlPrefix(file.base64Data);
  if (!cleanBase64) {
    throw new HsePdfValidationError(`فایل «${fileName}» خالی است.`);
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(cleanBase64, 'base64');
  } catch {
    throw new HsePdfValidationError(`فرمت Base64 فایل «${fileName}» معتبر نیست.`);
  }

  if (buf.length === 0) {
    throw new HsePdfValidationError(`فایل «${fileName}» فاقد داده است.`);
  }
  if (buf.length > MAX_PDF_BYTES) {
    throw new HsePdfValidationError(
      `حجم فایل «${fileName}» بیش از حد مجاز (${Math.round(MAX_PDF_BYTES / (1024 * 1024))} مگابایت) است.`
    );
  }
  // PDF magic bytes %PDF-
  const header = buf.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new HsePdfValidationError(`فایل «${fileName}» یک PDF معتبر نیست.`);
  }

  return { fileName, cleanBase64 };
}

function getHttpStatusFromError(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const anyErr = err as Record<string, unknown>;
  if (typeof anyErr.status === 'number') return anyErr.status;
  if (typeof anyErr.statusCode === 'number') return anyErr.statusCode;
  if (anyErr.cause && typeof anyErr.cause === 'object') {
    const c = anyErr.cause as Record<string, unknown>;
    if (typeof c.status === 'number') return c.status;
  }
  return null;
}

function isRetryableGeminiError(err: unknown): boolean {
  const status = getHttpStatusFromError(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('resource_exhausted') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed')
  );
}

function isFatalConfigOrAuthError(err: unknown): boolean {
  if (err instanceof HsePdfServiceConfigError) return true;
  const status = getHttpStatusFromError(err);
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('api_key_invalid') ||
    msg.includes('permission_denied') ||
    msg.includes('gemini_api_key')
  );
}

async function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeRawFormFromPii(raw: Record<string, unknown>): RawExtractedHseForm {
  const cloned: Record<string, unknown> = { ...raw };
  const forbiddenKeys = [
    'preparerName',
    'preparedBy',
    'reviewerName',
    'reviewedBy',
    'approverName',
    'approvedBy',
    'employeeNames',
    'workerNames',
    'staffNames',
  ];
  for (const key of forbiddenKeys) {
    delete cloned[key];
  }
  return cloned as unknown as RawExtractedHseForm;
}

async function extractSinglePdfWithGemini(cleanBase64: string): Promise<RawExtractedHseForm> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new HsePdfServiceConfigError(
      'کلید GEMINI_API_KEY روی سرور پیکربندی نشده است؛ استخراج شناسنامه PDF در دسترس نیست.'
    );
  }

  let lastError: unknown;
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const apiPromise = ai.models.generateContent({
        model: GEMINI_PDF_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: cleanBase64,
              },
            },
            {
              text: HSE_FORM_USER_PROMPT,
            },
          ],
        },
        config: {
          systemInstruction: HSE_FORM_SYSTEM_INSTRUCTION,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
          },
          responseMimeType: 'application/json',
          responseSchema: HSE_FORM_RESPONSE_SCHEMA,
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('زمان پردازش PDF بیش از ۶۰ ثانیه طول کشید (Timeout).')),
          PER_PDF_TIMEOUT_MS
        )
      );

      const response = await Promise.race([apiPromise, timeoutPromise]);
      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('مدل پاسخ ساختاری خالی برای این PDF برگرداند.');
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('خروجی JSON استخراج‌شده از PDF نامعتبر است.');
      }

      return sanitizeRawFormFromPii(parsed);
    } catch (err) {
      lastError = err;
      if (isFatalConfigOrAuthError(err)) {
        throw err;
      }
      if (attempt < maxAttempts && isRetryableGeminiError(err)) {
        await sleepMs(1000 * Math.pow(2, attempt - 1));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('خطای ناشناخته در خواندن شناسنامه PDF');
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

export interface HsePdfTargetContext {
  complex: ReturnType<typeof resolveComplexStrict>;
  unitResolution: ReturnType<typeof resolveUnitForComplex>;
  existingJobsInUnit: ReturnType<typeof localDb.getExposureHierarchy>['jobs'];
  harmfulAgents: ReturnType<typeof localDb.getAllHarmfulAgents>;
}

/**
 * Shared strict target resolution for both single-PDF and batch unit imports.
 * Never creates a new complex.
 */
export function resolveHsePdfTargetContext(params: {
  complexIdOrName: string;
  unitName: string;
}): HsePdfTargetContext {
  const hierarchy = localDb.getExposureHierarchy();
  const complex = resolveComplexStrict(params.complexIdOrName, hierarchy.complexes);
  const unitResolution = resolveUnitForComplex(params.unitName, complex.id, hierarchy.units);
  const harmfulAgents = localDb.getAllHarmfulAgents();

  const existingJobsInUnit =
    unitResolution.matchType === 'exact' && unitResolution.exactUnitId
      ? hierarchy.jobs.filter((j) => j.unitId === unitResolution.exactUnitId)
      : [];

  return {
    complex,
    unitResolution,
    existingJobsInUnit,
    harmfulAgents,
  };
}

/**
 * Shared single-PDF extraction + dry-run preview builder.
 * Reused identically by single-job mode, /extract-single progressive mode, and batch /preview mode.
 */
export async function extractAndPreviewSingleHsePdf(params: {
  file: IncomingPdfFileInput;
  index?: number;
  existingJobsInUnit: HsePdfTargetContext['existingJobsInUnit'];
  harmfulAgents: HsePdfTargetContext['harmfulAgents'];
  splitByDash?: boolean;
}): Promise<HsePdfPreviewJobItem> {
  const {
    file,
    index = 0,
    existingJobsInUnit,
    harmfulAgents,
    splitByDash = false,
  } = params;

  const fileId = String(file.fileId || `PDF-${index + 1}-${Date.now().toString(36)}`);
  const safeFileName = String(file.fileName || `document_${index + 1}.pdf`).trim();

  if (!getGeminiClient()) {
    throw new HsePdfServiceConfigError(
      'کلید GEMINI_API_KEY روی سرور تنظیم نشده است. استخراج شناسنامه PDF بدون دسترسی سرور امکان‌پذیر نیست.'
    );
  }

  try {
    const { cleanBase64 } = decodeAndValidatePdfBase64(file);
    const rawForm = await extractSinglePdfWithGemini(cleanBase64);

    return buildPreviewJobItemFromRawForm({
      fileId,
      fileName: safeFileName,
      raw: rawForm,
      existingJobsInUnit,
      harmfulAgents,
      splitByDash: Boolean(splitByDash),
    });
  } catch (err) {
    if (err instanceof HsePdfServiceConfigError || isFatalConfigOrAuthError(err)) {
      throw err;
    }
    const message =
      err instanceof Error ? err.message : 'خطا در استخراج اطلاعات از فایل PDF';

    return {
      fileId,
      fileName: safeFileName,
      fileTitleCleaned: safeFileName.replace(/\.pdf$/i, ''),
      usedFormTitleFallback: false,
      formJobTitle: '',
      jobTitle: safeFileName.replace(/\.pdf$/i, ''),
      existingJobWillReuse: false,
      workerCount: null,
      officialWorkers: null,
      contractorWorkers: null,
      subcontractorWorkers: null,
      dailyWorkHours: null,
      dutiesText: '',
      activityTitle: '',
      splitActivityTitles: [],
      status: 'error',
      flags: ['خطای خواندن فایل'],
      errorMessage: message,
      skip: true,
      exposures: [],
      categoryCounts: {
        physical: 0,
        chemical: 0,
        ergonomic: 0,
        biological: 0,
        psychosocial: 0,
      },
      metadata: {
        formCode: 'HSE-605-F02',
        ppeItems: [],
        specialConditions: [],
      },
    };
  }
}

export async function previewSingleHsePdfJob(params: {
  complexIdOrName: string;
  unitName: string;
  splitByDash?: boolean;
  file: IncomingPdfFileInput;
}): Promise<{
  complexId: string;
  complexName: string;
  unitResolution: HsePdfTargetContext['unitResolution'];
  splitByDash: boolean;
  item: HsePdfPreviewJobItem;
}> {
  if (!params.file || typeof params.file !== 'object') {
    throw new HsePdfValidationError('فایل PDF ارسال نشده است.');
  }
  const ctx = resolveHsePdfTargetContext({
    complexIdOrName: params.complexIdOrName,
    unitName: params.unitName,
  });

  const item = await extractAndPreviewSingleHsePdf({
    file: params.file,
    index: 0,
    existingJobsInUnit: ctx.existingJobsInUnit,
    harmfulAgents: ctx.harmfulAgents,
    splitByDash: Boolean(params.splitByDash),
  });

  return {
    complexId: ctx.complex.id,
    complexName: ctx.complex.name,
    unitResolution: ctx.unitResolution,
    splitByDash: Boolean(params.splitByDash),
    item,
  };
}

export async function previewHsePdfBatch(params: {
  complexIdOrName: string;
  unitName: string;
  splitByDash?: boolean;
  files: IncomingPdfFileInput[];
}): Promise<HsePdfPreviewResponse> {
  const { complexIdOrName, unitName, splitByDash = false, files } = params;

  if (!Array.isArray(files) || files.length === 0) {
    throw new HsePdfValidationError('حداقل یک فایل PDF شناسنامه باید انتخاب شود.');
  }
  if (files.length > MAX_FILES_PER_BATCH) {
    throw new HsePdfValidationError(
      `حداکثر ${MAX_FILES_PER_BATCH} فایل PDF در هر نوبت درون‌ریزی مجاز است.`
    );
  }

  const ctx = resolveHsePdfTargetContext({ complexIdOrName, unitName });

  // Pre-verify Gemini API key availability before dispatching batch work
  if (!getGeminiClient()) {
    throw new HsePdfServiceConfigError(
      'کلید GEMINI_API_KEY روی سرور تنظیم نشده است. استخراج شناسنامه PDF بدون دسترسی سرور امکان‌پذیر نیست.'
    );
  }

  const previewItems = await runWithConcurrency(
    files,
    EXTRACTION_CONCURRENCY,
    async (file, idx): Promise<HsePdfPreviewJobItem> =>
      extractAndPreviewSingleHsePdf({
        file,
        index: idx,
        existingJobsInUnit: ctx.existingJobsInUnit,
        harmfulAgents: ctx.harmfulAgents,
        splitByDash: Boolean(splitByDash),
      })
  );

  return {
    complexId: ctx.complex.id,
    complexName: ctx.complex.name,
    unitResolution: ctx.unitResolution,
    splitByDash: Boolean(splitByDash),
    items: previewItems,
  };
}

export interface CommitHsePdfBatchInput {
  complexId: string;
  unitResolutionMode: 'use_existing' | 'create_new';
  existingUnitId?: string;
  newUnitName?: string;
  splitByDash?: boolean;
  items: HsePdfPreviewJobItem[];
}

/**
 * Shared atomic single-job persistence helper (PostgreSQL transaction first, then in-memory sync).
 */
export async function commitSingleHsePdfJob(params: {
  complexId: string;
  complexName: string;
  targetUnit: ExposureUnitItem;
  splitByDash: boolean;
  item: HsePdfPreviewJobItem;
}): Promise<ReturnType<typeof applyPreviewJobToJobRecord>> {
  const { complexId, complexName, targetUnit, splitByDash, item } = params;

  const latestHierarchy = localDb.getExposureHierarchy();
  const targetJobKey = normalizeCompareKey(item.jobTitle);
  const existingJob =
    (item.existingJobId
      ? latestHierarchy.jobs.find(
          (j) => j.id === item.existingJobId && j.unitId === targetUnit.id
        )
      : undefined) ||
    latestHierarchy.jobs.find(
      (j) =>
        j.complexId === complexId &&
        j.unitId === targetUnit.id &&
        normalizeCompareKey(j.title) === targetJobKey
    );

  const applied = applyPreviewJobToJobRecord({
    item,
    complexId,
    unitId: targetUnit.id,
    unitName: targetUnit.name,
    existingJob,
    splitByDash,
  });

  if (Array.isArray(applied.job.activities) && applied.job.activities.length > 0 && !applied.job.cohraWorksheet) {
    applied.job.cohraWorksheet = createInitialJobWorksheet(applied.job);
  }

  // Atomic PostgreSQL transaction FIRST; only commit in-memory/JSON after Postgres commits!
  await syncSingleJobWithActivitiesToPostgres(applied.job, {
    complexName,
    unitName: targetUnit.name,
    unitCreated: false,
  });

  if (applied.job.cohraWorksheet) {
    await syncJobCohraWorksheetToRelational(applied.job, {
      idempotent: true,
      complexName,
      unitName: targetUnit.name,
    });
  }

  localDb.commitExposureJobInMemoryOnly(applied.job);
  return applied;
}

export async function commitHsePdfBatch(
  input: CommitHsePdfBatchInput
): Promise<HsePdfCommitReport> {
  const {
    complexId,
    unitResolutionMode,
    existingUnitId,
    newUnitName,
    splitByDash = false,
    items,
  } = input;

  if (!Array.isArray(items) || items.length === 0) {
    throw new HsePdfValidationError('فهرست مشاغل برای ذخیره خالی است.');
  }

  const hierarchy = localDb.getExposureHierarchy();
  const complex = resolveComplexStrict(complexId, hierarchy.complexes);

  let targetUnit: ExposureUnitItem;
  let unitCreated = false;

  if (unitResolutionMode === 'use_existing') {
    const found = hierarchy.units.find(
      (u) => u.id === existingUnitId && u.complexId === complex.id
    );
    if (!found) {
      throw new HsePdfValidationError(
        'واحد انتخاب‌شده در این مجتمع یافت نشد. لطفاً واحد معتبر انتخاب یا ایجاد کنید.'
      );
    }
    targetUnit = found;
  } else {
    const cleanNewName = normalizePersianText(newUnitName || '');
    if (!cleanNewName) {
      throw new HsePdfValidationError('نام واحد جدید نمی‌تواند خالی باشد.');
    }
    const alreadyExists = hierarchy.units.find(
      (u) =>
        u.complexId === complex.id &&
        normalizeCompareKey(u.name) === normalizeCompareKey(cleanNewName)
    );
    if (alreadyExists) {
      targetUnit = alreadyExists;
    } else {
      targetUnit = buildCreatedExposureUnit(complex.id, cleanNewName, hierarchy.units);
      unitCreated = true;
    }
  }

  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  if (unitCreated) {
    await executeSql(
      `
      INSERT INTO exposure_complexes (id, name, theme_color, created_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (id) DO NOTHING;
      `,
      [complex.id, complex.name, complex.themeColor || 'teal', complex.createdAt || new Date().toISOString()]
    );
    await executeSql(
      `
      INSERT INTO exposure_units (id, complex_id, name, created_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (id) DO NOTHING;
      `,
      [targetUnit.id, complex.id, targetUnit.name, targetUnit.createdAt]
    );
    localDb.commitExposureUnitInMemoryOnly(targetUnit);
  }

  const exposuresByCategory: Record<FiveHazardCategory, number> = {
    physical: 0,
    chemical: 0,
    ergonomic: 0,
    biological: 0,
    psychosocial: 0,
  };
  let exposuresTotal = 0;
  let jobsCreated = 0;
  let jobsReused = 0;
  let jobsSkipped = 0;
  let jobsFailed = 0;
  let activitiesCreated = 0;
  let activitiesUpdated = 0;
  const customAgents: Array<{ category: FiveHazardCategory; agentName: string; jobTitle: string }> = [];
  const reviewItems: Array<{
    jobTitle: string;
    agentName: string;
    category: FiveHazardCategory;
    reason: string;
  }> = [];
  const failedJobs: Array<{ fileName: string; jobTitle: string; error: string }> = [];
  const itemReports: HsePdfCommitItemReport[] = [];

  for (const item of items) {
    if (item.skip || item.status === 'error') {
      jobsSkipped += 1;
      itemReports.push({
        fileId: item.fileId,
        fileName: item.fileName,
        jobTitle: item.jobTitle || item.fileName,
        action: 'skipped',
        activitiesSaved: 0,
        exposuresAdded: 0,
        exposuresUpdated: 0,
        customAgents: [],
        reviewItemsCount: 0,
        flags: [...(item.flags || [])],
        errorMessage: item.errorMessage,
      });
      continue;
    }

    try {
      const applied = await commitSingleHsePdfJob({
        complexId: complex.id,
        complexName: complex.name,
        targetUnit,
        splitByDash: Boolean(splitByDash),
        item,
      });

      if (applied.itemReport.action === 'created') {
        jobsCreated += 1;
      } else {
        jobsReused += 1;
      }
      activitiesCreated += applied.activitiesCreated;
      activitiesUpdated += applied.activitiesUpdated;

      for (const exp of item.exposures) {
        if (FIVE_CATEGORIES_ORDER.includes(exp.category)) {
          exposuresByCategory[exp.category] += 1;
          exposuresTotal += 1;
        }
        if (exp.isCustomAgent) {
          customAgents.push({
            category: exp.category,
            agentName: exp.agentName,
            jobTitle: applied.job.title,
          });
        }
        if (exp.needsReview) {
          reviewItems.push({
            jobTitle: applied.job.title,
            agentName: exp.agentName,
            category: exp.category,
            reason: exp.reviewReason || 'ردیف دارای داده ولی نام عامل خالی/ناخوانا است',
          });
        }
      }

      itemReports.push(applied.itemReport);
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : 'خطای پایگاه داده در ثبت این شغل';
      jobsFailed += 1;
      failedJobs.push({
        fileName: item.fileName,
        jobTitle: item.jobTitle || item.fileName,
        error: errorMsg,
      });
      itemReports.push({
        fileId: item.fileId,
        fileName: item.fileName,
        jobTitle: item.jobTitle || item.fileName,
        action: 'failed',
        activitiesSaved: 0,
        exposuresAdded: 0,
        exposuresUpdated: 0,
        customAgents: [],
        reviewItemsCount: 0,
        flags: [...(item.flags || []), 'خطای ذخیره'],
        errorMessage: errorMsg,
      });
    }
  }

  return {
    complexId: complex.id,
    complexName: complex.name,
    unitId: targetUnit.id,
    unitName: targetUnit.name,
    unitCreated,
    jobsCreated,
    jobsReused,
    jobsSkipped,
    jobsFailed,
    activitiesCreated,
    activitiesUpdated,
    exposuresTotal,
    exposuresByCategory,
    customAgents,
    reviewItems,
    failedJobs,
    itemReports,
  };
}
