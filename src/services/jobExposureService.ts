import {
  ExposureComplexItem,
  ExposureUnitItem,
  ExposureJobItem,
  ExposureJobActivity,
  JobCohraWorksheetData,
  HsePdfPreviewResponse,
  HsePdfPreviewJobItem,
  HsePdfCommitReport,
} from '../types';
import { apiFetch } from './authService';

export interface JobHistorySummaryEntry {
  currentVersion: number;
  lastChangedAt: string;
  lastEventType: string;
  totalEvents: number;
  hasRealChanges: boolean;
}

export interface ExposureHierarchyPayload {
  complexes: ExposureComplexItem[];
  units: ExposureUnitItem[];
  jobs: ExposureJobItem[];
  jobHistorySummaries?: Record<string, JobHistorySummaryEntry>;
}

export async function fetchExposureHierarchy(): Promise<ExposureHierarchyPayload> {
  const res = await apiFetch('/api/exposure-management');
  if (!res.ok) throw new Error('خطا در دریافت داده‌های مدیریت مواجهه مشاغل');
  return res.json();
}

export async function createExposureComplex(data: Partial<ExposureComplexItem>): Promise<ExposureComplexItem> {
  const res = await apiFetch('/api/exposure-management/complexes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ایجاد مجتمع');
  return json.complex;
}

export async function updateExposureComplex(id: string, data: Partial<ExposureComplexItem>): Promise<ExposureComplexItem> {
  const res = await apiFetch(`/api/exposure-management/complexes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ویرایش مجتمع');
  return json.complex;
}

export async function deleteExposureComplex(id: string): Promise<void> {
  const res = await apiFetch(`/api/exposure-management/complexes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || 'خطا در حذف مجتمع');
  }
}

export async function createExposureUnit(data: Partial<ExposureUnitItem>): Promise<ExposureUnitItem> {
  const res = await apiFetch('/api/exposure-management/units', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ایجاد واحد');
  return json.unit;
}

export async function updateExposureUnit(id: string, data: Partial<ExposureUnitItem>): Promise<ExposureUnitItem> {
  const res = await apiFetch(`/api/exposure-management/units/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ویرایش واحد');
  return json.unit;
}

export async function deleteExposureUnit(id: string): Promise<void> {
  const res = await apiFetch(`/api/exposure-management/units/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || 'خطا در حذف واحد');
  }
}

export async function createExposureJob(data: Partial<ExposureJobItem>): Promise<ExposureJobItem> {
  const res = await apiFetch('/api/exposure-management/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ثبت شغل');
  return json.job;
}

export async function updateExposureJob(id: string, data: Partial<ExposureJobItem>): Promise<ExposureJobItem> {
  const res = await apiFetch(`/api/exposure-management/jobs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ویرایش شغل و مشخصات مواجهه');
  return json.job;
}

export async function saveJobActivitiesAndCohra(
  id: string,
  activities: ExposureJobActivity[],
  cohraWorksheet: JobCohraWorksheetData
): Promise<ExposureJobItem> {
  return updateExposureJob(id, { activities, cohraWorksheet });
}

export async function deleteExposureJob(id: string): Promise<void> {
  const res = await apiFetch(`/api/exposure-management/jobs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || 'خطا در حذف شغل');
  }
}

export interface ExcelImportRow {
  complex: string;
  unit: string;
  jobTitle: string;
  roleType?: string;
  workType?: string;
  workerCount?: number;
  segGroup?: string;
  exposureAgents?: string[];
  exposureDurationHours?: string;
  existingControls?: string;
  exposureNotes?: string;
}

export interface SafeImportSummaryResponse {
  batchId: string;
  matchedJobsCount: number;
  queuedUnitsCount: number;
  queuedJobsCount: number;
  unmatchedComplexes: Array<{ rowIndex: number; complexName: string; unitName: string; jobTitle: string }>;
  queuedUnits: Array<{
    rowIndex: number;
    complexId: string;
    complexName: string;
    unitName: string;
    suggestedUnitName: string | null;
    queueId: number;
  }>;
  queuedJobs: Array<{
    rowIndex: number;
    complexName: string;
    unitName: string;
    jobTitle: string;
    candidateJobTitle: string | null;
    score: number;
    reason: string;
    queueId: number;
  }>;
  createdCount: number;
}

