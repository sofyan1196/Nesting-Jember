import React, { useMemo, useState } from 'react';
import {
  Activity,
  Banknote,
  Cloud,
  CloudOff,
  Compass,
  Layers,
  ListChecks,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  Printer,
  RefreshCw,
  Sparkles,
  Unlock,
  Zap,
} from 'lucide-react';
import type { User } from '../firebase';
import type { CloudWorkspaceMonitorPayload } from '../utils/cloudMonitor';
import { BrandLogo } from './BrandLogo';

type MobileTabId = 'summary' | 'panels' | 'queue' | 'cost';

interface MobileMonitorViewProps {
  localPayload: CloudWorkspaceMonitorPayload;
  cloudPayload: CloudWorkspaceMonitorPayload | null;
  cloudUpdatedAtMs: number | null;
  cloudUser: User | null;
  authReady: boolean;
  isSyncing: boolean;
  cloudError: string | null;
  pricePerMeterIdr: number;
  hasLocalAssets: boolean;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onForceSyncNow: () => void;
  onSwitchToDesktop: () => void;
  onLoadSamples?: () => void;
  onDismissCloudError?: () => void;
}

function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount)));
}

function formatRelativeTime(timestampMs: number | null): string {
  if (!timestampMs) return 'Baru saja';
  const diffSec = Math.max(0, Math.round((Date.now() - timestampMs) / 1000));
  if (diffSec < 10) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.round(diffMin / 60);
  return `${diffHour} jam lalu`;
}

