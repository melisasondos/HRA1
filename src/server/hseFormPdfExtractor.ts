import zlib from 'zlib';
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
  type RawExtractedHseExposureRow,
  type RawExtractedHseForm,
} from '../services/hseFormPdfImportService.ts';
import {
  resolveComplexStrict,
  resolveUnitForComplex,
} from '../services/hseFormPdfImportService.ts';
import { normalizeJobTitleForMatching } from '../services/jobDeduplicationMatcher.ts';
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
import {
  buildJobHistoryBatchId,
  type JobChangeActorContext,
} from './jobChangeHistoryService.ts';

const MAX_FILES_PER_BATCH = 30;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const EXTRACTION_CONCURRENCY = 4;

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
  buffer: Buffer;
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
  const header = buf.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new HsePdfValidationError(`فایل «${fileName}» یک PDF معتبر نیست.`);
  }

  return { fileName, buffer: buf };
}

function decodePdfTextToken(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function decodeUtf16BeHex(hexStr: string): string {
  const clean = hexStr.replace(/\s+/g, '');
  if (clean.length < 4 || clean.length % 4 !== 0) return '';
  const bytes = Buffer.from(clean, 'hex');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    // UTF-16BE with BOM
    const chars: string[] = [];
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code >= 0x20) chars.push(String.fromCharCode(code));
    }
    return chars.join('');
  }
  return '';
}

function extractTextFromPdfBufferOffline(pdfBuffer: Buffer): string {
  const rawAscii = pdfBuffer.toString('latin1');
  const collectedSegments: string[] = [];

  // 1) Collect decompressed FlateDecode streams & raw content streams
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawAscii)) !== null) {
    const streamBodyLatin1 = match[1];
    const headerSlice = rawAscii.slice(Math.max(0, match.index - 220), match.index);
    const streamBuf = Buffer.from(streamBodyLatin1, 'latin1');

    let decodedContent = '';
    if (/\/FlateDecode/i.test(headerSlice)) {
      try {
        decodedContent = zlib.inflateSync(streamBuf).toString('utf8');
      } catch {
        try {
          decodedContent = zlib.inflateRawSync(streamBuf).toString('utf8');
        } catch {
          decodedContent = '';
        }
      }
    } else {
      decodedContent = streamBodyLatin1;
    }

    if (!decodedContent) continue;

    // Extract text strings inside BT...ET blocks or literal PDF strings
    const literalRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    let litMatch: RegExpExecArray | null;
    while ((litMatch = literalRegex.exec(decodedContent)) !== null) {
      const txt = decodePdfTextToken(litMatch[1]).trim();
      if (txt) collectedSegments.push(txt);
    }

    const tjArrayRegex = /\[([^\]]+)\]\s*TJ/g;
    let arrMatch: RegExpExecArray | null;
    while ((arrMatch = tjArrayRegex.exec(decodedContent)) !== null) {
      const inner = arrMatch[1];
      const parts: string[] = [];
      const partRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]+)>/g;
      let pm: RegExpExecArray | null;
      while ((pm = partRegex.exec(inner)) !== null) {
        if (pm[1]) parts.push(decodePdfTextToken(pm[1]));
        else if (pm[2]) parts.push(decodeUtf16BeHex(pm[2]));
      }
      const joined = parts.join('').trim();
      if (joined) collectedSegments.push(joined);
    }

    const hexRegex = /<([0-9A-Fa-f\s]{8,})>\s*Tj/g;
    let hexMatch: RegExpExecArray | null;
    while ((hexMatch = hexRegex.exec(decodedContent)) !== null) {
      const txt = decodeUtf16BeHex(hexMatch[1]).trim();
      if (txt) collectedSegments.push(txt);
    }
  }

  // Fallback: direct UTF-8 readable Persian/ASCII lines if uncompressed plain text exists
  if (collectedSegments.length === 0) {
    const utf8Text = pdfBuffer.toString('utf8');
    const persianLines = utf8Text.match(/[\u0600-\u06FFa-zA-Z0-9\s:،؛.\-\/()]{6,}/g) || [];
    for (const line of persianLines) {
      const trimmed = line.trim();
      if (trimmed && !/^\/[A-Za-z]+/.test(trimmed) && !trimmed.includes('endobj')) {
        collectedSegments.push(trimmed);
      }
    }
  }

  return normalizePersianText(collectedSegments.join('\n'));
}

