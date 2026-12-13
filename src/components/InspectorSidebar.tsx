import React, { useEffect, useState } from 'react';
import type {
  ColorCalibrationConfig,
  MachineProfile,
  RipPresetId,
  RollConfig,
  SheetMetrics,
  SpotWhiteConfig,
  WhiteUnderBlackMode,
} from '../types/dtf';
import { SpotChannelSelector } from './SpotChannelSelector';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';
import { resolveChokeMm, resolveChokePx } from '../utils/spotWhiteEngine';
import { Printer, Sliders } from 'lucide-react';

interface InspectorSidebarProps {
  roll: RollConfig;
  spotConfig: SpotWhiteConfig;
  exportDpi?: 150 | 300;
  includeColorBar?: boolean;
  colorCalibration?: ColorCalibrationConfig;
  metrics: SheetMetrics;
  activeSheetIndex: number;
  isActiveSheetLocked: boolean;
  hasCustomActivePanelDimensions?: boolean;
  machineProfiles?: MachineProfile[];
  activeMachineProfileId?: string;
  shopName?: string;
  onboardingCompleted?: boolean;
  onSelectMachineProfile?: (profileId: string) => void;
  onOpenShopProfiles?: () => void;
  onOpenOnboarding?: () => void;
  onUpdateRoll: (patch: Partial<RollConfig>) => void;
  onFitActivePanelToObjects: () => void;
  onSetActivePanelLength: (lengthCm: number) => void;
  onResetActivePanelDimensions: () => void;
  onUpdateSpot: (patch: Partial<SpotWhiteConfig>) => void;
  onToggleColorBar?: (enabled: boolean) => void;
  onOpenSpotTab: () => void;
  onOpenColorCalibration: () => void;
}

const ROLL_PRESETS = [
  { id: '57x100', label: '57 × 100 cm (Standar Industri)', widthCm: 57, lengthCm: 100 },
  { id: '57x200', label: '57 × 200 cm (2 Meter)', widthCm: 57, lengthCm: 200 },
  { id: '58x100', label: '58 × 100 cm (Roll Lebar)', widthCm: 58, lengthCm: 100 },
  { id: '30x100', label: '30 × 100 cm (Roll A3+)', widthCm: 30, lengthCm: 100 },
  { id: 'custom', label: 'Ukuran Custom Bebas', widthCm: 57, lengthCm: 100 },
];

