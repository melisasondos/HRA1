import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search, ListChecks, X } from 'lucide-react';
import { FiveHazardCategory } from '../types';

export interface PresetOptionItem {
  value: string;
  category?: FiveHazardCategory;
  hint?: string;
}

export const UNIT_PRESETS: PresetOptionItem[] = [
  { value: 'ppm (TWA 8hr)', category: 'chemical' },
  { value: 'ppm', category: 'chemical' },
  { value: 'mg/m³', category: 'chemical' },
  { value: '% O2 / LEL', category: 'chemical' },
  { value: 'f/cc (الیاف)', category: 'chemical' },
  { value: 'dBA (Leq)', category: 'physical' },
  { value: 'Lux', category: 'physical' },
  { value: '°C (WBGT)', category: 'physical' },
  { value: 'm/s² (شتاب ارتعاش)', category: 'physical' },
  { value: 'mSv/yr (پرتو یونیزان)', category: 'physical' },
  { value: 'mW/cm² (تابش)', category: 'physical' },
  { value: 'Volt / mA', category: 'physical' },
  { value: 'ROSA Index', category: 'ergonomic' },
  { value: 'REBA Score', category: 'ergonomic' },
  { value: 'RULA Score', category: 'ergonomic' },
  { value: 'LI (NIOSH)', category: 'ergonomic' },
  { value: 'Risk Level (BSL)', category: 'biological' },
  { value: 'CFU/m³', category: 'biological' },
  { value: 'HSE-MS Score', category: 'psychosocial' },
  { value: 'NASA-TLX Score', category: 'psychosocial' }
];

export const EXPOSURE_ROUTE_PRESETS: PresetOptionItem[] = [
  { value: 'تنفسی', category: 'chemical' },
  { value: 'تنفسی و تماس پوستی', category: 'chemical' },
  { value: 'تنفسی، پوستی و چشمی', category: 'chemical' },
  { value: 'جذب پوستی و بلع تصادفی', category: 'chemical' },
  { value: 'صوتی', category: 'physical' },
  { value: 'بینایی / محیطی', category: 'physical' },
  { value: 'تماس محیطی / حرارتی', category: 'physical' },
  { value: 'تابش پوستی و چشمی', category: 'physical' },
  { value: 'ارتعاش دست-بازو / تمام بدن', category: 'physical' },
  { value: 'تماس مستقیم یا غیرمستقیم بدنی', category: 'physical' },
  { value: 'ارگونومیک / اسکلتی-عضلانی', category: 'ergonomic' },
  { value: 'ارگونومیک / بیومکانیکی', category: 'ergonomic' },
  { value: 'پوستی، گوارشی و گزش', category: 'biological' },
  { value: 'تنفسی (آئروسل‌های زیستی)', category: 'biological' },
  { value: 'روانی / شناختی', category: 'psychosocial' }
];

export const EXTRA_JHA_PRESETS: Record<
  'causes' | 'consequences' | 'sop' | 'ppe' | 'otherControls' | 'legal' | 'recommendations',
  PresetOptionItem[]
