import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Download,
  CheckCircle2,
  FolderOutput,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Sliders,
} from 'lucide-react';
import type {
  DesignAsset,
  ExportSettings,
  PlacedItem,
  RipPresetId,
  RollConfig,
  SpotChannelPolarity,
  SpotWhiteConfig,
} from '../types/dtf';
import { buildExportFilename, exportSheetPrintFile } from '../utils/exportPipeline';
import { SpotChannelSelector } from './SpotChannelSelector';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';
import { resolveChokeMm, resolveChokePx } from '../utils/spotWhiteEngine';
import {
  ensureHotFolderPermission,
  isElectronDesktop,
  isHotFolderApiSupported,
  writeBlobToHotFolder,
  type HotFolderDirectoryHandle,
} from '../utils/hotFolderBridge';
import { collectLowDpiWarningsForSheets } from '../utils/dpiPreflight';
import { getPanelHeightCm } from '../utils/nestingEngine';
import {
  PRT_MAX_SAFE_BYTES,
  PRT_QUALITY_SPECS,
  resolvePrtMetrics,
} from '../utils/prtEncoder';
import type { PrtQualityMode } from '../types/dtf';

interface ExportModalProps {
  isOpen: boolean;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  roll: RollConfig;
  sheetHeightCm: number;
  sheetCount: number;
  initialTarget: number | 'all' | 'unlocked';
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
  hotFolderHandle: HotFolderDirectoryHandle | null;
  hotFolderError: string | null;
  lockedSheetIndices: number[];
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
  roll,
  sheetHeightCm,
  sheetCount,
  initialTarget,
  spotConfig,
  exportSettings,
  hotFolderHandle,
  hotFolderError,
  lockedSheetIndices,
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
  const [selectedTarget, setSelectedTarget] = useState<number | 'all' | 'unlocked'>(initialTarget);
  const [deliveryMode, setDeliveryMode] = useState<'download' | 'hotfolder'>(
    hotFolderHandle ? 'hotfolder' : 'download'
  );
  const [showTitanGuide, setShowTitanGuide] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneFiles, setDoneFiles] = useState<
    Array<{ name: string; sizeMb: string; sentToHotFolder: boolean }>
  >([]);

  useEffect(() => {
    if (isOpen) {
      setSelectedTarget(initialTarget);
      setDeliveryMode(hotFolderHandle ? 'hotfolder' : 'download');
      setErrorMsg(null);
      setDoneFiles([]);
      setProgress(0);
      setStatusLabel('');
    }
  }, [isOpen, initialTarget, hotFolderHandle]);

  const panelItemCounts = useMemo(() => {
    return Array.from({ length: sheetCount }).map(
      (_, i) => placedItems.filter((it) => it.sheetIndex === i).length
    );
  }, [placedItems, sheetCount]);

  if (!isOpen) return null;

  const safeSpotName = sanitizeSpotChannelName(spotConfig.spotChannelName);

  const nonEmptySheets = panelItemCounts
    .map((count, idx) => ({ count, idx }))
    .filter((entry) => entry.count > 0)
    .map((entry) => entry.idx);

  const unlockedNonEmptySheets = nonEmptySheets.filter(
    (idx) => !lockedSheetIndices.includes(idx)
  );

  const targetList =
    selectedTarget === 'unlocked'
      ? unlockedNonEmptySheets.length > 0
        ? unlockedNonEmptySheets
        : nonEmptySheets.length > 0
          ? nonEmptySheets
          : [0]
      : selectedTarget === 'all'
        ? nonEmptySheets.length > 0
          ? nonEmptySheets
          : [0]
        : [selectedTarget];

  const getPanelH = (sheetIdx: number) =>
    getPanelHeightCm(placedItems, sheetIdx, roll, sheetHeightCm);
  const previewSheetIdx = targetList[0] ?? 0;
  const isHosonPrt = exportSettings.format === 'hoson_prt';
  const prtQualityMode = exportSettings.prtQualityMode ?? '720x2400_8p';
  const prtPreviewMetrics = isHosonPrt
    ? resolvePrtMetrics(roll.widthCm, getPanelH(previewSheetIdx), prtQualityMode)
    : null;
  const estW = prtPreviewMetrics
    ? prtPreviewMetrics.widthPx
    : Math.round((roll.widthCm / 2.54) * exportSettings.dpi);
  const estH = prtPreviewMetrics
    ? prtPreviewMetrics.heightPx
    : Math.round((getPanelH(previewSheetIdx) / 2.54) * exportSettings.dpi);
  const prtExceedsSafeLimit = Boolean(
    prtPreviewMetrics && prtPreviewMetrics.estimatedBytes > PRT_MAX_SAFE_BYTES
  );

  const lowDpiWarnings = collectLowDpiWarningsForSheets(assets, placedItems, targetList);
  const colorBarOverlapsItems =
    exportSettings.includeColorBar &&
    placedItems.some(
      (it) =>
        targetList.includes(it.sheetIndex) &&
        it.yCm + it.heightCm > getPanelH(it.sheetIndex) - 2.05
    );
  const safeRepeatCount = Math.max(1, Math.min(9999, Math.round(exportSettings.repeatCount || 1)));
  const previewFilenames = targetList.map((idx) =>
    buildExportFilename({
      sheetIndex: idx,
      filePrefix: exportSettings.filePrefix,
      repeatCount: safeRepeatCount,
      format: exportSettings.format,
    })
  );

  const canDirectWrite = deliveryMode === 'hotfolder' && hotFolderHandle !== null;
  const fsSupported = isHotFolderApiSupported();
  const inDesktopExe = isElectronDesktop();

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

    const completed: Array<{ name: string; sizeMb: string; sentToHotFolder: boolean }> = [];
    const exportedIndices: number[] = [];

    try {
      for (let i = 0; i < targetList.length; i++) {
        const sheetIdx = targetList[i];
        const panelSheetHeightCm = getPanelH(sheetIdx);
        const result = await exportSheetPrintFile({
          assets,
          placedItems,
          sheetIndex: sheetIdx,
          roll,
          sheetHeightCm: panelSheetHeightCm,
          spotConfig,
          exportSettings,
          customIccBytes,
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

        let sentToHotFolder = false;
        if (hotFolderAuthorized && hotFolderHandle) {
          try {
            await writeBlobToHotFolder(hotFolderHandle, result.filename, result.blob);
            sentToHotFolder = true;
          } catch {
            triggerDownload(result.blob, result.filename);
          }
        } else {
          triggerDownload(result.blob, result.filename);
        }

        exportedIndices.push(sheetIdx);
        const sizeMb = (result.blob.size / (1024 * 1024)).toFixed(2);
        completed.push({ name: result.filename, sizeMb, sentToHotFolder });
        setDoneFiles([...completed]);

        if (!sentToHotFolder && i < targetList.length - 1) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      if (exportedIndices.length > 0 && exportSettings.autoLockOnExport) {
        onLockSheets(exportedIndices);
      }

      setProgress(100);
      const lockSuffix = exportSettings.autoLockOnExport
        ? ' Panel otomatis dikunci agar desain tambahan tidak terprint 2×.'
        : '';
      const allHotFolder = completed.every((f) => f.sentToHotFolder);
      if (allHotFolder && hotFolderHandle) {
        onExportSuccess(
          completed.length === 1
            ? `File "${completed[0].name}" langsung dikirim ke Hot Folder "${hotFolderHandle.name}".${lockSuffix}`
            : `${completed.length} panel langsung dikirim ke Hot Folder "${hotFolderHandle.name}".${lockSuffix}`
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
      if (exportedIndices.length > 0 && exportSettings.autoLockOnExport) {
        onLockSheets(exportedIndices);
      }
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
            <label className="block">
              <span className="block text-[11px] text-slate-400 mb-1">Target Panel Cetak</span>
              <select
                value={
                  selectedTarget === 'all'
                    ? 'all'
                    : selectedTarget === 'unlocked'
                      ? 'unlocked'
                      : String(selectedTarget)
                }
                disabled={isExporting}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedTarget(
                    val === 'all' ? 'all' : val === 'unlocked' ? 'unlocked' : parseInt(val, 10)
                  );
                }}
                className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {unlockedNonEmptySheets.length > 0 && lockedSheetIndices.length > 0 && (
                  <option value="unlocked">
                    Hanya Panel Belum Diprint ({unlockedNonEmptySheets.map((i) => `Panel ${i + 1}`).join(', ')})
                  </option>
                )}
                <option value="all">
                  Semua Panel Sekaligus (Panel 1 – {sheetCount} · {nonEmptySheets.length} file)
                </option>
                {Array.from({ length: sheetCount }).map((_, i) => (
                  <option key={i} value={String(i)}>
                    Panel {i + 1} saja ({roll.widthCm} × {getPanelH(i)} cm · {panelItemCounts[i]} desain
                    {lockedSheetIndices.includes(i) ? ' · Sudah Print' : ''})
                  </option>
                ))}
              </select>
            </label>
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
                  <div className="flex items-center gap-1.5">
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
                      className="w-20 font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <div className="flex items-center gap-1">
                      {[1, 10, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={isExporting}
                          onClick={() => onUpdateExportSettings({ repeatCount: preset })}
                          className={`px-2 py-1.5 font-mono-num text-[11px] rounded border transition-colors whitespace-nowrap shrink-0 ${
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
              {safeRepeatCount > 1 && (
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

          {isHosonPrt && prtPreviewMetrics && (
            <div className="bg-sky-950/30 border border-sky-700/40 rounded p-3 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-sky-200">
                  Direct RIP Mode: Hoson TT-HS4720-WV-Mini (.PRT)
                </span>
                <span className="font-mono-num text-sky-300">
                  5-Ch KCMYW · 2-bit · ~{(prtPreviewMetrics.estimatedBytes / (1024 * 1024)).toFixed(0)} MB
                </span>
              </div>
              <p className="text-slate-300 leading-snug">
                Menghasilkan file biner <strong className="text-slate-100">.prt</strong> langsung (header 48-byte <span className="font-mono-num">0x5555</span>, urutan <span className="font-mono-num">K·C·M·Y·W</span>, halftone 2-bit Stochastic). Uji 1 strip pendek di PrintExp sebelum produksi massal.
              </p>
              {!exportSettings.mirrorHorizontal && (
                <div className="flex items-center justify-between gap-2 bg-amber-950/40 border border-amber-700/40 rounded px-2.5 py-1.5 text-amber-200">
                  <span>PrintExp mencetak .PRT apa adanya — aktifkan Mirror Horizontal agar hasil press tidak terbalik.</span>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => onUpdateExportSettings({ mirrorHorizontal: true })}
                    className="px-2 py-0.5 text-[10px] font-medium rounded bg-amber-500/20 border border-amber-500/40 text-amber-100 hover:bg-amber-500/30 whitespace-nowrap shrink-0"
                  >
                    Aktifkan Mirror
                  </button>
                </div>
              )}
              {prtExceedsSafeLimit && (
                <p className="text-red-300 bg-red-950/50 border border-red-700/50 rounded px-2.5 py-1.5">
                  Ukuran .PRT (~{(prtPreviewMetrics.estimatedBytes / (1024 * 1024 * 1024)).toFixed(2)} GB) melewati batas aman 1.85 GB. Pilih mode <strong>720×1200 4 Pass</strong> atau perpendek panjang panel.
                </p>
              )}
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
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Resolusi &amp; Pass .PRT</span>
                <select
                  value={prtQualityMode}
                  disabled={isExporting}
                  onChange={(e) =>
                    onUpdateExportSettings({
                      prtQualityMode: e.target.value as PrtQualityMode,
                    })
                  }
                  className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {Object.values(PRT_QUALITY_SPECS).map((spec) => (
                    <option key={spec.id} value={spec.id}>
                      {spec.label}
                    </option>
                  ))}
                </select>
              </label>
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

          <div className="space-y-2 pt-1">
            <label className="flex items-start justify-between gap-3 text-xs text-slate-300 cursor-pointer">
              <div>
                <span className="block">Mirror Horizontal (Flip Transfer DTF)</span>
                <span className="block text-[10px] text-slate-400">
                  Centang jika RIP tidak auto-mirror agar sisi film bening / hasil press tidak terbalik.
                </span>
              </div>
              <input
                type="checkbox"
                disabled={isExporting}
                checked={exportSettings.mirrorHorizontal}
                onChange={(e) =>
                  onUpdateExportSettings({ mirrorHorizontal: e.target.checked })
                }
                className="accent-sky-500 w-3.5 h-3.5 mt-0.5 shrink-0"
              />
            </label>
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
                <span className="block">Tambahkan Color Bar C-M-Y-K-White (Strip 2 cm di bawah)</span>
                <span className="block text-[10px] text-slate-400">
                  Matikan centang ini jika Anda sudah memakai strip CMYK sendiri agar tidak dobel.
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
                Strip Color Bar 2 cm di bawah akan menimpa bagian bawah objek karena posisi objek masuk ke 2 cm terbawah. Matikan centang Color Bar di atas jika ingin panjang file pas objek tanpa terpotong.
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
                <div key={df.name} className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">
                    <strong>{df.name}</strong> ({df.sizeMb} MB){' '}
                    {df.sentToHotFolder ? '→ Hot Folder' : ''}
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
            disabled={isExporting || prtExceedsSafeLimit}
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
