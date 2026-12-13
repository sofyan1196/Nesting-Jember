import React, { useMemo, useState } from 'react';
import { Download, FolderOutput, Lock, Sliders, Unlock, X } from 'lucide-react';
import type {
  DesignAsset,
  ExportSettings,
  PanelDimensionsMap,
  PlacedItem,
  RipPresetId,
  RollConfig,
  SheetMetrics,
  ShopProfile,
  SpotChannelPolarity,
  SpotWhiteConfig,
} from '../types/dtf';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';
import { getPanelHeightCm } from '../utils/nestingEngine';
import { getPanelWidthCm } from '../utils/panelDimensions';
import { SpotChannelSelector } from './SpotChannelSelector';
import { buildExportFilename } from '../utils/exportPipeline';
import { resolveChokeMm, resolveChokePx } from '../utils/spotWhiteEngine';
import { resolvePrtMetrics } from '../utils/prtEncoder';
import { getBottomReserveCm } from '../utils/colorBarLayout';
import { getSheetRepeatCount } from '../utils/repeatPlanner';
import {
  type ExportModalTarget,
  PARTIAL_PANEL_FILL_THRESHOLD,
} from '../utils/exportSelection';
import { FlexiPrintRipPanel } from './FlexiPrintRipPanel';
import {
  assessPanelMemorySafety,
  formatBytesCompact,
} from '../utils/exportMemoryGuard';
import { canUseDesktopSaveStream } from '../utils/hotFolderBridge';

interface ExportCostViewProps {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  roll: RollConfig;
  spotConfig: SpotWhiteConfig;
  metrics: SheetMetrics;
  exportSettings: ExportSettings;
  shopProfile?: ShopProfile;
  hotFolderName: string | null;
  hotFolderError: string | null;
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  onUpdateRoll: (patch: Partial<RollConfig>) => void;
  onUpdateSpot: (patch: Partial<SpotWhiteConfig>) => void;
  onUpdateExportSettings: (patch: Partial<ExportSettings>) => void;
  onUpdateShopProfile?: (patch: Partial<ShopProfile>) => void;
  onOpenShopProfiles?: () => void;
  onPickHotFolder: () => void;
  onClearHotFolder: () => void;
  onToggleLockSheet: (sheetIndex: number) => void;
  onTriggerExport: (target: ExportModalTarget) => void;
  onCloseSheet?: (sheetIndex: number) => void;
  onCloseLockedSheets?: () => void;
  onOpenColorCalibration: () => void;
}

