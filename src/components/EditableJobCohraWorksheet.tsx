import React, { useMemo, useState } from 'react';
import {
  Printer,
  Download,
  Save,
  Award,
  Plus,
  Trash2,
  Edit3,
  Eye,
  AlertCircle,
  Loader2,
  ArrowRight
} from 'lucide-react';
import {
  CohraRiskLevel,
  CohraWorksheetRowValues,
  ExposureComplexItem,
  ExposureJobActivity,
  ExposureJobItem,
  ExposureUnitItem,
  JobCohraWorksheetData
} from '../types';
import {
  buildUnionKey,
  calcBiologicalRiskScoreAndLevel,
  calcCohraRiskScoreAndLevel,
  computeJobUnionExposures,
  scoreToRiskLevel,
  UnionedExposureRow
} from '../db/cohraExposureCatalog';
import {
  CalculatedCohraAssessment,
  calculateRealCohraFactorAssessment
} from '../services/cohraExposureCalculator';

interface EditableJobCohraWorksheetProps {
  complex: ExposureComplexItem;
  unit: ExposureUnitItem;
  job: ExposureJobItem;
  activities: ExposureJobActivity[];
  worksheet: JobCohraWorksheetData;
  saving: boolean;
  hasUnsavedChanges: boolean;
  onChangeWorksheet: (next: JobCohraWorksheetData) => void;
  onSaveAll: () => void;
  onGoToActivitiesTab: () => void;
}

const RL_BADGE_CLASSES: Record<CohraRiskLevel | 'ارزیابی‌نشده', string> = {
  'خیلی بالا': 'bg-red-500 text-white',
  'بالا': 'bg-orange-500 text-white',
  'متوسط': 'bg-amber-400 text-slate-900',
  'پایین': 'bg-emerald-400 text-slate-900',
  'ناچیز': 'bg-emerald-200 text-slate-900',
  'ارزیابی‌نشده': 'bg-slate-200 text-slate-700'
};

interface EnrichedWorksheetRow extends UnionedExposureRow {
  calc: CalculatedCohraAssessment;
  isAssessed: boolean;
}

const toFaNum = (n: number | string) =>
  String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

