import React from 'react';

export interface PageHeaderProps {
  title: string;
  description?: string;
  countLabel?: string;
  action?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  countLabel,
  action,
  meta,
  className = '',
}) => {
  return (
    <header className={`space-y-1 min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
          <h1 className="text-[21px] font-semibold text-slate-900 tracking-tight leading-snug">
            {title}
          </h1>
          {countLabel && (
            <span className="text-xs font-normal text-slate-600 tabular-nums whitespace-nowrap">
              {countLabel}
            </span>
          )}
        </div>

        {(meta || action) && (
          <div className="flex items-center gap-3 shrink-0">
            {meta}
            {action}
          </div>
        )}
      </div>

      {description && (
        <p className="text-[13px] font-normal text-slate-600 leading-relaxed max-w-3xl">
          {description}
        </p>
      )}
    </header>
  );
};