> = {
  causes: [
    { value: 'نشتی از پکینگ ولوها، فلنج‌ها و مکانیکال سیل پمپ‌های فرآیندی', category: 'chemical' },
    { value: 'باز کردن شیرهای نمونه‌گیری خطی بدون محفظه بسته', category: 'chemical' },
    { value: 'عدم کارکرد تهویه موضعی (LEV) در نقاط انتشار بخارات', category: 'chemical' },
    { value: 'ورود به فضای محصور (Confined Space) بدون گازسنجی مستمر', category: 'chemical' },
    { value: 'عدم شستشو یا درین کامل خطوط پیش از باز کردن فلنج و تعمیر', category: 'chemical' },
    { value: 'حضور در کنار توربوکمپرسورها، پمپ‌ها، فن‌ها و کوره‌های فرآیندی', category: 'physical' },
    { value: 'شرایط اقلیمی گرم و شرجی و تابش حرارتی تجهیزات داغ', category: 'physical' },
    { value: 'روشنایی ناکافی یا ایجاد سایه و خیرگی در ایستگاه کاری', category: 'physical' },
    { value: 'نبود عایق‌بندی استاندارد کابل‌ها و نقص ارتینگ/رله RCD', category: 'physical' },
    { value: 'ایستادن و کار طولانی‌مدت در محیط پرارتعاش تجهیزات دوار', category: 'physical' },
    { value: 'پوسچر نامناسب بدنی، خم شدن و پیچش مکرر ستون فقرات', category: 'ergonomic' },
    { value: 'بلند کردن دستی بار سنگین‌تر از حد مجاز RWL', category: 'ergonomic' },
    { value: 'تنظیم نبودن ارتفاع صندلی، میز و زاویه مانیتور (کار طولانی با رایانه)', category: 'ergonomic' },
    { value: 'باز و بسته کردن مکرر شیرهای دستی سفت و نیازمند گشتاور بالا', category: 'ergonomic' },
    { value: 'تماس با آب راکد، پساب صنعتی یا آئروسل برج‌های خنک‌کننده', category: 'biological' },
    { value: 'وجود حشرات و جانوران موذی در محوطه صنعتی و کانال‌ها', category: 'biological' },
    { value: 'حجم بالای کار، نوبت‌کاری ۱۲ ساعته شب و تداخل وظایف', category: 'psychosocial' },
    { value: 'تنش تصمیم‌گیری در شرایط اضطراری فرآیند و فشار زمانی بالا', category: 'psychosocial' }
  ],
  consequences: [
    { value: 'مسمومیت حاد و مزمن تنفسی', category: 'chemical' },
    { value: 'احتمال بروز سرطان شغلی و آسیب اندام‌های هدف (کبد/کلیه/خون)', category: 'chemical' },
    { value: 'تحریک و سوختگی شیمیایی پوست و چشم', category: 'chemical' },
    { value: 'خفگی و کاهش هوشیاری ناشی از کمبود اکسیژن یا گازهای سمی', category: 'chemical' },
    { value: 'افت شنوایی حسی-عصبی و ناشنوایی شغلی دائم (NIHL)', category: 'physical' },
    { value: 'گرمازدگی (Heat Stroke)، کرامپ و ضعف گرمایی', category: 'physical' },
    { value: 'خستگی چشم، سردرد و افزایش خطای دیداری', category: 'physical' },
    { value: 'برق‌گرفتگی، سوختگی قوس الکتریکی و احتمال مرگ', category: 'physical' },
    { value: 'سندرم ارتعاش دست-بازو (HAVS) و اختلالات عروقی', category: 'physical' },
    { value: 'اختلالات اسکلتی-عضلانی (کمردرد، گردن‌درد، سندرم تونل کارپال)', category: 'ergonomic' },
    { value: 'آسیب دیسک بین‌مهره‌ای و کشیدگی تاندون‌ها', category: 'ergonomic' },
    { value: 'عفونت‌های تنفسی، پوستی یا گوارشی (نظیر لژیونلا)', category: 'biological' },
    { value: 'گزش و مسمومیت ناشی از جانوران موذی', category: 'biological' },
    { value: 'استرس شغلی، اضطراب، فرسودگی شغلی و افزایش خطای انسانی (HE)', category: 'psychosocial' }
  ],
  sop: [
    { value: 'دستورالعمل کار ایمن با مواد شیمیایی خطرناک (MSDS / SDS)', category: 'chemical' },
    { value: 'دستورالعمل نمونه‌برداری ایمن مواد فرآیندی', category: 'chemical' },
    { value: 'دستورالعمل ورود ایمن به فضاهای محصور (Confined Space Entry)', category: 'chemical' },
    { value: 'دستورالعمل شستشو، تخلیه (Purging) و بلایندگذاری خطوط شیمیایی', category: 'chemical' },
    { value: 'روش اجرایی کنترل سر و صدا و برنامه حفاظت شنوایی (HCP)', category: 'physical' },
    { value: 'دستورالعمل مدیریت تنش گرمایی و رژیم کار-استراحت', category: 'physical' },
    { value: 'دستورالعمل قفل‌گذاری و برچسب‌زنی انرژی (LOTO)', category: 'physical' },
    { value: 'دستورالعمل صدور مجوز کار (PTW) سرد و گرم', category: 'physical' },
    { value: 'دستورالعمل حمل صحیح بار دستی و محدودیت وزن', category: 'ergonomic' },
    { value: 'دستورالعمل ارزیابی ارگونومیک ایستگاه کاری رایانه', category: 'ergonomic' },
    { value: 'دستورالعمل مدیریت پسماندهای زیستی و بهداشت محیط کار', category: 'biological' },
    { value: 'برنامه مدیریت خستگی (Fatigue Risk Management) و چرخش شیفت', category: 'psychosocial' }
  ],
  ppe: [
    { value: 'ماسک تنفسی کارتریج‌دار بخارات آلی / گازهای اسیدی', category: 'chemical' },
    { value: 'دستگاه تنفس خوداتکا (SCBA) یا خط هوای تنفسی', category: 'chemical' },
    { value: 'ماسک فیلتردار ذرات (N95 / FFP2)', category: 'chemical' },
    { value: 'دستکش مقاوم شیمیایی (نیتریل / وایتون / بوتیل)', category: 'chemical' },
    { value: 'عینک ایمنی عایق شیمیایی (Goggles) و شیلد صورت', category: 'chemical' },
    { value: 'لباس یکسره مقاوم شیمیایی (Tyvek / Chemical Suit)', category: 'chemical' },
    { value: 'گوشی حفاظتی توگوشی (ایزپلاگ)', category: 'physical' },
    { value: 'گوشی حفاظتی روگوشی (ایرمَاف) / حفاظت دوبل', category: 'physical' },
    { value: 'لباس کار نخی خنک / جلیقه خنک‌کننده', category: 'physical' },
    { value: 'دستکش و کفش ایمنی عایق ولتاژ برق (EH)', category: 'physical' },
    { value: 'زیرپایی ارگونومیک و پد مچ دست', category: 'ergonomic' },
    { value: 'دستکش ضدلغزش و ضدلرزش', category: 'ergonomic' },
    { value: 'پوتین ایمنی ساق‌بلند و دستکش کار نفوذناپذیر', category: 'biological' },
    { value: 'ندارد (کنترل‌های سازمانی و روان‌شناختی)', category: 'psychosocial' }
  ],
  otherControls: [
    { value: 'اندازه‌گیری سالیانه آلاینده‌های شیمیایی هوا و پایش فردی', category: 'chemical' },
    { value: 'نصب آشکارسازهای ثابت و پرتابل گازهای سمی و قابل اشتعال', category: 'chemical' },
    { value: 'تهویه موضعی (LEV) و تهویه عمومی مکانیکی', category: 'chemical' },
    { value: 'دوش و چشم‌شوی اضطراری در دسترس در محل سایت', category: 'chemical' },
    { value: 'تهیه و به‌روزرسانی نقشه سر و صدا (Noise Map)', category: 'physical' },
    { value: 'تعمیرات و نگهداری پیشگیرانه (PM) تجهیزات دوار و برقی', category: 'physical' },
    { value: 'تأمین آب آشامیدنی خنک، محلول الکترولیت و اتاقک خنک استراحت', category: 'physical' },
    { value: 'اندازه‌گیری سالیانه شدت روشنایی (لوکس‌متری)', category: 'physical' },
    { value: 'معاینات دوره‌ای طب کار (ادیومتری، اسپیرومتری، بینایی، اسکلتی)', category: 'ergonomic' },
    { value: 'استفاده از میز و صندلی ارگونومیک قابل تنظیم و ابزار بالابر مکانیکی', category: 'ergonomic' },
    { value: 'سم‌پاشی، طعمه‌گذاری، کلرزنی و گندزدایی دوره‌ای سیستم‌ها', category: 'biological' },
    { value: 'برگزاری کارگاه‌های آموزشی، Toolbox Meeting و جلسات روانشناسی صنعتی', category: 'psychosocial' }
  ],
  legal: [
    { value: 'آیین‌نامه حدود مجاز مواجهه شغلی (OEL) وزارت بهداشت', category: 'chemical' },
    { value: 'قانون نحوه جلوگیری از آلودگی هوا', category: 'chemical' },
    { value: 'برنامه حفاظت تنفسی و پایش بیولوژیکی ACGIH BEI', category: 'chemical' },
    { value: 'پایش و اندازه‌گیری عوامل زیان‌آور فیزیکی محیط کار (صدا / گرما / روشنایی)', category: 'physical' },
    { value: 'آیین‌نامه معاینات شغلی و برنامه حفاظت شنوایی (HCP)', category: 'physical' },
    { value: 'آیین‌نامه حفاظت و بهداشت کار (فصل تاسیسات الکتریکی)', category: 'physical' },
    { value: 'آیین‌نامه شناسایی و ارزیابی خطرات ارگونومیکی محیط کار', category: 'ergonomic' },
    { value: 'آیین‌نامه حمل و جابجایی دستی بار وزارت تعاون، کار و رفاه اجتماعی', category: 'ergonomic' },
    { value: 'آیین‌نامه مبارزه با آفات، بهداشت اماکن و آب آشامیدنی', category: 'biological' },
    { value: 'استاندارد ISO 45003 و آیین‌نامه ارزیابی عوامل روانی محیط کار', category: 'psychosocial' }
  ],
  recommendations: [
    { value: 'نصب سیستم تهویه موضعی (LEV) و محصورسازی نقطه انتشار آلاینده', category: 'chemical' },
    { value: 'نصب شیرهای نمونه‌گیری حلقه بسته (Closed-Loop) و پایش آنلاین گازها', category: 'chemical' },
    { value: 'جایگزینی یا بازبینی مکانیکال سیل و پکینگ ولوها جهت حذف نشتی فرار', category: 'chemical' },
    { value: 'اجرای عایق‌بندی صوتی تجهیزات پرصدا و پنجره‌های دوجداره آکوستیک', category: 'physical' },
    { value: 'تجهیز نفرات مواجهه‌یافته به دوزیمتر فردی صدا و زمان‌بندی کار-استراحت WBGT', category: 'physical' },
    { value: 'اصلاح سیستم روشنایی بر اساس نتایج لوکس‌متری و تست دوره‌ای رله RCD', category: 'physical' },
    { value: 'بازطراحی ایستگاه کاری مطابق داده‌های آنتروپومتری و تامین صندلی ارگونومیک', category: 'ergonomic' },
    { value: 'استقرار تجهیزات کمکی بالابر (جک پالت برقی / جرثقیل بازویی) جهت حذف حمل دستی', category: 'ergonomic' },
    { value: 'کلرزنی منظم برج‌های خنک‌کننده و شارژ پادزهرها در کلینیک سایت', category: 'biological' },
    { value: 'حضور روانشناس صنعتی جهت پایش دوره‌ای و بازطراحی برنامه چرخش شیفت', category: 'psychosocial' }
  ]
};

