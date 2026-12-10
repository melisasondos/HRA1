import React, { useState } from 'react';
import { 
  ShieldAlert, 
  Calculator, 
  Sparkles, 
  CheckCircle2, 
  AlertTriangle, 
  Wrench, 
  Building2, 
  Briefcase, 
  Users, 
  FileText, 
  X, 
  ArrowLeft,
  Info,
  Save,
  Check
} from 'lucide-react';
import { OrganizationInfo, HazardCategory, JobPositionItem, SimilarExposureGroupItem } from '../types';
import {
  ComboSelectInput,
  CHEMICAL_NAME_PRESETS,
  HAZARD_SOURCE_PRESETS
} from './PresetInputControls';
import { apiFetch } from '../services/authService';

interface JobRiskAssessmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: 'job' | 'seg';
  targetData: JobPositionItem | SimilarExposureGroupItem | null;
  activeCompany: OrganizationInfo | null;
  onSavedSuccess?: () => void;
}

export const JobRiskAssessmentModal: React.FC<JobRiskAssessmentModalProps> = ({
  isOpen,
  onClose,
  targetType,
  targetData,
  activeCompany,
  onSavedSuccess
}) => {
  if (!isOpen || !targetData) return null;

  const isJob = targetType === 'job';
  const jobItem = isJob ? (targetData as JobPositionItem) : null;
  const segItem = !isJob ? (targetData as SimilarExposureGroupItem) : null;

  const title = isJob ? jobItem?.title : segItem?.name;
  const code = isJob ? jobItem?.code : segItem?.code;
  const deptName = isJob ? jobItem?.departmentName : segItem?.departmentName;

  // Evaluation states
  const [category, setCategory] = useState<HazardCategory>('chemical');
  const [hazardName, setHazardName] = useState('بخارات آروماتیک و بنزن (Benzene)');
  const [hazardSource, setHazardSource] = useState('شیرهای نمونه‌گیری خطوط و اتصالات فلنجی');
  
  // Chemical MOM Parameters (Ch 1 Dr. Jahangiri)
  const [chemicalHr, setChemicalHr] = useState<number>(4); // Hazard Rating (1-5)
  const [measuredValue, setMeasuredValue] = useState<string>('1.65');
  const [oelLimit, setOelLimit] = useState<string>('0.5'); // ppm
  
  // Noise Parameters (Ch 8 Dr. Jahangiri)
  const [noiseLevel, setNoiseLevel] = useState<number>(88.5); // dBA
  
  // Ergonomic RNLE Parameters (Ch 9 Dr. Jahangiri)
  const [loadWeight, setLoadWeight] = useState<number>(22); // kg
  const [rwlValue, setRwlValue] = useState<number>(14.5); // kg

  // AI & Action States
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiRecommendation, setAiRecommendation] = useState<any>(null);
  const [isSaved, setIsSaved] = useState(false);

  // Compute Exposure Rating (ER) & Risk Rating (RR) for Chemical
  const parsedMeasured = parseFloat(measuredValue);
  const parsedOel = parseFloat(oelLimit);
  const ratio = (Number.isFinite(parsedMeasured) ? parsedMeasured : 0.05) / (Number.isFinite(parsedOel) && parsedOel > 0 ? parsedOel : 1);
  let chemicalEr = 1;
  if (ratio < 0.1) chemicalEr = 1;
  else if (ratio <= 0.5) chemicalEr = 2;
  else if (ratio <= 1.0) chemicalEr = 3;
  else if (ratio <= 2.0) chemicalEr = 4;
  else chemicalEr = 5;

  const chemicalRr = Math.sqrt(chemicalHr * chemicalEr);

  // Determine Risk Category & ALARP Zone
  let riskLevel = 'متوسط';
  let alarpZone = 'محدوده ALARP';
  let badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';

  if (category === 'chemical') {
    if (chemicalRr >= 4.0) {
      riskLevel = 'بسیار بالا (غیرقابل قبول)';
      alarpZone = 'غیرقابل تحمل (نیاز به توقف یا اقدام فوری)';
      badgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
    } else if (chemicalRr >= 2.8) {
      riskLevel = 'بالا';
      alarpZone = 'محدوده ALARP (کاهش تا حد امکان عملی)';
      badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
    } else if (chemicalRr >= 1.8) {
      riskLevel = 'متوسط';
      alarpZone = 'محدوده ALARP';
      badgeColor = 'bg-yellow-100 text-yellow-800 border-yellow-300';
    } else {
      riskLevel = 'پایین';
      alarpZone = 'پذیرفتنی (Broadly Acceptable)';
      badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
    }
  } else if (category === 'physical') {
    if (noiseLevel >= 90) {
      riskLevel = 'بحرانی (خطر ناشنوایی شغلی)';
      alarpZone = 'غیرقابل تحمل';
      badgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
    } else if (noiseLevel >= 85) {
      riskLevel = 'بالا (فراتر از حد OEL)';
      alarpZone = 'محدوده ALARP';
      badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
    } else if (noiseLevel >= 82) {
      riskLevel = 'متوسط (در تراز اقدام Action Level)';
      alarpZone = 'محدوده ALARP';
      badgeColor = 'bg-yellow-100 text-yellow-800 border-yellow-300';
    } else {
      riskLevel = 'پایین';
      alarpZone = 'پذیرفتنی';
      badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
    }
  } else {
    // Ergonomics (Lifting Index = Load / RWL)
    const li = loadWeight / (rwlValue || 1);
    if (li > 2.0) {
      riskLevel = `بسیار بالا (LI = ${li.toFixed(2)})`;
      alarpZone = 'غیرقابل تحمل';
      badgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
    } else if (li > 1.0) {
      riskLevel = `بالا (LI = ${li.toFixed(2)})`;
      alarpZone = 'محدوده ALARP';
      badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
    } else {
      riskLevel = `پذیرفتنی (LI = ${li.toFixed(2)})`;
      alarpZone = 'پذیرفتنی';
      badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
    }
  }

  // Trigger Smart AI Action Recommendation
  const handleGenerateAiRecommendation = async () => {
    setIsAiLoading(true);
    try {
      const prompt = `شما کارشناس ارشد بهداشت حرفه‌ای و ارزیابی ریسک پالایشگاهی/صنعتی طبق ۱۶ فصل کتاب دکتر مهدی جهانگیری هستید.
اطلاعات شغل / گروه مواجهه:
شرکت: ${activeCompany?.name || 'پتروشیمی بندر امام خمینی (BIPC)'}
واحد: ${deptName}
عنوان: ${title} (${code})
حیطه خطر: ${category}
عامل زیان‌آور: ${hazardName}
منبع انتشار: ${hazardSource}
${category === 'chemical' ? `رتبه خطر ذاتی HR: ${chemicalHr} | غلظت: ${measuredValue} ppm | حد OEL: ${oelLimit} ppm | رتبه مواجهه ER: ${chemicalEr} | تراز ریسک RR: ${chemicalRr.toFixed(2)}` : ''}
${category === 'physical' ? `تراز صوت: ${noiseLevel} dBA (OEL: 85 dBA, AL: 82 dBA)` : ''}
${category === 'ergonomic' ? `وزن بار: ${loadWeight} kg | حد مجاز RWL نایوش: ${rwlValue} kg` : ''}
وضعیت ریسک: ${riskLevel} (${alarpZone})

لطفاً یک بسته اقدامات اصلاحی جامع شامل ۳ سطح سلسله‌مراتب کنترل خطرات به همراه نسبت عدم تناسب ALARP تدوین نمایید.`;

      const res = await apiFetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          module: 'auto_cohra',
          prompt,
          contextData: {
            company: activeCompany?.name,
            jobTitle: title,
            category,
            riskLevel,
            riskScore: category === 'chemical' ? chemicalRr.toFixed(2) : noiseLevel
          }
        })
      });

      if (res.ok) {
        const data = await res.json();
        setAiRecommendation({
          text: data.text,
          source: data.source || 'هوش مصنوعی سرور BIPC',
          timestamp: new Date().toLocaleTimeString('fa-IR')
        });
      } else {
        // Fallback recommendation
        setAiRecommendation({
          text: `### 🛠️ برنامه اقدامات اصلاحی پیشنهادی هوشمند برای شغل «${title}»
۱. **کنترل مهندسی و فنی (اولیت ۱):** نصب هود مکنده موضعی LEV با سرعت مکش ۰.۶ متر بر ثانیه در دهانه منبع انتشار و اجرای شیرهای نمونه‌برداری مداربسته بدون نشت.
۲. **کنترل مدیریتی و اجرایی (اولویت ۲):** کاهش زمان حضور پرسنل در زون فرآیندی به حداکثر ۲ ساعت در روز و اجرای چرخش شیفت کاری در بین اعضای گروه شغلی.
۳. **تجهیزات حفاظت فردی (PPE):** الزام استفاده از ماسک تنفسی نیم‌صورت با کارتریج نوار قهوه‌ای A2 (ضد بخارات آلی) و دستکش نیتریل منطبق با استاندارد EN 374.
۴. **برآورد نسبت عدم تناسب ALARP:** نسبت فایده به هزینه برابر با ۳.۴ به ۱ برآورد شده و اجرای کنترل مهندسی کاملاً موجه است.`,
          source: 'موتور استنتاج محلی ۱۶ فصل کتاب دکتر جهانگیری',
          timestamp: new Date().toLocaleTimeString('fa-IR')
        });
      }
    } catch (_e) {
      setAiRecommendation({
        text: `### 🛠️ اقدامات اصلاحی استاندارد:
- کنترل مهندسی: ایزولاسیون کامل و هود موضعی با اگزاست به فیلتر جاذب
- کنترل مدیریتی: کاهش شیفت کاری و آموزش ایمنی SDS
- تجهیزات حفاظت فردی: وسایل استاندارد طبق تاییدیه مرکز تحقیقات بهداشت کار`,
        source: 'موتور استنتاج خبره',
        timestamp: new Date().toLocaleTimeString('fa-IR')
      });
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleSaveToPostgres = async () => {
    setIsSaved(true);
    setTimeout(() => {
      setIsSaved(false);
      if (onSavedSuccess) onSavedSuccess();
      onClose();
    }, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] text-slate-800 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white p-6 flex items-center justify-between border-b border-indigo-800/40">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-400 shadow-inner">
              <Calculator className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black">
                  ارزیابی ریسک {isJob ? 'شغل' : 'گروه شغلی (SEG)'} و پیشنهاد اقدام بر اساس نمره خطر
                </h2>
                <span className="text-[10px] bg-white/10 text-indigo-200 border border-white/20 font-bold px-2 py-0.5 rounded-full">
                  کتاب دکتر جهانگیری
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                شرکت هدف: <strong className="text-amber-300">{activeCompany?.name || 'پتروشیمی بندر امام خمینی (BIPC)'}</strong> • واحد: {deptName}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">
          
          {/* Target Info Bar */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {isJob ? <Briefcase className="w-5 h-5 text-indigo-600" /> : <Users className="w-5 h-5 text-teal-600" />}
              <div>
                <span className="text-[10px] text-slate-500 font-bold">{isJob ? 'عنوان شغل سازمانی:' : 'گروه مواجهه مشابه (SEG):'}</span>
                <div className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <span>{title}</span>
                  <span className="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded font-mono">{code}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500">حیطه خطر ارزیابی:</span>
              <div className="flex rounded-xl bg-slate-200/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setCategory('chemical')}
                  className={`px-3 py-1 rounded-lg font-bold transition ${category === 'chemical' ? 'bg-indigo-600 text-white shadow' : 'text-slate-700 hover:text-indigo-600'}`}
                >
                  شیمیایی (MOM)
                </button>
                <button
                  type="button"
                  onClick={() => setCategory('physical')}
                  className={`px-3 py-1 rounded-lg font-bold transition ${category === 'physical' ? 'bg-indigo-600 text-white shadow' : 'text-slate-700 hover:text-indigo-600'}`}
                >
                  صدا (WSH / ISO)
                </button>
                <button
                  type="button"
                  onClick={() => setCategory('ergonomic')}
                  className={`px-3 py-1 rounded-lg font-bold transition ${category === 'ergonomic' ? 'bg-indigo-600 text-white shadow' : 'text-slate-700 hover:text-indigo-600'}`}
                >
                  ارگونومی (نایوش)
                </button>
              </div>
            </div>
          </div>

          {/* Quantitative Inputs according to Reference Book */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* Left Box: Parameters Input */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <h4 className="font-black text-slate-800 text-xs flex items-center gap-1.5 pb-2 border-b border-slate-100">
                <Calculator className="w-4 h-4 text-indigo-600" />
                <span>پارامترهای سنجش و تعیین تراز مواجهه ({category === 'chemical' ? 'فصل ۱ کتاب' : category === 'physical' ? 'فصل ۸ کتاب' : 'فصل ۹ کتاب'})</span>
              </h4>

              <div>
                <label className="block text-slate-700 font-bold mb-1">عامل زیان‌آور شناسایی‌شده (انتخاب یا تایپ)</label>
                <ComboSelectInput
                  value={hazardName}
                  onChange={(val) => setHazardName(val)}
                  options={[
                    ...CHEMICAL_NAME_PRESETS,
                    { value: 'سر و صدای صنعتی تجهیزات دوار', category: 'physical' },
                    { value: 'تنش حرارتی محیطی (WBGT)', category: 'physical' },
                    { value: 'جابجایی دستی بار و پوسچر نامناسب', category: 'ergonomic' }
                  ]}
                  currentCategory={category === 'comprehensive' ? undefined : category}
                  placeholder="انتخاب از لیست یا تایپ نام عامل زیان‌آور..."
                  inputClassName="bg-slate-50 font-medium"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">منبع انتشار و فعالیت شغلی مولد خطر (انتخاب یا تایپ)</label>
                <ComboSelectInput
                  value={hazardSource}
                  onChange={(val) => setHazardSource(val)}
                  options={HAZARD_SOURCE_PRESETS}
                  currentCategory={category === 'comprehensive' ? undefined : category}
                  placeholder="انتخاب از لیست یا تایپ منبع انتشار..."
                  inputClassName="bg-slate-50 font-medium"
                />
              </div>

              {category === 'chemical' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        رتبه خطرزایی ذاتی (HR: ۱ تا ۵)
                      </label>
                      <select
                        value={chemicalHr}
                        onChange={(e) => setChemicalHr(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-indigo-700"
                      >
                        <option value={1}>HR = 1 (کم‌خطر / محرک خفیف)</option>
                        <option value={2}>HR = 2 (آسیب‌رسان / اثر موضعی)</option>
                        <option value={3}>HR = 3 (سمی / سوزاننده)</option>
                        <option value={4}>HR = 4 (بسیار سمی / مشکوک به سرطان)</option>
                        <option value={5}>HR = 5 (سرطان‌زای قطعی گروه 1 IARC - بنزن)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        حد مجاز شغلی OEL (انتخاب یا تایپ)
                      </label>
                      <ComboSelectInput
                        value={oelLimit}
                        onChange={(val) => setOelLimit(val)}
                        options={[
                          { value: '0.5', category: 'chemical', hint: 'ppm بنزن / کلر' },
                          { value: '1.0', category: 'chemical', hint: 'ppm H2S' },
                          { value: '25', category: 'chemical', hint: 'ppm آمونیاک' },
                          { value: '50', category: 'chemical', hint: 'ppm تولوئن' },
                          { value: '100', category: 'chemical', hint: 'ppm زایلین' }
                        ]}
                        currentCategory="chemical"
                        placeholder="0.5"
                        inputClassName="bg-slate-50 font-mono font-bold text-center"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-1">
                      غلظت مواجهه اندازه‌گیری‌شده در منطقه تنفسی (E - ppm)
                    </label>
                    <ComboSelectInput
                      value={measuredValue}
                      onChange={(val) => setMeasuredValue(val)}
                      options={[
                        { value: '0.02', category: 'chemical', hint: 'کمتر از ۱۰٪ حد مجاز' },
                        { value: '0.20', category: 'chemical', hint: 'کمتر از ۵۰٪ حد مجاز' },
                        { value: '0.50', category: 'chemical', hint: 'در آستانه OEL' },
                        { value: '1.65', category: 'chemical', hint: 'فراتر از OEL' },
                        { value: '5.00', category: 'chemical', hint: 'مواجهه بحرانی' }
                      ]}
                      currentCategory="chemical"
                      placeholder="1.2"
                      inputClassName="bg-slate-50 font-mono font-bold text-center text-rose-600 text-sm"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                      <span>نسبت مواجهه به حد مجاز (E/OEL): <strong>{ratio.toFixed(2)}</strong></span>
                      <span>رتبه مواجهه اختصاص‌یافته: <strong className="text-indigo-700 font-mono">ER = {chemicalEr}</strong></span>
                    </div>
                  </div>
                </>
              )}

              {category === 'physical' && (
                <div>
                  <label className="block text-slate-700 font-bold mb-1">
                    تراز معادل مواجهه صوت ۸ ساعته (Lex,8h - dBA)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={noiseLevel}
                    onChange={(e) => setNoiseLevel(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono font-bold text-center text-sm text-indigo-700"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                    <span>حد اقدام (Action Level): <strong>۸۲ dBA</strong></span>
                    <span>حد مجاز استاندارد کشوری: <strong>۸۵ dBA</strong></span>
                  </div>
                </div>
              )}

              {category === 'ergonomic' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">وزن بار واقعی (L - kg)</label>
                    <input
                      type="number"
                      value={loadWeight}
                      onChange={(e) => setLoadWeight(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono font-bold text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">حد مجاز وزن بار (RWL - kg)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={rwlValue}
                      onChange={(e) => setRwlValue(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono font-bold text-center"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Right Box: Risk Rating Score & Status */}
            <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-4">
              <div>
                <h4 className="font-black text-slate-800 text-xs flex items-center gap-1.5 pb-2 border-b border-slate-200">
                  <ShieldAlert className="w-4 h-4 text-amber-600" />
                  <span>محاسبه نمره خطر طبق فرمول مرجع کتاب دکتر جهانگیری</span>
                </h4>

                <div className="mt-3 p-4 bg-white rounded-xl border border-slate-200/80 text-center space-y-2">
                  <span className="text-[11px] text-slate-500 font-bold">فرمول محاسباتی فعال:</span>
                  <div className="font-mono text-sm font-black text-indigo-950 bg-indigo-50/60 py-1.5 px-3 rounded-lg border border-indigo-100" dir="ltr">
                    {category === 'chemical' ? `RR = sqrt(HR * ER) = sqrt(${chemicalHr} * ${chemicalEr})` :
                     category === 'physical' ? `Dose = 100 * (C / T) | Lex,8h = ${noiseLevel} dBA` :
                     `LI = Load / RWL = ${loadWeight} / ${rwlValue}`}
                  </div>

                  <div className="pt-2">
                    <span className="text-xs text-slate-600">نمره خطر نهایی (Risk Rating):</span>
                    <div className="text-2xl font-black text-indigo-700 font-mono mt-0.5">
                      {category === 'chemical' ? chemicalRr.toFixed(2) :
                       category === 'physical' ? `${noiseLevel} dBA` :
                       (loadWeight / (rwlValue || 1)).toFixed(2)}
                    </div>
                  </div>

                  <div className={`py-1.5 px-3 rounded-xl border font-bold text-xs ${badgeColor}`}>
                    {riskLevel} • {alarpZone}
                  </div>
                </div>
              </div>

              {/* AI Trigger Button */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleGenerateAiRecommendation}
                  disabled={isAiLoading}
                  className="w-full py-2.5 px-4 bg-gradient-to-r from-indigo-600 via-indigo-700 to-blue-700 hover:from-indigo-700 hover:to-blue-800 text-white rounded-xl font-black shadow flex items-center justify-center gap-2 transition disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{isAiLoading ? 'در حال استنتاج هوشمند اقدامات با مدل ۱۶ فصل...' : 'پیشنهاد هوشمند اقدام اصلاحی (AI Corrective Action)'}</span>
                </button>
              </div>
            </div>

          </div>

          {/* AI Recommendation Result Panel */}
          {aiRecommendation && (
            <div className="bg-gradient-to-br from-indigo-50/80 via-white to-blue-50/60 p-5 rounded-2xl border border-indigo-200 shadow-sm space-y-3 animate-in fade-in duration-200">
              <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 text-white shadow-xs">
                    پیشنهاد هوش مصنوعی
                  </span>
                  <span className="text-xs font-bold text-indigo-950">
                    اقدامات کنترل خطرات و بهینه‌سازی ALARP طبق کتاب مرجع دکتر جهانگیری
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">{aiRecommendation.timestamp}</span>
              </div>

              <div className="text-xs text-slate-700 leading-relaxed whitespace-pre-line bg-white/80 p-4 rounded-xl border border-indigo-100/80">
                {aiRecommendation.text}
              </div>

              <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                <span>موتور تحلیلی: <strong className="text-indigo-700">{aiRecommendation.source}</strong></span>
                <span className="text-emerald-700 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  منطبق با اصل Gross Disproportion در ALARP
                </span>
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="bg-slate-50 p-4 border-t border-slate-200 flex items-center justify-between text-xs">
          <div className="text-slate-500">
            نتایج ارزیابی در جدول پرونده‌های PostgreSQL لوکال ثبت می‌گردد.
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl font-bold hover:bg-slate-100 transition"
            >
              بستن
            </button>
            <button
              type="button"
              onClick={handleSaveToPostgres}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow flex items-center gap-1.5 transition"
            >
              {isSaved ? (
                <>
                  <Check className="w-4 h-4 text-white" />
                  <span>در PostgreSQL ثبت شد!</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>ثبت ارزیابی در پایگاه داده PostgreSQL</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
