import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import { AssessmentRecord } from '../types';
import {
  Badge,
  FieldGroup,
  MethodInfoBar,
  MethodTabs,
  ModuleHeader,
  type MethodTabItem,
} from './module';

interface ComprehensiveHubProps {
  initialSubMethod?: string;
  onSaveRecord: (record: Omit<AssessmentRecord, 'id' | 'createdAt'>) => void;
  onOpenAICopilot: (prefill: any) => void;
  onOpenBookSource?: (chapter: number, section: string) => void;
}

type ComprehensiveTabId = 'alarp' | 'bowtie' | 'tv_ohra' | 'hra_iogp' | 'ioh' | 'hia';
type IntroTabId = Exclude<ComprehensiveTabId, 'alarp'>;

interface BookSectionItem {
  title: string;
  pageLabel: string;
}

interface BookTableOrFormulaItem {
  name: string;
  pageLabel: string;
}

interface MethodChapterOverview {
  id: IntroTabId;
  chapterNumber: number;
  chapterTitle: string;
  pageRangeLabel: string;
  summaryLine: string;
  sections: ReadonlyArray<BookSectionItem>;
  tables: ReadonlyArray<BookTableOrFormulaItem>;
  formulas: ReadonlyArray<BookTableOrFormulaItem>;
  exampleRef: {
    label: string;
    chapter: number;
    section: string;
    locationText: string;
  };
}

const COMPREHENSIVE_TABS: ReadonlyArray<MethodTabItem<ComprehensiveTabId>> = [
  {
    id: 'alarp',
    name: '۱. ALARP و سلسله‌مراتب کنترل',
    chip: 'فصل ۱ · ص ۳۹–۴۲',
    panelId: 'panel-comp-alarp',
  },
  {
    id: 'bowtie',
    name: '۲. روش پاپیونی (به‌زودی)',
    chip: 'فصل ۱۱ · ص ۲۶۹–۲۸۹',
    panelId: 'panel-comp-bowtie',
  },
  {
    id: 'tv_ohra',
    name: '۳. سه‌مؤلفه‌ای TV-OHRA (به‌زودی)',
    chip: 'فصل ۱۲ · ص ۲۹۳–۳۱۲',
    panelId: 'panel-comp-tv_ohra',
  },
  {
    id: 'hra_iogp',
    name: '۴. HRA-IOGP (به‌زودی)',
    chip: 'فصل ۱۳ · ص ۳۱۷–۳۳۲',
    panelId: 'panel-comp-hra_iogp',
  },
  {
    id: 'ioh',
    name: '۵. بهداشت ذاتی IOH (به‌زودی)',
    chip: 'فصل ۱۵ · ص ۳۵۳–۳۷۹',
    panelId: 'panel-comp-ioh',
  },
  {
    id: 'hia',
    name: '۶. پیوست سلامت HIA (به‌زودی)',
    chip: 'فصل ۱۶ · ص ۳۸۳–۴۱۸',
    panelId: 'panel-comp-hia',
  },
];

// Tab 1 verbatim data from Chapter 1, Section 1-7-5-1 (book pages 39–42)
const CONTROL_HIERARCHY_LEVELS: ReadonlyArray<{
  rank: string;
  title: string;
}> = [
  { rank: '۱', title: 'حذف' },
  { rank: '۲', title: 'جایگزینی' },
  { rank: '۳', title: 'اصلاح فرایند یا منبع' },
  { rank: '۴', title: 'خودکارسازی' },
  { rank: '۵', title: 'راهکارهای مهندسی مانند تهویه و جداسازی' },
  { rank: '۶', title: 'مدیریتی' },
  { rank: '۷', title: 'تجهیزات حفاظت فردی (PPE)' },
];

const ALARP_ASSURANCE_METHODS: ReadonlyArray<{
  letter: string;
  title: string;
  summary: string;
}> = [
  {
    letter: 'الف',
    title: 'چالش لایه‌ای',
    summary:
      'مرور طبقه‌بندی‌شده راهکارهای کنترلی مطابق سلسله‌مراتب کنترل توسط گروه متخصصان و ذی‌نفعان، از بالاترین طبقه به پایین، تا دستیابی به گزینه بهینه با لحاظ عمر تأسیسات، سودآوری، محدودیت‌های فنی و تغییرات فرایند.',
  },
  {
    letter: 'ب',
    title: 'الگوهای پذیرفته‌شده',
    summary:
      'استفاده از روش‌های مهندسی و مدیریتی دارای تجربه موفق عملیاتی که از طریق انتشارات انجمن‌های صنعتی یا همکاران در عملیات مشابه به دست می‌آید.',
  },
  {
    letter: 'ج',
    title: 'نظام‌نامه‌ها و استانداردها',
    summary:
      'به‌کارگیری راه‌حل‌های مبتنی بر درس‌های آموخته‌شده سالیان گذشته برای خطرها و وضعیت‌های شناخته‌شده (شامل اقدامات پیشگیرانه و کاهش پیامد)، با توجه به اینکه فاقد عنصر بهبود مستمر هستند.',
  },
  {
    letter: 'د',
    title: 'قضاوت مهندسی',
    summary:
      'به‌کارگیری اصول و روش‌های مهندسی و علمی برای کنار گذاشتن گزینه‌های کنترلی نامناسب و نامعملی که معمولاً دستیابی به راه‌حل را در زمان کوتاه‌تری میسر می‌سازد.',
  },
  {
    letter: 'هـ',
    title: 'مشاوره با ذی‌نفعان ریسک',
    summary:
      'گفت‌وگو و اخذ نظر از کارکنان در معرض مواجهه، کارکنان ایمنی و بهداشت حرفه‌ای، سرپرستان، مدیران و قانون‌گذاران به‌عنوان بخشی از قضاوت درباره گزینه‌های کنترلی ALARP.',
  },
  {
    letter: 'و',
    title: 'ارزیابی کمی ریسک (QRA)',
    summary:
      'استفاده از روش‌های ارزیابی کمی ریسک که در ایمنی و بهداشت محیط کار کاربرد دارند برای بررسی ALARP بودن گزینه‌های کنترلی.',
  },
  {
    letter: 'ز',
    title: 'تحلیل هزینه-فایده (CBA)',
    summary:
      'ابزار ریاضی برای ایجاد توازن بین هزینه‌ها و بهبود وضعیت حاصل از اجرای گزینه‌های کنترلی.',
  },
];

