import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  FileUp,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ExposureComplexItem,
  ExposureJobItem,
  ExposureUnitItem,
  FiveHazardCategory,
  HsePdfCommitReport,
  HsePdfExtractedExposure,
  HsePdfPreviewJobItem,
  HsePdfPreviewResponse,
} from '../types';
import { CATEGORY_LABELS, FIVE_CATEGORIES_ORDER } from '../db/cohraExposureCatalog';
import {
  buildHsePdfReportCsv,
  commitHsePdfImport,
  extractSingleHsePdf,
  HsePdfApiError,
  HsePdfUploadPayload,
  resolveHsePdfTarget,
} from '../services/jobExposureService';
import { normalizeCompareKey } from '../services/hseFormPdfImportService';

interface HsePdfImportModalProps {
  open: boolean;
  complexes: ExposureComplexItem[];
  units: ExposureUnitItem[];
  jobs?: ExposureJobItem[];
  defaultComplexId?: string;
  defaultUnitName?: string;
  onClose: () => void;
  onImportCompleted: (report: HsePdfCommitReport) => Promise<void> | void;
}

interface QueuedPdfFile {
  fileId: string;
  fileName: string;
  sizeBytes: number;
  base64Data: string;
  mimeType: string;
}

type ModalStep = 'select' | 'preview' | 'saving' | 'report';
type ImportMode = 'batch' | 'single';

const MAX_FILES_BATCH = 30;
const MAX_CONCURRENCY = 3;
const MAX_BYTES_PER_FILE = 10 * 1024 * 1024;

const toFaNum = (n: number | string) =>
  String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${toFaNum(bytes)} B`;
  if (bytes < 1024 * 1024) return `${toFaNum((bytes / 1024).toFixed(1))} KB`;
  return `${toFaNum((bytes / (1024 * 1024)).toFixed(2))} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`خطا در خواندن فایل «${file.name}»`));
    reader.readAsDataURL(file);
  });
}

function computeCategoryCounts(
  exposures: HsePdfExtractedExposure[]
): Record<FiveHazardCategory, number> {
  const counts: Record<FiveHazardCategory, number> = {
    physical: 0,
    chemical: 0,
    ergonomic: 0,
    biological: 0,
    psychosocial: 0,
  };
  for (const exp of exposures) {
    if (counts[exp.category] !== undefined) {
      counts[exp.category] += 1;
    }
  }
  return counts;
}

function getPreviewStatusLabel(status: HsePdfPreviewJobItem['status']): {
  label: string;
  colorClass: string;
} {
  switch (status) {
    case 'ready':
      return { label: 'آماده ثبت', colorClass: 'text-emerald-700' };
    case 'needs_review':
      return { label: 'نیازمند بازبینی', colorClass: 'text-amber-700' };
    case 'no_duties':
      return { label: 'بدون شرح وظایف', colorClass: 'text-sky-700' };
    case 'no_exposures':
      return { label: 'بدون مواجهه ثبت‌شده', colorClass: 'text-slate-600' };
    case 'error':
      return { label: 'خطای خواندن', colorClass: 'text-rose-700' };
    default:
      return { label: status, colorClass: 'text-slate-600' };
  }
}

