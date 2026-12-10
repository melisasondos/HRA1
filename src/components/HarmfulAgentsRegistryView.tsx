import React, { useState, useEffect, useMemo } from 'react';
import {
  Database,
  Plus,
  Search,
  Edit,
  Trash2,
  X,
  CheckCircle2,
  AlertTriangle,
  FlaskConical,
  Volume2,
  Activity,
  ShieldCheck,
  BrainCircuit,
  Copy,
  BookOpen
} from 'lucide-react';
import { FiveHazardCategory, HarmfulAgentItem } from '../types';
import { FIVE_CATEGORY_META } from '../db/jhaAndAgentsSeed';
import {
  fetchHarmfulAgents,
  createHarmfulAgent,
  updateHarmfulAgent,
  deleteHarmfulAgent
} from '../services/workflowService';
import {
  PresetOptionItem,
  UNIT_PRESETS,
  EXPOSURE_ROUTE_PRESETS,
  EXTRA_JHA_PRESETS,
  OEL_LIMIT_PRESETS,
  ComboSelectInput,
  MultiPresetTextarea,
  toLines,
  fromLines
} from './PresetInputControls';

const CATEGORY_ORDER: FiveHazardCategory[] = [
  'chemical',
  'physical',
  'ergonomic',
  'biological',
  'psychosocial'
];

const CATEGORY_ICON_MAP: Record<FiveHazardCategory, React.ElementType> = {
  chemical: FlaskConical,
  physical: Volume2,
  ergonomic: Activity,
  biological: ShieldCheck,
  psychosocial: BrainCircuit
};

const CATEGORY_STYLE_MAP: Record<
  FiveHazardCategory,
  { badge: string; activeTab: string; iconBg: string }
> = {
  chemical: {
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    activeTab: 'bg-amber-600 text-white border-amber-600',
    iconBg: 'bg-amber-50 text-amber-700'
  },
  physical: {
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    activeTab: 'bg-sky-600 text-white border-sky-600',
    iconBg: 'bg-sky-50 text-sky-700'
  },
  ergonomic: {
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    activeTab: 'bg-indigo-600 text-white border-indigo-600',
    iconBg: 'bg-indigo-50 text-indigo-700'
  },
  biological: {
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    activeTab: 'bg-emerald-600 text-white border-emerald-600',
    iconBg: 'bg-emerald-50 text-emerald-700'
  },
  psychosocial: {
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
    activeTab: 'bg-purple-600 text-white border-purple-600',
    iconBg: 'bg-purple-50 text-purple-700'
  }
};

interface AgentFormState {
  code: string;
  category: FiveHazardCategory;
  name: string;
  englishName: string;
  casOrStandard: string;
  oelLimit: string;
  unit: string;
  exposureRoute: string;
  referenceChapter: number;
  description: string;
  causesText: string;
  consequencesText: string;
  sopText: string;
  ppeText: string;
  otherControlsText: string;
  legalText: string;
  recommendationsText: string;
}


const buildEmptyForm = (category: FiveHazardCategory = 'chemical'): AgentFormState => ({
  code: '',
  category,
  name: '',
  englishName: '',
  casOrStandard: '',
  oelLimit: '',
  unit: '',
  exposureRoute: category === 'chemical' ? 'تنفسی و تماس پوستی' : category === 'physical' ? 'صوتی' : '',
  referenceChapter: category === 'chemical' ? 1 : category === 'physical' ? 8 : category === 'ergonomic' ? 11 : category === 'biological' ? 4 : 6,
  description: '',
  causesText: '',
  consequencesText: '',
  sopText: '',
  ppeText: '',
  otherControlsText: '',
  legalText: '',
  recommendationsText: ''
});


