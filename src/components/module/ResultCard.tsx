import React from 'react';
import { BookOpen, Save, Sparkles } from 'lucide-react';
import { Badge, ModuleBadgeTone } from './Badge';

export interface ModuleCitationItem {
  chapter: number;
  outsideBook?: boolean;
  section: string;
  refLabel: string;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  note?: string;
}

export interface ResultCardProps {
  title: string;
  statusBadge?: {
    label: string;
    tone?: ModuleBadgeTone;
  };
  children: React.ReactNode;
  citations?: ReadonlyArray<ModuleCitationItem>;
  citationsUnverifiedNote?: string;
  onAiCopilot?: () => void;
  aiCopilotLabel?: string;
  onSave?: () => void;
  saveLabel?: string;
  canSave?: boolean;
  toFaDigits?: (val: string | number) => string;
}

const defaultFaDigits = (input: string | number): string => {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
};

export const ResultCard: React.FC<ResultCardProps> = ({
  title,
  statusBadge,
  children,
  citations,
  citationsUnverifiedNote,
  onAiCopilot,
  aiCopilotLabel = 'تحلیل هوشمند',
  onSave,
  saveLabel = 'ثبت پرونده',
  canSave = true,
  toFaDigits = defaultFaDigits,
}) => {
  return (
    <aside className="lg:sticky lg:top-6 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {statusBadge && <Badge tone={statusBadge.tone ?? 'neutral'}>{statusBadge.label}</Badge>}
      </div>

      <div className="space-y-4">{children}</div>

      {citations && citations.length > 0 && (
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <BookOpen className="w-4 h-4 text-amber-600 shrink-0" />
            <span>ارجاعات مستند</span>
          </div>
          <ul className="space-y-1.5 text-[11px] text-slate-600">
            {citations.map((c, idx) => {
              const pageSuffix =
                c.outsideBook || c.chapter === 0
                  ? ''
                  : c.bookPage != null
                    ? c.pageKind === 'section_start'
                      ? ` · شروع بخش: ص ${toFaDigits(c.bookPage)}`
                      : c.pageKind === 'range_start'
                        ? ` · ص ${toFaDigits(c.bookPage)} یا بعد از آن (شروع گروه جدول‌ها)`
                        : ` · صفحه دقیق: ص ${toFaDigits(c.bookPage)}`
                    : ' · صفحه چاپی: تأییدنشده';

              return (
                <li key={idx} className="leading-relaxed">
                  <span className="font-bold text-slate-800">
                    {c.outsideBook || c.chapter === 0
                      ? 'خارج از کتاب'
                      : `فصل ${toFaDigits(c.chapter)}، ${c.section}`}{' '}
                    —
                  </span>{' '}
                  {c.refLabel}
                  {pageSuffix && <span className="text-slate-500">{pageSuffix}</span>}
                </li>
              );
            })}
          </ul>
          {citationsUnverifiedNote && (
            <p className="text-[11px] font-normal text-slate-500 leading-relaxed">
              {citationsUnverifiedNote}
            </p>
          )}
        </div>
      )}

      {(onAiCopilot || onSave) && (
        <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
          {onAiCopilot ? (
            <button
              type="button"
              onClick={onAiCopilot}
              className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>{aiCopilotLabel}</span>
            </button>
          ) : (
            <span />
          )}

          {onSave && (
            <button
              type="button"
              disabled={!canSave}
              onClick={onSave}
              className={`flex items-center gap-2 px-5 py-2 rounded-2xl text-xs font-bold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                canSave
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 cursor-pointer'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Save className="w-4 h-4" />
              <span>{saveLabel}</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
};