export async function importExposureExcelRows(
  rows: ExcelImportRow[],
  mode: 'merge' | 'replace' = 'merge'
): Promise<
  ExposureHierarchyPayload & {
    importedJobsCount: number;
    safeImport?: SafeImportSummaryResponse;
  }
> {
  const res = await apiFetch('/api/exposure-management/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rows, mode }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در ورود اطلاعات از اکسل');
  return json;
}

export interface JobReviewQueueItem {
  id: number;
  complexId: string | null;
  complexName: string;
  unitId: string | null;
  unitName: string;
  profileJobId: string;
  profileJobTitle: string;
  profileHeadcount: number;
  candidateOfficialJobId: string | null;
  candidateOfficialJobTitle: string | null;
  candidateOfficialHeadcount: number | null;
  candidatesSummary: string;
  matchScore: number;
  matchReasonRaw: string;
  reasonTags: string[];
  reasonLabel: string;
  riskRowCount: number;
  status: string;
}

export interface JobReviewQueueResponse {
  items: JobReviewQueueItem[];
  totalPending: number;
  reasonCounts: Array<{ reason: string; count: number; approvableCount: number }>;
  complexCounts: Array<{ complexId: string; complexName: string; count: number }>;
}

export async function fetchJobReviewQueue(): Promise<JobReviewQueueResponse> {
  const res = await apiFetch('/api/exposure-management/job-review-queue');
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در دریافت صف بررسی مشاغل');
  return json;
}

export async function bulkApproveJobReviewQueue(payload: {
  reason: string;
  complexId?: string;
  confirm: true;
}): Promise<{
  batchId: string;
  approvedCount: number;
  mergedJobsCount: number;
  movedActivitiesCount: number;
  movedAssessmentsCount: number;
  skippedCount: number;
  auditRowsWritten: number;
}> {
  const res = await apiFetch('/api/exposure-management/job-review-queue/bulk-approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'خطا در تأیید گروهی صف بررسی مشاغل');
  return json;
}

export interface HsePdfUploadPayload {
  fileId: string;
  fileName: string;
  base64Data: string;
  mimeType: string;
}

export interface HsePdfTargetResolutionResponse {
  complexId: string;
  complexName: string;
  unitResolution: HsePdfPreviewResponse['unitResolution'];
  existingJobsCount: number;
}

export interface HsePdfSingleExtractResponse {
  complexId: string;
  complexName: string;
  unitResolution: HsePdfPreviewResponse['unitResolution'];
  splitByDash: boolean;
  item: HsePdfPreviewJobItem;
}

export class HsePdfApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'HsePdfApiError';
    this.status = status;
  }
}

export async function resolveHsePdfTarget(params: {
  complexIdOrName: string;
  unitName: string;
}): Promise<HsePdfTargetResolutionResponse> {
  const res = await apiFetch('/api/exposure-management/pdf-import/resolve-target', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new HsePdfApiError(json.error || 'خطا در بررسی مجتمع و واحد مقصد', res.status);
  }
  return json as HsePdfTargetResolutionResponse;
}

export async function extractSingleHsePdf(params: {
  complexIdOrName: string;
  unitName: string;
  splitByDash: boolean;
  file: HsePdfUploadPayload;
}): Promise<HsePdfSingleExtractResponse> {
  const res = await apiFetch('/api/exposure-management/pdf-import/extract-single', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new HsePdfApiError(
      json.error || `خطا در استخراج فایل «${params.file.fileName}»`,
      res.status
    );
  }
  return json as HsePdfSingleExtractResponse;
}