export const HarmfulAgentsRegistryView: React.FC = () => {
  const [agents, setAgents] = useState<HarmfulAgentItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<'all' | FiveHazardCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<HarmfulAgentItem | null>(null);
  const [form, setForm] = useState<AgentFormState>(buildEmptyForm('chemical'));
  const [isSaving, setIsSaving] = useState(false);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  const loadAgents = async () => {
    setIsLoading(true);
    try {
      const data = await fetchHarmfulAgents();
      setAgents(data);
    } catch (err: any) {
      showToast(err.message || 'خطا در دریافت لیست عوامل زیان‌آور', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAgents();
  }, []);

  const countsByCategory = useMemo(() => {
    const counts: Record<FiveHazardCategory, number> = {
      chemical: 0,
      physical: 0,
      ergonomic: 0,
      biological: 0,
      psychosocial: 0
    };
    agents.forEach((a) => {
      if (counts[a.category] !== undefined) counts[a.category] += 1;
    });
    return counts;
  }, [agents]);

  // Dynamic suggestion pools combining curated presets + any unique values already stored in the agents bank
  const suggestionPools = useMemo(() => {
    const mergeSingle = (presets: PresetOptionItem[], field: 'unit' | 'exposureRoute') => {
      const map = new Map<string, PresetOptionItem>();
      presets.forEach((p) => map.set(p.value, p));
      agents.forEach((a) => {
        const val = (a[field] || '').trim();
        if (val && !map.has(val)) {
          map.set(val, { value: val, category: a.category });
        }
      });
      return Array.from(map.values());
    };

    const mergeArray = (
      presets: PresetOptionItem[],
      field:
        | 'defaultCauses'
        | 'defaultConsequences'
        | 'defaultSopControls'
        | 'defaultPpeControls'
        | 'defaultOtherControls'
        | 'defaultLegalRequirements'
        | 'defaultRecommendations'
    ) => {
      const map = new Map<string, PresetOptionItem>();
      presets.forEach((p) => map.set(p.value, p));
      agents.forEach((a) => {
        (a[field] || []).forEach((item) => {
          const val = item.trim();
          if (val && !map.has(val)) {
            map.set(val, { value: val, category: a.category });
          }
        });
      });
      return Array.from(map.values());
    };

    return {
      units: mergeSingle(UNIT_PRESETS, 'unit'),
      exposureRoutes: mergeSingle(EXPOSURE_ROUTE_PRESETS, 'exposureRoute'),
      causes: mergeArray(EXTRA_JHA_PRESETS.causes, 'defaultCauses'),
      consequences: mergeArray(EXTRA_JHA_PRESETS.consequences, 'defaultConsequences'),
      sop: mergeArray(EXTRA_JHA_PRESETS.sop, 'defaultSopControls'),
      ppe: mergeArray(EXTRA_JHA_PRESETS.ppe, 'defaultPpeControls'),
      otherControls: mergeArray(EXTRA_JHA_PRESETS.otherControls, 'defaultOtherControls'),
      legal: mergeArray(EXTRA_JHA_PRESETS.legal, 'defaultLegalRequirements'),
      recommendations: mergeArray(EXTRA_JHA_PRESETS.recommendations, 'defaultRecommendations')
    };
  }, [agents]);

  const filteredAgents = useMemo(() => {
    return agents.filter((a) => {
      if (selectedCategory !== 'all' && a.category !== selectedCategory) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        a.name.toLowerCase().includes(q) ||
        (a.englishName || '').toLowerCase().includes(q) ||
        a.code.toLowerCase().includes(q) ||
        (a.casOrStandard || '').toLowerCase().includes(q) ||
        (a.description || '').toLowerCase().includes(q) ||
        a.defaultCauses.some((c) => c.toLowerCase().includes(q)) ||
        a.defaultConsequences.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [agents, selectedCategory, searchQuery]);

  const openCreateModal = (defaultCat?: FiveHazardCategory) => {
    const cat = defaultCat || (selectedCategory === 'all' ? 'chemical' : selectedCategory);
    setEditingAgent(null);
    setForm(buildEmptyForm(cat));
    setIsModalOpen(true);
  };

  const openEditModal = (agent: HarmfulAgentItem) => {
    setEditingAgent(agent);
    setForm({
      code: agent.code,
      category: agent.category,
      name: agent.name,
      englishName: agent.englishName || '',
      casOrStandard: agent.casOrStandard || '',
      oelLimit: agent.oelLimit || '',
      unit: agent.unit || '',
      exposureRoute: agent.exposureRoute || '',
      referenceChapter: agent.referenceChapter || 1,
      description: agent.description || '',
      causesText: fromLines(agent.defaultCauses),
      consequencesText: fromLines(agent.defaultConsequences),
      sopText: fromLines(agent.defaultSopControls),
      ppeText: fromLines(agent.defaultPpeControls),
      otherControlsText: fromLines(agent.defaultOtherControls),
      legalText: fromLines(agent.defaultLegalRequirements),
      recommendationsText: fromLines(agent.defaultRecommendations)
    });
    setIsModalOpen(true);
  };

  const openDuplicateModal = (agent: HarmfulAgentItem) => {
    setEditingAgent(null);
    setForm({
      code: `${agent.code}-COPY`,
      category: agent.category,
      name: `${agent.name} (کپی)`,
      englishName: agent.englishName || '',
      casOrStandard: agent.casOrStandard || '',
      oelLimit: agent.oelLimit || '',
      unit: agent.unit || '',
      exposureRoute: agent.exposureRoute || '',
      referenceChapter: agent.referenceChapter || 1,
      description: agent.description || '',
      causesText: fromLines(agent.defaultCauses),
      consequencesText: fromLines(agent.defaultConsequences),
      sopText: fromLines(agent.defaultSopControls),
      ppeText: fromLines(agent.defaultPpeControls),
      otherControlsText: fromLines(agent.defaultOtherControls),
      legalText: fromLines(agent.defaultLegalRequirements),
      recommendationsText: fromLines(agent.defaultRecommendations)
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('نام عامل زیان‌آور الزامی است.', 'error');
      return;
    }

    setIsSaving(true);
    const payload: Partial<HarmfulAgentItem> = {
      code: form.code.trim(),
      category: form.category,
      name: form.name.trim(),
      englishName: form.englishName.trim(),
      casOrStandard: form.casOrStandard.trim(),
      oelLimit: form.oelLimit.trim(),
      unit: form.unit.trim(),
      exposureRoute: form.exposureRoute.trim(),
      referenceChapter: Number(form.referenceChapter) || 1,
      description: form.description.trim(),
      defaultCauses: toLines(form.causesText),
      defaultConsequences: toLines(form.consequencesText),
      defaultSopControls: toLines(form.sopText),
      defaultPpeControls: toLines(form.ppeText),
      defaultOtherControls: toLines(form.otherControlsText),
      defaultLegalRequirements: toLines(form.legalText),
      defaultRecommendations: toLines(form.recommendationsText)
    };

    try {
      if (editingAgent) {
        const updated = await updateHarmfulAgent(editingAgent.id, payload);
        setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        showToast(`عامل «${updated.name}» با موفقیت ویرایش و در پایگاه داده ذخیره شد.`);
      } else {
        const created = await createHarmfulAgent(payload);
        setAgents((prev) => [created, ...prev]);
        showToast(`عامل جدید «${created.name}» در دسته ${FIVE_CATEGORY_META[created.category].shortLabel} ثبت گردید.`);
      }
      setIsModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'خطا در ذخیره‌سازی عامل زیان‌آور', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (agent: HarmfulAgentItem) => {
    if (!window.confirm(`آیا از حذف عامل زیان‌آور «${agent.name}» اطمینان دارید؟`)) return;
    try {
      await deleteHarmfulAgent(agent.id);
      setAgents((prev) => prev.filter((a) => a.id !== agent.id));
      showToast(`عامل «${agent.name}» حذف شد.`);
    } catch (err: any) {
      showToast(err.message || 'خطا در حذف عامل', 'error');
    }
  };

  return (
    <div className="space-y-6 pb-16 text-right animate-fadeIn">
      {/* Notification Banner */}
      {statusMessage && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between border shadow-sm ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-bold">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white border border-slate-800 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                کاتالوگ جامع ۵ دسته کلی عوامل زیان‌آور
              </span>
              <span className="text-[11px] text-slate-300 font-mono tabular-nums">
                {agents.length} عامل ثبت‌شده
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black flex items-center gap-2.5">
              <Database className="w-6 h-6 text-amber-400" />
              <span>بانک و فرم ثبت و ویرایش عوامل زیان‌آور محیط کار</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
              مدیریت و شخصی‌سازی عوامل زیان‌آور در پنج حیطه شیمیایی، فیزیکی، ارگونومیکی، بیولوژیکی و روانی-اجتماعی؛ کلیه اقلام ثبت‌شده در فرم‌های ارزیابی ریسک JHA و کاربرگ‌های HRA قابل انتخاب و فراخوانی خودکار هستند.
            </p>
          </div>

          <button
            onClick={() => openCreateModal()}
            className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 px-5 py-2.5 rounded-xl font-black text-xs shadow-md transition cursor-pointer shrink-0 self-start lg:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت عامل زیان‌آور جدید</span>
          </button>
        </div>
      </div>

      {/* 5 Categories Tabs + Search */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            همه دسته‌ها ({agents.length})
          </button>

          {CATEGORY_ORDER.map((catId) => {
            const meta = FIVE_CATEGORY_META[catId];
            const Icon = CATEGORY_ICON_MAP[catId];
            const styles = CATEGORY_STYLE_MAP[catId];
            const isActive = selectedCategory === catId;
            return (
              <button
                key={catId}
                onClick={() => setSelectedCategory(catId)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  isActive
                    ? styles.activeTab
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{meta.shortLabel}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] px-1.5 py-0.2 rounded ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {countsByCategory[catId]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected category detail bar + search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="text-xs text-slate-600">
            {selectedCategory === 'all' ? (
              <span>
                نمایش تمامی عوامل زیان‌آور ۵ دسته کلی — برای افزودن سریع در دسته خاص، تب مربوطه را انتخاب کنید.
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-slate-900">
                  {FIVE_CATEGORY_META[selectedCategory].label}:
                </span>
                <span>{FIVE_CATEGORY_META[selectedCategory].description}</span>
                <span className="text-slate-400">·</span>
                <span className="text-[11px] font-bold text-indigo-700">
                  {FIVE_CATEGORY_META[selectedCategory].chapters}
                </span>
              </div>
            )}
          </div>

          <div className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نام، کد، CAS، علت یا پیامد..."
              className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>
      </div>

      {/* Agents Cards / Grid */}
      {isLoading ? (
        <div className="bg-white rounded-2xl p-12 border border-slate-200 text-center text-xs text-slate-500">
          در حال بارگذاری بانک عوامل زیان‌آور...
        </div>
      ) : filteredAgents.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 border border-slate-200 text-center space-y-3">
          <Database className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-xs font-bold text-slate-700">
            هیچ عامل زیان‌آوری با این فیلتر یافت نشد.
          </p>
          <button
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>ثبت عامل جدید در این دسته</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredAgents.map((agent) => {
            const Icon = CATEGORY_ICON_MAP[agent.category];
            const styles = CATEGORY_STYLE_MAP[agent.category];
            const meta = FIVE_CATEGORY_META[agent.category];

            return (
              <div
                key={agent.id}
                className="bg-white rounded-2xl p-5 border border-slate-200 hover:border-slate-300 transition shadow-xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Row: Category + Code + Actions */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl ${styles.iconBg} flex items-center justify-center shrink-0`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${styles.badge}`}>
                            {meta.shortLabel}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums font-bold text-slate-500">
                            {agent.code}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-[11px] text-slate-500 flex items-center gap-1">
                            <BookOpen className="w-3 h-3 text-indigo-500" />
                            فصل {agent.referenceChapter}
                          </span>
                        </div>
                        <h3 className="text-sm font-black text-slate-900 leading-snug">
                          {agent.name}
                        </h3>
                        {agent.englishName && (
                          <span className="text-[11px] font-mono text-slate-400 block mt-0.5" dir="ltr">
                            {agent.englishName}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => openEditModal(agent)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 transition cursor-pointer"
                        title="ویرایش مشخصات و پارامترهای این عامل"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => openDuplicateModal(agent)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
                        title="ایجاد کپی برای تعریف عامل مشابه"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(agent)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        title="حذف عامل"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {agent.description && (
                    <p className="text-xs text-slate-600 leading-relaxed">{agent.description}</p>
                  )}

                  {/* Technical Limits */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">حد مجاز (OEL):</span>
                      <span className="font-mono tabular-nums font-bold text-slate-800">
                        {agent.oelLimit || '—'} {agent.unit || ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">استاندارد / CAS:</span>
                      <span className="font-mono font-bold text-slate-800 truncate block">
                        {agent.casOrStandard || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">راه مواجهه:</span>
                      <span className="font-bold text-slate-800">
                        {agent.exposureRoute || '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* JHA Ready Metadata Counts */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <span>علل: <strong className="text-slate-800 tabular-nums">{agent.defaultCauses.length}</strong></span>
                    <span className="text-slate-300">·</span>
                    <span>پیامدها: <strong className="text-slate-800 tabular-nums">{agent.defaultConsequences.length}</strong></span>
                    <span className="text-slate-300">·</span>
                    <span>SOP/PPE: <strong className="text-slate-800 tabular-nums">{agent.defaultSopControls.length + agent.defaultPpeControls.length}</strong></span>
                    <span className="text-slate-300">·</span>
                    <span>پیشنهادات: <strong className="text-slate-800 tabular-nums">{agent.defaultRecommendations.length}</strong></span>
                  </div>

                  <button
                    onClick={() => openEditModal(agent)}
                    className="text-indigo-700 hover:text-indigo-900 font-bold text-xs cursor-pointer"
                  >
                    ویرایش کامل عامل ➔
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* ADD / EDIT HARMFUL AGENT MODAL */}
      {/* ========================================================================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div>
                <h3 className="font-black text-base text-slate-900">
                  {editingAgent ? `ویرایش عامل زیان‌آور: ${editingAgent.name}` : 'ثبت عامل زیان‌آور جدید در بانک ۵ دسته کلی'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اطلاعات ثبت‌شده در فرم‌های ارزیابی ریسک JHA و کاربرگ‌های HRA به صورت خودکار پیشنهاد داده می‌شوند.
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5 text-xs">
              {/* Section 1: Identity & 5 Category Selection */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <h4 className="font-black text-slate-800 text-xs">۱. مشخصات هویتی و دسته‌بندی عامل</h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">دسته کلی (۵ گروه اصلی):</label>
                    <select
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value as FiveHazardCategory })}
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 font-bold text-slate-800"
                    >
                      {CATEGORY_ORDER.map((catId) => (
                        <option key={catId} value={catId}>
                          {FIVE_CATEGORY_META[catId].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">کد عامل (Code):</label>
                    <input
                      type="text"
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value })}
                      placeholder="مثال: CHM-H2S-05"
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 font-mono text-slate-800"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">فصل مرجع کتاب جهانگیری:</label>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={form.referenceChapter}
                      onChange={(e) => setForm({ ...form, referenceChapter: Number(e.target.value) })}
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 font-mono tabular-nums text-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">نام فارسی عامل زیان‌آور *:</label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="مثال: سولفید هیدروژن (H2S)"
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">نام انگلیسی (اختیاری):</label>
                    <input
                      type="text"
                      value={form.englishName}
                      onChange={(e) => setForm({ ...form, englishName: e.target.value })}
                      placeholder="Hydrogen Sulfide"
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 font-mono text-slate-800"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">شماره CAS / استاندارد:</label>
                    <input
                      type="text"
                      value={form.casOrStandard}
                      onChange={(e) => setForm({ ...form, casOrStandard: e.target.value })}
                      placeholder="CAS: 7783-06-4"
                      className="w-full bg-white border border-slate-300 rounded-xl p-2.5 font-mono text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">حد مجاز OEL/TLV (انتخاب یا تایپ):</label>
                    <ComboSelectInput
                      value={form.oelLimit}
                      onChange={(val) => setForm({ ...form, oelLimit: val })}
                      options={OEL_LIMIT_PRESETS}
                      currentCategory={form.category}
                      placeholder="مثال: 1.0 یا 85 dBA"
                      inputClassName="font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">واحد سنجش (انتخاب یا تایپ):</label>
                    <ComboSelectInput
                      value={form.unit}
                      onChange={(val) => setForm({ ...form, unit: val })}
                      options={suggestionPools.units}
                      currentCategory={form.category}
                      placeholder="ppm / dBA / °C..."
                      inputClassName="font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">راه اصلی مواجهه (انتخاب یا تایپ):</label>
                    <ComboSelectInput
                      value={form.exposureRoute}
                      onChange={(val) => setForm({ ...form, exposureRoute: val })}
                      options={suggestionPools.exposureRoutes}
                      currentCategory={form.category}
                      placeholder="تنفسی / پوستی / صوتی..."
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">توضیحات فنی عامل:</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="توضیح مختصر درباره منشأ انتشار و اهمیت ارزیابی..."
                    className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-slate-800"
                  />
                </div>
              </div>

              {/* Section 2: JHA Pre-fill Defaults */}
              <div className="p-4 rounded-2xl bg-indigo-50/40 border border-indigo-200 space-y-4">
                <div>
                  <h4 className="font-black text-indigo-950 text-xs">
                    ۲. اطلاعات پیش‌فرض جهت درج خودکار در فرم‌های JHA و کاربرگ‌ها
                  </h4>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    برای هر بخش می‌توانید گزینه‌های مورد نظر را از «انتخاب از لیست آماده» تیک بزنید یا در صورت نبودن، مورد جدید را در یک سطر تایپ کنید.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <MultiPresetTextarea
                    label="علل ایجاد خطر / مواجهه (Causes):"
                    value={form.causesText}
                    onChange={(val) => setForm({ ...form, causesText: val })}
                    options={suggestionPools.causes}
                    currentCategory={form.category}
                    rows={4}
                    placeholder="از لیست بالا انتخاب کنید یا هر علت را در یک سطر بنویسید..."
                  />

                  <MultiPresetTextarea
                    label="پیامدهای احتمالی (Consequences):"
                    value={form.consequencesText}
                    onChange={(val) => setForm({ ...form, consequencesText: val })}
                    options={suggestionPools.consequences}
                    currentCategory={form.category}
                    rows={4}
                    placeholder="از لیست بالا انتخاب کنید یا هر پیامد را در یک سطر بنویسید..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <MultiPresetTextarea
                    label="اقدامات کنترلی موجود — SOP:"
                    value={form.sopText}
                    onChange={(val) => setForm({ ...form, sopText: val })}
                    options={suggestionPools.sop}
                    currentCategory={form.category}
                    rows={3}
                    placeholder="دستورالعمل‌ها و روش‌های اجرایی..."
                  />

                  <MultiPresetTextarea
                    label="اقدامات کنترلی موجود — PPE:"
                    value={form.ppeText}
                    onChange={(val) => setForm({ ...form, ppeText: val })}
                    options={suggestionPools.ppe}
                    currentCategory={form.category}
                    rows={3}
                    placeholder="تجهیزات حفاظت فردی مورد نیاز..."
                  />

                  <MultiPresetTextarea
                    label="سایر اقدامات کنترلی موجود:"
                    value={form.otherControlsText}
                    onChange={(val) => setForm({ ...form, otherControlsText: val })}
                    options={suggestionPools.otherControls}
                    currentCategory={form.category}
                    rows={3}
                    placeholder="تهویه، پایش محیطی، PM، آموزش..."
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <MultiPresetTextarea
                    label="الزامات قانونی (Legal Requirements):"
                    value={form.legalText}
                    onChange={(val) => setForm({ ...form, legalText: val })}
                    options={suggestionPools.legal}
                    currentCategory={form.category}
                    rows={3}
                    placeholder="آیین‌نامه حفاظت و بهداشت کار، OEL..."
                  />

                  <MultiPresetTextarea
                    label="پیشنهادات اصلاحی پیشنهادی (Recommendations):"
                    value={form.recommendationsText}
                    onChange={(val) => setForm({ ...form, recommendationsText: val })}
                    options={suggestionPools.recommendations}
                    currentCategory={form.category}
                    rows={3}
                    placeholder="راهکارهای مهندسی و اصلاحی پیشنهادی..."
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black shadow-md disabled:opacity-60 cursor-pointer"
                >
                  {isSaving ? 'در حال ذخیره...' : editingAgent ? 'ذخیره تغییرات در پایگاه داده' : 'ثبت عامل جدید'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
