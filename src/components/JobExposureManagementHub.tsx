import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowRight,
  FileSpreadsheet,
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  Check,
  AlertCircle,
  Download,
  Upload,
  ShieldAlert,
  Loader2,
  FileUp,
  ListChecks,
  History
} from 'lucide-react';
import {
  ComplexThemeColor,
  ExposureComplexItem,
  ExposureUnitItem,
  ExposureJobItem,
  HarmfulAgentItem
} from '../types';
import {
  fetchExposureHierarchy,
  createExposureComplex,
  updateExposureComplex,
  deleteExposureComplex,
  createExposureUnit,
  updateExposureUnit,
  deleteExposureUnit,
  createExposureJob,
  updateExposureJob,
  deleteExposureJob,
  importExposureExcelRows,
  fetchJobReviewQueue,
  ExcelImportRow,
  JobHistorySummaryEntry
} from '../services/jobExposureService';
import { JobDetailExposurePage } from './JobDetailExposurePage';
import { HsePdfImportModal } from './HsePdfImportModal';
import { JobReviewQueueModal } from './JobReviewQueueModal';
import { JobChangeHistoryModal, formatJalaliDate } from './JobChangeHistoryModal';
import { apiFetch } from '../services/authService';

interface JobExposureManagementHubProps {
  onBackToDashboard: () => void;
}

interface ThemeStyle {
  label: string;
  topBorder: string;
  leftAccent: string;
  selectedCard: string;
  unitCard: string;
  unitSelectedCard: string;
  jobCard: string;
  swatchBg: string;
}

const THEME_STYLES: Record<ComplexThemeColor, ThemeStyle> = {
  crimson: {
    label: 'زرشکی',
    topBorder: 'border-t-[#9e1c43]',
    leftAccent: 'border-l-[3px] border-l-[#9e1c43]',
    selectedCard: 'bg-[#f4dfe5] border-[#9e1c43] border-l-[4px] border-l-[#9e1c43]',
    unitCard: 'bg-[#fcf5f7] border-rose-100 hover:bg-[#f8eaee]',
    unitSelectedCard: 'bg-[#f4dfe5] border-[#9e1c43]',
    jobCard: 'bg-[#fcf6f7] border-rose-100 border-l-[4px] border-l-[#9e1c43] hover:bg-[#f7eaee]',
    swatchBg: 'bg-[#9e1c43]'
  },
  emerald: {
    label: 'سبز',
    topBorder: 'border-t-[#1b7a43]',
    leftAccent: 'border-l-[3px] border-l-[#1b7a43]',
    selectedCard: 'bg-[#e3f5e9] border-[#1b7a43] border-l-[4px] border-l-[#1b7a43]',
    unitCard: 'bg-[#f4fbf6] border-emerald-100 hover:bg-[#e8f7ed]',
    unitSelectedCard: 'bg-[#e3f5e9] border-[#1b7a43]',
    jobCard: 'bg-[#f5fbf7] border-emerald-100 border-l-[4px] border-l-[#1b7a43] hover:bg-[#eaf6ee]',
    swatchBg: 'bg-[#1b7a43]'
  },
  purple: {
    label: 'بنفش',
    topBorder: 'border-t-[#7e22ce]',
    leftAccent: 'border-l-[3px] border-l-[#7e22ce]',
    selectedCard: 'bg-[#efe6fb] border-[#7e22ce] border-l-[4px] border-l-[#7e22ce]',
    unitCard: 'bg-[#f9f6fe] border-purple-100 hover:bg-[#f2ebfc]',
    unitSelectedCard: 'bg-[#efe6fb] border-[#7e22ce]',
    jobCard: 'bg-[#faf7fe] border-purple-100 border-l-[4px] border-l-[#7e22ce] hover:bg-[#f1e9fb]',
    swatchBg: 'bg-[#7e22ce]'
  },
  amber: {
    label: 'کهربایی',
    topBorder: 'border-t-[#9a5b13]',
    leftAccent: 'border-l-[3px] border-l-[#9a5b13]',
    selectedCard: 'bg-[#f7efe4] border-[#9a5b13] border-l-[4px] border-l-[#9a5b13]',
    unitCard: 'bg-[#fcf8f3] border-amber-100 hover:bg-[#f7efe4]',
    unitSelectedCard: 'bg-[#f7efe4] border-[#9a5b13]',
    jobCard: 'bg-[#fcf9f5] border-amber-100 border-l-[4px] border-l-[#9a5b13] hover:bg-[#f6ede1]',
    swatchBg: 'bg-[#9a5b13]'
  },
  teal: {
    label: 'فیروزه‌ای',
    topBorder: 'border-t-[#0f766e]',
    leftAccent: 'border-l-[3px] border-l-[#0f766e]',
    selectedCard: 'bg-[#e2f5f2] border-[#0f766e] border-l-[4px] border-l-[#0f766e]',
    unitCard: 'bg-[#f3fbf9] border-teal-100 hover:bg-[#e5f6f3]',
    unitSelectedCard: 'bg-[#e2f5f2] border-[#0f766e]',
    jobCard: 'bg-[#f4fbfa] border-teal-100 border-l-[4px] border-l-[#0f766e] hover:bg-[#e4f5f2]',
    swatchBg: 'bg-[#0f766e]'
  },
  magenta: {
    label: 'ارغوانی',
    topBorder: 'border-t-[#86198f]',
    leftAccent: 'border-l-[3px] border-l-[#86198f]',
    selectedCard: 'bg-[#f6e4f7] border-[#86198f] border-l-[4px] border-l-[#86198f]',
    unitCard: 'bg-[#fcf5fc] border-fuchsia-100 hover:bg-[#f7e9f8]',
    unitSelectedCard: 'bg-[#f6e4f7] border-[#86198f]',
    jobCard: 'bg-[#fcf6fc] border-fuchsia-100 border-l-[4px] border-l-[#86198f] hover:bg-[#f6e8f7]',
    swatchBg: 'bg-[#86198f]'
  },
  blue: {
    label: 'آبی',
    topBorder: 'border-t-[#1d4ed8]',
    leftAccent: 'border-l-[3px] border-l-[#1d4ed8]',
    selectedCard: 'bg-[#e6effe] border-[#1d4ed8] border-l-[4px] border-l-[#1d4ed8]',
    unitCard: 'bg-[#f5f8ff] border-blue-100 hover:bg-[#ebf1fe]',
    unitSelectedCard: 'bg-[#e6effe] border-[#1d4ed8]',
    jobCard: 'bg-[#f6f9ff] border-blue-100 border-l-[4px] border-l-[#1d4ed8] hover:bg-[#eaf0fe]',
    swatchBg: 'bg-[#1d4ed8]'
  },
  slate: {
    label: 'خاکستری',
    topBorder: 'border-t-[#334155]',
    leftAccent: 'border-l-[3px] border-l-[#334155]',
    selectedCard: 'bg-slate-200 border-[#334155] border-l-[4px] border-l-[#334155]',
    unitCard: 'bg-slate-50 border-slate-200 hover:bg-slate-100',
    unitSelectedCard: 'bg-slate-200 border-[#334155]',
    jobCard: 'bg-slate-50 border-slate-200 border-l-[4px] border-l-[#334155] hover:bg-slate-100',
    swatchBg: 'bg-[#334155]'
  }
};