export const TASK_NAME_PRESETS: PresetOptionItem[] = [
  { value: 'سرکشی و بهره‌برداری از تجهیزات فرآیندی و سایت' },
  { value: 'پایش شرایط ایمنی، تهویه و پارامترهای محیط کار' },
  { value: 'نمونه‌برداری خطی مواد شیمیایی و محصولات فرآیندی' },
  { value: 'تخلیه و بارگیری مواد شیمیایی، حلال‌ها و مخازن' },
  { value: 'ثبت گزارش شیفت، کار با رایانه و پایش اتاق کنترل (DCS)' },
  { value: 'بازرسی خطوط لوله، شیرآلات، فلنج‌ها و تله‌های بخار' },
  { value: 'تعمیرات پیشگیرانه (PM) و بازدید دوره‌ای تجهیزات دوار' },
  { value: 'ورود و انجام عملیات در فضای محصور (Confined Space Entry)' },
  { value: 'جوشکاری، برشکاری و عملیات گرم در سایت فرآیندی' },
  { value: 'جابجایی دستی بار، درام‌ها و ابزارآلات کارگاهی' },
  { value: 'ایمن‌سازی انرژی، قفل‌گذاری و برچسب‌زنی (LOTO)' },
  { value: 'عملیات واکنش در شرایط اضطراری، نشت گاز و اطفای حریق' }
];

export const ASSESSOR_PRESETS: PresetOptionItem[] = [
  { value: 'کارشناس ارشد بهداشت حرفه‌ای' },
  { value: 'سرپرست بهداشت حرفه‌ای و ارگونومی' },
  { value: 'مسئول ایمنی و بهداشت حرفه‌ای واحد (HSE)' },
  { value: 'کارشناس بهداشت حرفه‌ای شیفت' },
  { value: 'تیم ممیزی و ارزیابی ریسک JHA مجتمع' }
];

export const SEG_NAME_PRESETS: PresetOptionItem[] = [
  { value: 'گروه مواجهه اپراتورهای بهره‌برداری سایت فرآیندی' },
  { value: 'گروه مواجهه سرپرستان و بازرسان میدانی واحد' },
  { value: 'گروه مواجهه نمونه‌برداران و کارشناسان آزمایشگاه فرآیند' },
  { value: 'گروه مواجهه اپراتورهای اتاق کنترل (DCS) و اداری' },
  { value: 'گروه مواجهه تکنسین‌های تعمیرات مکانیک، جوشکاری و برق' },
  { value: 'گروه مواجهه عملیات اضطراری و فضاهای محصور' }
];

export const SEG_CODE_PRESETS: PresetOptionItem[] = [
  { value: 'SEG-OPR-01' },
  { value: 'SEG-SUP-01' },
  { value: 'SEG-SMP-01' },
  { value: 'SEG-DCS-01' },
  { value: 'SEG-MNT-01' },
  { value: 'SEG-EMG-01' }
];

export const SEG_DESCRIPTION_PRESETS: PresetOptionItem[] = [
  { value: 'افراد دارای الگوی تردد، مدت مواجهه و وظایف میدانی همگن در بخش عملیاتی' },
  { value: 'کارکنان مستقر در ایستگاه ثابت اداری / اتاق کنترل با مواجهه محیطی یکسان' },
  { value: 'تکنسین‌های فنی دارای مواجهه دوره‌ای غیرروتین در تعمیرات و بازگشایی خطوط' },
  { value: 'گروه مواجهه اختصاصی وظیفه نمونه‌برداری با زمان مواجهه کوتاه‌مدت (STEL)' },
  { value: 'تیم عملیاتی با مواجهه همزمان به عوامل شیمیایی، سر و صدا و تنش گرمایی سایت' }
];

export const SHIFT_TYPE_PRESETS: PresetOptionItem[] = [
  { value: 'نوبت‌کاری ۱۲ ساعته (۴ شیفت)', hint: 'عملیاتی' },
  { value: 'نوبت‌کاری ۸ ساعته (۳ شیفت)', hint: 'شیفتی' },
  { value: 'روزکار ثابت (۸ ساعت)', hint: 'اداری / تعمیرات' },
  { value: 'روزکار با نوبت کشیک اضطراری', hint: 'پشتیبانی' }
];

export const ASSESSMENT_METHOD_PRESETS: PresetOptionItem[] = [
  { value: 'روش نیمه‌کمی MOM سنگاپور (شیمیایی)', category: 'chemical', hint: 'فصل ۱' },
  { value: 'باندبندی کنترلی COSHH Essentials (شیمیایی)', category: 'chemical', hint: 'فصل ۲' },
  { value: 'ارزیابی قرارگیری دست در مواد شیمیایی (شیمیایی)', category: 'chemical', hint: 'فصل ۳' },
  { value: 'شاخص ریسک مواجهه استنشاقی (شیمیایی)', category: 'chemical', hint: 'فصل ۴' },
  { value: 'ارزیابی کمی ریسک سرطان EPA IRIS (شیمیایی)', category: 'chemical', hint: 'فصل ۵' },
  { value: 'ارزیابی ریسک عوامل بیولوژیکی محیط کار', category: 'biological', hint: 'فصل ۶' },
  { value: 'ارزیابی ریسک بهداشتی جامع COHRA (استاندارد پتروشیمی)', hint: 'فصل ۷' },
  { value: 'ارزیابی ریسک مواجهه با صدا و ISO 1999 (فیزیکی)', category: 'physical', hint: 'فصل ۸' },
  { value: 'معادله ارگونومی بلند کردن بار NIOSH (ارگونومی)', category: 'ergonomic', hint: 'فصل ۹' },
  { value: 'ارزیابی پوسچر REBA و RULA (ارگونومی)', category: 'ergonomic', hint: 'فصل ۱۰' },
  { value: 'ارزیابی اندام فوقانی OCRA / ROSA / QEC (ارگونومی)', category: 'ergonomic', hint: 'فصل ۱۱' },
  { value: 'ارزیابی ریسک ارتعاش دست-بازو و تمام بدن ISO 5349/2631', category: 'physical', hint: 'فصل ۱۲' },
  { value: 'ارزیابی تنش حرارتی محیطی WBGT (فیزیکی)', category: 'physical', hint: 'فصل ۱۳' },
  { value: 'ارزیابی ریسک پرتوهای یونیزان و غیریونیزان (فیزیکی)', category: 'physical', hint: 'فصل ۱۴' },
  { value: 'ارزیابی استرس شغلی استاندارد HSE (روانی)', category: 'psychosocial', hint: 'فصل ۱۵' },
  { value: 'روش شناسایی خطرات و ارزیابی ریسک شغلی JHA', hint: 'روش شغلی' }
];

