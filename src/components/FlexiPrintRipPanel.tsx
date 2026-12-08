import React from 'react';
import { Sliders, Zap } from 'lucide-react';
import type {
  DeepBlackMode,
  ExportSettings,
  PrtColorCorrectionMode,
  PrtDitherMode,
  PrtQualityMode,
  SpotWhiteConfig,
  WhiteUnderBlackMode,
} from '../types/dtf';
import { normalizeColorCalibration } from '../utils/colorCalibration';
import {
  PRT_QUALITY_SPECS,
  resolvePrtMetrics,
  resolvePrtQualitySpec,
} from '../utils/prtEncoder';
import { resolveChokeMm, resolveChokePx } from '../utils/spotWhiteEngine';

interface FlexiPrintRipPanelProps {
  exportSettings: ExportSettings;
  spotConfig: SpotWhiteConfig;
  rollWidthCm: number;
  previewHeightCm: number;
  disabled?: boolean;
  onUpdateExportSettings: (patch: Partial<ExportSettings>) => void;
  onUpdateSpot: (patch: Partial<SpotWhiteConfig>) => void;
  onOpenColorCalibration?: () => void;
}

const MEDIA_PRESETS = [
  'PET Film DTF Standar (Hot Peel)',
  'PET Film DTF Cold Peel',
  'PET Film Glitter / Metallic',
];

const WHITE_DENSITY_PRESETS = [60, 75, 85, 100];

