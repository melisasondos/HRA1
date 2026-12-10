import React, { useState } from 'react';
import { 
  Sparkles, 
  BrainCircuit, 
  Zap, 
  FileSpreadsheet, 
  Stethoscope, 
  Globe2, 
  RefreshCw, 
  Copy, 
  Printer, 
  CheckCircle2, 
  Award,
  ArrowRight
} from 'lucide-react';
import { requestAIAnalysis } from '../services/aiService';
import {
  ComboSelectInput,
  MultiPresetTextarea,
  PETRO_UNIT_PRESETS,
  BUDGET_SCENARIO_PRESETS,
  EXEC_SCENARIO_PRESETS,
  COHRA_TASK_PRESETS,
  BIOMARKER_PRESETS
} from './PresetInputControls';

interface AIModulesHubProps {
  prefillData?: any;
  onNavigateToCohra?: () => void;
}

type AITab = 'executive' | 'auto_cohra' | 'health_diagnosis' | 'cohort_simulator';

export const AIModulesHub: React.FC<AIModulesHubProps> = ({ prefillData, onNavigateToCohra }) => {
  const [activeAITab, setActiveAITab] = useState<AITab>('executive');

  // Executive Advisory State
  const [execPrompt, setExecPrompt] = useState(
    'تحلیل ریسک‌های بحرانی واحدهای الفین و آروماتیک و ارائه نقشه راه کاهش ریسک‌های قرمز غیرقابل تحمل با کمترین بودجه سرمایه‌ای (CAPEX)'
  );
  const [execFocusArea, setExecFocusArea] = useState('واحد الفین و پلیمریزاسیون');
  const [execBudget, setExecBudget] = useState('متوسط (برنامه ۵ ساله نوسازی)');
  const [execResponse, setExecResponse] = useState<string | null>(null);
  const [isExecLoading, setIsExecLoading] = useState(false);
  const [execSource, setExecSource] = useState<string>('موتور هوش مصنوعی بومی');

  // Auto-COHRA State
  const [cohraUnit, setCohraUnit] = useState('واحد بازیافت و تفکیک آروماتیک');
  const [cohraTask, setCohraTask] = useState('نمونه‌گیری دستی از خطوط بنزن، تولوئن و زایلین در دمای بالای محیطی');
  const [cohraResponse, setCohraResponse] = useState<string | null>(null);
  const [isCohraLoading, setIsCohraLoading] = useState(false);

  // Health Diagnosis State
  const [diagAudiogramNotch, setDiagAudiogramNotch] = useState(45);
  const [diagSpirometryRatio, setDiagSpirometryRatio] = useState(82);
  const [diagBiomarkerValue, setDiagBiomarkerValue] = useState('420 ug/g Cr (اسید ترانس‌ترانس موکونیک بنزن)');
  const [diagWorkerAge, setDiagWorkerAge] = useState(38);
  const [diagWorkYears, setDiagWorkYears] = useState(14);
  const [diagResponse, setDiagResponse] = useState<string | null>(null);
  const [isDiagLoading, setIsDiagLoading] = useState(false);

  // Cohort Simulator State
  const [selectedCohort, setSelectedCohort] = useState<'ISO1999' | 'EPA_IRIS'>('ISO1999');
  const [exposureYears, setExposureYears] = useState<number>(15);
  const [exposureLevel, setExposureLevel] = useState<number>(90);
  const [simulationResult, setSimulationResult] = useState<any>(null);

  const handleRunExecutiveAdvisory = async () => {
    setIsExecLoading(true);
    setExecResponse(null);
    try {
      const res = await requestAIAnalysis({
        module: 'executive_strategy',
        prompt: execPrompt,
        contextData: {
          unit: execFocusArea,
          budgetScenario: execBudget,
          guideline: 'BIPC-PR-03-10'
        }
      });
      setExecResponse(res.text);
      setExecSource(res.source);
    } catch (e) {
      console.error(e);
    } finally {
      setIsExecLoading(false);
    }
  };

  const handleRunAutoCohra = async () => {
    setIsCohraLoading(true);
    setCohraResponse(null);
    try {
      const res = await requestAIAnalysis({
        module: 'auto_cohra',
        prompt: `شناسایی و تفکیک خودکار ۵ رده خطرات برای فعالیت: ${cohraTask}`,
        contextData: {
          unit: cohraUnit,
          taskName: cohraTask
        }
      });
      setCohraResponse(res.text);
    } catch (e) {
      console.error(e);
    } finally {
      setIsCohraLoading(false);
    }
  };

  const handleRunHealthDiagnosis = async () => {
    setIsDiagLoading(true);
    setDiagResponse(null);
    try {
      const res = await requestAIAnalysis({
        module: 'health_diagnosis',
        prompt: 'تحلیل بالینی و گواهی تناسب شغلی',
        contextData: {
          audiogramNotch4k: diagAudiogramNotch,
          spirometryRatio: diagSpirometryRatio,
          biomarker: diagBiomarkerValue,
          age: diagWorkerAge,
          workYears: diagWorkYears
        }
      });
      setDiagResponse(res.text);
    } catch (e) {
      console.error(e);
    } finally {
      setIsDiagLoading(false);
    }
  };

  const runSimulation = () => {
    if (selectedCohort === 'ISO1999') {
      const nipts = Math.round((0.003 * Math.pow(exposureLevel - 75, 2) * Math.sqrt(exposureYears)) * 10) / 10;
      setSimulationResult({
        cohortName: 'ISO 1999:2013 / ANSI S3.44',
        benchmarkScore: `${nipts} دسی‌بل افت تراز در فرکانس ۴۰۰۰ هرتز`,
        dalyBurden: `${(nipts * 0.08).toFixed(2)} DALYs به ازای هر ۱۰۰ شاغل`,
        riskLevel: nipts > 25 ? 'غیرقابل تحمل (🔴 سطح ۵)' : nipts > 15 ? 'محدوده ALARP (🟡 سطح ۳)' : 'پذیرفتنی (🟢)',
        actionRecommendation: 'الزام اجرای کنترل مهندسی عایق صوتی مشعل و پایش ادیومتری سالانه طبق ماده ۹۲'
      });
    } else {
      const excessCancer = ((exposureLevel / 100) * exposureYears * 2.2e-5).toExponential(2);
      setSimulationResult({
        cohortName: 'EPA IRIS / WHO IARC Group 1',
        benchmarkScore: `ریسک اضافی سرطان: ${excessCancer}`,
        dalyBurden: '4.8 DALYs در دوره ۳۰ ساله کاری',
        riskLevel: 'غیرقابل تحمل (🔴 سطح ۵ اقدام فوری)',
        actionRecommendation: 'نصب سامانه نمونه‌گیر مداربسته Closed Loop و حذف کامل نمونه‌گیری باز در واحد آروماتیک'
      });
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-indigo-500/20">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
            <span>موتور هوش مصنوعی تحلیلی و پیش‌بین Petro-HRA (بومی و مستقل)</span>
          </div>

          <h1 className="text-xl sm:text-2xl font-black text-white">
            سیستم‌های خبره، استنتاج فازی ALARP و شبیه‌ساز کوهورت‌های جهانی
          </h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            الگوریتم‌های پیشرفته تحلیل استراتژیک مدیران، اتوماسیون استخراج خطرات پنج‌گانه COHRA، تحلیل پرونده‌های بالینی طب کار و مدل‌های اپیدمیولوژیک ISO 1999 و EPA.
          </p>

          {/* Module Selector Navigation Pills */}
          <div className="pt-4 flex flex-wrap gap-2 text-xs">
            <button
              onClick={() => setActiveAITab('executive')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer transition-all ${
                activeAITab === 'executive'
                  ? 'bg-amber-400 text-slate-950 shadow-md font-black'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Zap className="w-4 h-4 text-amber-600" />
              <span>۱. استراتژی و تصمیم‌گیری ALARP</span>
            </button>

            <button
              onClick={() => setActiveAITab('auto_cohra')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer transition-all ${
                activeAITab === 'auto_cohra'
                  ? 'bg-amber-400 text-slate-950 shadow-md font-black'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 text-amber-600" />
              <span>۲. اتوماسیون تدوین COHRA</span>
            </button>

            <button
              onClick={() => setActiveAITab('health_diagnosis')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer transition-all ${
                activeAITab === 'health_diagnosis'
                  ? 'bg-amber-400 text-slate-950 shadow-md font-black'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Stethoscope className="w-4 h-4 text-amber-600" />
              <span>۳. تحلیل بالینی طب کار</span>
            </button>

            <button
              onClick={() => setActiveAITab('cohort_simulator')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold cursor-pointer transition-all ${
                activeAITab === 'cohort_simulator'
                  ? 'bg-amber-400 text-slate-950 shadow-md font-black'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Globe2 className="w-4 h-4 text-amber-600" />
              <span>۴. شبیه‌ساز کوهورت‌های جهانی</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tab 1: Executive AI Advisory */}
      {activeAITab === 'executive' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              <span>مشاور هوشمند استراتژیک تصمیم‌گیری ALARP و تخصیص بودجه</span>
            </h2>
            <span className="text-[11px] font-mono text-indigo-700 bg-indigo-50 border px-2 py-0.5 rounded-full">
              Fuzzy ALARP Engine
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-700 font-bold mb-1">واحد عملیاتی (انتخاب یا تایپ):</label>
              <ComboSelectInput
                value={execFocusArea}
                onChange={(val) => setExecFocusArea(val)}
                options={PETRO_UNIT_PRESETS}
                placeholder="انتخاب یا تایپ واحد عملیاتی..."
                inputClassName="bg-slate-50 font-bold"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">سناریوی بودجه (انتخاب یا تایپ):</label>
              <ComboSelectInput
                value={execBudget}
                onChange={(val) => setExecBudget(val)}
                options={BUDGET_SCENARIO_PRESETS}
                placeholder="انتخاب یا تایپ سناریوی بودجه..."
                inputClassName="bg-slate-50 font-bold"
              />
            </div>
          </div>

          <MultiPresetTextarea
            label="شرح سناریو یا استراتژی (انتخاب یا تایپ):"
            value={execPrompt}
            onChange={(val) => setExecPrompt(val)}
            options={EXEC_SCENARIO_PRESETS}
            hideCategoryFilter
            rows={3}
            placeholder="از لیست آماده انتخاب کنید یا سناریوی استراتژیک را تایپ نمایید..."
            textareaClassName="bg-slate-50 text-xs"
          />

          <div className="flex justify-end">
            <button
              onClick={handleRunExecutiveAdvisory}
              disabled={isExecLoading}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md transition-all cursor-pointer"
            >
              {isExecLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>تولید گزارش استراتژیک ALARP</span>
            </button>
          </div>

          {execResponse && (
            <div className="p-5 rounded-2xl bg-slate-900 text-slate-100 border border-slate-800 space-y-3 animate-fadeIn">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="font-bold text-xs text-emerald-300">منبع: {execSource}</span>
                <button
                  onClick={() => navigator.clipboard.writeText(execResponse)}
                  className="px-2 py-1 rounded bg-white/10 text-[11px] font-bold"
                >
                  کپی گزارش
                </button>
              </div>
              <div className="text-xs leading-relaxed whitespace-pre-line font-sans text-slate-200">
                {execResponse}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Auto COHRA */}
      {activeAITab === 'auto_cohra' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-amber-600" />
              <span>اتوماسیون استخراج خطرات ۵ گانه و تدوین کاربرگ COHRA</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-700 font-bold mb-1">واحد فرآیندی (انتخاب یا تایپ):</label>
              <ComboSelectInput
                value={cohraUnit}
                onChange={(val) => setCohraUnit(val)}
                options={PETRO_UNIT_PRESETS}
                placeholder="انتخاب یا تایپ واحد فرآیندی..."
                inputClassName="bg-slate-50 font-bold"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">فعالیت شغلی (انتخاب یا تایپ):</label>
              <ComboSelectInput
                value={cohraTask}
                onChange={(val) => setCohraTask(val)}
                options={COHRA_TASK_PRESETS}
                placeholder="انتخاب یا تایپ فعالیت شغلی..."
                inputClassName="bg-slate-50"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              onClick={handleRunAutoCohra}
              disabled={isCohraLoading}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shadow-md transition-all cursor-pointer"
            >
              {isCohraLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>سنتز خودکار خطرات پنج‌گانه</span>
            </button>
          </div>

          {cohraResponse && (
            <div className="p-5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3 animate-fadeIn text-slate-800">
              <div className="text-xs leading-relaxed whitespace-pre-line font-sans">
                {cohraResponse}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Health Diagnosis */}
      {activeAITab === 'health_diagnosis' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5 text-xs">
          <h2 className="text-sm font-black text-slate-900 border-b pb-3 flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-cyan-600" />
            <span>موتور تحلیل بالینی طب کار و تناسب شغلی (ماده ۹۲)</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-slate-700 font-bold mb-1">افت در ۴۰۰۰Hz (ناچ صدا):</label>
              <input
                type="number"
                value={diagAudiogramNotch}
                onChange={(e) => setDiagAudiogramNotch(Number(e.target.value))}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold font-mono text-center text-rose-700"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">شاخص اسپیرومتری FEV1/FVC:</label>
              <input
                type="number"
                value={diagSpirometryRatio}
                onChange={(e) => setDiagSpirometryRatio(Number(e.target.value))}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold font-mono text-center text-emerald-700"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">پایش بیولوژیکی BEI (انتخاب یا تایپ):</label>
              <ComboSelectInput
                value={diagBiomarkerValue}
                onChange={(val) => setDiagBiomarkerValue(val)}
                options={BIOMARKER_PRESETS}
                placeholder="انتخاب یا تایپ نتیجه بیومارکر..."
                inputClassName="bg-slate-50 font-bold"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              onClick={handleRunHealthDiagnosis}
              disabled={isDiagLoading}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-black text-xs shadow-md transition-all cursor-pointer"
            >
              {isDiagLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>صدور نظر مشورتی کمیسیون طب کار</span>
            </button>
          </div>

          {diagResponse && (
            <div className="p-5 rounded-2xl bg-cyan-50/70 border border-cyan-200 space-y-3 animate-fadeIn text-slate-800">
              <div className="text-xs leading-relaxed whitespace-pre-line font-sans">
                {diagResponse}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Cohort Simulator */}
      {activeAITab === 'cohort_simulator' && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5 text-xs">
          <h2 className="text-sm font-black text-slate-900 border-b pb-3 flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-indigo-600" />
            <span>شبیه‌ساز مدل‌های جهانی ISO 1999 و EPA IRIS</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-slate-700 font-bold mb-1">مدل کوهورت:</label>
              <select
                value={selectedCohort}
                onChange={(e) => setSelectedCohort(e.target.value as any)}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
              >
                <option value="ISO1999">ISO 1999:2013 (افت شنوایی ناشی از صدا)</option>
                <option value="EPA_IRIS">EPA IRIS (ریسک لوسمی بنزن)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">سابقه مواجهه (سال):</label>
              <input
                type="number"
                value={exposureYears}
                onChange={(e) => setExposureYears(Number(e.target.value))}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">تراز مواجهه (dBA یا ug/m3):</label>
              <input
                type="number"
                value={exposureLevel}
                onChange={(e) => setExposureLevel(Number(e.target.value))}
                className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              onClick={runSimulation}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md transition-all cursor-pointer"
            >
              <span>اجرای شبیه‌سازی آماری</span>
            </button>
          </div>

          {simulationResult && (
            <div className="p-5 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-3 animate-fadeIn text-indigo-950">
              <div className="flex items-center justify-between border-b border-indigo-200 pb-2">
                <span className="font-bold text-xs">{simulationResult.cohortName}</span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-200">{simulationResult.riskLevel}</span>
              </div>
              <div className="space-y-1">
                <div>شاخص پیش‌بینی شده: <strong>{simulationResult.benchmarkScore}</strong></div>
                <div>بار بیماری تخمینی: <strong>{simulationResult.dalyBurden}</strong></div>
                <div className="pt-2 text-indigo-800 text-[11px]">توصیه: {simulationResult.actionRecommendation}</div>
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
};