export const EVALUATION_STANDARD_PRESETS: PresetOptionItem[] = [
  { value: 'کتاب مرجع ارزیابی ریسک بهداشت حرفه‌ای دکتر جهانگیری' },
  { value: 'دستورالعمل ارزیابی ریسک بهداشتی شرکت ملی صنایع پتروشیمی (FPC-PR-03-10)' },
  { value: 'حدود مجاز مواجهه شغلی ایران (OEL) وزارت بهداشت و ACGIH TLV' },
  { value: 'استانداردهای بین‌المللی ISO 1999 / ISO 7243 / NIOSH / OSHA' },
  { value: 'استاندارد مدیریت ریسک استرس شغلی HSE UK & ISO 45003' }
];

export const MEASUREMENT_VALUE_PRESETS: PresetOptionItem[] = [
  { value: '< LOD (کمتر از حد تشخیص دستگاه)', hint: 'ناچیز' },
  { value: 'ND (غیرقابل آشکارسازی)', hint: 'ایمن' },
  { value: 'کمتر از ۵۰٪ حد مجاز (< Action Level)', hint: 'قابل قبول' },
  { value: 'بین ۵۰٪ تا ۱۰۰٪ حد مجاز (Action Level)', hint: 'نیازمند پایش' },
  { value: 'فراتر از حد مجاز استاندارد (> OEL)', hint: 'بحرانی' }
];

export const OEL_LIMIT_PRESETS: PresetOptionItem[] = [
  { value: '0.5 ppm (TWA 8hr - بنزن)', category: 'chemical', hint: 'ACGIH / ایران' },
  { value: '1 ppm (TWA 8hr) / 5 ppm (STEL)', category: 'chemical', hint: 'H2S' },
  { value: '0.5 ppm (Ceiling - کلر)', category: 'chemical', hint: 'Cl2' },
  { value: '25 ppm (TWA - آمونیاک)', category: 'chemical', hint: 'NH3' },
  { value: '50 ppm (TWA - تولوئن / زایلین)', category: 'chemical', hint: 'حلال آلی' },
  { value: '85 dBA (8hr) / 82 dBA (12hr)', category: 'physical', hint: 'صدا' },
  { value: '28.0 °C WBGT (کار متوسط ۵۰٪)', category: 'physical', hint: 'گرما' },
  { value: '300 - 500 Lux', category: 'physical', hint: 'روشنایی' },
  { value: '2.5 m/s² (دست-بازو) / 0.5 m/s² (تمام بدن)', category: 'physical', hint: 'ارتعاش' },
  { value: 'LI ≤ 1.0 / RWL ≤ 23 kg', category: 'ergonomic', hint: 'NIOSH' },
  { value: 'REBA < 4 / RULA < 3 / ROSA < 5', category: 'ergonomic', hint: 'پوسچر' },
  { value: '< 1000 CFU/m³ (تراکم مجاز میکروبی)', category: 'biological', hint: 'بیولوژیک' },
  { value: 'امتیاز استاندارد ≥ 3.5 (منطقه سبز HSE)', category: 'psychosocial', hint: 'روانی' }
];

export const MEASUREMENT_DEVICE_PRESETS: PresetOptionItem[] = [
  { value: 'پمپ نمونه‌برداری فردی SKC + لوله جاذب زغالی + GC-FID', category: 'chemical', hint: 'NIOSH 1501' },
  { value: 'آشکارساز گاز پرتابل چندگاز کالیبره (PID / Electrochemical)', category: 'chemical', hint: 'سنجش مستقیم' },
  { value: 'ترازسنج صوتی کالیبره Class 1 و دوزیمتر فردی صدا', category: 'physical', hint: 'ISO 9612' },
  { value: 'دستگاه WBGT متر دیجیتال کالیبره سه‌دمایی', category: 'physical', hint: 'ISO 7243' },
  { value: 'لوکس‌متر دیجیتال کالیبره', category: 'physical', hint: 'روشنایی' },
  { value: 'شتاب‌سنج سه‌محوره ارتعاش (Human Vibration Meter)', category: 'physical', hint: 'ISO 5349/2631' },
  { value: 'چک‌لیست ویدئویی و گونیامتر ارزیابی پوسچر REBA / RULA / NIOSH', category: 'ergonomic', hint: 'ارگونومی' },
  { value: 'نمونه‌گیر هوای ایمپکتور اندرسون و کشت آزمایشگاهی', category: 'biological', hint: 'بیولوژیک' },
  { value: 'پرسشنامه استاندارد ۳۵ سؤالی استرس شغلی HSE UK', category: 'psychosocial', hint: 'روانی-اجتماعی' }
];

export const SAMPLING_PLAN_PRESETS: PresetOptionItem[] = [
  { value: 'نمونه‌برداری فردی ۸ ساعته (TWA) با پمپ کالیبره SKC در منطقه تنفسی شاغل', category: 'chemical', hint: 'شیمیایی' },
  { value: 'اندازه‌گیری مواجهه کوتاه‌مدت ۱۵ دقیقه‌ای (STEL) حین باز کردن شیر و نمونه‌گیری', category: 'chemical', hint: 'شیمیایی' },
  { value: 'دوزیمتری فردی صدا در طول کل شیفت ۱۲ ساعته در نقاط عملیاتی و اتاق کنترل', category: 'physical', hint: 'صدا' },
  { value: 'اندازه‌گیری دمای تر، خشک و گوی‌سان (WBGT) در ساعات اوج گرمای روز', category: 'physical', hint: 'گرما' },
  { value: 'تکمیل شبکه اندازه‌گیری شدت روشنایی (لوکس‌متری) در شیفت شب', category: 'physical', hint: 'روشنایی' },
  { value: 'فیلم‌برداری و آنالیز زوایای بدنی و اندازه‌گیری وزن/فاصله حمل بار (NIOSH/REBA)', category: 'ergonomic', hint: 'ارگونومی' },
  { value: 'پایش بیولوژیکی دوره‌ای (BEI) ادرار و خون توسط کلینیک طب کار مجتمع', category: 'biological', hint: 'پایش زیستی' },
  { value: 'تکمیل پرسشنامه استاندارد HSE توسط کلیه شاغلین گروه SEG و تحلیل آماری', category: 'psychosocial', hint: 'روانی' }
];

