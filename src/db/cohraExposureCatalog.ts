import {
  ActivityExposureItem,
  CohraRiskLevel,
  CohraWorksheetRowValues,
  ExposureJobActivity,
  ExposureJobItem,
  FiveHazardCategory,
  JobCohraWorksheetData
} from '../types';

export interface CohraCatalogItem {
  catalogKey: string;
  category: FiveHazardCategory;
  name: string;
  unit?: string;
  defaultConsequence: string;
  defaults: CohraWorksheetRowValues;
}

export const CATEGORY_LABELS: Record<
  FiveHazardCategory,
  {
    title: string;
    shortTitle: string;
    badgeBg: string;
    badgeText: string;
    border: string;
    accent: string;
  }
> = {
  physical: {
    title: 'عوامل زیان‌آور فیزیکی',
    shortTitle: 'فیزیکی',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-900',
    border: 'border-amber-200',
    accent: 'text-amber-700'
  },
  chemical: {
    title: 'مواد زیان‌آور شیمیایی (CB)',
    shortTitle: 'شیمیایی',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-900',
    border: 'border-sky-200',
    accent: 'text-sky-700'
  },
  ergonomic: {
    title: 'عوامل زیان‌آور ارگونومی',
    shortTitle: 'ارگونومی',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-900',
    border: 'border-violet-200',
    accent: 'text-violet-700'
  },
  biological: {
    title: 'عوامل زیان‌آور بیولوژیکی',
    shortTitle: 'بیولوژیکی',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-900',
    border: 'border-emerald-200',
    accent: 'text-emerald-700'
  },
  psychosocial: {
    title: 'استرس شغلی و عوامل روانی',
    shortTitle: 'استرس شغلی',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-900',
    border: 'border-rose-200',
    accent: 'text-rose-700'
  }
};

export const FIVE_CATEGORIES_ORDER: FiveHazardCategory[] = [
  'physical',
  'chemical',
  'ergonomic',
  'biological',
  'psychosocial'
];

export function scoreToRiskLevel(score: number): CohraRiskLevel {
  if (score >= 5) return 'خیلی بالا';
  if (score >= 4) return 'بالا';
  if (score >= 3) return 'متوسط';
  if (score >= 2) return 'پایین';
  return 'ناچیز';
}

export function calcCohraRiskScoreAndLevel(
  er: number,
  hr: number
): { score: number; level: CohraRiskLevel } {
  const safeEr = Math.max(1, Math.min(5, Number(er) || 1));
  const safeHr = Math.max(1, Math.min(5, Number(hr) || 1));
  const score = Math.min(5, Math.max(1, Math.ceil(Math.sqrt(safeEr * safeHr))));
  return { score, level: scoreToRiskLevel(score) };
}

export function calcBiologicalRiskScoreAndLevel(
  severity: number,
  probability: number
): { score: number; level: CohraRiskLevel } {
  const s = Math.max(1, Math.min(5, Number(severity) || 1));
  const p = Math.max(1, Math.min(5, Number(probability) || 1));
  const product = s * p;
  let score = 1;
  if (product >= 16) score = 5;
  else if (product >= 11) score = 4;
  else if (product >= 7) score = 3;
  else if (product >= 3) score = 2;
  else score = 1;
  return { score, level: scoreToRiskLevel(score) };
}