export const EditableJobCohraWorksheet: React.FC<EditableJobCohraWorksheetProps> = ({
  complex,
  unit,
  job,
  activities,
  worksheet,
  saving,
  hasUnsavedChanges,
  onChangeWorksheet,
  onSaveAll,
  onGoToActivitiesTab
}) => {
  const [isEditMode, setIsEditMode] = useState(true);
  const [newTrainingText, setNewTrainingText] = useState('');

  // Union of exposures across all activities of THIS job, enriched with real COHRA assessment
  const unioned = useMemo(() => {
    const rawGrouped = computeJobUnionExposures(activities, worksheet.rowsByKey);
    const exposuresByKey = new Map<string, ExposureJobActivity['exposures']>();
    for (const act of activities) {
      for (const exp of act.exposures || []) {
        if (!exp.agentName?.trim()) continue;
        const k = buildUnionKey(exp);
        const list = exposuresByKey.get(k);
        if (list) list.push(exp);
        else exposuresByKey.set(k, [exp]);
      }
    }

    const enrichRows = (rows: UnionedExposureRow[]): EnrichedWorksheetRow[] =>
      rows.map(row => {
        const saved = worksheet.rowsByKey[row.unionKey];
        const calc = calculateRealCohraFactorAssessment({
          category: row.category,
          catalogKey: row.catalogKey,
          agentName: row.agentName,
          exposures: exposuresByKey.get(row.unionKey) || [],
          savedValues: saved
        });

        const isAssessed = calc.initialLevelRank !== null;
        if (saved?.isManualAssessment) {
          return {
            ...row,
            calc,
            isAssessed
          };
        }

        const nextValues: CohraWorksheetRowValues = {
          ...row.values,
          levelSource: calc.levelSource,
          levelBasis: calc.levelBasis
        };

        if (isAssessed && (row.category === 'physical' || row.category === 'ergonomic')) {
          if (calc.measuredText || calc.measuredValue !== null) {
            nextValues.measuredExposure =
              calc.measuredText || String(calc.measuredValue);
          }
          if (calc.oel !== null) {
            nextValues.oelTwa = String(calc.oel);
          }
          if (calc.al !== null) {
            nextValues.alTwa = String(calc.al);
          }
          if (calc.unitOfMeasure) {
            nextValues.unit = calc.unitOfMeasure;
          }
          if (calc.initialEr !== null) nextValues.initialER = calc.initialEr;
          if (calc.initialHr !== null) nextValues.initialHR = calc.initialHr;
          if (calc.initialScore !== null) nextValues.initialRR = calc.initialScore;
          if (calc.initialLevelFa !== 'ارزیابی‌نشده') {
            nextValues.initialRL = calc.initialLevelFa;
          }
        } else if (isAssessed && row.category === 'chemical') {
          if (calc.initialEr !== null) nextValues.er = calc.initialEr;
          if (calc.initialHr !== null) nextValues.hr = calc.initialHr;
          if (calc.initialScore !== null) nextValues.initialScore = calc.initialScore;
          if (calc.initialLevelFa !== 'ارزیابی‌نشده') {
            nextValues.initialLevel = calc.initialLevelFa;
          }
        } else if (!isAssessed) {
          if (calc.measuredText || calc.measuredValue !== null) {
            nextValues.measuredExposure =
              calc.measuredText || String(calc.measuredValue);
          } else if (row.category === 'physical') {
            nextValues.measuredExposure = '—';
          }
          if (calc.oel !== null) {
            nextValues.oelTwa = String(calc.oel);
          }
        }

        return {
          ...row,
          unit: nextValues.unit ?? row.unit,
          values: nextValues,
          calc,
          isAssessed
        };
      });

    return {
      physical: enrichRows(rawGrouped.physical),
      chemical: enrichRows(rawGrouped.chemical),
      ergonomic: enrichRows(rawGrouped.ergonomic),
      biological: enrichRows(rawGrouped.biological),
      psychosocial: enrichRows(rawGrouped.psychosocial)
    };
  }, [activities, worksheet.rowsByKey]);

  const totalUnionedCount =
    unioned.physical.length +
    unioned.chemical.length +
    unioned.ergonomic.length +
    unioned.biological.length +
    unioned.psychosocial.length;

  const updateMeta = (patch: Partial<JobCohraWorksheetData>) => {
    onChangeWorksheet({ ...worksheet, ...patch });
  };

  const updateRow = (
    row: EnrichedWorksheetRow,
    patch: Partial<CohraWorksheetRowValues>
  ) => {
    const merged: CohraWorksheetRowValues = {
      ...row.values,
      ...patch
    };

    const isManualRiskEdit =
      'initialER' in patch ||
      'initialHR' in patch ||
      'er' in patch ||
      'hr' in patch ||
      'residualER' in patch ||
      'residualHR' in patch ||
      'residualScore' in patch ||
      'severity' in patch ||
      'probability' in patch ||
      'residualSeverity' in patch ||
      'residualProbability' in patch ||
      'stressRiskRank' in patch ||
      'stressUnfavorableScore' in patch ||
      'stressResidualScore' in patch;

    if (isManualRiskEdit) {
      merged.isManualAssessment = true;
      merged.levelSource = 'manual';
      merged.levelBasis = 'ثبت/ویرایش دستی در کاربرگ COHRA';
    }

    // Auto-recompute risk scores & levels according to category rules
    if (row.category === 'physical' || row.category === 'ergonomic') {
      if ('initialER' in patch || 'initialHR' in patch) {
        const res = calcCohraRiskScoreAndLevel(
          merged.initialER ?? 2,
          merged.initialHR ?? 2
        );
        merged.initialER = merged.initialER ?? 2;
        merged.initialHR = merged.initialHR ?? 2;
        merged.initialRR = res.score;
        merged.initialRL = res.level;
      }
      if ('residualER' in patch || 'residualHR' in patch) {
        const res = calcCohraRiskScoreAndLevel(
          merged.residualER ?? 1,
          merged.residualHR ?? 1
        );
        merged.residualER = merged.residualER ?? 1;
        merged.residualHR = merged.residualHR ?? 1;
        merged.residualRR = res.score;
        merged.residualRL = res.level;
      }
    } else if (row.category === 'chemical') {
      if ('hr' in patch || 'er' in patch) {
        const res = calcCohraRiskScoreAndLevel(merged.er ?? 2, merged.hr ?? 2);
        merged.er = merged.er ?? 2;
        merged.hr = merged.hr ?? 2;
        merged.initialScore = res.score;
        merged.initialLevel = res.level;
      }
      if ('residualScore' in patch) {
        merged.residualLevel = scoreToRiskLevel(Number(merged.residualScore) || 1);
      }
    } else if (row.category === 'biological') {
      if ('severity' in patch || 'probability' in patch) {
        const res = calcBiologicalRiskScoreAndLevel(
          merged.severity ?? 2,
          merged.probability ?? 2
        );
        merged.severity = merged.severity ?? 2;
        merged.probability = merged.probability ?? 2;
        merged.bioInitialScore = res.score;
        merged.bioInitialRL = res.level;
      }
      if ('residualSeverity' in patch || 'residualProbability' in patch) {
        const res = calcBiologicalRiskScoreAndLevel(
          merged.residualSeverity ?? 1,
          merged.residualProbability ?? 1
        );
        merged.residualSeverity = merged.residualSeverity ?? 1;
        merged.residualProbability = merged.residualProbability ?? 1;
        merged.bioResidualScore = res.score;
        merged.bioResidualRL = res.level;
      }
    } else if (row.category === 'psychosocial') {
      if ('stressUnfavorableScore' in patch || 'stressRiskRank' in patch) {
        const scoreVal = Number(
          patch.stressUnfavorableScore ?? merged.stressUnfavorableScore ?? merged.stressRiskRank ?? 2
        );
        merged.stressUnfavorableScore = scoreVal;
        merged.stressInitialRL = scoreToRiskLevel(scoreVal);
      }
      if ('stressResidualScore' in patch) {
        merged.stressResidualRL = scoreToRiskLevel(
          Number(merged.stressResidualScore) || 1
        );
      }
    }

    onChangeWorksheet({
      ...worksheet,
      rowsByKey: {
        ...worksheet.rowsByKey,
        [row.unionKey]: merged
      }
    });
  };

  // Summary statistics calculated strictly from assessed rows (unassessed rows counted separately)
  const stats = useMemo(() => {
    interface CategoryStat {
      veryHigh: number;
      high: number;
      moderate: number;
      low: number;
      negligible: number;
      unassessed: number;
      total: number;
      byLevelNames: Record<CohraRiskLevel, string[]>;
    }

    const collectStats = (
      items: Array<{ name: string; level: CohraRiskLevel | null }>
    ): CategoryStat => {
      const c: CategoryStat = {
        veryHigh: 0,
        high: 0,
        moderate: 0,
        low: 0,
        negligible: 0,
        unassessed: 0,
        total: 0,
        byLevelNames: {
          'خیلی بالا': [],
          'بالا': [],
          'متوسط': [],
          'پایین': [],
          'ناچیز': []
        }
      };
      for (const item of items) {
        if (!item.level) {
          c.unassessed++;
          continue;
        }
        c.total++;
        c.byLevelNames[item.level].push(item.name);
        if (item.level === 'خیلی بالا') c.veryHigh++;
        else if (item.level === 'بالا') c.high++;
        else if (item.level === 'متوسط') c.moderate++;
        else if (item.level === 'پایین') c.low++;
        else c.negligible++;
      }
      return c;
    };

    const phys = collectStats(
      unioned.physical.map(r => ({
        name: r.agentName,
        level: r.isAssessed ? (r.values.initialRL || 'متوسط') : null
      }))
    );
    const chem = collectStats(
      unioned.chemical.map(r => ({
        name: r.agentName,
        level: r.isAssessed ? (r.values.initialLevel || 'متوسط') : null
      }))
    );
    const other = collectStats([
      ...unioned.ergonomic.map(r => ({
        name: `ارگونومی: ${r.agentName}`,
        level: r.isAssessed ? (r.values.initialRL || 'متوسط') : null
      })),
      ...unioned.biological.map(r => ({
        name: `بیولوژیکی: ${r.agentName}`,
        level: r.isAssessed ? (r.values.bioInitialRL || 'پایین') : null
      })),
      ...unioned.psychosocial.map(r => ({
        name: `استرس شغلی: ${r.agentName}`,
        level: r.isAssessed ? (r.values.stressInitialRL || 'متوسط') : null
      }))
    ]);

    const overall: CategoryStat = {
      veryHigh: phys.veryHigh + chem.veryHigh + other.veryHigh,
      high: phys.high + chem.high + other.high,
      moderate: phys.moderate + chem.moderate + other.moderate,
      low: phys.low + chem.low + other.low,
      negligible: phys.negligible + chem.negligible + other.negligible,
      unassessed: phys.unassessed + chem.unassessed + other.unassessed,
      total: phys.total + chem.total + other.total,
      byLevelNames: {
        'خیلی بالا': [
          ...phys.byLevelNames['خیلی بالا'],
          ...chem.byLevelNames['خیلی بالا'],
          ...other.byLevelNames['خیلی بالا']
        ],
        'بالا': [
          ...phys.byLevelNames['بالا'],
          ...chem.byLevelNames['بالا'],
          ...other.byLevelNames['بالا']
        ],
        'متوسط': [
          ...phys.byLevelNames['متوسط'],
          ...chem.byLevelNames['متوسط'],
          ...other.byLevelNames['متوسط']
        ],
        'پایین': [
          ...phys.byLevelNames['پایین'],
          ...chem.byLevelNames['پایین'],
          ...other.byLevelNames['پایین']
        ],
        'ناچیز': [
          ...phys.byLevelNames['ناچیز'],
          ...chem.byLevelNames['ناچیز'],
          ...other.byLevelNames['ناچیز']
        ]
      }
    };

    return { phys, chem, other, overall };
  }, [unioned]);

  const pct = (part: number, total: number) =>
    total > 0 ? `${Math.round((part / total) * 100)}%` : '۰%';

  const handlePrint = () => {
    window.print();
  };

  const handleExportJson = () => {
    const payload = {
      standardDoc: 'FPC-PR-03-10',
      complex: complex.name,
      unit: unit.name,
      job: job.title,
      roleType: job.roleType,
      workType: worksheet.workNature,
      workerCount: worksheet.workerCountOverride ?? job.workerCount,
      segCode: worksheet.segCode,
      shiftHours: worksheet.shiftHours,
      assessmentDate: worksheet.assessmentDate,
      activitiesCount: activities.length,
      unionedExposures: unioned,
      statistics: stats,
      trainingCourses: worksheet.trainingCourses,
      approvals: {
        preparedBy: { name: worksheet.preparedByName, date: worksheet.preparedByDate },
        reviewedBy: { name: worksheet.reviewedByName, date: worksheet.reviewedByDate },
        approvedBy: { name: worksheet.approvedByName, date: worksheet.approvedByDate }
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `COHRA_${complex.name}_${unit.name}_${job.title}.json`.replace(/\s+/g, '_');
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .print-clean-input {
            border: none !important;
            background: transparent !important;
            padding: 0 !important;
            box-shadow: none !important;
          }
          table { border-collapse: collapse !important; width: 100% !important; }
          th, td { border: 1px solid #0f172a !important; }
        }
      `}</style>

      {/* Worksheet Controls Toolbar */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setIsEditMode(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                isEditMode ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5 text-[#06556c]" />
              <span>حالت ویرایش مقادیر</span>
            </button>
            <button
              type="button"
              onClick={() => setIsEditMode(false)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                !isEditMode ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5 text-slate-700" />
              <span>پیش‌نمایش چاپ رسمی</span>
            </button>
          </div>

          <span className="text-xs font-bold text-slate-500 tabular-nums px-2">
            اجتماع مواجهه‌های فعال: {toFaNum(totalUnionedCount)} مورد از {toFaNum(activities.length)} فعالیت
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>خروجی JSON</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>چاپ کاربرگ رسمی</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={onSaveAll}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
              hasUnsavedChanges
                ? 'bg-[#06556c] hover:bg-[#054558] ring-2 ring-[#06556c]/25'
                : 'bg-slate-800 hover:bg-slate-900'
            }`}
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره مقادیر کاربرگ'}</span>
          </button>
        </div>
      </div>

      {/* Empty Union Guidance */}
      {totalUnionedCount === 0 && (
        <div className="no-print bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-950 font-bold">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0" />
            <span>
              هنوز هیچ مواجهه‌ای برای فعالیت‌های شغل «{job.title}» ثبت نشده است. این کاربرگ به‌صورت خودکار اجتماع مواجهه‌های تعریف‌شده در فعالیت‌های همین شغل را نمایش می‌دهد.
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToActivitiesTab}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>تعریف فعالیت و مواجهه</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* OFFICIAL COHRA WORKSHEET PAPER (FPC-PR-03-10)                      */}
      {/* ================================================================= */}
      <div className="border-2 border-slate-900 bg-white p-2 sm:p-3 text-slate-900 space-y-4">
        {/* Top Corporate Document Header */}
        <div className="border border-slate-900 grid grid-cols-1 sm:grid-cols-12 text-center text-xs font-bold divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-900 bg-slate-50">
          <div className="sm:col-span-3 p-3 flex flex-col justify-center items-center gap-1 text-[11px]">
            <span className="text-slate-900 font-extrabold text-sm">مجتمع {complex.name}</span>
            <span className="text-blue-900 font-bold">واحد {unit.name} — اداره HSE</span>
            <span className="text-[10px] text-slate-600">بهداشت حرفه‌ای و مهندسی فاکتورهای انسانی</span>
          </div>
          <div className="sm:col-span-6 p-3 flex flex-col justify-center items-center">
            <span className="text-sm sm:text-base font-black text-slate-900">
              روش اجرایی شناسایی و ارزیابی ریسک خطرات بهداشت حرفه‌ای
            </span>
            <span className="text-xs text-slate-700 mt-1 font-semibold">
              پایش و کنترل مواجهات شغلی صنایع پتروشیمی (COHRA)
            </span>
          </div>
          <div className="sm:col-span-3 p-3 flex flex-col justify-center text-right text-[11px] space-y-1">
            <div>
              <span className="text-slate-600">شماره مدرک: </span>
              <span className="font-mono font-bold text-slate-900">FPC-PR-03-10</span>
            </div>
            <div>
              <span className="text-slate-600">تعداد فعالیت مبنا: </span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {toFaNum(activities.length)} فعالیت
              </span>
            </div>
            <div>
              <span className="text-slate-600">ویرایش: </span>
              <span className="font-mono font-bold text-slate-900">۰۲</span>
            </div>
          </div>
        </div>

        {/* Control Banding Reference Matrix */}
        <div className="p-2.5 border border-slate-900 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-slate-800">
              ماتریس غربالگری ریسک مواد شیمیایی (Chemical Control Banding Matrix):
            </span>
            <span className="text-[11px] text-slate-500">منطبق بر دستورالعمل FPC-PR-03-10</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-[10px] font-bold">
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
        </div>

        {/* Worksheet Title Banner & Editable Job Demographics */}
        <div className="border border-slate-900">
          <div className="bg-sky-900 text-white p-2 text-center font-black text-sm border-b border-slate-900">
            کاربرگ شماره ۱ : ارزیابی ریسک بهداشتی مشاغل به روش COHRA
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 text-xs divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-900">
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-x sm:divide-x-reverse divide-slate-900">
              <div className="p-2 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 shrink-0">نام شغل:</span>
                <span className="font-extrabold text-blue-950">{job.title}</span>
              </div>
              <div className="p-2 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 shrink-0">مجتمع / واحد:</span>
                <span className="font-bold text-slate-900">
                  {complex.name} / {unit.name}
                </span>
              </div>
              <div className="p-2 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 shrink-0">ساعات کاری شیفت:</span>
                {isEditMode ? (
                  <input
                    type="text"
                    value={worksheet.shiftHours}
                    onChange={e => updateMeta({ shiftHours: e.target.value })}
                    className="print-clean-input w-44 text-left font-bold bg-amber-50 border border-amber-300 rounded px-2 py-0.5 text-xs"
                  />
                ) : (
                  <span className="font-bold text-slate-900">{worksheet.shiftHours}</span>
                )}
              </div>
              <div className="p-2 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 shrink-0">ماهیت کاری:</span>
                {isEditMode ? (
                  <input
                    type="text"
                    value={worksheet.workNature}
                    onChange={e => updateMeta({ workNature: e.target.value })}
                    className="print-clean-input w-40 text-left font-bold bg-amber-50 border border-amber-300 rounded px-2 py-0.5 text-xs"
                  />
                ) : (
                  <span className="font-bold text-slate-900">{worksheet.workNature}</span>
                )}
              </div>
              <div className="p-2 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 shrink-0">تعداد شاغلین:</span>
                {isEditMode ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      value={worksheet.workerCountOverride ?? job.workerCount ?? 1}
                      onChange={e =>
                        updateMeta({
                          workerCountOverride: Math.max(1, parseInt(e.target.value, 10) || 1)
                        })
                      }
                      className="print-clean-input w-16 text-center font-mono font-bold bg-amber-50 border border-amber-300 rounded px-1.5 py-0.5 text-xs tabular-nums"
                    />
                    <span>نفر</span>
                  </div>
                ) : (
                  <span className="font-bold text-slate-900 tabular-nums">
                    {toFaNum(worksheet.workerCountOverride ?? job.workerCount ?? 1)} نفر
                  </span>
                )}
              </div>
              <div className="p-2 flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 shrink-0">تاریخ ارزیابی:</span>
                {isEditMode ? (
                  <input
                    type="text"
                    value={worksheet.assessmentDate}
                    onChange={e => updateMeta({ assessmentDate: e.target.value })}
                    className="print-clean-input w-28 text-center font-mono font-bold bg-amber-50 border border-amber-300 rounded px-2 py-0.5 text-xs"
                  />
                ) : (
                  <span className="font-bold text-slate-900 font-mono">{worksheet.assessmentDate}</span>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 p-3 flex flex-col justify-center items-center bg-slate-50 text-center space-y-1.5">
              <span className="font-bold text-slate-800 text-xs">اداره HSE — واحد بهداشت صنعتی</span>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-700">
                <span>کد SEG:</span>
                {isEditMode ? (
                  <input
                    type="text"
                    value={worksheet.segCode}
                    onChange={e => updateMeta({ segCode: e.target.value })}
                    className="print-clean-input w-28 text-center font-mono font-bold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs"
                  />
                ) : (
                  <span className="font-bold font-mono text-slate-900">{worksheet.segCode}</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 1: PHYSICAL HAZARDS TABLE (Strict Union from Job Tasks) */}
        {/* =============================================================== */}
        <div className="border border-slate-900">
          <div className="bg-amber-100 font-extrabold text-xs text-amber-950 p-2 text-center border-b border-slate-900">
            عوامل زیان‌آور فیزیکی ({toFaNum(unioned.physical.length)} مورد)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[10.5px] border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                  <th className="p-1.5 w-32">عامل فیزیکی</th>
                  <th className="p-1.5 w-44">پیامد</th>
                  <th className="p-1.5 w-20">میزان مواجهه</th>
                  <th className="p-1.5 w-16">OEL (TWA)</th>
                  <th className="p-1.5 w-16">AL (TWA)</th>
                  <th className="p-1 bg-amber-50" colSpan={4}>ارزیابی ریسک اولیه</th>
                  <th className="p-1.5 min-w-[180px]">اقدامات کنترلی پیشنهادی</th>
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
              <tbody className="divide-y divide-slate-300">
                {unioned.physical.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="p-3 text-center text-slate-500 text-xs">
                      عامل فیزیکی در فعالیت‌های این شغل تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  unioned.physical.map(row => (
                    <tr key={row.unionKey} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300">
                      <td className="p-1.5 font-bold text-right bg-slate-50">
                        <div>
                          {row.agentName}
                          {(row.values.unit || row.unit) && (
                            <span className="text-[9px] text-slate-500 font-normal mr-1">
                              ({row.values.unit || row.unit})
                            </span>
                          )}
                        </div>
                        <div className="text-[9px] text-slate-500 font-normal mt-0.5">
                          فعالیت: {row.sourceActivities.join('، ')}
                        </div>
                        <div className={`text-[8.5px] mt-0.5 font-semibold ${row.isAssessed ? 'text-teal-700' : 'text-amber-700'}`}>
                          {row.isAssessed
                            ? `مبنا: ${row.calc.levelBasis}`
                            : `${row.calc.levelBasis} — نیازمند تکمیل کاربرگ`}
                        </div>
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.consequence || ''}
                            onChange={e => updateRow(row, { consequence: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[10px]"
                          />
                        ) : (
                          <span>{row.values.consequence}</span>
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.measuredExposure || ''}
                            onChange={e => updateRow(row, { measuredExposure: e.target.value })}
                            className="print-clean-input w-16 text-center font-mono font-bold bg-amber-50 border border-amber-400 rounded px-1 py-0.5 text-[10px]"
                          />
                        ) : (
                          row.values.measuredExposure
                        )}
                      </td>
                      <td className="p-1 font-mono">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.oelTwa || ''}
                            onChange={e => updateRow(row, { oelTwa: e.target.value })}
                            className="print-clean-input w-14 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[10px]"
                          />
                        ) : (
                          row.values.oelTwa
                        )}
                      </td>
                      <td className="p-1 font-mono">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.alTwa || ''}
                            onChange={e => updateRow(row, { alTwa: e.target.value })}
                            className="print-clean-input w-14 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[10px]"
                          />
                        ) : (
                          row.values.alTwa
                        )}
                      </td>
                      <td className="p-1 font-mono bg-amber-50/50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.initialER ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { initialER: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.isAssessed ? row.values.initialER : '—'
                        )}
                      </td>
                      <td className="p-1 font-mono bg-amber-50/50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.initialHR ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { initialHR: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.isAssessed ? row.values.initialHR : '—'
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold bg-amber-50/50 tabular-nums">
                        {row.isAssessed ? row.values.initialRR : '—'}
                      </td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.isAssessed ? (row.values.initialRL || 'متوسط') : 'ارزیابی‌نشده']}`}>
                        {row.isAssessed ? row.values.initialRL : 'ارزیابی‌نشده'}
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.recommendedControls || ''}
                            onChange={e => updateRow(row, { recommendedControls: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[10px]"
                          />
                        ) : (
                          row.values.recommendedControls
                        )}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50/50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualER ?? 1}
                            onChange={e => updateRow(row, { residualER: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.values.residualER
                        )}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50/50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualHR ?? 1}
                            onChange={e => updateRow(row, { residualHR: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.values.residualHR
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold bg-emerald-50/50 tabular-nums">
                        {row.values.residualRR}
                      </td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.values.residualRL || 'پایین']}`}>
                        {row.values.residualRL}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 2: CHEMICAL HAZARDS (CB) TABLE (Strict Union)           */}
        {/* =============================================================== */}
        <div className="border border-slate-900">
          <div className="bg-amber-200 font-black text-xs text-amber-950 p-2 text-center border-b border-slate-900">
            مواد زیان‌آور شیمیایی (CB) - اجتماع مواجهه فعالیت‌های شغل ({toFaNum(unioned.chemical.length)} ماده)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[10px] border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-900 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                  <th className="p-1 w-8">ردیف</th>
                  <th className="p-1 w-40">نام مواد شیمیایی</th>
                  <th className="p-1 w-28">Hazard Code</th>
                  <th className="p-1 w-20">دمای جوش / فیزیکی</th>
                  <th className="p-1 w-24">مقدار مصرف</th>
                  <th className="p-1 w-24">درجه فراریت / غبارزایی</th>
                  <th className="p-1 w-10">HR</th>
                  <th className="p-1 w-10">ER</th>
                  <th className="p-1 w-12 bg-amber-50">امتیاز (RS)</th>
                  <th className="p-1 w-16 bg-amber-50">سطح ریسک (RL) اولیه</th>
                  <th className="p-1 min-w-[180px]">اقدامات کنترلی پیشنهادی (CB)</th>
                  <th className="p-1 w-12 bg-emerald-50">امتیاز باقی‌مانده</th>
                  <th className="p-1 w-16 bg-emerald-50">سطح باقی‌مانده</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {unioned.chemical.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="p-3 text-center text-slate-500 text-xs">
                      ماده شیمیایی در فعالیت‌های این شغل تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  unioned.chemical.map((row, idx) => (
                    <tr key={row.unionKey} className="hover:bg-amber-50/40 divide-x divide-x-reverse divide-slate-300">
                      <td className="p-1 font-mono text-slate-600 tabular-nums">{toFaNum(idx + 1)}</td>
                      <td className="p-1.5 font-bold text-right">
                        <div className="text-slate-900">{row.agentName}</div>
                        <div className="text-[9px] text-slate-500 font-normal mt-0.5">
                          فعالیت: {row.sourceActivities.join('، ')}
                        </div>
                        <div className={`text-[8.5px] mt-0.5 font-semibold ${row.isAssessed ? 'text-teal-700' : 'text-amber-700'}`}>
                          {row.isAssessed
                            ? `مبنا: ${row.calc.levelBasis}`
                            : `${row.calc.levelBasis} — نیازمند تکمیل کاربرگ`}
                        </div>
                      </td>
                      <td className="p-1 font-mono text-[9px]" dir="ltr">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.hazardCode || ''}
                            onChange={e => updateRow(row, { hazardCode: e.target.value })}
                            className="print-clean-input w-24 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[9px]"
                          />
                        ) : (
                          row.values.hazardCode
                        )}
                      </td>
                      <td className="p-1">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.boilingPoint || ''}
                            onChange={e => updateRow(row, { boilingPoint: e.target.value })}
                            className="print-clean-input w-18 text-center bg-white border border-slate-300 rounded px-1 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.boilingPoint
                        )}
                      </td>
                      <td className="p-1">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.usageAmount || ''}
                            onChange={e => updateRow(row, { usageAmount: e.target.value })}
                            className="print-clean-input w-20 text-center bg-white border border-slate-300 rounded px-1 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.usageAmount
                        )}
                      </td>
                      <td className="p-1">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.volatility || ''}
                            onChange={e => updateRow(row, { volatility: e.target.value })}
                            className="print-clean-input w-20 text-center bg-white border border-slate-300 rounded px-1 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.volatility
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.hr ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { hr: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.isAssessed ? row.values.hr : '—'
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.er ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { er: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.isAssessed ? row.values.er : '—'
                        )}
                      </td>
                      <td className="p-1 font-mono font-black bg-amber-50 tabular-nums">
                        {row.isAssessed ? row.values.initialScore : '—'}
                      </td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.isAssessed ? (row.values.initialLevel || 'متوسط') : 'ارزیابی‌نشده']}`}>
                        {row.isAssessed ? row.values.initialLevel : 'ارزیابی‌نشده'}
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.recommendedControls || ''}
                            onChange={e => updateRow(row, { recommendedControls: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.recommendedControls
                        )}
                      </td>
                      <td className="p-1 font-mono font-black bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualScore ?? 1}
                            onChange={e => updateRow(row, { residualScore: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        ) : (
                          row.values.residualScore
                        )}
                      </td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.values.residualLevel || 'ناچیز']}`}>
                        {row.values.residualLevel}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 3: ERGONOMIC HAZARDS TABLE (Strict Union)               */}
        {/* =============================================================== */}
        <div className="border border-slate-900">
          <div className="bg-amber-100 font-black text-xs text-amber-950 p-1.5 text-center border-b border-slate-900">
            عوامل زیان‌آور ارگونومی ({toFaNum(unioned.ergonomic.length)} مورد)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[10px] border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                  <th className="p-1 w-36">عامل ارگونومی</th>
                  <th className="p-1 w-48">پیامد</th>
                  <th className="p-1 w-24">میزان مواجهه / شاخص</th>
                  <th className="p-1 w-20">حد مجاز (OEL)</th>
                  <th className="p-1 bg-amber-50" colSpan={4}>ارزیابی ریسک اولیه</th>
                  <th className="p-1 min-w-[180px]">اقدامات کنترلی پیشنهادی</th>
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
                {unioned.ergonomic.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="p-3 text-center text-slate-500 text-xs">
                      عامل ارگونومی در فعالیت‌های این شغل تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  unioned.ergonomic.map(row => (
                    <tr key={row.unionKey} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300">
                      <td className="p-1.5 font-bold text-right">
                        <div>{row.agentName}</div>
                        <div className="text-[9px] text-slate-500 font-normal mt-0.5">
                          فعالیت: {row.sourceActivities.join('، ')}
                        </div>
                        <div className={`text-[8.5px] mt-0.5 font-semibold ${row.isAssessed ? 'text-teal-700' : 'text-amber-700'}`}>
                          {row.isAssessed
                            ? `مبنا: ${row.calc.levelBasis}`
                            : 'پیش‌فرض کاتالوگ — نیازمند تکمیل کاربرگ ارگونومی'}
                        </div>
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.consequence || ''}
                            onChange={e => updateRow(row, { consequence: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.consequence
                        )}
                      </td>
                      <td className="p-1 font-mono">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.measuredExposure || ''}
                            onChange={e => updateRow(row, { measuredExposure: e.target.value })}
                            className="print-clean-input w-20 text-center font-mono font-bold bg-amber-50 border border-amber-400 rounded px-1 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.measuredExposure
                        )}
                      </td>
                      <td className="p-1 font-mono">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.oelTwa || ''}
                            onChange={e => updateRow(row, { oelTwa: e.target.value })}
                            className="print-clean-input w-18 text-center font-mono bg-white border border-slate-300 rounded px-1 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.oelTwa
                        )}
                      </td>
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.initialER ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { initialER: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (row.isAssessed ? row.values.initialER : '—')}
                      </td>
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.initialHR ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { initialHR: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (row.isAssessed ? row.values.initialHR : '—')}
                      </td>
                      <td className="p-1 font-mono font-bold bg-amber-50 tabular-nums">{row.isAssessed ? row.values.initialRR : '—'}</td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.isAssessed ? (row.values.initialRL || 'متوسط') : 'ارزیابی‌نشده']}`}>
                        {row.isAssessed ? row.values.initialRL : 'ارزیابی‌نشده'}
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.recommendedControls || ''}
                            onChange={e => updateRow(row, { recommendedControls: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.recommendedControls
                        )}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualER ?? 2}
                            onChange={e => updateRow(row, { residualER: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : row.values.residualER}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualHR ?? 2}
                            onChange={e => updateRow(row, { residualHR: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : row.values.residualHR}
                      </td>
                      <td className="p-1 font-mono font-bold bg-emerald-50 tabular-nums">{row.values.residualRR}</td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.values.residualRL || 'پایین']}`}>
                        {row.values.residualRL}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 4: BIOLOGICAL HAZARDS TABLE (Strict Union)              */}
        {/* =============================================================== */}
        <div className="border border-slate-900">
          <div className="bg-amber-100 font-black text-xs text-amber-950 p-1.5 text-center border-b border-slate-900">
            عوامل زیان‌آور بیولوژیکی ({toFaNum(unioned.biological.length)} مورد)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[10px] border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                  <th className="p-1 w-36">عامل بیولوژیکی</th>
                  <th className="p-1 w-64">مشخصات عوامل زیان‌آور / شاخص ارزیابی</th>
                  <th className="p-1 bg-amber-50" colSpan={4}>ارزیابی ریسک اولیه</th>
                  <th className="p-1 min-w-[180px]">اقدامات کنترلی پیشنهادی</th>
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
                {unioned.biological.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-3 text-center text-slate-500 text-xs">
                      عامل بیولوژیکی در فعالیت‌های این شغل تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  unioned.biological.map(row => (
                    <tr key={row.unionKey} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300">
                      <td className="p-1.5 font-bold text-right">
                        <div>{row.agentName}</div>
                        <div className="text-[9px] text-slate-500 font-normal mt-0.5">
                          فعالیت: {row.sourceActivities.join('، ')}
                        </div>
                        <div className={`text-[8.5px] mt-0.5 font-semibold ${row.isAssessed ? 'text-teal-700' : 'text-amber-700'}`}>
                          {row.isAssessed
                            ? `مبنا: ${row.calc.levelBasis}`
                            : 'پیش‌فرض کاتالوگ — نیازمند تکمیل کاربرگ بیولوژیکی'}
                        </div>
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.consequence || ''}
                            onChange={e => updateRow(row, { consequence: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.consequence
                        )}
                      </td>
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.severity ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { severity: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (row.isAssessed ? row.values.severity : '—')}
                      </td>
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.probability ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { probability: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (row.isAssessed ? row.values.probability : '—')}
                      </td>
                      <td className="p-1 font-mono font-bold bg-amber-50 tabular-nums">{row.isAssessed ? row.values.bioInitialScore : '—'}</td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.isAssessed ? (row.values.bioInitialRL || 'پایین') : 'ارزیابی‌نشده']}`}>
                        {row.isAssessed ? row.values.bioInitialRL : 'ارزیابی‌نشده'}
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.recommendedControls || ''}
                            onChange={e => updateRow(row, { recommendedControls: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.recommendedControls
                        )}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualSeverity ?? 1}
                            onChange={e => updateRow(row, { residualSeverity: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : row.values.residualSeverity}
                      </td>
                      <td className="p-1 font-mono bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.values.residualProbability ?? 1}
                            onChange={e => updateRow(row, { residualProbability: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : row.values.residualProbability}
                      </td>
                      <td className="p-1 font-mono font-bold bg-emerald-50 tabular-nums">{row.values.bioResidualScore}</td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.values.bioResidualRL || 'ناچیز']}`}>
                        {row.values.bioResidualRL}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 5: PSYCHOSOCIAL STRESS (7 HSE Dimensions - Strict Union)*/}
        {/* =============================================================== */}
        <div className="border border-slate-900">
          <div className="bg-amber-100 font-black text-xs text-amber-950 p-1.5 text-center border-b border-slate-900">
            استرس شغلی (پرسشنامه ۷ بعدی استرس شغلی استاندارد HSE - {toFaNum(unioned.psychosocial.length)} مورد)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[10px] border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-400">
                  <th className="p-1 w-36">بعد استرس شغلی</th>
                  <th className="p-1 w-64">شرح مشخصات و منبع استرس در محیط کار</th>
                  <th className="p-1 bg-amber-50" colSpan={3}>ارزیابی ریسک اولیه</th>
                  <th className="p-1 min-w-[180px]">اقدامات کنترلی پیشنهادی</th>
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
                {unioned.psychosocial.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-3 text-center text-slate-500 text-xs">
                      عامل استرس شغلی / روانی-اجتماعی در فعالیت‌های این شغل تعریف نشده است.
                    </td>
                  </tr>
                ) : (
                  unioned.psychosocial.map(row => (
                    <tr key={row.unionKey} className="hover:bg-slate-50 divide-x divide-x-reverse divide-slate-300">
                      <td className="p-1.5 font-bold text-right">
                        <div>{row.agentName}</div>
                        <div className="text-[9px] text-slate-500 font-normal mt-0.5">
                          فعالیت: {row.sourceActivities.join('، ')}
                        </div>
                        <div className={`text-[8.5px] mt-0.5 font-semibold ${row.isAssessed ? 'text-teal-700' : 'text-amber-700'}`}>
                          {row.isAssessed
                            ? `مبنا: ${row.calc.levelBasis}`
                            : 'پیش‌فرض کاتالوگ — نیازمند تکمیل پرسشنامه HSE'}
                        </div>
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.consequence || ''}
                            onChange={e => updateRow(row, { consequence: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.consequence
                        )}
                      </td>
                      <td className="p-1 font-mono bg-amber-50">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.stressRiskRank ?? '') : ''}
                            onChange={e => e.target.value && updateRow(row, { stressRiskRank: Number(e.target.value) })}
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (row.isAssessed ? row.values.stressRiskRank : '—')}
                      </td>
                      <td className="p-1 font-mono bg-amber-50 font-bold">
                        {isEditMode ? (
                          <select
                            value={row.isAssessed ? (row.values.stressUnfavorableScore ?? '') : ''}
                            onChange={e =>
                              e.target.value && updateRow(row, { stressUnfavorableScore: Number(e.target.value) })
                            }
                            className="print-clean-input font-mono font-bold bg-amber-100 border border-amber-400 rounded text-[10px]"
                          >
                            {!row.isAssessed && <option value="">—</option>}
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : (row.isAssessed ? row.values.stressUnfavorableScore : '—')}
                      </td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.isAssessed ? (row.values.stressInitialRL || 'متوسط') : 'ارزیابی‌نشده']}`}>
                        {row.isAssessed ? row.values.stressInitialRL : 'ارزیابی‌نشده'}
                      </td>
                      <td className="p-1 text-right">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={row.values.recommendedControls || ''}
                            onChange={e => updateRow(row, { recommendedControls: e.target.value })}
                            className="print-clean-input w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[9.5px]"
                          />
                        ) : (
                          row.values.recommendedControls
                        )}
                      </td>
                      <td className="p-1 font-mono font-bold bg-emerald-50">
                        {isEditMode ? (
                          <select
                            value={row.values.stressResidualScore ?? 1}
                            onChange={e =>
                              updateRow(row, { stressResidualScore: Number(e.target.value) })
                            }
                            className="print-clean-input font-mono font-bold bg-emerald-100 border border-emerald-400 rounded text-[10px]"
                          >
                            {[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{v}</option>)}
                          </select>
                        ) : row.values.stressResidualScore}
                      </td>
                      <td className={`p-1 font-bold text-[9px] ${RL_BADGE_CLASSES[row.values.stressResidualRL || 'ناچیز']}`}>
                        {row.values.stressResidualRL}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 6: TRAINING COURSES (Editable)                          */}
        {/* =============================================================== */}
        <div className="border border-slate-900 p-2.5 bg-slate-50 space-y-2">
          <div className="font-bold text-xs text-blue-950 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-blue-700" />
            <span>مهم‌ترین دوره‌های آموزشی مورد نیاز از جمله اقدامات کنترلی مختص نتایج CB:</span>
          </div>

          <div className="space-y-1.5">
            {worksheet.trainingCourses.map((course, idx) => (
              <div key={idx} className="flex items-center gap-2 text-[10.5px]">
                <span className="font-mono font-bold text-slate-500 w-4">{toFaNum(idx + 1)}.</span>
                {isEditMode ? (
                  <>
                    <input
                      type="text"
                      value={course}
                      onChange={e => {
                        const copy = [...worksheet.trainingCourses];
                        copy[idx] = e.target.value;
                        updateMeta({ trainingCourses: copy });
                      }}
                      className="flex-1 bg-white border border-slate-300 rounded px-2 py-1 text-[10.5px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateMeta({
                          trainingCourses: worksheet.trainingCourses.filter((_, i) => i !== idx)
                        })
                      }
                      className="no-print p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                      title="حذف دوره"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <span className="text-slate-800">{course}</span>
                )}
              </div>
            ))}
          </div>

          {isEditMode && (
            <div className="no-print flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newTrainingText}
                onChange={e => setNewTrainingText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && newTrainingText.trim()) {
                    e.preventDefault();
                    updateMeta({
                      trainingCourses: [...worksheet.trainingCourses, newTrainingText.trim()]
                    });
                    setNewTrainingText('');
                  }
                }}
                placeholder="افزودن دوره آموزشی جدید مورد نیاز برای این شغل..."
                className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-[11px]"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newTrainingText.trim()) return;
                  updateMeta({
                    trainingCourses: [...worksheet.trainingCourses, newTrainingText.trim()]
                  });
                  setNewTrainingText('');
                }}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#06556c] text-white text-[11px] font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن دوره</span>
              </button>
            </div>
          )}
        </div>

        {/* =============================================================== */}
        {/* SECTION 7: FREQUENCY DISTRIBUTION MATRIX (Computed Dynamically) */}
        {/* =============================================================== */}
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
                  <th className="p-1 bg-orange-500 text-white" colSpan={2}>بالا (High)</th>
                  <th className="p-1 bg-amber-400 text-slate-900" colSpan={2}>متوسط (Moderate)</th>
                  <th className="p-1 bg-emerald-400 text-slate-900" colSpan={2}>پایین (Low)</th>
                  <th className="p-1 bg-emerald-200 text-slate-900" colSpan={2}>ناچیز (Negligible)</th>
                  <th className="p-1 bg-slate-200 text-slate-800" rowSpan={2}>ارزیابی‌نشده</th>
                  <th className="p-1 bg-slate-300 text-slate-900" colSpan={2}>مجموع ارزیابی‌شده</th>
                </tr>
                <tr className="bg-slate-100 text-[9.5px] font-bold border-b border-slate-900 divide-x divide-x-reverse divide-slate-300">
                  <th className="py-0.5 px-2 bg-red-100 text-red-900">تعداد</th>
                  <th className="py-0.5 px-2 bg-red-100 text-red-900">درصد</th>
                  <th className="py-0.5 px-2 bg-orange-100 text-orange-900">تعداد</th>
                  <th className="py-0.5 px-2 bg-orange-100 text-orange-900">درصد</th>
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
              <tbody className="divide-y divide-slate-300 font-mono text-[10px] tabular-nums">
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
                  const activeLevelEntries = (
                    ['خیلی بالا', 'بالا', 'متوسط', 'پایین', 'ناچیز'] as CohraRiskLevel[]
                  )
                    .filter(lv => item.data.byLevelNames[lv].length > 0)
                    .map(lv => `${lv}: ${item.data.byLevelNames[lv].join('، ')}`);

                  return (
                    <tr
                      key={item.label}
                      className={`divide-x divide-x-reverse divide-slate-300 ${
                        item.bold ? 'bg-slate-100 font-black' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="p-1.5 font-sans font-bold text-right pr-2">{item.label}</td>
                      <td className="p-1.5 font-sans font-normal text-right text-[9.5px] leading-relaxed text-slate-700">
                        <div className="font-semibold text-slate-800">{item.hazardTypeSummary}</div>
                        {!item.bold && (
                          <div className="text-slate-600 mt-0.5">
                            {activeLevelEntries.length > 0
                              ? activeLevelEntries.join(' | ')
                              : item.data.unassessed > 0
                              ? `${toFaNum(item.data.unassessed)} مورد نیازمند تکمیل کاربرگ`
                              : 'موردی برای این دسته ثبت نشده است'}
                          </div>
                        )}
                      </td>
                      <td className="p-1 font-bold text-red-700">{toFaNum(item.data.veryHigh)}</td>
                      <td className="p-1">{pct(item.data.veryHigh, item.data.total)}</td>
                      <td className="p-1 font-bold text-orange-700">{toFaNum(item.data.high)}</td>
                      <td className="p-1">{pct(item.data.high, item.data.total)}</td>
                      <td className="p-1 font-bold text-amber-700">{toFaNum(item.data.moderate)}</td>
                      <td className="p-1">{pct(item.data.moderate, item.data.total)}</td>
                      <td className="p-1 font-bold text-emerald-700">{toFaNum(item.data.low)}</td>
                      <td className="p-1">{pct(item.data.low, item.data.total)}</td>
                      <td className="p-1 font-bold text-emerald-600">{toFaNum(item.data.negligible)}</td>
                      <td className="p-1">{pct(item.data.negligible, item.data.total)}</td>
                      <td className="p-1 font-bold text-slate-600 bg-slate-50">{toFaNum(item.data.unassessed)}</td>
                      <td className="p-1 font-bold bg-slate-100">{toFaNum(item.data.total)}</td>
                      <td className="p-1 bg-slate-100">{item.data.total > 0 ? '۱۰۰%' : '۰%'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* =============================================================== */}
        {/* SECTION 8 (BAND 6): APPROVALS & SIGNATURES (Editable)           */}
        {/* =============================================================== */}
        <div className="border border-slate-900 p-3 space-y-3">
          <div className="border border-slate-300 rounded p-2.5 bg-slate-50 text-[11px] leading-relaxed text-slate-700">
            <h4 className="font-bold text-slate-900 mb-1 text-xs">بند ۶ - مسئولیت‌ها و تعهدات اجرایی (FPC-PR-03-10):</h4>
            <p>• <strong>مسئولیت تهیه و بازنگری:</strong> تهیه، بازنگری و نظارت بر اجرای صحیح کاربرگ بر عهده واحد بهداشت حرفه‌ای مجتمع می‌باشد.</p>
            <p>• <strong>مسئولیت تأیید و تصویب:</strong> تأیید فنی بر عهده مدیریت HSE و تصویب نهایی بر عهده مدیریت ارشد مجتمع می‌باشد. سوابق ارزیابی به مدت ۵ سال نگهداری می‌شوند.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center text-xs">
            <div className="border border-slate-400 p-2.5 rounded bg-slate-50 space-y-2">
              <div className="font-bold text-slate-900">مسئولیت تهیه و بازنگری</div>
              <div className="text-[11px] text-slate-600">کارشناس / رئیس بهداشت صنعتی</div>
              {isEditMode ? (
                <div className="space-y-1.5 pt-1">
                  <input
                    type="text"
                    value={worksheet.preparedByName}
                    onChange={e => updateMeta({ preparedByName: e.target.value })}
                    placeholder="نام و سمت"
                    className="w-full text-center bg-white border border-slate-300 rounded px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={worksheet.preparedByDate}
                    onChange={e => updateMeta({ preparedByDate: e.target.value })}
                    placeholder="تاریخ"
                    className="w-full text-center font-mono bg-white border border-slate-300 rounded px-2 py-0.5 text-[10px]"
                  />
                </div>
              ) : (
                <div className="pt-2 border-t border-dashed border-slate-300 text-[11px]">
                  <div className="font-bold text-blue-900">{worksheet.preparedByName}</div>
                  <div className="font-mono text-[10px] text-slate-500 mt-1">تاریخ: {worksheet.preparedByDate}</div>
                </div>
              )}
            </div>

            <div className="border border-slate-400 p-2.5 rounded bg-slate-50 space-y-2">
              <div className="font-bold text-slate-900">مسئولیت تأیید</div>
              <div className="text-[11px] text-slate-600">مدیریت HSE مجتمع</div>
              {isEditMode ? (
                <div className="space-y-1.5 pt-1">
                  <input
                    type="text"
                    value={worksheet.reviewedByName}
                    onChange={e => updateMeta({ reviewedByName: e.target.value })}
                    placeholder="نام و سمت"
                    className="w-full text-center bg-white border border-slate-300 rounded px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={worksheet.reviewedByDate}
                    onChange={e => updateMeta({ reviewedByDate: e.target.value })}
                    placeholder="تاریخ"
                    className="w-full text-center font-mono bg-white border border-slate-300 rounded px-2 py-0.5 text-[10px]"
                  />
                </div>
              ) : (
                <div className="pt-2 border-t border-dashed border-slate-300 text-[11px]">
                  <div className="font-bold text-blue-900">{worksheet.reviewedByName}</div>
                  <div className="font-mono text-[10px] text-slate-500 mt-1">تاریخ: {worksheet.reviewedByDate}</div>
                </div>
              )}
            </div>

            <div className="border border-slate-400 p-2.5 rounded bg-slate-50 space-y-2">
              <div className="font-bold text-slate-900">مسئولیت تصویب</div>
              <div className="text-[11px] text-slate-600">مدیرعامل / نماینده ارشد مدیریت</div>
              {isEditMode ? (
                <div className="space-y-1.5 pt-1">
                  <input
                    type="text"
                    value={worksheet.approvedByName}
                    onChange={e => updateMeta({ approvedByName: e.target.value })}
                    placeholder="نام و سمت"
                    className="w-full text-center bg-white border border-slate-300 rounded px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={worksheet.approvedByDate}
                    onChange={e => updateMeta({ approvedByDate: e.target.value })}
                    placeholder="تاریخ"
                    className="w-full text-center font-mono bg-white border border-slate-300 rounded px-2 py-0.5 text-[10px]"
                  />
                </div>
              ) : (
                <div className="pt-2 border-t border-dashed border-slate-300 text-[11px]">
                  <div className="font-bold text-blue-900">{worksheet.approvedByName}</div>
                  <div className="font-mono text-[10px] text-slate-500 mt-1">تاریخ: {worksheet.approvedByDate}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
