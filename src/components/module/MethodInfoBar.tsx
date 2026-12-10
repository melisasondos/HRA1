import React from 'react';
import { BookOpen } from 'lucide-react';

export interface MethodInfoBarProps {
  summaryLine1: string;
  summaryLine2?: string;
  formula?: string;
  sourceText: string;
  sourceNote?: string;
  onOpenSource?: () => void;
}

export const MethodInfoBar: React.FC<MethodInfoBarProps> = ({
  summaryLine1,
  summaryLine2,
  formula,
  sourceText,
  sourceNote,
  onOpenSource,
}) => {
  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1 text-xs font-normal text-slate-700 leading-relaxed max-w-2xl">
          <p>{summaryLine1}</p>
          {summaryLine2 && <p className="text-slate-500">{summaryLine2}</p>}
        </div>

        {formula && (
          <div
            dir="ltr"
            className="bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2 font-mono text-xs text-slate-800 shrink-0 overflow-x-auto"
          >
            {formula}
          </div>
        )}
      </div>

      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
        {onOpenSource ? (
          <button
            type="button"
            onClick={onOpenSource}
            className="inline-flex items-center gap-2 text-amber-700 hover:text-amber-800 font-bold underline underline-offset-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-2xl px-1"
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>{sourceText}</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-2 text-slate-700 font-bold">
            <BookOpen className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{sourceText}</span>
          </span>
        )}

        {sourceNote && <span className="text-[11px] font-normal text-slate-500">{sourceNote}</span>}
      </div>
    </section>
  );
};