export const COHRA_EXPOSURE_CATALOG: CohraCatalogItem[] = [
  // ================= PHYSICAL (10 standard rows) =================
  {
    catalogKey: 'phy_noise',
    category: 'physical',
    name: 'تراز فشار صوت',
    unit: 'dB',
    defaultConsequence: 'افت دائم شنوایی حسی-عصبی (NIHL) و خستگی ذهنی',
    defaults: {
      unit: 'dB',
      consequence: 'افت دائم شنوایی حسی-عصبی (NIHL) و خستگی ذهنی',
      measuredExposure: '85.0',
      oelTwa: '85',
      alTwa: '82',
      initialER: 3,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'بالا',
      recommendedControls: 'نصب صداخفه‌کن، اتاقک کنترل آکوستیک و الزام گوشی حفاظتی مناسب (Plug/Muff)',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'phy_wbv',
    category: 'physical',
    name: 'ارتعاش تمام بدن (WBV)',
    unit: 'm/s²',
    defaultConsequence: 'کمردرد مزمن، تخریب دیسک‌های مهره‌ای L4-L5',
    defaults: {
      unit: 'm/s²',
      consequence: 'کمردرد مزمن، تخریب دیسک‌های مهره‌ای L4-L5',
      measuredExposure: '0.50',
      oelTwa: '0.5',
      alTwa: '0.3',
      initialER: 3,
      initialHR: 3,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'صندلی پنوماتیک مستهلک‌کننده ارتعاش و کاهش ساعات نوبت رانندگی',
      residualER: 1,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'phy_hav',
    category: 'physical',
    name: 'ارتعاش دست و بازو (HAV)',
    unit: 'm/s²',
    defaultConsequence: 'سندرم ارتعاش دست-بازو (HAVS) و پدیده رینود انگشت سفید',
    defaults: {
      unit: 'm/s²',
      consequence: 'سندرم ارتعاش دست-بازو (HAVS) و پدیده رینود انگشت سفید',
      measuredExposure: '2.1',
      oelTwa: '5.0',
      alTwa: '2.5',
      initialER: 2,
      initialHR: 2,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'دستکش ضد ارتعاش استاندارد EN ISO 10819 و سرویس دوره‌ای ابزارهای بادی',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'phy_lighting',
    category: 'physical',
    name: 'روشنایی عمومی و موضعی',
    unit: 'Lux',
    defaultConsequence: 'خستگی بینایی، سردرد تنشی و افزایش خطای انسانی',
    defaults: {
      unit: 'Lux',
      consequence: 'خستگی بینایی، سردرد تنشی و افزایش خطای انسانی',
      measuredExposure: '220',
      oelTwa: '300',
      alTwa: '200',
      initialER: 2,
      initialHR: 2,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'بهینه‌سازی روشنایی LED ضد انفجار و تنظیم زاویه تابش بدون خیرگی',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'phy_wbgt',
    category: 'physical',
    name: 'استرس حرارتی (WBGT)',
    unit: '°C',
    defaultConsequence: 'گرمازدگی حاد، سنکوپ گرمایی و اختلال تعادل الکترولیت‌ها',
    defaults: {
      unit: '°C',
      consequence: 'گرمازدگی حاد، سنکوپ گرمایی و اختلال تعادل الکترولیت‌ها',
      measuredExposure: '30.5',
      oelTwa: '28.0',
      alTwa: '26.0',
      initialER: 4,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'بالا',
      recommendedControls: 'رژیم کار-استراحت بر اساس WBGT، ایستگاه خنک و توزیع محلول الکترولیت',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'phy_magnetic',
    category: 'physical',
    name: 'چگالی شار مغناطیسی',
    unit: 'mT',
    defaultConsequence: 'اثرات بر سیستم عصبی و اختلال بالقوه ایمپلنت‌های پزشکی',
    defaults: {
      unit: 'mT',
      consequence: 'اثرات بر سیستم عصبی و اختلال بالقوه ایمپلنت‌های پزشکی',
      measuredExposure: '0.08',
      oelTwa: '0.5',
      alTwa: '0.2',
      initialER: 1,
      initialHR: 2,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'حفظ فاصله ایمن ICNIRP و نصب تابلوهای هشدار میدان مغناطیسی',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'phy_electric',
    category: 'physical',
    name: 'شدت میدان الکتریکی',
    unit: 'kV/m',
    defaultConsequence: 'جریان‌های القایی سطحی و شوک‌های الکترواستاتیک خرد',
    defaults: {
      unit: 'kV/m',
      consequence: 'جریان‌های القایی سطحی و شوک‌های الکترواستاتیک خرد',
      measuredExposure: '1.8',
      oelTwa: '10.0',
      alTwa: '5.0',
      initialER: 1,
      initialHR: 2,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'کفش ایمنی آنتی‌استاتیک و ارتینگ مناسب تجهیزات و تابلوها',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'phy_uv',
    category: 'physical',
    name: 'پرتوهای ماوراء بنفش (UV)',
    unit: 'W/m²',
    defaultConsequence: 'التهاب قرنیه (فوتوکراتیت)، اریتم پوستی و آسیب پوستی',
    defaults: {
      unit: 'W/m²',
      consequence: 'التهاب قرنیه (فوتوکراتیت)، اریتم پوستی و آسیب پوستی',
      measuredExposure: '0.35',
      oelTwa: '1.0',
      alTwa: '0.5',
      initialER: 2,
      initialHR: 3,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'شیلد جوشکاری اتوماتیک یا عینک ضد UV، کرم ضدآفتاب صنعتی و پوشش کامل',
      residualER: 1,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'phy_ir',
    category: 'physical',
    name: 'پرتوهای مادون قرمز (IR)',
    unit: 'W/m²',
    defaultConsequence: 'آب مروارید چشمی ناشی از حرارت کوره',
    defaults: {
      unit: 'W/m²',
      consequence: 'آب مروارید چشمی ناشی از حرارت کوره',
      measuredExposure: '12',
      oelTwa: '100',
      alTwa: '50',
      initialER: 1,
      initialHR: 2,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'عینک فیلتردار ضد مادون قرمز هنگام بازرسی چشمی کوره‌ها و بویلرها',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'phy_xgamma',
    category: 'physical',
    name: 'اشعه X و گاما (پرتوهای یون‌ساز)',
    unit: 'mSv/yr',
    defaultConsequence: 'آسیب به ساختار DNA سلولی و افزایش احتمال سرطان',
    defaults: {
      unit: 'mSv/yr',
      consequence: 'آسیب به ساختار DNA سلولی و افزایش احتمال سرطان',
      measuredExposure: '0.8',
      oelTwa: '20.0',
      alTwa: '6.0',
      initialER: 1,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'بالا',
      recommendedControls: 'حفظ شعاع ایمن حین تست NDT، دزیمتر فردی TLD و کولیماتور سربی',
      residualER: 1,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },

  // ================= CHEMICAL (CB - Standard Petrochemical List) =================
  ...(
    [
      ['chem_gasoline', 'Gasoline (بنزین)', 'H350, H340, H304, H315', '35 - 200 °C', 'متوسط', 'فراریت بالا', 4, 3, 'تهویه موضعی، بخاربند مخازن و دستکش نیتریل ضد حلال', 2],
      ['chem_naocl', 'Sodium Hypochlorite (NaOCl)', 'H314, H400', '101 °C', 'زیاد', 'متوسط', 3, 3, 'دوش و چشم‌شوی ایمنی، شیلد صورت و ونت تخلیه گاز کلر', 1],
      ['chem_h2so4', 'Sulfuric acid (H2SO4)', 'H314, H330', '337 °C', 'زیاد', 'غبار اسیدی', 4, 3, 'سیستم تزریق خودکار، لوله‌کشی دوجداره و عینک گاگل ضد اسید', 2],
      ['chem_naoh', 'Sodium hydroxide (NaOH)', 'H314', '1388 °C', 'متوسط', 'غبار قلیایی', 3, 3, 'تهویه مکنده در هود تخلیه و پیش‌بند PVC مقاوم شیمیایی', 1],
      ['chem_sf6', 'Sulfur hexafluoride (SF6)', 'H280, Asphyxiant', '-64 °C', 'بسته در بریکرها', 'گاز فشرده', 2, 2, 'سنسور نشت‌یاب گاز SF6 در پست برق و تهویه اضطراری کف', 1],
      ['chem_n2h4', 'Hydrazine (N2H4)', 'H350, H301, H314', '114 °C', 'کم (تزریق بویلر)', 'متوسط', 5, 3, 'سیستم نمونه‌گیری مداربسته، شیلد کامل و ماسک A2B2E2K2P3', 2],
      ['chem_morpholine', 'Morpholine (C4H9NO)', 'H226, H302, H314', '128 °C', 'متوسط', 'متوسط', 3, 3, 'پایش دوره‌ای گاز آمین و تهویه ضد انفجار', 1],
      ['chem_cyclohexylamine', 'Cyclohexylamine (C6H13N)', 'H226, H311, H314', '134 °C', 'متوسط', 'متوسط', 3, 3, 'استفاده از کوپلینگ‌های خشک ضد چکه حین انتقال', 1],
      ['chem_trisodium', 'Tri-Sodium Phosphate (Na3PO4)', 'H315, H319, H335', 'جامد', 'کیسه‌ای', 'غبارزایی متوسط', 2, 2, 'ماسک گرد و غبار FFP3 و عینک ایمنی هنگام توزین', 1],
      ['chem_turbotect', 'TURBOTECT (Turbine Wash)', 'H315, H318, H336', '180 °C', 'دوره‌ای', 'متوسط', 3, 2, 'تهویه کامل محفظه توربین و استفاده از عینک ایمنی', 1],
      ['chem_nalco', 'NALCO-77335 (CCCW Additive)', 'H314, H412', '100 °C', 'بشکه‌ای', 'کم', 3, 2, 'پمپ تخلیه بشکه خودکار و جلوگیری از تماس پوستی', 1],
      ['chem_sbs', 'Sodium Bisulphite / SBS (NaHSO3)', 'H302, H318, EUH031', 'جامد/مایع', 'زیاد', 'آزادسازی SO2', 3, 3, 'آشکارساز گاز SO2 و تهویه مناسب فضای سرپوشیده', 1],
      ['chem_hcl', 'Hydrochloric Acid (HCl)', 'H314, H335', '108 °C', 'زیاد (احیای رزین)', 'بخار اسیدی فرار', 4, 3, 'اسکرابر بخار اسید در ونت مخازن و پایش دوره‌ای خوردگی', 2],
      ['chem_biocide', 'CW Biocide (بایوساید برج خنک‌کننده)', 'H301, H311, H314, H317', '100 °C', 'شوک دوره‌ای', 'متوسط', 4, 2, 'تزریق خودکار برنامه‌ریزی‌شده و قرنطینه محوطه هنگام تزریق', 1],
      ['chem_methanol', 'Methanol (CH3OH)', 'H225, H301, H311, H331, H370', '64.7 °C', 'زیاد', 'فراریت بسیار بالا', 4, 4, 'دتکتور گاز ضد انفجار، پرج نیتروژن و ماسک تمام‌صورت با فیلتر AX', 2],
      ['chem_ascarel', 'Ascarel oil (PCB)', 'H350, H373, H410', '> 300 °C', 'ترانس‌های قدیمی', 'کم (تجمعی)', 5, 2, 'طرح حذف ترانس‌های PCB و کیت مهار نشت استاندارد', 2],
      ['chem_thinner', 'THINNER (تینر فوری و روغنی)', 'H225, H304, H315, H336', '60 - 110 °C', 'رنگ‌آمیزی', 'فراریت بسیار بالا', 4, 4, 'اتاقک اسپری با فن مکنده و ماسک نیم‌صورت کارتریج آلی', 2],
      ['chem_grease', 'Grease (گریس نسوز/صنعتی)', 'H315, تماس مزمن', '> 250 °C', 'روانکاری', 'ناچیز', 2, 2, 'گریس‌پمپ بادی خودکار و دستکش نیتریل', 1],
      ['chem_lubricant', 'Lubricant (روغن توربین و کمپرسور)', 'H304, H315', '> 280 °C', 'روغن‌کاری', 'ناچیز', 2, 2, 'چک دوره‌ای کاسه‌نمدها و سینی جمع‌آوری روغن', 1],
      ['chem_hydraulic', 'Hydraulic oil (روغن هیدرولیک)', 'H304, H315, میست روغنی', '> 300 °C', 'فشار قوی', 'مه‌ساز', 3, 2, 'پوشش ضد پاشش روی اتصالات هیدرولیک فشارقوی', 1],
      ['chem_glasswool', 'Glass wool (پشم شیشه)', 'H315, H319, H335', 'الیاف معدنی', 'عایق‌کاری', 'الیاف معلق', 3, 3, 'کاورینگ آلومینیومی، لباس کار یکسره و ماسک P3', 1],
      ['chem_rockwool', 'Rock wool (پشم سنگ)', 'H315, H335', 'الیاف نسوز', 'عایق بویلر', 'ذرات هوابرد', 3, 3, 'مرطوب‌سازی قبل از دمونتاژ و ماسک ذرات کلاس P3', 1],
      ['chem_epoxy', 'Epoxy Color (رنگ اپوکسی)', 'H226, H315, H317, H319', 'دو جزئی', 'پوشش مخازن', 'فرار حین اختلاط', 4, 3, 'میکسر سرپوشیده، سیستم هوارسان و دستکش بوتیل', 2],
      ['chem_sandblast', 'Sand Blast (سیلیس و سرباره)', 'H350, H372, سیلیکوزیس', 'جامد گرانول', 'سندبلاست', 'غبار تنفسی سیلیس', 5, 4, 'جایگزینی سیلیس با گریت یا وت‌بلاست و کلاهخود هوارسان', 2],
      ['chem_benzene', 'Benzene (بنزن)', 'H350, H340, H372', '80.1 °C', 'نمونه‌گیری / فرآیند', 'فراریت بسیار بالا', 5, 4, 'سیستم نمونه‌گیری مداربسته (Closed-Loop)، اسکرابر و ماسک آلی/SCBA', 2],
      ['chem_h2s', 'Hydrogen Sulfide (H2S)', 'H330, H220, H400', '-60 °C', 'گاز فرآیندی', 'گاز سمی فوری', 5, 3, 'دتکتور ثابت و فردی H2S، اتاق پناهگاه و دستگاه تنفسی SCBA', 2],
      ['chem_cl2', 'Chlorine Gas (Cl2)', 'H330, H315, H319, H335', '-34 °C', 'سالن کلرآلکالی', 'گاز سمی خورنده', 5, 3, 'اسکرابر جذب کلر، دتکتور نشتی، بادنما و کپسول فرار اضطراری', 2],
      ['chem_ammonia', 'Ammonia (NH3)', 'H221, H331, H314', '-33 °C', 'مبرد / فرآیند', 'گاز خورنده فرار', 4, 3, 'آشکارساز آمونیاک، دوش اضطراری و شیر قطع اضطراری', 2],
      ['chem_co', 'Carbon Monoxide (CO)', 'H220, H331, H360', '-191 °C', 'کوره / دودکش', 'گاز بی‌رنگ سمی', 4, 3, 'دتکتور فردی CO و پایش مداوم نشتی مشعل‌ها و بویلرها', 2],
      ['chem_urea', 'Urea ((NH2)2CO)', 'غیرخطرناک حاد', '133 °C', 'جامد', 'غبارزایی کم', 1, 1, 'انبارش در محیط خشک و تهویه عمومی مناسب', 1]
    ] as const
  ).map(([catalogKey, name, hazardCode, boilingPoint, usageAmount, volatility, hr, er, controls, residualScore]) => {
    const initial = calcCohraRiskScoreAndLevel(er, hr);
    const resLevel = scoreToRiskLevel(residualScore);
    return {
      catalogKey,
      category: 'chemical' as FiveHazardCategory,
      name,
      defaultConsequence: hazardCode,
      defaults: {
        hazardCode,
        boilingPoint,
        usageAmount,
        volatility,
        hr,
        er,
        initialScore: initial.score,
        initialLevel: initial.level,
        recommendedControls: controls,
        residualScore,
        residualLevel: resLevel
      }
    };
  }),

  // ================= ERGONOMIC =================
  {
    catalogKey: 'erg_niosh',
    category: 'ergonomic',
    name: 'بلند کردن بار (WISHA / NIOSH)',
    defaultConsequence: 'کشیدگی عضلات کمری و آسیب دیسک مهره‌ای حین جابجایی تجهیزات و ولوها',
    defaults: {
      consequence: 'کشیدگی عضلات کمری و آسیب دیسک مهره‌ای حین جابجایی تجهیزات و ولوها',
      measuredExposure: 'LI = 2.1',
      oelTwa: 'LI <= 1.0',
      alTwa: 'LI = 1.0',
      initialER: 4,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'بالا',
      recommendedControls: 'استفاده از تیفور، ترولی متحرک و جرثقیل سقفی و آموزش اصول ارگونومی حمل بار',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'erg_rosa',
    category: 'ergonomic',
    name: 'پوسچر نامناسب کار با رایانه (ROSA)',
    defaultConsequence: 'گردن‌درد مزمن، فشار به شانه و سندرم تونل کارپال (CTS)',
    defaults: {
      consequence: 'گردن‌درد مزمن، فشار به شانه و سندرم تونل کارپال (CTS)',
      measuredExposure: 'ROSA = 6',
      oelTwa: 'ROSA <= 3',
      alTwa: 'ROSA = 4',
      initialER: 3,
      initialHR: 3,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'صندلی ارگونومیک ۲۴ ساعته، بازوی مانیتور قابل تنظیم و میکرو-استراحت',
      residualER: 1,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'erg_reba',
    category: 'ergonomic',
    name: 'پوسچر نامناسب تمام بدن (REBA)',
    defaultConsequence: 'آسیب‌های اسکلتی-عضلانی اندام‌های فوقانی و تنه در کار میدانی',
    defaults: {
      consequence: 'آسیب‌های اسکلتی-عضلانی اندام‌های فوقانی و تنه در کار میدانی',
      measuredExposure: 'REBA = 9',
      oelTwa: 'REBA <= 3',
      alTwa: 'REBA = 4',
      initialER: 4,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'بالا',
      recommendedControls: 'اصلاح ارتفاع سکوهای دسترسی و استفاده از ابزارهای دسته‌بلند ارگونومیک',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },
  {
    catalogKey: 'erg_rula',
    category: 'ergonomic',
    name: 'فشار اندام فوقانی (RULA)',
    defaultConsequence: 'التهاب تاندون‌های مچ دست و آرنج در فعالیت‌های دقیق و تکراری',
    defaults: {
      consequence: 'التهاب تاندون‌های مچ دست و آرنج در فعالیت‌های دقیق و تکراری',
      measuredExposure: 'RULA = 5',
      oelTwa: 'RULA <= 2',
      alTwa: 'RULA = 3',
      initialER: 3,
      initialHR: 3,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'تنظیم ارتفاع میز کار و چرخش وظایف بین اعضای تیم',
      residualER: 2,
      residualHR: 1,
      residualRR: 2,
      residualRL: 'پایین'
    }
  },

  // ================= BIOLOGICAL (5 standard rows) =================
  {
    catalogKey: 'bio_waste',
    category: 'biological',
    name: 'پسماند و محیط',
    defaultConsequence: 'تماس با لجن‌های هیدروکربنی، پساب آلوده صنعتی و پسماندهای بیولوژیکی',
    defaults: {
      consequence: 'تماس با لجن‌های هیدروکربنی، پساب آلوده صنعتی و پسماندهای بیولوژیکی',
      severity: 3,
      probability: 3,
      bioInitialScore: 3,
      bioInitialRL: 'متوسط',
      recommendedControls: 'دستکش ضد نفوذ مقاوم به مواد آلی، پوتین ضد آب و گندزدایی منظم ابزارها',
      residualSeverity: 2,
      residualProbability: 1,
      bioResidualScore: 1,
      bioResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'bio_food_water',
    category: 'biological',
    name: 'خوراکی (آب، غذا)',
    defaultConsequence: 'مسمومیت غذایی و آلودگی باکتریایی آبسردکن‌ها و غذاخوری',
    defaults: {
      consequence: 'مسمومیت غذایی و آلودگی باکتریایی آبسردکن‌ها و غذاخوری',
      severity: 3,
      probability: 2,
      bioInitialScore: 2,
      bioInitialRL: 'پایین',
      recommendedControls: 'پایش ماهانه میکروبی آب آشامیدنی، کارت سلامت پرسنل خدمات و فیلتراسیون RO',
      residualSeverity: 1,
      residualProbability: 1,
      bioResidualScore: 1,
      bioResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'bio_animals',
    category: 'biological',
    name: 'موجودات زنده (حیوانات، حشرات)',
    defaultConsequence: 'نیش عقرب، گزش حشرات ناقل و مار در پایپ‌رک‌ها و کانال‌های کابل',
    defaults: {
      consequence: 'نیش عقرب، گزش حشرات ناقل و مار در پایپ‌رک‌ها و کانال‌های کابل',
      severity: 4,
      probability: 2,
      bioInitialScore: 3,
      bioInitialRL: 'متوسط',
      recommendedControls: 'سم‌پاشی دوره‌ای محوطه و منهول‌ها، توری‌بندی، کیت نیش و ساق‌بند چرمی',
      residualSeverity: 2,
      residualProbability: 1,
      bioResidualScore: 1,
      bioResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'bio_cooling_water',
    category: 'biological',
    name: 'آب غیرشرب (صنعتی، خنک‌کننده)',
    defaultConsequence: 'باکتری لژیونلا (Legionella) در برج‌های خنک‌کننده و اسپری آب صنعتی',
    defaults: {
      consequence: 'باکتری لژیونلا (Legionella) در برج‌های خنک‌کننده و اسپری آب صنعتی',
      severity: 4,
      probability: 3,
      bioInitialScore: 4,
      bioInitialRL: 'بالا',
      recommendedControls: 'تزریق برنامه‌ریزی‌شده بایوساید، نمونه‌گیری فصلی لژیونلا و ماسک FFP3',
      residualSeverity: 2,
      residualProbability: 1,
      bioResidualScore: 1,
      bioResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'bio_human',
    category: 'biological',
    name: 'ناقل انسانی',
    defaultConsequence: 'سرایت بیماری‌های ویروسی حاد تنفسی در فضاهای کاری و سرویس‌ها',
    defaults: {
      consequence: 'سرایت بیماری‌های ویروسی حاد تنفسی در فضاهای کاری و سرویس‌ها',
      severity: 3,
      probability: 2,
      bioInitialScore: 2,
      bioInitialRL: 'پایین',
      recommendedControls: 'تهویه مناسب هوای تازه، واکسیناسیون فصلی آنفولانزا و غربالگری علامت‌داران',
      residualSeverity: 1,
      residualProbability: 1,
      bioResidualScore: 1,
      bioResidualRL: 'ناچیز'
    }
  },

  // ================= PSYCHOSOCIAL STRESS (7 HSE dimensions) =================
  {
    catalogKey: 'psy_demands',
    category: 'psychosocial',
    name: 'تقاضا (Demands)',
    defaultConsequence: 'حجم بالای کاری حین توقفات اضطراری و شیفت‌های طولانی نوبت‌کاری',
    defaults: {
      consequence: 'حجم بالای کاری حین توقفات اضطراری و شیفت‌های طولانی نوبت‌کاری',
      stressRiskRank: 4,
      stressUnfavorableScore: 4,
      stressInitialRL: 'بالا',
      recommendedControls: 'سقف ساعات اضافه‌کاری، تقویت تیم‌های شیفت و بازنگری چیدمان نوبت‌کاری',
      stressResidualScore: 2,
      stressResidualRL: 'پایین'
    }
  },
  {
    catalogKey: 'psy_control',
    category: 'psychosocial',
    name: 'کنترل (Control)',
    defaultConsequence: 'اختیار محدود فرد در نحوه توالی وظایف و فشار دستورالعمل‌های فوری',
    defaults: {
      consequence: 'اختیار محدود فرد در نحوه توالی وظایف و فشار دستورالعمل‌های فوری',
      stressRiskRank: 3,
      stressUnfavorableScore: 3,
      stressInitialRL: 'متوسط',
      recommendedControls: 'مشارکت دادن کارکنان در بهبود روش‌های اجرایی و جلسات حل مسئله تیمی',
      stressResidualScore: 1,
      stressResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'psy_role',
    category: 'psychosocial',
    name: 'نقش (Role)',
    defaultConsequence: 'ابهام یا تداخل مسئولیت‌های شغلی بین بهره‌برداری و تعمیرات',
    defaults: {
      consequence: 'ابهام یا تداخل مسئولیت‌های شغلی بین بهره‌برداری و تعمیرات',
      stressRiskRank: 2,
      stressUnfavorableScore: 2,
      stressInitialRL: 'پایین',
      recommendedControls: 'تدوین و ابلاغ شناسنامه دقیق شغل با تفکیک ماتریس مسئولیت‌ها (RACI)',
      stressResidualScore: 1,
      stressResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'psy_relationships',
    category: 'psychosocial',
    name: 'ارتباطات (Relationships)',
    defaultConsequence: 'تعارضات بین‌فردی و تنش‌های ناشی از خستگی در محیط نوبت‌کاری',
    defaults: {
      consequence: 'تعارضات بین‌فردی و تنش‌های ناشی از خستگی در محیط نوبت‌کاری',
      stressRiskRank: 3,
      stressUnfavorableScore: 3,
      stressInitialRL: 'متوسط',
      recommendedControls: 'کارگاه مهارت‌های ارتباطی و دسترسی به مشاوره روانشناختی سازمانی',
      stressResidualScore: 1,
      stressResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'psy_managers_support',
    category: 'psychosocial',
    name: 'حمایت مسئولین (Managers’ Support)',
    defaultConsequence: 'کمبود بازخورد مؤثر از سرپرستان ارشد و پشتیبانی فنی در بحران‌ها',
    defaults: {
      consequence: 'کمبود بازخورد مؤثر از سرپرستان ارشد و پشتیبانی فنی در بحران‌ها',
      stressRiskRank: 3,
      stressUnfavorableScore: 3,
      stressInitialRL: 'متوسط',
      recommendedControls: 'جلسات ماهانه ایمنی رفتاری و گفتگوی مستقیم سرپرستان با نوبت‌کاران',
      stressResidualScore: 1,
      stressResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'psy_peer_support',
    category: 'psychosocial',
    name: 'حمایت همکاران (Peer Support)',
    defaultConsequence: 'میزان همبستگی تیمی و همکاری همکاران شیفت در شرایط اضطراری',
    defaults: {
      consequence: 'میزان همبستگی تیمی و همکاری همکاران شیفت در شرایط اضطراری',
      stressRiskRank: 2,
      stressUnfavorableScore: 2,
      stressInitialRL: 'پایین',
      recommendedControls: 'تقویت روحیه کار تیمی و برنامه‌های رفاهی مشترک بین نوبت‌کاران',
      stressResidualScore: 1,
      stressResidualRL: 'ناچیز'
    }
  },
  {
    catalogKey: 'psy_change',
    category: 'psychosocial',
    name: 'تغییرات (Change)',
    defaultConsequence: 'استرس ناشی از تغییرات فرآیندی یا سامانه‌های جدید بدون اطلاع‌رسانی قبلی',
    defaults: {
      consequence: 'استرس ناشی از تغییرات فرآیندی یا سامانه‌های جدید بدون اطلاع‌رسانی قبلی',
      stressRiskRank: 3,
      stressUnfavorableScore: 3,
      stressInitialRL: 'متوسط',
      recommendedControls: 'اجرای سیستم مدیریت تغییرات (MOC) و دوره‌های توجیهی پیش از استقرار',
      stressResidualScore: 1,
      stressResidualRL: 'ناچیز'
    }
  }
];

export function findCatalogItem(
  catalogKey?: string,
  category?: FiveHazardCategory,
  agentName?: string
): CohraCatalogItem | undefined {
  if (catalogKey) {
    const byKey = COHRA_EXPOSURE_CATALOG.find(item => item.catalogKey === catalogKey);
    if (byKey) return byKey;
  }
  if (category && agentName) {
    const norm = agentName
      .replace(/[\u064a\u0649]/g, 'ی')
      .replace(/\u0643/g, 'ک')
      .replace(/\u200c/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    return COHRA_EXPOSURE_CATALOG.find(
      item =>
        item.category === category &&
        item.name
          .replace(/[\u064a\u0649]/g, 'ی')
          .replace(/\u0643/g, 'ک')
          .replace(/\u200c/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase() === norm
    );
  }
  return undefined;
}

export function buildUnionKey(exposure: Pick<ActivityExposureItem, 'category' | 'catalogKey' | 'agentName'>): string {
  const base = exposure.catalogKey
    ? exposure.catalogKey
    : `custom_${exposure.agentName.trim().toLowerCase().replace(/\s+/g, '_')}`;
  return `${exposure.category}::${base}`;
}

export interface UnionedExposureRow {
  unionKey: string;
  category: FiveHazardCategory;
  catalogKey?: string;
  agentName: string;
  unit?: string;
  sourceActivities: string[];
  activityDescriptions: string[];
  values: CohraWorksheetRowValues;
}

export function buildDefaultRowValues(
  exposure: ActivityExposureItem
): CohraWorksheetRowValues {
  const matched = findCatalogItem(exposure.catalogKey, exposure.category, exposure.agentName);
  const base: CohraWorksheetRowValues = matched
    ? { ...matched.defaults }
    : {
        unit: exposure.unit || (exposure.category === 'physical' ? 'واحد سنجش' : undefined),
        consequence: exposure.consequence || 'احتمال بروز عوارض بهداشتی ناشی از مواجهه شغلی',
        hazardCode: exposure.consequence || 'مواجهه شغلی کنترل‌نشده',
        boilingPoint: '—',
        usageAmount: 'متوسط',
        volatility: 'متوسط',
        hr: 3,
        er: 2,
        initialScore: 3,
        initialLevel: 'متوسط',
        residualScore: 1,
        residualLevel: 'ناچیز',
        measuredExposure: 'نیاز به اندازه‌گیری',
        oelTwa: 'طبق استاندارد OEL',
        alTwa: '۵۰٪ OEL',
        initialER: 2,
        initialHR: 3,
        initialRR: 3,
        initialRL: 'متوسط',
        residualER: 1,
        residualHR: 2,
        residualRR: 2,
        residualRL: 'پایین',
        severity: 3,
        probability: 2,
        bioInitialScore: 2,
        bioInitialRL: 'پایین',
        residualSeverity: 1,
        residualProbability: 1,
        bioResidualScore: 1,
        bioResidualRL: 'ناچیز',
        stressRiskRank: 3,
        stressUnfavorableScore: 3,
        stressInitialRL: 'متوسط',
        stressResidualScore: 1,
        stressResidualRL: 'ناچیز',
        recommendedControls: 'ارزیابی تخصصی، پایش دوره‌ای و استفاده از کنترل‌های مهندسی و PPE متناسب'
      };

  if (exposure.unit && !base.unit) {
    base.unit = exposure.unit;
  }
  if (exposure.consequence && exposure.consequence.trim()) {
    base.consequence = exposure.consequence.trim();
    if (exposure.category === 'chemical') {
      base.hazardCode = exposure.consequence.trim();
    }
  }
  return base;
}

/**
 * Computes the strict set-union (`اجتماع`) of all exposures across the job's activities,
 * merging duplicate exposure items while preserving any saved user edits in `rowsByKey`.
 */
export function computeJobUnionExposures(
  activities: ExposureJobActivity[] = [],
  savedRowsByKey: Record<string, CohraWorksheetRowValues> = {}
): Record<FiveHazardCategory, UnionedExposureRow[]> {
  const byKey = new Map<string, UnionedExposureRow>();

  for (const act of activities) {
    for (const exp of act.exposures || []) {
      if (!exp.agentName?.trim()) continue;
      const unionKey = buildUnionKey(exp);
      const existing = byKey.get(unionKey);
      if (existing) {
        if (!existing.sourceActivities.includes(act.title)) {
          existing.sourceActivities.push(act.title);
        }
        if (exp.sourceOrDetails && !existing.activityDescriptions.includes(exp.sourceOrDetails)) {
          existing.activityDescriptions.push(exp.sourceOrDetails);
        }
      } else {
        const defaultVals = buildDefaultRowValues(exp);
        const savedVals = savedRowsByKey[unionKey] || {};
        byKey.set(unionKey, {
          unionKey,
          category: exp.category,
          catalogKey: exp.catalogKey,
          agentName: exp.agentName.trim(),
          unit: savedVals.unit ?? defaultVals.unit ?? exp.unit,
          sourceActivities: [act.title],
          activityDescriptions: exp.sourceOrDetails ? [exp.sourceOrDetails] : [],
          values: {
            ...defaultVals,
            ...savedVals
          }
        });
      }
    }
  }

  const grouped: Record<FiveHazardCategory, UnionedExposureRow[]> = {
    physical: [],
    chemical: [],
    ergonomic: [],
    biological: [],
    psychosocial: []
  };

  for (const row of byKey.values()) {
    grouped[row.category].push(row);
  }

  return grouped;
}

export function createInitialJobWorksheet(job: ExposureJobItem): JobCohraWorksheetData {
  if (job.cohraWorksheet) {
    return {
      ...job.cohraWorksheet,
      rowsByKey: { ...(job.cohraWorksheet.rowsByKey || {}) },
      trainingCourses: Array.isArray(job.cohraWorksheet.trainingCourses)
        ? [...job.cohraWorksheet.trainingCourses]
        : []
    };
  }

  const todayFa = new Intl.DateTimeFormat('fa-IR').format(new Date());
  return {
    shiftHours: job.exposureDurationHours || '۸ ساعت (روزکار / نوبت‌کاری)',
    workNature: job.workType || 'عملیاتی',
    workerCountOverride: job.workerCount || 1,
    segCode: job.segGroup || 'SEG-01',
    assessmentDate: todayFa,
    rowsByKey: {},
    trainingCourses: [
      'دوره تخصصی ارزیابی و کنترل مواجهه با عوامل زیان‌آور محیط کار (COHRA)',
      'دوره ایمنی کار با مواد شیمیایی، مطالعه برگه اطلاعات ایمنی (SDS) و استفاده از تجهیزات حفاظت فردی'
    ],
    preparedByName: 'کارشناس ارزیاب بهداشت حرفه‌ای',
    preparedByDate: todayFa,
    reviewedByName: 'رئیس / مدیر HSE',
    reviewedByDate: todayFa,
    approvedByName: 'مدیرعامل / نماینده مدیریت مجتمع',
    approvedByDate: todayFa
  };
}
