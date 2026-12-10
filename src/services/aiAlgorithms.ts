export function runFuzzyAlarpInference(severity: number, probability: number, contextData?: any) {
  const riskIndex = (severity * probability) / 10;
  let alarpStatus = 'پذیرفتنی (محدوده سبز)';
  let advice = '';

  if (riskIndex > 6.0) {
    alarpStatus = 'غیرقابل تحمل (🔴 سطح ۵ - نیاز به توقف فوری یا اقدام مهندسی سنگین)';
    advice = `بر اساس استنتاج فازی ALARP، ریسک ارزیابی‌شده در واحد ${contextData?.unit || 'فرآیندی'} در محدوده غیرقابل تحمل قرار دارد. اقدامات فوری مهندسی نظیر استقرار محفظه بسته، ایزولاسیون منبع، یا حذف عملیات دستی الزامی است. بودجه CAPEX باید با اولویت ۱ تخصیص یابد.`;
  } else if (riskIndex >= 3.0) {
    alarpStatus = 'محدوده ALARP (🟡 سطح ۳ - کاهش تا حد امکان عملی)';
    advice = `ریسک در باند ALARP قرار گرفته است. طبق اصل تناسب ناهمگون (Gross Disproportion)، تا زمانی که هزینه کنترل مهندسی بیش از ۱۰ برابر فایده حاصله نباشد، اجرای سیستم‌های موضعی تهویه یا بهینه‌سازی ارگونومیک ضروری است. کنترل اداری (گردش شیفت) به عنوان مانع تکمیلی مستقر گردد.`;
  } else {
    alarpStatus = 'پذیرفتنی (🟢 سطح ۱ - پایش مستمر)';
    advice = `ریسک در ناحیه قابل قبول با پایش دوره‌ای (Broadly Acceptable) قرار دارد. اقدامات مراقبتی فعلی و نگهداری پیشگیرانه تجهیزات (PM) جهت حفظ وضعیت کافی است.`;
  }

  return {
    riskIndex,
    alarpStatus,
    executiveAdvice: advice
  };
}

export function runAutoCohraSynthesis(unit: string, task: string) {
  return [
    {
      category: 'شیمیایی',
      hazardSource: `بخارات آروماتیک و ترکیبات VOCs در هنگام ${task}`,
      severity: 4,
      probability: 4,
      initialRR: 6.4,
      alarpStatus: 'غیرقابل تحمل',
      control: 'نصب شیرهای نمونه‌گیری حلقه بسته بدون نشت (Closed Loop) + اتصال به فلر'
    },
    {
      category: 'فیزیکی',
      hazardSource: `صدای تراز بالای تجهیزات دوار و توربوکمپرسورهای مجاور (فراتر از ۸۵ dBA)`,
      severity: 3,
      probability: 4,
      initialRR: 4.8,
      alarpStatus: 'محدوده ALARP',
      control: 'عایق‌بندی صوتی لوله‌ها و پمپ‌ها + الزام استفاده از گوشی دوبل (Earplug + Earmuff)'
    },
    {
      category: 'ارگونومی',
      hazardSource: `حمل دستی ظروف نمونه‌برداری و خم شدن تنه بیش از ۴۵ درجه در دسترسی به ولوها`,
      severity: 3,
      probability: 3,
      initialRR: 3.6,
      alarpStatus: 'محدوده ALARP',
      control: 'اصلاح ارتفاع هدر خروجی نمونه‌گیری به ۹۰ تا ۱۱۰ سانتی‌متر و نصب چرخ‌دستی بالابر'
    },
    {
      category: 'روانی-اجتماعی',
      hazardSource: `فشار زمانی و استرس ناشی از کنترل پارامترهای حساس برج در شیفت ۱۲ ساعته شب`,
      severity: 3,
      probability: 3,
      initialRR: 3.6,
      alarpStatus: 'محدوده ALARP',
      control: 'اجرای استراحت‌های ساختاریافته ۲۰ دقیقه‌ای در اتاق تمیز و پالایش هشدارهای صوتی'
    },
    {
      category: 'بیولوژیکی',
      hazardSource: `مواجهه احتمالی با پساب آلوده و ذرات معلق بیولوژیک پیرامون سیستم خنک‌کننده`,
      severity: 2,
      probability: 2,
      initialRR: 1.6,
      alarpStatus: 'پذیرفتنی',
      control: 'پایش دوره‌ای لژیونلا و الزام شستشوی سیستماتیک تجهیزات فردی'
    }
  ];
}

