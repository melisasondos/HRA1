import React from 'react';

export interface ModuleHeaderProps {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  actions?: React.ReactNode;
}

export const ModuleHeader: React.FC<ModuleHeaderProps> = ({
  title,
  subtitle,
  icon,
  actions,
}) => {
  return (
    <header className="bg-white border border-slate-200 rounded-2xl shadow-sm px-5 py-4 min-h-[96px] flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4 min-w-0 flex-1">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
          {icon}
        </div>
        <div className="min-w-0 space-y-1">
          <h1 className="text-lg font-bold text-slate-900 truncate">{title}</h1>
          <p className="text-xs font-normal text-slate-600 truncate">{subtitle}</p>
        </div>
      </div>

      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
};