export async function previewHsePdfImport(params: {
  complexIdOrName: string;
  unitName: string;
  splitByDash: boolean;
  files: HsePdfUploadPayload[];
}): Promise<HsePdfPreviewResponse> {
  const res = await apiFetch('/api/exposure-management/pdf-import/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'خطا در پیش‌نمایش فایل‌های شناسنامه PDF');
  return json as HsePdfPreviewResponse;
}

export async function commitHsePdfImport(params: {
  complexId: string;
  unitResolutionMode: 'use_existing' | 'create_new';
  existingUnitId?: string;
  newUnitName?: string;
  splitByDash: boolean;
  items: HsePdfPreviewJobItem[];
}): Promise<HsePdfCommitReport> {
  const res = await apiFetch('/api/exposure-management/pdf-import/commit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'خطا در ثبت نهایی شناسنامه‌های PDF');
  return json.report as HsePdfCommitReport;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildHsePdfReportCsv(report: HsePdfCommitReport): string {
  const headers = [
    'نام فایل',
    'عنوان شغل',
    'وضعیت عملیات',
    'تعداد فعالیت ذخیره شده',
    'مواجهه اضافه شده',
    'مواجهه بروز شده',
    'موارد نیازمند بازبینی',
    'پرچم‌ها',
    'عوامل سفارشی خارج از فهرست',
    'پیام خطا',
  ];

  const actionLabel = (a: string) => {
    switch (a) {
      case 'created':
        return 'شغل جدید ایجاد شد';
      case 'updated':
        return 'شغل موجود بروزرسانی شد';
      case 'skipped':
        return 'رد شد';
      case 'failed':
        return 'ناموفق';
      default:
        return a;
    }
  };

  const rows = report.itemReports.map((r) => [
    r.fileName,
    r.jobTitle,
    actionLabel(r.action),
    r.activitiesSaved,
    r.exposuresAdded,
    r.exposuresUpdated,
    r.reviewItemsCount,
    r.flags.join(' | '),
    r.customAgents.map((c) => `${c.category}:${c.agentName}`).join(' | '),
    r.errorMessage || '',
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export interface JobHistoryItem {
  id: number;
  jobId: string;
  versionNo: number;
  batchId: string | null;
  eventType: string;
  eventTypeLabelFa: string;
  entityType: string;
  entityTypeLabelFa: string;
  entityId: string | null;
  fieldName: string | null;
  fieldLabelFa: string | null;
  oldValue: string | null;
  newValue: string | null;
  summaryFa: string;
  reason: string | null;
  source: string;
  sourceLabelFa: string;
  originJobId: string | null;
  originJobTitle: string | null;
  isFromMergedSourceJob: boolean;
  actorUserId: number | null;
  actorUsername: string | null;
  actorRole: string;
  createdAt: string;
}

export interface JobHistoryResponse {
  success: boolean;
  job: {
    id: string;
    title: string;
    complexId: string;
    complexName: string;
    unitId: string;
    unitName: string;
    isActive: boolean;
    mergedIntoJobId: string | null;
    currentVersion: number;
  };
  mergedSourceJobs: Array<{ id: string; title: string }>;
  totalCount: number;
  items: JobHistoryItem[];
  facets: {
    eventTypes: Array<{ value: string; label: string }>;
    entityTypes: Array<{ value: string; label: string }>;
    actors: string[];
    sources: Array<{ value: string; label: string }>;
  };
}

export interface JobHistoryFilters {
  eventType?: string;
  entityType?: string;
  actor?: string;
  source?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export async function fetchJobChangeHistory(
  jobId: string,
  filters: JobHistoryFilters = {}
): Promise<JobHistoryResponse> {
  const params = new URLSearchParams();
  if (filters.eventType) params.set('eventType', filters.eventType);
  if (filters.entityType) params.set('entityType', filters.entityType);
  if (filters.actor) params.set('actor', filters.actor);
  if (filters.source) params.set('source', filters.source);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.search) params.set('search', filters.search);
  const qs = params.toString();
  const url = `/api/exposure-management/jobs/${encodeURIComponent(jobId)}/history${qs ? `?${qs}` : ''}`;
  const res = await apiFetch(url);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || 'خطا در دریافت سوابق تغییرات شناسنامه شغل');
  }
  return json as JobHistoryResponse;
}