export const SPECIALIST_COMMENT_PRESETS: PresetOptionItem[] = [
  { value: 'راهکار مهندسی پیشنهادی (حذف / جایگزینی / محصورسازی در منبع) مورد تایید فنی است.' },
  { value: 'اجرای پروژه کنترلی با اولویت CAPEX در برنامه تعمیرات اساسی (Overhaul) واحد تصویب می‌گردد.' },
  { value: 'تا زمان تکمیل کنترل مهندسی، استفاده از تجهیزات حفاظت فردی تخصصی و چرخش کار-استراحت الزامی است.' },
  { value: 'ضروری است بلافاصله پس از اتمام عملیات اجرایی، اندازه‌گیری مجدد توسط آزمایشگاه معتمد انجام شود.' },
  { value: 'پایش دوره‌ای کنترل‌ها و آموزش عملی کارکنان SEG در دستور کار تیم HSE واحد قرار گیرد.' }
];

export const RESPONSIBLE_PERSON_PRESETS: PresetOptionItem[] = [
  { value: 'رئیس نگهداری و تعمیرات مکانیک مجتمع', hint: 'تعمیرات' },
  { value: 'سرپرست بهره‌برداری و عملیات واحد', hint: 'بهره‌برداری' },
  { value: 'واحد مهندسی فرآیند و پروژه‌های سرمایه‌ای (CAPEX)', hint: 'مهندسی' },
  { value: 'سرپرست تأسیسات، تهویه صنعتی و یوتیلیتی', hint: 'تأسیسات' },
  { value: 'مسئول ایمنی و بهداشت حرفه‌ای واحد (HSE)', hint: 'HSE' },
  { value: 'کارشناس ارشد ارگونومی و طب کار مجتمع', hint: 'طب کار' }
];

export const DEADLINE_PRESETS: PresetOptionItem[] = [
  { value: 'فوری - حداکثر ۷ روز کاری', hint: 'بحرانی' },
  { value: '۱۵ روزه (اقدام ضرب‌الاجل)', hint: 'فوری' },
  { value: '۱ ماهه - ۱۴۰۵/۰۹/۱۵', hint: 'کوتاه‌مدت' },
  { value: '۳ ماهه - ۱۴۰۵/۱۱/۳۰', hint: 'میان‌مدت' },
  { value: '۶ ماهه - ۱۴۰۶/۰۲/۳۰', hint: 'بلندمدت' },
  { value: 'هم‌زمان با تعمیرات اساسی (Overhaul) واحد', hint: 'CAPEX' }
];

export const REASSESSMENT_VALUE_PRESETS: PresetOptionItem[] = [
  { value: '0.12 ppm (کاهش مؤثر زیر حد مجاز ۰.۵ ppm)', category: 'chemical', hint: 'موفق' },
  { value: '< LOD (کمتر از حد تشخیص پس از نصب تهویه LEV)', category: 'chemical', hint: 'موفق' },
  { value: 'کمتر از ۵۰٪ حد مجاز (< Action Level)', hint: 'پذیرفتنی' },
  { value: '80 dBA (کاهش صدا به زیر حد مجاز ۸۵ dBA)', category: 'physical', hint: 'موفق' },
  { value: '26.5 °C WBGT (کاهش تنش گرمایی به محدوده مجاز)', category: 'physical', hint: 'موفق' },
  { value: 'LI = 0.78 / REBA = 3 (ریسک ارگونومیک قابل قبول)', category: 'ergonomic', hint: 'موفق' }
];

export const WORKFLOW_CASE_TITLE_PRESETS: PresetOptionItem[] = [
  { value: 'ارزیابی ریسک مواجهه تنفسی با بخارات شیمیایی در واحد فرآیندی', category: 'chemical' },
  { value: 'ارزیابی ریسک مواجهه با سر و صدای تجهیزات دوار و کمپرسورها', category: 'physical' },
  { value: 'ارزیابی تنش حرارتی (WBGT) اپراتورهای سایت در فصل گرم', category: 'physical' },
  { value: 'ارزیابی ارگونومیک جابجایی دستی بار و پوسچر کاری کارگاه', category: 'ergonomic' },
  { value: 'ارزیابی ریسک عوامل بیولوژیکی برج‌های خنک‌کننده و پساب', category: 'biological' },
  { value: 'ارزیابی عوامل تنش‌زای روانی-اجتماعی و نوبت‌کاری ۱۲ ساعته', category: 'psychosocial' }
];

export const PETRO_UNIT_PRESETS: PresetOptionItem[] = [
  { value: 'واحد الفین و پلیمریزاسیون', hint: 'فرآیندی' },
  { value: 'واحد بازیافت و تفکیک آروماتیک (BTX)', hint: 'شیمیایی' },
  { value: 'کمپرسورخانه گاز سوخت و یوتیلیتی', hint: 'فیزیکی' },
  { value: 'واحد تصفیه پساب صنعتی و برج‌های خنک‌کننده', hint: 'بیولوژیک' },
  { value: 'واحد کلرآلکالی و PVC / VCM', hint: 'سمی' },
  { value: 'کارگاه تعمیرات مکانیک، جوشکاری و پایپینگ', hint: 'تعمیرات' },
  { value: 'آزمایشگاه کنترل کیفیت و نمونه‌برداری فرآیند', hint: 'آزمایشگاه' },
  { value: 'اتاق کنترل مرکزی (CCR / DCS)', hint: 'ارگونومی' },
  { value: 'انبار محصولات، بارگیری و پالت‌چینی', hint: 'حمل بار' }
];

export const DEPT_CODE_PRESETS: PresetOptionItem[] = [
  { value: 'OLF-100', hint: 'الفین' },
  { value: 'BTX-200', hint: 'آروماتیک' },
  { value: 'PLY-300', hint: 'پلیمر' },
  { value: 'UTL-400', hint: 'یوتیلیتی' },
  { value: 'WWT-500', hint: 'پساب' },
  { value: 'MNT-600', hint: 'تعمیرات' },
  { value: 'LAB-700', hint: 'آزمایشگاه' },
  { value: 'DCS-800', hint: 'کنترل' }
];

export const LOCATION_PRESETS: PresetOptionItem[] = [
  { value: 'سایت ۱ - فرآورش و الفین' },
  { value: 'سایت ۲ - آروماتیک و BTX' },
  { value: 'سایت ۳ - یوتیلیتی، بویلر و کمپرسورخانه' },
  { value: 'سایت ۴ - پلیمریزاسیون و انبار محصول' },
  { value: 'سایت ۵ - تصفیه‌خانه پساب و برج خنک‌کننده' },
  { value: 'ساختمان اتاق کنترل مرکزی و آزمایشگاه' }
];