export const InspectorSidebar: React.FC<InspectorSidebarProps> = ({
  roll,
  spotConfig,
  exportDpi = 300,
  includeColorBar = true,
  colorCalibration,
  metrics,
  activeSheetIndex,
  isActiveSheetLocked,
  hasCustomActivePanelDimensions = false,
  machineProfiles = [],
  activeMachineProfileId = '',
  shopName = 'Workshop DTF',
  onboardingCompleted = true,
  onSelectMachineProfile,
  onOpenShopProfiles,
  onOpenOnboarding,
  onUpdateRoll,
  onFitActivePanelToObjects,
  onSetActivePanelLength,
  onResetActivePanelDimensions,
  onUpdateSpot,
  onToggleColorBar,
  onOpenSpotTab,
  onOpenColorCalibration,
}) => {
  const chokePx = resolveChokePx(spotConfig, exportDpi);
  const chokeMm = resolveChokeMm(spotConfig, exportDpi);
  const chokeUnit = spotConfig.chokeUnit ?? 'mm';

  const activePanelWidthCm = metrics.activeSheetWidthCm ?? roll.widthCm;
  const displayedLengthCm = metrics.activeSheetHeightCm;
  const [lengthDraft, setLengthDraft] = useState<string>(String(displayedLengthCm));

  useEffect(() => {
    setLengthDraft(String(displayedLengthCm));
  }, [displayedLengthCm]);

  const fittedObjectLengthCm = metrics.activeUsedLengthCm ?? 0;

  const commitLengthInput = (raw: string) => {
    if (isActiveSheetLocked) {
      setLengthDraft(String(displayedLengthCm));
      return;
    }
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      const clamped = Math.max(0.5, Math.min(500, Number(parsed.toFixed(1))));
      setLengthDraft(String(clamped));
      onSetActivePanelLength(clamped);
    } else {
      setLengthDraft(String(displayedLengthCm));
    }
  };

  const handlePresetChange = (presetId: string) => {
    const found = ROLL_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    if (presetId === 'custom') {
      onUpdateRoll({ presetName: 'custom' });
    } else {
      onUpdateRoll({
        presetName: found.id,
        widthCm: found.widthCm,
        lengthCm: found.lengthCm,
        fitToObjects: false,
      });
    }
  };

  const effColorClass =
    metrics.efficiencyPercent >= 70
      ? 'text-emerald-400'
      : metrics.efficiencyPercent >= 45
        ? 'text-amber-400'
        : 'text-slate-300';

  return (
    <aside className="w-[300px] shrink-0 bg-[#232529] border-l border-[#34373D] flex flex-col h-full overflow-y-auto divide-y divide-[#34373D]">
      {/* Machine Profile & Quick Color Calibration Bar */}
      <div className="px-4 py-2.5 bg-[#1E2024] space-y-2">
        {machineProfiles.length > 0 && onSelectMachineProfile && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium truncate">
                <Printer className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">{shopName}</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {!onboardingCompleted && onOpenOnboarding && (
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="text-amber-300 hover:text-amber-200 underline whitespace-nowrap"
                  >
                    Setup Awal
                  </button>
                )}
                {onOpenShopProfiles && (
                  <button
                    type="button"
                    data-testid="open-shop-profiles-btn"
                    onClick={onOpenShopProfiles}
                    className="text-sky-400 hover:text-sky-300 underline whitespace-nowrap"
                  >
                    Kelola Profil
                  </button>
                )}
              </div>
            </div>
            <select
              aria-label="Profil Mesin Printer Aktif"
              value={activeMachineProfileId}
              onChange={(e) => onSelectMachineProfile(e.target.value)}
              className="w-full text-xs bg-[#181A1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {machineProfiles.map((mp) => (
                <option key={mp.id} value={mp.id}>
                  {mp.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenColorCalibration}
          className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded border text-xs transition-colors ${
            colorCalibration?.enabled
              ? 'border-sky-500/60 bg-sky-600/15 text-sky-100 hover:bg-sky-600/25'
              : 'border-[#34373D] bg-[#181A1E] text-slate-200 hover:border-sky-500/60'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Sliders className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Kalibrasi Warna &amp; ICC</span>
          </span>
          <span
            className={`font-mono-num text-[10px] ${
              colorCalibration?.enabled ? 'text-sky-300' : 'text-slate-400'
            }`}
          >
            {colorCalibration?.enabled ? 'Aktif' : 'Netral'}
          </span>
        </button>
      </div>

      {/* Roll & Nesting Settings */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xs font-semibold text-slate-200 tracking-wide">
            Pengaturan Roll &amp; Nesting
          </h2>
          <span
            className={`font-mono-num text-[10px] px-1.5 py-0.5 rounded border whitespace-nowrap ${
              isActiveSheetLocked
                ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                : hasCustomActivePanelDimensions
                  ? 'bg-sky-500/15 border-sky-500/45 text-sky-300'
                  : 'bg-[#1A1B1E] border-[#34373D] text-slate-400'
            }`}
          >
            Panel {activeSheetIndex + 1} · {activePanelWidthCm}×{displayedLengthCm} cm
          </span>
        </div>

        <label className="block">
          <span className="block text-[11px] text-slate-400 mb-1">Preset Ukuran Film PET (Panel Baru/Terbuka)</span>
          <select
            value={roll.presetName}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            {ROLL_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => handlePresetChange('57x100')}
            className={`px-2.5 py-1.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
              roll.widthCm === 57 && roll.lengthCm === 100
                ? 'bg-sky-600/20 border-sky-500/50 text-sky-200 font-medium'
                : 'bg-[#1A1B1E] border-[#34373D] text-slate-400 hover:text-slate-200'
            }`}
          >
            1m · 57 × 100 cm
          </button>
          <button
            type="button"
            onClick={() => handlePresetChange('57x200')}
            className={`px-2.5 py-1.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
              roll.widthCm === 57 && roll.lengthCm === 200
                ? 'bg-sky-600/20 border-sky-500/50 text-sky-200 font-medium'
                : 'bg-[#1A1B1E] border-[#34373D] text-slate-400 hover:text-slate-200'
            }`}
          >
            2m · 57 × 200 cm
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-[11px] text-slate-400 mb-1">Lebar Roll (cm)</span>
            <input
              type="number"
              min="10"
              max="160"
              step="0.5"
              value={roll.widthCm}
              onChange={(e) =>
                onUpdateRoll({
                  presetName: 'custom',
                  widthCm: Math.max(10, Math.min(160, parseFloat(e.target.value) || 57)),
                })
              }
              className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </label>
          <div className="block">
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11px] text-slate-400">
                Panjang Panel {activeSheetIndex + 1} (cm)
              </span>
              <button
                type="button"
                disabled={isActiveSheetLocked || fittedObjectLengthCm <= 0}
                onClick={onFitActivePanelToObjects}
                title={
                  isActiveSheetLocked
                    ? `Panel ${activeSheetIndex + 1} terkunci. Buka kunci untuk menyesuaikan panjang.`
                    : `Sesuaikan panjang Panel ${activeSheetIndex + 1} saja agar pas dengan tinggi objek saat ini (panel terkunci & panel lain tetap utuh)`
                }
                className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-600/20 border border-sky-500/40 text-sky-300 hover:bg-sky-600/35 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                Pas Objek
              </button>
            </div>
            <input
              type="number"
              min="0.5"
              max="500"
              step="0.5"
              disabled={isActiveSheetLocked || Boolean(roll.fitToObjects)}
              value={lengthDraft}
              onChange={(e) => {
                if (isActiveSheetLocked) return;
                const raw = e.target.value;
                setLengthDraft(raw);
                const parsed = parseFloat(raw);
                if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 500) {
                  onSetActivePanelLength(Number(parsed.toFixed(1)));
                }
              }}
              onBlur={() => commitLengthInput(lengthDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitLengthInput(lengthDraft);
                }
              }}
              className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-60"
            />
          </div>
        </div>

        {isActiveSheetLocked ? (
          <p className="text-[10px] text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1 leading-snug">
            Panel {activeSheetIndex + 1} terkunci ({activePanelWidthCm} × {displayedLengthCm} cm). Klik panel terbuka atau Buka Kunci untuk mengubah panjang.
          </p>
        ) : (
          hasCustomActivePanelDimensions && (
            <div className="flex items-center justify-between gap-2 text-[10px] bg-sky-500/10 border border-sky-500/30 rounded px-2 py-1 text-sky-200">
              <span>Panel {activeSheetIndex + 1} pakai ukuran khusus ({displayedLengthCm} cm)</span>
              <button
                type="button"
                onClick={onResetActivePanelDimensions}
                className="underline text-sky-300 hover:text-white whitespace-nowrap shrink-0"
              >
                Reset ke {roll.lengthCm} cm
              </button>
            </div>
          )
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-[11px] text-slate-400 mb-1">Margin Tepi (mm)</span>
            <input
              type="number"
              min="0"
              max="50"
              step="1"
              value={Math.round(roll.marginCm * 10)}
              onChange={(e) =>
                onUpdateRoll({
                  marginCm: Math.max(0, Math.min(5, (parseFloat(e.target.value) || 0) / 10)),
                })
              }
              className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] text-slate-400 mb-1">Jarak Desain (mm)</span>
            <input
              type="number"
              min="0"
              max="50"
              step="1"
              value={Math.round(roll.gapCm * 10)}
              onChange={(e) =>
                onUpdateRoll({
                  gapCm: Math.max(0, Math.min(5, (parseFloat(e.target.value) || 0) / 10)),
                })
              }
              className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </label>
        </div>

        <label className="block">
          <span className="block text-[11px] text-slate-400 mb-1">Metode Nesting</span>
          <select
            value={roll.packingMode}
            onChange={(e) =>
              onUpdateRoll({ packingMode: e.target.value as RollConfig['packingMode'] })
            }
            className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="pro_nest">True-Shape ProNest (Multi-Sudut 15° · Isi Lubang)</option>
            <option value="contour">Contour Packing (0°/90°/180°/270° · Isi Lubang)</option>
            <option value="fast_box">Kotak Presisi (0°/90° Cepat)</option>
          </select>
        </label>

        <div className="space-y-2 pt-1">
          <label className="flex items-center justify-between cursor-pointer text-xs text-slate-300">
            <span>
              {roll.packingMode === 'pro_nest'
                ? 'Rotasi Bebas Multi-Sudut (15° · 24 Arah)'
                : roll.packingMode === 'contour'
                  ? 'Rotasi Otomatis (0°/90°/180°/270°)'
                  : 'Rotasi Otomatis (0°/90°)'}
            </span>
            <input
              type="checkbox"
              checked={roll.allowRotation}
              onChange={(e) => onUpdateRoll({ allowRotation: e.target.checked })}
              className="accent-sky-500 w-3.5 h-3.5"
            />
          </label>

          <label className="flex items-start justify-between gap-2 cursor-pointer text-xs text-slate-300">
            <div>
              <span className="block">Panjang Otomatis Pas Objek (Tanpa Minimal)</span>
              {roll.fitToObjects && (
                <span className="block text-[10px] text-sky-300/90 mt-0.5">
                  Maks {roll.lengthCm} cm/panel · sisa objek lanjut ke panel berikutnya
                </span>
              )}
            </div>
            <input
              type="checkbox"
              checked={Boolean(roll.fitToObjects)}
              onChange={(e) =>
                onUpdateRoll({
                  fitToObjects: e.target.checked,
                  ...(e.target.checked ? { autoExtendLength: false } : {}),
                })
              }
              className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer text-xs text-slate-300">
            <span>Perpanjang Meter Otomatis</span>
            <input
              type="checkbox"
              checked={roll.autoExtendLength}
              onChange={(e) =>
                onUpdateRoll({
                  autoExtendLength: e.target.checked,
                  ...(e.target.checked ? { fitToObjects: false } : {}),
                })
              }
              className="accent-sky-500 w-3.5 h-3.5"
            />
          </label>

          {!roll.autoExtendLength && (
            <label className="flex items-start justify-between gap-2 cursor-pointer text-xs text-slate-300 pt-1 border-t border-[#2C3036]">
              <div>
                <span className="block">Hemat Panel (Gabung Panel Sama → Cetak ×)</span>
                <span className="block text-[10px] text-slate-400">
                  Objek jumlah banyak diringkas menjadi 1 panel master + keterangan cetak N×
                </span>
              </div>
              <input
                type="checkbox"
                checked={roll.compactRepeatMode !== false}
                onChange={(e) => onUpdateRoll({ compactRepeatMode: e.target.checked })}
                className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
              />
            </label>
          )}

          {onToggleColorBar && (
            <label className="flex items-start justify-between gap-2 cursor-pointer text-xs text-slate-300 pt-1 border-t border-[#2C3036]">
              <div>
                <span className="block">Color Bar CMYK-W Otomatis di Bawah Susunan</span>
                <span className="block text-[10px] text-slate-400">
                  Sisihkan ruang 2 cm di bawah objek untuk strip purge C·M·Y·K·W tanpa menimpa desain
                </span>
              </div>
              <input
                type="checkbox"
                checked={includeColorBar}
                onChange={(e) => onToggleColorBar(e.target.checked)}
                className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
              />
            </label>
          )}
        </div>
      </div>

      {/* Spot White & Contract/Choke */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold text-slate-200 tracking-wide">
            Spot White ({sanitizeSpotChannelName(spotConfig.spotChannelName)}) &amp; Choke
          </h2>
          <button
            type="button"
            onClick={onOpenSpotTab}
            className="text-[11px] text-sky-400 hover:text-sky-300 underline"
          >
            Buka Inspektor
          </button>
        </div>

        <label className="block">
          <span className="block text-[11px] text-slate-400 mb-1">Target Software RIP</span>
          <select
            value={spotConfig.ripPreset}
            onChange={(e) => onUpdateSpot({ ripPreset: e.target.value as RipPresetId })}
            className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="photoshop_action">Photoshop Action (Spot_white · Contract 2px)</option>
            <option value="flexiprint_titan">FlexiPRINT Titan (Spot_White)</option>
            <option value="maintop_photoprint">Maintop / PhotoPrint / FlexiPrint (W1)</option>
            <option value="acrorip_cadlink">AcroRIP / Cadlink Digital Factory (Spot1)</option>
            <option value="standard_spot">Standar Spot Channel (White)</option>
          </select>
        </label>

        <SpotChannelSelector
          value={spotConfig.spotChannelName}
          onChange={(spotChannelName) => onUpdateSpot({ spotChannelName })}
        />

        <div>
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span className="text-slate-400">Contract / Choke</span>
            <span className="font-mono-num text-sky-300">
              {chokeUnit === 'px'
                ? `${chokePx} px · ${chokeMm.toFixed(2)} mm`
                : `${chokeMm.toFixed(2)} mm · ${chokePx} px`}
            </span>
          </div>
          {chokeUnit === 'px' ? (
            <>
              <input
                type="range"
                min="0"
                max="8"
                step="1"
                value={Math.round(spotConfig.chokePx ?? 2)}
                onChange={(e) =>
                  onUpdateSpot({
                    chokeUnit: 'px',
                    chokePx: parseInt(e.target.value, 10),
                  })
                }
                className="w-full studio-slider"
              />
              <div className="flex justify-between font-mono-num text-[10px] text-slate-500 mt-1">
                <span>0 px</span>
                <span>2 px (Action PS)</span>
                <span>8 px</span>
              </div>
            </>
          ) : (
            <>
              <input
                type="range"
                min="0"
                max="0.80"
                step="0.05"
                value={spotConfig.chokeMm}
                onChange={(e) =>
                  onUpdateSpot({
                    chokeUnit: 'mm',
                    chokeMm: parseFloat(e.target.value),
                  })
                }
                className="w-full studio-slider"
              />
              <div className="flex justify-between font-mono-num text-[10px] text-slate-500 mt-1">
                <span>0.00 mm</span>
                <span>0.25 mm</span>
                <span>0.80 mm</span>
              </div>
            </>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span className="text-slate-400">Densitas Tinta Putih (W1)</span>
            <span className="font-mono-num text-slate-200">{spotConfig.whiteDensityPercent}%</span>
          </div>
          <input
            type="range"
            min="60"
            max="100"
            step="5"
            value={spotConfig.whiteDensityPercent}
            onChange={(e) =>
              onUpdateSpot({ whiteDensityPercent: parseInt(e.target.value, 10) })
            }
            className="w-full studio-slider"
          />
          <div className="flex items-center justify-between gap-1 mt-1.5">
            {[60, 65, 70, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => onUpdateSpot({ whiteDensityPercent: pct })}
                className={`flex-1 py-0.5 font-mono-num text-[10px] rounded border transition-colors ${
                  spotConfig.whiteDensityPercent === pct
                    ? 'border-sky-500/60 bg-sky-600/20 text-sky-300 font-medium'
                    : 'border-[#34373D] bg-[#1A1B1E] text-slate-400 hover:text-slate-200'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span className="text-slate-400">Alpha Threshold</span>
            <span className="font-mono-num text-slate-200">{spotConfig.alphaThreshold}</span>
          </div>
          <input
            type="range"
            min="10"
            max="220"
            step="10"
            value={spotConfig.alphaThreshold}
            onChange={(e) => onUpdateSpot({ alphaThreshold: parseInt(e.target.value, 10) })}
            className="w-full studio-slider"
          />
        </div>

        <label className="block">
          <span className="block text-[11px] text-slate-400 mb-1">
            Putih di Area CMYK Hitam (Anti-Luber)
          </span>
          <select
            aria-label="Putih di Area CMYK Hitam"
            value={spotConfig.blackWhiteMode ?? 'anti_luber_auto'}
            onChange={(e) =>
              onUpdateSpot({
                blackWhiteMode: e.target.value as WhiteUnderBlackMode,
              })
            }
            className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="anti_luber_auto">Anti-Luber Otomatis (55% di Hitam)</option>
            <option value="dark_garment">Mode Kaos Gelap (30% di Hitam)</option>
            <option value="knockout_black">Knockout Hitam 0% (Kaos Hitam)</option>
            <option value="full_100">Putih Penuh 100% (Off)</option>
          </select>
        </label>
      </div>

      {/* Material Efficiency & Cost Summary */}
      <div className="p-4 space-y-3">
        <h2 className="font-display text-xs font-semibold text-slate-200 tracking-wide">
          Efisiensi Bahan &amp; Biaya
        </h2>

        <dl className="space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <dt className="text-slate-400">Desain Tersusun</dt>
            <dd className="font-mono-num text-slate-100">
              {metrics.placedCount} / {metrics.requestedCount} pcs ({metrics.sheetCount} panel
              {(metrics.totalPrintSheets ?? metrics.sheetCount) > metrics.sheetCount
                ? ` · ${metrics.totalPrintSheets}× cetak`
                : ''}
              )
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-400">Efisiensi Film</dt>
            <dd className={`font-mono-num font-semibold ${effColorClass}`}>
              {metrics.efficiencyPercent.toFixed(1)}%
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-400">Sisa Limbah</dt>
            <dd className="font-mono-num text-slate-300">{metrics.wastePercent.toFixed(1)}%</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-400">Panjang Terpakai</dt>
            <dd className="font-mono-num text-slate-100">
              {metrics.totalUsedRollLengthCm} cm ({(metrics.totalUsedRollLengthCm / 100).toFixed(2)} m)
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-400">Luas Area Cetak</dt>
            <dd className="font-mono-num text-slate-300">{metrics.totalDesignAreaCm2} cm²</dd>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[#34373D]">
            <dt className="text-slate-300 font-medium">Estimasi Biaya Film</dt>
            <dd className="font-mono-num font-semibold text-sky-400">
              Rp {metrics.estimatedCostIdr.toLocaleString('id-ID')}
            </dd>
          </div>
        </dl>

        <label className="block pt-1">
          <span className="block text-[11px] text-slate-400 mb-1">Harga Bahan Film (Rp / meter)</span>
          <input
            type="number"
            min="0"
            step="1000"
            value={roll.pricePerMeterIdr}
            onChange={(e) =>
              onUpdateRoll({ pricePerMeterIdr: Math.max(0, parseInt(e.target.value || '0', 10)) })
            }
            className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          />
        </label>
      </div>
    </aside>
  );
};