function parseIntegerAfterLabel(text: string, regex: RegExp): number | null {
  const m = text.match(regex);
  if (!m || !m[1]) return null;
  const digits = m[1]
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[^\d.]/g, '');
  const n = Number(digits);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function parseHseFormFromExtractedText(
  extractedText: string,
  harmfulAgents: HsePdfTargetContext['harmfulAgents']
): RawExtractedHseForm {
  const cleanText = extractedText.trim();
  const hasMeaningfulContent = /[\u0621-\u06FF]{3,}/.test(cleanText);
  if (!hasMeaningfulContent || cleanText.length < 25) {
    throw new HsePdfValidationError(
      'فایل PDF فاقد لایه متنی استاندارد قابل استخراج است (برای فایل‌های اسکن‌شده در حالت آفلاین، ورود از طریق اکسل یا ثبت دستی کاربرگ استفاده کنید).',
      422
    );
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const jobMatch = cleanText.match(/(?:عنوان\s*شغل|نام\s*شغل|شغل)\s*[:：]\s*([^\n]+)/);
  const jobTitle = jobMatch?.[1]?.trim() || '';

  const dutiesMatch = cleanText.match(
    /(?:شرح\s*وظایف|فعالیت‌های\s*شغلی)\s*[:：]\s*([\s\S]{5,600}?)(?=\n(?:عوامل|جدول|تجهیزات|سایر)|$)/
  );
  const dutiesText = dutiesMatch?.[1]?.trim() || '';

  const form: RawExtractedHseForm = {
    formCode: 'HSE-605-F02',
    jobTitle: jobTitle || undefined,
    totalWorkers: parseIntegerAfterLabel(cleanText, /(?:تعداد\s*شاغلین|مجموع\s*شاغلین|کل\s*پرسنل)\s*[:：]?\s*([۰-۹0-9]+)/),
    officialWorkers: parseIntegerAfterLabel(cleanText, /(?:رسمی)\s*[:：]?\s*([۰-۹0-9]+)/),
    contractorWorkers: parseIntegerAfterLabel(cleanText, /(?:پیمانکار|قراردادی)\s*[:：]?\s*([۰-۹0-9]+)/),
    subcontractorWorkers: parseIntegerAfterLabel(cleanText, /(?:فرعی|حجمی)\s*[:：]?\s*([۰-۹0-9]+)/),
    dailyWorkHours: parseIntegerAfterLabel(cleanText, /(?:ساعت\s*کار\s*روزانه)\s*[:：]?\s*([۰-۹0-9]+)/),
    dutiesText: dutiesText || undefined,
    physical: [],
    chemical: [],
    ergonomic: [],
    biological: [],
    psychosocial: [],
    specialConditions: [],
    ppeItems: [],
  };

  // Match known harmful agents from catalog when present in extracted text lines
  const seenAgentKeys = new Set<string>();
  for (const agent of harmfulAgents) {
    const agentNorm = normalizeCompareKey(agent.name);
    if (!agentNorm || agentNorm.length < 2) continue;
    const matchedLine = lines.find((ln) => normalizeCompareKey(ln).includes(agentNorm));
    if (!matchedLine) continue;
    const cat = agent.category as FiveHazardCategory;
    if (!FIVE_CATEGORIES_ORDER.includes(cat)) continue;
    const dedup = `${cat}:${agentNorm}`;
    if (seenAgentKeys.has(dedup)) continue;
    seenAgentKeys.add(dedup);

    const row: RawExtractedHseExposureRow = {
      agentName: agent.name,
      evaluation: /مطلوب/.test(matchedLine)
        ? 'مطلوب'
        : /نامطلوب|بحرانی|بالا/.test(matchedLine)
        ? 'نامطلوب'
        : '',
      existingControls: matchedLine.length > agent.name.length + 4 ? matchedLine : '',
    };
    (form[cat] as RawExtractedHseExposureRow[]).push(row);
  }

  return form;
}

async function extractSinglePdfOffline(buffer: Buffer, harmfulAgents: HsePdfTargetContext['harmfulAgents']): Promise<RawExtractedHseForm> {
  const extractedText = extractTextFromPdfBufferOffline(buffer);
  return parseHseFormFromExtractedText(extractedText, harmfulAgents);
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

export interface LoadedOrgAliases {
  complexAliases: Array<{ complexId: string; aliasName: string }>;
  unitAliases: Array<{ unitId: string; aliasName: string; sourceComplexId: string | null }>;
  jobAliases: Array<{ jobId: string; aliasTitle: string; sourceUnitId: string | null }>;
}

export async function loadOrgAliasesFromDb(): Promise<LoadedOrgAliases> {
  try {
    await initLocalPostgresDatabase();
    await ensureRelationalCohraSchema();
    const [cRows, uRows, jRows] = await Promise.all([
      executeSql<{ complex_id: string; alias_name: string }>(
        `SELECT complex_id, alias_name FROM complex_alias;`
      ),
      executeSql<{ unit_id: string; alias_name: string; source_complex_id: string | null }>(
        `SELECT unit_id, alias_name, source_complex_id FROM unit_alias;`
      ),
      executeSql<{ job_id: string; alias_title: string; source_unit_id: string | null }>(
        `SELECT job_id, alias_title, source_unit_id FROM job_alias;`
      ),
    ]);
    return {
      complexAliases: cRows.map((r) => ({ complexId: r.complex_id, aliasName: r.alias_name })),
      unitAliases: uRows.map((r) => ({
        unitId: r.unit_id,
        aliasName: r.alias_name,
        sourceComplexId: r.source_complex_id,
      })),
      jobAliases: jRows.map((r) => ({
        jobId: r.job_id,
        aliasTitle: r.alias_title,
        sourceUnitId: r.source_unit_id,
      })),
    };
  } catch {
    return { complexAliases: [], unitAliases: [], jobAliases: [] };
  }
}

/**
 * Shared strict target resolution for both single-PDF and batch unit imports.
 * Never creates a new complex. Recognizes complex_alias and unit_alias when provided.
 */
export function resolveHsePdfTargetContext(params: {
  complexIdOrName: string;
  unitName: string;
  aliases?: LoadedOrgAliases;
}): HsePdfTargetContext {
  const hierarchy = localDb.getExposureHierarchy();
  const complex = resolveComplexStrict(
    params.complexIdOrName,
    hierarchy.complexes,
    params.aliases?.complexAliases
  );
  const unitResolution = resolveUnitForComplex(
    params.unitName,
    complex.id,
    hierarchy.units,
    params.aliases?.unitAliases
  );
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
 * Shared single-PDF extraction + dry-run preview builder (100% Offline local text parser).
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

  try {
    const { buffer } = decodeAndValidatePdfBase64(file);
    const rawForm = await extractSinglePdfOffline(buffer, harmfulAgents);

    return buildPreviewJobItemFromRawForm({
      fileId,
      fileName: safeFileName,
      raw: rawForm,
      existingJobsInUnit,
      harmfulAgents,
      splitByDash: Boolean(splitByDash),
    });
  } catch (err) {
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
  const aliases = await loadOrgAliasesFromDb();
  const ctx = resolveHsePdfTargetContext({
    complexIdOrName: params.complexIdOrName,
    unitName: params.unitName,
    aliases,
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

  const aliases = await loadOrgAliasesFromDb();
  const ctx = resolveHsePdfTargetContext({ complexIdOrName, unitName, aliases });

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
  historyContext?: JobChangeActorContext;
}

export async function commitSingleHsePdfJob(params: {
  complexId: string;
  complexName: string;
  targetUnit: ExposureUnitItem;
  splitByDash: boolean;
  item: HsePdfPreviewJobItem;
  aliases?: LoadedOrgAliases;
  historyContext?: JobChangeActorContext;
}): Promise<ReturnType<typeof applyPreviewJobToJobRecord>> {
  const { complexId, complexName, targetUnit, splitByDash, item, aliases, historyContext } = params;

  const latestHierarchy = localDb.getExposureHierarchy();
  const companyNames = latestHierarchy.complexes.map((c) => c.name);
  const targetJobKey = normalizeCompareKey(item.jobTitle);
  const normalizedTargetJob = normalizeJobTitleForMatching(item.jobTitle, {
    unitNames: [targetUnit.name],
    companyNames,
  });

  const unitJobs = latestHierarchy.jobs.filter(
    (j) => j.complexId === complexId && j.unitId === targetUnit.id
  );
  const aliasMatchedJobId = aliases?.jobAliases.find((a) => {
    const targetJob = unitJobs.find((j) => j.id === a.jobId);
    if (!targetJob) return false;
    return (
      normalizeJobTitleForMatching(a.aliasTitle, {
        unitNames: [targetUnit.name],
        companyNames,
      }) === normalizedTargetJob
    );
  })?.jobId;

  const existingJob =
    (item.existingJobId
      ? unitJobs.find((j) => j.id === item.existingJobId)
      : undefined) ||
    unitJobs.find((j) => normalizeCompareKey(j.title) === targetJobKey) ||
    unitJobs.find(
      (j) =>
        normalizeJobTitleForMatching(j.title, {
          unitNames: [targetUnit.name],
          companyNames,
        }) === normalizedTargetJob
    ) ||
    (aliasMatchedJobId ? unitJobs.find((j) => j.id === aliasMatchedJobId) : undefined);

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

  const effectiveHistoryCtx: JobChangeActorContext = {
    source: 'pdf_import',
    reason: `ایمپورت شناسنامه PDF از فایل «${item.fileName || item.jobTitle}»`,
    ...historyContext,
  };

  await syncSingleJobWithActivitiesToPostgres(applied.job, {
    complexName,
    unitName: targetUnit.name,
    unitCreated: false,
    historyContext: effectiveHistoryCtx,
  });

  if (applied.job.cohraWorksheet) {
    await syncJobCohraWorksheetToRelational(applied.job, {
      idempotent: true,
      complexName,
      unitName: targetUnit.name,
      historyContext: effectiveHistoryCtx,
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
  const aliases = await loadOrgAliasesFromDb();
  const complex = resolveComplexStrict(complexId, hierarchy.complexes, aliases.complexAliases);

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
    const unitRes = resolveUnitForComplex(
      cleanNewName,
      complex.id,
      hierarchy.units,
      aliases.unitAliases
    );
    const alreadyExists =
      unitRes.matchType === 'exact' && unitRes.exactUnitId
        ? hierarchy.units.find((u) => u.id === unitRes.exactUnitId)
        : hierarchy.units.find(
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

  const batchHistoryCtx: JobChangeActorContext = {
    source: 'pdf_import',
    batchId: input.historyContext?.batchId || buildJobHistoryBatchId('pdf-import'),
    actorUserId: input.historyContext?.actorUserId ?? null,
    actorUsername: input.historyContext?.actorUsername ?? null,
    actorRole: input.historyContext?.actorRole || 'expert',
  };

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
        aliases,
        historyContext: batchHistoryCtx,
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