export const PETRO_JOB_TITLE_PRESETS: PresetOptionItem[] = [
  { value: 'اپراتور بهره‌برداری سایت فرآیندی' },
  { value: 'اپراتور اتاق کنترل (DCS)' },
  { value: 'تکنسین نمونه‌برداری فرآیند' },
  { value: 'مکانیک ارشد ماشین‌آلات دوار' },
  { value: 'متصدی پالت‌چینی و بارگیری کیسه' },
  { value: 'تکنسین تصفیه آب و بهره‌بردار برج' },
  { value: 'متصدی کوره و بویلر' },
  { value: 'جوشکار و لوله‌کش صنعتی' },
  { value: 'تکنسین ابزار دقیق و برق فشار قوی' },
  { value: 'کارشناس آزمایشگاه کنترل کیفیت' }
];

export const JOB_CODE_PRESETS: PresetOptionItem[] = [
  { value: 'OP-OLF-01' },
  { value: 'DCS-OLF-02' },
  { value: 'LAB-SMP-01' },
  { value: 'MNT-ROT-01' },
  { value: 'PLY-PCK-01' },
  { value: 'WWT-OPR-01' },
  { value: 'UTL-BLR-01' }
];

export const CHEMICAL_NAME_PRESETS: PresetOptionItem[] = [
  { value: 'بنزن (Benzene)', category: 'chemical', hint: 'CAS 71-43-2 | گروه 1' },
  { value: 'اتیل‌بنزن (Ethylbenzene)', category: 'chemical', hint: 'CAS 100-41-4 | گروه 2B' },
  { value: 'تولوئن (Toluene)', category: 'chemical', hint: 'CAS 108-88-3 | حلال' },
  { value: 'زایلین (Xylene)', category: 'chemical', hint: 'CAS 1330-20-7' },
  { value: 'وینیل کلراید منومر (VCM)', category: 'chemical', hint: 'گروه 1 IARC' },
  { value: 'سولفید هیدروژن (H2S)', category: 'chemical', hint: 'گاز سمی' },
  { value: 'آمونیاک (NH3)', category: 'chemical', hint: 'گاز محرک' },
  { value: 'کلر (Cl2)', category: 'chemical', hint: 'گاز سمی' },
  { value: 'هگزان نرمال (n-Hexane)', category: 'chemical', hint: 'نوروتوکسیک' }
];

export const BIO_SOURCE_PRESETS: PresetOptionItem[] = [
  { value: 'آئروسل آب برج خنک‌کننده (Legionella pneumophila)', category: 'biological', hint: 'لژیونلا' },
  { value: 'پساب خام صنعتی و لجن فعال تصفیه‌خانه', category: 'biological', hint: 'پساب' },
  { value: 'آب راکد، بیوفیلم و رطوبت کانال‌های فرآیندی', category: 'biological', hint: 'بیوفیلم' },
  { value: 'آلودگی میکروبی سیستم‌های تهویه مطبوع (HVAC)', category: 'biological', hint: 'قارچ/باکتری' },
  { value: 'پسماندهای عفونی و نمونه بیولوژیک کلینیک طب کار', category: 'biological', hint: 'درمانی' },
  { value: 'حشرات و جانوران موذی در محوطه سایت و انبارها', category: 'biological', hint: 'ناقلین' }
];

export const HAZARD_SOURCE_PRESETS: PresetOptionItem[] = [
  { value: 'نشت بخارات بنزن و آروماتیک‌ها در حین نمونه‌برداری خطی و از مکانیکال سیل پمپ‌ها', category: 'chemical' },
  { value: 'تراز صدای مستمر بالای ۹۰ dBA در کمپرسورخانه گاز سوخت و توربین‌ها', category: 'physical' },
  { value: 'تنش حرارتی و تابش گرمایی بالا در مجاورت کوره‌های الفین و فلر', category: 'physical' },
  { value: 'جابجایی و پالت‌چینی دستی کیسه‌های ۲۵ کیلوگرمی پلیمر با پیچش تنه', category: 'ergonomic' },
  { value: 'انتشار آئروسل‌های حاوی باکتری لژیونلا از لوورهای برج خنک‌کننده', category: 'biological' },
  { value: 'فشار کاری بالا، نوبت‌کاری ۱۲ ساعته شب و خستگی آلارم‌های اتاق کنترل', category: 'psychosocial' }
];

export const CAP_TITLE_PRESETS: PresetOptionItem[] = [
  { value: 'نصب سامانه نمونه‌گیری مداربسته (Closed-Loop) و حذف انتشار گازی', category: 'chemical' },
  { value: 'احداث محفظه آکوستیک (Acoustic Enclosure) روی بدنه کمپرسورها', category: 'physical' },
  { value: 'نصب سیستم تهویه مکش موضعی (LEV) در ایستگاه تخلیه و شارژ مواد', category: 'chemical' },
  { value: 'استقرار بالابر وکیوم / میز گردان هیدرولیک جهت حذف حمل دستی بار', category: 'ergonomic' },
  { value: 'نصب شیلدهای بازتابنده حرارتی و اتاقک خنک استراحت اپراتورها', category: 'physical' },
  { value: 'شوک‌کلرزنی هوشمند و نصب قطره‌گیر راندمان بالا (Drift Eliminator)', category: 'biological' },
  { value: 'پیاده‌سازی استاندارد مدیریت آلارم EEMUA 191 و اصلاح چرخش شیفت', category: 'psychosocial' }
];

export const CAP_DESCRIPTION_PRESETS: PresetOptionItem[] = [
  { value: 'طراحی و نصب خط بای‌پس برگشت بخار به فلر همراه با ولو سوزنی حلقه بسته و محصورسازی نقطه انتشار.', category: 'chemical' },
  { value: 'ساخت کاور عایق صدا با الیاف معدنی جاذب و درب دسترسی نگهداری جهت کاهش حداقل ۱۵ دسی‌بل تراز صوت.', category: 'physical' },
  { value: 'به‌کارگیری جک پالت برقی و کاهش ارتفاع بارگیری به محدوده ارگونومیک بین ۷۵ تا ۱۱۰ سانتی‌متر.', category: 'ergonomic' },
  { value: 'اجرای برنامه پایش بیولوژیکی دوره‌ای و الزام استفاده از تجهیزات حفاظت فردی تخصصی تا اتمام پروژه مهندسی.' }
];

export const MEASURED_LEVEL_PRESETS: PresetOptionItem[] = [
  { value: '96 dBA (Leq 8hr)', category: 'physical', hint: 'فراتر از ۸۵' },
  { value: '100 ug/m³ (بنزن)', category: 'chemical', hint: 'فراتر از OEL' },
  { value: '1.2 ppm (TWA 8hr)', category: 'chemical', hint: 'آروماتیک' },
  { value: '32.5 °C WBGT', category: 'physical', hint: 'تنش گرمایی' },
  { value: 'LI = 2.8 (نایوش)', category: 'ergonomic', hint: 'بحرانی' },
  { value: 'REBA = 9', category: 'ergonomic', hint: 'بالا' },
  { value: '1500 CFU/L (لژیونلا)', category: 'biological', hint: 'بالاتر از ۱۰۰۰' }
];