const CONTROL_EFFECTIVENESS_QUESTIONS: ReadonlyArray<string> = [
  'چه استانداردی برای تعیین سطح و ماهیت اقدام کنترلی وجود دارد؟',
  'آیا اقداماتی کنترلی برای فرایندها، وظایف و نواحی دارای سطوح مواجهه بالا وجود دارد؟ آیا این اقدامات کنترلی به درستی اجرا و نگهداری شده‌اند؟',
  'آیا با وجود عملکرد مؤثر اقدامات کنترلی، سطح مواجهه با خطر همچنان بالا است؟',
  'آیا فعالیت‌های شغلی و اقدامات کنترلی استفاده شده با شیوه‌نامه‌ها و راهنماهای محیط کار متفاوت است؟',
  'آیا اقدامات کنترلی بخشی از برنامه پویای تعمیر و نگهداری است؟',
  'آیا ارزیابی منظم اثربخشی کنترل‌ها انجام می‌شود؟',
];

const INTERNAL_ALARP_MAPPING_ROWS: ReadonlyArray<{
  appStatus: string;
  bookLevel: string;
  note: string;
}> = [
  {
    appStatus: 'پذیرفتنی',
    bookLevel: 'قابل پذیرش',
    note: 'معادل‌سازی داخلی وضعیت پایگاه‌داده سامانه با سطح اول کتاب (فصل ۱، ص ۳۹)',
  },
  {
    appStatus: 'قابل تحمل',
    bookLevel: 'قابل پذیرش',
    note: 'معادل‌سازی داخلی وضعیت پایگاه‌داده سامانه با سطح «قابل پذیرش» کتاب',
  },
  {
    appStatus: 'محدوده ALARP',
    bookLevel: 'ALARP',
    note: 'معادل حد «منطقاً عملیاتی» (بخش ۲-۵-۷-۱، ص ۴۰)',
  },
  {
    appStatus: 'غیرقابل تحمل',
    bookLevel: 'غیرقابل پذیرش',
    note: 'معادل ریسک با اولویت اقدام کنترلی / فراتر از حدود مجاز قانونی (ص ۳۹)',
  },
];

