import React, { useState, useEffect } from 'react';
import { 
  FileText, 
  Save, 
  Printer, 
  Plus, 
  Sparkles, 
  CheckCircle2, 
  AlertTriangle, 
  Trash2, 
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import { WorkerRecord, AssessmentRecord, HazardCategory, AlarpStatus, JobPositionItem, SimilarExposureGroupItem, DepartmentItem, OrganizationInfo } from '../types';
import { OfficialCohraJobReportModal } from './OfficialCohraJobReportModal';
import { fetchJobs, fetchSegs, fetchDepartments, fetchOrganization } from '../services/workflowService';
import {
  ComboSelectInput,
  PETRO_UNIT_PRESETS,
  PETRO_JOB_TITLE_PRESETS,
  COHRA_TASK_PRESETS
} from './PresetInputControls';

interface PetrochemCohraProps {
  workers: WorkerRecord[];
  preselectedWorker?: WorkerRecord | null;
  onSaveRecord: (record: AssessmentRecord) => void;
  isGlobalScope?: boolean;
}

interface CohraRow {
  id: string;
  category: HazardCategory;
  categoryFa: string;
  hazardSource: string;
  healthEffect: string;
  severity: number; // 1-5
  probability: number; // 1-5
  initialRR: number;
  alarpStatus: AlarpStatus;
  barriers: string;
  residualSeverity: number;
  residualProbability: number;
  residualRR: number;
  finalAlarp: AlarpStatus;
}

const DEFAULT_COHRA_ROWS: CohraRow[] = [
  {
    id: 'ROW-1',
    category: 'chemical',
    categoryFa: 'شیمیایی',
    hazardSource: 'تماس با بنزن و آروماتیک‌ها حین نمونه‌گیری دستی',
    healthEffect: 'خطر سرطان‌زایی خون (لوسمی) و تضعیف مغز استخوان',
    severity: 5,
    probability: 4,
    initialRR: 2.0, // (5*4)/10 = 2.0
    alarpStatus: 'غیرقابل تحمل',
    barriers: 'نصب شیرهای نمونه‌برداری مداربسته (Closed-Loop) و پایش بیومارکر',
    residualSeverity: 3,
    residualProbability: 2,
    residualRR: 0.6,
    finalAlarp: 'قابل تحمل'
  },
  {
    id: 'ROW-2',
    category: 'physical',
    categoryFa: 'فیزیکی',
    hazardSource: 'صدای تراز بالای کمپرسورهای گریز از مرکز گاز سوخت (96 dBA)',
    healthEffect: 'افت دائم شنوایی حسی-عصبی (NIHL) و وزوز گوش',
    severity: 4,
    probability: 4,
    initialRR: 1.6,
    alarpStatus: 'غیرقابل تحمل',
    barriers: 'مافلر صوتی، محفظه اکوستیک و الزام گوشی دوبل',
    residualSeverity: 3,
    residualProbability: 2,
    residualRR: 0.6,
    finalAlarp: 'قابل تحمل'
  },
  {
    id: 'ROW-3',
    category: 'ergonomic',
    categoryFa: 'ارگونومی',
    hazardSource: 'حمل دستی کیسه‌های ۲۵ کیلوگرمی پلیمر به مدت طولانی',
    healthEffect: 'آسیب دیسک بین‌مهره‌ای کمر L5/S1 و فتق دیسک',
    severity: 4,
    probability: 4,
    initialRR: 1.6,
    alarpStatus: 'غیرقابل تحمل',
    barriers: 'استقرار ربات پالت‌چین خودکار و میز گردان هیدرولیک',
    residualSeverity: 2,
    residualProbability: 2,
    residualRR: 0.4,
    finalAlarp: 'پذیرفتنی'
  },
  {
    id: 'ROW-4',
    category: 'psychosocial',
    categoryFa: 'روانی-اجتماعی',
    hazardSource: 'استرس ناشی از شیفت‌های ۱۲ ساعته شب و خستگی هشدار آلارم‌ها',
    healthEffect: 'سندرم فرسودگی شغلی، بی‌خوابی و افزایش خطای انسانی',
    severity: 3,
    probability: 4,
    initialRR: 1.2,
    alarpStatus: 'محدوده ALARP',
    barriers: 'اصلاح چرخش شیفت به ۲-۲-۳ و مدیریت آلارم EEMUA 191',
    residualSeverity: 2,
    residualProbability: 2,
    residualRR: 0.4,
    finalAlarp: 'پذیرفتنی'
  },
  {
    id: 'ROW-5',
    category: 'biological',
    categoryFa: 'بیولوژیکی',
    hazardSource: 'آئروسل‌های برج‌های خنک‌کننده آب صنعتی (احتمال لژیونلا)',
    healthEffect: 'بیماری لژیونر و پنومونی تنفسی حاد',
    severity: 4,
    probability: 2,
    initialRR: 0.8,
    alarpStatus: 'محدوده ALARP',
    barriers: 'تزریق منظم بایوساید و نصب قطره‌گیرهای با راندمان بالا',
    residualSeverity: 2,
    residualProbability: 1,
    residualRR: 0.2,
    finalAlarp: 'پذیرفتنی'
  }
];

export const PetrochemCohraWorksheet: React.FC<PetrochemCohraProps> = ({
  workers,
  preselectedWorker,
  onSaveRecord,
  isGlobalScope = true,
}) => {
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>(preselectedWorker?.id || 'W-1042');
  const [unit, setUnit] = useState('واحد الفین و پلیمریزاسیون');
  const [jobTitle, setJobTitle] = useState('متصدی فرآیند');
  const [taskName, setTaskName] = useState('عملیات روتین فرآیندی و واکنش در شرایط اضطراری');
  const [rows, setRows] = useState<CohraRow[]>(DEFAULT_COHRA_ROWS);
  const [isOfficialModalOpen, setIsOfficialModalOpen] = useState(false);
  const [jobs, setJobs] = useState<JobPositionItem[]>([]);
  const [segs, setSegs] = useState<SimilarExposureGroupItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [org, setOrg] = useState<OrganizationInfo | null>(null);

  useEffect(() => {
    if (!isGlobalScope) {
      setJobs([]);
      setSegs([]);
      setDepartments([]);
      setOrg(null);
      return;
    }
    async function loadOrgData() {
      try {
        const [loadedJobs, loadedSegs, loadedDepts, loadedOrg] = await Promise.all([
          fetchJobs(),
          fetchSegs(),
          fetchDepartments(),
          fetchOrganization()
        ]);
        setJobs(loadedJobs);
        setSegs(loadedSegs);
        setDepartments(loadedDepts);
        setOrg(loadedOrg);
      } catch (e) {
        console.error('Error loading org data for COHRA worksheet:', e);
      }
    }
    loadOrgData();
  }, [isGlobalScope]);

  useEffect(() => {
    if (preselectedWorker) {
      setSelectedWorkerId(preselectedWorker.id);
      setUnit(preselectedWorker.unit);
      setJobTitle(preselectedWorker.jobTitle);
    }
  }, [preselectedWorker]);

  const handleWorkerChange = (wId: string) => {
    setSelectedWorkerId(wId);
    const found = workers.find(w => w.id === wId);
    if (found) {
      setUnit(found.unit);
      setJobTitle(found.jobTitle);
    }
  };

  const handleUpdateRow = (id: string, field: keyof CohraRow, value: any) => {
    setRows(prev => prev.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, [field]: value };
      
      // recalculate RR
      const se = Number(updated.severity) || 1;
      const pr = Number(updated.probability) || 1;
      updated.initialRR = Math.round(((se * pr) / 10) * 10) / 10;
      updated.alarpStatus = updated.initialRR >= 1.5 ? 'غیرقابل تحمل' : updated.initialRR >= 0.8 ? 'محدوده ALARP' : 'پذیرفتنی';

      const rSe = Number(updated.residualSeverity) || 1;
      const rPr = Number(updated.residualProbability) || 1;
      updated.residualRR = Math.round(((rSe * rPr) / 10) * 10) / 10;
      updated.finalAlarp = updated.residualRR >= 1.5 ? 'غیرقابل تحمل' : updated.residualRR >= 0.8 ? 'محدوده ALARP' : 'پذیرفتنی';

      return updated;
    }));
  };

  const handleSaveWorksheet = () => {
    const selectedWorker = workers.find(w => w.id === selectedWorkerId);
    const newRecord: AssessmentRecord = {
      id: `COHRA-${Date.now().toString().slice(-4)}`,
      workerId: selectedWorkerId,
      workerName: selectedWorker?.name || 'شاغل محترم',
      unit,
      jobTitle,
      taskName,
      methodName: 'کاربرگ جامع ارزیابی بهداشت شغلی BIPC (COHRA - فصل ۱۵)',
      chapterNumber: 15,
      hazardCategory: 'comprehensive',
      createdAt: new Date().toLocaleDateString('fa-IR'),
      inputs: { rowCount: rows.length },
      results: {
        score: `تراز ریسک تجمعی: ${rows.map(r => r.residualRR).reduce((a, b) => a + b, 0).toFixed(1)}`,
        riskLevel: 'محدوده ALARP با کنترل‌های مهندسی',
        actionPriority: 'پایش دوره‌ای موانع فنی',
        recommendedControls: rows.map(r => `${r.categoryFa}: ${r.barriers}`)
      },
      alarpStatus: 'محدوده ALARP'
    };

    onSaveRecord(newRecord);
    alert('کاربرگ رسمی COHRA با موفقیت در پایگاه داده ثبت گردید.');
  };

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-indigo-500/20">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-xs font-semibold">
            <FileText className="w-3.5 h-3.5 text-indigo-300" />
            <span>دستورالعمل رسمی BIPC-PR-03-10 و فصل ۱۵ کتاب مرجع دکتر جهانگیری</span>
          </div>

          <h1 className="text-xl sm:text-2xl font-black text-white">
            کاربرگ رسمی ارزیابی ریسک پنج‌گانه بهداشت شغلی (COHRA) شرکت پتروشیمی بندر امام
          </h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            ارزیابی خطرات فیزیکی، شیمیایی، ارگونومی، بیولوژیکی و روانی-اجتماعی متناظر با شرح وظایف شغلی و محاسبه ریسک باقیمانده بر پایه فرمول رسمی $RR = (Se \times Pr) / 10$.
          </p>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              onClick={() => setIsOfficialModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-black shadow-md cursor-pointer border border-blue-400/40"
              title="نمایش و چاپ کاربرگ شماره ۱ منطبق بر استاندارد FPC-PR-03-10"
            >
              <FileText className="w-4 h-4" />
              <span>کاربرگ رسمی استاندارد پتروشیمی (FPC-PR-03-10)</span>
            </button>

            <button
              onClick={handleSaveWorksheet}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-md cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>تصویب و ثبت نهایی کاربرگ COHRA</span>
            </button>

            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ فرم ساده</span>
            </button>
          </div>
        </div>
      </div>

      {/* Worker Selector Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-xs grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-slate-600 font-bold mb-1">شاغل ارزیابی‌شونده:</label>
          <select
            value={selectedWorkerId}
            onChange={(e) => handleWorkerChange(e.target.value)}
            className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
          >
            {workers.map(w => (
              <option key={w.id} value={w.id}>{w.name} ({w.id}) - {w.unit}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">واحد سازمانی مجتمع (انتخاب یا تایپ):</label>
          <ComboSelectInput
            value={unit}
            onChange={(val) => setUnit(val)}
            options={PETRO_UNIT_PRESETS}
            placeholder="انتخاب یا تایپ واحد..."
            inputClassName="bg-slate-50 font-bold"
          />
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">سمت و ردیف شغلی (انتخاب یا تایپ):</label>
          <ComboSelectInput
            value={jobTitle}
            onChange={(val) => setJobTitle(val)}
            options={PETRO_JOB_TITLE_PRESETS}
            placeholder="انتخاب یا تایپ سمت شغلی..."
            inputClassName="bg-slate-50 font-bold"
          />
        </div>

        <div>
          <label className="block text-slate-600 font-bold mb-1">فعالیت و وظیفه مورد پایش (انتخاب یا تایپ):</label>
          <ComboSelectInput
            value={taskName}
            onChange={(val) => setTaskName(val)}
            options={COHRA_TASK_PRESETS}
            placeholder="انتخاب یا تایپ فعالیت..."
            inputClassName="bg-slate-50"
          />
        </div>
      </div>

      {/* COHRA Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden text-xs">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <span className="font-black text-slate-900">ماتریس ارزیابی ۵ حیطه بهداشت حرفه‌ای و ریسک باقیمانده (Residual Risk):</span>
          <span className="text-[11px] text-slate-400 font-mono">فرمول شاخص تراز: (شدت × احتمال) ÷ ۱۰</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-700 text-[11px] font-bold border-b border-slate-200">
                <th className="p-3">دسته خطر</th>
                <th className="p-3">منبع خطر شناسایی‌شده</th>
                <th className="p-3">پیامد بالینی / بهداشتی</th>
                <th className="p-3 text-center">شدت اولیه</th>
                <th className="p-3 text-center">احتمال اولیه</th>
                <th className="p-3 text-center">نمره تراز RR</th>
                <th className="p-3 text-center">وضعیت اولیه</th>
                <th className="p-3">موانع دفاعی پاپیونی (کنترل مهندسی/اداری)</th>
                <th className="p-3 text-center">شدت پس از کنترل</th>
                <th className="p-3 text-center">احتمال پس از کنترل</th>
                <th className="p-3 text-center">RR باقیمانده</th>
                <th className="p-3 text-center">تراز نهایی ALARP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => {
                const isInitialHigh = row.alarpStatus === 'غیرقابل تحمل';
                const isFinalAcceptable = row.finalAlarp === 'پذیرفتنی';

                return (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3 font-bold text-slate-800 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                        {row.categoryFa}
                      </span>
                    </td>
                    <td className="p-3 text-slate-800 font-medium min-w-[200px]">{row.hazardSource}</td>
                    <td className="p-3 text-slate-600 text-[11px] min-w-[180px]">{row.healthEffect}</td>
                    
                    {/* Initial Se, Pr, RR */}
                    <td className="p-3 text-center font-mono font-bold">{row.severity}</td>
                    <td className="p-3 text-center font-mono font-bold">{row.probability}</td>
                    <td className="p-3 text-center font-mono font-black text-rose-600">{row.initialRR}</td>
                    <td className="p-3 text-center">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        isInitialHigh ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {row.alarpStatus}
                      </span>
                    </td>

                    {/* Barriers */}
                    <td className="p-3 text-indigo-950 font-medium text-[11px] min-w-[220px]">
                      {row.barriers}
                    </td>

                    {/* Residual Se, Pr, RR */}
                    <td className="p-3 text-center font-mono font-bold text-emerald-700">{row.residualSeverity}</td>
                    <td className="p-3 text-center font-mono font-bold text-emerald-700">{row.residualProbability}</td>
                    <td className="p-3 text-center font-mono font-black text-emerald-600">{row.residualRR}</td>
                    <td className="p-3 text-center">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        isFinalAcceptable ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {row.finalAlarp}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {isOfficialModalOpen && (
        <OfficialCohraJobReportModal
          isOpen={isOfficialModalOpen}
          onClose={() => setIsOfficialModalOpen(false)}
          jobs={jobs}
          segs={segs}
          departments={departments}
          organization={org}
        />
      )}

    </div>
  );
};
