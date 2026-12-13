import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  CheckCircle2,
  FolderOutput,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Sliders,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  CanvasCutLine,
  CanvasTextLabel,
  DesignAsset,
  ExportSettings,
  PanelDimensionsMap,
  PlacedItem,
  RipPresetId,
  RollConfig,
  SpotChannelPolarity,
  SpotWhiteConfig,
} from '../types/dtf';
import {
  buildExportFilename,
  exportSheetPrintFile,
  getLocalExportDateFolder,
  resolveHotFolderExportSubdir,
} from '../utils/exportPipeline';
import { SpotChannelSelector } from './SpotChannelSelector';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';
import { resolveChokeMm, resolveChokePx } from '../utils/spotWhiteEngine';
import {
  canUseDesktopSaveStream,
  ensureHotFolderPermission,
  isElectronDesktop,
  isHotFolderApiSupported,
  openDesktopSaveAsStreamSink,
  openHotFolderDiskStreamSink,
  type ExportDiskStreamSink,
  writeBlobToHotFolder,
  type HotFolderDirectoryHandle,
} from '../utils/hotFolderBridge';
import { collectLowDpiWarningsForSheets } from '../utils/dpiPreflight';
import { getPanelHeightCm } from '../utils/nestingEngine';
import { getPanelWidthCm } from '../utils/panelDimensions';
import {
  resolvePrtMetrics,
  resolvePrtQualitySpec,
} from '../utils/prtEncoder';
import { getColorBarPlacementCm } from '../utils/colorBarLayout';
import { getSheetRepeatCount } from '../utils/repeatPlanner';
import {
  type ExportModalTarget,
  getFullUnlockedSheetIndices,
  getUnlockedNonEmptySheetIndices,
  resolveInitialExportSelection,
  summarizePanelsForExport,
} from '../utils/exportSelection';
import { FlexiPrintRipPanel } from './FlexiPrintRipPanel';
import {
  assessBatchMemorySafety,
  formatBytesCompact,
} from '../utils/exportMemoryGuard';

