import React from 'react';
import { Bookmark, X, Trash2, Printer, CheckCircle2, AlertTriangle, Layers } from 'lucide-react';
import { AssessmentRecord } from '../types';

interface SavedRecordsModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: AssessmentRecord[];
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
}

export const SavedRecordsModal: React.FC<SavedRecordsModalProps> = ({
  isOpen,
  onClose,
  records,
  onDeleteRecord,
  onClearAll
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn text-right text-xs">
      <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-amber-500" />
            <h2 className="text-base font-black text-slate-900">
              پرونده‌های ارزیابی ریسک ثبت‌شده ({records.length} پرونده)
            </h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {records.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              هنوز هیچ پرونده ارزیابی در سامانه ثبت نشده است.
            </div>
          ) : (
            records.map((r) => (
              <div key={r.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-slate-500 bg-slate-200 px-2 py-0.5 rounded text-[10px]">
                      {r.id}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                      {r.outsideBook || r.chapterNumber === 0 ? 'خارج از کتاب' : `فصل ${r.chapterNumber}`}
                    </span>
                    <span className="font-bold text-slate-900">{r.methodName}</span>
                    <span className="text-[10px] text-slate-400 font-mono">({r.createdAt})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      r.alarpStatus === 'غیرقابل تحمل' ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {r.alarpStatus}
                    </span>
                    <button
                      onClick={() => onDeleteRecord(r.id)}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      title="حذف پرونده"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600">
                  واحد: <strong>{r.unit}</strong> • شاغل: <strong>{r.workerName || '—'}</strong> • وظیفه: {r.taskName}
                </div>

                <div className="text-[11px] text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200/80">
                  نتیجه ارزیابی: <strong className="text-indigo-700">{r.results.score}</strong> | اولویت: {r.results.actionPriority}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t shrink-0">
          {records.length > 0 && (
            <button
              onClick={onClearAll}
              className="text-rose-600 hover:text-rose-700 font-bold text-xs"
            >
              پاکسازی کلیه پرونده‌ها
            </button>
          )}
          <div className="flex gap-2 mr-auto">
            <button
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl border bg-slate-50 hover:bg-slate-100 font-bold"
            >
              چاپ فهرست
            </button>
            <button
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-slate-900 text-white font-bold"
            >
              بستن
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