const ROLE_OPTIONS = [
  'سایر',
  'بهره‌بردار/نوبتکار',
  'تکنسین/استادکار',
  'کارشناس/مهندس',
  'کارمند اداری',
  'مدیریت/سرپرستی',
  'آتش‌نشان/ایمنی'
];

const WORK_TYPE_OPTIONS = [
  'عملیاتی',
  'اداری',
  'اداری و عملیاتی',
  ''
];

const DEFAULT_AGENT_SUGGESTIONS = [
  'صدای صنعتی بالای حد مجاز',
  'تنش حرارتی (WBGT)',
  'بخارات بنزن و آروماتیک‌ها',
  'گازهای سمی (کلر / H2S / CO)',
  'حلال‌های آلی فرار (VOC)',
  'پوسچر نامناسب و جابجایی دستی بار',
  'ارتعاش دست-بازو / تمام بدن',
  'روشنایی نامطلوب',
  'کار با نمایشگر و استرس نوبت‌کاری',
  'آلودگی میکروبی / پساب صنعتی'
];

const toFaNum = (n: number | string) => {
  return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
};

export const JobExposureManagementHub: React.FC<JobExposureManagementHubProps> = ({
  onBackToDashboard
}) => {
  const [complexes, setComplexes] = useState<ExposureComplexItem[]>([]);
  const [units, setUnits] = useState<ExposureUnitItem[]>([]);
  const [jobs, setJobs] = useState<ExposureJobItem[]>([]);
  const [catalogAgents, setCatalogAgents] = useState<string[]>(DEFAULT_AGENT_SUGGESTIONS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [selectedComplexId, setSelectedComplexId] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [activeDetailJobId, setActiveDetailJobId] = useState<string | null>(null);

  const [complexSearch, setComplexSearch] = useState('');
  const [unitSearch, setUnitSearch] = useState('');
  const [jobSearch, setJobSearch] = useState('');

  // Modal states
  const [complexModal, setComplexModal] = useState<{ open: boolean; editing?: ExposureComplexItem; name: string; themeColor: ComplexThemeColor }>({
    open: false,
    name: '',
    themeColor: 'crimson'
  });
  const [unitModal, setUnitModal] = useState<{ open: boolean; editing?: ExposureUnitItem; name: string }>({
    open: false,
    name: ''
  });
  const [jobModal, setJobModal] = useState<{
    open: boolean;
    editing?: ExposureJobItem;
    title: string;
    roleType: string;
    workType: string;
    workerCount: number;
    segGroup: string;
    exposureAgents: string[];
    customAgent: string;
    exposureDurationHours: string;
    existingControls: string;
    exposureNotes: string;
  }>({
    open: false,
    title: '',
    roleType: 'سایر',
    workType: 'عملیاتی',
    workerCount: 1,
    segGroup: '',
    exposureAgents: [],
    customAgent: '',
    exposureDurationHours: '',
    existingControls: '',
    exposureNotes: ''
  });

  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'complex' | 'unit' | 'job';
    id: string;
    label: string;
  } | null>(null);

  // Excel import modal state
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelRows, setExcelRows] = useState<ExcelImportRow[]>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelMode, setExcelMode] = useState<'merge' | 'replace'>('merge');
  const [excelError, setExcelError] = useState<string | null>(null);
  const [pdfImportOpen, setPdfImportOpen] = useState(false);
  const [reviewQueueOpen, setReviewQueueOpen] = useState(false);
  const [pendingQueueCount, setPendingQueueCount] = useState<number | null>(null);
  const [jobHistorySummaries, setJobHistorySummaries] = useState<Record<string, JobHistorySummaryEntry>>({});
  const [historyModalJob, setHistoryModalJob] = useState<{
    id: string;
    title: string;
    complexName?: string;
    unitName?: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      try {
        const [hierarchy, catalogRes, queueRes] = await Promise.all([
          fetchExposureHierarchy(),
          apiFetch('/api/agent-catalog?inUseOnly=false&pageSize=200').then(r => (r.ok ? r.json() : null)).catch(() => null),
          fetchJobReviewQueue().catch(() => null)
        ]);
        if (!mounted) return;
        setComplexes(hierarchy.complexes);
        setUnits(hierarchy.units);
        setJobs(hierarchy.jobs);
        setJobHistorySummaries(hierarchy.jobHistorySummaries || {});
        if (queueRes) setPendingQueueCount(queueRes.totalPending);

        if (catalogRes && Array.isArray(catalogRes.items) && catalogRes.items.length > 0) {
          const names = Array.from(
            new Set([
              ...catalogRes.items.map((a: { nameFa?: string }) => a.nameFa || '').filter(Boolean),
              ...DEFAULT_AGENT_SUGGESTIONS
            ])
          );
          setCatalogAgents(names);
        }

        if (hierarchy.complexes.length > 0) {
          const firstComp = hierarchy.complexes[0];
          setSelectedComplexId(firstComp.id);
          const compUnits = hierarchy.units.filter(u => u.complexId === firstComp.id);
          // Default to UT if available (matches reference workflow), otherwise second/first unit
          const preferredUnit = compUnits.find(u => u.name === 'UT') || compUnits[0];
          if (preferredUnit) setSelectedUnitId(preferredUnit.id);
        }
      } catch (err: any) {
        if (mounted) {
          setBannerMessage({ type: 'error', text: err.message || 'خطا در بارگذاری اطلاعات' });
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, []);

  const showToast = (type: 'success' | 'error', text: string) => {
    setBannerMessage({ type, text });
    window.setTimeout(() => {
      setBannerMessage(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Precomputed counts per complex and unit
  const unitCountByComplex = useMemo(() => {
    const map: Record<string, number> = {};
    for (const u of units) {
      map[u.complexId] = (map[u.complexId] || 0) + 1;
    }
    return map;
  }, [units]);

  const jobCountByComplex = useMemo(() => {
    const map: Record<string, number> = {};
    for (const j of jobs) {
      map[j.complexId] = (map[j.complexId] || 0) + 1;
    }
    return map;
  }, [jobs]);

  const jobCountByUnit = useMemo(() => {
    const map: Record<string, number> = {};
    for (const j of jobs) {
      map[j.unitId] = (map[j.unitId] || 0) + 1;
    }
    return map;
  }, [jobs]);

  const activeComplex = useMemo(
    () => complexes.find(c => c.id === selectedComplexId) || complexes[0] || null,
    [complexes, selectedComplexId]
  );

  const activeTheme: ThemeStyle = activeComplex ? THEME_STYLES[activeComplex.themeColor] || THEME_STYLES.crimson : THEME_STYLES.crimson;

  const filteredComplexes = useMemo(() => {
    const q = complexSearch.trim().toLowerCase();
    if (!q) return complexes;
    return complexes.filter(c => c.name.toLowerCase().includes(q));
  }, [complexes, complexSearch]);

  const unitsInActiveComplex = useMemo(() => {
    if (!activeComplex) return [];
    return units.filter(u => u.complexId === activeComplex.id);
  }, [units, activeComplex]);

  const filteredUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    if (!q) return unitsInActiveComplex;
    return unitsInActiveComplex.filter(u => u.name.toLowerCase().includes(q));
  }, [unitsInActiveComplex, unitSearch]);

  const activeUnit = useMemo(() => {
    const found = unitsInActiveComplex.find(u => u.id === selectedUnitId);
    return found || unitsInActiveComplex[0] || null;
  }, [unitsInActiveComplex, selectedUnitId]);

  const jobsInActiveUnit = useMemo(() => {
    if (!activeUnit) return [];
    return jobs.filter(j => j.unitId === activeUnit.id);
  }, [jobs, activeUnit]);

  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    if (!q) return jobsInActiveUnit;
    return jobsInActiveUnit.filter(
      j =>
        j.title.toLowerCase().includes(q) ||
        j.roleType.toLowerCase().includes(q) ||
        j.workType.toLowerCase().includes(q) ||
        (j.segGroup || '').toLowerCase().includes(q) ||
        (j.exposureAgents || []).some(a => a.toLowerCase().includes(q))
    );
  }, [jobsInActiveUnit, jobSearch]);

  const handleSelectComplex = (comp: ExposureComplexItem) => {
    setSelectedComplexId(comp.id);
    setUnitSearch('');
    setJobSearch('');
    const compUnits = units.filter(u => u.complexId === comp.id);
    const preferred = compUnits.find(u => u.name === 'UT') || compUnits[0];
    setSelectedUnitId(preferred ? preferred.id : '');
  };

  // Complex CRUD handlers
  const handleSaveComplex = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!complexModal.name.trim()) return;
    setSaving(true);
    try {
      if (complexModal.editing) {
        const updated = await updateExposureComplex(complexModal.editing.id, {
          name: complexModal.name.trim(),
          themeColor: complexModal.themeColor
        });
        setComplexes(prev => prev.map(c => (c.id === updated.id ? updated : c)));
        showToast('success', `مجتمع «${updated.name}» با موفقیت ویرایش شد.`);
      } else {
        const created = await createExposureComplex({
          name: complexModal.name.trim(),
          themeColor: complexModal.themeColor
        });
        setComplexes(prev => [...prev, created]);
        setSelectedComplexId(created.id);
        setSelectedUnitId('');
        showToast('success', `مجتمع «${created.name}» اضافه شد.`);
      }
      setComplexModal({ open: false, name: '', themeColor: 'crimson' });
    } catch (err: any) {
      showToast('error', err.message || 'خطا در ذخیره‌سازی مجتمع');
    } finally {
      setSaving(false);
    }
  };

  // Unit CRUD handlers
  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitModal.name.trim() || !activeComplex) return;
    setSaving(true);
    try {
      if (unitModal.editing) {
        const updated = await updateExposureUnit(unitModal.editing.id, {
          name: unitModal.name.trim()
        });
        setUnits(prev => prev.map(u => (u.id === updated.id ? updated : u)));
        showToast('success', `واحد «${updated.name}» ویرایش شد.`);
      } else {
        const created = await createExposureUnit({
          complexId: activeComplex.id,
          name: unitModal.name.trim()
        });
        setUnits(prev => [...prev, created]);
        setSelectedUnitId(created.id);
        showToast('success', `واحد «${created.name}» به ${activeComplex.name} اضافه شد.`);
      }
      setUnitModal({ open: false, name: '' });
    } catch (err: any) {
      showToast('error', err.message || 'خطا در ذخیره‌سازی واحد');
    } finally {
      setSaving(false);
    }
  };

  // Job & Exposure Specs modal helpers
  const openCreateJobModal = () => {
    if (!activeComplex || !activeUnit) return;
    setJobModal({
      open: true,
      editing: undefined,
      title: '',
      roleType: 'سایر',
      workType: 'عملیاتی',
      workerCount: 1,
      segGroup: '',
      exposureAgents: [],
      customAgent: '',
      exposureDurationHours: '۸ ساعت',
      existingControls: '',
      exposureNotes: ''
    });
  };

  const openEditJobModal = (job: ExposureJobItem) => {
    setJobModal({
      open: true,
      editing: job,
      title: job.title,
      roleType: job.roleType || 'سایر',
      workType: job.workType || '',
      workerCount: job.workerCount || 1,
      segGroup: job.segGroup || '',
      exposureAgents: job.exposureAgents || [],
      customAgent: '',
      exposureDurationHours: job.exposureDurationHours || '',
      existingControls: job.existingControls || '',
      exposureNotes: job.exposureNotes || ''
    });
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobModal.title.trim() || !activeComplex || !activeUnit) return;
    setSaving(true);
    try {
      const payload: Partial<ExposureJobItem> = {
        complexId: activeComplex.id,
        unitId: activeUnit.id,
        title: jobModal.title.trim(),
        roleType: jobModal.roleType,
        workType: jobModal.workType,
        workerCount: Math.max(1, Number(jobModal.workerCount) || 1),
        segGroup: jobModal.segGroup.trim(),
        exposureAgents: jobModal.exposureAgents,
        exposureDurationHours: jobModal.exposureDurationHours.trim(),
        existingControls: jobModal.existingControls.trim(),
        exposureNotes: jobModal.exposureNotes.trim()
      };

      if (jobModal.editing) {
        const updated = await updateExposureJob(jobModal.editing.id, payload);
        setJobs(prev => prev.map(j => (j.id === updated.id ? updated : j)));
        showToast('success', `اطلاعات و مشخصات مواجهه «${updated.title}» ذخیره شد.`);
      } else {
        const created = await createExposureJob(payload);
        setJobs(prev => [...prev, created]);
        showToast('success', `شغل «${created.title}» با موفقیت ثبت شد.`);
      }
      fetchExposureHierarchy()
        .then(h => {
          if (h.jobHistorySummaries) setJobHistorySummaries(h.jobHistorySummaries);
        })
        .catch(() => {});
      setJobModal(prev => ({ ...prev, open: false }));
    } catch (err: any) {
      showToast('error', err.message || 'خطا در ثبت اطلاعات شغل');
    } finally {
      setSaving(false);
    }
  };

  const handleExecuteDelete = async () => {
    if (!confirmDelete) return;
    setSaving(true);
    try {
      if (confirmDelete.type === 'complex') {
        await deleteExposureComplex(confirmDelete.id);
        const remainingComplexes = complexes.filter(c => c.id !== confirmDelete.id);
        setComplexes(remainingComplexes);
        setUnits(prev => prev.filter(u => u.complexId !== confirmDelete.id));
        setJobs(prev => prev.filter(j => j.complexId !== confirmDelete.id));
        if (selectedComplexId === confirmDelete.id) {
          const nextComp = remainingComplexes[0];
          setSelectedComplexId(nextComp ? nextComp.id : '');
          const nextUnits = nextComp ? units.filter(u => u.complexId === nextComp.id) : [];
          setSelectedUnitId(nextUnits[0]?.id || '');
        }
      } else if (confirmDelete.type === 'unit') {
        await deleteExposureUnit(confirmDelete.id);
        const remainingUnits = units.filter(u => u.id !== confirmDelete.id);
        setUnits(remainingUnits);
        setJobs(prev => prev.filter(j => j.unitId !== confirmDelete.id));
        if (selectedUnitId === confirmDelete.id) {
          const nextUnit = remainingUnits.find(u => u.complexId === activeComplex?.id);
          setSelectedUnitId(nextUnit ? nextUnit.id : '');
        }
      } else if (confirmDelete.type === 'job') {
        await deleteExposureJob(confirmDelete.id);
        setJobs(prev => prev.filter(j => j.id !== confirmDelete.id));
      }
      showToast('success', `«${confirmDelete.label}» حذف شد.`);
      setConfirmDelete(null);
    } catch (err: any) {
      showToast('error', err.message || 'خطا در حذف مورد انتخاب‌شده');
    } finally {
      setSaving(false);
    }
  };

  // Excel parsing and template download
  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExcelError(null);
    setExcelFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('شیت معتبری در فایل اکسل یافت نشد.');
      const ws = wb.Sheets[firstSheet];
      const rawObjects = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });

      const normalizeKey = (k: string) => k.replace(/\s+/g, ' ').trim().toLowerCase();
      const pick = (row: Record<string, any>, candidates: string[]) => {
        for (const key of Object.keys(row)) {
          const nk = normalizeKey(key);
          if (candidates.some(c => nk.includes(c))) {
            return String(row[key] ?? '').trim();
          }
        }
        return '';
      };

      const parsed: ExcelImportRow[] = rawObjects
        .map(row => {
          const complex = pick(row, ['مجتمع', 'complex']);
          const unit = pick(row, ['واحد', 'unit', 'department']);
          const jobTitle = pick(row, ['عنوان شغل', 'شغل', 'job']);
          const roleType = pick(row, ['نوع نقش', 'نقش', 'role']);
          const workType = pick(row, ['نوع کار', 'وظیفه محوله', 'work']);
          const workerStr = pick(row, ['تعداد', 'نفرات', 'worker', 'count']);
          const segGroup = pick(row, ['گروه مواجهه', 'seg']);
          const agentsStr = pick(row, ['عوامل', 'عامل', 'agent', 'hazard']);
          const exposureDurationHours = pick(row, ['مدت', 'ساعت', 'duration']);
          const existingControls = pick(row, ['کنترل', 'control']);
          const exposureNotes = pick(row, ['توضیح', 'note']);

          return {
            complex,
            unit,
            jobTitle,
            roleType: roleType || 'سایر',
            workType,
            workerCount: Math.max(1, parseInt(workerStr, 10) || 1),
            segGroup,
            exposureAgents: agentsStr ? agentsStr.split(/[,،;؛]/).map(s => s.trim()).filter(Boolean) : [],
            exposureDurationHours,
            existingControls,
            exposureNotes
          };
        })
        .filter(r => r.complex && r.unit && r.jobTitle);

      if (parsed.length === 0) {
        throw new Error('ستون‌های «مجتمع»، «واحد» و «عنوان شغل» در فایل یافت نشد یا ردیف معتبری وجود ندارد.');
      }

      setExcelRows(parsed);
    } catch (err: any) {
      setExcelRows([]);
      setExcelError(err.message || 'خطا در خواندن فایل اکسل');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmExcelImport = async () => {
    if (excelRows.length === 0) return;
    setSaving(true);
    try {
      const res = await importExposureExcelRows(excelRows, excelMode);
      setComplexes(res.complexes);
      setUnits(res.units);
      setJobs(res.jobs);
      if (res.jobHistorySummaries) {
        setJobHistorySummaries(res.jobHistorySummaries);
      } else {
        fetchExposureHierarchy()
          .then(h => {
            if (h.jobHistorySummaries) setJobHistorySummaries(h.jobHistorySummaries);
          })
          .catch(() => {});
      }
      if (res.complexes.length > 0 && !res.complexes.some(c => c.id === selectedComplexId)) {
        const c0 = res.complexes[0];
        setSelectedComplexId(c0.id);
        const u0 = res.units.find(u => u.complexId === c0.id);
        setSelectedUnitId(u0 ? u0.id : '');
      }
      setExcelModalOpen(false);
      setExcelRows([]);
      setExcelFileName('');
      if (res.safeImport) {
        const s = res.safeImport;
        showToast(
          'success',
          `بررسی امن اکسل انجام شد: ${toFaNum(s.matchedJobsCount)} شغل منطبق، ${toFaNum(s.queuedUnitsCount)} واحد و ${toFaNum(s.queuedJobsCount)} شغل در صف بررسی، ${toFaNum(s.unmatchedComplexes.length)} مجتمع ناشناس (ساخت بی‌صدا: ۰).`
        );
        fetchJobReviewQueue().then(q => setPendingQueueCount(q.totalPending)).catch(() => undefined);
      } else {
        showToast('success', `${toFaNum(res.importedJobsCount)} ردیف شغلی از اکسل با موفقیت وارد شد.`);
      }
    } catch (err: any) {
      setExcelError(err.message || 'خطا در ذخیره داده‌های اکسل');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadSampleExcel = () => {
    const sampleData = [
      {
        'مجتمع': activeComplex?.name || 'آب نیرو',
        'واحد': activeUnit?.name || 'بخار و سوخت',
        'عنوان شغل (یکدست‌شده)': 'تکنسین تعمیرات برق',
        'نوع نقش (پیشنهادی)': 'تکنسین/استادکار',
        'نوع کار (از وظیفه محوله)': 'عملیاتی',
        'تعداد نفرات': 2,
        'گروه مواجهه مشابه (SEG)': 'SEG-UT-ELEC',
        'عوامل زیان‌آور مواجهه': 'صدای صنعتی، برق گرفتگی، تنش حرارتی',
        'مدت مواجهه': '۸ ساعت',
        'کنترل‌های موجود': 'قفل‌گذاری و برچسب‌گذاری LOTO، کفش عایق',
        'توضیحات': 'پایش سالیانه انجام شود'
      }
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'مشاغل');
    XLSX.writeFile(wb, 'sample-job-exposure-template.xlsx');
  };

  const activeDetailJob = activeDetailJobId
    ? jobs.find(j => j.id === activeDetailJobId) || null
    : null;
  const activeDetailComplex = activeDetailJob
    ? complexes.find(c => c.id === activeDetailJob.complexId) || null
    : null;
  const activeDetailUnit = activeDetailJob
    ? units.find(u => u.id === activeDetailJob.unitId) || null
    : null;

  if (activeDetailJob && activeDetailComplex && activeDetailUnit) {
    return (
      <JobDetailExposurePage
        complex={activeDetailComplex}
        unit={activeDetailUnit}
        job={activeDetailJob}
        onJobUpdated={updatedJob => {
          setJobs(prev => prev.map(j => (j.id === updatedJob.id ? updatedJob : j)));
          fetchExposureHierarchy()
            .then(h => {
              if (h.jobHistorySummaries) setJobHistorySummaries(h.jobHistorySummaries);
            })
            .catch(() => {});
        }}
        onBackToJobsList={() => setActiveDetailJobId(null)}
      />
    );
  }

  return (
    <div className="space-y-4 pb-10 text-right animate-fadeIn">
      {/* Top Action Header Bar (Matches reference screenshot layout) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300/90 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
          >
            <ArrowRight className="w-3.5 h-3.5 text-slate-600" />
            <span>بازگشت به صفحه اصلی</span>
          </button>

          <h1 className="text-lg sm:text-xl font-black text-slate-900">
            مدیریت مواجهه مشاغل
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReviewQueueOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300/90 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
          >
            <ListChecks className="w-4 h-4 text-amber-700" />
            <span>صف بررسی تطبیق مشاغل</span>
            {pendingQueueCount !== null && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-200/80 text-amber-950 text-[11px] font-black tabular-nums">
                {toFaNum(pendingQueueCount)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setPdfImportOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
          >
            <FileUp className="w-4 h-4" />
            <span>درون‌ریزی شناسنامه شغل‌ها (PDF)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setExcelError(null);
              setExcelRows([]);
              setExcelFileName('');
              setExcelModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300/90 text-xs font-bold shadow-2xs transition cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>ورود از اکسل</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Toast */}
      {bannerMessage && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs font-bold ${
            bannerMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {bannerMessage.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{bannerMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center space-y-3">
          <Loader2 className="w-8 h-8 text-[#06556c] animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-600">در حال بارگذاری ساختار مجتمع‌ها، واحدها و مشاغل...</p>
        </div>
      ) : (
        /* 3-Column Master-Detail Layout */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* COLUMN 1 (Right in RTL): Complexes (مجتمع‌ها) */}
          <section
            className={`lg:col-span-3 bg-white rounded-2xl border border-slate-200 ${activeTheme.topBorder} border-t-[3px] shadow-xs flex flex-col overflow-hidden`}
          >
            <div className="p-4 pb-3 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-slate-900">مجتمع‌ها</h2>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {toFaNum(complexes.length)} مجتمع
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setComplexModal({
                      open: true,
                      editing: undefined,
                      name: '',
                      themeColor: 'crimson'
                    })
                  }
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#06556c] hover:bg-[#054558] text-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>مجتمع جدید</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={complexSearch}
                  onChange={e => setComplexSearch(e.target.value)}
                  placeholder="جستجوی مجتمع"
                  className="w-full bg-slate-100/90 border border-slate-200/80 rounded-xl pr-8 pl-7 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]/30 focus:bg-white transition"
                />
                {complexSearch && (
                  <button
                    type="button"
                    onClick={() => setComplexSearch('')}
                    className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 pb-4 space-y-2.5 overflow-y-auto max-h-[640px] flex-1">
              {filteredComplexes.length === 0 ? (
                <div className="text-center py-10 text-xs text-slate-500 font-bold">
                  مجتمعی یافت نشد.
                </div>
              ) : (
                filteredComplexes.map(comp => {
                  const style = THEME_STYLES[comp.themeColor] || THEME_STYLES.crimson;
                  const isSelected = activeComplex?.id === comp.id;
                  const uCount = unitCountByComplex[comp.id] || 0;
                  const jCount = jobCountByComplex[comp.id] || 0;

                  return (
                    <div
                      key={comp.id}
                      onClick={() => handleSelectComplex(comp)}
                      className={`rounded-xl px-3.5 py-3 border transition cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? style.selectedCard
                          : `${style.unitCard} ${style.leftAccent}`
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-black text-slate-900 truncate">
                          {comp.name}
                        </div>
                        <div className="text-[11px] font-medium text-slate-600 mt-0.5 tabular-nums">
                          {toFaNum(uCount)} واحد، {toFaNum(jCount)} شغل
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={e => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setComplexModal({
                              open: true,
                              editing: comp,
                              name: comp.name,
                              themeColor: comp.themeColor
                            })
                          }
                          title="ویرایش مجتمع"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/70 transition cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              type: 'complex',
                              id: comp.id,
                              label: comp.name
                            })
                          }
                          title="حذف مجتمع"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-white/70 transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* COLUMN 2 (Middle in RTL): Units of Active Complex */}
          <section
            className={`lg:col-span-3 bg-white rounded-2xl border border-slate-200 ${activeTheme.topBorder} border-t-[3px] shadow-xs flex flex-col overflow-hidden`}
          >
            <div className="p-4 pb-3 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-slate-900 truncate">
                    {activeComplex ? `واحدهای ${activeComplex.name}` : 'واحدها'}
                  </h2>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {toFaNum(unitsInActiveComplex.length)} واحد
                  </span>
                </div>

                <button
                  type="button"
                  disabled={!activeComplex}
                  onClick={() => setUnitModal({ open: true, editing: undefined, name: '' })}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#06556c] hover:bg-[#054558] disabled:opacity-40 text-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>واحد جدید</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={unitSearch}
                  onChange={e => setUnitSearch(e.target.value)}
                  placeholder="جستجوی واحد"
                  className="w-full bg-slate-100/90 border border-slate-200/80 rounded-xl pr-8 pl-7 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]/30 focus:bg-white transition"
                />
                {unitSearch && (
                  <button
                    type="button"
                    onClick={() => setUnitSearch('')}
                    className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 pb-4 space-y-2.5 overflow-y-auto max-h-[640px] flex-1">
              {!activeComplex ? (
                <div className="text-center py-10 text-xs text-slate-500 font-bold">
                  یک مجتمع انتخاب کنید.
                </div>
              ) : filteredUnits.length === 0 ? (
                <div className="text-center py-10 text-xs text-slate-500 font-bold">
                  واحدی یافت نشد.
                </div>
              ) : (
                filteredUnits.map(unit => {
                  const isSelected = activeUnit?.id === unit.id;
                  const jCount = jobCountByUnit[unit.id] || 0;

                  return (
                    <div
                      key={unit.id}
                      onClick={() => {
                        setSelectedUnitId(unit.id);
                        setJobSearch('');
                      }}
                      className={`rounded-xl px-3.5 py-3 border transition cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected ? activeTheme.unitSelectedCard : activeTheme.unitCard
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-black text-slate-900 truncate">
                          {unit.name}
                        </div>
                        <div className="text-[11px] font-medium text-slate-600 mt-0.5 tabular-nums">
                          {toFaNum(jCount)} شغل
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={e => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setUnitModal({
                              open: true,
                              editing: unit,
                              name: unit.name
                            })
                          }
                          title="ویرایش واحد"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/70 transition cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              type: 'unit',
                              id: unit.id,
                              label: unit.name
                            })
                          }
                          title="حذف واحد"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-white/70 transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* COLUMN 3 (Left in RTL): Jobs in Active Unit */}
          <section
            className={`lg:col-span-6 bg-white rounded-2xl border border-slate-200 ${activeTheme.topBorder} border-t-[3px] shadow-xs flex flex-col overflow-hidden`}
          >
            <div className="p-4 pb-3 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-slate-900 truncate">
                    {activeUnit ? `مشاغل واحد ${activeUnit.name}` : 'مشاغل واحد'}
                  </h2>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {activeComplex && activeUnit
                      ? `${activeComplex.name}، ${toFaNum(jobsInActiveUnit.length)} شغل`
                      : 'واحدی انتخاب نشده است'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={!activeComplex || !activeUnit}
                  onClick={openCreateJobModal}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#06556c] hover:bg-[#054558] disabled:opacity-40 text-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>شغل جدید</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={jobSearch}
                  onChange={e => setJobSearch(e.target.value)}
                  placeholder="جستجوی شغل یا گروه مواجهه"
                  className="w-full bg-slate-100/90 border border-slate-200/80 rounded-xl pr-8 pl-7 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]/30 focus:bg-white transition"
                />
                {jobSearch && (
                  <button
                    type="button"
                    onClick={() => setJobSearch('')}
                    className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 pb-4 space-y-2.5 overflow-y-auto max-h-[640px] flex-1">
              {!activeUnit ? (
                <div className="text-center py-12 text-xs text-slate-500 font-bold">
                  یک واحد را برای مشاهده و ثبت مشاغل انتخاب کنید.
                </div>
              ) : filteredJobs.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-500 font-bold">
                  شغلی در این واحد یافت نشد.
                </div>
              ) : (
                filteredJobs.map(job => {
                  const activityCount = job.activities?.length || 0;
                  const agentCount = job.exposureAgents?.length || 0;
                  const histSummary = jobHistorySummaries[job.id];
                  return (
                    <div
                      key={job.id}
                      onClick={() => setActiveDetailJobId(job.id)}
                      title="کلیک برای ورود به صفحه فعالیت‌ها و کاربرگ COHRA این شغل"
                      className={`rounded-xl px-4 py-3 border transition cursor-pointer flex items-center justify-between gap-3 ${activeTheme.jobCard}`}
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-black text-slate-900 leading-snug">
                            {job.title}
                          </span>
                          {histSummary?.hasRealChanges && (
                            <span
                              title={`آخرین تغییر: ${formatJalaliDate(histSummary.lastChangedAt)}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-800 tabular-nums"
                            >
                              تغییر یافته · {formatJalaliDate(histSummary.lastChangedAt)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {job.roleType && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-teal-50/90 border border-teal-200/80 text-[11px] font-bold text-slate-700">
                              {job.roleType}
                            </span>
                          )}
                          {job.workType && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
                              {job.workType}
                            </span>
                          )}
                          {job.segGroup && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-bold font-mono">
                              SEG: {job.segGroup}
                            </span>
                          )}
                          {activityCount > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 border border-sky-200 text-[10px] font-bold tabular-nums">
                              {toFaNum(activityCount)} فعالیت
                            </span>
                          )}
                          {agentCount > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold tabular-nums">
                              {toFaNum(agentCount)} عامل زیان‌آور
                            </span>
                          )}
                        </div>

                        {(job.officialWorkerCount !== undefined ||
                          job.contractorWorkerCount !== undefined ||
                          job.dailyWorkHours !== undefined) && (
                          <div className="text-[11px] font-medium text-slate-600 tabular-nums flex flex-wrap items-center gap-2">
                            {job.officialWorkerCount !== undefined && job.officialWorkerCount !== null && (
                              <span>رسمی: {toFaNum(job.officialWorkerCount)}</span>
                            )}
                            {job.contractorWorkerCount !== undefined && job.contractorWorkerCount !== null && (
                              <span>قراردادی: {toFaNum(job.contractorWorkerCount)}</span>
                            )}
                            {job.dailyWorkHours !== undefined && job.dailyWorkHours !== null && (
                              <span>ساعت کار روزانه: {toFaNum(job.dailyWorkHours)}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="text-center min-w-[32px] ml-1">
                          <div className="text-sm font-black text-slate-900 tabular-nums leading-none">
                            {toFaNum(job.workerCount || 1)}
                          </div>
                          <div className="text-[10px] font-medium text-slate-500 mt-0.5">
                            نفر
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setHistoryModalJob({
                              id: job.id,
                              title: job.title,
                              complexName: activeComplex?.name,
                              unitName: activeUnit?.name,
                            })
                          }
                          title="مشاهده سوابق تغییرات شناسنامه شغل"
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#06556c] text-slate-700 hover:text-[#06556c] text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                        >
                          <History className="w-3 h-3" />
                          <span>مشاهده سوابق</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditJobModal(job)}
                          title="ویرایش مشخصات پایه شغل"
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#06556c] text-slate-700 hover:text-[#06556c] text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>ویرایش</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              type: 'job',
                              id: job.id,
                              label: job.title
                            })
                          }
                          title="حذف شغل"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-white transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE / EDIT COMPLEX                                              */}
      {/* ========================================================================= */}
      {complexModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                {complexModal.editing ? 'ویرایش مجتمع' : 'افزودن مجتمع جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setComplexModal({ open: false, name: '', themeColor: 'crimson' })}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveComplex} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  نام مجتمع *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={complexModal.name}
                  onChange={e => setComplexModal(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="مثلاً: مجتمع الفین"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  رنگ شاخص مجتمع
                </label>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(THEME_STYLES) as ComplexThemeColor[]).map(key => {
                    const st = THEME_STYLES[key];
                    const selected = complexModal.themeColor === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setComplexModal(prev => ({ ...prev, themeColor: key }))}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
                          selected ? 'border-slate-900 bg-slate-100' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full ${st.swatchBg}`} />
                        <span>{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setComplexModal({ open: false, name: '', themeColor: 'crimson' })}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'در حال ذخیره...' : complexModal.editing ? 'ذخیره تغییرات' : 'ثبت مجتمع'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE / EDIT UNIT                                                 */}
      {/* ========================================================================= */}
      {unitModal.open && activeComplex && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                {unitModal.editing ? 'ویرایش واحد' : `افزودن واحد جدید به ${activeComplex.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setUnitModal({ open: false, name: '' })}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUnit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  نام واحد *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={unitModal.name}
                  onChange={e => setUnitModal(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="مثلاً: UT یا آب صنعتی"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnitModal({ open: false, name: '' })}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'در حال ذخیره...' : unitModal.editing ? 'ذخیره تغییرات' : 'ثبت واحد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE / EDIT JOB & EXPOSURE SPECIFICATIONS                        */}
      {/* ========================================================================= */}
      {jobModal.open && activeComplex && activeUnit && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  {jobModal.editing ? 'ویرایش شغل و ثبت مشخصات مواجهه' : 'تعریف شغل جدید و مشخصات مواجهه'}
                </h3>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  مجتمع {activeComplex.name} • واحد {activeUnit.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setJobModal(prev => ({ ...prev, open: false }))}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveJob} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    عنوان شغل (یکدست‌شده) *
                  </label>
                  <input
                    type="text"
                    required
                    value={jobModal.title}
                    onChange={e => setJobModal(prev => ({ ...prev, title: e.target.value }))}
                    placeholder="مثلاً: نوبتکار اتاق کنترل"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    نوع نقش (پیشنهادی)
                  </label>
                  <select
                    value={jobModal.roleType}
                    onChange={e => setJobModal(prev => ({ ...prev, roleType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  >
                    {!ROLE_OPTIONS.includes(jobModal.roleType) && jobModal.roleType && (
                      <option value={jobModal.roleType}>{jobModal.roleType}</option>
                    )}
                    {ROLE_OPTIONS.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    نوع کار (از وظیفه محوله)
                  </label>
                  <select
                    value={jobModal.workType}
                    onChange={e => setJobModal(prev => ({ ...prev, workType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 bg-white focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  >
                    {!WORK_TYPE_OPTIONS.includes(jobModal.workType) && jobModal.workType && (
                      <option value={jobModal.workType}>{jobModal.workType}</option>
                    )}
                    <option value="">نامشخص / ثبت نشده</option>
                    <option value="عملیاتی">عملیاتی</option>
                    <option value="اداری">اداری</option>
                    <option value="اداری و عملیاتی">اداری و عملیاتی</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    تعداد نفرات شاغل
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={jobModal.workerCount}
                    onChange={e => setJobModal(prev => ({ ...prev, workerCount: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    گروه مواجهه مشابه (SEG)
                  </label>
                  <input
                    type="text"
                    value={jobModal.segGroup}
                    onChange={e => setJobModal(prev => ({ ...prev, segGroup: e.target.value }))}
                    placeholder="مثلاً: SEG-UT-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  />
                </div>
              </div>

              {/* Exposure Profile Section */}
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-900">
                    مشخصات مواجهه شغلی و عوامل زیان‌آور
                  </span>
                  <span className="text-[11px] font-bold text-slate-500">
                    {toFaNum(jobModal.exposureAgents.length)} مورد انتخاب شده
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  {catalogAgents.map(agentName => {
                    const checked = jobModal.exposureAgents.includes(agentName);
                    return (
                      <label
                        key={agentName}
                        className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer py-1 px-1.5 rounded-lg hover:bg-white"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setJobModal(prev => ({
                              ...prev,
                              exposureAgents: checked
                                ? prev.exposureAgents.filter(a => a !== agentName)
                                : [...prev.exposureAgents, agentName]
                            }));
                          }}
                          className="rounded border-slate-300 text-[#06556c] focus:ring-[#06556c]"
                        />
                        <span className="truncate">{agentName}</span>
                      </label>
                    );
                  })}
                </div>

                {/* Add custom agent */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={jobModal.customAgent}
                    onChange={e => setJobModal(prev => ({ ...prev, customAgent: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && jobModal.customAgent.trim()) {
                        e.preventDefault();
                        const val = jobModal.customAgent.trim();
                        if (!jobModal.exposureAgents.includes(val)) {
                          setJobModal(prev => ({
                            ...prev,
                            exposureAgents: [...prev.exposureAgents, val],
                            customAgent: ''
                          }));
                          if (!catalogAgents.includes(val)) {
                            setCatalogAgents(prev => [...prev, val]);
                          }
                        }
                      }
                    }}
                    placeholder="افزودن عامل زیان‌آور دلخواه..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = jobModal.customAgent.trim();
                      if (!val) return;
                      if (!jobModal.exposureAgents.includes(val)) {
                        setJobModal(prev => ({
                          ...prev,
                          exposureAgents: [...prev.exposureAgents, val],
                          customAgent: ''
                        }));
                        if (!catalogAgents.includes(val)) {
                          setCatalogAgents(prev => [...prev, val]);
                        }
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    افزودن
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      مدت و الگوی مواجهه
                    </label>
                    <input
                      type="text"
                      value={jobModal.exposureDurationHours}
                      onChange={e => setJobModal(prev => ({ ...prev, exposureDurationHours: e.target.value }))}
                      placeholder="مثلاً: ۸ ساعت در روز / شیفت چرخشی"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      کنترل‌های موجود (مهندسی / PPE)
                    </label>
                    <input
                      type="text"
                      value={jobModal.existingControls}
                      onChange={e => setJobModal(prev => ({ ...prev, existingControls: e.target.value }))}
                      placeholder="مثلاً: تهویه موضعی، گوشی حفاظتی"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    توضیحات تکمیلی مواجهه
                  </label>
                  <textarea
                    rows={2}
                    value={jobModal.exposureNotes}
                    onChange={e => setJobModal(prev => ({ ...prev, exposureNotes: e.target.value }))}
                    placeholder="جزئیات شرایط محیط کار، نقاط نمونه‌برداری یا ملاحظات تخصصی..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setJobModal(prev => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'در حال ذخیره...' : jobModal.editing ? 'ذخیره تغییرات' : 'ثبت شغل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: DELETE CONFIRMATION                                                */}
      {/* ========================================================================= */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">تایید حذف</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  آیا از حذف «{confirmDelete.label}» اطمینان دارید؟
                  {confirmDelete.type !== 'job' && ' تمام زیرمجموعه‌های وابسته نیز حذف خواهند شد.'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleExecuteDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'در حال حذف...' : 'حذف نهایی'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: EXCEL IMPORT (ورود از اکسل)                                        */}
      {/* ========================================================================= */}
      {excelModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <h3 className="text-sm font-black text-slate-900">ورود گروهی اطلاعات از فایل اکسل</h3>
              </div>
              <button
                type="button"
                onClick={() => setExcelModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs text-slate-700 font-medium">
                  ستون‌های استاندارد شامل: <strong>مجتمع</strong>، <strong>واحد</strong>، <strong>عنوان شغل</strong>، نوع نقش، نوع کار و تعداد نفرات است.
                </span>
                <button
                  type="button"
                  onClick={handleDownloadSampleExcel}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#06556c]" />
                  <span>دانلود فایل نمونه</span>
                </button>
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 hover:border-[#06556c] rounded-2xl p-6 text-center cursor-pointer transition bg-slate-50/50 hover:bg-slate-50 space-y-2"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileChange}
                  className="hidden"
                />
                <Upload className="w-7 h-7 text-[#06556c] mx-auto" />
                <div className="text-xs font-black text-slate-800">
                  {excelFileName ? `فایل انتخاب‌شده: ${excelFileName}` : 'برای انتخاب فایل اکسل (.xlsx, .xls, .csv) کلیک کنید'}
                </div>
                <div className="text-[11px] text-slate-500">
                  حداکثر پشتیبانی از هزاران ردیف ساختار سازمانی و مواجهه
                </div>
              </div>

              {excelError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{excelError}</span>
                </div>
              )}

              {excelRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-emerald-800">
                      {toFaNum(excelRows.length)} ردیف معتبر آماده ورود است
                    </span>

                    <div className="flex items-center gap-3 text-xs font-bold text-slate-700">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="excelImportMode"
                          checked={excelMode === 'merge'}
                          onChange={() => setExcelMode('merge')}
                        />
                        <span>افزودن به داده‌های فعلی</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="excelImportMode"
                          checked={excelMode === 'replace'}
                          onChange={() => setExcelMode('replace')}
                        />
                        <span>جایگزینی کل داده‌ها</span>
                      </label>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-slate-100 text-slate-700 font-black">
                        <tr>
                          <th className="px-3 py-2">مجتمع</th>
                          <th className="px-3 py-2">واحد</th>
                          <th className="px-3 py-2">عنوان شغل</th>
                          <th className="px-3 py-2">نوع نقش</th>
                          <th className="px-3 py-2">نوع کار</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {excelRows.slice(0, 5).map((r, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-bold">{r.complex}</td>
                            <td className="px-3 py-2">{r.unit}</td>
                            <td className="px-3 py-2">{r.jobTitle}</td>
                            <td className="px-3 py-2 text-slate-600">{r.roleType}</td>
                            <td className="px-3 py-2 text-slate-600">{r.workType || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExcelModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                بستن
              </button>
              <button
                type="button"
                disabled={saving || excelRows.length === 0}
                onClick={handleConfirmExcelImport}
                className="px-5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                {saving ? 'در حال ثبت...' : 'تایید و ثبت در سامانه'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pdfImportOpen && (
        <HsePdfImportModal
          open={pdfImportOpen}
          complexes={complexes}
          units={units}
          jobs={jobs}
          defaultComplexId={activeComplex?.id}
          defaultUnitName={activeUnit?.name || 'HSE'}
          onClose={() => setPdfImportOpen(false)}
          onImportCompleted={async (report) => {
            const refreshed = await fetchExposureHierarchy();
            setComplexes(refreshed.complexes);
            setUnits(refreshed.units);
            setJobs(refreshed.jobs);
            setJobHistorySummaries(refreshed.jobHistorySummaries || {});
            setSelectedComplexId(report.complexId);
            setSelectedUnitId(report.unitId);
            showToast(
              'success',
              `درون‌ریزی واحد «${report.unitName}» انجام شد (${toFaNum(report.jobsCreated)} شغل جدید، ${toFaNum(report.jobsReused)} شغل بروزرسانی، ${toFaNum(report.exposuresTotal)} مواجهه).`
            );
          }}
        />
      )}

      <JobReviewQueueModal
        open={reviewQueueOpen}
        onClose={() => setReviewQueueOpen(false)}
        onQueueChanged={async (summaryText) => {
          showToast('success', summaryText);
          const [refreshed, q] = await Promise.all([
            fetchExposureHierarchy(),
            fetchJobReviewQueue().catch(() => null),
          ]);
          setComplexes(refreshed.complexes);
          setUnits(refreshed.units);
          setJobs(refreshed.jobs);
          setJobHistorySummaries(refreshed.jobHistorySummaries || {});
          if (q) setPendingQueueCount(q.totalPending);
        }}
      />

      <JobChangeHistoryModal
        open={Boolean(historyModalJob)}
        jobId={historyModalJob?.id || null}
        jobTitleFallback={historyModalJob?.title}
        complexNameFallback={historyModalJob?.complexName}
        unitNameFallback={historyModalJob?.unitName}
        onClose={() => setHistoryModalJob(null)}
      />
    </div>
  );
};
