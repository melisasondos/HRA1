import React from 'react';
import { Sliders, X, CheckCircle2, ShieldCheck } from 'lucide-react';
import { ActiveTab } from './Navbar';

interface DeploymentRoadmapModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToTab: (tab: ActiveTab) => void;
}

export const DeploymentRoadmapModal: React.FC<DeploymentRoadmapModalProps> = ({
  isOpen,
  onClose,
  onNavigateToTab
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn text-right text-xs">
      <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-indigo-600" />
            <h2 className="text-base font-black text-slate-900">
              نقشه راه استقرار سازمانی و ماتریس مسئولیت‌ها (RACI Matrix)
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 leading-relaxed text-slate-700">
          <p>
            ماتریس مسئولیت‌های پنج‌گانه استقرار استاندارد بهداشت حرفه‌ای در شرکت پتروشیمی بندر امام (BIPC):
          </p>

          <div className="space-y-2">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <strong className="text-indigo-900 block mb-1">فاز ۱: شناسایی و ارزیابی اولیه خطرات (Responsible: ارزیاب بهداشت)</strong>
              <span>تکمیل شناسنامه شغلی، ارزیابی شیمیایی، فیزیکی و ارگونومی و ثبت پرونده‌های اولیه.</span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <strong className="text-indigo-900 block mb-1">فاز ۲: پایش بالینی و معاینات ماده ۹۲ (Accountable: پزشک معتمد طب کار)</strong>
              <span>تحلیل ادیومتری شنوایی، اسپیرومتری تنفسی، بیومارکرهای BEI و صدور گواهی رسمی تناسب شغلی.</span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <strong className="text-indigo-900 block mb-1">فاز ۳: تدوین اقدامات اصلاحی و تخصیص بودجه ALARP (Consulted: رئیس امور HSE)</strong>
              <span>اولویت‌بندی کنترل‌های مهندسی، حذف فرآیند، جایگزینی حلال‌ها و ارتقای ایمنی فرآیند.</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t">
          <button onClick={onClose} className="px-5 py-2 rounded-xl bg-slate-900 text-white font-bold">
            متوجه شدم
          </button>
        </div>
      </div>
    </div>
  );
};
