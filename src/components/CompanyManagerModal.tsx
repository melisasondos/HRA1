import React, { useState } from 'react';
import { 
  Building2, 
  Plus, 
  Check, 
  Star, 
  Trash2, 
  Edit3, 
  Shield, 
  Database, 
  FileText, 
  X, 
  AlertCircle,
  Factory,
  CheckCircle2
} from 'lucide-react';
import { OrganizationInfo } from '../types';
import {
  ComboSelectInput,
  MultiPresetTextarea,
  INDUSTRY_TYPE_PRESETS,
  COMPANY_DESCRIPTION_PRESETS,
  HSE_POLICY_PRESETS
} from './PresetInputControls';
import { apiFetch } from '../services/authService';

interface CompanyManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: OrganizationInfo[];
  activeCompany: OrganizationInfo | null;
  onSelectCompany: (company: OrganizationInfo) => void;
  onRefreshCompanies: () => Promise<void>;
}

const INDUSTRY_TYPES = [
  'پتروشیمی و پالایشگاه',
  'پالایشگاه نفت خام و گاز',
  'صنایع فولاد و ذوب فلزات',
  'صنایع خودروسازی و قطعه‌سازی',
  'صنایع سیمان و مصالح ساختمانی',
  'صنایع داروسازی و شیمیایی',
  'معادن و صنایع معدنی',
  'نیروگاه‌های حرارتی و برق',
  'صنایع غذایی و دارویی',
  'سایر صنایع و خدمات عمومی'
];

