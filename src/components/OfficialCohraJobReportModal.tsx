import React, { useState, useEffect } from 'react';
import { 
  FileText, 
  Printer, 
  Download, 
  X, 
  Sparkles, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldCheck, 
  Briefcase, 
  Users, 
  Calendar, 
  Layers, 
  Eye, 
  Edit3, 
  RefreshCw,
  Award,
  ChevronRight,
  Filter,
  Save,
  RotateCcw,
  SlidersHorizontal,
  Check,
  Database
} from 'lucide-react';
import { 
  JobPositionItem, 
  SimilarExposureGroupItem, 
  DepartmentItem, 
  HraWorkflowCase,
  OrganizationInfo
} from '../types';
import { fetchAgentCatalog } from '../services/agentCatalogApiService';

interface OfficialCohraJobReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialJobId?: string;
  initialSegId?: string;
  initialCaseId?: string;
  jobs: JobPositionItem[];
  segs: SimilarExposureGroupItem[];
  departments: DepartmentItem[];
  cases?: HraWorkflowCase[];
  organization?: OrganizationInfo | null;
}

// 55 Petrochemical Chemicals from FPC-PR-03-10
interface ChemicalCbItem {
  id: number;
  name: string;
  hazardCode: string;
  boilingPoint: string;
  usageAmount: string;
  volatility: string;
  hr: number; // 1-5
  er: number; // 1-5
  initialScore: number;
  initialLevel: string; // RL
  recommendedControls: string;
  residualScore: number;
  residualLevel: string;
  isAssessedForJob: boolean;
}

// Physical Hazard Row
interface PhysicalHazardRow {
  factor: string;
  unit: string;
  consequence: string;
  measuredExposure: string;
  oelTwa: string;
  alTwa: string;
  initialER: number;
  initialHR: number;
  initialRR: number;
  initialRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
  recommendedControls: string;
  residualER: number;
  residualHR: number;
  residualRR: number;
  residualRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
}

// Ergonomics Hazard Row
interface ErgonomicHazardRow {
  factor: string;
  consequence: string;
  measuredExposure: string;
  oelTwa: string;
  alTwa: string;
  initialER: number;
  initialHR: number;
  initialRR: number;
  initialRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
  recommendedControls: string;
  residualER: number;
  residualHR: number;
  residualRR: number;
  residualRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
}

// Biological Hazard Row
interface BiologicalHazardRow {
  factor: string;
  indicator: string;
  severity: number;
  probability: number;
  initialScore: number;
  initialRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
  recommendedControls: string;
  residualSeverity: number;
  residualProbability: number;
  residualScore: number;
  residualRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
}

// Psychosocial Stress Row
interface PsychosocialStressRow {
  dimension: string;
  description: string;
  hr: number;
  score: number;
  initialRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
  recommendedControls: string;
  residualScore: number;
  residualRL: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
}