export const ExportCostView: React.FC<ExportCostViewProps> = ({
  assets,
  placedItems,
  roll,
  spotConfig,
  metrics,
  exportSettings,
  shopProfile,
  hotFolderName,
  hotFolderError,
  lockedSheetIndices,
  panelRepeatCounts = {},
  panelDimensionsCm = {},
  onUpdateRoll,
  onUpdateSpot,
  onUpdateExportSettings,
  onUpdateShopProfile,
  onOpenShopProfiles,
  onPickHotFolder,
  onClearHotFolder,
  onToggleLockSheet,
  onTriggerExport,
  onCloseSheet,
  onCloseLockedSheets,
  onOpenColorCalibration,
}) => {
  const [localInkCost, setLocalInkCost] = useState<number>(25000);
  const [localSellPrice, setLocalSellPrice] = useState<number>(95000);

  const inkAndPowderCostPerMeter =
    shopProfile?.inkPowderCostPerMeterIdr ?? localInkCost;
  const sellPricePerMeter = shopProfile?.sellPricePerMeterIdr ?? localSellPrice;

  const setInkAndPowderCostPerMeter = (val: number) => {
    setLocalInkCost(val);
    onUpdateShopProfile?.({ inkPowderCostPerMeterIdr: val });
  };

  const setSellPricePerMeter = (val: number) => {
    setLocalSellPrice(val);
    onUpdateShopProfile?.({ sellPricePerMeterIdr: val });
  };

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const sheetBreakdown = useMemo(() => {
    const bottomReserve = getBottomReserveCm(roll.marginCm, exportSettings.includeColorBar);
    const isFixedLength = !roll.autoExtendLength && !roll.fitToObjects;
    const rows: Array<{
      sheetIndex: number;
      itemCount: number;
      repeatCount: number;
      panelWidthCm: number;
      panelHeightCm: number;
      usedLengthCm: number;
      fillPercent: number;
      isPartial: boolean;
      designAreaCm2: number;
      efficiencyPercent: number;
    }> = [];

    for (let s = 0; s < metrics.sheetCount; s++) {
      const items = placedItems.filter((it) => it.sheetIndex === s);
      const repeatCount = getSheetRepeatCount(panelRepeatCounts, s);
      const panelWidthCm = getPanelWidthCm(s, roll, panelDimensionsCm);
      const panelHeightCm = getPanelHeightCm(
        placedItems,
        s,
        roll,
        metrics.activeSheetHeightCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      let maxBottom = 0;
      let area = 0;
      for (const it of items) {
        area += it.widthCm * it.heightCm;
        maxBottom = Math.max(maxBottom, it.yCm + it.heightCm + bottomReserve);
      }
      const usedLengthCm = Number(maxBottom.toFixed(1));
      const fillPercent =
        items.length === 0 || panelHeightCm <= 0
          ? 0
          : Math.min(100, Math.round((usedLengthCm / panelHeightCm) * 100));
      const hasCustomLength = Boolean(panelDimensionsCm[s]);
      const isPartial =
        items.length > 0 &&
        isFixedLength &&
        !hasCustomLength &&
        repeatCount <= 1 &&
        panelHeightCm > 0 &&
        usedLengthCm < panelHeightCm * PARTIAL_PANEL_FILL_THRESHOLD;
      const denom = panelWidthCm * Math.max(0.5, maxBottom);
      const eff = items.length === 0 ? 0 : Math.min(99.9, (area / denom) * 100);
      rows.push({
        sheetIndex: s,
        itemCount: items.length,
        repeatCount,
        panelWidthCm,
        panelHeightCm,
        usedLengthCm,
        fillPercent,
        isPartial,
        designAreaCm2: Number(area.toFixed(1)),
        efficiencyPercent: Number(eff.toFixed(1)),
      });
    }
    return rows;
  }, [
    placedItems,
    metrics.sheetCount,
    metrics.activeSheetHeightCm,
    roll,
    exportSettings.includeColorBar,
    panelRepeatCounts,
    panelDimensionsCm,
    lockedSheetIndices,
  ]);

  const fullUnlockedCount = sheetBreakdown.filter(
    (r) => r.itemCount > 0 && !lockedSheetIndices.includes(r.sheetIndex) && !r.isPartial
  ).length;
  const partialUnlockedCount = sheetBreakdown.filter(
    (r) => r.itemCount > 0 && !lockedSheetIndices.includes(r.sheetIndex) && r.isPartial
  ).length;

  const totalMeters = metrics.totalUsedRollLengthCm / 100;
  const totalMaterialCost = Math.round(
    totalMeters * (roll.pricePerMeterIdr + inkAndPowderCostPerMeter)
  );
  const totalRevenue = Math.round(totalMeters * sellPricePerMeter);
  const estimatedProfit = totalRevenue - totalMaterialCost;

  const activeSheetWidthCm = metrics.activeSheetWidthCm ?? roll.widthCm;
  const isHosonPrt = exportSettings.format === 'hoson_prt';
  const prtQualityMode = exportSettings.prtQualityMode ?? '720x2400_8p';
  const customIccMeta = exportSettings.colorCalibration?.customIccMeta;
  const prtMetrics = isHosonPrt
    ? resolvePrtMetrics(activeSheetWidthCm, metrics.activeSheetHeightCm, prtQualityMode, customIccMeta)
    : null;
  const estWidthPx = prtMetrics
    ? prtMetrics.widthPx
    : Math.round((activeSheetWidthCm / 2.54) * exportSettings.dpi);
  const estHeightPx = prtMetrics
    ? prtMetrics.heightPx
    : Math.round((metrics.activeSheetHeightCm / 2.54) * exportSettings.dpi);
  const safeSpotName = sanitizeSpotChannelName(spotConfig.spotChannelName);
  const activePanelMemory = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: activeSheetWidthCm,
    sheetHeightCm: metrics.activeSheetHeightCm,
    format: exportSettings.format,
    dpi: exportSettings.dpi,
    prtQualityMode,
    customIccMeta,
    canStreamToDisk: Boolean(hotFolderName) || canUseDesktopSaveStream(),
  });

  return (
    <div className="flex-1 overflow-y-auto bg-[#141518] p-6">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Cost Calculator & Sheet Breakdown */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[#232529] border border-[#34373D] rounded-lg p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-100">
                  Kalkulasi Efisiensi Bahan &amp; Biaya Produksi
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {shopProfile?.shopName ? `${shopProfile.shopName}${shopProfile.operatorDefault ? ` (${shopProfile.operatorDefault})` : ''} · ` : ''}
                  Rincian pemakaian roll film {activeSheetWidthCm} × {metrics.activeSheetHeightCm} cm dan estimasi HPP per meter.
                </p>
              </div>
              {onOpenShopProfiles && (
                <button
                  type="button"
                  onClick={onOpenShopProfiles}
                  className="text-[11px] text-sky-400 hover:text-sky-300 underline whitespace-nowrap shrink-0"
                >
                  Ubah Profil Toko
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-4 border-t border-[#34373D]">
              <div>
                <span className="block text-[11px] text-slate-400">Total Panjang</span>
                <span className="font-mono-num text-lg font-semibold text-slate-100">
                  {totalMeters.toFixed(2)} m
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-400">Efisiensi Rata-Rata</span>
                <span className="font-mono-num text-lg font-semibold text-emerald-400">
                  {metrics.efficiencyPercent.toFixed(1)}%
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-400">Estimasi HPP</span>
                <span className="font-mono-num text-lg font-semibold text-slate-100">
                  Rp {totalMaterialCost.toLocaleString('id-ID')}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-400">Estimasi Margin</span>
                <span className="font-mono-num text-lg font-semibold text-sky-400">
                  Rp {estimatedProfit.toLocaleString('id-ID')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-[#34373D]">
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Harga PET Film / m (Rp)</span>
                <input
                  type="number"
                  step="1000"
                  min="0"
                  value={roll.pricePerMeterIdr}
                  onChange={(e) =>
                    onUpdateRoll({
                      pricePerMeterIdr: Math.max(0, parseInt(e.target.value || '0', 10)),
                    })
                  }
                  className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">
                  Tinta CMYK+W + Powder / m (Rp)
                </span>
                <input
                  type="number"
                  step="1000"
                  min="0"
                  value={inkAndPowderCostPerMeter}
                  onChange={(e) =>
                    setInkAndPowderCostPerMeter(Math.max(0, parseInt(e.target.value || '0', 10)))
                  }
                  className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Harga Jual / m (Rp)</span>
                <input
                  type="number"
                  step="5000"
                  min="0"
                  value={sellPricePerMeter}
                  onChange={(e) =>
                    setSellPricePerMeter(Math.max(0, parseInt(e.target.value || '0', 10)))
                  }
                  className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>
          </div>

          {/* Per-panel table */}
          <div className="bg-[#232529] border border-[#34373D] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#34373D] flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xs font-semibold text-slate-200">
                Daftar Panel Cetak (Gang Sheets)
              </h3>
              {(metrics.sheetCount > 1 || lockedSheetIndices.length > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                  {lockedSheetIndices.length > 0 && onCloseLockedSheets && (
                    <button
                      type="button"
                      data-testid="export-view-close-locked-btn"
                      onClick={onCloseLockedSheets}
                      title={`Tutup ${lockedSheetIndices.length} panel terkunci (Sudah Print) sekaligus & geser panel sisa ke Panel 1 / DTF1`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded border border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25 whitespace-nowrap"
                    >
                      <X className="w-3 h-3" />
                      <span>Tutup Panel Terkunci ({lockedSheetIndices.length})</span>
                    </button>
                  )}
                  {metrics.sheetCount > 1 && fullUnlockedCount > 0 && partialUnlockedCount > 0 && (
                    <button
                      type="button"
                      disabled={placedItems.length === 0}
                      onClick={() => onTriggerExport('full_unlocked')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded border border-sky-500/60 bg-sky-600/20 text-sky-200 hover:bg-sky-600/35 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      <span>Export Panel Penuh ({fullUnlockedCount})</span>
                    </button>
                  )}
                  {metrics.sheetCount > 1 && (
                    <button
                      type="button"
                      disabled={placedItems.length === 0}
                      onClick={() => onTriggerExport('all')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      <span>Export Semua Panel ({metrics.sheetCount})</span>
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1D1F23] text-slate-400 border-b border-[#34373D]">
                  <tr>
                    <th className="py-2.5 px-2 font-medium">Panel</th>
                    <th className="py-2.5 px-2 font-medium">Status</th>
                    <th className="py-2.5 px-2 font-medium text-right">Jumlah</th>
                    <th className="py-2.5 px-2 font-medium text-right">Terpakai</th>
                    <th className="py-2.5 px-2 font-medium text-right">Efis.</th>
                    <th className="py-2.5 px-2 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#34373D]">
                  {sheetBreakdown.map((row) => {
                    const isLocked = lockedSheetIndices.includes(row.sheetIndex);
                    return (
                      <tr key={row.sheetIndex} className="hover:bg-[#2A2D32]">
                        <td className="py-2.5 px-2 font-medium text-slate-200 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <span>Panel {row.sheetIndex + 1}</span>
                            {row.repeatCount > 1 && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-sky-200 font-mono-num text-[10px]">
                                ×{row.repeatCount}
                              </span>
                            )}
                          </div>
                          <span className="block text-[10px] text-slate-400 font-normal font-mono-num">
                            {row.panelWidthCm}×{row.panelHeightCm} cm
                          </span>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {isLocked ? (
                            <span className="inline-block text-amber-300 font-medium leading-tight">
                              Terkunci
                              <span className="block text-[10px] text-amber-300/80 font-normal">
                                Sudah Print
                              </span>
                            </span>
                          ) : row.isPartial ? (
                            <div className="inline-flex flex-col items-start gap-0.5">
                              <span className="text-slate-300 leading-tight">Terbuka</span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-700/70 border border-slate-500/60 text-slate-200 text-[10px] leading-none">
                                Sisa {row.fillPercent}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">Terbuka</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-num text-slate-300 whitespace-nowrap">
                          {row.repeatCount > 1 ? (
                            <div className="leading-tight">
                              <span>{row.itemCount * row.repeatCount} pcs</span>
                              <span className="block text-[10px] text-slate-400">
                                {row.itemCount}×{row.repeatCount}
                              </span>
                            </div>
                          ) : (
                            `${row.itemCount} pcs`
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-num text-slate-300 whitespace-nowrap">
                          {row.repeatCount > 1 ? (
                            <div className="leading-tight">
                              <span>{Number((row.usedLengthCm * row.repeatCount).toFixed(1))} cm</span>
                              <span className="block text-[10px] text-slate-400">
                                {row.usedLengthCm}×{row.repeatCount}
                              </span>
                            </div>
                          ) : (
                            `${row.usedLengthCm} cm`
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-num text-emerald-400 whitespace-nowrap">
                          {row.efficiencyPercent}%
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onToggleLockSheet(row.sheetIndex)}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                                isLocked
                                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25'
                                  : 'bg-[#24272D] border-[#3A3E46] text-slate-300 hover:text-white'
                              }`}
                            >
                              {isLocked ? (
                                <Lock className="w-3 h-3 text-amber-300" />
                              ) : (
                                <Unlock className="w-3 h-3 text-slate-400" />
                              )}
                              <span>{isLocked ? 'Buka' : 'Kunci'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={row.itemCount === 0}
                              aria-label={`Export Panel ${row.sheetIndex + 1}`}
                              onClick={() => onTriggerExport(row.sheetIndex)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#2B2F37] border border-[#3B404A] text-slate-100 hover:bg-sky-600 hover:border-sky-500 disabled:opacity-40 whitespace-nowrap"
                            >
                              <Download className="w-3 h-3" />
                              <span>Export</span>
                            </button>
                            {onCloseSheet && (
                              <button
                                type="button"
                                aria-label={`Tutup Panel ${row.sheetIndex + 1}`}
                                title={`Tutup Panel ${row.sheetIndex + 1} (selesai cetak) — panel berikutnya otomatis bergeser ke Panel 1 / DTF1`}
                                onClick={() => onCloseSheet(row.sheetIndex)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#24272D] border border-[#3A3E46] text-slate-300 hover:bg-red-500/20 hover:border-red-500/50 hover:text-red-200 transition-colors whitespace-nowrap"
                              >
                                <X className="w-3 h-3" />
                                <span>Tutup</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Itemized Assets Summary */}
          {assets.length > 0 && (
            <div className="bg-[#232529] border border-[#34373D] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#34373D]">
                <h3 className="font-display text-xs font-semibold text-slate-200">
                  Rincian Desain Terpasang
                </h3>
              </div>
              <div className="divide-y divide-[#34373D]">
                {assets.map((a) => {
                  const placedForAsset = placedItems.reduce(
                    (sum, p) =>
                      p.assetId === a.id
                        ? sum + getSheetRepeatCount(panelRepeatCounts, p.sheetIndex)
                        : sum,
                    0
                  );
                  return (
                    <div
                      key={a.id}
                      className="px-5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-200 truncate max-w-[260px]">
                        {assetMap.get(a.id)?.name}
                      </span>
                      <span className="font-mono-num text-slate-400">
                        {a.widthCm} × {a.heightCm} cm · {placedForAsset} pcs terpasang
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Print Output & RIP Configuration */}
        <div className="lg:col-span-5">
          <div className="bg-[#232529] border border-[#34373D] rounded-lg p-5 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Konfigurasi Output Siap RIP
            </h2>

            <label className="block">
              <span className="block text-[11px] text-slate-400 mb-1">Target Software RIP</span>
              <select
                value={spotConfig.ripPreset}
                onChange={(e) => onUpdateSpot({ ripPreset: e.target.value as RipPresetId })}
                className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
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

            {(exportSettings.format === 'tiff_cmyk_w1' ||
              exportSettings.format === 'tiff_rgb_w1') && (
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">
                  Polaritas Channel Spot ({safeSpotName})
                </span>
                <select
                  value={spotConfig.spotPolarity ?? 'photoshop_inverted'}
                  onChange={(e) =>
                    onUpdateSpot({
                      spotPolarity: e.target.value as SpotChannelPolarity,
                    })
                  }
                  className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  <option value="photoshop_inverted">
                    Standar Photoshop &amp; RIP DTF (0 = Tinta Putih, 255 = Kosong · Anti-Ngblok)
                  </option>
                  <option value="positive_alpha">
                    Alpha Positif (255 = Tinta Putih, 0 = Kosong)
                  </option>
                </select>
              </label>
            )}

            <label className="block">
              <span className="block text-[11px] text-slate-400 mb-1">Format File Output</span>
              <select
                value={exportSettings.format}
                onChange={(e) =>
                  onUpdateExportSettings({
                    format: e.target.value as ExportSettings['format'],
                  })
                }
                className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="tiff_cmyk_w1">
                  TIFF CMYK + Spot {safeSpotName} (FlexiPRINT Titan / Maintop / AI)
                </option>
                <option value="tiff_rgb_w1">TIFF RGB + Spot {safeSpotName} (Standar RIP)</option>
                <option value="hoson_prt">
                  PRT Langsung Mesin (.prt · TT-HS4720-WV-Mini · Beta)
                </option>
                <option value="png_rgba">PNG Transparan Resolusi Penuh</option>
                <option value="pdf_print">PDF Vektor/Raster Skala Fisik (cm)</option>
                <option value="w1_mask_png">PNG Masker Spot {safeSpotName} Terpisah</option>
              </select>
            </label>

            <FlexiPrintRipPanel
              exportSettings={exportSettings}
              spotConfig={spotConfig}
              rollWidthCm={activeSheetWidthCm}
              previewHeightCm={metrics.activeSheetHeightCm}
              onUpdateExportSettings={onUpdateExportSettings}
              onUpdateSpot={onUpdateSpot}
              onOpenColorCalibration={onOpenColorCalibration}
            />

            {!isHosonPrt && (
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Resolusi Cetak (DPI)</span>
                <select
                  value={exportSettings.dpi}
                  onChange={(e) =>
                    onUpdateExportSettings({
                      dpi: parseInt(e.target.value, 10) as 150 | 300,
                    })
                  }
                  className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  <option value={300}>300 DPI — Standar Produksi Tajam</option>
                  <option value={150}>150 DPI — Ekspor Cepat / Uji Cetak</option>
                </select>
              </label>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">
                  Prefix Nama Panel
                </span>
                <input
                  type="text"
                  maxLength={32}
                  placeholder="DTF"
                  value={exportSettings.filePrefix}
                  onChange={(e) =>
                    onUpdateExportSettings({ filePrefix: e.target.value })
                  }
                  className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">
                  Cetak Berapa Kali
                </span>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={Math.max(1, Math.min(9999, Math.round(exportSettings.repeatCount || 1)))}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    onUpdateExportSettings({
                      repeatCount: Number.isFinite(parsed)
                        ? Math.max(1, Math.min(9999, parsed))
                        : 1,
                    });
                  }}
                  className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>
            <p className="font-mono-num text-[11px] text-sky-300 truncate">
              Contoh file:{' '}
              {buildExportFilename({
                sheetIndex: 0,
                filePrefix: exportSettings.filePrefix,
                repeatCount:
                  getSheetRepeatCount(panelRepeatCounts, 0) > 1
                    ? getSheetRepeatCount(panelRepeatCounts, 0)
                    : exportSettings.repeatCount,
                format: exportSettings.format,
              })}
              {metrics.sheetCount > 1
                ? ` – ${buildExportFilename({
                    sheetIndex: metrics.sheetCount - 1,
                    filePrefix: exportSettings.filePrefix,
                    repeatCount:
                      getSheetRepeatCount(panelRepeatCounts, metrics.sheetCount - 1) > 1
                        ? getSheetRepeatCount(panelRepeatCounts, metrics.sheetCount - 1)
                        : exportSettings.repeatCount,
                    format: exportSettings.format,
                  })}`
                : ''}
            </p>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Sertakan Tanda Potong Sudut (Crop Marks)</span>
                <input
                  type="checkbox"
                  checked={exportSettings.includeCutMarks}
                  onChange={(e) =>
                    onUpdateExportSettings({ includeCutMarks: e.target.checked })
                  }
                  className="accent-sky-500 w-3.5 h-3.5"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Color Bar CMYK-W Otomatis di Bawah Susunan (Strip 1.2 cm)</span>
                <input
                  type="checkbox"
                  checked={exportSettings.includeColorBar}
                  onChange={(e) =>
                    onUpdateExportSettings({ includeColorBar: e.target.checked })
                  }
                  className="accent-sky-500 w-3.5 h-3.5"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Kunci panel otomatis setelah export (cegah print 2×)</span>
                <input
                  type="checkbox"
                  checked={exportSettings.autoLockOnExport}
                  onChange={(e) =>
                    onUpdateExportSettings({ autoLockOnExport: e.target.checked })
                  }
                  className="accent-sky-500 w-3.5 h-3.5"
                />
              </label>
            </div>

            <dl className="pt-3 border-t border-[#34373D] space-y-1.5 text-[11px]">
              <div className="flex justify-between">
                <dt className="text-slate-400">Dimensi Fisik Output</dt>
                <dd className="font-mono-num text-slate-200">
                  {activeSheetWidthCm} × {metrics.activeSheetHeightCm} cm
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Dimensi Piksel</dt>
                <dd className="font-mono-num text-slate-200">
                  {estWidthPx} × {estHeightPx} px
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Estimasi File &amp; Memori</dt>
                <dd
                  className={`font-mono-num ${
                    activePanelMemory.severity === 'blocked'
                      ? 'text-red-400'
                      : activePanelMemory.severity === 'caution'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                  }`}
                >
                  ~{formatBytesCompact(activePanelMemory.estimatedOutputBytes)} (
                  {activePanelMemory.severity === 'blocked'
                    ? 'Melebihi Batas'
                    : activePanelMemory.isStripRendered
                      ? 'Strip-Render Aman'
                      : 'Aman'}
                  )
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-400">Choke Spot ({safeSpotName})</dt>
                <dd className="font-mono-num text-sky-300">
                  {resolveChokePx(spotConfig, exportSettings.dpi)} px ({resolveChokeMm(spotConfig, exportSettings.dpi).toFixed(2)} mm) · {spotConfig.whiteDensityPercent}%
                </dd>
              </div>
              <div className="flex justify-between items-center pt-1">
                <dt className="text-slate-400">Warna &amp; Profil ICC</dt>
                <dd className="flex items-center gap-2">
                  <span className="font-mono-num text-slate-200">
                    {exportSettings.colorCalibration?.enabled ? 'Terkalibrasi' : 'Netral'} ·{' '}
                    {exportSettings.colorCalibration?.iccMode === 'custom_icc' &&
                    exportSettings.colorCalibration.customIccMeta
                      ? exportSettings.colorCalibration.customIccMeta.colorSpace
                      : exportSettings.colorCalibration?.iccMode === 'none'
                        ? 'Tanpa ICC'
                        : 'sRGB'}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenColorCalibration}
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 underline"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Atur</span>
                  </button>
                </dd>
              </div>
            </dl>

            {/* FlexiPRINT Titan Hot Folder Connection Box */}
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-200">
                  Hot Folder FlexiPRINT Titan
                </span>
                {hotFolderName ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onPickHotFolder}
                      className="text-[11px] text-sky-400 hover:text-sky-300 underline"
                    >
                      Ganti
                    </button>
                    <button
                      type="button"
                      onClick={onClearHotFolder}
                      className="text-[11px] text-slate-400 hover:text-red-300"
                    >
                      Putus
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onPickHotFolder}
                    className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 whitespace-nowrap"
                  >
                    <FolderOutput className="w-3.5 h-3.5" />
                    <span>Hubungkan Folder</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                {hotFolderName
                  ? `Terhubung ke "${hotFolderName}" — ekspor bisa langsung dikirim ke antrean Production Manager.`
                  : 'Sambungkan ke Hot Folder Production Manager (Setup Properties → Job Workflow) untuk kirim otomatis.'}
              </p>
              {hotFolderError && (
                <p className="text-[11px] text-amber-300">{hotFolderError}</p>
              )}
            </div>

            <button
              type="button"
              disabled={placedItems.length === 0}
              onClick={() => onTriggerExport(metrics.sheetCount > 1 ? 'all' : 0)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>
                {metrics.sheetCount > 1
                  ? `Export Semua Panel (${metrics.sheetCount} File)`
                  : 'Export File Siap Cetak Sekarang'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