export const FlexiPrintRipPanel: React.FC<FlexiPrintRipPanelProps> = ({
  exportSettings,
  spotConfig,
  rollWidthCm,
  previewHeightCm,
  disabled = false,
  onUpdateExportSettings,
  onUpdateSpot,
  onOpenColorCalibration,
}) => {
  const isHosonPrt = exportSettings.format === 'hoson_prt';
  const customIccMeta = exportSettings.colorCalibration?.customIccMeta;
  const iccMode = exportSettings.colorCalibration?.iccMode ?? 'built_in_srgb';
  const isCustomIccActive = iccMode === 'custom_icc' && Boolean(customIccMeta);

  const rawQualityMode = exportSettings.prtQualityMode ?? '720x2400_8p';
  const qualityMode: PrtQualityMode =
    rawQualityMode === 'icc_auto' && (!isCustomIccActive || !customIccMeta?.xDpi || !customIccMeta?.yDpi)
      ? '720x2400_8p'
      : rawQualityMode;
  const colorCorrection = exportSettings.prtColorCorrection ?? 'use_icc';
  const ditherMode = exportSettings.prtDitherMode ?? 'stochastic_fs';
  const smoothGradients = Boolean(exportSettings.prtSmoothGradients);
  const currentCal = normalizeColorCalibration(exportSettings.colorCalibration);
  const richBlackMode: DeepBlackMode = currentCal.enabled
    ? (currentCal.richBlackMode ?? 'off')
    : 'off';

  const outputProfileLabel =
    colorCorrection === 'none'
      ? 'Tanpa Profil (Raw CMYK)'
      : isCustomIccActive && customIccMeta
        ? customIccMeta.fileName
        : iccMode === 'none'
          ? 'Built-in DTF CMYK (Tanpa ICC)'
          : 'Built-in sRGB → DTF CMYK';

  const iccDerivedMediaName =
    isCustomIccActive && customIccMeta
      ? customIccMeta.mediaName ||
        customIccMeta.description ||
        customIccMeta.fileName.replace(/\.(icc|icm)$/i, '')
      : null;

  const activeMediaValue =
    exportSettings.prtMediaName && exportSettings.prtMediaName !== 'auto'
      ? exportSettings.prtMediaName
      : iccDerivedMediaName || MEDIA_PRESETS[0];

  const isMediaFollowingIcc =
    Boolean(iccDerivedMediaName) &&
    (!exportSettings.prtMediaName ||
      exportSettings.prtMediaName === 'auto' ||
      exportSettings.prtMediaName === iccDerivedMediaName);

  const iccHasCustomResSpec =
    isCustomIccActive &&
    Boolean(customIccMeta?.xDpi && customIccMeta?.yDpi && customIccMeta?.qualityMode === 'icc_auto');
  const isResolutionFollowingIcc =
    isCustomIccActive &&
    Boolean(customIccMeta?.qualityMode && qualityMode === customIccMeta.qualityMode);

  const prtMetrics = resolvePrtMetrics(rollWidthCm, previewHeightCm, qualityMode, customIccMeta);

  const refDpi = exportSettings.dpi || 300;
  const chokePx = resolveChokePx(spotConfig, refDpi);
  const chokeMm = resolveChokeMm(spotConfig, refDpi);

  const adjustChokePx = (delta: number) => {
    const nextPx = Math.max(0, Math.min(12, chokePx + delta));
    const nextMm = Number(((nextPx / refDpi) * 25.4).toFixed(2));
    onUpdateSpot({
      chokeUnit: 'px',
      chokePx: nextPx,
      chokeMm: nextMm,
    });
  };

  const applyFlexiPrintPreset = () => {
    onUpdateExportSettings({
      format: 'hoson_prt',
      mirrorHorizontal: true,
      prtQualityMode: qualityMode,
      prtColorCorrection: colorCorrection,
      prtDitherMode: ditherMode,
    });
    if (spotConfig.ripPreset !== 'flexiprint_titan') {
      onUpdateSpot({ ripPreset: 'flexiprint_titan' });
    }
  };

  return (
    <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-3.5 space-y-3 text-[11px]">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2A2D33]">
        <div>
          <span className="block font-medium text-slate-100">
            Pengaturan RIP &amp; Output (Setara FlexiPRINT)
          </span>
          <span className="block text-[10px] text-slate-400">
            {isHosonPrt
              ? `Aktif .PRT Langsung Mesin · ~${(prtMetrics.estimatedBytes / (1024 * 1024)).toFixed(0)} MB`
              : 'Mode TIFF saat ini — aktifkan preset .PRT di kanan jika ingin cetak langsung ke PrintExp'}
          </span>
        </div>

        {(!isHosonPrt || !exportSettings.mirrorHorizontal) && (
          <button
            type="button"
            disabled={disabled}
            onClick={applyFlexiPrintPreset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-medium rounded bg-sky-600/20 border border-sky-500/50 text-sky-200 hover:bg-sky-600/35 whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            <Zap className="w-3 h-3 text-sky-400" />
            <span>Set .PRT + Mirror</span>
          </button>
        )}
      </div>

      {/* Row 1: Color Correction */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400">Color correction</span>
        <div className="sm:col-span-8">
          <select
            value={colorCorrection}
            disabled={disabled}
            onChange={(e) =>
              onUpdateExportSettings({
                prtColorCorrection: e.target.value as PrtColorCorrectionMode,
              })
            }
            className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="use_icc">Use color correction (ICC + Kalibrasi)</option>
            <option value="none">No color correction (Bypass ICC &amp; Kurva)</option>
          </select>
        </div>
      </div>

      {/* Row 2: Output Profile (.icc) */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400">Output profile</span>
        <div className="sm:col-span-8 flex items-center gap-1.5">
          <div
            className="flex-1 min-w-0 font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-200 truncate"
            title={outputProfileLabel}
          >
            {outputProfileLabel}
          </div>
          {onOpenColorCalibration && (
            <button
              type="button"
              disabled={disabled}
              onClick={onOpenColorCalibration}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded bg-[#262930] border border-[#3B404A] text-sky-300 hover:border-sky-500 hover:text-sky-200 whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Sliders className="w-3 h-3" />
              <span>Edit ICC...</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 3: Media */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400 flex items-center gap-1.5">
          <span>Media</span>
          {isMediaFollowingIcc && (
            <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              Ikut ICC
            </span>
          )}
        </span>
        <div className="sm:col-span-8">
          <select
            value={
              MEDIA_PRESETS.includes(activeMediaValue) || activeMediaValue === iccDerivedMediaName
                ? activeMediaValue
                : MEDIA_PRESETS[0]
            }
            disabled={disabled}
            onChange={(e) => {
              const chosen = e.target.value;
              onUpdateExportSettings({
                prtMediaName: chosen === iccDerivedMediaName ? 'auto' : chosen,
              });
            }}
            className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            {iccDerivedMediaName && (
              <option value={iccDerivedMediaName}>{iccDerivedMediaName} (dari ICC)</option>
            )}
            {MEDIA_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {preset}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 4: Resolution & Pass */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400 flex items-center gap-1.5">
          <span>Resolution (.PRT)</span>
          {isResolutionFollowingIcc && (
            <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              Ikut ICC
            </span>
          )}
        </span>
        <div className="sm:col-span-8">
          <select
            value={qualityMode}
            disabled={disabled}
            onChange={(e) =>
              onUpdateExportSettings({
                prtQualityMode: e.target.value as PrtQualityMode,
              })
            }
            className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            {iccHasCustomResSpec && (
              <option value="icc_auto">
                {resolvePrtQualitySpec('icc_auto', customIccMeta).label}
              </option>
            )}
            {Object.values(PRT_QUALITY_SPECS).map((spec) => (
              <option key={spec.id} value={spec.id}>
                {spec.label}
                {isCustomIccActive && customIccMeta?.qualityMode === spec.id ? ' · dari ICC' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 5: Color mode + Choke */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400">Color mode &amp; Choke</span>
        <div className="sm:col-span-8 flex flex-wrap items-center gap-1.5">
          <span className="font-mono-num text-[11px] bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-200 whitespace-nowrap">
            KCMYW (2 bits)
          </span>
          <div className="inline-flex items-center bg-[#141518] border border-[#34373D] rounded overflow-hidden">
            <button
              type="button"
              disabled={disabled || chokePx <= 0}
              onClick={() => adjustChokePx(-1)}
              className="px-2 py-1 text-slate-300 hover:bg-[#262930] disabled:opacity-40"
              title="Kurangi Choke"
            >
              -
            </button>
            <span className="px-2 py-1 font-mono-num text-[11px] text-sky-300 whitespace-nowrap">
              Choke {chokePx}px ({chokeMm.toFixed(2)}mm)
            </span>
            <button
              type="button"
              disabled={disabled || chokePx >= 12}
              onClick={() => adjustChokePx(1)}
              className="px-2 py-1 text-slate-300 hover:bg-[#262930] disabled:opacity-40"
              title="Tambah Choke"
            >
              +
            </button>
          </div>
          <select
            aria-label="Densitas Tinta Putih"
            value={spotConfig.whiteDensityPercent}
            disabled={disabled}
            onChange={(e) =>
              onUpdateSpot({ whiteDensityPercent: parseInt(e.target.value, 10) })
            }
            className="font-mono-num text-[11px] bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-200 focus:outline-none focus:border-sky-500"
          >
            {!WHITE_DENSITY_PRESETS.includes(spotConfig.whiteDensityPercent) && (
              <option value={spotConfig.whiteDensityPercent}>
                W {spotConfig.whiteDensityPercent}%
              </option>
            )}
            {WHITE_DENSITY_PRESETS.map((pct) => (
              <option key={pct} value={pct}>
                W {pct}%
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 5b: Deep Black Density */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400">Kepekatan Hitam</span>
        <div className="sm:col-span-8">
          <select
            aria-label="Kepekatan Hitam DTF"
            value={richBlackMode}
            disabled={disabled || colorCorrection === 'none'}
            onChange={(e) => {
              const mode = e.target.value as DeepBlackMode;
              onUpdateExportSettings({
                colorCalibration: {
                  ...currentCal,
                  enabled: mode !== 'off' ? true : currentCal.enabled,
                  richBlackMode: mode,
                },
              });
            }}
            className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-50"
          >
            <option value="off">Standar ICC / Pure K100 (C0·M0·Y0·K100)</option>
            <option value="rich_dtf">Hitam Pekat DTF — Rich Black (C45·M35·Y35·K100)</option>
            <option value="ultra_rich">Ekstra Pekat — Ultra Rich (C55·M45·Y45·K100)</option>
          </select>
        </div>
      </div>

      {/* Row 5c: White Under Black Anti-Luber Control */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400">Putih di CMYK Hitam</span>
        <div className="sm:col-span-8">
          <select
            aria-label="Putih di CMYK Hitam Anti-Luber"
            value={spotConfig.blackWhiteMode ?? 'anti_luber_auto'}
            disabled={disabled}
            onChange={(e) =>
              onUpdateSpot({
                blackWhiteMode: e.target.value as WhiteUnderBlackMode,
              })
            }
            className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="anti_luber_auto">Anti-Luber Otomatis (55% di Hitam · Aman Semua Kaos)</option>
            <option value="dark_garment">Mode Kaos Gelap (30% di Hitam · Extra Anti-Luber)</option>
            <option value="knockout_black">Knockout Hitam 0% (Tanpa Putih · Khusus Kaos Hitam)</option>
            <option value="full_100">Putih Penuh 100% (Tanpa Pengurangan Hitam)</option>
          </select>
        </div>
      </div>

      {/* Row 6: Dither */}
      <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-1.5 sm:gap-2">
        <span className="sm:col-span-4 text-slate-400">Dither (.PRT)</span>
        <div className="sm:col-span-8">
          <select
            value={ditherMode}
            disabled={disabled}
            onChange={(e) =>
              onUpdateExportSettings({
                prtDitherMode: e.target.value as PrtDitherMode,
              })
            }
            className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="stochastic_fs">Enhanced Stochastic (Floyd-Steinberg)</option>
            <option value="smooth_stochastic">Smooth Stochastic (Anti-Banding Gradasi)</option>
          </select>
        </div>
      </div>

      {/* Row 7: Smooth gradients & Mirror Horizontal */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#2A2D33]">
        <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            disabled={disabled}
            checked={smoothGradients}
            onChange={(e) =>
              onUpdateExportSettings({ prtSmoothGradients: e.target.checked })
            }
            className="accent-sky-500 w-3.5 h-3.5"
          />
          <span>Smooth gradients</span>
        </label>

        <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            disabled={disabled}
            checked={exportSettings.mirrorHorizontal}
            onChange={(e) =>
              onUpdateExportSettings({ mirrorHorizontal: e.target.checked })
            }
            className="accent-sky-500 w-3.5 h-3.5"
          />
          <span className={isHosonPrt && !exportSettings.mirrorHorizontal ? 'text-amber-300 font-medium' : ''}>
            Mirror Horizontal (Transfer DTF)
          </span>
        </label>
      </div>
    </div>
  );
};
