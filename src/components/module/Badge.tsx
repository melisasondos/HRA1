import React from 'react';

export type ModuleBadgeTone = 'neutral' | 'amber' | 'amberStrong' | 'dark';

export interface BadgeProps {
  children: React.ReactNode;
  tone?: ModuleBadgeTone;
  icon?: React.ReactNode;
  className?: string;
  dir?: 'rtl' | 'ltr';
}

const TONE_CLASSES: Record<ModuleBadgeTone, string> = {
  neutral: 'bg-slate-100 border-slate-200 text-slate-800',
  amber: 'bg-amber-50 border-amber-300 text-slate-900',
  amberStrong: 'bg-amber-100 border-amber-500 text-slate-950',
  dark: 'bg-slate-900 border-slate-900 text-white',
};

export const Badge: React.FC<BadgeProps> = ({
  children,
  tone = 'neutral',
  icon,
  className = '',
  dir,
}) => {
  return (
    <span
      dir={dir}
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-2xl border text-[11px] font-bold leading-none ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
};
