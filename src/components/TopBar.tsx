import React from 'react';
import type { WorkspaceTab } from '../types/dtf';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  onOpenExport: () => void;
  hasPlacedItems: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onTabChange,
  onOpenExport,
  hasPlacedItems,
}) => {
  const navItems: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'nesting', label: 'Kanvas Nesting' },
    { id: 'spot_white', label: 'Inspeksi Spot White' },
    { id: 'export_cost', label: 'Kalkulator & Export' },
  ];

  return (
    <header className="h-[52px] shrink-0 bg-[#232529] border-b border-[#34373D] px-5 flex items-center justify-between gap-8">
      {/* Zone 1: Brand wordmark only */}
      <span className="font-display text-[15px] font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
        NestPrint Studio
      </span>

      {/* Zone 2: Single-line workspace links */}
      <nav className="flex items-center gap-6 h-full" aria-label="Navigasi Workspace">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`relative h-full flex items-center text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 ${
                isActive ? 'text-sky-400' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-[2px] bg-sky-500"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: 1 primary CTA */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasPlacedItems}
          className="px-4 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          Export TIFF Siap RIP
        </button>
      </div>
    </header>
  );
};