export function runHealthDiagnosticAlgorithm(data: {
  audiogramLeft: number[];
  audiogramRight: number[];
  spirometry: { fvc: number; fev1: number; ratio: number };
  biologicalMonitoring: { chemical: string; biomarker?: string; value: string; status: string };
  age: number;
  workYears: number;
  workerName: string;
  unit: string;
  jobTitle: string;
}) {
  const notch4kLeft = data.audiogramLeft[4] || 15;
  const notch4kRight = data.audiogramRight[4] || 15;
  const maxNotch = Math.max(notch4kLeft, notch4kRight);

  let audiogramDiagnosis = {
    status: 'نرمال',
    details: 'شنوایی در محدوده فیزیولوژیک طبیعی قرار دارد.'
  };

  if (maxNotch >= 45) {
    audiogramDiagnosis = {
      status: 'افت دائم شنوایی حسی-عصبی ناشی از صوت (NIHL پیشرفته)',
      details: `وجود افت بارز در فرکانس ۴۰۰۰Hz به میزان ${maxNotch}dB (ناچ آکوستیک استاندارد کارهارت). ریسک آسیب حلزون گوش بالا است.`
    };
  } else if (maxNotch >= 25) {
    audiogramDiagnosis = {
      status: 'تغییر موقت آستانه شنوایی (TTS) / هشدار اولیه NIHL',
      details: `افت خفیف تا متوسط ${maxNotch}dB در ۴۰۰۰Hz. نشان‌دهنده شروع آسیب مکانیکی به سلول‌های مژکدار خارجی.`
    };
  }

  let spiroDiagnosis = 'الگوی تنفسی نرمال';
  if (data.spirometry.ratio < 70) {
    spiroDiagnosis = 'الگوی انسدادی راه‌های هوایی (Obstructive Pattern - COPD شغلی یا آسم)';
  } else if (data.spirometry.fvc < 80) {
    spiroDiagnosis = 'الگوی تحدیدی (Restrictive Pattern)';
  }

  const fitness = maxNotch >= 45 || data.spirometry.ratio < 70 || data.biologicalMonitoring.status === 'هشدار'
    ? 'مشروط با محدودیت شغلی و پایش فشرده ۳ ماهه'
    : 'مناسب برای کار بدون محدودیت (Fit for Duty)';

  const supervisorLetter = `بسمه تعالی
ریاست محترم امور اداری و سرپرست واحد ${data.unit}
موضوع: نظریه پزشکی طب کار ماده ۹۲ قانون کار در خصوص شاغل: ${data.workerName} (شغل: ${data.jobTitle})

پس از بررسی نتایج پاراکلینیک دوره جاری:
۱. سیستم شنوایی: ${audiogramDiagnosis.status} (${audiogramDiagnosis.details})
۲. سیستم تنفسی: ${spiroDiagnosis} (FEV1/FVC: ${data.spirometry.ratio}%)
۳. پایش بیولوژیکی (${data.biologicalMonitoring.chemical}): ${data.biologicalMonitoring.value} [وضعیت: ${data.biologicalMonitoring.status}]

نظریه کمیسیون طب کار: «${fitness}»
توصیه‌های پیشگیرانه:
- الزام استفاده از محافظ شنوایی کلاس ۴ (SNR > 30dB) و اجتناب از اضافه‌کاری در محوطه کمپرسورها
- تکرار ادیومتری پس از ۱۶ ساعت استراحت صوتی در ۳ ماه آینده
- معاینه دوره‌ای مجاری تنفسی توسط متخصص ریه`;

  return {
    audiogramDiagnosis,
    spiroDiagnosis,
    fitness,
    supervisorLetter
  };
}

export function runIso1999MathematicalModel(level: number, years: number) {
  const nipts = Math.round((0.003 * Math.pow(Math.max(0, level - 75), 2) * Math.sqrt(years)) * 10) / 10;
  return {
    benchmarkScore: `${nipts} دسی‌بل افت تراز در ۴۰۰۰Hz`,
    dalyBurden: `${(nipts * 0.08).toFixed(2)} DALYs به ازای هر ۱۰۰ شاغل`,
    status: nipts > 25 ? 'غیرقابل تحمل' : 'ALARP'
  };
}

export function runEpaIrisCancerModel(conc: number, years: number) {
  const cancerRisk = ((conc / 100) * years * 2.2e-5).toExponential(2);
  return {
    benchmarkScore: `ریسک اضافی سرطان خون: ${cancerRisk}`,
    status: 'غیرقابل تحمل'
  };
}