interface ExportModalProps {
  isOpen: boolean;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  roll: RollConfig;
  sheetHeightCm: number;
  sheetCount: number;
  initialTarget: ExportModalTarget;
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
  hotFolderHandle: HotFolderDirectoryHandle | null;
  hotFolderError: string | null;
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  customIccBytes?: Uint8Array | null;
  onPickHotFolder: () => void;
  onClearHotFolder: () => void;
  onUpdateSpot: (patch: Partial<SpotWhiteConfig>) => void;
  onUpdateExportSettings: (patch: Partial<ExportSettings>) => void;
  onLockSheets: (sheetIndices: number[]) => void;
  onOpenColorCalibration?: () => void;
  onClose: () => void;
  onExportSuccess: (message: string) => void;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  assets,
  placedItems,
  textLabels = [],
  manualCutLines = [],
  roll,
  sheetHeightCm,
  sheetCount,
  initialTarget,
  spotConfig,
  exportSettings,
  hotFolderHandle,
  hotFolderError,
  lockedSheetIndices,
  panelRepeatCounts = {},
  panelDimensionsCm = {},
  customIccBytes,
  onPickHotFolder,
  onClearHotFolder,
  onUpdateSpot,
  onUpdateExportSettings,
  onLockSheets,
  onOpenColorCalibration,
  onClose,
  onExportSuccess,
}) => {
  const [selectedSheets, setSelectedSheets] = useState<number[]>([0]);
  const [deliveryMode, setDeliveryMode] = useState<'download' | 'hotfolder'>(
    hotFolderHandle ? 'hotfolder' : 'download'
  );
  const [showTitanGuide, setShowTitanGuide] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneFiles, setDoneFiles] = useState<
    Array<{ name: string; sizeMb: string; sentToHotFolder: boolean; locked: boolean }>
  >([]);
  const wasOpenRef = useRef(false);

  const panelSummaries = useMemo(
    () =>
      summarizePanelsForExport({
        placedItems,
        roll,
        sheetCount,
        activeSheetHeightCm: sheetHeightCm,
        includeColorBar: exportSettings.includeColorBar,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
      }),
    [
      placedItems,
      roll,
      sheetCount,
      sheetHeightCm,
      exportSettings.includeColorBar,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
    ]
  );

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setSelectedSheets(
        resolveInitialExportSelection({
          summaries: panelSummaries,
          initialTarget,
        })
      );
      setDeliveryMode(hotFolderHandle ? 'hotfolder' : 'download');
      setErrorMsg(null);
      setDoneFiles([]);
      setProgress(0);
      setStatusLabel('');
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialTarget, hotFolderHandle, panelSummaries]);

  if (!isOpen) return null;

  const safeSpotName = sanitizeSpotChannelName(spotConfig.spotChannelName);

  const nonEmptySummaries = panelSummaries.filter((s) => s.itemCount > 0);
  const nonEmptySheets = nonEmptySummaries.map((s) => s.sheetIndex);
  const unlockedNonEmptySheets = getUnlockedNonEmptySheetIndices(panelSummaries);
  const fullUnlockedSheets = getFullUnlockedSheetIndices(panelSummaries);
  const partialUnlockedSummaries = nonEmptySummaries.filter(
    (s) => !s.isLocked && s.isPartial
  );

  const targetList =
    sheetCount <= 1
      ? nonEmptySheets.length > 0
        ? [nonEmptySheets[0]]
        : [0]
      : selectedSheets
          .filter((idx) => idx >= 0 && idx < sheetCount)
          .sort((a, b) => a - b);

  const skippedUnlockedSheets = unlockedNonEmptySheets.filter(
    (idx) => !targetList.includes(idx)
  );
  const matchesSheetSet = (a: number[], b: number[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  const toggleSheetSelection = (sheetIdx: number) => {
    setSelectedSheets((prev) =>
      prev.includes(sheetIdx)
        ? prev.filter((idx) => idx !== sheetIdx)
        : [...prev, sheetIdx].sort((a, b) => a - b)
    );
  };

  const getPanelW = (sheetIdx: number) =>
    getPanelWidthCm(sheetIdx, roll, panelDimensionsCm);
  const getPanelH = (sheetIdx: number) =>
    getPanelHeightCm(
      placedItems,
      sheetIdx,
      roll,
      sheetHeightCm,
      exportSettings.includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );
  const previewSheetIdx = targetList[0] ?? 0;
  const previewPanelW = getPanelW(previewSheetIdx);
  const previewPanelH = getPanelH(previewSheetIdx);
  const isHosonPrt = exportSettings.format === 'hoson_prt';
  const prtQualityMode = exportSettings.prtQualityMode ?? '720x2400_8p';
  const customIccMeta = exportSettings.colorCalibration?.customIccMeta;
  const activePrtSpec = resolvePrtQualitySpec(prtQualityMode, customIccMeta);
  const prtPreviewMetrics = isHosonPrt
    ? resolvePrtMetrics(previewPanelW, previewPanelH, prtQualityMode, customIccMeta)
    : null;
  const estW = prtPreviewMetrics
    ? prtPreviewMetrics.widthPx
    : Math.round((previewPanelW / 2.54) * exportSettings.dpi);
  const estH = prtPreviewMetrics
    ? prtPreviewMetrics.heightPx
    : Math.round((previewPanelH / 2.54) * exportSettings.dpi);

  const canDirectWrite = deliveryMode === 'hotfolder' && hotFolderHandle !== null;
  const fsSupported = isHotFolderApiSupported();
  const inDesktopExe = isElectronDesktop();
  const canStreamToDisk =
    canDirectWrite || (inDesktopExe && canUseDesktopSaveStream());

  const batchMemory = assessBatchMemorySafety({
    sheetTargets: targetList.map((idx) => ({
      sheetIndex: idx,
      rollWidthCm: getPanelW(idx),
      sheetHeightCm: getPanelH(idx),
    })),
    rollWidthCm: previewPanelW,
    format: exportSettings.format,
    dpi: exportSettings.dpi,
    prtQualityMode,
    customIccMeta,
    canStreamToDisk,
  });
  const isMemoryBlocked = batchMemory.worstSeverity === 'blocked';
  const primaryMemNotice =
    batchMemory.blockedPanels[0] || batchMemory.cautionPanels[0] || batchMemory.panels[0];

  const lowDpiWarnings = collectLowDpiWarningsForSheets(assets, placedItems, targetList);
  const colorBarOverlapsItems =
    exportSettings.includeColorBar &&
    placedItems.some((it) => {
      if (!targetList.includes(it.sheetIndex)) return false;
      const barTop = getColorBarPlacementCm(getPanelH(it.sheetIndex)).topCm;
      return it.yCm + it.heightCm > barTop - 0.05;
    });
  const safeRepeatCount = Math.max(1, Math.min(9999, Math.round(exportSettings.repeatCount || 1)));
  const getEffectiveRepeat = (sheetIdx: number): number => {
    const autoRep = getSheetRepeatCount(panelRepeatCounts, sheetIdx);
    return autoRep > 1 ? autoRep : safeRepeatCount;
  };
  const autoRepeatTargets = targetList
    .map((idx) => ({ idx, repeat: getSheetRepeatCount(panelRepeatCounts, idx) }))
    .filter((entry) => entry.repeat > 1);
  const previewFilenames = targetList.map((idx) =>
    buildExportFilename({
      sheetIndex: idx,
      filePrefix: exportSettings.filePrefix,
      repeatCount: getEffectiveRepeat(idx),
      format: exportSettings.format,
    })
  );
  const todayDateFolderLabel = getLocalExportDateFolder();
  const hotFolderDateSubdir = resolveHotFolderExportSubdir(
    exportSettings.organizeByDateFolder
  );

  const handleStartExport = async () => {
    setIsExporting(true);
    setErrorMsg(null);
    setDoneFiles([]);
    setProgress(3);
    setStatusLabel('Menyiapkan kanvas komposit...');

    let hotFolderAuthorized = false;
    if (canDirectWrite && hotFolderHandle) {
      hotFolderAuthorized = await ensureHotFolderPermission(hotFolderHandle);
      if (!hotFolderAuthorized) {
        setErrorMsg(
          'Izin tulis ke Hot Folder ditolak oleh browser. File dialihkan ke unduhan normal agar pekerjaan tidak hilang.'
        );
      }
    }

    const completed: Array<{
      name: string;
      sizeMb: string;
      sentToHotFolder: boolean;
      locked: boolean;
    }> = [];
    const exportedIndices: number[] = [];

    try {
      for (let i = 0; i < targetList.length; i++) {
        const sheetIdx = targetList[i];
        const panelSheetWidthCm = getPanelW(sheetIdx);
        const panelSheetHeightCm = getPanelH(sheetIdx);
        const sheetRepeat = getEffectiveRepeat(sheetIdx);
        const expectedFilename = buildExportFilename({
          sheetIndex: sheetIdx,
          filePrefix: exportSettings.filePrefix,
          repeatCount: sheetRepeat,
          format: exportSettings.format,
        });
        const isStreamableFormat =
          exportSettings.format === 'hoson_prt' ||
          exportSettings.format === 'tiff_cmyk_w1' ||
          exportSettings.format === 'tiff_rgb_w1';
        const panelMem = batchMemory.panels.find((p) => p.sheetIndex === sheetIdx);
        const shouldPreferDiskStream = Boolean(
          isStreamableFormat &&
            panelMem &&
            panelMem.estimatedOutputBytes >= 1.5 * 1024 * 1024 * 1024
        );

        let diskSink: ExportDiskStreamSink | null = null;
        if (isStreamableFormat && hotFolderAuthorized && hotFolderHandle) {
          diskSink = await openHotFolderDiskStreamSink(
            hotFolderHandle,
            expectedFilename,
            hotFolderDateSubdir
          );
        } else if (
          shouldPreferDiskStream &&
          !hotFolderAuthorized &&
          canUseDesktopSaveStream()
        ) {
          const pickedStream = await openDesktopSaveAsStreamSink(expectedFilename);
          if (pickedStream.canceled) {
            throw new Error('Ekspor dibatalkan oleh pengguna.');
          }
          diskSink = pickedStream.sink;
        }

        let result;
        try {
          result = await exportSheetPrintFile({
            assets,
            placedItems,
            textLabels,
            manualCutLines,
            sheetIndex: sheetIdx,
            roll: {
              ...roll,
              widthCm: panelSheetWidthCm,
              lengthCm: panelSheetHeightCm,
            },
            sheetHeightCm: panelSheetHeightCm,
            spotConfig,
            exportSettings: {
              ...exportSettings,
              repeatCount: sheetRepeat,
            },
            customIccBytes,
            chunkSink: diskSink,
            onProgress: (pct, lbl) => {
              const overall = Math.round(((i + pct / 100) / targetList.length) * 100);
              setProgress(overall);
              setStatusLabel(
                targetList.length > 1
                  ? `Panel ${sheetIdx + 1} (${i + 1}/${targetList.length}): ${lbl}`
                  : lbl
              );
            },
          });
          if (diskSink) {
            await diskSink.close();
          }
        } catch (err) {
          if (diskSink) {
            await diskSink.abort().catch(() => {});
          }
          throw err;
        }

        let sentToHotFolder = Boolean(diskSink && hotFolderAuthorized && hotFolderHandle);
        if (!diskSink && result.blob) {
          if (hotFolderAuthorized && hotFolderHandle) {
            try {
              await writeBlobToHotFolder(
                hotFolderHandle,
                result.filename,
                result.blob,
                hotFolderDateSubdir
              );
              sentToHotFolder = true;
            } catch {
              triggerDownload(result.blob, result.filename);
            }
          } else {
            triggerDownload(result.blob, result.filename);
          }
        }

        exportedIndices.push(sheetIdx);
        if (exportSettings.autoLockOnExport) {
          onLockSheets([sheetIdx]);
        }
        const sizeMb = (result.byteLength / (1024 * 1024)).toFixed(2);
        completed.push({
          name: result.filename,
          sizeMb,
          sentToHotFolder,
          locked: exportSettings.autoLockOnExport,
        });
        setDoneFiles([...completed]);

        if (!sentToHotFolder && !diskSink && i < targetList.length - 1) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      setProgress(100);
      const remainingUnlocked = unlockedNonEmptySheets.filter(
        (idx) => !exportedIndices.includes(idx)
      );
      const lockSuffix = exportSettings.autoLockOnExport
        ? remainingUnlocked.length > 0
          ? ` Panel terexport otomatis dikunci (${remainingUnlocked
              .map((i) => `Panel ${i + 1}`)
              .join(', ')} tetap terbuka).`
          : ' Panel otomatis dikunci agar desain tambahan tidak terprint 2×.'
        : '';
      const allHotFolder = completed.every((f) => f.sentToHotFolder);
      if (allHotFolder && hotFolderHandle) {
        const destLabel = hotFolderDateSubdir
          ? `${hotFolderHandle.name}/${hotFolderDateSubdir}`
          : hotFolderHandle.name;
        onExportSuccess(
          completed.length === 1
            ? `File "${completed[0].name}" langsung dikirim ke Hot Folder "${destLabel}".${lockSuffix}`
            : `${completed.length} panel langsung dikirim ke Hot Folder "${destLabel}".${lockSuffix}`
        );
      } else if (completed.length === 1) {
        onExportSuccess(
          `File "${completed[0].name}" (${completed[0].sizeMb} MB) berhasil diunduh.${lockSuffix}`
        );
      } else {
        onExportSuccess(
          `${completed.length} panel siap cetak berhasil diunduh sekaligus.${lockSuffix}`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor file cetak.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      onClick={() => !isExporting && onClose()}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#34373D] flex items-center justify-between shrink-0">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Export File Cetak Siap RIP
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              FlexiPRINT Titan · Maintop · PhotoPrint · Adobe Illustrator &amp; Photoshop
            </p>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#31343B] disabled:opacity-40"
            aria-label="Tutup dialog export"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {sheetCount > 1 && (
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Pilih Panel yang Akan Di-Export ({targetList.length}/{nonEmptySheets.length})
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {fullUnlockedSheets.length > 0 && partialUnlockedSummaries.length > 0 && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => setSelectedSheets(fullUnlockedSheets)}
                      className={`px-2 py-1 text-[10px] rounded border transition-colors whitespace-nowrap ${
                        matchesSheetSet(targetList, fullUnlockedSheets)
                          ? 'border-sky-500/70 bg-sky-600/25 text-sky-200 font-medium'
                          : 'border-[#34373D] bg-[#232529] text-slate-300 hover:text-white'
                      }`}
                    >
                      Hanya Panel Penuh (Lewati Sisa)
                    </button>
                  )}
                  {unlockedNonEmptySheets.length > 0 &&
                    (lockedSheetIndices.length > 0 || partialUnlockedSummaries.length > 0) && (
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => setSelectedSheets(unlockedNonEmptySheets)}
                        className={`px-2 py-1 text-[10px] rounded border transition-colors whitespace-nowrap ${
                          matchesSheetSet(targetList, unlockedNonEmptySheets)
                            ? 'border-sky-500/70 bg-sky-600/25 text-sky-200 font-medium'
                            : 'border-[#34373D] bg-[#232529] text-slate-300 hover:text-white'
                        }`}
                      >
                        Belum Print ({unlockedNonEmptySheets.length})
                      </button>
                    )}
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => setSelectedSheets(nonEmptySheets)}
                    className={`px-2 py-1 text-[10px] rounded border transition-colors whitespace-nowrap ${
                      matchesSheetSet(targetList, nonEmptySheets)
                        ? 'border-sky-500/70 bg-sky-600/25 text-sky-200 font-medium'
                        : 'border-[#34373D] bg-[#232529] text-slate-300 hover:text-white'
                    }`}
                  >
                    Semua ({nonEmptySheets.length})
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                {nonEmptySummaries.map((s) => {
                  const checked = targetList.includes(s.sheetIndex);
                  return (
                    <label
                      key={s.sheetIndex}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border text-[11px] cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#242830] border-sky-500/45 text-slate-100'
                          : 'bg-[#141518] border-[#2C3036] text-slate-400 hover:border-[#3A3E46]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isExporting}
                          checked={checked}
                          onChange={() => toggleSheetSelection(s.sheetIndex)}
                          className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                        />
                        <span className="font-medium whitespace-nowrap">
                          Panel {s.sheetIndex + 1}
                        </span>
                        {s.repeatCount > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-sky-200 font-mono-num text-[10px] whitespace-nowrap">
                            Cetak {s.repeatCount}×
                          </span>
                        )}
                        {s.isPartial && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-700/70 border border-slate-500/60 text-slate-200 text-[10px] whitespace-nowrap">
                            Sisa &lt; {s.panelHeightCm} cm
                          </span>
                        )}
                        {s.isLocked && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/45 text-amber-300 text-[10px] whitespace-nowrap">
                            Sudah Print
                          </span>
                        )}
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                        {s.panelWidthCm}×{s.panelHeightCm} cm · {s.usedLengthCm} cm ({s.fillPercent}%) · {s.itemCount} desain
                      </span>
                    </label>
                  );
                })}
              </div>

              {skippedUnlockedSheets.length > 0 && (
                <p className="text-[11px] text-sky-200/90 leading-snug pt-0.5">
                  <span className="font-medium">
                    {skippedUnlockedSheets.map((i) => `Panel ${i + 1}`).join(', ')}
                  </span>{' '}
                  tidak dicentang → tidak ikut terexport &amp; tetap <strong>Terbuka</strong> agar bisa diisi order berikutnya
                  {exportSettings.autoLockOnExport
                    ? ' (panel terexport otomatis dikunci).'
                    : '.'}
                </p>
              )}
              {targetList.length === 0 && (
                <p className="text-[11px] text-amber-300">
                  Pilih minimal 1 panel di atas untuk mulai export.
                </p>
              )}
            </div>
          )}

          {/* Prefix Nama File & Pengali Jumlah Cetak (Repeat) */}
          <div className="bg-[#1A1B1E] border border-[#34373D] rounded p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">
                  Prefix Nama Panel (DTF1, DTF2...)
                </span>
                <input
                  type="text"
                  maxLength={32}
                  disabled={isExporting}
                  placeholder="DTF"
                  value={exportSettings.filePrefix}
                  onChange={(e) =>
                    onUpdateExportSettings({ filePrefix: e.target.value })
                  }
                  className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>

              <div>
                <label className="block">
                  <span className="block text-[11px] text-slate-400 mb-1">
                    Cetak Berapa Kali (Repeat)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={9999}
                      disabled={isExporting}
                      value={safeRepeatCount}
                      onChange={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        onUpdateExportSettings({
                          repeatCount: Number.isFinite(parsed)
                            ? Math.max(1, Math.min(9999, parsed))
                            : 1,
                        });
                      }}
                      className="w-14 font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <div className="flex items-center gap-1">
                      {[1, 10, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isExporting}
                          onClick={() => onUpdateExportSettings({ repeatCount: preset })}
                          className={`px-1.5 py-1.5 font-mono-num text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
                            safeRepeatCount === preset
                              ? 'border-sky-500/60 bg-sky-600/20 text-sky-300 font-medium'
                              : 'border-[#34373D] bg-[#232529] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {preset}×
                        </button>
                      ))}
                    </div>
                  </div>
                </label>
              </div>
            </div>

            <div className="pt-2 border-t border-[#2A2D33] flex flex-col gap-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400 shrink-0">Nama File Output:</span>
                <span className="font-mono-num text-sky-300 truncate">
                  {previewFilenames.length <= 2
                    ? previewFilenames.join(', ')
                    : `${previewFilenames[0]} – ${previewFilenames[previewFilenames.length - 1]} (${previewFilenames.length} file)`}
                </span>
              </div>
              {autoRepeatTargets.length > 0 && (
                <p className="text-sky-200/90 leading-snug">
                  Keterangan cetak otomatis:{' '}
                  <span className="font-mono-num">
                    {autoRepeatTargets.map((t) => `Panel ${t.idx + 1} → ${t.repeat}×`).join(', ')}
                  </span>{' '}
                  — atur Copies sesuai nama file di RIP.
                </p>
              )}
              {autoRepeatTargets.length === 0 && safeRepeatCount > 1 && (
                <p className="text-slate-400 leading-snug">
                  Cukup render 1 file master per panel (hitungan bahan tetap 1 panel) — atur{' '}
                  <span className="font-mono-num text-slate-200">Copies = {safeRepeatCount}</span>{' '}
                  di software RIP.
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[11px] text-slate-400 mb-1">Target Software RIP</span>
              <select
                value={spotConfig.ripPreset}
                disabled={isExporting}
                onChange={(e) => onUpdateSpot({ ripPreset: e.target.value as RipPresetId })}
                className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="photoshop_action">Photoshop Action (Spot_white · Contract 2px)</option>
                <option value="flexiprint_titan">FlexiPRINT Titan (Spot_White)</option>
                <option value="maintop_photoprint">Maintop / PhotoPrint (W1)</option>
                <option value="acrorip_cadlink">AcroRIP / Cadlink (Spot1)</option>
                <option value="standard_spot">Standar Spot Channel (White)</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-[11px] text-slate-400 mb-1">Format File Output</span>
              <select
                value={exportSettings.format}
                disabled={isExporting}
                onChange={(e) =>
                  onUpdateExportSettings({
                    format: e.target.value as ExportSettings['format'],
                  })
                }
                className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="tiff_cmyk_w1">TIFF CMYK + {safeSpotName}</option>
                <option value="tiff_rgb_w1">TIFF RGB + {safeSpotName}</option>
                <option value="hoson_prt">PRT Langsung Mesin (.prt · TT-HS4720-WV-Mini · Beta)</option>
                <option value="png_rgba">PNG Transparan</option>
                <option value="pdf_print">PDF Skala Fisik (cm)</option>
                <option value="w1_mask_png">PNG Masker {safeSpotName}</option>
              </select>
            </label>
          </div>

          <FlexiPrintRipPanel
            exportSettings={exportSettings}
            spotConfig={spotConfig}
            rollWidthCm={previewPanelW}
            previewHeightCm={previewPanelH}
            disabled={isExporting}
            onUpdateExportSettings={onUpdateExportSettings}
            onUpdateSpot={onUpdateSpot}
            onOpenColorCalibration={onOpenColorCalibration}
          />

          {isHosonPrt && prtPreviewMetrics && (
            <div className="bg-sky-950/30 border border-sky-700/40 rounded px-3 py-2 text-[11px] text-slate-300 leading-snug">
              Mode Langsung Mesin <strong className="text-sky-200">.PRT (TT-HS4720-WV-Mini)</strong>: header 48-byte <span className="font-mono-num">0x5555</span>, urutan <span className="font-mono-num">K·C·M·Y·W</span>, halftone 2-bit Stochastic. Uji 1 strip pendek di PrintExp sebelum produksi massal.
            </div>
          )}

          {(exportSettings.format === 'tiff_cmyk_w1' ||
            exportSettings.format === 'tiff_rgb_w1' ||
            exportSettings.format === 'w1_mask_png') && (
            <div className="space-y-3">
              <SpotChannelSelector
                value={spotConfig.spotChannelName}
                disabled={isExporting}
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
                    disabled={isExporting}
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
            </div>
          )}

          {/* Delivery Destination: Browser Download vs FlexiPRINT Titan Hot Folder */}
          <div className="bg-[#1A1B1E] border border-[#34373D] rounded p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-300">
                Tujuan Output Cetak
              </span>
              <div className="flex items-center bg-[#141518] border border-[#34373D] rounded p-0.5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setDeliveryMode('download')}
                  className={`px-2.5 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                    deliveryMode === 'download'
                      ? 'bg-[#2B2F37] text-slate-100 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Unduh File
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => setDeliveryMode('hotfolder')}
                  className={`px-2.5 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                    deliveryMode === 'hotfolder'
                      ? 'bg-sky-600/25 text-sky-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Hot Folder FlexiPRINT
                </button>
              </div>
            </div>

            {deliveryMode === 'hotfolder' && (
              <div className="space-y-2 pt-1 border-t border-[#2A2D33]">
                {hotFolderHandle ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-emerald-300 truncate">
                      Folder aktif: <strong className="font-mono-num">{hotFolderHandle.name}</strong>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={onPickHotFolder}
                        className="px-2 py-1 text-[11px] rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:text-white whitespace-nowrap"
                      >
                        Ganti
                      </button>
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={onClearHotFolder}
                        className="px-2 py-1 text-[11px] rounded border border-[#34373D] text-slate-400 hover:text-red-300 whitespace-nowrap"
                      >
                        Putuskan
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-slate-400">
                      {fsSupported
                        ? inDesktopExe
                          ? 'Pilih folder tujuan FlexiPRINT Titan di Windows Anda (mis. C:\\DTF_HotFolder).'
                          : 'Pilih folder pantauan FlexiPRINT Titan Production Manager (mis. C:\\DTF_HotFolder).'
                        : 'Browser ini memakai unduhan standar (simpan hasil unduhan ke folder Hot Folder Anda).'}
                    </span>
                    {fsSupported && (
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={onPickHotFolder}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded bg-[#282B31] border border-[#3B404A] text-slate-100 hover:border-sky-500 whitespace-nowrap shrink-0"
                      >
                        <FolderOutput className="w-3.5 h-3.5 text-sky-400" />
                        <span>Pilih Hot Folder</span>
                      </button>
                    )}
                  </div>
                )}

                {hotFolderError && (
                  <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-700/50 rounded p-2">
                    {hotFolderError}
                  </p>
                )}

                <label className="flex items-start justify-between gap-3 text-[11px] text-slate-300 cursor-pointer pt-1 border-t border-[#2A2D33]">
                  <div className="min-w-0">
                    <span className="block font-medium text-slate-200">
                      Buat subfolder tanggal hari ini ({todayDateFolderLabel})
                    </span>
                    <span className="block text-[10px] text-slate-400 truncate">
                      {exportSettings.organizeByDateFolder !== false
                        ? `Simpan ke ${hotFolderHandle ? hotFolderHandle.name : 'HotFolder'}/${todayDateFolderLabel}/${previewFilenames[0] || 'DTF1.tiff'} agar arsip kemarin aman.`
                        : `Simpan langsung ke akar ${hotFolderHandle ? hotFolderHandle.name : 'HotFolder'}/${previewFilenames[0] || 'DTF1.tiff'}.`}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="export-date-folder-toggle"
                    disabled={isExporting}
                    checked={exportSettings.organizeByDateFolder !== false}
                    onChange={(e) =>
                      onUpdateExportSettings({ organizeByDateFolder: e.target.checked })
                    }
                    className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowTitanGuide((v) => !v)}
                  className="flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
                >
                  <span>Panduan sambung di FlexiPRINT Titan Production Manager</span>
                  {showTitanGuide ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showTitanGuide && (
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300 bg-[#141518] border border-[#2C3036] rounded p-2.5">
                    <li>
                      Di Production Manager, klik kanan printer DTF → <strong>Setup Properties → Job Workflow</strong>.
                    </li>
                    <li>
                      Aktifkan <strong>Hot Folder</strong> ke folder yang sama lalu set Incoming Action ke <strong>Hold</strong> (cek dulu) atau <strong>Auto Start</strong>.
                    </li>
                    <li>
                      Di <strong>Job Properties → Color Management → Color Mapping</strong>, pastikan <strong>{safeSpotName}</strong> terpetakan ke tinta <strong>White</strong>.
                    </li>
                    <li>
                      Pastikan urutan cetak DTF di RIP adalah <strong>Color (CMYK) dulu → White di atasnya</strong> (sehingga dilihat dari sisi film bening / hasil press, putih berada di belakang CMYK), dan aktifkan <strong>Mirror</strong> hanya di satu tempat (RIP atau SofNest Studio).
                    </li>
                  </ol>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {isHosonPrt ? (
              <div className="bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2">
                <span className="block text-[10px] text-slate-400">
                  Resolusi RIP .PRT Aktif
                </span>
                <span className="font-mono-num text-xs text-sky-300 mt-0.5 block truncate">
                  {activePrtSpec.xDpi}×{activePrtSpec.yDpi} · {activePrtSpec.passes} Pass
                </span>
              </div>
            ) : (
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Resolusi Cetak</span>
                <select
                  value={exportSettings.dpi}
                  disabled={isExporting}
                  onChange={(e) =>
                    onUpdateExportSettings({
                      dpi: parseInt(e.target.value, 10) as 150 | 300,
                    })
                  }
                  className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  <option value={300}>300 DPI (Produksi)</option>
                  <option value={150}>150 DPI (Cepat / Ringan)</option>
                </select>
              </label>
            )}

            <div className="bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2">
              <span className="block text-[10px] text-slate-400">
                Ukuran Piksel {targetList.length > 1 ? `(Panel ${previewSheetIdx + 1})` : 'per Panel'}
              </span>
              <span className="font-mono-num text-xs text-slate-200 mt-0.5 block">
                {estW} × {estH} px
              </span>
            </div>
          </div>

          {targetList.length > 0 && primaryMemNotice && (
            <div
              data-testid="export-memory-guard"
              data-severity={batchMemory.worstSeverity}
              className={`rounded border px-3 py-2.5 text-[11px] space-y-1.5 ${
                batchMemory.worstSeverity === 'blocked'
                  ? 'border-red-600/60 bg-red-950/45 text-red-100'
                  : batchMemory.worstSeverity === 'caution'
                    ? 'border-amber-600/50 bg-amber-950/35 text-amber-100'
                    : 'border-[#34373D] bg-[#1A1B1E] text-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {batchMemory.worstSeverity === 'ok' ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert
                      className={`w-3.5 h-3.5 shrink-0 ${
                        batchMemory.worstSeverity === 'blocked'
                          ? 'text-red-400'
                          : 'text-amber-400'
                      }`}
                    />
                  )}
                  <span>
                    {batchMemory.worstSeverity === 'ok'
                      ? 'Proteksi Memori: Aman'
                      : primaryMemNotice.headline}
                  </span>
                </span>
                <span className="font-mono-num text-[10px] text-slate-300 shrink-0">
                  Est. {formatBytesCompact(batchMemory.totalEstimatedOutputBytes)} · RAM ~
                  {formatBytesCompact(batchMemory.maxPeakRamBytes)}
                </span>
              </div>
              {batchMemory.worstSeverity !== 'ok' && (
                <p className="text-[11px] leading-snug opacity-90">
                  {primaryMemNotice.detail}
                </p>
              )}
              {batchMemory.primaryRecommendation && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {batchMemory.primaryRecommendation === 'switch_to_strip_tiff' && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() =>
                        onUpdateExportSettings({ format: 'tiff_cmyk_w1' })
                      }
                      className="px-2.5 py-1 text-[11px] font-medium rounded bg-sky-600 text-white hover:bg-sky-500 transition-colors"
                    >
                      Gunakan Strip-TIFF CMYK+Spot (Tetap 300 DPI)
                    </button>
                  )}
                  {batchMemory.primaryRecommendation === 'lower_dpi_150' &&
                    exportSettings.dpi === 300 &&
                    exportSettings.format !== 'hoson_prt' && (
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => onUpdateExportSettings({ dpi: 150 })}
                      className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#2B2F37] border border-[#454A55] text-slate-100 hover:bg-[#353A44] transition-colors"
                    >
                      Turunkan ke 150 DPI
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Tambahkan Tanda Potong Sudut (Crop Marks)</span>
              <input
                type="checkbox"
                disabled={isExporting}
                checked={exportSettings.includeCutMarks}
                onChange={(e) =>
                  onUpdateExportSettings({ includeCutMarks: e.target.checked })
                }
                className="accent-sky-500 w-3.5 h-3.5"
              />
            </label>
            <label className="flex items-start justify-between gap-3 text-xs text-slate-300 cursor-pointer">
              <div>
                <span className="block">Color Bar CMYK-W Otomatis di Bawah Susunan (Strip 1.2 cm)</span>
                <span className="block text-[10px] text-slate-400">
                  Otomatis diberi ruang di bawah objek agar aman tanpa menimpa desain. Matikan jika memakai strip sendiri.
                </span>
              </div>
              <input
                type="checkbox"
                disabled={isExporting}
                checked={exportSettings.includeColorBar}
                onChange={(e) =>
                  onUpdateExportSettings({ includeColorBar: e.target.checked })
                }
                className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
              />
            </label>
            {colorBarOverlapsItems && (
              <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-600/50 rounded px-2.5 py-2 leading-snug">
                Ada objek yang posisinya menyentuh strip Color Bar terbawah. Klik <strong>Susun Otomatis</strong> atau geser objek ke atas agar tidak tertimpa.
              </p>
            )}
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>Kunci panel otomatis setelah export (cegah print 2×)</span>
              <input
                type="checkbox"
                disabled={isExporting}
                checked={exportSettings.autoLockOnExport}
                onChange={(e) =>
                  onUpdateExportSettings({ autoLockOnExport: e.target.checked })
                }
                className="accent-sky-500 w-3.5 h-3.5"
              />
            </label>
          </div>

          <div className="bg-[#1A1B1E] border border-[#34373D] rounded p-3 text-[11px] text-slate-300 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">Contract / Choke ({safeSpotName}):</span>
              <span className="font-mono-num text-sky-300">
                {resolveChokePx(spotConfig, exportSettings.dpi)} px ({resolveChokeMm(spotConfig, exportSettings.dpi).toFixed(2)} mm @ {exportSettings.dpi} DPI)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Polaritas &amp; Swatch TIFF:</span>
              <span className="font-mono-num">
                {(spotConfig.spotPolarity ?? 'photoshop_inverted') === 'photoshop_inverted'
                  ? 'Standar PS/RIP (0=Tinta, 255=Kosong)'
                  : 'Alpha Positif (255=Tinta, 0=Kosong)'}{' '}
                · {(spotConfig.spotDisplayColor ?? 'cmyk_100') === 'cmyk_100' ? 'CMYK 100%' : 'CMYK 0%'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Densitas Tinta Putih:</span>
              <span className="font-mono-num">{spotConfig.whiteDensityPercent}%</span>
            </div>
            <div className="flex justify-between items-center pt-1 border-t border-[#2A2D33]">
              <span className="text-slate-400">Kalibrasi Warna &amp; ICC:</span>
              <span className="inline-flex items-center gap-2">
                <span className="font-mono-num text-slate-200">
                  {exportSettings.colorCalibration?.enabled ? 'Terkalibrasi' : 'Netral'} ·{' '}
                  {exportSettings.colorCalibration?.iccMode === 'custom_icc' &&
                  exportSettings.colorCalibration.customIccMeta
                    ? exportSettings.colorCalibration.customIccMeta.description
                    : exportSettings.colorCalibration?.iccMode === 'none'
                      ? 'Tanpa ICC'
                      : 'sRGB'}
                </span>
                {onOpenColorCalibration && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={onOpenColorCalibration}
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 underline disabled:opacity-40"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                )}
              </span>
            </div>
            {(exportSettings.format === 'tiff_cmyk_w1' ||
              exportSettings.format === 'tiff_rgb_w1') && (
              <p className="text-[10px] text-slate-400 pt-1 border-t border-[#2A2D33] leading-snug">
                Catatan preview Windows: objek putih murni &amp; blok <strong>W</strong> ada di channel{' '}
                <strong className="text-slate-200">{safeSpotName}</strong> (tidak tampil di thumbnail Explorer); buka di FlexiPRINT/RIP atau panel <em>Channels</em> Photoshop untuk melihatnya.
              </p>
            )}
          </div>

          {lowDpiWarnings.length > 0 && (
            <div className="rounded border border-amber-600/50 bg-amber-950/35 p-3 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-medium text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Peringatan Resolusi Desain ({lowDpiWarnings.length} file)</span>
              </div>
              <ul className="space-y-1 text-slate-300 max-h-24 overflow-y-auto">
                {lowDpiWarnings.map((w) => (
                  <li key={w.assetId} className="flex items-center justify-between gap-2">
                    <span className="truncate">{w.name}</span>
                    <span
                      className={`font-mono-num shrink-0 ${
                        w.level === 'critical' ? 'text-red-400' : 'text-amber-300'
                      }`}
                    >
                      {w.effectiveDpi} DPI ({w.level === 'critical' ? 'Pecah' : 'Sedang'})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isExporting && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-300 truncate pr-2">{statusLabel}</span>
                <span className="font-mono-num text-sky-400 shrink-0">{progress}%</span>
              </div>
              <div className="h-1.5 w-full bg-[#1A1B1E] rounded overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-red-300 bg-red-950/60 border border-red-800/60 rounded p-2.5">
              {errorMsg}
            </p>
          )}

          {doneFiles.length > 0 && (
            <div className="text-xs text-emerald-300 bg-emerald-950/50 border border-emerald-800/60 rounded p-2.5 space-y-1 max-h-28 overflow-y-auto">
              {doneFiles.map((df) => (
                <div key={df.name} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">
                      <strong>{df.name}</strong> ({df.sizeMb} MB){' '}
                      {df.sentToHotFolder
                        ? hotFolderDateSubdir
                          ? `→ Hot Folder/${hotFolderDateSubdir}`
                          : '→ Hot Folder'
                        : ''}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-medium ${
                      df.locked ? 'text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    {df.locked ? 'Panel Terkunci' : 'Auto-kunci nonaktif'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#34373D] bg-[#1D1F23] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded border border-[#34373D] text-slate-300 hover:text-white hover:bg-[#2A2D32] disabled:opacity-40"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={isExporting || isMemoryBlocked || targetList.length === 0}
            onClick={handleStartExport}
            className="flex items-center gap-2 px-4 py-2 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            {canDirectWrite ? (
              <FolderOutput className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>
              {isExporting
                ? 'Memproses...'
                : targetList.length === 0
                  ? 'Pilih Panel Dahulu'
                  : canDirectWrite
                    ? targetList.length > 1
                      ? `Kirim ${targetList.length} Panel ke Hot Folder`
                      : `Kirim Panel ${Number(targetList[0]) + 1} ke Hot Folder`
                    : targetList.length > 1
                      ? `Unduh ${targetList.length} Panel Siap Cetak`
                      : `Unduh Panel ${Number(targetList[0]) + 1} Siap Cetak`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