export const BUDGET_SCENARIO_PRESETS: PresetOptionItem[] = [
  { value: 'محدود (اولویت اقدامات سریع و کم‌هزینه در ۳ ماه)', hint: 'OPEX' },
  { value: 'متوسط (برنامه ۵ ساله نوسازی و تعمیرات اساسی)', hint: 'متعادل' },
  { value: 'سرمایه‌ای کلان (CAPEX جهت حذف خطر در منبع)', hint: 'CAPEX' },
  { value: 'اضطراری (تامین بودجه فوری ریسک‌های قرمز غیرقابل تحمل)', hint: 'فوری' }
];

export const EXEC_SCENARIO_PRESETS: PresetOptionItem[] = [
  { value: 'تحلیل ریسک‌های بحرانی واحدهای الفین و آروماتیک و ارائه نقشه راه کاهش ریسک‌های قرمز غیرقابل تحمل با کمترین بودجه سرمایه‌ای (CAPEX)' },
  { value: 'اولویت‌بندی پروژه‌های کاهش نویز کمپرسورخانه و بهینه‌سازی نسبت عدم تناسب ناخالص (GDR) مطابق اصل ALARP' },
  { value: 'برنامه‌ریزی حذف مواجهه شغلی با ترکیبات سرطان‌زای گروه 1 (بنزن و VCM) و جایگزینی مهندسی در تعمیرات اساسی پیش رو' }
];

export const COHRA_TASK_PRESETS: PresetOptionItem[] = [
  { value: 'نمونه‌گیری دستی از خطوط بنزن، تولوئن و زایلین در دمای بالای محیطی' },
  { value: 'روانکاری، بازرسی و پایش توربوکمپرسورهای گاز سوخت' },
  { value: 'حمل و پالت‌چینی دستی کیسه‌های ۲۵ کیلوگرمی پلیمر' },
  { value: 'بازرسی و کلرزنی حوضچه و لوورهای برج خنک‌کننده' },
  { value: 'راهبری فرآیند و پایش آلارم‌ها در اتاق کنترل مرکزی (DCS)' }
];

export const BIOMARKER_PRESETS: PresetOptionItem[] = [
  { value: 'اسید ترانس ترانس موکونیک (tt-MA) ادرار: 780 ug/g cr (آستانه ۵۰۰)', hint: 'بنزن - هشدار' },
  { value: 'اسید ترانس ترانس موکونیک (tt-MA) ادرار: 180 ug/g cr (طبیعی)', hint: 'بنزن - ایمن' },
  { value: 'هیپوریک اسید ادرار (تولوئن): 1.2 g/g cr (آستانه ۱.۶)', hint: 'تولوئن' },
  { value: 'متیل هیپوریک اسید ادرار (زایلین): 1.1 g/g cr', hint: 'زایلین' },
  { value: 'کربوکسی هموگلوبین خون (COHb): 2.8%', hint: 'CO' },
  { value: 'نرمال (در محدوده بیولوژیک BEI استاندارد ACGIH)', hint: 'سالم' }
];

export const INDUSTRY_TYPE_PRESETS: PresetOptionItem[] = [
  { value: 'پتروشیمی و پالایشگاه' },
  { value: 'پالایشگاه نفت خام و گاز' },
  { value: 'صنایع فولاد و ذوب فلزات' },
  { value: 'صنایع خودروسازی و قطعه‌سازی' },
  { value: 'صنایع سیمان و مصالح ساختمانی' },
  { value: 'صنایع داروسازی و شیمیایی' },
  { value: 'معادن و صنایع معدنی' },
  { value: 'نیروگاه‌های حرارتی و برق' },
  { value: 'سایر صنایع و خدمات عمومی' }
];

export const HSE_POLICY_PRESETS: PresetOptionItem[] = [
  { value: 'مدیریت مواجهه شغلی بر مبنای اصل ALARP و استانداردهای OEL' },
  { value: 'اولویت حذف خطر در منبع و سلسله‌مراتب پنج‌گانه کنترل مهندسی' },
  { value: 'صفر حادثه و پیشگیری کامل از بیماری‌های شغلی ماده ۹۲ قانون کار' },
  { value: 'استقرار یکپارچه ISO 45001 و دستورالعمل رسمی COHRA / JHA' }
];

export const COMPANY_DESCRIPTION_PRESETS: PresetOptionItem[] = [
  { value: 'مجتمع پتروشیمی شامل واحدهای الفین، آروماتیک، پلیمریزاسیون و یوتیلیتی' },
  { value: 'پالایشگاه نفت و گاز با واحدهای تقطیر، کراکینگ، گوگردزدایی و مخازن' },
  { value: 'مجتمع صنعتی و تولیدی با خطوط فرآیندی، کارگاه‌های تعمیراتی و انبار مواد' }
];

export const toLines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

export const fromLines = (arr?: string[]): string => (Array.isArray(arr) ? arr.join('\n') : '');

// =========================================================================
// ComboSelectInput: Select from List OR Type Custom Value (Portal-Safe Dropdown)
// =========================================================================
export interface ComboSelectInputProps {
  value: string;
  onChange: (val: string) => void;
  options: PresetOptionItem[];
  currentCategory?: FiveHazardCategory;
  placeholder?: string;
  dir?: 'rtl' | 'ltr';
  inputClassName?: string;
  required?: boolean;
  onSelectOption?: (option: PresetOptionItem) => void;
  compact?: boolean;
}