export const CompanyManagerModal: React.FC<CompanyManagerModalProps> = ({
  isOpen,
  onClose,
  companies,
  activeCompany,
  onSelectCompany,
  onRefreshCompanies
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<OrganizationInfo>>({
    name: '',
    code: '',
    industryType: 'پتروشیمی و پالایشگاه',
    description: '',
    docPrefix: '',
    hsePolicy: '',
    isDefault: false
  });
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleStartAdd = () => {
    setEditingId(null);
    setFormData({
      id: `ORG-${Date.now().toString().slice(-4)}`,
      name: '',
      code: '',
      industryType: 'پتروشیمی و پالایشگاه',
      description: '',
      docPrefix: 'HRA',
      hsePolicy: '',
      isDefault: false
    });
    setIsAdding(true);
    setErrorMsg(null);
  };

  const handleStartEdit = (org: OrganizationInfo) => {
    setEditingId(org.id);
    setFormData({ ...org });
    setIsAdding(true);
    setErrorMsg(null);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim()) {
      setErrorMsg('نام شرکت / مجتمع صنعتی الزامی است.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch('/api/organizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'خطا در ثبت شرکت');
      }

      setSuccessMsg('اطلاعات شرکت با موفقیت در پایگاه داده PostgreSQL سرور ذخیره شد.');
      setTimeout(() => setSuccessMsg(null), 3000);
      setIsAdding(false);
      setEditingId(null);
      await onRefreshCompanies();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در ذخیره‌سازی شرکت');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetDefault = async (orgId: string) => {
    try {
      const res = await apiFetch(`/api/organizations/${orgId}/set-default`, {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.organization) {
          onSelectCompany(data.organization);
        }
        await onRefreshCompanies();
      }
    } catch (_e) {}
  };

  const handleDelete = async (orgId: string, orgName: string) => {
    if (orgId === 'ORG-BIPC') {
      alert('شرکت پیش‌فرض پتروشیمی بندر امام خمینی (BIPC) قابل حذف نیست.');
      return;
    }

    if (!window.confirm(`آیا از حذف شرکت «${orgName}» اطمینان دارید؟`)) return;

    try {
      const res = await apiFetch(`/api/organizations/${orgId}`, {
        method: 'DELETE'
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'خطا در حذف');
      }
      await onRefreshCompanies();
    } catch (err: any) {
      alert(err.message || 'خطا در حذف شرکت');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh] text-slate-800 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 text-white p-6 flex items-center justify-between border-b border-indigo-800/40">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600/30 border border-indigo-400/30 flex items-center justify-center text-white shadow-inner">
              <Factory className="w-6 h-6 text-indigo-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black">مدیریت شرکت‌ها و صنایع (Multi-Company HRA)</h2>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono px-2 py-0.5 rounded-full">
                  PostgreSQL Local Disk
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                قابلیت تعمیم و استفاده از سامانه ارزیابی ریسک بهداشت حرفه‌ای (HRA) برای هر صنعت یا شرکت با پیش‌فرض پتروشیمی بندر امام خمینی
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
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {errorMsg && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-2xl text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Action Bar */}
          <div className="flex items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div>
              <div className="text-xs font-bold text-slate-700">
                تعداد شرکت‌های ثبت‌شده: <span className="font-mono text-indigo-600 font-black">{companies.length}</span> شرکت
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                شرکت فعال جاری: <strong className="text-slate-800">{activeCompany?.name || 'پتروشیمی بندر امام خمینی (BIPC)'}</strong>
              </div>
            </div>

            {!isAdding && (
              <button
                type="button"
                onClick={handleStartAdd}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow flex items-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4" />
                <span>تعریف شرکت / صنعت جدید</span>
              </button>
            )}
          </div>

          {/* Form: Add or Edit Company */}
          {isAdding && (
            <form onSubmit={handleSaveCompany} className="bg-indigo-50/50 p-5 rounded-2xl border border-indigo-100 space-y-4">
              <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
                <h3 className="text-sm font-black text-indigo-950 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  {editingId ? 'ویرایش مشخصات شرکت' : 'افزودن شرکت صنعتی جدید'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  انصراف
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نام کامل شرکت / مجتمع صنعتی *</label>
                  <input
                    type="text"
                    required
                    value={formData.name || ''}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="مثال: شرکت پتروشیمی پارس"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">نوع صنعت و حوزه فعالیت (انتخاب یا تایپ)</label>
                  <ComboSelectInput
                    value={formData.industryType || INDUSTRY_TYPES[0]}
                    onChange={(val) => setFormData({ ...formData, industryType: val })}
                    options={INDUSTRY_TYPE_PRESETS}
                    placeholder="انتخاب از لیست یا تایپ نوع صنعت..."
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">کد شناسایی سازمانی</label>
                  <input
                    type="text"
                    value={formData.code || ''}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    placeholder="مثال: PARS-CO"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">پیشوند کدهای اسناد و کاربرگ‌های HRA</label>
                  <input
                    type="text"
                    value={formData.docPrefix || ''}
                    onChange={(e) => setFormData({ ...formData, docPrefix: e.target.value })}
                    placeholder="مثال: PARS-HRA"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white font-mono"
                  />
                </div>

                <div className="md:col-span-2">
                  <MultiPresetTextarea
                    label="شرح فعالیت‌ها و واحدهای مجتمع (انتخاب یا تایپ)"
                    value={formData.description || ''}
                    onChange={(val) => setFormData({ ...formData, description: val })}
                    options={COMPANY_DESCRIPTION_PRESETS}
                    hideCategoryFilter
                    rows={2}
                    placeholder="واحدهای فرآیندی، سایت‌های عملیاتی و حوزه کسب‌وکار شرکت..."
                    textareaClassName="text-xs"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-slate-700 font-bold mb-1">خط‌مشی و بیانیه بهداشت حرفه‌ای HSE Policy (انتخاب یا تایپ)</label>
                  <ComboSelectInput
                    value={formData.hsePolicy || ''}
                    onChange={(val) => setFormData({ ...formData, hsePolicy: val })}
                    options={HSE_POLICY_PRESETS}
                    placeholder="مثال: مدیریت مواجهه شغلی بر مبنای اصل ALARP و استانداردهای OEL"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={formData.isDefault || false}
                    onChange={(e) => setFormData({ ...formData, isDefault: e.target.checked })}
                    className="rounded text-indigo-600 focus:ring-0 w-4 h-4"
                  />
                  <span>تنظیم به عنوان شرکت فعال پیش‌فرض سیستم</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAdding(false)}
                    className="px-4 py-2 border border-slate-300 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-100"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isSaving ? 'در حال ذخیره در PostgreSQL...' : (editingId ? 'بروزرسانی شرکت' : 'ثبت شرکت در PostgreSQL')}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Companies Grid */}
          <div className="space-y-3">
            <h4 className="text-xs font-black text-slate-700">شرکت‌های تعریف‌شده در پایگاه داده PostgreSQL سرور:</h4>
            
            <div className="grid grid-cols-1 gap-3">
              {companies.map((org) => {
                const isActive = activeCompany?.id === org.id;
                return (
                  <div
                    key={org.id}
                    className={`p-4 rounded-2xl border transition-all ${
                      isActive
                        ? 'border-indigo-500 bg-indigo-50/40 shadow-sm ring-2 ring-indigo-500/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-slate-900">{org.name}</span>
                          
                          {org.id === 'ORG-BIPC' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              پیش‌فرض سیستم (BIPC)
                            </span>
                          )}

                          {org.industryType && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                              {org.industryType}
                            </span>
                          )}

                          <span className="font-mono text-[10px] text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                            کد: {org.code}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {org.description || 'بدون توضیحات تکمیلی.'}
                        </p>

                        {org.hsePolicy && (
                          <div className="text-[11px] text-indigo-700 font-medium">
                            <strong>خط‌مشی: </strong>{org.hsePolicy}
                          </div>
                        )}
                      </div>

                      {/* Controls */}
                      <div className="flex items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                        {isActive ? (
                          <span className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-xl flex items-center gap-1 shadow-sm">
                            <Check className="w-3.5 h-3.5" />
                            شرکت فعال جاری
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCompany(org);
                              onClose();
                            }}
                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition"
                          >
                            انتخاب به عنوان شرکت فعال
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleStartEdit(org)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition"
                          title="ویرایش اطلاعات شرکت"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        {org.id !== 'ORG-BIPC' && (
                          <button
                            type="button"
                            onClick={() => handleDelete(org.id, org.name)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                            title="حذف شرکت"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 p-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-600" />
            <span>اطلاعات روی هارد لوکال سرور در پوشه <code className="bg-slate-200 px-1 py-0.5 rounded text-[11px] text-slate-800">/data/postgres_local/</code> ذخیره می‌شود.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl shadow transition"
          >
            بستن
          </button>
        </div>

      </div>
    </div>
  );
};