export const MobileMonitorView: React.FC<MobileMonitorViewProps> = ({
  localPayload,
  cloudPayload,
  cloudUpdatedAtMs,
  cloudUser,
  authReady,
  isSyncing,
  cloudError,
  pricePerMeterIdr,
  hasLocalAssets,
  onSignInGoogle,
  onSignOutGoogle,
  onForceSyncNow,
  onSwitchToDesktop,
  onLoadSamples,
  onDismissCloudError,
}) => {
  const [activeTab, setActiveTab] = useState<MobileTabId>('summary');
  const [selectedPanelIdx, setSelectedPanelIdx] = useState<number>(0);

  // Use remote cloud payload when local canvas is empty (e.g. phone monitoring PC) or when synced & local is empty
  const isRemoteCloudSource = Boolean(!hasLocalAssets && cloudPayload && cloudPayload.assets.length > 0);
  const data = isRemoteCloudSource && cloudPayload ? cloudPayload : localPayload;
  const hasAnyData = data.assets.length > 0 || data.panels.some((p) => p.items.length > 0);

  const clampedPanelIndex = useMemo(() => {
    if (data.panels.length === 0) return 0;
    return Math.min(selectedPanelIdx, data.panels.length - 1);
  }, [data.panels.length, selectedPanelIdx]);

  const activePanel = data.panels[clampedPanelIndex] || null;
  const lockedPanelCount = useMemo(
    () => data.panels.filter((p) => p.isLocked).length,
    [data.panels]
  );

  return (
    <div
      data-testid="mobile-monitor-view"
      className="h-screen w-screen flex flex-col bg-[#121316] text-slate-100 overflow-hidden select-none"
    >
      {/* Compact Sticky Top Bar (56px) */}
      <header className="h-14 shrink-0 bg-[#1B1D22] border-b border-[#2D3139] px-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-sm font-semibold text-slate-100 truncate">
                {data.shopName || 'SofNest Monitor'}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
                  cloudUser
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-700/60 text-slate-300'
                }`}
              >
                {cloudUser ? (
                  <>
                    <Cloud className="w-2.5 h-2.5" />
                    <span>{isRemoteCloudSource ? 'Cloud Live' : 'Sinkron'}</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="w-2.5 h-2.5" />
                    <span>Lokal</span>
                  </>
                )}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {data.projectName} · {data.machineName}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="mobile-switch-desktop-btn"
          onClick={onSwitchToDesktop}
          className="min-h-[40px] px-2.5 py-1.5 rounded-md border border-[#34373D] bg-[#23262C] text-xs font-medium text-slate-200 hover:bg-[#2E323B] hover:text-white inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
        >
          <Monitor className="w-3.5 h-3.5 text-sky-400" />
          <span>Mode Desktop</span>
        </button>
      </header>

      {/* Scrollable Mobile Content Area */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3.5 space-y-3.5 pb-6">
        {cloudError && (
          <div className="rounded-lg border border-red-500/50 bg-red-950/50 px-3 py-2.5 text-xs text-red-200 flex items-start justify-between gap-2">
            <span>{cloudError}</span>
            {onDismissCloudError && (
              <button
                type="button"
                onClick={onDismissCloudError}
                className="text-[11px] underline text-red-200 shrink-0"
              >
                Tutup
              </button>
            )}
          </div>
        )}

        {/* Cloud Auth & Sync Card */}
        <section className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3 flex items-center justify-between gap-3">
          {!authReady ? (
            <span className="text-xs text-slate-400">Menghubungkan sesi cloud...</span>
          ) : cloudUser ? (
            <>
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-100 truncate">
                  {cloudUser.email || cloudUser.displayName || 'Akun Terhubung'}
                </div>
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  <span>
                    {isSyncing
                      ? 'Menyinkronkan...'
                      : `Sinkron ${formatRelativeTime(cloudUpdatedAtMs)}`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasLocalAssets && (
                  <button
                    type="button"
                    data-testid="mobile-sync-now-btn"
                    onClick={onForceSyncNow}
                    disabled={isSyncing}
                    aria-label="Sinkron Sekarang"
                    className="min-h-[44px] min-w-[44px] px-2.5 rounded-lg bg-sky-600/20 border border-sky-500/40 text-sky-300 hover:bg-sky-600/30 inline-flex items-center justify-center"
                  >
                    <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  type="button"
                  data-testid="mobile-signout-btn"
                  onClick={onSignOutGoogle}
                  aria-label="Keluar Akun Google"
                  className="min-h-[44px] px-3 rounded-lg bg-[#23262C] border border-[#34373D] text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  Pantau Produksi via Cloud
                </div>
                <div className="text-[11px] text-slate-400">
                  Masuk Google untuk sinkron real-time antara PC operator &amp; HP ini.
                </div>
              </div>
              <button
                type="button"
                data-testid="mobile-signin-btn"
                onClick={onSignInGoogle}
                className="min-h-[44px] px-3.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-500 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>Masuk Google</span>
              </button>
            </>
          )}
        </section>

        {!hasAnyData ? (
          <section className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-6 text-center space-y-3">
            <Printer className="w-8 h-8 text-sky-400 mx-auto" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Belum Ada Antrean Cetak Aktif
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {cloudUser
                ? 'Buka proyek di SofNest Studio PC dengan akun Google yang sama agar layout panel otomatis tampil live di HP.'
                : 'Masuk dengan akun Google atau muat contoh desain DTF untuk mencoba tampilan monitor produksi HP.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onLoadSamples && (
                <button
                  type="button"
                  onClick={onLoadSamples}
                  className="min-h-[44px] px-4 rounded-lg bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Muat 4 Contoh DTF</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSwitchToDesktop}
                className="min-h-[44px] px-4 rounded-lg border border-[#34373D] bg-[#23262C] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
              >
                <Monitor className="w-4 h-4 text-sky-400" />
                <span>Buka Mode Desktop</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* TAB 1: SUMMARY */}
            {activeTab === 'summary' && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3.5">
                    <div className="text-[11px] text-slate-400">Meter Terpakai</div>
                    <div className="font-mono-num text-xl font-bold text-sky-300 mt-1">
                      {data.totalUsedMeters.toFixed(2)} m
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Roll {data.rollWidthCm} × {data.rollLengthCm} cm
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3.5">
                    <div className="text-[11px] text-slate-400">Efisiensi Film</div>
                    <div className="font-mono-num text-xl font-bold text-emerald-400 mt-1">
                      {data.efficiencyPercent.toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {data.placedCount}/{data.requestedCount} pcs masuk
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3.5">
                    <div className="text-[11px] text-slate-400">Progress Panel</div>
                    <div className="font-mono-num text-xl font-bold text-slate-100 mt-1">
                      {lockedPanelCount}/{data.sheetCount}
                    </div>
                    <div className="text-[11px] text-amber-300/90 mt-0.5">
                      {lockedPanelCount > 0
                        ? `${lockedPanelCount} panel sudah print`
                        : `${data.totalPrintSheets} lembar total`}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3.5">
                    <div className="text-[11px] text-slate-400">Estimasi Biaya</div>
                    <div className="font-mono-num text-lg font-bold text-slate-100 mt-1 truncate">
                      {formatIdr(data.estimatedCostIdr)}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Operator: {data.operatorName}
                    </div>
                  </div>
                </div>

                {/* Quick Panel Status Strip */}
                <section className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Status Panel Produksi
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('panels')}
                      className="text-xs font-medium text-sky-400 min-h-[32px] px-1"
                    >
                      Lihat Blueprint →
                    </button>
                  </div>
                  <div className="space-y-2">
                    {data.panels.map((p, idx) => (
                      <button
                        key={p.sheetIndex}
                        type="button"
                        onClick={() => {
                          setSelectedPanelIdx(idx);
                          setActiveTab('panels');
                        }}
                        className="w-full min-h-[48px] rounded-lg bg-[#14161A] border border-[#2B2F37] px-3 py-2 flex items-center justify-between gap-2 text-left hover:border-sky-500/50 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {p.isLocked ? (
                            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <Unlock className="w-4 h-4 text-sky-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-100">
                              Panel {p.sheetIndex + 1}
                              {p.repeatCount > 1 ? ` · Cetak ${p.repeatCount}×` : ''}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono-num">
                              {p.widthCm}×{p.heightCm} cm · {p.itemCount} desain · {p.usedCm} cm
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num text-xs font-bold text-emerald-400">
                            {p.efficiencyPercent}%
                          </div>
                          <div
                            className={`text-[10px] font-medium ${
                              p.isLocked ? 'text-amber-300' : 'text-sky-300'
                            }`}
                          >
                            {p.isLocked ? 'Sudah Print' : 'Terbuka'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 2: VECTOR SVG PANEL BLUEPRINT */}
            {activeTab === 'panels' && (
              <div className="space-y-3">
                {/* Panel Selector Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {data.panels.map((p, idx) => {
                    const isActive = idx === clampedPanelIndex;
                    return (
                      <button
                        key={p.sheetIndex}
                        type="button"
                        onClick={() => setSelectedPanelIdx(idx)}
                        className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-mono-num inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
                          isActive
                            ? p.isLocked
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                              : 'bg-sky-600/25 border-sky-400 text-sky-200 font-semibold'
                            : 'bg-[#1A1C21] border-[#2D3139] text-slate-300'
                        }`}
                      >
                        {p.isLocked && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                        <span>P{p.sheetIndex + 1}</span>
                        <span className="text-emerald-400">{p.efficiencyPercent}%</span>
                      </button>
                    );
                  })}
                </div>

                {activePanel && (
                  <section className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-100">
                          Blueprint Panel {activePanel.sheetIndex + 1}
                          {activePanel.repeatCount > 1 ? ` (${activePanel.repeatCount}×)` : ''}
                        </h2>
                        <p className="text-[11px] font-mono-num text-slate-400">
                          {activePanel.widthCm} × {activePanel.heightCm} cm · Terpakai{' '}
                          {activePanel.usedCm} cm · {activePanel.itemCount} pcs
                        </p>
                      </div>
                      <span
                        className={`px-2 py-1 rounded text-[11px] font-semibold ${
                          activePanel.isLocked
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-sky-500/20 text-sky-200'
                        }`}
                      >
                        {activePanel.isLocked ? 'Sudah Print' : 'Terbuka'}
                      </span>
                    </div>

                    {/* Crisp Vector Blueprint SVG */}
                    <div className="bg-[#0F1115] border border-[#2A2E37] rounded-lg p-2.5 flex justify-center">
                      <svg
                        data-testid="mobile-panel-blueprint-svg"
                        viewBox={`0 0 ${Math.max(1, activePanel.widthCm)} ${Math.max(1, activePanel.heightCm)}`}
                        className="w-full max-w-[360px] max-h-[54vh] bg-[#161920] border border-[#3B4252] rounded"
                        preserveAspectRatio="xMidYMin meet"
                      >
                        <defs>
                          {activePanel.items.map((it, itemIdx) => (
                            <clipPath
                              key={`bp_clip_${itemIdx}`}
                              id={`bp_clip_${activePanel.sheetIndex}_${itemIdx}`}
                            >
                              <rect
                                x={it.xCm + 0.35}
                                y={it.yCm + 0.25}
                                width={Math.max(0.1, it.widthCm - 0.7)}
                                height={Math.max(0.1, it.heightCm - 0.5)}
                                rx={0.15}
                              />
                            </clipPath>
                          ))}
                        </defs>
                        {/* Grid lines every 10 cm */}
                        {Array.from({ length: Math.floor(activePanel.heightCm / 10) }).map((_, i) => (
                          <line
                            key={`hy_${i}`}
                            x1={0}
                            y1={(i + 1) * 10}
                            x2={activePanel.widthCm}
                            y2={(i + 1) * 10}
                            stroke="rgba(148,163,184,0.14)"
                            strokeWidth={0.18}
                          />
                        ))}
                        {activePanel.items.map((it, itemIdx) => {
                          const showLabel = it.widthCm >= 18 && it.heightCm >= 15;
                          const fontSize = Math.max(
                            1.3,
                            Math.min(2.2, it.heightCm * 0.2, it.widthCm * 0.11)
                          );
                          const suffix = it.rotationDeg ? ` ${it.rotationDeg}°` : '';
                          const fullText = `${it.label}${suffix}`;
                          const maxChars = Math.max(
                            3,
                            Math.floor((it.widthCm - 1.2) / (fontSize * 0.64))
                          );
                          const clippedLabel =
                            fullText.length > maxChars
                              ? `${fullText.slice(0, Math.max(2, maxChars - 1))}…`
                              : fullText;
                          return (
                            <g key={`bp_${itemIdx}`}>
                              <rect
                                x={it.xCm}
                                y={it.yCm}
                                width={it.widthCm}
                                height={it.heightCm}
                                rx={0.2}
                                fill={
                                  it.isPriority
                                    ? 'rgba(245, 158, 11, 0.25)'
                                    : 'rgba(14, 165, 233, 0.22)'
                                }
                                stroke={it.isPriority ? '#F59E0B' : '#38BDF8'}
                                strokeWidth={0.28}
                              />
                              {showLabel && (
                                <text
                                  x={it.xCm + it.widthCm / 2}
                                  y={it.yCm + it.heightCm / 2}
                                  textAnchor="middle"
                                  dominantBaseline="central"
                                  clipPath={`url(#bp_clip_${activePanel.sheetIndex}_${itemIdx})`}
                                  fill="#E2E8F0"
                                  fontSize={fontSize}
                                  fontFamily='"JetBrains Mono", monospace'
                                >
                                  {clippedLabel}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* TAB 3: ANTREAN DESAIN */}
            {activeTab === 'queue' && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Antrean Desain ({data.assets.length})
                  </h2>
                  <span className="text-[11px] font-mono-num text-slate-400">
                    Total {data.requestedCount} pcs
                  </span>
                </div>
                {data.assets.map((asset) => (
                  <div
                    key={asset.id}
                    className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {asset.name}
                        </span>
                        {asset.isPriority && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 shrink-0">
                            <Zap className="w-2.5 h-2.5" />
                            Express
                          </span>
                        )}
                        {asset.lockRotation && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 shrink-0">
                            <Compass className="w-2.5 h-2.5" />
                            0°
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                        {asset.widthCm} × {asset.heightCm} cm
                      </div>
                    </div>
                    <div className="px-2.5 py-1 rounded-lg bg-[#14161A] border border-[#2B2F37] font-mono-num text-xs font-bold text-sky-300 shrink-0">
                      {asset.quantity} pcs
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* TAB 4: BIAYA & SPEK */}
            {activeTab === 'cost' && (
              <section className="space-y-3">
                <div className="rounded-xl bg-[#1A1C21] border border-[#2D3139] p-4 space-y-2.5">
                  <div className="text-xs text-slate-400">Total Estimasi Biaya Bahan</div>
                  <div className="font-mono-num text-2xl font-bold text-emerald-400">
                    {formatIdr(data.estimatedCostIdr)}
                  </div>
                  <div className="text-xs text-slate-300 pt-1 border-t border-[#2A2D34] space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Tarif per Meter</span>
                      <span className="font-mono-num">{formatIdr(pricePerMeterIdr)} / m</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Panjang Film Terpakai</span>
                      <span className="font-mono-num">{data.totalUsedMeters.toFixed(2)} m</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Total Lembar Cetak</span>
                      <span className="font-mono-num">{data.totalPrintSheets} lembar</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Mesin Aktif</span>
                      <span className="font-medium text-right">{data.machineName}</span>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {/* Fixed Thumb-Friendly Bottom Tab Bar (64px) */}
      <nav
        aria-label="Navigasi Monitor HP"
        className="h-16 shrink-0 bg-[#1B1D22] border-t border-[#2D3139] px-2 flex items-center justify-around"
      >
        {(
          [
            { id: 'summary', label: 'Ringkasan', icon: Activity },
            { id: 'panels', label: 'Panel', icon: Layers },
            { id: 'queue', label: 'Antrean', icon: ListChecks },
            { id: 'cost', label: 'Biaya', icon: Banknote },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`mobile-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] min-w-[68px] px-2 py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-sky-400 bg-sky-500/10' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
