import React from 'react';
import { BookOpen, Cloud, FolderKanban, Info, Keyboard, Sliders, Smartphone } from 'lucide-react';
import type { WorkspaceTab } from '../types/dtf';
import { BRANDING } from '../config/branding';
import { BrandLogo } from './BrandLogo';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  onOpenProjects: () => void;
  onOpenExport: () => void;
  onOpenAbout: () => void;
  onOpenManual: () => void;
  onOpenShortcuts: () => void;
  onOpenColorCalibration: () => void;
  onToggleMobileMonitor?: () => void;
  isCloudSignedIn?: boolean;
  isColorCalibrationActive?: boolean;
  hasPlacedItems: boolean;
  activeProjectName?: string;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onTabChange,
  onOpenProjects,
  onOpenExport,
  onOpenAbout,
  onOpenManual,
  onOpenShortcuts,
  onOpenColorCalibration,
  onToggleMobileMonitor,
  isCloudSignedIn = false,
  isColorCalibrationActive,
  hasPlacedItems,
  activeProjectName,
}) => {
  const navItems: Array<{ id: WorkspaceTab; label: string; shortcut: string }> = [
    { id: 'nesting', label: 'Kanvas Nesting', shortcut: 'Alt+1' },
    { id: 'spot_white', label: 'Inspeksi Spot White', shortcut: 'Alt+2' },
    { id: 'export_cost', label: 'Kalkulator & Export', shortcut: 'Alt+3' },
  ];

  return (
    <header className="h-[52px] shrink-0 bg-[#232529] border-b border-[#34373D] px-5 flex items-center justify-between gap-6">
      {/* Zone 1: Brand monogram, wordmark & version */}
      <div
        className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
        title={`${BRANDING.name} — ${BRANDING.tagline} (v${BRANDING.version})`}
      >
        <BrandLogo size="sm" />
        <div className="flex items-baseline gap-2">
          <span className="font-display text-[15px] font-semibold tracking-tight text-slate-100">
            {BRANDING.name}
          </span>
          <span className="font-mono-num text-[11px] text-slate-400 hidden sm:inline">
            v{BRANDING.version}
          </span>
        </div>
      </div>

      {/* Zone 2: Single-line workspace links */}
      <nav className="flex items-center gap-6 h-full" aria-label="Navigasi Workspace">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              title={`${item.label} (${item.shortcut})`}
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

      {/* Zone 3: Color & ICC + Manual PDF + Shortcuts + About + Mobile Monitor + Project Archive + Primary Export CTA */}
      <div className="flex items-center gap-2 shrink-0">
        {onToggleMobileMonitor && (
          <button
            type="button"
            data-testid="toggle-mobile-monitor-btn"
            onClick={onToggleMobileMonitor}
            title={
              isCloudSignedIn
                ? 'Mode Tampilan HP & Sinkron Cloud Aktif — klik untuk pratinjau monitor HP'
                : 'Mode Tampilan HP (Monitor Antrean & Status Cetak dari HP via Cloud)'
            }
            aria-label="Mode Tampilan HP"
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              isCloudSignedIn
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200 hover:bg-emerald-500/25'
                : 'bg-[#1A1B1E] border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-slate-500 hover:text-white'
            }`}
          >
            {isCloudSignedIn ? (
              <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <Smartphone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="hidden lg:inline">Mode HP</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenColorCalibration}
          title="Kalibrasi Warna DTF & Profil ICC"
          aria-label="Kalibrasi Warna DTF & Profil ICC"
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
            isColorCalibrationActive
              ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 hover:bg-sky-600/30'
              : 'bg-[#1A1B1E] border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-slate-500 hover:text-white'
          }`}
        >
          <Sliders className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden xl:inline">Warna &amp; ICC</span>
        </button>

        <button
          type="button"
          onClick={onOpenManual}
          title="Buku Panduan Pengguna & Keunggulan Software (PDF Bergambar)"
          aria-label="Buku Panduan PDF"
          className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <BookOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden xl:inline">Panduan PDF</span>
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Daftar Shortcut Keyboard (? / F1)"
          aria-label="Daftar Shortcut Keyboard"
          className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-300 hover:bg-[#2C2F35] hover:border-slate-500 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <Keyboard className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden xl:inline">Shortcut</span>
        </button>

        <button
          type="button"
          onClick={onOpenAbout}
          title={`Tentang ${BRANDING.name} (v${BRANDING.version})`}
          aria-label={`Tentang ${BRANDING.name}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-300 hover:bg-[#2C2F35] hover:border-slate-500 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden xl:inline">Tentang</span>
        </button>

        <button
          type="button"
          onClick={onOpenProjects}
          title={
            activeProjectName
              ? `Proyek aktif: ${activeProjectName} — Ctrl+S: Update Cepat · Klik / Ctrl+Shift+S: Arsip & Simpan Baru`
              : 'Simpan atau buka proyek tersimpan per tanggal (Ctrl+S)'
          }
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-slate-500 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 max-w-[190px]"
        >
          <FolderKanban className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="truncate">
            {activeProjectName ? activeProjectName : 'Simpan / Proyek'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasPlacedItems}
          title="Export TIFF Siap RIP (Ctrl+E)"
          className="px-4 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          Export TIFF Siap RIP
        </button>
      </div>
    </header>
  );
};
