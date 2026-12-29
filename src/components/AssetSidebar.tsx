import React, { useEffect, useRef, useState } from 'react';
import {
  FileUp,
  Lock,
  Unlock,
  Plus,
  Minus,
  Trash2,
  Sparkles,
  Eye,
  AlertCircle,
  AlertTriangle,
  Crop,
  Scissors,
  RotateCcw,
  Zap,
  Download,
  Palette,
  Compass,
} from 'lucide-react';
import type { DesignAsset, DtfPreflightReport, SpotWhiteConfig } from '../types/dtf';
import type { RasterImportDpiMode } from '../utils/fileParsers';
import { PWAInstallButton } from './PWAInstallButton';
import { evaluateAssetDpi } from '../utils/dpiPreflight';
import { compareAssetPriority } from '../utils/nestingEngine';
import { buildAssetArchiveFilename } from '../utils/assetArchive';
import { analyzeDesignAssetPreflight } from '../utils/dtfPreflight';

interface AssetSidebarProps {
  assets: DesignAsset[];
  selectedAssetId: string | null;
  spotConfig?: SpotWhiteConfig;
  exportDpi?: 150 | 300;
  isParsing: boolean;
  parseError: string | null;
  rasterImportDpiMode: RasterImportDpiMode;
  onChangeRasterImportDpiMode: (mode: RasterImportDpiMode) => void;
  onFilesSelected: (files: FileList | File[]) => void;
  onLoadSamples: () => void;
  onOpenPantoneChart: () => void;
  onSelectAsset: (assetId: string) => void;
  onUpdateAsset: (assetId: string, patch: Partial<DesignAsset>) => void;
  onTogglePriority: (assetId: string) => void;
  onToggleLockRotation: (assetId: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onManualCropAsset: (assetId: string) => void;
  onTrimAsset: (assetId: string) => void;
  onSplitAsset: (assetId: string) => void;
  onInspectSpotWhite: (assetId: string, initialLayer?: 'overlay_magenta' | 'preflight_risk') => void;
  onDownloadAssetPng: (assetId: string) => Promise<void> | void;
  onResetWorkspace: () => void;
  onClearError: () => void;
}

export const AssetSidebar: React.FC<AssetSidebarProps> = ({
  assets,
  selectedAssetId,
  spotConfig,
  exportDpi = 300,
  isParsing,
  parseError,
  rasterImportDpiMode,
  onChangeRasterImportDpiMode,
  onFilesSelected,
  onLoadSamples,
  onOpenPantoneChart,
  onSelectAsset,
  onUpdateAsset,
  onTogglePriority,
  onToggleLockRotation,
  onRemoveAsset,
  onManualCropAsset,
  onTrimAsset,
  onSplitAsset,
  onInspectSpotWhite,
  onDownloadAssetPng,
  onResetWorkspace,
  onClearError,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [downloadingAssetId, setDownloadingAssetId] = useState<string | null>(null);
  const preflightCacheRef = useRef<
    WeakMap<HTMLCanvasElement, { sig: string; report: DtfPreflightReport }>
  >(new WeakMap());

  const preflightByAssetId = React.useMemo(() => {
    const map = new Map<string, DtfPreflightReport>();
    if (!spotConfig) return map;
    const spotSig = `${spotConfig.alphaThreshold}_${spotConfig.chokeUnit ?? 'mm'}_${
      spotConfig.chokePx ?? 2
    }_${spotConfig.chokeMm}_${exportDpi}`;
    for (const asset of assets) {
      const sig = `${asset.widthCm}_${asset.heightCm}_${spotSig}`;
      const cached = preflightCacheRef.current.get(asset.canvas);
      if (cached && cached.sig === sig) {
        map.set(asset.id, cached.report);
      } else {
        const report = analyzeDesignAssetPreflight(asset, spotConfig, exportDpi);
        preflightCacheRef.current.set(asset.canvas, { sig, report });
        map.set(asset.id, report);
      }
    }
    return map;
  }, [assets, spotConfig, exportDpi]);

  const orderedAssets = React.useMemo(
    () =>
      assets
        .map((asset, index) => ({ asset, index }))
        .sort((a, b) => compareAssetPriority(a.asset, b.asset) || a.index - b.index)
        .map((entry) => entry.asset),
    [assets]
  );

  const priorityCount = React.useMemo(
    () => assets.filter((a) => a.isPriority).length,
    [assets]
  );

  useEffect(() => {
    if (!confirmReset) return;
    const t = window.setTimeout(() => setConfirmReset(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmReset]);

  useEffect(() => {
    if (assets.length === 0) setConfirmReset(false);
  }, [assets.length]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files);
    }
  };

  const handleWidthChange = (asset: DesignAsset, nextW: number) => {
    if (!Number.isFinite(nextW) || nextW <= 0) return;
    const clampedW = Math.min(200, Math.max(0.5, nextW));
    if (asset.lockAspect && asset.widthCm > 0) {
      const ratio = asset.heightCm / asset.widthCm;
      onUpdateAsset(asset.id, {
        widthCm: Number(clampedW.toFixed(2)),
        heightCm: Number((clampedW * ratio).toFixed(2)),
      });
    } else {
      onUpdateAsset(asset.id, { widthCm: Number(clampedW.toFixed(2)) });
    }
  };

  const handleHeightChange = (asset: DesignAsset, nextH: number) => {
    if (!Number.isFinite(nextH) || nextH <= 0) return;
    const clampedH = Math.min(300, Math.max(0.5, nextH));
    if (asset.lockAspect && asset.heightCm > 0) {
      const ratio = asset.widthCm / asset.heightCm;
      onUpdateAsset(asset.id, {
        heightCm: Number(clampedH.toFixed(2)),
        widthCm: Number((clampedH * ratio).toFixed(2)),
      });
    } else {
      onUpdateAsset(asset.id, { heightCm: Number(clampedH.toFixed(2)) });
    }
  };

  return (
    <aside className="w-[290px] shrink-0 bg-[#232529] border-r border-[#34373D] flex flex-col h-full overflow-hidden">
      {/* Header & Dropzone */}
      <div className="p-4 border-b border-[#34373D] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-display text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
              Antrean Desain
            </h2>
            <span className="font-mono-num text-[11px] text-slate-400 whitespace-nowrap">
              {assets.length} file
              {priorityCount > 0 && (
                <span className="text-amber-300"> · {priorityCount} Express</span>
              )}
            </span>
          </div>
          {assets.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true);
                } else {
                  setConfirmReset(false);
                  onResetWorkspace();
                }
              }}
              title="Bersihkan seluruh desain dan mulai roll produksi baru"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                confirmReset
                  ? 'border-red-500/70 bg-red-950/60 text-red-200 hover:bg-red-900/70'
                  : 'border-[#34373D] bg-[#1D1F23] text-slate-300 hover:text-white hover:border-slate-500'
              }`}
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>{confirmReset ? 'Yakin Reset?' : 'Roll Baru'}</span>
            </button>
          )}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
          }}
          className={`cursor-pointer rounded-md border border-dashed p-3.5 text-center transition-colors ${
            isDraggingOver
              ? 'border-sky-400 bg-sky-500/10'
              : 'border-[#3E424A] bg-[#1D1F23] hover:border-slate-500 hover:bg-[#25282D]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".ai,.psd,.pdf,.png,.svg,.jpg,.jpeg,.webp,.nestprint"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onFilesSelected(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <FileUp className="w-5 h-5 mx-auto text-sky-400 mb-1.5" />
          <p className="text-xs font-medium text-slate-200">
            {isParsing ? 'Membaca file desain...' : 'Buka File .AI / .PSD / .PNG'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Seret file ke sini atau klik untuk pilih (.ai, .psd, .pdf, .svg, .png)
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onLoadSamples}
            title="Muat 4 contoh desain DTF"
            className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-md border border-[#34373D] bg-[#2A2D32] text-slate-200 hover:bg-[#32363E] transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Contoh DTF</span>
          </button>
          <button
            type="button"
            onClick={onOpenPantoneChart}
            title="Buat Chart Warna Pantone Solid Coated 300 DPI siap cetak & press kaos"
            className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-md border border-amber-500/35 bg-[#2A2D32] text-amber-200 hover:bg-[#34373E] hover:border-amber-400/60 transition-colors whitespace-nowrap"
          >
            <Palette className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Chart Pantone</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span
            className="text-[11px] text-slate-400 whitespace-nowrap"
            title="Otomatis membaca DPI asli file (seperti 600 DPI). Gunakan Default/Paksa 600 DPI jika metadata DPI terhapus."
          >
            DPI Import
          </span>
          <select
            aria-label="Mode DPI Import Gambar"
            value={rasterImportDpiMode}
            onChange={(e) => onChangeRasterImportDpiMode(e.target.value as RasterImportDpiMode)}
            className="flex-1 min-w-0 h-7 px-2 text-[11px] bg-[#1D1F23] border border-[#34373D] rounded text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="auto_300">Auto Baca File (Default 300)</option>
            <option value="auto_600">Auto Baca File (Default 600)</option>
            <option value="force_600">Paksa 600 DPI (PNG/JPG)</option>
          </select>
        </div>

        {parseError && (
          <div className="rounded-md bg-red-950/60 border border-red-800/60 p-2.5 text-[11px] text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">
              <p>{parseError}</p>
              <button
                type="button"
                onClick={onClearError}
                className="mt-1 text-red-300 underline hover:text-white"
              >
                Tutup pesan
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Asset List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#34373D]">
        {assets.length === 0 ? (
          <div className="p-5 text-center space-y-2">
            <p className="text-xs text-slate-400 leading-relaxed">
              Belum ada desain di antrean. Unggah file Illustrator (.ai), Photoshop (.psd), atau klik tombol contoh di atas.
            </p>
          </div>
        ) : (
          orderedAssets.map((asset) => {
            const isSelected = asset.id === selectedAssetId;
            const dpiReport = evaluateAssetDpi(asset);
            return (
              <div
                key={asset.id}
                onClick={() => onSelectAsset(asset.id)}
                className={`p-3.5 transition-colors cursor-pointer ${
                  asset.isPriority
                    ? isSelected
                      ? 'bg-[#2C2B27] border-l-2 border-l-amber-400'
                      : 'bg-amber-500/[0.03] border-l-2 border-l-amber-400/80 hover:bg-[#2A2925]'
                    : isSelected
                      ? 'bg-[#2A2E35]'
                      : 'hover:bg-[#272A2F]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="w-12 h-12 rounded checkerboard-sm border border-[#34373D] shrink-0 flex items-center justify-center overflow-hidden p-0.5">
                    <img
                      src={asset.previewUrl}
                      alt={asset.name}
                      decoding="async"
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-1">
                      <p
                        className="text-xs font-medium text-slate-100 truncate"
                        title={asset.name}
                      >
                        {asset.name}
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveAsset(asset.id);
                        }}
                        aria-label={`Hapus ${asset.name}`}
                        className="p-1 text-slate-500 hover:text-red-400 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="font-mono-num text-[11px] text-slate-400 mt-0.5 truncate">
                      {asset.sourceFormat.toUpperCase()} · {asset.pixelWidth}×{asset.pixelHeight}px ·{' '}
                      {dpiReport.effectiveDpi} DPI
                    </p>
                    {dpiReport.level === 'critical' && (
                      <p className="font-mono-num text-[11px] text-red-400 mt-1 flex items-center gap-1 leading-tight">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{dpiReport.shortLabel} — berisiko pecah, perkecil ukuran</span>
                      </p>
                    )}
                    {dpiReport.level === 'medium' && (
                      <p className="font-mono-num text-[11px] text-amber-300 mt-1 flex items-center gap-1 leading-tight">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{dpiReport.shortLabel} — kurang tajam untuk detail kecil</span>
                      </p>
                    )}
                    {(() => {
                      const pf = preflightByAssetId.get(asset.id);
                      if (!pf) return null;
                      const isSafe = pf.riskLevel === 'aman';
                      return (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectSpotWhite(
                              asset.id,
                              isSafe ? 'overlay_magenta' : 'preflight_risk'
                            );
                          }}
                          title={pf.summary}
                          className={`mt-1 text-left font-mono-num text-[11px] leading-tight block truncate w-full transition-colors ${
                            pf.riskLevel === 'kritis'
                              ? 'text-red-400 hover:text-red-300'
                              : pf.riskLevel === 'perlu_perhatian'
                                ? 'text-amber-300 hover:text-amber-200'
                                : 'text-emerald-400/90 hover:text-emerald-300'
                          }`}
                        >
                          {isSafe
                            ? 'Aman Press · Garis ≥0.5mm'
                            : pf.riskLevel === 'kritis'
                              ? pf.dropoutRiskPixels >= 8
                                ? `Risiko Rontok · ~${pf.minStrokeMm}mm`
                                : `Risiko Alpha Halus · ${pf.softShadowPercent}%`
                              : pf.dropoutRiskPixels >= 8
                                ? `Perlu Cek · Garis ~${pf.minStrokeMm}mm`
                                : `Perlu Cek · Alpha ${pf.softShadowPercent}%`}
                          {asset.originalCanvas ? ' · Diperbaiki' : ''}
                        </button>
                      );
                    })()}
                  </div>
                </div>

                {/* Dimensions & Quantity controls */}
                <div
                  className="mt-3 grid grid-cols-[1fr_auto_1fr] items-end gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <label className="block">
                    <span className="block text-[10px] text-slate-400 mb-1">Lebar (cm)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="200"
                      value={asset.widthCm}
                      onChange={(e) => handleWidthChange(asset, parseFloat(e.target.value))}
                      className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2 py-1 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => onUpdateAsset(asset.id, { lockAspect: !asset.lockAspect })}
                    title={asset.lockAspect ? 'Proporsi terkunci' : 'Proporsi bebas'}
                    className={`p-1.5 rounded border transition-colors ${
                      asset.lockAspect
                        ? 'border-sky-500/40 bg-sky-500/10 text-sky-400'
                        : 'border-[#34373D] bg-[#1A1B1E] text-slate-500'
                    }`}
                  >
                    {asset.lockAspect ? (
                      <Lock className="w-3 h-3" />
                    ) : (
                      <Unlock className="w-3 h-3" />
                    )}
                  </button>

                  <label className="block">
                    <span className="block text-[10px] text-slate-400 mb-1">Tinggi (cm)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="300"
                      value={asset.heightCm}
                      onChange={(e) => handleHeightChange(asset, parseFloat(e.target.value))}
                      className="w-full font-mono-num text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2 py-1 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </label>
                </div>

                <div
                  className="mt-2.5 flex items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center border border-[#34373D] rounded bg-[#1A1B1E] shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAsset(asset.id, { quantity: Math.max(0, asset.quantity - 1) })
                      }
                      className="px-1.5 py-1 text-slate-400 hover:text-white transition-colors"
                      aria-label="Kurangi jumlah"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min="0"
                      max="5000"
                      value={asset.quantity}
                      onChange={(e) =>
                        onUpdateAsset(asset.id, {
                          quantity: Math.max(0, Math.min(5000, parseInt(e.target.value || '0', 10))),
                        })
                      }
                      className="w-11 text-center font-mono-num text-xs bg-transparent text-slate-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateAsset(asset.id, { quantity: asset.quantity + 1 })}
                      className="px-1.5 py-1 text-slate-400 hover:text-white transition-colors"
                      aria-label="Tambah jumlah"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onTogglePriority(asset.id)}
                    aria-pressed={Boolean(asset.isPriority)}
                    title={
                      asset.isPriority
                        ? 'Matikan prioritas Express untuk file ini'
                        : 'Prioritaskan file ini ke bagian bawah panel terbuka agar keluar cetak lebih dulu'
                    }
                    className={`flex-1 flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      asset.isPriority
                        ? 'border-amber-400/70 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                        : 'border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-amber-300 hover:border-amber-500/40'
                    }`}
                  >
                    <Zap className={`w-3 h-3 shrink-0 ${asset.isPriority ? 'fill-amber-300/30' : ''}`} />
                    <span>{asset.isPriority ? 'Express' : 'Express'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`asset-lock-rotation-${asset.id}`}
                    onClick={() => onToggleLockRotation(asset.id)}
                    aria-pressed={Boolean(asset.lockRotation)}
                    title={
                      asset.lockRotation
                        ? 'Rotasi dikunci 0° — desain tidak akan diputar saat penyusunan otomatis'
                        : 'Kunci arah rotasi 0° agar desain gradasi/teks tetap tegak lurus saat cetak'
                    }
                    className={`flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      asset.lockRotation
                        ? 'border-sky-400/70 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                        : 'border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-sky-300 hover:border-sky-500/40'
                    }`}
                  >
                    <Compass className="w-3 h-3 shrink-0" />
                    <span>{asset.lockRotation ? 'Kunci 0°' : '0°'}</span>
                  </button>
                </div>

                <div
                  className="mt-1.5 space-y-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      data-testid={`crop-asset-btn-${asset.id}`}
                      onClick={() => onManualCropAsset(asset.id)}
                      title="Buka editor Crop Manual (potong sebagian area desain)"
                      className="flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-200 hover:text-sky-300 hover:border-sky-500/40 transition-colors whitespace-nowrap"
                    >
                      <Crop className="w-3 h-3 shrink-0 text-sky-400" />
                      <span>Crop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onTrimAsset(asset.id)}
                      title="Potong tepi transparan kosong secara otomatis (Auto-Trim)"
                      className="flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-sky-300 hover:border-sky-500/40 transition-colors whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>Auto-Trim</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSplitAsset(asset.id)}
                      title="Pecah objek terpisah di dalam desain ini"
                      className="flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-sky-300 hover:border-sky-500/40 transition-colors whitespace-nowrap"
                    >
                      <Scissors className="w-3 h-3 shrink-0" />
                      <span>Pecah</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => onInspectSpotWhite(asset.id)}
                      title="Lihat pratinjau lapisan tinta putih (Spot White)"
                      className="flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-sky-300 hover:border-sky-500/40 transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-3 h-3 shrink-0" />
                      <span>Inspektor W1</span>
                    </button>
                    <button
                      type="button"
                      disabled={downloadingAssetId === asset.id}
                      onClick={async () => {
                        setDownloadingAssetId(asset.id);
                        try {
                          await onDownloadAssetPng(asset.id);
                        } finally {
                          setDownloadingAssetId((prev) => (prev === asset.id ? null : prev));
                        }
                      }}
                      title={`Unduh PNG transparan (${buildAssetArchiveFilename(asset.name, asset.widthCm, asset.heightCm)})`}
                      className="flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-emerald-300 hover:border-emerald-500/40 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3 h-3 shrink-0" />
                      <span>{downloadingAssetId === asset.id ? 'Menyiapkan...' : 'Unduh PNG'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Windows Desktop PWA Install Action */}
      <div className="p-3.5 border-t border-[#34373D] bg-[#1E2024]">
        <PWAInstallButton />
      </div>
    </aside>
  );
};
