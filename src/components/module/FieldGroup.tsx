import React from 'react';

export interface FieldGroupProps {
  title?: string;
  subtitle?: string;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const FieldGroup: React.FC<FieldGroupProps> = ({
  title,
  subtitle,
  headerExtra,
  children,
  className = '',
}) => {
  return (
    <section
      className={`bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4 text-xs ${className}`}
    >
      {(title || subtitle || headerExtra) && (
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="space-y-1">
            {title && <h2 className="text-sm font-bold text-slate-900">{title}</h2>}
            {subtitle && <p className="text-[11px] font-normal text-slate-500">{subtitle}</p>}
          </div>
          {headerExtra && <div className="shrink-0">{headerExtra}</div>}
        </div>
      )}
      {children}
    </section>
  );
};