const DEFAULT_CHEMICALS_55: ChemicalCbItem[] = [
  { id: 1, name: 'Gasoline', hazardCode: 'H350, H340, H304, H315', boilingPoint: '35 - 200 °C', usageAmount: 'متوسط (لیتر در روز)', volatility: 'فراریت بالا', hr: 4, er: 3, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'سیستم تهویه موضعی، بخاربند مخازن و دستکش نیتریل ضد حلال', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 2, name: 'Sodium Hypochlorite (NaOCl)', hazardCode: 'H314, H400', boilingPoint: '101 °C', usageAmount: 'زیاد (مترمکعب)', volatility: 'فراریت متوسط (کلر)', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'دوش و چشم‌شوی ایمنی، شیلد صورت و ونت تخلیه گاز کلر', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 3, name: 'Sulfuric acid (H2SO4)', hazardCode: 'H314, H330', boilingPoint: '337 °C', usageAmount: 'زیاد (تانک ذخیره)', volatility: 'غبار اسیدی کم‌فرار', hr: 4, er: 3, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'سیستم تزریق خودکار، لوله‌کشی دوجداره و عینک گاگل ضد اسید', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 4, name: 'Sodium hydroxide (NaOH; caustic soda)', hazardCode: 'H314', boilingPoint: '1388 °C', usageAmount: 'متوسط (کیسه/محلول)', volatility: 'غبار قلیایی متوسط', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'تهویه مکنده در هود تخلیه و پیش‌بند PVC مقاوم شیمیایی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 5, name: 'Sulfur hexafluoride (SF6)', hazardCode: 'H280, Asphyxiant', boilingPoint: '-64 °C (تصعید)', usageAmount: 'بسته در بریکرها', volatility: 'گاز فشرده', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'سنسور نشت‌یاب گاز SF6 در پست برق و تهویه اضطراری کف', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 6, name: 'Hydrazine (N2H4)', hazardCode: 'H350, H301, H314', boilingPoint: '114 °C', usageAmount: 'کم (تزریق به بویلر)', volatility: 'فراریت متوسط', hr: 5, er: 3, initialScore: 5, initialLevel: 'خیلی بالا', recommendedControls: 'سیستم نمونه‌گیری مداربسته Closed-Loop، شیلد کامل و ماسک تنفسی A2B2E2K2P3', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 7, name: 'Morpholine (C4H9NO)', hazardCode: 'H226, H302, H314', boilingPoint: '128 °C', usageAmount: 'متوسط', volatility: 'فراریت متوسط', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'پایش دوره‌ای گاز آمین در هوای تنفسی و تهویه ضد انفجار', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 8, name: 'Cyclohexylamine (C6H13N)', hazardCode: 'H226, H311, H314', boilingPoint: '134 °C', usageAmount: 'متوسط', volatility: 'فراریت متوسط', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'استفاده از کوپلینگ‌های خشک ضد چکه در هنگام انتقال', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 9, name: 'Tri-Sodium Phosphate (Na3PO4)', hazardCode: 'H315, H319, H335', boilingPoint: 'جامد', usageAmount: 'کیسه‌ای', volatility: 'غبارزایی متوسط', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'ماسک گرد و غبار FFP3 و عینک ایمنی هنگام توزین', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 10, name: 'TURBOTECT (TURBINE WASHING CHEMICAL)', hazardCode: 'H315, H318, H336', boilingPoint: '180 °C', usageAmount: 'دوره‌ای تعمیراتی', volatility: 'فراریت متوسط', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'دستورالعمل شستشوی توربین با تهویه کامل محفظه و عینک ایمنی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 11, name: 'NALCO-77335 (CCCW ADDITIVE)', hazardCode: 'H314, H412', boilingPoint: '100 °C', usageAmount: 'بشکه‌ای', volatility: 'فراریت کم', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'پمپ تخلیه بشکه خودکار جهت جلوگیری از تماس پوستی اپراتور', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 12, name: 'Catalyzed Sodium Sulfite (Na2SO3)', hazardCode: 'H319, H335', boilingPoint: 'جامد', usageAmount: 'کیسه‌ای', volatility: 'پودری', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'استفاده از هاپر سرپوشیده تخلیه پودر با فیلتر غبارگیر', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 13, name: 'Antiscalant', hazardCode: 'H319, H315', boilingPoint: '102 °C', usageAmount: 'مایع پیوسته', volatility: 'کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'پایش چشمی اتصالات و گیج‌های تزریق با دستکش مقاوم نیتریل', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 14, name: 'Ferric Chloride (FeCl3)', hazardCode: 'H302, H314, H318', boilingPoint: '315 °C', usageAmount: 'محلول لخته‌ساز', volatility: 'کم', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'سیستم لوله‌کشی پلی‌اتیلنی مقاوم در برابر خوردگی و سینی قطره‌گیر', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 15, name: 'Anionic Polyelectrolyte', hazardCode: 'H319', boilingPoint: 'پودر خشک', usageAmount: 'کیسه ۲۵ کیلویی', volatility: 'پودر غبارزا', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'تمیزکاری مرطوب محوطه برای جلوگیری از لغزندگی سطوح و ماسک P2', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 16, name: 'Polyphosphate', hazardCode: 'H315, H319', boilingPoint: 'جامد', usageAmount: 'متوسط', volatility: 'کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'رعایت دستورالعمل ایمنی مواد شیمیایی (MSDS)', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 17, name: 'Sodium Bisulphite / SBS (NaHSO3)', hazardCode: 'H302, H318, EUH031', boilingPoint: 'جامد/مایع', usageAmount: 'زیاد', volatility: 'آزادسازی SO2', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'آشکارساز گاز دی‌اکسید گوگرد و ونتیلاسیون مناسب فضای سرپوشیده', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 18, name: 'Citric Acid (C6H8O7)', hazardCode: 'H319, H335', boilingPoint: '153 °C', usageAmount: 'شستشوی ممبران', volatility: 'غبار پودری', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'توزین زیر هود غبارگیر و استفاده از ماسک تنفسی ذرات', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 19, name: 'Hydrochloric Acid (HCl)', hazardCode: 'H314, H335', boilingPoint: '108 °C', usageAmount: 'زیاد (احیای رزین)', volatility: 'بخار اسیدی فرار', hr: 4, er: 3, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'اسکرابر بخار اسید در ونت مخازن و پایش دوره‌ای خوردگی خطوط', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 20, name: 'RO CLEANERS', hazardCode: 'H314, H318', boilingPoint: '100 °C', usageAmount: 'محلول CIP', volatility: 'متوسط', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'اجرای دستورالعمل CIP با مدار بسته و بدون باز کردن دستی هوزینگ‌ها', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 21, name: 'EDTA (C10H16N2O8)', hazardCode: 'H302, H319', boilingPoint: 'جامد', usageAmount: 'متوسط', volatility: 'کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'تجهیزات حفاظت فردی استاندارد آزمایشگاهی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 22, name: 'ANION EXCHANGE RESIN', hazardCode: 'H319', boilingPoint: 'دانه‌های پلیمری', usageAmount: 'شارژ ادواری', volatility: 'کم', hr: 1, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'استفاده از هوای فشرده و پمپ جابجایی دوغاب رزین', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 23, name: 'CATION EXCHANGE RESIN', hazardCode: 'H319', boilingPoint: 'دانه‌های پلیمری', usageAmount: 'شارژ ادواری', volatility: 'کم', hr: 1, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'سیستم لودینگ هیدرولیکی بستر رزین', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 24, name: 'ACTIVATED CARBON', hazardCode: 'H319, H335', boilingPoint: 'گرانول/پودر', usageAmount: 'فیلتر بستر کربن', volatility: 'غبار سیاه', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'ماسک تنفسی ضد غبار کربن و مرطوب‌سازی قبل از تخلیه', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 25, name: 'CW Corrosion Inhibitor', hazardCode: 'H302, H314', boilingPoint: '102 °C', usageAmount: 'تزریق پیوسته', volatility: 'کم', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'پایش نشت مفاصل و پمپ‌های مترینگ با بازدید دوره‌ای', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 26, name: 'CW Dispersant', hazardCode: 'H315, H319', boilingPoint: '100 °C', usageAmount: 'مایع', volatility: 'کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'رعایت برگه ایمنی مواد و دستکش لاستیکی مقاوم', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 27, name: 'CW Biocide (ایزوتیازولین/برم)', hazardCode: 'H301, H311, H314, H317', boilingPoint: '100 °C', usageAmount: 'شوک دوره‌ای برج', volatility: 'متوسط', hr: 4, er: 2, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'تزریق خودکار برنامه‌ریزی‌شده و قرنطینه محوطه برج هنگام تزریق شوک', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 28, name: 'Cationic Polyelectrolyte', hazardCode: 'H319', boilingPoint: 'جامد/مایع', usageAmount: 'متوسط', volatility: 'کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'جلوگیری از پاشش روی کف راهروها جهت رفع مخاطره لغزش', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 29, name: 'Phosphoric acid (H3PO4)', hazardCode: 'H314', boilingPoint: '158 °C', usageAmount: 'متوسط', volatility: 'کم', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'بندکشی و حوضچه مهار مایعات خورنده زیر مخزن', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 30, name: 'Urea ((NH2)2CO)', hazardCode: 'غیرخطرناک حاد', boilingPoint: '133 °C', usageAmount: 'جامد', volatility: 'غبارزایی کم', hr: 1, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'انبارش در محل خشک و خنک با تهویه مناسب', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 31, name: 'Emulsion Breaker', hazardCode: 'H226, H315, H319', boilingPoint: '140 °C', usageAmount: 'متوسط', volatility: 'متوسط', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'سیستم اتصال به زمین (Earthing) حین انتقال برای جلوگیری از الکتریسیته ساکن', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 32, name: 'Methanol (CH3OH)', hazardCode: 'H225, H301, H311, H331, H370', boilingPoint: '64.7 °C', usageAmount: 'زیاد', volatility: 'فراریت بسیار بالا', hr: 4, er: 4, initialScore: 5, initialLevel: 'خیلی بالا', recommendedControls: 'دتکتورهای گاز ضد انفجار، پرج نیتروژن خطوط و ماسک تمام صورت تنفسی با فیلتر AX', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 33, name: 'ACTIVATED ALUMINA', hazardCode: 'H319, H335', boilingPoint: 'جامد', usageAmount: 'درایرهای هوا', volatility: 'غبار مکانیکی', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'ماسک گردوغبار کلاس P2 حین تعویض بستر و وکیوم صنعتی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 34, name: 'MOLECULAR SIEVE 5A', hazardCode: 'H319', boilingPoint: 'جامد گرانول', usageAmount: 'جاذب گازی', volatility: 'غبار کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'استفاده از سیستم تخلیه قیفی ضد گرد و غبار', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 35, name: 'MOLECULAR SIEVE 13X', hazardCode: 'H319', boilingPoint: 'جامد گرانول', usageAmount: 'جاذب زئولیتی', volatility: 'غبار کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'بسته‌بندی پلمپ و جابجایی با جرثقیل و سبد استاندارد', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 36, name: 'ACTIVATED ALUMINA DESICCANT', hazardCode: 'H335', boilingPoint: 'جامد', usageAmount: 'متوسط', volatility: 'غبار کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'استفاده از دستکش کار و عینک محافظ چشمی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 37, name: 'Ascarel oil (PCB: Polychlorinated Biphenyls)', hazardCode: 'H350, H373, H410', boilingPoint: '> 300 °C', usageAmount: 'ترانس‌های قدیمی', volatility: 'کم (مسمومیت تجمعی)', hr: 5, er: 2, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'طرح جامع حذف و دفع ترانس‌های روغنی PCB طبق کنوانسیون استکهلم و کیت نشت PCB', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 38, name: 'Potassium Hydroxide (KOH)', hazardCode: 'H302, H314', boilingPoint: '1327 °C', usageAmount: 'پرک جامد', volatility: 'غبار قلیایی', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'عینک گاگل، دستکش نئوپرن و تهویه موضعی در محل حل‌سازی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 39, name: 'Coolanol liquid (روغن خنک‌کننده)', hazardCode: 'H304, H315', boilingPoint: '200 °C', usageAmount: 'سیستم‌های هیدرولیک', volatility: 'فراریت کم', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'بررسی شیلنگ‌های تحت فشار و نصب محافظ پاشش', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 40, name: 'THINNER (تینر فوری و روغنی)', hazardCode: 'H225, H304, H315, H336', boilingPoint: '60 - 110 °C', usageAmount: 'رنگ‌آمیزی صنعتی', volatility: 'فراریت بسیار بالا', hr: 4, er: 4, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'رنگ‌آمیزی در فضای باز یا اتاقک اسپری دارای فن مکنده و ماسک نیم‌صورت آلی', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 41, name: 'ELECTRICAL CONTACT LUBRICANT', hazardCode: 'H222, H315, H336', boilingPoint: 'اسپری تحت فشار', usageAmount: 'اسپری قوطی', volatility: 'فراریت بالا', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'عدم استفاده بر روی تجهیزات برق‌دار و ایجاد تهویه جریان هوا', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 42, name: 'Grease (گریس نسوز/صنعتی)', hazardCode: 'H315, تماس مزمن', boilingPoint: '> 250 °C', usageAmount: 'روانکاری یاتاقان‌ها', volatility: 'ناچیز', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'استفاده از گریس‌پمپ بادی خودکار و دستکش نیتریل', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 43, name: 'Lubricant (روغن‌های صنعتی توربین)', hazardCode: 'H304, H315', boilingPoint: '> 280 °C', usageAmount: 'روغن‌کاری مداربسته', volatility: 'ناچیز', hr: 2, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'چک دوره‌ای کاسه‌نمدها و سینی تخلیه زیر تجهیزات گردنده', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 44, name: 'WD-40 Specialist Air Duster', hazardCode: 'H222, H229', boilingPoint: 'گاز فشرده', usageAmount: 'اسپری قوطی', volatility: 'گاز فرار', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'استفاده در فواصل کوتاه و رعایت فاصله ایمن از جرقه', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 45, name: 'Hydraulic oil (روغن هیدرولیک ISO-VG)', hazardCode: 'H304, H315, میست روغنی', boilingPoint: '> 300 °C', usageAmount: 'سیستم‌های فشارقوی', volatility: 'مه‌ساز تحت فشار', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'نصب پوشش ضد پاشش روی اتصالات فشار قوی هیدرولیک', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 46, name: 'Glass wool (پشم شیشه)', hazardCode: 'H315, H319, H335, IARC 3', boilingPoint: 'الیاف معدنی', usageAmount: 'عایق‌کاری خطوط', volatility: 'انتشار الیاف معلق', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'کاورینگ آلومینیومی روی عایق، لباس کار یکسره نفوذناپذیر و ماسک P3', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: true },
  { id: 47, name: 'Rock wool (پشم سنگ)', hazardCode: 'H315, H335, آزادسازی ذرات', boilingPoint: 'الیاف معدنی نسوز', usageAmount: 'عایق کوره و بویلر', volatility: 'انتشار ذرات هوابرد', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'مرطوب‌سازی قبل از دمونتاژ، کیسه‌بندی ضایعات عایق و ماسک ذرات', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 48, name: 'Anti Seize (خمیر ضد گریپاژ نیکل/مس)', hazardCode: 'H317, H351', boilingPoint: 'خمیر نیمه‌جامد', usageAmount: 'بولت‌های فشار قوی', volatility: 'ناچیز', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'استفاده از برس مخصوص اعمال خمیر و دستکش محافظ دست', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 49, name: 'Lithium bromide (LiBr)', hazardCode: 'H302, H315, H319', boilingPoint: 'چیلرهای جذبی', usageAmount: 'سیستم چیلر بسته', volatility: 'کم', hr: 2, er: 1, initialScore: 1, initialLevel: 'ناچیز', recommendedControls: 'تخلیه و شارژ توسط پمپ خلأ اختصاصی چیلر جذبی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 50, name: 'Di-tert-butyl peroxide (DTBP)', hazardCode: 'H225, H242, H302, H341', boilingPoint: '111 °C', usageAmount: 'پراکسید آلی واکنش', volatility: 'فراریت بالا و ناپایدار', hr: 4, er: 3, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'انبارش در دمای کنترل‌شده زیر ۳۰ درجه، تجهیزات ضد جرقه و عینک ضد ضربه', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: false },
  { id: 51, name: 'Glue (چسب‌های اپوکسی و پلی‌اورتان)', hazardCode: 'H315, H317, H319, H334', boilingPoint: 'مایع چسبناک', usageAmount: 'تعمیرات و اتصالات', volatility: 'بخارات ایزوسیانات', hr: 3, er: 3, initialScore: 3, initialLevel: 'متوسط', recommendedControls: 'کار در محیط دارای تهویه موضعی و تعویض دستکش در صورت آلودگی', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 52, name: 'Epoxy Color (رنگ اپوکسی زینک‌ریچ و پلی‌آمید)', hazardCode: 'H226, H315, H317, H319', boilingPoint: 'رنگ دو جزئی', usageAmount: 'پوشش مخازن و سازه', volatility: 'فرار در حین اختلاط', hr: 4, er: 3, initialScore: 4, initialLevel: 'خیلی بالا', recommendedControls: 'میکسر سرپوشیده، سیستم هوارسان در فضاهای محصور و دستکش بوتیل', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 53, name: 'Sand Blast (سیلیس و سرباره مس)', hazardCode: 'H350, H372, سیلیکوزیس حاد', boilingPoint: 'جامد گرانول', usageAmount: 'سندبلاست خطوط', volatility: 'غبار تنفسی سیلیس', hr: 5, er: 4, initialScore: 5, initialLevel: 'خیلی بالا', recommendedControls: 'جایگزینی سیلیس با گریت ماتی یا سندبلاست بدون غبار (Hydro-blast) و کلاهخود هوارسان', residualScore: 2, residualLevel: 'پایین', isAssessedForJob: true },
  { id: 54, name: 'MAGNAGLO 14HF Aerosol (تست غیرمخرب NDT)', hazardCode: 'H304, H350', boilingPoint: 'حلال نفتی سبک', usageAmount: 'تست بازرسی جوش', volatility: 'فراریت متوسط', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'انجام تست در فضای با جریان باد طبیعی یا استفاده از تهویه قابل حمل', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false },
  { id: 55, name: 'Copper (II) Sulfate, Pentahydrate / Ethazol', hazardCode: 'H302, H315, H318, H410', boilingPoint: 'پودر بلورین', usageAmount: 'تصفیه پساب', volatility: 'غبار پودری', hr: 3, er: 2, initialScore: 2, initialLevel: 'پایین', recommendedControls: 'ماسک گرد و غبار با فیلتر P2 و شستشوی دست بلافاصله پس از کار', residualScore: 1, residualLevel: 'ناچیز', isAssessedForJob: false }
];

export const OfficialCohraJobReportModal: React.FC<OfficialCohraJobReportModalProps> = ({
  isOpen,
  onClose,
  initialJobId,
  initialSegId,
  initialCaseId,
  jobs,
  segs,
  departments,
  cases = [],
  organization
}) => {
  // Active selection
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId || (jobs[0]?.id ?? ''));
  const [selectedSegId, setSelectedSegId] = useState<string>(initialSegId || (segs[0]?.id ?? ''));
  const [activeTab, setActiveTab] = useState<'worksheet' | 'summary' | 'signatures'>('worksheet');
  const [showOnlyAssessedChemicals, setShowOnlyAssessedChemicals] = useState<boolean>(true);
  const [reportDate, setReportDate] = useState<string>('۱۴۰۳/۰۸/۱۵');
  const [isAiGenerating, setIsAiGenerating] = useState<boolean>(false);

  // Synchronize when props change
  useEffect(() => {
    const targetJobId = initialJobId || selectedJobId || jobs[0]?.id;
    if (targetJobId) {
      setSelectedJobId(targetJobId);
      loadJobProfile(targetJobId);
    }
    if (initialSegId) setSelectedSegId(initialSegId);
  }, [initialJobId, initialSegId]);

  // Find job & department & SEG objects
  const currentJob = jobs.find(j => j.id === selectedJobId) || jobs[0];
  const currentDept = departments.find(d => d.id === currentJob?.departmentId) || departments[0];
  const currentSeg = segs.find(s => s.id === selectedSegId || s.jobIds.includes(currentJob?.id || '')) || segs[0];
  const matchedCase = cases.find(c => c.organization.jobId === currentJob?.id || c.activitiesAndSeg.segId === currentSeg?.id);

  // Section 1: Physical Hazards Data (Exact rows from PDF Page 1)
  const [physicalRows, setPhysicalRows] = useState<PhysicalHazardRow[]>([
    {
      factor: 'تراز فشار صوت',
      unit: 'dB',
      consequence: 'افت دائم شنوایی حسی-عصبی (NIHL) و خستگی ذهنی',
      measuredExposure: '88.5',
      oelTwa: '85',
      alTwa: '82',
      initialER: 3,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'خیلی بالا',
      recommendedControls: 'نصب صداخفه‌کن (مافلر) روی اگزوز ولوها، اتاقک کنترل آکوستیک و الزام گوشی حفاظتی دوبل (Plug + Muff)',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    },
    {
      factor: 'ارتعاش تمام بدن (WBV)',
      unit: 'm/s²',
      consequence: 'کمردرد مزمن، تخریب دیسک‌های مهره‌ای L4-L5',
      measuredExposure: '0.62',
      oelTwa: '0.5',
      alTwa: '0.3',
      initialER: 3,
      initialHR: 3,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'استفاده از صندلی پنوماتیک مستهلک‌کننده ارتعاش در خودروهای سنگین و کاهش ساعات نوبت رانندگی',
      residualER: 1,
      residualHR: 2,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'ارتعاش دست و بازو (HAV)',
      unit: 'm/s²',
      consequence: 'سندرم ارتعاش دست-بازو (HAVS) و پدیده رینود انگشت سفید',
      measuredExposure: '2.1',
      oelTwa: '5.0',
      alTwa: '2.5',
      initialER: 2,
      initialHR: 2,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'دستکش ضد ارتعاش دارای تأییدیه EN ISO 10819 و نگهداری دوره‌ای ابزارهای پنوماتیک',
      residualER: 1,
      residualHR: 2,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'روشنایی عمومی و موضعی',
      unit: 'Lux',
      consequence: 'خستگی بینایی، سردرد تنشی و افزایش خطای انسانی',
      measuredExposure: '180',
      oelTwa: '300',
      alTwa: '200',
      initialER: 3,
      initialHR: 2,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'افزایش پروژکتورهای LED ضد انفجار در راهروهای پتروشیمی و تنظیم زاویه تابش بدون درخشندگی',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'استرس حرارتی (WBGT)',
      unit: 'درجه سانتیگراد',
      consequence: 'گرمازدگی حاد، سنکوپ گرمایی و اختلال تعادل الکترولیت‌ها',
      measuredExposure: '31.8',
      oelTwa: '28.0',
      alTwa: '26.0',
      initialER: 4,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'خیلی بالا',
      recommendedControls: 'برنامه استراحت-کار بر اساس شاخص WBGT، ایستگاه استراحت خنک (Shelter)، توزیع شربت الکترولیت و لباس کار کتان خنک',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    },
    {
      factor: 'چگالی شار مغناطیسی',
      unit: 'میلی تسلا (mT)',
      consequence: 'اثرات بر سیستم عصبی و اختلال بالقوه ایمپلنت‌های پزشکی',
      measuredExposure: '0.08',
      oelTwa: '0.5',
      alTwa: '0.2',
      initialER: 1,
      initialHR: 2,
      initialRR: 1,
      initialRL: 'ناچیز',
      recommendedControls: 'حفظ فاصله ایمن مطابق استاندارد ICNIRP و تابلوی هشدار میدان مغناطیسی در پست‌های برق',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'شدت میدان الکتریکی',
      unit: 'کیلو ولت بر متر (kV/m)',
      consequence: 'جریان‌های القایی سطحی و شوک‌های الکترواستاتیک خرد',
      measuredExposure: '1.8',
      oelTwa: '10.0',
      alTwa: '5.0',
      initialER: 1,
      initialHR: 2,
      initialRR: 1,
      initialRL: 'ناچیز',
      recommendedControls: 'کفش ایمنی آنتی‌استاتیک رسانا و ارتینگ مناسب تجهیزات تابلوهای توزیع',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'پرتوهای ماوراء بنفش (UV)',
      unit: 'وات بر مترمربع',
      consequence: 'التهاب قرنیه (فوتوکراتیت)، اریتم پوستی و تسریع پیری پوست',
      measuredExposure: '0.35',
      oelTwa: '1.0',
      alTwa: '0.5',
      initialER: 2,
      initialHR: 3,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'استفاده از شیلد جوشکاری اتومات با تیرگی متناسب، کرم ضد آفتاب صنعتی SPF50 و کلاه لبه‌دار',
      residualER: 1,
      residualHR: 2,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'پرتوهای مادون قرمز (IR)',
      unit: 'وات بر مترمربع',
      consequence: 'آب مروارید چشمی ناشی از حرارت کوره (Glassblower Cataract)',
      measuredExposure: '12',
      oelTwa: '100',
      alTwa: '50',
      initialER: 1,
      initialHR: 2,
      initialRR: 1,
      residualRL: 'ناچیز',
      recommendedControls: 'عینک فیلتردار ضد مادون قرمز در هنگام بازرسی چشمی شعله بویلرها و کوره‌ها',
      residualER: 1,
      residualHR: 1,
      residualRR: 1,
      initialRL: 'ناچیز'
    },
    {
      factor: 'اشعه X و گاما',
      unit: 'میلی سیورت بر سال',
      consequence: 'آسیب به ساختار DNA سلولی و افزایش احتمال سرطان',
      measuredExposure: '0.8',
      oelTwa: '20.0',
      alTwa: '6.0',
      initialER: 1,
      initialHR: 4,
      initialRR: 2,
      initialRL: 'پایین',
      recommendedControls: 'حفظ شعاع طناب‌کشی محوطه حین رادیوگرافی صنعتی NDT، استفاده از دزیمتر فردی TLD و کولیماتور سربی',
      residualER: 1,
      residualHR: 2,
      residualRR: 1,
      residualRL: 'ناچیز'
    }
  ]);

  // Section 2: Chemical Control Banding Table
  const [chemicals, setChemicals] = useState<ChemicalCbItem[]>(DEFAULT_CHEMICALS_55);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetchAgentCatalog({ category: 'chemical', inUseOnly: false, pageSize: 200 })
      .then((res) => {
        if (!active || !res.items?.length) return;
        setChemicals((prev) => {
          const existingNames = new Set(prev.map((c) => c.name.trim().toLowerCase()));
          const additions: ChemicalCbItem[] = [];
          let nextId = prev.reduce((max, c) => Math.max(max, c.id), 0) + 1;
          for (const dto of res.items) {
            const label = dto.nameEn ? `${dto.nameFa} (${dto.nameEn})` : dto.nameFa;
            if (
              existingNames.has(dto.nameFa.trim().toLowerCase()) ||
              (dto.nameEn && existingNames.has(dto.nameEn.trim().toLowerCase())) ||
              existingNames.has(label.trim().toLowerCase())
            ) {
              continue;
            }
            existingNames.add(label.trim().toLowerCase());
            additions.push({
              id: nextId++,
              name: label,
              hazardCode: dto.casNo ? `CAS: ${dto.casNo}` : '—',
              boilingPoint: '—',
              usageAmount: '—',
              volatility: '—',
              hr: 2,
              er: 2,
              initialScore: 2,
              initialLevel: 'پایین',
              recommendedControls: dto.reviewNote || 'کنترل مهندسی و استفاده از تجهیزات حفاظت فردی متناسب',
              residualScore: 1,
              residualLevel: 'ناچیز',
              isAssessedForJob: dto.inUse
            });
          }
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Section 3: Ergonomic Hazards Data (Exact rows from PDF Page 3)
  const [ergonomicRows, setErgonomicRows] = useState<ErgonomicHazardRow[]>([
    {
      factor: 'بلند کردن بار (WISHA / NIOSH)',
      consequence: 'کشیدگی عضلات کمری و آسیب دیسک مهره‌ای حین جابجایی تجهیزات و ولوها',
      measuredExposure: 'شاخص لیفتینگ LI = 2.1 (بالای حد ایمن ۱.۰)',
      oelTwa: 'LI <= 1.0',
      alTwa: 'LI = 1.0',
      initialER: 4,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'خیلی بالا',
      recommendedControls: 'استفاده از تیفور، ترولی متحرک و جرثقیل‌های بازویی سقفی جهت بلند کردن ولوهای صنعتی سنگین و آموزش ارگونومی حمل بار',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    },
    {
      factor: 'پوسچر نامناسب (ROSA)',
      consequence: 'گردن‌درد مزمن، فشار به شانه و سندرم تونل کارپال (CTS) حین کار در اتاق کنترل',
      measuredExposure: 'نمره ROSA = 6 (ناحیه پرخطر با اقدام فوری)',
      oelTwa: 'ROSA <= 3',
      alTwa: 'ROSA = 4',
      initialER: 3,
      initialHR: 3,
      initialRR: 3,
      initialRL: 'متوسط',
      recommendedControls: 'تهیه صندلی ۲۴ ساعته ارگونومیک اتاق کنترل با پشتی قابل تنظیم، بازوی مانیتور قابل تنظیم ارتفاع و استراحت‌های کوتاه پویا',
      residualER: 1,
      residualHR: 2,
      residualRR: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'پوسچر نامناسب (REBA)',
      consequence: 'آسیب‌های اسکلتی-عضلانی اندام‌های فوقانی و تنه در کار در فضای محدود و پایپ‌رک‌ها',
      measuredExposure: 'نمره REBA = 9 (سطح ریسک بالا، لزوم اقدام اصلاحی سریع)',
      oelTwa: 'REBA <= 3',
      alTwa: 'REBA = 4',
      initialER: 4,
      initialHR: 4,
      initialRR: 4,
      initialRL: 'خیلی بالا',
      recommendedControls: 'اصلاح ارتفاع پلتفرم‌های دسترسی، استفاده از چهارپایه‌های کارگاهی ایمن و اکستنشن برای آچارهای کلاغی و ابزارها',
      residualER: 2,
      residualHR: 2,
      residualRR: 2,
      residualRL: 'پایین'
    }
  ]);

  // Section 4: Biological Hazards Data (Exact rows from PDF Page 3)
  const [biologicalRows, setBiologicalRows] = useState<BiologicalHazardRow[]>([
    {
      factor: 'پسماند و محیط',
      indicator: 'تماس با لجن‌های هیدروکربنی، پساب آلوده صنعتی و پسماندهای بیولوژیکی فاضلاب',
      severity: 3,
      probability: 3,
      initialScore: 3,
      initialRL: 'متوسط',
      recommendedControls: 'دستکش ضد نفوذ مقاوم به مواد آلی، پوتین ایمنی ضد آب و ضد عفونی منظم حوضچه‌ها و ابزارها',
      residualSeverity: 2,
      residualProbability: 1,
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'خوراکی (آب، غذا)',
      indicator: 'مسمومیت غذایی، باکتری‌های روده‌ای (E.coli و سالمونلا) در رستوران و آبسردکن‌ها',
      severity: 3,
      probability: 2,
      initialScore: 2,
      initialRL: 'پایین',
      recommendedControls: 'پایش ماهیانه میکروبی و شیمیایی آب آشامیدنی، کارت سلامت آشپزخانه و فیلتراسیون اسمز معکوس آب شرب',
      residualSeverity: 1,
      residualProbability: 1,
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'موجودات زنده (حیوانات، حشرات)',
      indicator: 'نیش عقرب، گزش حشرات ناقل و مارهای سمی در پایپ‌رک‌ها و کانال‌های کابل برق',
      severity: 4,
      probability: 2,
      initialScore: 3,
      initialRL: 'متوسط',
      recommendedControls: 'سم‌پاشی دوره‌ای محوطه و منهول‌ها، توری‌بندی ساختمان‌ها، کیت کمک‌های اولیه نیش و ساق‌بند چرمی حین گشت میدانی',
      residualSeverity: 2,
      residualProbability: 1,
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'آب غیرشرب (صنعتی، خنک‌کننده)',
      indicator: 'باکتری لژیونلا (Legionella pneumophila) در برج‌های خنک‌کننده (Cooling Towers)',
      severity: 4,
      probability: 3,
      initialScore: 4,
      initialRL: 'خیلی بالا',
      recommendedControls: 'تزریق دوره‌ای بایوساید اکسیدکننده و غیر اکسیدکننده، نمونه‌برداری فصلی لژیونلا و ماسک تنفسی FFP3 حین شستشوی پکینگ برج',
      residualSeverity: 2,
      residualProbability: 1,
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      factor: 'ناقل انسانی',
      indicator: 'سرایت بیماری‌های ویروسی حاد تنفسی در اتاق‌های کنترل شلوغ و سرویس‌های ایاب و ذهاب',
      severity: 3,
      probability: 2,
      initialScore: 2,
      initialRL: 'پایین',
      recommendedControls: 'تهویه مطلوب هوای تازه، واکسیناسیون سالیانه آنفولانزا، ایزولاسیون پرسنل علامت‌دار و توزیع ماسک در فصول سرد',
      residualSeverity: 1,
      residualProbability: 1,
      residualScore: 1,
      residualRL: 'ناچیز'
    }
  ]);

  // Section 5: Psychosocial Stress (7 dimensions from HSE Management Standards - PDF Page 3)
  const [psychosocialRows, setPsychosocialRows] = useState<PsychosocialStressRow[]>([
    {
      dimension: 'تقاضا (Demands)',
      description: 'حجم بالای کاری حین توقفات اضطراری واحد (Shut Down) و شیفت‌های طولانی ۱۲ ساعته',
      hr: 4,
      score: 4,
      initialRL: 'خیلی بالا',
      recommendedControls: 'تنظیم سقف ساعات اضافه‌کاری، تقویت تیم‌های شیفت در دوران تعمیرات اساسی و بازنگری چیدمان شیفت',
      residualScore: 2,
      residualRL: 'پایین'
    },
    {
      dimension: 'کنترل (Control)',
      description: 'اختیار محدود اپراتور در نحوه توالی انجام وظایف و انطباق سختگیرانه با دستورالعمل‌های اضطراری',
      hr: 3,
      score: 3,
      initialRL: 'متوسط',
      recommendedControls: 'افزایش مشارکت اپراتورها در تدوین دستورالعمل‌های کاری و برگزاری جلسات حل مسئله تیمی',
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      dimension: 'نقش (Role)',
      description: 'ابهام یا تداخل در مسئولیت‌های شغلی بین بهره‌برداری و نوبت‌کاران تعمیرات',
      hr: 2,
      score: 2,
      initialRL: 'پایین',
      recommendedControls: 'تدوین و ابلاغ شناسنامه دقیق شغل (Job Description) با تفکیک ماتریس RACI',
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      dimension: 'ارتباطات (Relationships)',
      description: 'بروز تعارضات بین‌فردی یا تنش‌های ناشی از خستگی در محیط‌های اقماری و نوبت‌کاری',
      hr: 3,
      score: 3,
      initialRL: 'متوسط',
      recommendedControls: 'کارگاه‌های مهارت‌های ارتباطی و مدیریت تعارض، و خط مشاوره روانشناختی سازمانی',
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      dimension: 'حمایت مسئولین (Managers’ Support)',
      description: 'نیاز به بازخورد مثبت بیشتر از سوی سرپرستان ارشد و پشتیبانی فنی در بحران‌های بهره‌برداری',
      hr: 3,
      score: 3,
      initialRL: 'متوسط',
      recommendedControls: 'برگزاری جلسات ماهانه ایمنی رفتاری و گفتگوی صمیمانه سرپرستان با پرسنل شیفت',
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      dimension: 'حمایت همکاران (Peer Support)',
      description: 'میزان همبستگی و همدلی همکاران شیفت در هنگام مواجهه با حوادث فرآیندی',
      hr: 2,
      score: 2,
      initialRL: 'پایین',
      recommendedControls: 'تقویت روحیه کارتیمی (Team Building) و فعالیت‌های ورزشی و رفاهی در زمان استراحت شیفت',
      residualScore: 1,
      residualRL: 'ناچیز'
    },
    {
      dimension: 'تغییرات (Change)',
      description: 'استرس ناشی از نصب سیستم‌های کنترلی جدید DCS و اصلاحات تکنولوژی بدون اطلاع‌رسانی قبلی',
      hr: 3,
      score: 3,
      initialRL: 'متوسط',
      recommendedControls: 'اجرای دقیق سیستم مدیریت تغییرات (MOC) و برگزاری دوره‌های توجیهی پیش از استقرار سیستم‌های نوین',
      residualScore: 1,
      residualRL: 'ناچیز'
    }
  ]);

  // Section 6: Required Training Courses (PDF Page 3)
  const [trainingCourses, setTrainingCourses] = useState<string[]>([
    'دوره تخصصی ارزیابی و کنترل مواجهه با مواد شیمیایی بر اساس متدولوژی غربالگری کنترل باندینگ (COSHH / Chemical CB)',
    'دوره ایمنی کار با هیدرازین، آمین‌ها و اسید سولفوریک و نحوه استفاده از دوش و چشم‌شوی‌های اضطراری',
    'دوره اصول پیشگیری از افت شنوایی شغلی و آزمون تطابق گوشی‌های حفاظتی فردی (Fit-Testing Earplugs)',
    'دوره ارگونومی کاربردی در محیط‌های صنعتی، اصول حمل دستی بار و پیشگیری از اختلالات اسکلتی-عضلانی',
    'دوره واکنش در شرایط اضطراری نشت گازهای سمی (مواجهه با SO2، متانول و بخارات سوزاننده)'
  ]);

  // Edit Mode & Persistence State
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Helper to compute COHRA risk score & risk level based on standard matrix rules
  const calcRiskScoreAndLevel = (er: number, hr: number): { score: number; level: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز' } => {
    let score = 1;
    if (hr >= 5) {
      score = 5;
    } else {
      score = Math.max(er, hr);
    }
    let level: 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز' = 'ناچیز';
    if (score >= 4) level = 'خیلی بالا';
    else if (score === 3) level = 'متوسط';
    else if (score === 2) level = 'پایین';
    else level = 'ناچیز';
    return { score, level };
  };

  // Generate realistic initial profile based on job title
  const generatePresetForJob = (jobTitle: string) => {
    const isLab = jobTitle.includes('آزمایشگاه') || jobTitle.includes('شیمی');
    const isMech = jobTitle.includes('تعمیر') || jobTitle.includes('مکانیک') || jobTitle.includes('برق');
    const isDriver = jobTitle.includes('راننده') || jobTitle.includes('جرثقیل') || jobTitle.includes('ترابری');

    const newPhysical = physicalRows.map(r => {
      if (r.factor.includes('صوت')) {
        const val = isLab ? '64.2' : isMech ? '91.0' : isDriver ? '82.5' : '88.5';
        const er = isLab ? 1 : isMech ? 4 : isDriver ? 2 : 3;
        const hr = isLab ? 1 : 4;
        const res = calcRiskScoreAndLevel(er, hr);
        return { ...r, measuredExposure: val, initialER: er, initialHR: hr, initialRR: res.score, initialRL: res.level };
      }
      if (r.factor.includes('حرارتی')) {
        const val = isLab ? '23.5' : isDriver ? '28.0' : '31.8';
        const er = isLab ? 1 : isDriver ? 2 : 4;
        const hr = isLab ? 1 : 4;
        const res = calcRiskScoreAndLevel(er, hr);
        return { ...r, measuredExposure: val, initialER: er, initialHR: hr, initialRR: res.score, initialRL: res.level };
      }
      if (r.factor.includes('ارتعاش تمام بدن')) {
        const val = isDriver ? '0.92' : isMech ? '0.65' : '0.12';
        const er = isDriver ? 4 : isMech ? 3 : 1;
        const hr = 3;
        const res = calcRiskScoreAndLevel(er, hr);
        return { ...r, measuredExposure: val, initialER: er, initialHR: hr, initialRR: res.score, initialRL: res.level };
      }
      if (r.factor.includes('دست و بازو')) {
        const val = isMech ? '3.8' : '0.5';
        const er = isMech ? 3 : 1;
        const hr = 2;
        const res = calcRiskScoreAndLevel(er, hr);
        return { ...r, measuredExposure: val, initialER: er, initialHR: hr, initialRR: res.score, initialRL: res.level };
      }
      return r;
    });

    const newChemicals = DEFAULT_CHEMICALS_55.map(c => {
      let isAssessed = false;
      if (isLab) {
        isAssessed = [1, 2, 3, 4, 6, 7, 14, 18, 19, 21, 32, 40].includes(c.id);
      } else if (isMech) {
        isAssessed = [1, 31, 40, 42, 43, 45, 48, 51, 52, 53].includes(c.id);
      } else if (isDriver) {
        isAssessed = [1, 42, 43].includes(c.id);
      } else {
        isAssessed = [1, 2, 3, 4, 6, 7, 17, 19, 27, 32, 37, 40, 42, 43, 46, 52, 53].includes(c.id);
      }
      return { ...c, isAssessedForJob: isAssessed };
    });

    return { physical: newPhysical, chemicals: newChemicals };
  };

  // Load profile from local storage or preset
  const loadJobProfile = (jobId: string) => {
    try {
      const stored = localStorage.getItem('bipc_cohra_job_profiles');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed[jobId]) {
          const profile = parsed[jobId];
          if (profile.physicalRows) setPhysicalRows(profile.physicalRows);
          if (profile.chemicals) setChemicals(profile.chemicals);
          if (profile.ergonomicRows) setErgonomicRows(profile.ergonomicRows);
          if (profile.biologicalRows) setBiologicalRows(profile.biologicalRows);
          if (profile.psychosocialRows) setPsychosocialRows(profile.psychosocialRows);
          return;
        }
      }
    } catch (e) {
      console.error('Failed to load job profile', e);
    }

    const job = jobs.find(j => j.id === jobId);
    if (job) {
      const preset = generatePresetForJob(job.title);
      setPhysicalRows(preset.physical);
      setChemicals(preset.chemicals);
    }
  };

  // Save current job profile
  const saveCurrentJobProfile = () => {
    try {
      const stored = localStorage.getItem('bipc_cohra_job_profiles');
      const allProfiles = stored ? JSON.parse(stored) : {};
      allProfiles[selectedJobId] = {
        jobId: selectedJobId,
        segId: selectedSegId,
        jobTitle: currentJob?.title,
        physicalRows,
        chemicals,
        ergonomicRows,
        biologicalRows,
        psychosocialRows,
        lastSaved: new Date().toLocaleDateString('fa-IR')
      };
      localStorage.setItem('bipc_cohra_job_profiles', JSON.stringify(allProfiles));
      setSaveNotice(`پارامترهای مواجهه و HR برای شغل «${currentJob?.title}» با موفقیت ذخیره شد.`);
      setTimeout(() => setSaveNotice(null), 4000);
    } catch (e) {
      console.error('Save failed', e);
    }
  };

  // Switch job handler
  const handleJobSelect = (jobId: string) => {
    saveCurrentJobProfile();
    setSelectedJobId(jobId);
    const targetJob = jobs.find(j => j.id === jobId);
    if (targetJob) {
      const targetSeg = segs.find(s => s.jobIds.includes(targetJob.id));
      if (targetSeg) setSelectedSegId(targetSeg.id);
    }
    loadJobProfile(jobId);
  };

  // Reset to default job preset
  const handleResetJobProfile = () => {
    if (currentJob) {
      const preset = generatePresetForJob(currentJob.title);
      setPhysicalRows(preset.physical);
      setChemicals(preset.chemicals);
      setSaveNotice(`پارامترهای شغل «${currentJob.title}» به مقادیر پیش‌فرض مرجع بازنشانی شد.`);
      setTimeout(() => setSaveNotice(null), 4000);
    }
  };

  // Sync with flowchart Step 5 measurements
  const handleSyncFromStep5 = () => {
    let syncedCount = 0;
    const matchingCases = cases.filter(c => 
      c.organization.jobId === selectedJobId || 
      c.activitiesAndSeg.segId === selectedSegId ||
      c.organization.jobTitle === currentJob?.title
    );

    if (matchingCases.length === 0) {
      setSaveNotice(`پرونده‌ای در گام‌های فلوچارت برای شغل «${currentJob?.title}» یافت نشد.`);
      setTimeout(() => setSaveNotice(null), 4000);
      return;
    }

    matchingCases.forEach(c => {
      const { measuredValue, unit, oelStandardLimit, existingControls } = c.dataAndMeasurements;
      const hazardName = c.identifiedHazards?.hazardName || '';
      if (!measuredValue) return;

      // Match physical
      setPhysicalRows(prev => prev.map(p => {
        if (hazardName.includes(p.factor) || p.factor.includes(hazardName) || (hazardName.includes('صوت') && p.factor.includes('صوت'))) {
          syncedCount++;
          const er = Number(c.riskCalculation.score) || p.initialER;
          const hr = p.initialHR;
          const res = calcRiskScoreAndLevel(er, hr);
          return {
            ...p,
            measuredExposure: measuredValue,
            oelTwa: oelStandardLimit || p.oelTwa,
            initialER: er,
            initialRR: res.score,
            initialRL: res.level,
            recommendedControls: existingControls.length > 0 ? existingControls.join('، ') : p.recommendedControls
          };
        }
        return p;
      }));

      // Match chemical
      setChemicals(prev => prev.map(chem => {
        if (hazardName.toLowerCase().includes(chem.name.toLowerCase()) || chem.name.toLowerCase().includes(hazardName.toLowerCase())) {
          syncedCount++;
          return {
            ...chem,
            isAssessedForJob: true,
            recommendedControls: existingControls.length > 0 ? existingControls.join('، ') : chem.recommendedControls
          };
        }
        return chem;
      }));
    });

    setSaveNotice(`${syncedCount} پارامتر مواجهه با موفقیت از پرونده‌های فلوچارت (گام ۵) همگام‌سازی شد.`);
    setTimeout(() => setSaveNotice(null), 4500);
  };

  // Row update handlers for inline editing
  const updatePhysicalRow = (idx: number, field: keyof PhysicalHazardRow, value: any) => {
    setPhysicalRows(prev => {
      const copy = [...prev];
      const row = { ...copy[idx], [field]: value };
      if (field === 'initialER' || field === 'initialHR') {
        const er = field === 'initialER' ? Number(value) : row.initialER;
        const hr = field === 'initialHR' ? Number(value) : row.initialHR;
        const res = calcRiskScoreAndLevel(er, hr);
        row.initialRR = res.score;
        row.initialRL = res.level;
      }
      if (field === 'residualER' || field === 'residualHR') {
        const er = field === 'residualER' ? Number(value) : row.residualER;
        const hr = field === 'residualHR' ? Number(value) : row.residualHR;
        const res = calcRiskScoreAndLevel(er, hr);
        row.residualRR = res.score;
        row.residualRL = res.level;
      }
      copy[idx] = row;
      return copy;
    });
  };

  const updateChemicalItem = (id: number, field: keyof ChemicalCbItem, value: any) => {
    setChemicals(prev => {
      return prev.map(c => {
        if (c.id !== id) return c;
        const chem = { ...c, [field]: value };
        if (field === 'hr' || field === 'er') {
          const hr = field === 'hr' ? Number(value) : chem.hr;
          const er = field === 'er' ? Number(value) : chem.er;
          const res = calcRiskScoreAndLevel(er, hr);
          chem.initialScore = res.score;
          chem.initialLevel = res.level;
        }
        return chem;
      });
    });
  };

  const updateErgonomicRow = (idx: number, field: keyof ErgonomicHazardRow, value: any) => {
    setErgonomicRows(prev => {
      const copy = [...prev];
      const row = { ...copy[idx], [field]: value };
      if (field === 'initialER' || field === 'initialHR') {
        const er = field === 'initialER' ? Number(value) : row.initialER;
        const hr = field === 'initialHR' ? Number(value) : row.initialHR;
        const res = calcRiskScoreAndLevel(er, hr);
        row.initialRR = res.score;
        row.initialRL = res.level;
      }
      if (field === 'residualER' || field === 'residualHR') {
        const er = field === 'residualER' ? Number(value) : row.residualER;
        const hr = field === 'residualHR' ? Number(value) : row.residualHR;
        const res = calcRiskScoreAndLevel(er, hr);
        row.residualRR = res.score;
        row.residualRL = res.level;
      }
      copy[idx] = row;
      return copy;
    });
  };

  // Calculate Distribution Statistics (PDF Page 3 Matrix)
  const calcStats = () => {
    type MatrixRiskLevel = 'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز';
    interface MatrixCategoryStat {
      veryHigh: number;
      moderate: number;
      low: number;
      negligible: number;
      total: number;
      byLevelNames: Record<MatrixRiskLevel, string[]>;
    }

    const collectStats = (
      items: Array<{ name: string; level: string }>
    ): MatrixCategoryStat => {
      const c: MatrixCategoryStat = {
        veryHigh: 0,
        moderate: 0,
        low: 0,
        negligible: 0,
        total: items.length,
        byLevelNames: {
          'خیلی بالا': [],
          'متوسط': [],
          'پایین': [],
          'ناچیز': []
        }
      };
      for (const item of items) {
        const normalizedLevel: MatrixRiskLevel =
          item.level === 'خیلی بالا' ||
          item.level === 'متوسط' ||
          item.level === 'پایین' ||
          item.level === 'ناچیز'
            ? item.level
            : 'ناچیز';
        c.byLevelNames[normalizedLevel].push(item.name);
        if (normalizedLevel === 'خیلی بالا') c.veryHigh++;
        else if (normalizedLevel === 'متوسط') c.moderate++;
        else if (normalizedLevel === 'پایین') c.low++;
        else c.negligible++;
      }
      return c;
    };

    const phys = collectStats(
      physicalRows.map(r => ({ name: r.factor, level: r.initialRL }))
    );

    const assessedChems = chemicals.filter(c => !showOnlyAssessedChemicals || c.isAssessedForJob);
    const chem = collectStats(
      assessedChems.map(c => ({ name: c.name, level: c.initialLevel }))
    );

    const other = collectStats([
      ...ergonomicRows.map(r => ({ name: `ارگونومی: ${r.factor}`, level: r.initialRL })),
      ...biologicalRows.map(r => ({ name: `بیولوژیکی: ${r.factor}`, level: r.initialRL })),
      ...psychosocialRows.map(r => ({ name: `استرس شغلی: ${r.dimension}`, level: r.initialRL }))
    ]);

    const overall: MatrixCategoryStat = {
      veryHigh: phys.veryHigh + chem.veryHigh + other.veryHigh,
      moderate: phys.moderate + chem.moderate + other.moderate,
      low: phys.low + chem.low + other.low,
      negligible: phys.negligible + chem.negligible + other.negligible,
      total: phys.total + chem.total + other.total,
      byLevelNames: {
        'خیلی بالا': [...phys.byLevelNames['خیلی بالا'], ...chem.byLevelNames['خیلی بالا'], ...other.byLevelNames['خیلی بالا']],
        'متوسط': [...phys.byLevelNames['متوسط'], ...chem.byLevelNames['متوسط'], ...other.byLevelNames['متوسط']],
        'پایین': [...phys.byLevelNames['پایین'], ...chem.byLevelNames['پایین'], ...other.byLevelNames['پایین']],
        'ناچیز': [...phys.byLevelNames['ناچیز'], ...chem.byLevelNames['ناچیز'], ...other.byLevelNames['ناچیز']]
      }
    };

    return { phys, chem, other, overall };
  };

  const stats = calcStats();

  const handlePrint = () => {
    window.print();
  };

  const handleExportJson = () => {
    const reportData = {
      standardDoc: 'FPC-PR-03-10',
      title: 'کاربرگ شماره ۱ : ارزیابی ریسک بهداشتی مشاغل به روش COHRA',
      organization: organization?.name || 'پالایشگاه بندر امام خمینی (BIPC)',
      department: currentDept?.name || 'واحد بهره‌برداری',
      jobPosition: currentJob?.title || 'اپراتور سایت',
      similarExposureGroup: currentSeg?.name || 'گروه نوبت‌کاری بهره‌برداری',
      workerCount: currentJob?.workerCount || currentSeg?.memberCount || 12,
      shiftHours: '۱۲ ساعت (نوبت‌کاری ۴ شیفت چرخشی)',
      assessmentDate: reportDate,
      statistics: stats,
      physicalAgents: physicalRows,
      chemicalControlBanding: chemicals.filter(c => c.isAssessedForJob),
      ergonomicAgents: ergonomicRows,
      biologicalAgents: biologicalRows,
      psychosocialStress: psychosocialRows,
      trainingCourses,
      signOff: {
        preparedBy: 'رئیس بهداشت صنعتی پالایشگاه بندر امام خمینی',
        reviewedBy: 'مدیریت HSE پالایشگاه بندر امام خمینی',
        approvedBy: 'مدیرعامل پالایشگاه بندر امام خمینی / نماینده مدیریت'
      }
    };

    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `COHRA_Worksheet_FPC-PR-03-10_${currentJob?.title || 'Job'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAiAutoFill = () => {
    setIsAiGenerating(true);
    setTimeout(() => {
      // Simulate intelligent autofill based on standard book formulas
      if (currentJob?.title.includes('آزمایشگاه') || currentJob?.title.includes('شیمی')) {
        // Boost chemical relevance
        setChemicals(prev => prev.map(c => {
          if ([1, 2, 3, 4, 6, 7, 18, 19, 21, 32, 40].includes(c.id)) {
            return { ...c, isAssessedForJob: true };
          }
          return { ...c, isAssessedForJob: false };
        }));
      } else {
        // Standard plant operations
        setChemicals(prev => prev.map(c => {
          if ([1, 2, 3, 4, 6, 7, 17, 19, 27, 32, 37, 40, 42, 43, 46, 52, 53].includes(c.id)) {
            return { ...c, isAssessedForJob: true };
          }
          return { ...c, isAssessedForJob: false };
        }));
      }
      setIsAiGenerating(false);
    }, 600);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/80 backdrop-blur-sm flex justify-center p-2 sm:p-4 print:p-0 print:bg-white print:static print:overflow-visible print:z-0">
      {/* Print CSS styling injection for exact A4 landscape/portrait reproduction */}
      <style>{`
        @media print {
          body {
            background: white !important;
            color: black !important;
            font-size: 11px !important;
          }
          .no-print {
            display: none !important;
          }
          .print-full {
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
          }
          .page-break {
            page-break-before: always;
            break-before: page;
          }
          table {
            border-collapse: collapse !important;
            width: 100% !important;
          }
          th, td {
            border: 1px solid #1e293b !important;
            padding: 4px 6px !important;
          }
          .bg-very-high {
            background-color: #f87171 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .bg-moderate {
            background-color: #facc15 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .bg-low {
            background-color: #4ade80 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .bg-negligible {
            background-color: #bbf7d0 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>

      <div className="bg-white text-slate-800 rounded-2xl shadow-2xl w-full max-w-7xl flex flex-col my-auto border border-slate-300 print-full overflow-hidden">
        {/* Modal Top Control Bar (Hidden in Print) */}
        <div className="no-print bg-slate-900 text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-xl shadow-md text-white">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">کاربرگ شماره ۱ : ارزیابی ریسک بهداشتی مشاغل (FPC-PR-03-10)</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/40">
                  متدولوژی جامع COHRA
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                مستند استاندارد رسمی پالایشگاه بندر امام خمینی (صفحات ۲۱ الی ۲۶)
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              onClick={handleAiAutoFill}
              disabled={isAiGenerating}
              className="flex items-center gap-2 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow transition"
              title="تکمیل هوشمند شاخص‌ها بر اساس شغل و کتاب مرجع"
            >
              <Sparkles className={`w-4 h-4 ${isAiGenerating ? 'animate-spin' : ''}`} />
              <span>{isAiGenerating ? 'در حال انطباق...' : 'تکمیل خودکار بر اساس شغل'}</span>
            </button>

            <button
              onClick={handleExportJson}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg border border-slate-700 transition"
              title="خروجی داده ساختاریافته"
            >
              <Download className="w-4 h-4" />
              <span>خروجی JSON</span>
            </button>

            <button
              onClick={handlePrint}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-md transition"
              title="چاپ به صورت فایل PDF یا پرینت رسمی"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ رسمی (Print / PDF)</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition"
              title="بستن"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter, Selection and Edit Controls Bar (Hidden in Print) */}
        <div className="no-print bg-slate-100 px-6 py-3 border-b border-slate-300 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center flex-wrap gap-4">
            <div className="flex items-center gap-2">
              <label className="font-bold text-slate-700 flex items-center gap-1">
                <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                شغل مورد ارزیابی:
              </label>
              <select
                value={selectedJobId}
                onChange={(e) => handleJobSelect(e.target.value)}
                className="bg-white border border-slate-300 rounded px-2.5 py-1 text-xs font-bold text-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
              >
                {jobs.map(j => (
                  <option key={j.id} value={j.id}>
                    {j.title} ({j.departmentName})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label className="font-bold text-slate-700 flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-purple-600" />
                گروه مواجهه مشابه (SEG):
              </label>
              <select
                value={selectedSegId}
                onChange={(e) => setSelectedSegId(e.target.value)}
                className="bg-white border border-slate-300 rounded px-2.5 py-1 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-purple-500"
              >
                {segs.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label className="font-bold text-slate-700 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                تاریخ ارزیابی:
              </label>
              <input 
                type="text" 
                value={reportDate} 
                onChange={(e) => setReportDate(e.target.value)}
                className="bg-white border border-slate-300 rounded px-2 py-1 text-xs w-28 text-center font-mono"
              />
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              onClick={() => setIsEditMode(!isEditMode)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-sm ${
                isEditMode
                  ? 'bg-amber-600 text-white ring-2 ring-amber-300 hover:bg-amber-700'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
              }`}
              title="ویرایش زنده مقادیر سنجش، حد OEL و رتبه‌های HR/ER این شغل"
            >
              <SlidersHorizontal className={`w-3.5 h-3.5 ${isEditMode ? 'text-white' : 'text-amber-600'}`} />
              <span>{isEditMode ? 'حالت ویرایش فعال است' : 'ویرایش مقادیر مواجهه و HR شغل'}</span>
            </button>

            {isEditMode && (
              <>
                <button
                  onClick={saveCurrentJobProfile}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition shadow"
                  title="ذخیره پارامترهای مواجهه این شغل در حافظه سیستم"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>ذخیره مقادیر شغل</span>
                </button>

                <button
                  onClick={handleSyncFromStep5}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold transition shadow"
                  title="دریافت مقادیر اندازه‌گیری‌شده از پرونده‌های فلوچارت (گام ۵)"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>فراخوانی از گام ۵ فلوچارت</span>
                </button>

                <button
                  onClick={handleResetJobProfile}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-medium transition"
                  title="بازنشانی به مقادیر پیش‌فرض مرجع"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>پیش‌فرض</span>
                </button>
              </>
            )}

            <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium mr-2">
              <input 
                type="checkbox" 
                checked={showOnlyAssessedChemicals} 
                onChange={(e) => setShowOnlyAssessedChemicals(e.target.checked)}
                className="rounded text-blue-600 focus:ring-blue-500"
              />
              <span>فقط مواد دارای مواجهه ({chemicals.filter(c => c.isAssessedForJob).length})</span>
            </label>
          </div>
        </div>

        {/* Save/Notification Banner */}
        {saveNotice && (
          <div className="no-print bg-emerald-50 border-b border-emerald-300 px-6 py-2 flex items-center justify-between text-xs text-emerald-900 font-bold transition animate-fadeIn">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveNotice}</span>
            </div>
            <button onClick={() => setSaveNotice(null)} className="text-emerald-700 hover:text-emerald-900">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Scrollable Printable Document Body */}
        <div className="overflow-y-auto max-h-[calc(90vh-140px)] p-6 sm:p-10 font-sans text-right print:overflow-visible print:max-h-none print:p-0">
          
          {/* ======================================================== */}
          {/* PAGE 1: HEADER + CONTROL BANDING MATRIX + DEMOGRAPHICS + PHYSICAL AGENTS */}
          {/* ======================================================== */}
          <div className="border-2 border-slate-900 mb-8 p-1 bg-white print:border-black">
            
            {/* Standard Corporate Header Box (Matches PDF Page 1) */}
            <div className="border border-slate-900 grid grid-cols-12 text-center text-xs font-bold divide-x divide-x-reverse divide-slate-900 bg-slate-50 print:bg-white">
              <div className="col-span-3 p-3 flex flex-col justify-center items-center gap-1 text-[11px]">
                <span className="text-slate-900 font-extrabold text-sm">پالایشگاه بندر امام خمینی</span>
                <span className="text-blue-900 font-bold">اداره سلامت، ایمنی و محیط زیست (HSE)</span>
                <span className="text-[10px] text-slate-600 font-mono">Bandar Imam Refinery - BIPC</span>
              </div>
              <div className="col-span-6 p-3 flex flex-col justify-center items-center">
                <span className="text-base sm:text-lg font-black text-slate-900">روش اجرایی شناسایی و ارزیابی ریسک خطرات بهداشت حرفه‌ای</span>
                <span className="text-xs text-slate-700 mt-1 font-semibold">پایش و کنترل مواجهات شغلی صنایع پتروشیمی</span>
              </div>
              <div className="col-span-3 p-3 flex flex-col justify-center text-right text-[11px] space-y-1">
                <div><span className="text-slate-600">شماره مدرک: </span><span className="font-mono font-bold text-slate-900">FPC-PR-03-10</span></div>
                <div><span className="text-slate-600">صفحه: </span><span className="font-mono font-bold text-slate-900">۲۱ از ۲۶</span></div>
                <div><span className="text-slate-600">ویرایش: </span><span className="font-mono font-bold text-slate-900">۰۲</span></div>
              </div>
            </div>

            {/* Matrix Section from Page 1 (Control Banding Decision Matrix) */}
            <div className="p-3 border-t border-slate-900 bg-white">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-800">ماتریس غربالگری ریسک مواد شیمیایی (Chemical Control Banding Matrix):</span>
                <span className="text-[11px] text-slate-500">منطبق بر دستورالعمل FPC-PR-03-10</span>
              </div>

              {/* Matrix Layout */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-[10px] font-bold">
                {/* Band 3 */}
                <div className="border border-slate-400 rounded p-1.5 bg-slate-50">
                  <div className="text-slate-800 font-black mb-1">گروه خطر ۳ (Hazard Group C)</div>
                  <div className="grid grid-cols-4 gap-0.5 text-white">
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱ (کم)</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۲</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱ (متوسط)</span>
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱ (زیاد)</span>
                  </div>
                </div>

                {/* Band 4 */}
                <div className="border border-slate-400 rounded p-1.5 bg-slate-50">
                  <div className="text-slate-800 font-black mb-1">گروه خطر ۴ (Hazard Group D)</div>
                  <div className="grid grid-cols-4 gap-0.5 text-white">
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۲</span>
                    <span className="bg-emerald-500 py-0.5 text-slate-900">۱</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳ (کم)</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳ (متوسط)</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳ (زیاد)</span>
                  </div>
                </div>

                {/* Band 5 */}
                <div className="border border-slate-400 rounded p-1.5 bg-slate-50">
                  <div className="text-slate-800 font-black mb-1">گروه خطر ۵ (Hazard Group E - ویژه)</div>
                  <div className="grid grid-cols-4 gap-0.5 text-white">
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-red-500 py-0.5">۴</span>
                    <span className="bg-amber-400 py-0.5 text-slate-900">۳ (کم)</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۴ (متوسط)</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۵</span>
                    <span className="bg-red-500 py-0.5">۴ (زیاد)</span>
                  </div>
                </div>
              </div>
              <div className="text-[10px] text-center font-bold text-red-700 mt-1">
                * برای تمام موادی که در گروه خطر ۵ قرار دارند (مانند بنزن، هیدرازین، سیلیس)، سطح نهایی ریسک برابر ۵ تعیین می‌شود.
              </div>
            </div>

            {/* Worksheet Title Block */}
            <div className="bg-sky-900 text-white p-2.5 text-center font-black text-sm border-t border-slate-900">
              کاربرگ شماره ۱ : ارزیابی ریسک بهداشتی مشاغل به روش COHRA
            </div>

            {/* Job Demographic Table (Matches Page 1 Layout) */}
            <div className="border-t border-slate-900 grid grid-cols-12 text-xs divide-x divide-x-reverse divide-slate-900">
              <div className="col-span-8 grid grid-cols-2 divide-x divide-x-reverse divide-slate-900">
                <div className="p-2 flex justify-between border-b border-slate-900">
                  <span className="font-bold text-slate-700">نام شغل:</span>
                  <span className="font-extrabold text-blue-900">{currentJob?.title || 'اپراتور سایت'}</span>
                </div>
                <div className="p-2 flex justify-between border-b border-slate-900">
                  <span className="font-bold text-slate-700">واحد / بخش:</span>
                  <span className="font-bold text-slate-900">{currentDept?.name || 'بهره‌برداری / آب و برق و بخار'}</span>
                </div>
                <div className="p-2 flex justify-between border-b border-slate-900">
                  <span className="font-bold text-slate-700">میانگین ساعات کاری شیفت:</span>
                  <span className="font-bold text-slate-900">۱۲ ساعت (نوبت‌کاری گردشی)</span>
                </div>
                <div className="p-2 flex justify-between border-b border-slate-900">
                  <span className="font-bold text-slate-700">ماهیت کاری:</span>
                  <span className="font-bold text-slate-900">نوبت‌کاری (چهار شیفت ۲۴/۷)</span>
                </div>
                <div className="p-2 flex justify-between">
                  <span className="font-bold text-slate-700">تعداد کارکنان شاغل در این شغل:</span>
                  <span className="font-bold text-slate-900">{currentJob?.workerCount || 12} نفر</span>
                </div>
                <div className="p-2 flex justify-between">
                  <span className="font-bold text-slate-700">تاریخ ارزیابی:</span>
                  <span className="font-bold text-slate-900 font-mono">{reportDate}</span>
                </div>
              </div>
              <div className="col-span-4 p-3 flex flex-col justify-center items-center bg-slate-50 text-center">
                <span className="font-bold text-slate-800 text-xs">اداره HSE</span>
                <span className="font-bold text-blue-800 text-xs mt-1">واحد بهداشت صنعتی</span>
                <div className="mt-2 text-[11px] text-slate-600">
                  <span>کد گروه مواجهه مشابه (SEG): </span>
                  <span className="font-bold text-slate-900 font-mono">{currentSeg?.code || 'SEG-FPC-01'}</span>
                </div>
              </div>
            </div>

            {/* Section A: Physical Hazards Table (Page 1) */}
            <div className="border-t border-slate-900">
              <div className="bg-amber-100 font-extrabold text-xs text-amber-950 p-2 text-center border-b border-slate-900">
                عوامل زیان‌آور فیزیکی
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-center text-[10.5px] border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                      <th className="p-1.5 w-24">عامل فیزیکی</th>
                      <th className="p-1.5 w-44">پیامد</th>
                      <th className="p-1.5 w-16">میزان مواجهه</th>
                      <th className="p-1.5 w-16">OEL (TWA)</th>
                      <th className="p-1.5 w-16">AL (TWA)</th>
                      <th className="p-1 bg-amber-50" colSpan={4}>ارزیابی ریسک اولیه</th>
                      <th className="p-1.5 min-w-[200px]">اقدامات کنترلی پیشنهادی</th>
                      <th className="p-1 bg-emerald-50" colSpan={4}>ارزیابی ریسک باقی‌مانده</th>
                    </tr>
                    <tr className="bg-slate-200 text-slate-700 text-[9.5px] border-b border-slate-900 divide-x divide-x-reverse divide-slate-300">
                      <th colSpan={5} className="py-0.5">مشخصات عوامل زیان‌آور / شاخص ارزیابی</th>
                      <th className="py-0.5 px-1 bg-amber-50">ER</th>
                      <th className="py-0.5 px-1 bg-amber-50">HR</th>
                      <th className="py-0.5 px-1 bg-amber-50">امتیاز</th>
                      <th className="py-0.5 px-1 bg-amber-50">سطح RL</th>
                      <th className="py-0.5">برنامه کنترل مهندسی و مدیریتی</th>
                      <th className="py-0.5 px-1 bg-emerald-50">ER</th>
                      <th className="py-0.5 px-1 bg-emerald-50">HR</th>
                      <th className="py-0.5 px-1 bg-emerald-50">امتیاز</th>
                      <th className="py-0.5 px-1 bg-emerald-50">سطح RL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 text-slate-900">
                    {physicalRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300 leading-tight">
                        <td className="p-1 font-bold text-right pr-2 bg-slate-50">
                          {row.factor} <span className="text-[9px] text-slate-500 font-normal">({row.unit})</span>
                        </td>
                        <td className="p-1 text-right text-[10px] text-slate-700">{row.consequence}</td>
                        <td className="p-1 font-mono font-bold">
                          {isEditMode ? (
                            <input 
                              type="text"
                              value={row.measuredExposure}
                              onChange={(e) => updatePhysicalRow(idx, 'measuredExposure', e.target.value)}
                              className="w-14 text-center font-mono font-bold bg-amber-50 border border-amber-400 rounded px-1 py-0.5 text-[10px] focus:outline-none focus:ring-1 focus:ring-blue-500"
                            />
                          ) : (
                            row.measuredExposure
                          )}
                        </td>
                        <td className="p-1 font-mono text-slate-600">
                          {isEditMode ? (
                            <input 
                              type="text"
                              value={row.oelTwa}
                              onChange={(e) => updatePhysicalRow(idx, 'oelTwa', e.target.value)}
                              className="w-12 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[10px]"
                            />
                          ) : (
                            row.oelTwa
                          )}
                        </td>
                        <td className="p-1 font-mono text-slate-600">
                          {isEditMode ? (
                            <input 
                              type="text"
                              value={row.alTwa}
                              onChange={(e) => updatePhysicalRow(idx, 'alTwa', e.target.value)}
                              className="w-12 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[10px]"
                            />
                          ) : (
                            row.alTwa
                          )}
                        </td>
                        
                        {/* Initial Risk */}
                        <td className="p-1 font-mono bg-amber-50/50">
                          {isEditMode ? (
                            <select
                              value={row.initialER}
                              onChange={(e) => updatePhysicalRow(idx, 'initialER', Number(e.target.value))}
                              className="font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px] py-0.5"
                            >
                              {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                          ) : (
                            row.initialER
                          )}
                        </td>
                        <td className="p-1 font-mono bg-amber-50/50">
                          {isEditMode ? (
                            <select
                              value={row.initialHR}
                              onChange={(e) => updatePhysicalRow(idx, 'initialHR', Number(e.target.value))}
                              className="font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px] py-0.5"
                            >
                              {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                          ) : (
                            row.initialHR
                          )}
                        </td>
                        <td className="p-1 font-mono font-bold bg-amber-50/50">{row.initialRR}</td>
                        <td className={`p-1 font-bold text-[9px] ${
                          row.initialRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                          row.initialRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                          row.initialRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                        }`}>
                          {row.initialRL}
                        </td>

                        {/* Controls */}
                        <td className="p-1 text-right text-[10px] text-slate-800">
                          {isEditMode ? (
                            <input 
                              type="text"
                              value={row.recommendedControls}
                              onChange={(e) => updatePhysicalRow(idx, 'recommendedControls', e.target.value)}
                              className="w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                            />
                          ) : (
                            row.recommendedControls
                          )}
                        </td>

                        {/* Residual Risk */}
                        <td className="p-1 font-mono bg-emerald-50/50">
                          {isEditMode ? (
                            <select
                              value={row.residualER}
                              onChange={(e) => updatePhysicalRow(idx, 'residualER', Number(e.target.value))}
                              className="font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px] py-0.5"
                            >
                              {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                          ) : (
                            row.residualER
                          )}
                        </td>
                        <td className="p-1 font-mono bg-emerald-50/50">
                          {isEditMode ? (
                            <select
                              value={row.residualHR}
                              onChange={(e) => updatePhysicalRow(idx, 'residualHR', Number(e.target.value))}
                              className="font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px] py-0.5"
                            >
                              {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                          ) : (
                            row.residualHR
                          )}
                        </td>
                        <td className="p-1 font-mono font-bold bg-emerald-50/50">{row.residualRR}</td>
                        <td className={`p-1 font-bold text-[9px] ${
                          row.residualRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                          row.residualRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                          row.residualRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                        }`}>
                          {row.residualRL}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

          {/* ======================================================== */}
          {/* PAGE 2: CHEMICAL HAZARDS TABLE (CHEMICAL CONTROL BANDING - 55 SUBSTANCES) */}
          {/* ======================================================== */}
          <div className="border-2 border-slate-900 mb-8 p-1 bg-white print:border-black page-break">
            
            {/* Header Box on Page 2 */}
            <div className="border border-slate-900 grid grid-cols-12 text-center text-xs font-bold divide-x divide-x-reverse divide-slate-900 bg-slate-50 print:bg-white mb-1">
              <div className="col-span-3 p-2 text-center">
                <span className="font-bold text-slate-800">پالایشگاه بندر امام خمینی</span>
              </div>
              <div className="col-span-6 p-2 text-center">
                <span className="font-black text-slate-900">روش اجرایی شناسایی و ارزیابی ریسک خطرات بهداشت حرفه‌ای</span>
              </div>
              <div className="col-span-3 p-2 flex justify-between px-3 text-[10.5px]">
                <span>شماره: <strong className="font-mono">FPC-PR-03-10</strong></span>
                <span>صفحه: <strong className="font-mono">۲۲ از ۲۶</strong></span>
                <span>ویرایش: <strong className="font-mono">۰۲</strong></span>
              </div>
            </div>

            {/* Chemical CB Title */}
            <div className="bg-amber-200 font-black text-xs text-amber-950 p-2 text-center border border-slate-900 mb-1">
              مواد زیان‌آور شیمیایی (CB) - ارزیابی نیمه‌کمی و غربالگری ریسک به روش کنترل باندینگ
            </div>

            {/* Chemical Table */}
            <div className="overflow-x-auto border border-slate-900">
              <table className="w-full text-center text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-900 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                    <th className="p-1 w-8">ردیف</th>
                    <th className="p-1 w-44">نام مواد شیمیایی</th>
                    <th className="p-1 w-28">Hazard Code</th>
                    <th className="p-1 w-20">دمای جوش / فیزیکی</th>
                    <th className="p-1 w-24">مقدار مصرف</th>
                    <th className="p-1 w-24">درجه فراریت / غبارزایی</th>
                    <th className="p-1 w-10">HR</th>
                    <th className="p-1 w-10">ER</th>
                    <th className="p-1 w-12 bg-amber-50">امتیاز (RS)</th>
                    <th className="p-1 w-16 bg-amber-50">سطح ریسک (RL) اولیه</th>
                    <th className="p-1 min-w-[200px]">اقدامات کنترلی پیشنهادی مواد شیمیایی (CB)</th>
                    <th className="p-1 w-12 bg-emerald-50">امتیاز باقی‌مانده</th>
                    <th className="p-1 w-16 bg-emerald-50">سطح باقی‌مانده</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {chemicals
                    .filter(c => !showOnlyAssessedChemicals || c.isAssessedForJob)
                    .map((chem) => (
                      <tr key={chem.id} className="hover:bg-amber-50/40 divide-x divide-x-reverse divide-slate-300 leading-tight">
                        <td className="p-1 font-mono text-slate-600">{chem.id}</td>
                        <td className="p-1 font-bold text-right text-slate-900 pr-2">
                          <div className="flex items-center gap-1">
                            {isEditMode && (
                              <input 
                                type="checkbox"
                                checked={chem.isAssessedForJob}
                                onChange={(e) => updateChemicalItem(chem.id, 'isAssessedForJob', e.target.checked)}
                                className="rounded text-blue-600 focus:ring-blue-500 ml-1 shrink-0"
                                title="تیک بزنید تا این ماده برای شغل جاری فعال شود"
                              />
                            )}
                            <span className={chem.isAssessedForJob ? 'text-slate-900 font-bold' : 'text-slate-400 font-normal line-through'}>
                              {chem.name}
                            </span>
                          </div>
                        </td>
                        <td className="p-1 font-mono text-[9px] text-slate-600" dir="ltr">{chem.hazardCode}</td>
                        <td className="p-1 text-[9.5px] text-slate-700">{chem.boilingPoint}</td>
                        <td className="p-1 text-[9.5px] text-slate-700">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={chem.usageAmount}
                              onChange={(e) => updateChemicalItem(chem.id, 'usageAmount', e.target.value)}
                              className="w-20 text-center bg-white border border-slate-300 rounded px-1 py-0.5 text-[9px]"
                            />
                          ) : (
                            chem.usageAmount
                          )}
                        </td>
                        <td className="p-1 text-[9.5px] text-slate-700">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={chem.volatility}
                              onChange={(e) => updateChemicalItem(chem.id, 'volatility', e.target.value)}
                              className="w-20 text-center bg-white border border-slate-300 rounded px-1 py-0.5 text-[9px]"
                            />
                          ) : (
                            chem.volatility
                          )}
                        </td>
                        <td className="p-1 font-mono font-bold">
                          {isEditMode ? (
                            <select
                              value={chem.hr}
                              onChange={(e) => updateChemicalItem(chem.id, 'hr', Number(e.target.value))}
                              className="font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px] py-0.5"
                            >
                              {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                          ) : (
                            chem.hr
                          )}
                        </td>
                        <td className="p-1 font-mono font-bold">
                          {isEditMode ? (
                            <select
                              value={chem.er}
                              onChange={(e) => updateChemicalItem(chem.id, 'er', Number(e.target.value))}
                              className="font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px] py-0.5"
                            >
                              {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                          ) : (
                            chem.er
                          )}
                        </td>
                        <td className="p-1 font-mono font-black bg-amber-50">{chem.initialScore}</td>
                        <td className={`p-1 font-bold text-[9px] ${
                          chem.initialLevel === 'خیلی بالا' ? 'bg-red-500 text-white' :
                          chem.initialLevel === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                          chem.initialLevel === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                        }`}>
                          {chem.initialLevel}
                        </td>
                        <td className="p-1 text-right text-[10px] text-slate-800">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={chem.recommendedControls}
                              onChange={(e) => updateChemicalItem(chem.id, 'recommendedControls', e.target.value)}
                              className="w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                            />
                          ) : (
                            chem.recommendedControls
                          )}
                        </td>
                        <td className="p-1 font-mono font-black bg-emerald-50">{chem.residualScore}</td>
                        <td className={`p-1 font-bold text-[9px] ${
                          chem.residualLevel === 'خیلی بالا' ? 'bg-red-500 text-white' :
                          chem.residualLevel === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                          chem.residualLevel === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                        }`}>
                          {chem.residualLevel}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            {showOnlyAssessedChemicals && (
              <div className="text-[10px] text-slate-500 mt-2 p-1.5 bg-slate-50 border border-slate-300 rounded flex justify-between items-center no-print">
                <span>تعداد کل مواد شیمیایی موجود در مرجع پالایشگاه بندر امام خمینی: ۵۵ ماده | موارد دارای مواجهه برای شغل «{currentJob?.title}»: {chemicals.filter(c => c.isAssessedForJob).length} ماده</span>
                <button 
                  onClick={() => setShowOnlyAssessedChemicals(false)}
                  className="text-blue-600 font-bold hover:underline"
                >
                  نمایش تمامی ۵۵ ماده پتروشیمی
                </button>
              </div>
            )}
          </div>

          {/* ======================================================== */}
          {/* PAGE 3: ERGONOMIC, BIOLOGICAL, PSYCHOSOCIAL STRESS, TRAINING & STATS MATRIX */}
          {/* ======================================================== */}
          <div className="border-2 border-slate-900 mb-8 p-1 bg-white print:border-black page-break">
            
            {/* Header Box on Page 3 */}
            <div className="border border-slate-900 grid grid-cols-12 text-center text-xs font-bold divide-x divide-x-reverse divide-slate-900 bg-slate-50 print:bg-white mb-2">
              <div className="col-span-3 p-2 text-center">
                <span className="font-bold text-slate-800">پالایشگاه بندر امام خمینی</span>
              </div>
              <div className="col-span-6 p-2 text-center">
                <span className="font-black text-slate-900">روش اجرایی شناسایی و ارزیابی ریسک خطرات بهداشت حرفه‌ای</span>
              </div>
              <div className="col-span-3 p-2 flex justify-between px-3 text-[10.5px]">
                <span>شماره: <strong className="font-mono">FPC-PR-03-10</strong></span>
                <span>صفحه: <strong className="font-mono">۲۳ از ۲۶</strong></span>
                <span>ویرایش: <strong className="font-mono">۰۲</strong></span>
              </div>
            </div>

            {/* Section C: Ergonomic Hazards Table */}
            <div className="border border-slate-900 mb-3">
              <div className="bg-amber-100 font-black text-xs text-amber-950 p-1.5 text-center border-b border-slate-900">
                عوامل زیان‌آور ارگونومی
              </div>
              <table className="w-full text-center text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                    <th className="p-1 w-36">عامل ارگونومی</th>
                    <th className="p-1 w-52">پیامد</th>
                    <th className="p-1 w-24">میزان مواجهه / شاخص</th>
                    <th className="p-1 w-16">حد مجاز (OEL)</th>
                    <th className="p-1 bg-amber-50" colSpan={4}>ارزیابی ریسک اولیه</th>
                    <th className="p-1 min-w-[200px]">اقدامات کنترلی پیشنهادی</th>
                    <th className="p-1 bg-emerald-50" colSpan={4}>ارزیابی ریسک باقی‌مانده</th>
                  </tr>
                  <tr className="bg-slate-200 text-[9px] divide-x divide-x-reverse divide-slate-300">
                    <th colSpan={4}></th>
                    <th className="py-0.5 bg-amber-50">ER</th>
                    <th className="py-0.5 bg-amber-50">HR</th>
                    <th className="py-0.5 bg-amber-50">امتیاز</th>
                    <th className="py-0.5 bg-amber-50">سطح RL</th>
                    <th></th>
                    <th className="py-0.5 bg-emerald-50">ER</th>
                    <th className="py-0.5 bg-emerald-50">HR</th>
                    <th className="py-0.5 bg-emerald-50">امتیاز</th>
                    <th className="py-0.5 bg-emerald-50">سطح RL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {ergonomicRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300 leading-tight">
                      <td className="p-1 font-bold text-right pr-2 text-slate-900">{row.factor}</td>
                      <td className="p-1 text-right text-[9.5px] text-slate-700">{row.consequence}</td>
                      <td className="p-1 font-mono text-[9.5px]">
                        {isEditMode ? (
                          <input 
                            type="text"
                            value={row.measuredExposure}
                            onChange={(e) => updateErgonomicRow(idx, 'measuredExposure', e.target.value)}
                            className="w-24 text-center font-mono font-bold bg-amber-50 border border-amber-400 rounded px-1 py-0.5 text-[9px]"
                          />
                        ) : (
                          row.measuredExposure
                        )}
                      </td>
                      <td className="p-1 font-mono text-slate-600">
                        {isEditMode ? (
                          <input 
                            type="text"
                            value={row.oelTwa}
                            onChange={(e) => updateErgonomicRow(idx, 'oelTwa', e.target.value)}
                            className="w-16 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[9px]"
                          />
                        ) : (
                          row.oelTwa
                        )}
                      </td>
                      
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.initialER}
                            onChange={(e) => updateErgonomicRow(idx, 'initialER', Number(e.target.value))}
                            className="font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px] py-0.5"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (
                          row.initialER
                        )}
                      </td>
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.initialHR}
                            onChange={(e) => updateErgonomicRow(idx, 'initialHR', Number(e.target.value))}
                            className="font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px] py-0.5"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (
                          row.initialHR
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold bg-amber-50">{row.initialRR}</td>
                      <td className={`p-1 font-bold text-[9px] ${
                        row.initialRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                        row.initialRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                        row.initialRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                      }`}>
                        {row.initialRL}
                      </td>

                      <td className="p-1 text-right text-[10px] text-slate-800">
                        {isEditMode ? (
                          <input 
                            type="text"
                            value={row.recommendedControls}
                            onChange={(e) => updateErgonomicRow(idx, 'recommendedControls', e.target.value)}
                            className="w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.recommendedControls
                        )}
                      </td>

                      <td className="p-1 font-mono bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.residualER}
                            onChange={(e) => updateErgonomicRow(idx, 'residualER', Number(e.target.value))}
                            className="font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px] py-0.5"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (
                          row.residualER
                        )}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.residualHR}
                            onChange={(e) => updateErgonomicRow(idx, 'residualHR', Number(e.target.value))}
                            className="font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px] py-0.5"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (
                          row.residualHR
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold bg-emerald-50">{row.residualRR}</td>
                      <td className={`p-1 font-bold text-[9px] ${
                        row.residualRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                        row.residualRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                        row.residualRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                      }`}>
                        {row.residualRL}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Section D: Biological Hazards Table */}
            <div className="border border-slate-900 mb-3">
              <div className="bg-amber-100 font-black text-xs text-amber-950 p-1.5 text-center border-b border-slate-900">
                عوامل زیان‌آور بیولوژیکی
              </div>
              <table className="w-full text-center text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                    <th className="p-1 w-32">عامل بیولوژیکی</th>
                    <th className="p-1 w-64">مشخصات عوامل زیان‌آور / شاخص ارزیابی</th>
                    <th className="p-1 bg-amber-50" colSpan={4}>ارزیابی ریسک اولیه</th>
                    <th className="p-1 min-w-[200px]">اقدامات کنترلی پیشنهادی</th>
                    <th className="p-1 bg-emerald-50" colSpan={4}>ارزیابی ریسک باقی‌مانده</th>
                  </tr>
                  <tr className="bg-slate-200 text-[9px] divide-x divide-x-reverse divide-slate-300">
                    <th colSpan={2}></th>
                    <th className="py-0.5 bg-amber-50">شدت</th>
                    <th className="py-0.5 bg-amber-50">احتمال</th>
                    <th className="py-0.5 bg-amber-50">نمره ریسک</th>
                    <th className="py-0.5 bg-amber-50">سطح RL</th>
                    <th></th>
                    <th className="py-0.5 bg-emerald-50">شدت</th>
                    <th className="py-0.5 bg-emerald-50">احتمال</th>
                    <th className="py-0.5 bg-emerald-50">نمره ریسک</th>
                    <th className="py-0.5 bg-emerald-50">سطح RL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {biologicalRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300 leading-tight">
                      <td className="p-1 font-bold text-right pr-2 text-slate-900">{row.factor}</td>
                      <td className="p-1 text-right text-[9.5px] text-slate-700">{row.indicator}</td>

                      <td className="p-1 font-mono bg-amber-50">{row.severity}</td>
                      <td className="p-1 font-mono bg-amber-50">{row.probability}</td>
                      <td className="p-1 font-mono font-bold bg-amber-50">{row.initialScore}</td>
                      <td className={`p-1 font-bold text-[9px] ${
                        row.initialRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                        row.initialRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                        row.initialRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                      }`}>
                        {row.initialRL}
                      </td>

                      <td className="p-1 text-right text-[10px] text-slate-800">{row.recommendedControls}</td>

                      <td className="p-1 font-mono bg-emerald-50">{row.residualSeverity}</td>
                      <td className="p-1 font-mono bg-emerald-50">{row.residualProbability}</td>
                      <td className="p-1 font-mono font-bold bg-emerald-50">{row.residualScore}</td>
                      <td className={`p-1 font-bold text-[9px] ${
                        row.residualRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                        row.residualRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                        row.residualRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                      }`}>
                        {row.residualRL}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Section E: Psychosocial Stress Table (7 Dimensions of HSE MS) */}
            <div className="border border-slate-900 mb-3">
              <div className="bg-amber-100 font-black text-xs text-amber-950 p-1.5 text-center border-b border-slate-900">
                استرس شغلی (پرسشنامه ۷ بعدی استرس شغلی استاندارد HSE)
              </div>
              <table className="w-full text-center text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                    <th className="p-1 w-32">بعد استرس شغلی</th>
                    <th className="p-1 w-64">شرح مشخصات و منبع استرس در محیط کار</th>
                    <th className="p-1 bg-amber-50" colSpan={3}>ارزیابی ریسک اولیه</th>
                    <th className="p-1 min-w-[200px]">اقدامات کنترلی پیشنهادی</th>
                    <th className="p-1 bg-emerald-50" colSpan={2}>ارزیابی ریسک باقی‌مانده</th>
                  </tr>
                  <tr className="bg-slate-200 text-[9px] divide-x divide-x-reverse divide-slate-300">
                    <th colSpan={2}></th>
                    <th className="py-0.5 bg-amber-50">رتبه خطر</th>
                    <th className="py-0.5 bg-amber-50">نمره نامطلوب</th>
                    <th className="py-0.5 bg-amber-50">سطح RL</th>
                    <th></th>
                    <th className="py-0.5 bg-emerald-50">نمره ریسک</th>
                    <th className="py-0.5 bg-emerald-50">سطح RL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {psychosocialRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300 leading-tight">
                      <td className="p-1 font-bold text-right pr-2 text-slate-900">{row.dimension}</td>
                      <td className="p-1 text-right text-[9.5px] text-slate-700">{row.description}</td>

                      <td className="p-1 font-mono bg-amber-50">{row.hr}</td>
                      <td className="p-1 font-mono font-bold bg-amber-50">{row.score}</td>
                      <td className={`p-1 font-bold text-[9px] ${
                        row.initialRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                        row.initialRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                        row.initialRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                      }`}>
                        {row.initialRL}
                      </td>

                      <td className="p-1 text-right text-[10px] text-slate-800">{row.recommendedControls}</td>

                      <td className="p-1 font-mono font-bold bg-emerald-50">{row.residualScore}</td>
                      <td className={`p-1 font-bold text-[9px] ${
                        row.residualRL === 'خیلی بالا' ? 'bg-red-500 text-white' :
                        row.residualRL === 'متوسط' ? 'bg-amber-400 text-slate-900' :
                        row.residualRL === 'پایین' ? 'bg-emerald-400 text-slate-900' : 'bg-emerald-200 text-slate-900'
                      }`}>
                        {row.residualRL}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Section F: Training Courses Box (Page 3 of PDF) */}
            <div className="border border-slate-900 mb-3 p-2 bg-slate-50">
              <div className="font-bold text-xs text-blue-900 mb-1 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-blue-600" />
                مهم‌ترین دوره‌های آموزشی مورد نیاز از جمله اقدامات کنترلی مختص نتایج CB:
              </div>
              <ul className="list-disc list-inside space-y-1 text-[10.5px] text-slate-800 pr-2">
                {trainingCourses.map((course, i) => (
                  <li key={i} className="leading-relaxed">{course}</li>
                ))}
              </ul>
            </div>

            {/* Section G: Frequency Distribution Matrix (Page 3 of PDF) */}
            <div className="border border-slate-900">
              <div className="bg-slate-200 font-black text-xs text-slate-900 p-1.5 text-center border-b border-slate-900">
                وضعیت نتایج ارزیابی ریسک اولیه (فراوانی و درصد) - ماتریس تجمیعی مخاطرات شغلی
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-center text-[10.5px] border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                      <th className="p-1.5 w-36" rowSpan={2}>نام عامل زیان‌آور</th>
                      <th className="p-1.5 min-w-[210px]" rowSpan={2}>نوع و عناوین خطرات دسته</th>
                      <th className="p-1 bg-red-500 text-white" colSpan={2}>خیلی بالا (Very High)</th>
                      <th className="p-1 bg-amber-400 text-slate-900" colSpan={2}>متوسط (Moderate)</th>
                      <th className="p-1 bg-emerald-400 text-slate-900" colSpan={2}>پایین (Low)</th>
                      <th className="p-1 bg-emerald-200 text-slate-900" colSpan={2}>ناچیز (Negligible)</th>
                      <th className="p-1 bg-slate-300 text-slate-900" colSpan={2}>مجموع</th>
                    </tr>
                    <tr className="bg-slate-100 text-[9.5px] font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-300">
                      <th className="py-0.5 px-2 bg-red-100 text-red-900">تعداد</th>
                      <th className="py-0.5 px-2 bg-red-100 text-red-900">درصد</th>
                      <th className="py-0.5 px-2 bg-amber-100 text-amber-900">تعداد</th>
                      <th className="py-0.5 px-2 bg-amber-100 text-amber-900">درصد</th>
                      <th className="py-0.5 px-2 bg-emerald-100 text-emerald-900">تعداد</th>
                      <th className="py-0.5 px-2 bg-emerald-100 text-emerald-900">درصد</th>
                      <th className="py-0.5 px-2 bg-emerald-50 text-emerald-800">تعداد</th>
                      <th className="py-0.5 px-2 bg-emerald-50 text-emerald-800">درصد</th>
                      <th className="py-0.5 px-2 bg-slate-200">تعداد</th>
                      <th className="py-0.5 px-2 bg-slate-200">درصد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 text-slate-900 font-mono text-[10px] tabular-nums">
                    {[
                      {
                        label: 'فیزیکی',
                        hazardTypeSummary: 'صدا، ارتعاش، تنش حرارتی (WBGT)، روشنایی، پرتوها و میدان‌های الکتریکی و مغناطیسی',
                        data: stats.phys,
                        bold: false
                      },
                      {
                        label: 'مواد شیمیایی CB',
                        hazardTypeSummary: 'مواجهه تنفسی و پوستی با مواد شیمیایی، حلال‌ها، اسیدها، قلیاها، گازها و ذرات صنعتی (کنترل باندینگ)',
                        data: stats.chem,
                        bold: false
                      },
                      {
                        label: 'ارگونومی، بیولوژی و استرس',
                        hazardTypeSummary: 'ارگونومی (حمل بار و پوسچر)، عوامل بیولوژیکی (پساب، لژیونلا، ناقلین) و استرس شغلی ۷ بعدی HSE',
                        data: stats.other,
                        bold: false
                      },
                      {
                        label: 'مجموع کل خطرات',
                        hazardTypeSummary: 'تجمیع کل مخاطرات پنج‌گانه شغلی (فیزیکی، شیمیایی، ارگونومی، بیولوژیکی و روانی-اجتماعی)',
                        data: stats.overall,
                        bold: true
                      }
                    ].map(item => {
                      const levels: Array<'خیلی بالا' | 'متوسط' | 'پایین' | 'ناچیز'> = [
                        'خیلی بالا',
                        'متوسط',
                        'پایین',
                        'ناچیز'
                      ];
                      const activeLevelEntries = levels
                        .filter(lv => item.data.byLevelNames[lv].length > 0)
                        .map(lv => `${lv}: ${item.data.byLevelNames[lv].join('، ')}`);
                      const formatPct = (val: number, tot: number) =>
                        tot > 0 ? `${((val / tot) * 100).toFixed(0)}%` : '۰%';

                      return (
                        <tr
                          key={item.label}
                          className={`divide-x divide-x-reverse divide-slate-300 font-sans ${
                            item.bold ? 'bg-slate-100 font-black' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-1.5 font-bold text-right pr-2">{item.label}</td>
                          <td className="p-1.5 font-normal text-right text-[9.5px] leading-relaxed text-slate-700">
                            <div className="font-semibold text-slate-800">{item.hazardTypeSummary}</div>
                            {!item.bold && (
                              <div className="text-slate-600 mt-0.5">
                                {activeLevelEntries.length > 0
                                  ? activeLevelEntries.join(' | ')
                                  : 'موردی برای این دسته ثبت نشده است'}
                              </div>
                            )}
                          </td>
                          <td className="p-1 font-bold font-mono text-red-700">{item.data.veryHigh}</td>
                          <td className="p-1 font-mono">{formatPct(item.data.veryHigh, item.data.total)}</td>
                          <td className="p-1 font-bold font-mono text-amber-700">{item.data.moderate}</td>
                          <td className="p-1 font-mono">{formatPct(item.data.moderate, item.data.total)}</td>
                          <td className="p-1 font-bold font-mono text-emerald-700">{item.data.low}</td>
                          <td className="p-1 font-mono">{formatPct(item.data.low, item.data.total)}</td>
                          <td className="p-1 font-bold font-mono text-emerald-600">{item.data.negligible}</td>
                          <td className="p-1 font-mono">{formatPct(item.data.negligible, item.data.total)}</td>
                          <td className="p-1 font-bold font-mono bg-slate-100">{item.data.total}</td>
                          <td className="p-1 font-mono bg-slate-100">{item.data.total > 0 ? '۱۰۰%' : '۰%'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

          {/* ======================================================== */}
          {/* PAGE 4 & 5: SIGNATURES, GOVERNANCE & RETENTION (PDF PAGES 24 & 25) */}
          {/* ======================================================== */}
          <div className="border-2 border-slate-900 p-4 bg-white print:border-black page-break">
            
            {/* Header Box on Signatures Page */}
            <div className="border border-slate-900 grid grid-cols-12 text-center text-xs font-bold divide-x divide-x-reverse divide-slate-900 bg-slate-50 print:bg-white mb-4">
              <div className="col-span-3 p-2 text-center">
                <span className="font-bold text-slate-800">پالایشگاه بندر امام خمینی</span>
              </div>
              <div className="col-span-6 p-2 text-center">
                <span className="font-black text-slate-900">روش اجرایی شناسایی و ارزیابی ریسک خطرات بهداشت حرفه‌ای</span>
              </div>
              <div className="col-span-3 p-2 flex justify-between px-3 text-[10.5px]">
                <span>شماره: <strong className="font-mono">FPC-PR-03-10</strong></span>
                <span>صفحه: <strong className="font-mono">۲۴ از ۲۶</strong></span>
                <span>ویرایش: <strong className="font-mono">۰۲</strong></span>
              </div>
            </div>

            {/* Official Responsibilities Clause (PDF Page 24 Text) */}
            <div className="border border-slate-300 rounded p-3 mb-4 bg-slate-50 text-xs leading-relaxed text-slate-700">
              <h4 className="font-bold text-slate-900 mb-1 text-sm">بند ۶ - مسئولیت‌ها و تعهدات اجرایی (FPC-PR-03-10):</h4>
              <p>• <strong>مسئولیت تهیه و بازنگری:</strong> مسئولیت تهیه و بازنگری و نظارت بر اجرای صحیح این دستورالعمل بر عهده رئیس بهداشت صنعتی پالایشگاه بندر امام خمینی می‌باشد.</p>
              <p>• <strong>مسئولیت تأیید:</strong> مسئولیت تأیید این دستورالعمل بر عهده مدیریت HSE پالایشگاه بندر امام خمینی می‌باشد.</p>
              <p>• <strong>مسئولیت تصویب:</strong> مسئولیت تصویب این دستورالعمل بر عهده مدیرعامل پالایشگاه بندر امام خمینی یا نماینده مدیریت می‌باشد.</p>
              <p>• <strong>مدت نگهداری سوابق:</strong> سوابق مربوط به شناسایی خطرات بهداشت حرفه‌ای و ارزیابی ریسک بایستی توسط بهداشت حرفه‌ای و به مدت ۵ سال نگهداری شوند.</p>
            </div>

            {/* Three Sign-Off Columns (Official Approvals) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-slate-900 p-4 text-center text-xs">
              
              {/* Box 1: Prepared */}
              <div className="border border-slate-400 p-3 rounded flex flex-col justify-between min-h-[140px] bg-slate-50">
                <div>
                  <div className="font-bold text-slate-900 text-sm">مسئولیت تهیه و بازنگری</div>
                  <div className="text-slate-600 mt-1 font-semibold">رئیس بهداشت صنعتی پالایشگاه بندر امام خمینی</div>
                </div>
                <div className="border-t border-dashed border-slate-300 pt-2 text-slate-500 text-[11px]">
                  <span>نام و امضا: </span>
                  <div className="h-10 mt-1 flex items-center justify-center font-serif text-blue-800 italic">مهندس ارزیاب بهداشت حرفه‌ای</div>
                  <span className="font-mono text-[10px]">تاریخ: {reportDate}</span>
                </div>
              </div>

              {/* Box 2: Reviewed */}
              <div className="border border-slate-400 p-3 rounded flex flex-col justify-between min-h-[140px] bg-slate-50">
                <div>
                  <div className="font-bold text-slate-900 text-sm">مسئولیت تأیید</div>
                  <div className="text-slate-600 mt-1 font-semibold">مدیریت HSE پالایشگاه بندر امام خمینی</div>
                </div>
                <div className="border-t border-dashed border-slate-300 pt-2 text-slate-500 text-[11px]">
                  <span>نام و امضا: </span>
                  <div className="h-10 mt-1 flex items-center justify-center font-serif text-blue-800 italic">مدیر سلامت، ایمنی و محیط زیست</div>
                  <span className="font-mono text-[10px]">تاریخ: {reportDate}</span>
                </div>
              </div>

              {/* Box 3: Approved */}
              <div className="border border-slate-400 p-3 rounded flex flex-col justify-between min-h-[140px] bg-slate-50">
                <div>
                  <div className="font-bold text-slate-900 text-sm">مسئولیت تصویب</div>
                  <div className="text-slate-600 mt-1 font-semibold">مدیرعامل / نماینده ارشد مدیریت</div>
                </div>
                <div className="border-t border-dashed border-slate-300 pt-2 text-slate-500 text-[11px]">
                  <span>نام و امضا و مهر شرکت: </span>
                  <div className="h-10 mt-1 flex items-center justify-center font-serif text-blue-800 italic">مهر رسمی پالایشگاه بندر امام خمینی</div>
                  <span className="font-mono text-[10px]">تاریخ: {reportDate}</span>
                </div>
              </div>

            </div>

            {/* Document Footnote */}
            <div className="mt-4 text-[10px] text-slate-500 text-center font-mono">
              سند شماره FPC-PR-03-10 - سیستم مدیریت یکپارچه IMS - ویرایش ۰۲ - پالایشگاه بندر امام خمینی
            </div>

          </div>

        </div>

      </div>
    </div>
  );
};
