import React from 'react';

export interface MethodTabItem<T extends string = string> {
  id: T;
  name: string;
  chip: string;
  panelId?: string;
}

export interface MethodTabsProps<T extends string = string> {
  tabs: ReadonlyArray<MethodTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  idPrefix?: string;
}

export function MethodTabs<T extends string>({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  idPrefix = 'tab',
}: MethodTabsProps<T>) {
  return (
    <div className="overflow-x-auto pb-1">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex sm:grid sm:grid-cols-3 gap-2 min-w-max sm:min-w-0"
      >
        {tabs.map((tab) => {
          const isActive = activeId === tab.id;
          const tabId = `${idPrefix}-${tab.id}`;
          const controlsId = tab.panelId ?? `panel-${tab.id}`;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={tabId}
              aria-selected={isActive}
              aria-controls={controlsId}
              onClick={() => onChange(tab.id)}
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-bold shadow-sm cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 ${
                isActive
                  ? 'bg-amber-500 border-amber-500 text-slate-950'
                  : 'bg-white border-slate-200 text-slate-800 hover:bg-amber-50'
              }`}
            >
              <span>{tab.name}</span>
              <span
                className={`px-2 py-1 rounded-2xl text-[11px] font-bold ${
                  isActive
                    ? 'bg-white/60 text-slate-950'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tab.chip}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