// Tabs 2–6 verbatim outlines extracted from book_structured_v2.json (Chapters 11, 12, 13, 15, 16)
const METHOD_CHAPTER_OVERVIEWS: Record<IntroTabId, MethodChapterOverview> = {
  bowtie: {
    id: 'bowtie',
    chapterNumber: 11,
    chapterTitle: 'فصل یازدهم: ارزیابی ریسک بهداشت حرفه‌ای به روش پاپیونی',
    pageRangeLabel: 'ص ۲۶۹ تا ۲۸۹',
    summaryLine:
      'ساختار کلی و مراحل ارزیابی ریسک بهداشت حرفه‌ای به روش پاپیونی شامل واژگان پایه، شناسایی خطرات و مشخصات آن‌ها، برآورد احتمال و اثر، ماتریس ریسک ذاتی و باقی‌مانده و تعیین اقدامات کنترلی.',
    sections: [
      { title: '۱-۱۱- مقدمه', pageLabel: 'ص ۲۶۹' },
      { title: '۲-۱۱- واژگان، ساختار و مراحل انجام ارزیابی ریسک به روش پاپیونی', pageLabel: 'ص ۲۷۰' },
      { title: '۳-۱۱- ارزیابی ریسک بهداشتی به روش پاپیونی', pageLabel: 'ص ۲۷۳' },
      { title: '۱-۳-۱۱- مراحل ارزیابی ریسک بهداشتی به روش پاپیونی', pageLabel: 'ص ۲۷۳' },
      { title: '۱-۱-۳-۱۱- شناسایی خطرات بهداشت حرفه‌ای و تعیین مشخصات آن‌ها', pageLabel: 'ص ۲۷۳' },
      { title: '۲-۱-۳-۱۱- برآورد سطح ریسک‌های بهداشت حرفه‌ای', pageLabel: 'ص ۲۷۴' },
      { title: '۳-۱-۳-۱۱- تعیین سطح ریسک‌های بهداشت حرفه‌ای', pageLabel: 'ص ۲۷۸' },
      { title: '۴-۱-۳-۱۱- تعیین اقدامات کنترلی', pageLabel: 'ص ۲۷۹' },
    ],
    tables: [
      { name: 'جدول ۱۱-۱- تعاریف واژگان مورد استفاده در شکل ۱۱-۱', pageLabel: 'ص ۲۷۰' },
      { name: 'جدول ۱۱-۲- مراحل انجام ارزیابی ریسک به روش پاپیونی', pageLabel: 'ص ۲۷۱' },
      { name: 'جدول ۱۱-۳- کاربرگ اصلی روش ارزیابی ریسک بهداشتی به روش پاپیونی', pageLabel: 'ص ۲۷۳' },
      { name: 'جدول ۱۱-۴- نحوه برآورد کمی و کیفی احتمال مواجهه در روش پاپیونی', pageLabel: 'ص ۲۷۵' },
      { name: 'جدول ۱۱-۵- نحوه برآورد میزان اثر مواجهه در روش پاپیونی', pageLabel: 'ص ۲۷۷' },
      { name: 'جدول ۱۱-۶- ماتریس ارزشیابی سطح ریسک‌های ذاتی و باقی‌مانده بهداشت حرفه‌ای', pageLabel: 'ص ۲۷۹' },
      { name: 'جدول ۱۱-۷- برخی از اقدامات پیشنهادی متناظر با سطح ریسک بهداشتی', pageLabel: 'ص ۲۷۹' },
      { name: 'جدول ۱۱-۸- مثال کاربردی انجام ارزیابی ریسک بهداشت حرفه‌ای به روش پاپیونی', pageLabel: 'ص ۲۸۱' },
    ],
    formulas: [],
    exampleRef: {
      label: 'جدول ۱۱-۸ — مثال کاربردی انجام ارزیابی ریسک بهداشت حرفه‌ای به روش پاپیونی',
      chapter: 11,
      section: '۳-۱۱',
      locationText: 'فصل ۱۱، بخش ۱-۳-۱۱، جدول ۱۱-۸، صفحه ۲۸۱ کتاب مرجع',
    },
  },

  tv_ohra: {
    id: 'tv_ohra',
    chapterNumber: 12,
    chapterTitle: 'فصل دوازدهم: روش ارزیابی ریسک بهداشت حرفه‌ای سه مؤلفه‌ای (TV-OHRA)',
    pageRangeLabel: 'ص ۲۹۳ تا ۳۱۲',
    summaryLine:
      'روش سه‌مؤلفه‌ای ارزش‌گذاری احتمال (P)، شدت یا پیامد (C) و مواجهه (E) جهت محاسبه امتیاز و سطح ریسک‌های بهداشتی در سطوح و اولویت‌های کنترلی.',
    sections: [
      { title: '۱-۱۲- مقدمه', pageLabel: 'ص ۲۹۳' },
      { title: '۲-۱۲- شناسایی خطرهای بهداشتی', pageLabel: 'ص ۲۹۴' },
      { title: '۳-۱۲- ارزش‌گذاری مؤلفه‌های خطر', pageLabel: 'ص ۲۹۸' },
      { title: '۴-۱۲- تعیین سطح ریسک', pageLabel: 'ص ۳۰۴' },
      { title: '۵-۱۲- مثال کاربردی انجام ارزیابی ریسک بهداشت حرفه‌ای به روش سه مؤلفه‌ای', pageLabel: 'ص ۳۰۵' },
    ],
    tables: [
      { name: 'جدول ۱۲-۱- راهنمای شناسایی خطرات بهداشتی و جنبه‌های مرتبط به روش TV-OHRA', pageLabel: 'ص ۲۹۵' },
      { name: 'جدول ۱۲-۲- جدول ارزش‌گذاری احتمال بر اساس تجربیات گذشته و کنترل‌های موجود', pageLabel: 'ص ۲۹۸' },
      { name: 'جدول ۱۲-۳- جدول ارزش‌گذاری شدت یا پیامد (C)', pageLabel: 'ص ۲۹۹' },
      { name: 'جدول ۱۲-۴- جدول ارزش‌گذاری مواجهه (E)', pageLabel: 'ص ۳۰۰' },
      { name: 'جدول ۱۲-۵- جدول سطح‌بندی ریسک‌های بهداشتی به روش سه مؤلفه‌ای', pageLabel: 'ص ۳۰۴' },
      { name: 'جدول ۱۲-۶- نمونه ارزیابی ریسک خطرات بهداشتی به روش TV-OHRA', pageLabel: 'ص ۳۰۶' },
    ],
    formulas: [
      { name: 'عبارت محاسبه متنی: عدد ریسک (RS) = احتمال (P) × پیامد/شدت (C) × مواجهه (E)', pageLabel: 'ص ۳۰۴' },
    ],
    exampleRef: {
      label: 'بخش ۵-۱۲ و جدول ۱۲-۶ — نمونه ارزیابی ریسک خطرات بهداشتی به روش TV-OHRA',
      chapter: 12,
      section: '۵-۱۲',
      locationText: 'فصل ۱۲، بخش ۵-۱۲ (ص ۳۰۵) و جدول ۱۲-۶ (ص ۳۰۶) کتاب مرجع',
    },
  },

  hra_iogp: {
    id: 'hra_iogp',
    chapterNumber: 13,
    chapterTitle:
      'فصل سیزدهم: ارزیابی ریسک جامع خطرهای بهداشت حرفه‌ای به روش انجمن تولیدکنندگان نفت و گاز (HRA-IOGP)',
    pageRangeLabel: 'ص ۳۱۷ تا ۳۳۲',
    summaryLine:
      'چارچوب جامع طرح‌ریزی HRA، شناسایی خطرهای بهداشتی و پیامدهای حاد و مزمن، برآورد سطح خطر، بررسی کفایت کنترل‌ها با نمودار کنترل، مستندسازی و ممیزی.',
    sections: [
      { title: '۱-۱۳- مقدمه', pageLabel: 'ص ۳۱۷' },
      { title: '۲-۱۳- طرح‌ریزی انجام HRA در محیط کار', pageLabel: 'ص ۳۱۸' },
      { title: '۳-۱۳- شناسایی خطرهای بهداشتی و پیامدهای حاد و مزمن آن‌ها', pageLabel: 'ص ۳۱۹' },
      { title: '۴-۱۳- برآورد و ارزشیابی سطح خطر', pageLabel: 'ص ۳۱۹' },
      { title: '۵-۱۳- تعیین راهکارهای کنترلی و بازیابی', pageLabel: 'ص ۳۲۷' },
      { title: '۶-۱۳- بررسی کفایت و اثربخشی کنترل‌های موجود (و ۱-۶-۱۳- نمودار کنترل)', pageLabel: 'ص ۳۲۷' },
      { title: '۷-۱۳- مستندسازی HRA', pageLabel: 'ص ۳۳۲' },
      { title: '۸-۱۳- ممیزی و بازنگری', pageLabel: 'ص ۳۳۲' },
    ],
    tables: [
      { name: 'جدول ۱۳-۱- نمونه‌ای از شناسایی و ارزیابی خطرات بهداشتی با روش HRA-IOGP', pageLabel: 'ص ۳۲۳' },
      { name: 'جدول ۱۳-۲- تعیین درجه خطر جهت بررسی کفایت اقدامات کنترلی در نمودار کنترل', pageLabel: 'ص ۳۲۸' },
      { name: 'جدول ۱۳-۳- تعیین درجه مواجهه جهت بررسی کفایت اقدامات کنترلی در نمودار کنترل', pageLabel: 'ص ۳۲۹' },
      { name: 'جدول ۱۳-۴- ترکیب درجه خطر و درجه مواجهه در نمودار کنترل ارزیابی اقدامات کنترلی', pageLabel: 'ص ۳۳۰' },
      { name: 'جدول ۱۳-۵- اقدامات توصیه‌شده برای هر یک از اولویت‌ها در نمودار کنترل', pageLabel: 'ص ۳۳۱' },
    ],
    formulas: [],
    exampleRef: {
      label: 'جدول ۱۳-۱ — نمونه‌ای از شناسایی و ارزیابی خطرات بهداشتی با روش HRA-IOGP',
      chapter: 13,
      section: '۴-۱۳',
      locationText: 'فصل ۱۳، جدول ۱۳-۱، صفحه ۳۲۳ کتاب مرجع (به‌همراه جداول راهنمای درجه خطر در پیوست ۲ ص ۴۱۸)',
    },
  },

  ioh: {
    id: 'ioh',
    chapterNumber: 15,
    chapterTitle: 'فصل پانزدهم: روش‌های ارزیابی ریسک بهداشت حرفه‌ای ذاتی (IOH)',
    pageRangeLabel: 'ص ۳۵۳ تا ۳۷۹',
    summaryLine:
      'ارزیابی ریسک بهداشت حرفه‌ای ذاتی در مراحل تحقیق و توسعه و طراحی فرایند از طریق شاخص‌های خطر فیزیکی-فرایند (IPPH) و بهداشتی (IHH)، شاخص نسبت خطر (HQI) و شاخص OHI برای مواجهه استنشاقی و پوستی.',
    sections: [
      { title: '۱-۱۵- مقدمه (سطوح سه‌گانه: ۱-۱-۱۵ خطر بهداشتی ذاتی، ۲-۱-۱۵ نشتی ذاتی، ۳-۱-۱۵ مواجهه ذاتی)', pageLabel: 'ص ۳۵۳' },
      { title: '۲-۱۵- تاریخچه', pageLabel: 'ص ۳۵۵' },
      { title: '۳-۱۵- روش‌های ارزیابی IOH (۱-۳-۱۵ مرحله R&D و ۱-۱-۳-۱۵ روش IOHI)', pageLabel: 'ص ۳۵۶–۳۵۹' },
      { title: '۴-۱۵- مطالعه موردی روش‌های سنتز متیل متاآکریلات', pageLabel: 'ص ۳۶۸' },
      { title: '۵-۱۵- ارزیابی غلظت ماده شیمیایی هوابرد', pageLabel: 'ص ۳۷۲' },
      { title: '۶-۱۵- تدوین شاخص OHI (بخش‌های ۱-۶-۱۵ تا ۴-۶-۱۵)', pageLabel: 'ص ۳۷۴–۳۷۸' },
    ],
    tables: [
      { name: 'جدول ۱۵-۱- تفاوت بهداشت حرفه‌ای، ایمنی کار و ایمنی فرایند در عملکرد ذاتی', pageLabel: 'ص ۳۵۵' },
      { name: 'جدول ۱۵-۲- روش‌های ارزیابی IOH به تفکیک مراحل یک فرایند', pageLabel: 'ص ۳۵۷' },
      { name: 'جدول ۱۵-۳- تعیین فاکتورهای جریمه (PF) برای برآورد شاخص IPPH', pageLabel: 'ص ۳۶۳' },
      { name: 'جدول ۱۵-۴- تعیین فاکتورهای جریمه (PF) برای برآورد شاخص IHH', pageLabel: 'ص ۳۶۶' },
      { name: 'جدول ۱۵-۵- ماتریس ریسک برای مواجهه پوستی', pageLabel: 'ص ۳۷۸' },
      { name: 'جدول ۱۵-۶- احتمال و تعداد مواجهه پوستی', pageLabel: 'ص ۳۷۸' },
    ],
    formulas: [
      { name: 'رابطه ۱۵-۱ — شاخص خطرهای فیزیکی و فرایندی (IPPH)', pageLabel: 'ص ۳۶۱' },
      { name: 'رابطه ۱۵-۲ — شاخص خطرهای بهداشتی (IHH)', pageLabel: 'ص ۳۶۵' },
      { name: 'رابطه‌های ۱۵-۳ تا ۱۵-۶ — غلظت هوابرد (C)، دبی (Q) و شاخص‌های HQI / HQImix', pageLabel: 'بخش ۵-۱۵ (ص ۳۷۲)' },
      { name: 'رابطه‌های ۱۵-۷ تا ۱۵-۱۳ — شاخص‌های غیرسرطان‌زایی، سرطان‌زایی، استنشاقی حاد و مواجهه پوستی (Md / CDEL)', pageLabel: 'بخش ۶-۱۵ (ص ۳۷۴–۳۷۸)' },
    ],
    exampleRef: {
      label: 'بخش ۴-۱۵ — مطالعه موردی روش‌های سنتز متیل متاآکریلات',
      chapter: 15,
      section: '۴-۱۵',
      locationText: 'فصل ۱۵، بخش ۴-۱۵، شروع از صفحه ۳۶۸ کتاب مرجع',
    },
  },

  hia: {
    id: 'hia',
    chapterNumber: 16,
    chapterTitle:
      'فصل شانزدهم: ارزیابی اثرات سلامتی (پیوست سلامت) پروژه‌های کلان توسعه و ارتباط آن با ارزیابی ریسک بهداشتی',
    pageRangeLabel: 'ص ۳۸۳ تا ۴۱۸',
    summaryLine:
      'تعاریف، ابزارهای تصمیم‌گیری مدیریت سلامت، جایگاه HRA در پیوست سلامت، مراحل ارزیابی ریسک به روش HRA-EPA، تقسیم‌بندی مطالعات، الزامات ایران و چارچوب گزارش اجمالی و تفصیلی.',
    sections: [
      { title: '۱-۱۶- مقدمه و ۲-۱۶- تعاریف و مفاهیم پیوست سلامت', pageLabel: 'ص ۳۸۳–۳۸۴' },
      { title: '۳-۱۶- ابزارهای تصمیم‌گیری مدیریت سلامت (HHRA، OHRA، اپیدمیولوژیک، HIA، EHRA)', pageLabel: 'ص ۳۸۵' },
      { title: '۴-۱۶- نقش و جایگاه ارزیابی ریسک‌های بهداشتی در پیوست سلامت', pageLabel: 'ص ۳۸۸' },
      { title: '۵-۱۶- مراحل انجام ارزیابی ریسک بهداشتی در پیوست سلامت (گام‌های ۱-۵-۱۶ تا ۵-۵-۱۶)', pageLabel: 'ص ۳۹۱' },
      { title: '۶-۱۶ تا ۱۱-۱۶- ضرورت، اهداف، تجربیات جهان، قوانین بالادستی، طرح‌های مشمول و تقسیم‌بندی مطالعات', pageLabel: 'ص ۳۹۷–۴۰۳' },
      { title: '۱۲-۱۶ تا ۱۶-۱۶- افراد صاحب صلاحیت، ضمانت اجرایی، الزامات در ایران، چارچوب گزارش و آینده مطالعات', pageLabel: 'ص ۴۰۴–۴۱۲' },
    ],
    tables: [
      { name: 'جدول ۱۶-۱ و جدول ۱۶-۲- طبقه‌بندی پیامدهای بهداشتی و هزینه‌های درمانی تأثیرگذار بر جوامع', pageLabel: 'ص ۳۹۱–۳۹۲' },
      { name: 'جدول ۱۶-۳- طبقه‌بندی احتمال در روش HRA-EPA', pageLabel: 'ص ۳۹۳' },
      { name: 'جدول ۱۶-۴، ۱۶-۵ و ۱۶-۶- ماتریس‌های نیمه‌کمی و کیفی ارزیابی ریسک بهداشتی در HRA-EPA', pageLabel: 'ص ۳۹۴' },
      { name: 'جدول ۱۶-۷ و ۱۶-۸- معیار مدیریت ریسک و ارزیابی سطح اطمینان در HRA-EPA', pageLabel: 'ص ۳۹۵–۳۹۶' },
      { name: 'جدول ۱۶-۹- عوامل ریسک در مثال احداث بزرگراه', pageLabel: 'ص ۳۹۷' },
      { name: 'جدول ۱۶-۱۰- تقسیم‌بندی مطالعات پیوست سلامت از نظر عمق مطالعه', pageLabel: 'ص ۴۰۳' },
    ],
    formulas: [],
    exampleRef: {
      label: 'بخش ۵-۱۶ و جدول ۱۶-۹ — مثال ساخت یک بزرگراه اصلی',
      chapter: 16,
      section: '۵-۱۶',
      locationText: 'فصل ۱۶، بخش ۵-۱۶ (مثال بزرگراه) و جدول ۱۶-۹، صفحه ۳۹۷ کتاب مرجع',
    },
  },
};