export const HsePdfImportModal: React.FC<HsePdfImportModalProps> = ({
  open,
  complexes,
  units,
  jobs = [],
  defaultComplexId,
  defaultUnitName,
  onClose,
  onImportCompleted,
}) => {
  const [step, setStep] = useState<ModalStep>('select');
  const [importMode, setImportMode] = useState<ImportMode>('batch');
  const [selectedComplexId, setSelectedComplexId] = useState<string>(
    () => defaultComplexId || complexes[0]?.id || ''
  );
  const [unitNameInput, setUnitNameInput] = useState<string>(() => defaultUnitName || 'HSE');
  const [splitByDash, setSplitByDash] = useState<boolean>(false);
  const [queuedFiles, setQueuedFiles] = useState<QueuedPdfFile[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [extractProgress, setExtractProgress] = useState<{
    completed: number;
    total: number;
    activeFileNames: string[];
  }>({ completed: 0, total: 0, activeFileNames: [] });
  const [previewData, setPreviewData] = useState<HsePdfPreviewResponse | null>(null);
  const [previewItems, setPreviewItems] = useState<HsePdfPreviewJobItem[]>([]);
  const [unitMode, setUnitMode] = useState<'use_existing' | 'create_new'>('create_new');
  const [selectedExistingUnitId, setSelectedExistingUnitId] = useState<string>('');
  const [expandedFileIds, setExpandedFileIds] = useState<Record<string, boolean>>({});
  const [commitReport, setCommitReport] = useState<HsePdfCommitReport | null>(null);
  const [dragging, setDragging] = useState<boolean>(false);
  const [unitDropdownOpen, setUnitDropdownOpen] = useState<boolean>(false);
  const [unitFilterEnabled, setUnitFilterEnabled] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const unitComboboxRef = useRef<HTMLDivElement>(null);
  const unitInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const nextComplexId = defaultComplexId || complexes[0]?.id || '';
    setSelectedComplexId(nextComplexId);
    setUnitNameInput(defaultUnitName || '');
    setUnitDropdownOpen(false);
    setUnitFilterEnabled(false);
  }, [open, defaultComplexId, defaultUnitName, complexes]);

  useEffect(() => {
    if (!unitDropdownOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        unitComboboxRef.current &&
        !unitComboboxRef.current.contains(event.target as Node)
      ) {
        setUnitDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [unitDropdownOpen]);

  const selectedComplex = useMemo(
    () => complexes.find((c) => c.id === selectedComplexId) || complexes[0] || null,
    [complexes, selectedComplexId]
  );

  const unitsInSelectedComplex = useMemo(
    () =>
      selectedComplex
        ? units.filter((u) => u.complexId === selectedComplex.id)
        : [],
    [units, selectedComplex]
  );

  const hasExactUnitMatchInSelectedComplex = useMemo(() => {
    const key = normalizeCompareKey(unitNameInput);
    if (!key) return false;
    return unitsInSelectedComplex.some((u) => normalizeCompareKey(u.name) === key);
  }, [unitsInSelectedComplex, unitNameInput]);

  const orderedUnitOptions = useMemo(() => {
    const queryKey = unitFilterEnabled ? normalizeCompareKey(unitNameInput) : '';
    if (!queryKey) {
      return {
        matched: unitsInSelectedComplex,
        others: [] as ExposureUnitItem[],
      };
    }
    const matched: ExposureUnitItem[] = [];
    const others: ExposureUnitItem[] = [];
    for (const u of unitsInSelectedComplex) {
      if (normalizeCompareKey(u.name).includes(queryKey)) {
        matched.push(u);
      } else {
        others.push(u);
      }
    }
    return { matched, others };
  }, [unitsInSelectedComplex, unitFilterEnabled, unitNameInput]);

  const existingJobsInResolvedUnit = useMemo(() => {
    if (unitMode !== 'use_existing' || !selectedExistingUnitId) return [];
    return jobs.filter((j) => j.unitId === selectedExistingUnitId);
  }, [jobs, unitMode, selectedExistingUnitId]);

  if (!open) return null;

  const maxAllowedFiles = importMode === 'single' ? 1 : MAX_FILES_BATCH;

  const resetAllAndClose = () => {
    if (previewLoading || step === 'saving') return;
    setStep('select');
    setQueuedFiles([]);
    setFileError(null);
    setExtractProgress({ completed: 0, total: 0, activeFileNames: [] });
    setPreviewData(null);
    setPreviewItems([]);
    setExpandedFileIds({});
    setCommitReport(null);
    onClose();
  };

  const handleFilesAdded = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setFileError(null);

    const incoming = Array.from(fileList);
    if (importMode === 'single' && incoming.length > 1) {
      setFileError('در حالت تک‌شغل تنها یک فایل PDF قابل انتخاب است. برای چند فایل حالت دسته‌ای را انتخاب کنید.');
      return;
    }
    if (importMode === 'batch' && queuedFiles.length + incoming.length > MAX_FILES_BATCH) {
      setFileError(`حداکثر ${toFaNum(MAX_FILES_BATCH)} فایل PDF در هر بار درون‌ریزی مجاز است.`);
      return;
    }

    const nextQueued: QueuedPdfFile[] = [];
    const rejectedMessages: string[] = [];

    for (let i = 0; i < incoming.length; i++) {
      const f = incoming[i];
      const isPdf =
        f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        rejectedMessages.push(`«${f.name}» پسوند PDF ندارد.`);
        continue;
      }
      if (f.size <= 0 || f.size > MAX_BYTES_PER_FILE) {
        rejectedMessages.push(`حجم «${f.name}» باید بین ۱ بایت تا ۱۰ مگابایت باشد.`);
        continue;
      }
      try {
        const base64Data = await readFileAsBase64(f);
        nextQueued.push({
          fileId: `UP-${Date.now().toString(36)}-${i}-${Math.floor(Math.random() * 900 + 100)}`,
          fileName: f.name,
          sizeBytes: f.size,
          base64Data,
          mimeType: 'application/pdf',
        });
      } catch (err) {
        rejectedMessages.push(err instanceof Error ? err.message : `خطا در خواندن ${f.name}`);
      }
    }

    if (rejectedMessages.length > 0) {
      setFileError(rejectedMessages.join(' | '));
    }
    if (nextQueued.length > 0) {
      setQueuedFiles((prev) =>
        importMode === 'single' ? [nextQueued[0]] : [...prev, ...nextQueued]
      );
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRunDryRunPreview = async () => {
    setFileError(null);
    if (!selectedComplex) {
      setFileError('ابتدا یک مجتمع ثبت‌شده انتخاب کنید.');
      return;
    }
    const cleanUnit = unitNameInput.trim();
    if (!cleanUnit) {
      setFileError('وارد کردن نام واحد الزامی است.');
      return;
    }
    if (queuedFiles.length === 0) {
      setFileError('حداقل یک فایل PDF شناسنامه انتخاب کنید.');
      return;
    }

    const filesToProcess =
      importMode === 'single' ? queuedFiles.slice(0, 1) : queuedFiles;

    setPreviewLoading(true);
    setExtractProgress({
      completed: 0,
      total: filesToProcess.length,
      activeFileNames: [],
    });

    try {
      const target = await resolveHsePdfTarget({
        complexIdOrName: selectedComplex.id,
        unitName: cleanUnit,
      });

      const items = new Array<HsePdfPreviewJobItem>(filesToProcess.length);
      let cursor = 0;
      let fatalError: Error | null = null;
      const concurrency = Math.min(MAX_CONCURRENCY, filesToProcess.length);

      const worker = async () => {
        while (cursor < filesToProcess.length && !fatalError) {
          const idx = cursor++;
          const qFile = filesToProcess[idx];

          setExtractProgress((prev) => ({
            ...prev,
            activeFileNames: Array.from(new Set([...prev.activeFileNames, qFile.fileName])),
          }));

          try {
            const payload: HsePdfUploadPayload = {
              fileId: qFile.fileId,
              fileName: qFile.fileName,
              base64Data: qFile.base64Data,
              mimeType: qFile.mimeType,
            };

            const singleRes = await extractSingleHsePdf({
              complexIdOrName: selectedComplex.id,
              unitName: cleanUnit,
              splitByDash,
              file: payload,
            });
            items[idx] = singleRes.item;
          } catch (err) {
            if (
              err instanceof HsePdfApiError &&
              (err.status === 503 || err.status === 401 || err.status === 403)
            ) {
              fatalError = err;
              break;
            }
            const errMsg =
              err instanceof Error ? err.message : `خطا در استخراج فایل «${qFile.fileName}»`;
            items[idx] = {
              fileId: qFile.fileId,
              fileName: qFile.fileName,
              fileTitleCleaned: qFile.fileName.replace(/\.pdf$/i, ''),
              usedFormTitleFallback: false,
              formJobTitle: '',
              jobTitle: qFile.fileName.replace(/\.pdf$/i, ''),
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
              errorMessage: errMsg,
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
          } finally {
            setExtractProgress((prev) => ({
              completed: Math.min(prev.total, prev.completed + 1),
              total: prev.total,
              activeFileNames: prev.activeFileNames.filter((n) => n !== qFile.fileName),
            }));
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (fatalError) {
        throw fatalError;
      }

      const res: HsePdfPreviewResponse = {
        complexId: target.complexId,
        complexName: target.complexName,
        unitResolution: target.unitResolution,
        splitByDash,
        items,
      };

      setPreviewData(res);
      setPreviewItems(res.items);

      if (res.unitResolution.matchType === 'exact' && res.unitResolution.exactUnitId) {
        setUnitMode('use_existing');
        setSelectedExistingUnitId(res.unitResolution.exactUnitId);
      } else if (
        res.unitResolution.matchType === 'approximate' &&
        res.unitResolution.candidates.length > 0
      ) {
        setUnitMode('use_existing');
        setSelectedExistingUnitId(res.unitResolution.candidates[0].unitId);
      } else {
        setUnitMode('create_new');
        setSelectedExistingUnitId('');
      }

      const autoExpand: Record<string, boolean> = {};
      for (const item of res.items) {
        if (item.status === 'needs_review' || item.status === 'error') {
          autoExpand[item.fileId] = true;
        }
      }
      setExpandedFileIds(autoExpand);
      setStep('preview');
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'خطا در پیش‌نمایش فایل‌های PDF');
    } finally {
      setPreviewLoading(false);
    }
  };

  const updatePreviewItem = (
    fileId: string,
    updater: (prev: HsePdfPreviewJobItem) => HsePdfPreviewJobItem
  ) => {
    setPreviewItems((prev) => prev.map((it) => (it.fileId === fileId ? updater(it) : it)));
  };

  const updateExposureRow = (
    fileId: string,
    expId: string,
    patch: Partial<HsePdfExtractedExposure>
  ) => {
    updatePreviewItem(fileId, (item) => {
      const nextExposures = item.exposures.map((e) => {
        if (e.id !== expId) return e;
        const merged = { ...e, ...patch };
        if (patch.agentName !== undefined && patch.agentName.trim() && !patch.agentName.includes('نامشخص')) {
          merged.needsReview = false;
          merged.reviewReason = undefined;
        }
        return merged;
      });
      const hasReview = nextExposures.some((e) => e.needsReview);
      const nextFlags = item.flags.filter((f) => f !== 'نیازمند بازبینی');
      if (hasReview) nextFlags.push('نیازمند بازبینی');
      const nextStatus = hasReview
        ? 'needs_review'
        : !item.dutiesText
        ? 'no_duties'
        : nextExposures.length === 0
        ? 'no_exposures'
        : 'ready';
      return {
        ...item,
        exposures: nextExposures,
        categoryCounts: computeCategoryCounts(nextExposures),
        flags: nextFlags,
        status: item.status === 'error' ? 'error' : nextStatus,
      };
    });
  };

  const removeExposureRow = (fileId: string, expId: string) => {
    updatePreviewItem(fileId, (item) => {
      const nextExposures = item.exposures.filter((e) => e.id !== expId);
      const hasReview = nextExposures.some((e) => e.needsReview);
      const nextFlags = item.flags.filter(
        (f) => f !== 'نیازمند بازبینی' && f !== 'بدون مواجهه ثبت‌شده'
      );
      if (hasReview) nextFlags.push('نیازمند بازبینی');
      if (nextExposures.length === 0) nextFlags.push('بدون مواجهه ثبت‌شده');
      const nextStatus =
        item.status === 'error'
          ? 'error'
          : hasReview
          ? 'needs_review'
          : nextExposures.length === 0
          ? 'no_exposures'
          : !item.dutiesText
          ? 'no_duties'
          : 'ready';
      return {
        ...item,
        exposures: nextExposures,
        categoryCounts: computeCategoryCounts(nextExposures),
        flags: nextFlags,
        status: nextStatus,
      };
    });
  };

  const activeItemsToSaveCount = previewItems.filter(
    (it) => !it.skip && it.status !== 'error'
  ).length;

  const handleCommitBatch = async () => {
    if (!previewData) return;
    setFileError(null);
    setStep('saving');

    try {
      const report = await commitHsePdfImport({
        complexId: previewData.complexId,
        unitResolutionMode: unitMode,
        existingUnitId: unitMode === 'use_existing' ? selectedExistingUnitId : undefined,
        newUnitName:
          unitMode === 'create_new'
            ? previewData.unitResolution.normalizedName
            : undefined,
        splitByDash: previewData.splitByDash,
        items: previewItems,
      });

      setCommitReport(report);
      setStep('report');
      await onImportCompleted(report);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'خطا در ذخیره‌سازی نهایی شناسنامه‌ها');
      setStep('preview');
    }
  };

  const handleDownloadCsvReport = () => {
    if (!commitReport) return;
    const csv = buildHsePdfReportCsv(commitReport);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hse-pdf-import-report-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const stepIndex =
    step === 'select' ? 1 : step === 'preview' ? 2 : step === 'saving' ? 3 : 4;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hse-pdf-import-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden text-right">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#06556c] text-white flex items-center justify-center shrink-0">
              <FileUp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="hse-pdf-import-title"
                className="text-sm sm:text-base font-black text-slate-900 truncate"
              >
                درون‌ریزی شناسنامه‌های بهداشت حرفه‌ای شغل از PDF (فرم HSE-605-F02)
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500 mt-0.5 tabular-nums">
                <span className={stepIndex === 1 ? 'text-[#06556c]' : ''}>
                  ۱. انتخاب مجتمع، واحد و فایل‌ها
                </span>
                <span aria-hidden="true">/</span>
                <span className={stepIndex === 2 ? 'text-[#06556c]' : ''}>
                  ۲. پیش‌نمایش و ویرایش (Dry-Run)
                </span>
                <span aria-hidden="true">/</span>
                <span className={stepIndex === 3 ? 'text-[#06556c]' : ''}>
                  ۳. ثبت تراکنشی
                </span>
                <span aria-hidden="true">/</span>
                <span className={stepIndex === 4 ? 'text-[#06556c]' : ''}>
                  ۴. گزارش نهایی
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={previewLoading || step === 'saving'}
            onClick={resetAllAndClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white disabled:opacity-40 cursor-pointer shrink-0"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error banner */}
        {fileError && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-start justify-between gap-2 shrink-0">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{fileError}</span>
            </div>
            <button
              type="button"
              onClick={() => setFileError(null)}
              className="text-rose-500 hover:text-rose-800 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {/* STAGE 1: SELECT COMPLEX, UNIT & FILES */}
          {step === 'select' && (
            <div className="space-y-4">
              {/* Shared Service Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200"
                  role="tablist"
                  aria-label="حالت درون‌ریزی شناسنامه"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={importMode === 'batch'}
                    disabled={previewLoading}
                    onClick={() => {
                      setImportMode('batch');
                      setFileError(null);
                    }}
                    className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      importMode === 'batch'
                        ? 'bg-white text-[#06556c] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    درون‌ریزی دسته‌ای مشاغل یک واحد
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={importMode === 'single'}
                    disabled={previewLoading}
                    onClick={() => {
                      setImportMode('single');
                      setFileError(null);
                      if (queuedFiles.length > 1) {
                        setQueuedFiles((prev) => prev.slice(0, 1));
                      }
                    }}
                    className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      importMode === 'single'
                        ? 'bg-white text-[#06556c] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    تک‌شغل (یک شناسنامه)
                  </button>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  استخراج و ثبت در هر دو حالت از یک سرویس مشترک انجام می‌شود
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    مجتمع ثبت‌شده (الزامی) *
                  </label>
                  <select
                    disabled={previewLoading}
                    value={selectedComplex?.id || ''}
                    onChange={(e) => {
                      const nextComplexId = e.target.value;
                      setSelectedComplexId(nextComplexId);
                      const nextUnits = units.filter((u) => u.complexId === nextComplexId);
                      const currentKey = normalizeCompareKey(unitNameInput);
                      const stillExistsInNextComplex =
                        Boolean(currentKey) &&
                        nextUnits.some((u) => normalizeCompareKey(u.name) === currentKey);
                      if (!stillExistsInNextComplex) {
                        setUnitNameInput('');
                      }
                      setUnitFilterEnabled(false);
                      setUnitDropdownOpen(false);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c] disabled:opacity-60"
                  >
                    {complexes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    تنها مجتمع‌های موجود در سامانه قابل انتخاب هستند و مجتمع جدید ساخته نمی‌شود.
                  </p>
                </div>

                <div ref={unitComboboxRef} className="relative">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="hse-pdf-unit-input"
                      className="block text-xs font-bold text-slate-700"
                    >
                      نام واحد در این مجتمع (الزامی) *
                    </label>
                    {selectedComplex && (
                      <span className="text-[11px] font-bold text-[#06556c] tabular-nums">
                        {toFaNum(unitsInSelectedComplex.length)} واحد ثبت‌شده
                      </span>
                    )}
                  </div>

                  <div className="relative flex items-center rounded-xl border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-[#06556c] focus-within:border-[#06556c]">
                    <input
                      id="hse-pdf-unit-input"
                      ref={unitInputRef}
                      type="text"
                      disabled={previewLoading}
                      value={unitNameInput}
                      onFocus={() => {
                        setUnitDropdownOpen(true);
                        setUnitFilterEnabled(false);
                      }}
                      onClick={() => {
                        setUnitDropdownOpen(true);
                        setUnitFilterEnabled(false);
                      }}
                      onChange={(e) => {
                        setUnitNameInput(e.target.value);
                        setUnitDropdownOpen(true);
                        setUnitFilterEnabled(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setUnitDropdownOpen(false);
                        }
                      }}
                      placeholder="انتخاب از لیست واحدها یا تایپ نام واحد جدید..."
                      role="combobox"
                      aria-expanded={unitDropdownOpen}
                      aria-controls="hse-pdf-unit-listbox"
                      aria-autocomplete="list"
                      className="w-full px-3 py-2.5 bg-transparent text-xs font-bold text-slate-900 focus:outline-hidden disabled:opacity-60"
                    />
                    {unitNameInput.trim().length > 0 && !previewLoading && (
                      <button
                        type="button"
                        onClick={() => {
                          setUnitNameInput('');
                          setUnitFilterEnabled(false);
                          setUnitDropdownOpen(true);
                          unitInputRef.current?.focus();
                        }}
                        className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                        title="پاک کردن نام واحد"
                        aria-label="پاک کردن نام واحد"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={previewLoading}
                      onClick={() => {
                        setUnitFilterEnabled(false);
                        setUnitDropdownOpen((prev) => !prev);
                      }}
                      className="px-2.5 py-2.5 border-r border-slate-200 text-slate-500 hover:text-[#06556c] hover:bg-slate-50 rounded-l-xl cursor-pointer disabled:opacity-50 shrink-0"
                      title="نمایش تمام واحدهای مجتمع"
                      aria-label="نمایش تمام واحدهای مجتمع"
                    >
                      {unitDropdownOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {unitDropdownOpen && !previewLoading && (
                    <div
                      id="hse-pdf-unit-listbox"
                      role="listbox"
                      className="absolute z-30 top-full mt-1.5 inset-x-0 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] font-bold text-slate-600 tabular-nums">
                        <span>
                          واحدهای مجتمع «{selectedComplex?.name}» ({toFaNum(unitsInSelectedComplex.length)})
                        </span>
                        {unitFilterEnabled && orderedUnitOptions.others.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setUnitFilterEnabled(false)}
                            className="text-[#06556c] hover:underline cursor-pointer"
                          >
                            نمایش مرتب همه
                          </button>
                        )}
                      </div>

                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                        {unitsInSelectedComplex.length === 0 ? (
                          <div className="px-3 py-3 text-xs text-slate-500">
                            هیچ واحدی برای این مجتمع ثبت نشده است؛ نام واحد جدید را تایپ کنید.
                          </div>
                        ) : (
                          <>
                            {orderedUnitOptions.matched.map((u) => {
                              const isSelected =
                                normalizeCompareKey(u.name) === normalizeCompareKey(unitNameInput);
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    setUnitNameInput(u.name);
                                    setUnitFilterEnabled(false);
                                    setUnitDropdownOpen(false);
                                  }}
                                  className={`w-full px-3 py-2 text-right text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-sky-50 text-[#06556c]'
                                      : 'text-slate-800 hover:bg-slate-50'
                                  }`}
                                >
                                  <span className="truncate">{u.name}</span>
                                  {isSelected && <Check className="w-3.5 h-3.5 text-[#06556c] shrink-0" />}
                                </button>
                              );
                            })}

                            {orderedUnitOptions.others.length > 0 && (
                              <>
                                <div className="px-3 py-1.5 bg-slate-50/80 text-[10px] font-bold text-slate-500">
                                  سایر واحدهای مجتمع «{selectedComplex?.name}»
                                </div>
                                {orderedUnitOptions.others.map((u) => (
                                  <button
                                    key={u.id}
                                    type="button"
                                    role="option"
                                    aria-selected={false}
                                    onClick={() => {
                                      setUnitNameInput(u.name);
                                      setUnitFilterEnabled(false);
                                      setUnitDropdownOpen(false);
                                    }}
                                    className="w-full px-3 py-2 text-right text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                  >
                                    <span className="truncate">{u.name}</span>
                                  </button>
                                ))}
                              </>
                            )}
                          </>
                        )}
                      </div>

                      {unitNameInput.trim() && !hasExactUnitMatchInSelectedComplex && (
                        <button
                          type="button"
                          onClick={() => {
                            setUnitFilterEnabled(false);
                            setUnitDropdownOpen(false);
                          }}
                          className="w-full px-3 py-2 border-t border-slate-200 bg-emerald-50/70 hover:bg-emerald-50 text-right text-xs font-bold text-emerald-900 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span>ثبت با نام واحد جدید: «{unitNameInput.trim()}»</span>
                          <span className="text-[11px] font-bold text-emerald-700 shrink-0">تایید</span>
                        </button>
                      )}
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 mt-1">
                    تمام واحدهای مجتمع انتخاب‌شده در لیست قابل مشاهده‌اند؛ یا نام واحد جدید تایپ کنید.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={previewLoading}
                  checked={splitByDash}
                  onChange={(e) => setSplitByDash(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-[#06556c] focus:ring-[#06556c]"
                />
                <span className="text-xs text-slate-800 leading-relaxed">
                  <strong className="font-black">تفکیک فعالیت‌ها بر اساس خط‌تیره (-) در شرح وظایف</strong>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    پیش‌فرض خاموش است (برای هر شغل یک فعالیت یکپارچه «شناسنامه HSE-605-F02» همراه با کل شرح وظایف و مواجهه‌ها ثبت می‌شود).
                  </span>
                </span>
              </label>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!previewLoading) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (!previewLoading) void handleFilesAdded(e.dataTransfer.files);
                }}
                className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
                  dragging
                    ? 'border-[#06556c] bg-sky-50/60'
                    : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple={importMode === 'batch'}
                  disabled={previewLoading}
                  onChange={(e) => void handleFilesAdded(e.target.files)}
                  className="hidden"
                />
                <Upload className="w-8 h-8 text-[#06556c] mx-auto mb-2" />
                <p className="text-xs font-black text-slate-800">
                  {importMode === 'batch'
                    ? 'فایل‌های PDF شناسنامه مشاغل واحد را اینجا بکشید و رها کنید'
                    : 'فایل PDF شناسنامه شغل را اینجا بکشید و رها کنید'}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {importMode === 'batch'
                    ? `حداکثر ${toFaNum(MAX_FILES_BATCH)} فایل PDF · هم‌زمانی حداکثر ${toFaNum(MAX_CONCURRENCY)} فایل · حداکثر ${toFaNum(10)} مگابایت برای هر فایل`
                    : `۱ فایل PDF · حداکثر ${toFaNum(10)} مگابایت`}
                </p>
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:border-[#06556c] text-xs font-bold text-slate-800 cursor-pointer shadow-2xs disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 text-[#06556c]" />
                  <span>
                    {importMode === 'batch' ? 'انتخاب فایل‌های PDF' : 'انتخاب فایل PDF'}
                  </span>
                </button>
              </div>

              {/* Live Concurrency Progress Bar (n از N) */}
              {previewLoading && extractProgress.total > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
                    <div className="flex items-center gap-2 text-slate-900">
                      <Loader2 className="w-4 h-4 text-[#06556c] animate-spin shrink-0" />
                      <span>
                        در حال استخراج شناسنامه‌ها: {toFaNum(extractProgress.completed)} از{' '}
                        {toFaNum(extractProgress.total)}
                      </span>
                    </div>
                    <span className="text-[#06556c]">
                      {toFaNum(
                        Math.round(
                          (extractProgress.completed / extractProgress.total) * 100
                        )
                      )}
                      ٪
                    </span>
                  </div>

                  <div
                    className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={extractProgress.total}
                    aria-valuenow={extractProgress.completed}
                  >
                    <div
                      className="h-full bg-[#06556c] transition-all duration-200"
                      style={{
                        width: `${Math.round(
                          (extractProgress.completed / extractProgress.total) * 100
                        )}%`,
                      }}
                    />
                  </div>

                  {extractProgress.activeFileNames.length > 0 && (
                    <div className="text-[11px] text-slate-600 truncate">
                      در حال پردازش: {extractProgress.activeFileNames.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Queued Files List */}
              {queuedFiles.length > 0 && (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-700 tabular-nums">
                    <span>
                      فایل‌های آماده پردازش ({toFaNum(queuedFiles.length)} از{' '}
                      {toFaNum(maxAllowedFiles)})
                    </span>
                    <button
                      type="button"
                      disabled={previewLoading}
                      onClick={() => setQueuedFiles([])}
                      className="text-[11px] text-rose-700 hover:underline cursor-pointer disabled:opacity-40"
                    >
                      پاک کردن همه
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {queuedFiles.map((f) => (
                      <div
                        key={f.fileId}
                        className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-[#06556c] shrink-0" />
                          <span className="font-bold text-slate-900 truncate" dir="auto">
                            {f.fileName}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                            ({formatBytes(f.sizeBytes)})
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={previewLoading}
                          onClick={() =>
                            setQueuedFiles((prev) =>
                              prev.filter((item) => item.fileId !== f.fileId)
                            )
                          }
                          className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer disabled:opacity-40"
                          title="حذف فایل"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STAGE 2: DRY-RUN PREVIEW & EDIT */}
          {step === 'preview' && previewData && (
            <div className="space-y-4">
              {/* Target Banner */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-black text-slate-900">
                    مسیر ثبت: مجتمع «{previewData.complexName}» ← واحد «
                    {unitMode === 'use_existing'
                      ? previewData.unitResolution.candidates.find(
                          (c) => c.unitId === selectedExistingUnitId
                        )?.unitName || previewData.unitResolution.normalizedName
                      : previewData.unitResolution.normalizedName}
                    »
                  </div>
                  <div className="text-[11px] font-bold text-slate-600 tabular-nums">
                    {unitMode === 'use_existing'
                      ? 'استفاده از واحد موجود در سامانه'
                      : 'واحد جدید ایجاد می‌شود'}
                  </div>
                </div>

                {/* Approximate Unit Prompt */}
                {previewData.unitResolution.matchType === 'approximate' &&
                  previewData.unitResolution.candidates.length > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2">
                      <p className="text-xs font-black text-amber-950">
                        واحد مشابهی در این مجتمع یافت شد. لطفاً یکی از دو گزینه را مشخص کنید:
                      </p>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="unit-resolution-mode"
                            checked={unitMode === 'use_existing'}
                            onChange={() => setUnitMode('use_existing')}
                          />
                          <span className="font-bold text-slate-900">استفاده از واحد موجود:</span>
                          <select
                            disabled={unitMode !== 'use_existing'}
                            value={selectedExistingUnitId}
                            onChange={(e) => setSelectedExistingUnitId(e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white text-xs font-bold text-slate-900 disabled:opacity-50"
                          >
                            {previewData.unitResolution.candidates.map((cand) => (
                              <option key={cand.unitId} value={cand.unitId}>
                                {cand.unitName} ({toFaNum(Math.round(cand.similarityScore * 100))}% مشابه)
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="unit-resolution-mode"
                            checked={unitMode === 'create_new'}
                            onChange={() => setUnitMode('create_new')}
                          />
                          <span className="font-bold text-slate-900">
                            ساخت واحد جدید «{previewData.unitResolution.normalizedName}»
                          </span>
                        </label>
                      </div>
                    </div>
                  )}
              </div>

              {/* Preview Rows */}
              <div className="space-y-3">
                {previewItems.map((item) => {
                  const statusMeta = getPreviewStatusLabel(item.status);
                  const expanded = Boolean(expandedFileIds[item.fileId]);
                  const totalExpCount = item.exposures.length;
                  const liveMatchedJob = existingJobsInResolvedUnit.find(
                    (j) => normalizeCompareKey(j.title) === normalizeCompareKey(item.jobTitle)
                  );
                  const willReuseExistingJob = Boolean(liveMatchedJob || item.existingJobWillReuse);

                  return (
                    <div
                      key={item.fileId}
                      className={`rounded-xl border transition ${
                        item.skip
                          ? 'border-slate-200 bg-slate-50/70 opacity-65'
                          : item.status === 'error'
                          ? 'border-rose-300 bg-rose-50/40'
                          : item.status === 'needs_review'
                          ? 'border-amber-300 bg-amber-50/20'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={item.skip}
                                disabled={item.status === 'error'}
                                onChange={(e) =>
                                  updatePreviewItem(item.fileId, (prev) => ({
                                    ...prev,
                                    skip: e.target.checked,
                                  }))
                                }
                              />
                              <span>رد کردن</span>
                            </label>
                            <span aria-hidden="true" className="text-slate-300">|</span>
                            <span className="text-xs font-bold text-slate-600 truncate" dir="auto">
                              {item.fileName}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className={`text-xs font-black ${statusMeta.colorClass}`}>
                              {statusMeta.label}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span
                              className={`text-[11px] font-bold ${
                                willReuseExistingJob ? 'text-[#06556c]' : 'text-emerald-700'
                              }`}
                            >
                              {willReuseExistingJob
                                ? 'شغل موجود (بروزرسانی و حفظ تعداد شاغل)'
                                : 'شغل جدید'}
                            </span>
                            {item.usedFormTitleFallback && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="text-[11px] font-medium text-slate-500">
                                  عنوان از متن فرم
                                </span>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedFileIds((prev) => ({
                                ...prev,
                                [item.fileId]: !prev[item.fileId],
                              }))
                            }
                            className="flex items-center gap-1 text-[11px] font-bold text-[#06556c] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            <span>
                              {expanded
                                ? 'بستن جزئیات'
                                : `جزئیات و ویرایش مواجهه‌ها (${toFaNum(totalExpCount)})`}
                            </span>
                            {expanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {item.status === 'error' ? (
                          <div className="text-xs font-bold text-rose-800">
                            خطا: {item.errorMessage}
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                              <div className="sm:col-span-5">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  عنوان شغل
                                </label>
                                <input
                                  type="text"
                                  list={`hse-existing-jobs-${item.fileId}`}
                                  disabled={item.skip}
                                  value={item.jobTitle}
                                  onChange={(e) => {
                                    const nextTitle = e.target.value;
                                    const matched = existingJobsInResolvedUnit.find(
                                      (j) =>
                                        normalizeCompareKey(j.title) ===
                                        normalizeCompareKey(nextTitle)
                                    );
                                    updatePreviewItem(item.fileId, (prev) => ({
                                      ...prev,
                                      jobTitle: nextTitle,
                                      existingJobId: matched?.id,
                                      existingJobWillReuse: Boolean(matched),
                                    }));
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-900 disabled:bg-slate-100"
                                />
                                {existingJobsInResolvedUnit.length > 0 && (
                                  <datalist id={`hse-existing-jobs-${item.fileId}`}>
                                    {existingJobsInResolvedUnit.map((ej) => (
                                      <option key={ej.id} value={ej.title} />
                                    ))}
                                  </datalist>
                                )}
                              </div>

                              <div className="sm:col-span-7">
                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                  {previewData.splitByDash && item.splitActivityTitles.length > 1
                                    ? `عنوان فعالیت‌های تفکیک‌شده (${toFaNum(item.splitActivityTitles.length)} فعالیت)`
                                    : 'عنوان فعالیت'}
                                </label>
                                <input
                                  type="text"
                                  disabled={item.skip}
                                  value={item.activityTitle}
                                  onChange={(e) =>
                                    updatePreviewItem(item.fileId, (prev) => ({
                                      ...prev,
                                      activityTitle: e.target.value,
                                      splitActivityTitles:
                                        prev.splitActivityTitles.length <= 1
                                          ? [e.target.value]
                                          : [e.target.value, ...prev.splitActivityTitles.slice(1)],
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 disabled:bg-slate-100"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
                              <div className="flex flex-wrap items-center gap-2">
                                <span>
                                  شاغل کل:{' '}
                                  <strong className="text-slate-900">
                                    {item.workerCount !== null ? toFaNum(item.workerCount) : '—'}
                                  </strong>
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  رسمی:{' '}
                                  {item.officialWorkers !== null
                                    ? toFaNum(item.officialWorkers)
                                    : '—'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  قراردادی:{' '}
                                  {item.contractorWorkers !== null
                                    ? toFaNum(item.contractorWorkers)
                                    : '—'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  ساعت کار روزانه:{' '}
                                  {item.dailyWorkHours !== null
                                    ? `${toFaNum(item.dailyWorkHours)} ساعت`
                                    : '—'}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 font-bold">
                                <span>فیزیکی: {toFaNum(item.categoryCounts.physical)}</span>
                                <span aria-hidden="true">·</span>
                                <span>شیمیایی: {toFaNum(item.categoryCounts.chemical)}</span>
                                <span aria-hidden="true">·</span>
                                <span>ارگونومی: {toFaNum(item.categoryCounts.ergonomic)}</span>
                                <span aria-hidden="true">·</span>
                                <span>بیولوژیکی: {toFaNum(item.categoryCounts.biological)}</span>
                                <span aria-hidden="true">·</span>
                                <span>روانی: {toFaNum(item.categoryCounts.psychosocial)}</span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      {/* Expanded Editable Exposures + Form Metadata */}
                      {expanded && item.status !== 'error' && (
                        <div className="border-t border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                          {item.dutiesText && (
                            <div className="text-[11px] text-slate-700 leading-relaxed">
                              <strong className="text-slate-900">شرح وظایف:</strong>{' '}
                              {item.dutiesText}
                            </div>
                          )}

                          {item.exposures.length === 0 ? (
                            <p className="text-xs text-slate-500 font-bold py-2">
                              ردیف مواجهه پرشده‌ای در این شناسنامه وجود ندارد.
                            </p>
                          ) : (
                            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                              <table className="w-full text-[11px] text-right border-collapse">
                                <thead className="bg-slate-100 text-slate-700 font-bold">
                                  <tr>
                                    <th className="p-2 border-b border-slate-200">دسته</th>
                                    <th className="p-2 border-b border-slate-200">نام عامل</th>
                                    <th className="p-2 border-b border-slate-200">مدت مواجهه</th>
                                    <th className="p-2 border-b border-slate-200">میزان مواجهه</th>
                                    <th className="p-2 border-b border-slate-200">حد مجاز</th>
                                    <th className="p-2 border-b border-slate-200">ارزیابی</th>
                                    <th className="p-2 border-b border-slate-200">کنترل موجود</th>
                                    <th className="p-2 border-b border-slate-200">کنترل مورد نیاز</th>
                                    <th className="p-2 border-b border-slate-200 w-8"></th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {item.exposures.map((exp) => (
                                    <tr
                                      key={exp.id}
                                      className={
                                        exp.needsReview ? 'bg-amber-50/80' : 'hover:bg-slate-50'
                                      }
                                    >
                                      <td className="p-1.5 font-bold text-slate-700 whitespace-nowrap">
                                        {CATEGORY_LABELS[exp.category].shortTitle}
                                      </td>
                                      <td className="p-1.5 min-w-[140px]">
                                        <input
                                          type="text"
                                          value={exp.agentName}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              agentName: e.target.value,
                                            })
                                          }
                                          className={`w-full px-2 py-1 rounded border text-[11px] font-bold ${
                                            exp.needsReview
                                              ? 'border-amber-400 bg-white text-amber-950'
                                              : 'border-slate-200 text-slate-900'
                                          }`}
                                        />
                                        {exp.isCustomAgent && (
                                          <span className="block text-[10px] text-slate-500 mt-0.5">
                                            خارج از فهرست استاندارد
                                          </span>
                                        )}
                                      </td>
                                      <td className="p-1.5 min-w-[95px]">
                                        <input
                                          type="text"
                                          value={exp.durationText || ''}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              durationText: e.target.value,
                                            })
                                          }
                                          className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px]"
                                        />
                                      </td>
                                      <td className="p-1.5 min-w-[95px]">
                                        <input
                                          type="text"
                                          value={exp.exposureAmount || ''}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              exposureAmount: e.target.value,
                                            })
                                          }
                                          className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px]"
                                        />
                                      </td>
                                      <td className="p-1.5 min-w-[90px]">
                                        <input
                                          type="text"
                                          value={exp.oelLimit || ''}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              oelLimit: e.target.value,
                                            })
                                          }
                                          className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px]"
                                        />
                                      </td>
                                      <td className="p-1.5 min-w-[70px]">
                                        <input
                                          type="text"
                                          value={exp.evaluation || ''}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              evaluation: e.target.value,
                                            })
                                          }
                                          className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px] font-bold"
                                        />
                                      </td>
                                      <td className="p-1.5 min-w-[140px]">
                                        <input
                                          type="text"
                                          value={exp.existingControls || ''}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              existingControls: e.target.value,
                                            })
                                          }
                                          className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px]"
                                        />
                                      </td>
                                      <td className="p-1.5 min-w-[140px]">
                                        <input
                                          type="text"
                                          value={exp.requiredControls || ''}
                                          onChange={(e) =>
                                            updateExposureRow(item.fileId, exp.id, {
                                              requiredControls: e.target.value,
                                            })
                                          }
                                          className="w-full px-1.5 py-1 rounded border border-slate-200 text-[11px]"
                                        />
                                      </td>
                                      <td className="p-1.5 text-center">
                                        <button
                                          type="button"
                                          onClick={() => removeExposureRow(item.fileId, exp.id)}
                                          className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer"
                                          title="حذف این ردیف از پیش‌نمایش"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* Form Metadata summary */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-slate-600 pt-1">
                            {(item.metadata.ppeItems?.length ?? 0) > 0 && (
                              <div>
                                <strong className="text-slate-800">PPE:</strong>{' '}
                                {(item.metadata.ppeItems || []).join('، ')}
                              </div>
                            )}
                            {(item.metadata.measurementReference ||
                              item.metadata.measurementCompany ||
                              item.metadata.measurementDate) && (
                              <div>
                                <strong className="text-slate-800">مرجع اندازه‌گیری:</strong>{' '}
                                {[
                                  item.metadata.measurementReference,
                                  item.metadata.measurementCompany,
                                  item.metadata.measurementDate,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                            {(item.metadata.preparedDate || item.metadata.lastReviewDate) && (
                              <div className="tabular-nums">
                                <strong className="text-slate-800">تاریخ تهیه / بازنگری:</strong>{' '}
                                {item.metadata.preparedDate || '—'} ·{' '}
                                {item.metadata.lastReviewDate || '—'}
                              </div>
                            )}
                            {(item.metadata.specialConditions?.length ?? 0) > 0 && (
                              <div>
                                <strong className="text-slate-800">شرایط ویژه دارای کنترل:</strong>{' '}
                                {(item.metadata.specialConditions || []).map((s) => s.factor).join('، ')}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STAGE 3: SAVING */}
          {step === 'saving' && (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="w-9 h-9 text-[#06556c] animate-spin mx-auto" />
              <p className="text-sm font-black text-slate-900">
                در حال ثبت تراکنشی مشاغل و مواجهه‌ها در PostgreSQL...
              </p>
              <p className="text-xs text-slate-500">
                هر شغل در یک تراکنش مستقل ذخیره می‌شود تا خطای یک ردیف مانع ثبت سایر ردیف‌ها نشود.
              </p>
            </div>
          )}

          {/* STAGE 4: REPORT */}
          {step === 'report' && commitReport && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Check className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-black text-emerald-950">
                      درون‌ریزی شناسنامه‌های واحد «{commitReport.unitName}» در مجتمع «
                      {commitReport.complexName}» انجام شد
                    </div>
                    <div className="text-[11px] font-bold text-emerald-800 mt-0.5 tabular-nums">
                      {commitReport.unitCreated ? 'واحد جدید ایجاد شد' : 'واحد موجود استفاده شد'} ·{' '}
                      {toFaNum(commitReport.exposuresTotal)} مواجهه در ۵ حیطه ثبت گردید
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadCsvReport}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-900 text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>دانلود گزارش CSV</span>
                </button>
              </div>

              {/* KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-[11px] font-bold text-slate-500">شغل جدید</div>
                  <div className="text-lg font-black text-slate-900 mt-1">
                    {toFaNum(commitReport.jobsCreated)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-[11px] font-bold text-slate-500">شغل بروزرسانی</div>
                  <div className="text-lg font-black text-slate-900 mt-1">
                    {toFaNum(commitReport.jobsReused)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-[11px] font-bold text-slate-500">فعالیت ثبت/ویرایش</div>
                  <div className="text-lg font-black text-slate-900 mt-1">
                    {toFaNum(commitReport.activitiesCreated + commitReport.activitiesUpdated)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-[11px] font-bold text-slate-500">مواجهه ثبت‌شده</div>
                  <div className="text-lg font-black text-[#06556c] mt-1">
                    {toFaNum(commitReport.exposuresTotal)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="text-[11px] font-bold text-slate-500">رد / ناموفق</div>
                  <div className="text-lg font-black text-slate-900 mt-1">
                    {toFaNum(commitReport.jobsSkipped)} / {toFaNum(commitReport.jobsFailed)}
                  </div>
                </div>
              </div>

              {/* Category Breakdown */}
              <div className="rounded-xl border border-slate-200 p-3 text-xs font-bold text-slate-700 flex flex-wrap items-center gap-3 tabular-nums">
                <span className="text-slate-900">تفکیک مواجهه‌ها:</span>
                {FIVE_CATEGORIES_ORDER.map((cat) => (
                  <span key={cat}>
                    {CATEGORY_LABELS[cat].shortTitle}:{' '}
                    <strong className="text-slate-900">
                      {toFaNum(commitReport.exposuresByCategory[cat] || 0)}
                    </strong>
                  </span>
                ))}
              </div>

              {/* Warnings / Custom agents / Failed jobs */}
              {commitReport.customAgents.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="font-black text-slate-900">
                    عوامل سفارشی خارج از فهرست استاندارد ({toFaNum(commitReport.customAgents.length)})
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {commitReport.customAgents
                      .map((c) => `${c.agentName} (${c.jobTitle})`)
                      .join(' · ')}
                  </div>
                </div>
              )}

              {commitReport.reviewItems.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-xs space-y-1">
                  <div className="font-black text-amber-950">
                    ردیف‌های نیازمند بازبینی ({toFaNum(commitReport.reviewItems.length)})
                  </div>
                  <div className="text-[11px] text-amber-900">
                    {commitReport.reviewItems
                      .map((r) => `${r.jobTitle}: ${r.agentName} — ${r.reason}`)
                      .join(' | ')}
                  </div>
                </div>
              )}

              {commitReport.failedJobs.length > 0 && (
                <div className="rounded-xl border border-rose-300 bg-rose-50/70 p-3 text-xs space-y-1">
                  <div className="font-black text-rose-950">
                    مشاغل ناموفق در ذخیره ({toFaNum(commitReport.failedJobs.length)})
                  </div>
                  {commitReport.failedJobs.map((f, idx) => (
                    <div key={idx} className="text-[11px] text-rose-900">
                      {f.jobTitle} ({f.fileName}): {f.error}
                    </div>
                  ))}
                </div>
              )}

              {/* Per-file Report Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-right border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="p-2.5 border-b border-slate-200">نام فایل</th>
                      <th className="p-2.5 border-b border-slate-200">عنوان شغل</th>
                      <th className="p-2.5 border-b border-slate-200">وضعیت</th>
                      <th className="p-2.5 border-b border-slate-200">فعالیت‌ها</th>
                      <th className="p-2.5 border-b border-slate-200">مواجهه‌ها (جدید/بروز)</th>
                      <th className="p-2.5 border-b border-slate-200">یادداشت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {commitReport.itemReports.map((r) => (
                      <tr key={r.fileId}>
                        <td className="p-2.5 text-slate-600" dir="auto">
                          {r.fileName}
                        </td>
                        <td className="p-2.5 font-black text-slate-900">{r.jobTitle}</td>
                        <td className="p-2.5 font-bold">
                          {r.action === 'created'
                            ? 'ایجاد شد'
                            : r.action === 'updated'
                            ? 'بروزرسانی شد'
                            : r.action === 'skipped'
                            ? 'رد شد'
                            : 'ناموفق'}
                        </td>
                        <td className="p-2.5">{toFaNum(r.activitiesSaved)}</td>
                        <td className="p-2.5">
                          {toFaNum(r.exposuresAdded)} / {toFaNum(r.exposuresUpdated)}
                        </td>
                        <td className="p-2.5 text-[11px] text-slate-600">
                          {r.errorMessage || r.flags.join(' · ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {step === 'select' && (
            <>
              <span className="text-[11px] font-medium text-slate-500">
                ابتدا پیش‌نمایش Dry-Run بدون تغییر در پایگاه داده اجرا می‌شود.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={resetAllAndClose}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  disabled={
                    previewLoading ||
                    !selectedComplex ||
                    !unitNameInput.trim() ||
                    queuedFiles.length === 0
                  }
                  onClick={() => void handleRunDryRunPreview()}
                  className="flex items-center gap-2 px-5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] disabled:opacity-45 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {previewLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {previewLoading
                      ? `در حال استخراج (${toFaNum(extractProgress.completed)} از ${toFaNum(extractProgress.total)})...`
                      : `تحلیل و پیش‌نمایش (${toFaNum(queuedFiles.length)} فایل)`}
                  </span>
                </button>
              </div>
            </>
          )}

          {step === 'preview' && (
            <>
              <span className="text-xs font-bold text-slate-700 tabular-nums">
                تعداد آماده ذخیره: {toFaNum(activeItemsToSaveCount)} شغل از{' '}
                {toFaNum(previewItems.length)} فایل
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  بازگشت و تغییر فایل‌ها
                </button>
                <button
                  type="button"
                  onClick={() => void handleCommitBatch()}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>تأیید و ذخیره نهایی</span>
                </button>
              </div>
            </>
          )}

          {step === 'saving' && (
            <div className="text-xs font-bold text-slate-600">
              لطفاً تا پایان ذخیره تراکنشی صبر کنید...
            </div>
          )}

          {step === 'report' && (
            <>
              <span className="text-[11px] font-medium text-slate-500">
                گزارش در فایل CSV با پشتیبانی کامل UTF-8 قابل دانلود است.
              </span>
              <button
                type="button"
                onClick={resetAllAndClose}
                className="px-5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer"
              >
                بستن و مشاهده در سامانه
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
