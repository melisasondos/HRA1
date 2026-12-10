import React, { useState, useEffect } from 'react';
import { 
  Stethoscope, 
  Activity, 
  UserCheck, 
  FileText, 
  Printer, 
  Plus, 
  AlertTriangle, 
  CheckCircle2, 
  Volume2, 
  Wind, 
  FlaskConical, 
  Sparkles,
  ArrowRight,
  Search
} from 'lucide-react';
import { WorkerRecord, AssessmentRecord } from '../types';
import { fetchWorkers, createWorker } from '../services/storageService';
import {
  ComboSelectInput,
  PETRO_UNIT_PRESETS,
  PETRO_JOB_TITLE_PRESETS
} from './PresetInputControls';

interface OccupationalHealthHubProps {
  records: AssessmentRecord[];
  onOpenAICopilot: (prefill: any) => void;
  onNavigateToCalculator: (tab: any, subMethod?: string) => void;
  onNavigateToCohraWithWorker: (worker: WorkerRecord) => void;
}

export const OccupationalHealthHub: React.FC<OccupationalHealthHubProps> = ({
  records,
  onOpenAICopilot,
  onNavigateToCalculator,
  onNavigateToCohraWithWorker
}) => {
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('W-1042');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddWorkerOpen, setIsAddWorkerOpen] = useState(false);

  // New Worker Form
  const [newWorker, setNewWorker] = useState<Partial<WorkerRecord>>({
    id: '',
    name: '',
    nationalCode: '',
    unit: 'واحد الفین و پلیمریزاسیون',
    jobTitle: '',
    age: 32,
    workYears: 6,
    fitnessStatus: 'مناسب برای کار (Fit)'
  });

  useEffect(() => {
    async function load() {
      const data = await fetchWorkers();
      setWorkers(data);
      if (data.length > 0 && !selectedWorkerId) {
        setSelectedWorkerId(data[0].id);
      }
    }
    load();
  }, []);

  const selectedWorker = workers.find(w => w.id === selectedWorkerId) || workers[0];

  const handleAddWorkerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorker.id || !newWorker.name || !newWorker.unit || !newWorker.jobTitle) {
      alert('تکمیل کد پرسنلی، نام، واحد و سمت الزامی است.');
      return;
    }

    const created = await createWorker({
      id: newWorker.id.trim(),
      nationalCode: newWorker.nationalCode?.trim() || '—',
      name: newWorker.name.trim(),
      unit: newWorker.unit.trim(),
      jobTitle: newWorker.jobTitle.trim(),
      hireDate: '۱۴۰۵/۰۱/۰۱',
      phone: '۰۹۱۲۰۰۰۰۰۰۰',
      email: `${newWorker.id}@bipc.ir`,
      age: Number(newWorker.age) || 30,
      workYears: Number(newWorker.workYears) || 2,
      audiogramLeft: [10, 10, 15, 15, 20, 15, 15],
      audiogramRight: [10, 10, 15, 15, 20, 15, 15],
      spirometry: { fvc: 95, fev1: 92, ratio: 85 },
      biologicalMonitoring: {
        chemical: 'پایش پایه سلامت',
        biomarker: 'شاخص بیومارکر سلامت',
        value: 'طبیعی و نرمال',
        status: 'نرمال'
      },
      fitnessStatus: newWorker.fitnessStatus || 'مناسب برای کار (Fit)',
      examDate: '۱۴۰۵/۰۸/۰۱'
    });

    setWorkers(prev => [created, ...prev]);
    setSelectedWorkerId(created.id);
    setIsAddWorkerOpen(false);
  };

  const filteredWorkers = workers.filter(w => 
    w.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    w.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
    w.unit.toLowerCase().includes(searchQuery.toLowerCase()) ||
    w.jobTitle.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-cyan-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-cyan-500/20">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/30 text-cyan-300 text-xs font-semibold">
            <Stethoscope className="w-3.5 h-3.5 text-cyan-300" />
            <span>پرونده سلامت شاغلین و طب کار (ماده ۹۲ قانون کار و معاینات دوره‌ای)</span>
          </div>

          <h1 className="text-xl sm:text-2xl font-black text-white">
            کاردکس بالینی طب کار، پایش پاراکلینیک و گواهی تناسب شغلی (Fitness for Duty)
          </h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            ثبت و تحلیل ادیومتری شنوایی (شناسایی ناچ ۴۰۰۰Hz ناشی از صدا)، اسپیرومتری ریه (نسبت FEV1/FVC)، بیومارکرهای ادراری BEI و صدور گواهی رسمی تناسب شغلی.
          </p>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              onClick={() => setIsAddWorkerOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black shadow-md cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>تشکیل پرونده شاغل جدید</span>
            </button>

            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ گواهی طب کار (ماده ۹۲)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column: Workers List */}
        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی شاغل با نام، کد پرسنلی یا واحد..."
              className="w-full pr-9 pl-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium"
            />
          </div>

          <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
            {filteredWorkers.map(w => {
              const isSelected = selectedWorker?.id === w.id;
              return (
                <div
                  key={w.id}
                  onClick={() => setSelectedWorkerId(w.id)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-cyan-50/80 border-cyan-400 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-slate-900">{w.name}</span>
                    <span className="font-mono text-[11px] text-slate-400">{w.id}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{w.unit}</div>
                  <div className="mt-2 flex items-center justify-between text-[10px]">
                    <span className="text-slate-600">{w.jobTitle}</span>
                    <span className={`font-bold px-2 py-0.5 rounded-full ${
                      w.fitnessStatus.includes('Fit') && !w.fitnessStatus.includes('مشروط')
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {w.fitnessStatus}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Selected Worker Clinical Card */}
        {selectedWorker && (
          <div className="lg:col-span-2 space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
              
              {/* Profile Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-black text-slate-900">{selectedWorker.name}</h2>
                    <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded text-slate-600 font-bold">
                      {selectedWorker.id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {selectedWorker.unit} • {selectedWorker.jobTitle} • سابقه: {selectedWorker.workYears} سال • سن: {selectedWorker.age} سال
                  </p>
                </div>

                <button
                  onClick={() => onNavigateToCohraWithWorker(selectedWorker)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold cursor-pointer"
                >
                  <span>ثبت در کاربرگ COHRA</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Audiogram Test Display */}
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-xs text-slate-800">
                    <Volume2 className="w-4 h-4 text-violet-600" />
                    <span>آزمون ادیومتری شنوایی (Audiogram - افت آکوستیک ۴۰۰۰Hz):</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">تاریخ آزمون: {selectedWorker.examDate}</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 text-center text-[11px]">
                  {['250Hz', '500Hz', '1kHz', '2kHz', '4kHz', '6kHz', '8kHz'].map((freq, idx) => {
                    const lVal = selectedWorker.audiogramLeft[idx] || 15;
                    const rVal = selectedWorker.audiogramRight[idx] || 15;
                    const is4k = freq === '4kHz';

                    return (
                      <div key={freq} className={`p-2 rounded-xl border ${is4k ? 'bg-rose-50 border-rose-300 font-bold' : 'bg-white border-slate-200'}`}>
                        <span className="block text-slate-400 font-mono text-[10px]">{freq}</span>
                        <span className="block text-slate-800 mt-1 font-mono">چپ: {lVal}dB</span>
                        <span className="block text-slate-800 font-mono">راست: {rVal}dB</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Spirometry & Biomarkers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-slate-800">
                    <Wind className="w-4 h-4 text-emerald-600" />
                    <span>اسپیرومتری ریه (عملکرد تنفسی):</span>
                  </div>
                  <div className="space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">شاخص FVC:</span>
                      <span className="font-mono font-bold">{selectedWorker.spirometry.fvc}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">شاخص FEV1:</span>
                      <span className="font-mono font-bold">{selectedWorker.spirometry.fev1}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">نسبت FEV1/FVC:</span>
                      <span className="font-mono font-bold text-emerald-700">{selectedWorker.spirometry.ratio}%</span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-slate-800">
                    <FlaskConical className="w-4 h-4 text-amber-600" />
                    <span>پایش بیولوژیکی ادراری (BEI):</span>
                  </div>
                  <div className="space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">ماده تحت پایش:</span>
                      <span className="font-bold">{selectedWorker.biologicalMonitoring.chemical}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">مقدار اندازه‌گیری:</span>
                      <span className="font-mono font-bold text-amber-700">{selectedWorker.biologicalMonitoring.value}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">وضعیت بیومارکر:</span>
                      <span className={`font-bold ${selectedWorker.biologicalMonitoring.status === 'هشدار' ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {selectedWorker.biologicalMonitoring.status}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Fitness Certificate Box */}
              <div className="p-4 rounded-2xl bg-cyan-50/70 border border-cyan-200 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-black text-cyan-950">نظریه نهایی کمیسیون طب کار (ماده ۹۲ قانون کار):</span>
                  <span className="font-bold px-3 py-1 rounded-full bg-cyan-600 text-white text-[11px]">
                    {selectedWorker.fitnessStatus}
                  </span>
                </div>
                <p className="text-[11px] text-cyan-900 leading-relaxed">
                  بر اساس ادیومتری و پارامترهای بیولوژیک، شاغل برای کار در واحدهای با تراز نویز فراتر از ۸۵ dBA نیازمند استفاده از محافظ شنوایی کلاس ۴ و تکرار معاینات در دوره ۶ ماهه می‌باشد.
                </p>
              </div>

            </div>
          </div>
        )}

      </div>

      {/* Add Worker Modal */}
      {isAddWorkerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 text-right text-xs">
            <h2 className="text-sm font-black text-slate-900 border-b pb-2">تشکیل پرونده شاغل جدید</h2>
            <form onSubmit={handleAddWorkerSubmit} className="space-y-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">کد پرسنلی:</label>
                <input
                  type="text"
                  required
                  value={newWorker.id}
                  onChange={(e) => setNewWorker({ ...newWorker, id: e.target.value })}
                  placeholder="W-1200"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">نام و نام خانوادگی:</label>
                <input
                  type="text"
                  required
                  value={newWorker.name}
                  onChange={(e) => setNewWorker({ ...newWorker, name: e.target.value })}
                  placeholder="رضا حسینی"
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">واحد عملیاتی (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={newWorker.unit || ''}
                    onChange={(val) => setNewWorker({ ...newWorker, unit: val })}
                    options={PETRO_UNIT_PRESETS}
                    placeholder="انتخاب یا تایپ واحد..."
                    inputClassName="bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">سمت شغلی (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={newWorker.jobTitle || ''}
                    onChange={(val) => setNewWorker({ ...newWorker, jobTitle: val })}
                    options={PETRO_JOB_TITLE_PRESETS}
                    placeholder="اپراتور سایت"
                    inputClassName="bg-slate-50"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddWorkerOpen(false)}
                  className="px-4 py-2 rounded-xl border text-slate-600"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-bold"
                >
                  ثبت پرونده
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