function resolveInitialTab(initialSubMethod?: string): ComprehensiveTabId {
  if (!initialSubMethod) return 'alarp';
  const normalized = initialSubMethod.toLowerCase();
  if (normalized.includes('bow') || normalized.includes('پاپیونی')) return 'bowtie';
  if (normalized.includes('tv') || normalized.includes('سه')) return 'tv_ohra';
  if (normalized.includes('iogp')) return 'hra_iogp';
  if (normalized.includes('ioh') || normalized.includes('ذاتی')) return 'ioh';
  if (normalized.includes('hia') || normalized.includes('پیوست')) return 'hia';
  return 'alarp';
}

export const ComprehensiveHub: React.FC<ComprehensiveHubProps> = ({
  initialSubMethod,
  onOpenBookSource,
}) => {
  const [activeTab, setActiveTab] = useState<ComprehensiveTabId>(() =>
    resolveInitialTab(initialSubMethod)
  );
  const [openedExampleTab, setOpenedExampleTab] = useState<IntroTabId | null>(null);

  const activeOverview = activeTab !== 'alarp' ? METHOD_CHAPTER_OVERVIEWS[activeTab] : null;

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right text-xs">
      <ModuleHeader
        title="طبقه‌بندی ریسک، ALARP و معرفی روش‌های ارزیابی جامع و تلفیقی"
        subtitle="مستند به فصل اول (بخش ۱.۷.۵.۱، ص ۳۹–۴۲) و معرفی فصول ۱۱، ۱۲، ۱۳، ۱۵ و ۱۶ کتاب مرجع"
        icon={<Layers className="w-6 h-6" />}
        actions={
          onOpenBookSource ? (
            <button
              type="button"
              onClick={() =>
                onOpenBookSource(
                  activeOverview ? activeOverview.chapterNumber : 1,
                  activeOverview ? activeOverview.sections[0]?.title ?? '' : '۵-۷-۱'
                )
              }
              className="flex items-center gap-2 px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-amber-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
            >
              <BookOpen className="w-4 h-4 text-amber-600" />
              <span>مشاهده فصل {activeOverview ? activeOverview.chapterNumber : '۱'} کتاب</span>
            </button>
          ) : undefined
        }
      />

      <MethodTabs
        tabs={COMPREHENSIVE_TABS}
        activeId={activeTab}
        onChange={(id) => {
          setActiveTab(id);
          setOpenedExampleTab(null);
        }}
        ariaLabel="بخش‌های طبقه‌بندی ALARP و روش‌های ارزیابی جامع"
        idPrefix="comp-tab"
      />

      {/* ===================================================================== */}
      {/* TAB 1: ALARP CLASSIFICATION & CONTROL HIERARCHY (CH 1, PP. 39-42)     */}
      {/* ===================================================================== */}
      {activeTab === 'alarp' && (
        <div
          role="tabpanel"
          id="panel-comp-alarp"
          aria-labelledby="comp-tab-alarp"
          className="space-y-6"
        >
          <MethodInfoBar
            summaryLine1="طبقه‌بندی ریسک‌های بهداشت حرفه‌ای در سه سطح (قابل پذیرش، ALARP و غیرقابل پذیرش)، سلسله‌مراتب ۷گانه کنترل (HOC)، شیوه‌های ۷گانه اطمینان از ALARP و ارزیابی اثربخشی راهکارهای کنترلی."
            summaryLine2="در کتاب برای سطح «قابل پذیرش» تنها عنوان سطح ذکر شده و هیچ توصیه‌ای خارج از متن کتاب اضافه نشده است."
            sourceText="فصل ۱ · بخش ۱.۷.۵.۱ (مدیریت ریسک‌های بهداشت حرفه‌ای و زیربخش‌های ۱-۵-۷-۱ تا ۳-۵-۷-۱) · ص ۳۹ تا ۴۲"
            onOpenSource={onOpenBookSource ? () => onOpenBookSource(1, '۵-۷-۱') : undefined}
          />

          {/* 3 BOOK RISK & ALARP CARDS */}
          <FieldGroup
            title="طبقه‌بندی ریسک و ALARP (سه سطح کتاب)"
            subtitle="هر کارت تنها متن مستند کتاب برای همان سطح را نشان می‌دهد (نه فقط کد رنگی)."
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* LEVEL 1: قابل پذیرش — NO INVENTED DESCRIPTION */}
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-sm text-emerald-950">
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>قابل پذیرش</span>
                    </span>
                    <Badge tone="neutral">سطح قابل پذیرش</Badge>
                  </div>
                  <p className="text-[11px] text-emerald-900 leading-relaxed">
                    در متن کتاب، سطح «قابل پذیرش» یکی از سه سطح طبقه‌بندی پس از برآورد ریسک معرفی شده و توضیح یا شرط اضافه‌ای برای آن درج نشده است.
                  </p>
                </div>
                <div className="pt-2 border-t border-emerald-200 text-[11px] font-bold text-emerald-950">
                  فصل ۱، بخش ۱.۷.۵.۱، ص ۳۹
                </div>
              </div>

              {/* LEVEL 2: ALARP (SECTION 2-5-7-1, P. 40) */}
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-sm text-amber-950">
                      <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>ALARP (حد منطقاً عملیاتی)</span>
                    </span>
                    <Badge tone="amber">تعادل ریسک و هزینه</Badge>
                  </div>
                  <p className="text-[11px] text-amber-950 leading-relaxed">
                    تعادل و توازن منطقی و عملی بین سطح ریسک با هزینه‌های انجام آن و نیازمند قضاوت تخصصی و مدیریتی؛ هدف دستیابی به عملکردی فراتر از الزام قانونی است تا نقطه‌ای که کاهش بیشتر ریسک در قبال هزینه، زمان و دشواری غیرمنطقی و نامتناسب باشد.
                  </p>
                </div>
                <div className="pt-2 border-t border-amber-200 text-[11px] font-bold text-amber-950">
                  فصل ۱، بخش ۱.۷.۵.۱، ص ۴۰
                </div>
              </div>

              {/* LEVEL 3: غیرقابل پذیرش (P. 39) */}
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-sm text-rose-950">
                      <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
                      <span>غیرقابل پذیرش</span>
                    </span>
                    <Badge tone="amberStrong">اولویت اقدام کنترلی</Badge>
                  </div>
                  <p className="text-[11px] text-rose-950 leading-relaxed">
                    چنانچه میزان مواجهه با یک عامل زیان‌آور از مقادیر مجاز تعیین‌شده از سوی مراجع قانونی فراتر رود ریسک غیرقابل پذیرش در نظر گرفته می‌شود و باید در اولویت اقدام کنترلی قرار گیرد.
                  </p>
                </div>
                <div className="pt-2 border-t border-rose-200 text-[11px] font-bold text-rose-950">
                  فصل ۱، بخش ۱.۷.۵.۱، ص ۳۹
                </div>
              </div>
            </div>
          </FieldGroup>

          {/* 7-LEVEL CONTROL HIERARCHY + 7 ALARP ASSURANCE METHODS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5">
              <FieldGroup
                title="سلسله‌مراتب کنترل (۷ سطح)"
                subtitle="ترتیب اولویت از نظر قابلیت اطمینان، اثربخشی و احتمال کاهش مواجهه · فصل ۱، ص ۳۹"
              >
                <ol className="space-y-2">
                  {CONTROL_HIERARCHY_LEVELS.map((lvl) => (
                    <li
                      key={lvl.rank}
                      className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200"
                    >
                      <span className="w-6 h-6 rounded-xl bg-amber-500 text-slate-950 font-bold flex items-center justify-center shrink-0">
                        {lvl.rank}
                      </span>
                      <span className="font-bold text-slate-900">{lvl.title}</span>
                    </li>
                  ))}
                </ol>
              </FieldGroup>
            </div>

            <div className="lg:col-span-7">
              <FieldGroup
                title="شیوه‌های اطمینان از ALARP (الف تا ز)"
                subtitle="روش‌های اطمینان از انتخاب گزینه‌های کنترلی منطقاً عملیاتی · فصل ۱، بخش ۲-۵-۷-۱، ص ۴۰ تا ۴۲"
              >
                <div className="space-y-2.5">
                  {ALARP_ASSURANCE_METHODS.map((item) => (
                    <div
                      key={item.letter}
                      className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1"
                    >
                      <div className="font-bold text-slate-950">
                        ({item.letter}) {item.title}
                      </div>
                      <p className="text-[11px] text-slate-700 leading-relaxed">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </FieldGroup>
            </div>
          </div>

          {/* CONTROL EFFECTIVENESS EVALUATION (P. 42) */}
          <FieldGroup
            title="ارزیابی اثربخشی راهکارهای کنترلی"
            subtitle="دو شیوه ارزیابی و پرسش‌های راهنمای کتاب · فصل ۱، بخش ۳-۵-۷-۱، ص ۴۲"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-bold text-slate-950">۱. ارزیابی مستقیم</div>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  سنجش کارایی راهکارهای اجراشده برای حذف یا کاهش مواجهه از راه مقایسه نتایج اندازه‌گیری قبل و بعد از اجرای اقدام کنترلی.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-bold text-slate-950">۲. ارزیابی غیرمستقیم</div>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  استفاده از نتایج اندازه‌گیری‌های پیشین، بررسی خطرها از طریق قدم زدن و هرگونه مستند بهداشتی برای ارزیابی اثربخشی اقدامات کنترلی.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
              <div className="font-bold text-slate-900">سؤالات راهنما در ارزیابی اقدامات کنترلی (ص ۴۲):</div>
              <ul className="list-disc list-inside space-y-1.5 text-[11px] text-slate-700 leading-relaxed">
                {CONTROL_EFFECTIVENESS_QUESTIONS.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
            </div>
          </FieldGroup>

          {/* SEPARATE INTERNAL MAPPING GUIDE TABLE */}
          <FieldGroup
            title="راهنمای نگاشت داخلی برنامه"
            subtitle="تطبیق چهار وضعیت ذخیره‌سازی پرونده در سامانه (alarpStatus) با سه سطح کتاب"
            headerExtra={<Badge tone="amber">نگاشت داخلی (خارج از کتاب)</Badge>}
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-900 text-right">
                    <th className="border border-slate-200 p-2.5 font-bold">وضعیت داخلی برنامه</th>
                    <th className="border border-slate-200 p-2.5 font-bold">سطح متناظر در کتاب (فصل ۱، ص ۳۹–۴۰)</th>
                    <th className="border border-slate-200 p-2.5 font-bold">توضیح نگاشت داخلی (خارج از کتاب)</th>
                  </tr>
                </thead>
                <tbody>
                  {INTERNAL_ALARP_MAPPING_ROWS.map((row) => (
                    <tr key={row.appStatus} className="hover:bg-slate-50">
                      <td className="border border-slate-200 p-2.5 font-bold text-slate-950">
                        {row.appStatus}
                      </td>
                      <td className="border border-slate-200 p-2.5 font-bold text-slate-900">
                        {row.bookLevel}
                      </td>
                      <td className="border border-slate-200 p-2.5 text-[11px] text-slate-600">
                        {row.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </FieldGroup>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TABS 2 TO 6: DOCUMENTED OVERVIEWS ONLY (CALCULATOR COMING SOON)       */}
      {/* ===================================================================== */}
      {activeOverview && (
        <div
          role="tabpanel"
          id={`panel-comp-${activeOverview.id}`}
          aria-labelledby={`comp-tab-${activeOverview.id}`}
          className="space-y-6"
        >
          <MethodInfoBar
            summaryLine1={activeOverview.summaryLine}
            summaryLine2="این بخش صرفاً معرفی ساختاریافته فصل کتاب است و هنوز ماشین‌حساب محاسباتی ندارد."
            sourceText={`${activeOverview.chapterTitle} · ${activeOverview.pageRangeLabel}`}
            onOpenSource={
              onOpenBookSource
                ? () =>
                    onOpenBookSource(
                      activeOverview.chapterNumber,
                      activeOverview.sections[0]?.title ?? ''
                    )
                : undefined
            }
          />

          <FieldGroup
            title={activeOverview.chapterTitle}
            subtitle={`بازه صفحات چاپی کتاب: ${activeOverview.pageRangeLabel}`}
            headerExtra={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="amber">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>ماشین‌حساب به‌زودی</span>
                  </span>
                </Badge>
                <button
                  type="button"
                  onClick={() =>
                    setOpenedExampleTab((prev) =>
                      prev === activeOverview.id ? null : activeOverview.id
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-[11px] font-bold cursor-pointer transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5 text-amber-700" />
                  <span>مثال کاربردی کتاب</span>
                </button>
              </div>
            }
          >
            {openedExampleTab === activeOverview.id && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-1.5">
                <div className="font-bold text-amber-950">ارجاع مثال کاربردی در کتاب:</div>
                <p className="text-xs font-bold text-slate-900">
                  {activeOverview.exampleRef.label}
                </p>
                <p className="text-[11px] text-amber-900">
                  نشانی دقیق در کتاب: {activeOverview.exampleRef.locationText}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* STEPS / SECTION HEADINGS FROM BOOK */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <ClipboardList className="w-4 h-4 text-amber-600" />
                  <span>فهرست مراحل و عناوین بخش‌های فصل در کتاب</span>
                </div>
                <ol className="space-y-2">
                  {activeOverview.sections.map((sec, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200"
                    >
                      <span className="font-bold text-slate-800">{sec.title}</span>
                      <span className="shrink-0 text-[11px] text-slate-500 font-bold">
                        {sec.pageLabel}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* TABLES & FORMULAS FROM BOOK */}
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Table2 className="w-4 h-4 text-amber-600" />
                    <span>جدول‌های فصل در کتاب</span>
                  </div>
                  <ul className="space-y-2">
                    {activeOverview.tables.map((tbl, idx) => (
                      <li
                        key={idx}
                        className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200"
                      >
                        <span className="text-slate-800 font-bold">{tbl.name}</span>
                        <span className="shrink-0 text-[11px] text-slate-500 font-bold">
                          {tbl.pageLabel}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="font-bold text-slate-900">رابطه‌های فصل در کتاب</div>
                  {activeOverview.formulas.length === 0 ? (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                      در این فصل رابطه ریاضی شماره‌گذاری‌شده‌ای درج نشده است.
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {activeOverview.formulas.map((f, idx) => (
                        <li
                          key={idx}
                          className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200"
                        >
                          <span className="text-slate-800 font-bold">{f.name}</span>
                          <span className="shrink-0 text-[11px] text-slate-500 font-bold">
                            {f.pageLabel}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </FieldGroup>
        </div>
      )}
    </div>
  );
};