export const ComboSelectInput: React.FC<ComboSelectInputProps> = ({
  value,
  onChange,
  options,
  currentCategory,
  placeholder,
  dir = 'rtl',
  inputClassName = '',
  required = false,
  onSelectOption,
  compact = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [hasTyped, setHasTyped] = useState(false);
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = spaceBelow < 230 && spaceAbove > spaceBelow;
    const width = Math.max(rect.width, 220);
    // Keep within horizontal viewport bounds
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setDropdownRect({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left,
      width,
      openUp
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false);
        setHasTyped(false);
      }
    };

    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  const sortedOptions = useMemo(() => {
    const ordered = currentCategory
      ? [
          ...options.filter((o) => o.category === currentCategory),
          ...options.filter((o) => o.category !== currentCategory)
        ]
      : options;

    if (!hasTyped || !value.trim()) return ordered;
    const q = value.trim().toLowerCase();
    const filtered = ordered.filter(
      (o) => o.value.toLowerCase().includes(q) || (o.hint || '').toLowerCase().includes(q)
    );
    return filtered.length > 0 ? filtered : ordered;
  }, [options, currentCategory, value, hasTyped]);

  const dropdownContent =
    isOpen && dropdownRect ? (
      <div
        ref={dropdownRef}
        dir="rtl"
        style={{
          position: 'fixed',
          left: dropdownRect.left,
          width: dropdownRect.width,
          top: dropdownRect.openUp ? undefined : dropdownRect.top,
          bottom: dropdownRect.openUp ? window.innerHeight - dropdownRect.top : undefined
        }}
        className="bg-white border border-slate-300 rounded-xl shadow-2xl z-[120] max-h-56 overflow-y-auto p-1 space-y-0.5 text-right"
      >
        <div className="px-2 py-1 text-[10px] font-bold text-slate-400 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
          <span>انتخاب از لیست آماده (یا تایپ مستقیم)</span>
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              setHasTyped(false);
            }}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            بستن
          </button>
        </div>

        {sortedOptions.length === 0 ? (
          <div className="px-2.5 py-2 text-[11px] text-slate-400 text-center">
            موردی در لیست نیست — متن دلخواه را مستقیماً تایپ کنید.
          </div>
        ) : (
          sortedOptions.map((opt) => {
            const isMatchCat = Boolean(currentCategory && opt.category === currentCategory);
            const isSelected = value.trim() === opt.value.trim();
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  onSelectOption?.(opt);
                  setIsOpen(false);
                  setHasTyped(false);
                }}
                className={`w-full text-right px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 transition cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-50 text-indigo-900 font-black'
                    : 'hover:bg-slate-100 text-slate-800 font-medium'
                }`}
              >
                <span className="truncate">{opt.value}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {opt.hint && (
                    <span className="text-[9px] text-slate-400 font-mono">{opt.hint}</span>
                  )}
                  {isMatchCat && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold">
                      پیشنهادی
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    ) : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-stretch">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            required={required}
            value={value}
            onChange={(e) => {
              setHasTyped(true);
              onChange(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onFocus={() => {
              setHasTyped(false);
              setIsOpen(true);
            }}
            placeholder={placeholder}
            dir={dir}
            className={`w-full bg-white border border-slate-300 rounded-r-xl rounded-l-none text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 ${
              compact ? 'px-2 py-1.5 text-xs' : 'p-2.5 text-xs'
            } ${value ? 'pl-6' : ''} ${inputClassName}`}
          />
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setHasTyped(false);
                setIsOpen(true);
              }}
              className="absolute left-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="پاک کردن متن برای انتخاب مورد جدید"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setHasTyped(false);
            setIsOpen((prev) => !prev);
          }}
          className={`${
            compact ? 'px-2' : 'px-2.5'
          } bg-slate-100 hover:bg-slate-200 border border-r-0 border-slate-300 rounded-l-xl text-slate-600 flex items-center justify-center transition cursor-pointer shrink-0`}
          title="انتخاب از لیست آماده (یا تایپ مقدار جدید)"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {dropdownContent &&
        (typeof document !== 'undefined'
          ? createPortal(dropdownContent, document.body)
          : dropdownContent)}
    </div>
  );
};

// =========================================================================
// MultiPresetTextarea: Select Multiple Presets OR Type Free Multi-line Text
// =========================================================================
export interface MultiPresetTextareaProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: PresetOptionItem[];
  currentCategory?: FiveHazardCategory;
  rows?: number;
  placeholder?: string;
  hideCategoryFilter?: boolean;
  textareaClassName?: string;
}

export const MultiPresetTextarea: React.FC<MultiPresetTextareaProps> = ({
  label,
  value,
  onChange,
  options,
  currentCategory,
  rows = 3,
  placeholder,
  hideCategoryFilter = false,
  textareaClassName = ''
}) => {
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [onlyCurrentCat, setOnlyCurrentCat] = useState(Boolean(currentCategory));

  const selectedLines = useMemo(() => toLines(value), [value]);

  const displayedOptions = useMemo(() => {
    const base =
      onlyCurrentCat && currentCategory
        ? options.filter((o) => !o.category || o.category === currentCategory)
        : currentCategory
        ? [
            ...options.filter((o) => o.category === currentCategory),
            ...options.filter((o) => o.category !== currentCategory)
          ]
        : options;

    const listToShow = base.length > 0 ? base : options;
    if (!pickerSearch.trim()) return listToShow;
    const q = pickerSearch.trim().toLowerCase();
    return listToShow.filter(
      (o) => o.value.toLowerCase().includes(q) || (o.hint || '').toLowerCase().includes(q)
    );
  }, [options, onlyCurrentCat, currentCategory, pickerSearch]);

  const toggleOption = (optionText: string) => {
    const exists = selectedLines.includes(optionText);
    const nextLines = exists
      ? selectedLines.filter((l) => l !== optionText)
      : [...selectedLines, optionText];
    onChange(nextLines.join('\n'));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="font-bold text-slate-700">{label}</label>
        <button
          type="button"
          onClick={() => setIsPickerOpen((prev) => !prev)}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer shrink-0 ${
            isPickerOpen
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white hover:bg-indigo-50 text-indigo-700 border-indigo-200'
          }`}
        >
          <ListChecks className="w-3 h-3" />
          <span>انتخاب از لیست آماده</span>
          <ChevronDown className={`w-3 h-3 transition-transform ${isPickerOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {isPickerOpen && (
        <div className="p-2.5 rounded-xl bg-white border border-indigo-200 shadow-sm space-y-2 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3 h-3 text-slate-400 absolute right-2.5 top-2" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="جستجو در گزینه‌های آماده..."
                className="w-full pr-7 pl-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
              />
            </div>
            {!hideCategoryFilter && currentCategory && (
              <button
                type="button"
                onClick={() => setOnlyCurrentCat((prev) => !prev)}
                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
              >
                {onlyCurrentCat ? 'نمایش همه دسته‌ها' : 'فقط همین دسته'}
              </button>
            )}
          </div>

          <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
            {displayedOptions.length === 0 ? (
              <div className="text-[11px] text-slate-400 py-2 text-center">
                موردی یافت نشد — می‌توانید متن دلخواه خود را مستقیماً در کادر زیر تایپ کنید.
              </div>
            ) : (
              displayedOptions.map((opt) => {
                const isAdded = selectedLines.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleOption(opt.value)}
                    className={`w-full text-right px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 transition cursor-pointer ${
                      isAdded
                        ? 'bg-emerald-50 text-emerald-900 border border-emerald-200 font-bold'
                        : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="leading-snug">{opt.value}</span>
                      {opt.hint && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-600 font-bold shrink-0">
                          {opt.hint}
                        </span>
                      )}
                    </div>
                    {isAdded ? (
                      <span className="flex items-center gap-0.5 text-[10px] text-emerald-700 shrink-0 font-bold">
                        <Check className="w-3 h-3" />
                        افزوده‌شد
                      </span>
                    ) : (
                      <span className="text-[10px] text-indigo-600 shrink-0 font-bold">+ افزودن</span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      <textarea
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-800 leading-relaxed focus:outline-hidden focus:ring-2 focus:ring-indigo-500 ${textareaClassName}`}
      />
    </div>
  );
};
