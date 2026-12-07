import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  RotateCcw,
  Sliders,
  FileCode2,
  AlertTriangle,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import type {
  ColorCalibrationConfig,
  ColorCalibrationPresetId,
  CustomIccMetadata,
  DeepBlackMode,
  DesignAsset,
  ExportSettings,
  PrtQualityMode,
} from '../types/dtf';
import {
  COLOR_CALIBRATION_PRESETS,
  applyCalibrationPreviewToImageData,
  isColorAdjustmentActive,
  normalizeColorCalibration,
} from '../utils/colorCalibration';
import { buildRgbToCmykLutFromIcc, parseIccProfile } from '../utils/iccProfile';
import { PRT_QUALITY_SPECS, resolvePrtQualitySpec } from '../utils/prtEncoder';

const MEDIA_PRESETS = [
  'PET Film DTF Standar (Hot Peel)',
  'PET Film DTF Cold Peel',
  'PET Film Glitter / Metallic',
];

const DEEP_BLACK_OPTIONS: Array<{
  id: DeepBlackMode;
  label: string;
  mix: string;
  hint: string;
}> = [
  {
    id: 'off',
    label: 'Standar Pure K100',
    mix: 'C0·M0·Y0·K100',
    hint: 'Tinta hitam tunggal; irit tinta namun kadang terlihat lebih matte/abu tua.',
  },
  {
    id: 'rich_dtf',
    label: 'Hitam Pekat DTF',
    mix: 'C45·M35·Y35·K100',
    hint: 'Campuran penebalan DTF agar hitam solid pekat meski memakai profil ICC pabrik.',
  },
  {
    id: 'ultra_rich',
    label: 'Ekstra Pekat',
    mix: 'C55·M45·Y45·K100',
    hint: 'Kepekatan maksimal untuk logo hitam pekat di film PET & kaos gelap.',
  },
];

interface ColorCalibrationModalProps {
  isOpen: boolean;
  assets: DesignAsset[];
  selectedAssetId: string | null;
  exportSettings: ExportSettings;
  customIccBytes?: Uint8Array | null;
  onUpdateExportSettings: (patch: Partial<ExportSettings>) => void;
  onUploadCustomIcc: (bytes: Uint8Array, meta: CustomIccMetadata) => Promise<void>;
  onRemoveCustomIcc: () => Promise<void>;
  onClose: () => void;
}

function drawDtfCalibrationChart(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#141518';
  ctx.fillRect(0, 0, w, h);

  const swatches: Array<{ label: string; color: string }> = [
    { label: 'Royal Blue', color: '#1D4ED8' },
    { label: 'Pure Blue', color: '#0000FF' },
    { label: 'Navy', color: '#1E296B' },
    { label: 'Cyan', color: '#00AEEF' },
    { label: 'Red', color: '#DC2626' },
    { label: 'Orange', color: '#EA580C' },
    { label: 'Skin Warm', color: '#E0AC69' },
    { label: 'Green', color: '#16A34A' },
    { label: 'Magenta', color: '#EC008C' },
    { label: 'Yellow', color: '#FFF200' },
    { label: 'Charcoal 90%', color: '#1F1F23' },
    { label: 'Pure Black', color: '#000000' },
  ];

  const cols = 4;
  const rows = 3;
  const pad = 16;
  const gap = 8;
  const cellW = (w - pad * 2 - gap * (cols - 1)) / cols;
  const cellH = (h * 0.68 - pad - gap * (rows - 1)) / rows;

  swatches.forEach((sw, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (cellW + gap);
    const y = pad + row * (cellH + gap);
    ctx.fillStyle = sw.color;
    ctx.fillRect(x, y, cellW, cellH);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x, y + cellH - 18, cellW, 18);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '10px sans-serif';
    ctx.fillText(sw.label, x + 5, y + cellH - 5);
  });

  // Smooth Blue->Purple->Red & Skin gradient bars at bottom
  const barY = h * 0.74;
  const barH = h * 0.18;
  const grad = ctx.createLinearGradient(pad, 0, w - pad, 0);
  grad.addColorStop(0, '#00AEEF');
  grad.addColorStop(0.25, '#0022FF');
  grad.addColorStop(0.5, '#7E22CE');
  grad.addColorStop(0.75, '#EC008C');
  grad.addColorStop(1, '#F97316');
  ctx.fillStyle = grad;
  ctx.fillRect(pad, barY, w - pad * 2, barH);
}

export const ColorCalibrationModal: React.FC<ColorCalibrationModalProps> = ({
  isOpen,
  assets,
  selectedAssetId,
  exportSettings,
  customIccBytes,
  onUpdateExportSettings,
  onUploadCustomIcc,
  onRemoveCustomIcc,
  onClose,
}) => {
  const [previewSourceMode, setPreviewSourceMode] = useState<'asset' | 'chart'>('asset');
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const [iccError, setIccError] = useState<string | null>(null);
  const [isUploadingIcc, setIsUploadingIcc] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cal = useMemo(
    () => normalizeColorCalibration(exportSettings.colorCalibration),
    [exportSettings.colorCalibration]
  );

  const bakedIccLut = useMemo(
    () => (cal.iccMode === 'custom_icc' ? buildRgbToCmykLutFromIcc(customIccBytes) : null),
    [cal.iccMode, customIccBytes]
  );

  const activeAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) || assets[0] || null,
    [assets, selectedAssetId]
  );

  useEffect(() => {
    if (!activeAsset) {
      setPreviewSourceMode('chart');
    } else {
      setPreviewSourceMode('asset');
    }
  }, [activeAsset]);

  // Render Before / After split preview canvas (supports live ICC + Rich Black + slider calibration)
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const w = 440;
    const h = 300;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    // 1. Draw baseline ("Asli / Simulasi K100") into temp buffer
    const origCanvas = document.createElement('canvas');
    origCanvas.width = w;
    origCanvas.height = h;
    const oCtx = origCanvas.getContext('2d', { willReadFrequently: true });
    if (!oCtx) return;

    if (previewSourceMode === 'asset' && activeAsset) {
      oCtx.clearRect(0, 0, w, h);
      const scale = Math.min((w - 24) / activeAsset.canvas.width, (h - 24) / activeAsset.canvas.height);
      const dw = Math.max(1, Math.round(activeAsset.canvas.width * scale));
      const dh = Math.max(1, Math.round(activeAsset.canvas.height * scale));
      const dx = Math.round((w - dw) / 2);
      const dy = Math.round((h - dh) / 2);
      oCtx.imageSmoothingEnabled = true;
      oCtx.imageSmoothingQuality = 'high';
      oCtx.drawImage(activeAsset.canvas, dx, dy, dw, dh);
    } else {
      drawDtfCalibrationChart(oCtx, w, h);
    }

    // 2. Copy calibrated right-half BEFORE soft-proofing left baseline blacks
    const calCanvas = document.createElement('canvas');
    calCanvas.width = w;
    calCanvas.height = h;
    const cCtx = calCanvas.getContext('2d', { willReadFrequently: true });
    if (!cCtx) return;
    cCtx.drawImage(origCanvas, 0, 0);

    const hasCustomIccPreview = Boolean(bakedIccLut && cal.iccMode === 'custom_icc');
    const hasRichBlackPreview = Boolean(cal.enabled && cal.richBlackMode && cal.richBlackMode !== 'off');

    if (hasRichBlackPreview || hasCustomIccPreview) {
      const baseImg = oCtx.getImageData(0, 0, w, h);
      applyCalibrationPreviewToImageData(baseImg.data, cal, bakedIccLut, 'baseline');
      oCtx.putImageData(baseImg, 0, 0);
    }

    if (isColorAdjustmentActive(cal) || hasCustomIccPreview) {
      const imgData = cCtx.getImageData(0, 0, w, h);
      applyCalibrationPreviewToImageData(imgData.data, cal, bakedIccLut, 'calibrated');
      cCtx.putImageData(imgData, 0, 0);
    }

    // 3. Composite split view onto visible preview canvas
    const splitX = Math.round((splitPercent / 100) * w);
    ctx.clearRect(0, 0, w, h);
    if (splitX > 0) {
      ctx.drawImage(origCanvas, 0, 0, splitX, h, 0, 0, splitX, h);
    }
    if (splitX < w) {
      ctx.drawImage(calCanvas, splitX, 0, w - splitX, h, splitX, 0, w - splitX, h);
    }
  }, [isOpen, previewSourceMode, activeAsset, cal, bakedIccLut, splitPercent]);

  if (!isOpen) return null;

  const updateCal = (patch: Partial<ColorCalibrationConfig>) => {
    const next: ColorCalibrationConfig = {
      ...cal,
      ...patch,
    };
    onUpdateExportSettings({ colorCalibration: next });
  };

  const handleSelectPreset = (presetId: ColorCalibrationPresetId) => {
    if (presetId === 'custom') {
      updateCal({ enabled: true, preset: 'custom' });
      return;
    }
    const def = COLOR_CALIBRATION_PRESETS[presetId];
    updateCal({
      ...def.patch,
    });
  };

  const handleSliderChange = (patch: Partial<ColorCalibrationConfig>) => {
    updateCal({
      enabled: true,
      preset: 'custom',
      ...patch,
    });
  };

  const handleResetNeutral = () => {
    updateCal({
      ...COLOR_CALIBRATION_PRESETS.neutral.patch,
      richBlackMode: 'off',
    });
  };

  const handleIccFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIccError(null);
    setIsUploadingIcc(true);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const parsed = parseIccProfile(bytes, file.name);
      if (!parsed.valid || !parsed.meta) {
        setIccError(parsed.error || 'File ICC tidak valid.');
        return;
      }
      await onUploadCustomIcc(bytes, parsed.meta);
      const detectedDpi: 150 | 300 | undefined =
        parsed.meta.xDpi === 150 && parsed.meta.yDpi === 150
          ? 150
          : parsed.meta.xDpi && parsed.meta.xDpi >= 300
            ? 300
            : undefined;
      const hasLiftedBlackPoint =
        parsed.meta.colorSpace === 'CMYK' && (parsed.meta.blackPointLStar ?? 0) >= 12;
      const nextRichBlack: DeepBlackMode | undefined =
        hasLiftedBlackPoint && (!cal.richBlackMode || cal.richBlackMode === 'off')
          ? 'rich_dtf'
          : cal.richBlackMode;
      onUpdateExportSettings({
        prtMediaName: 'auto',
        ...(parsed.meta.qualityMode ? { prtQualityMode: parsed.meta.qualityMode } : {}),
        ...(detectedDpi ? { dpi: detectedDpi } : {}),
        colorCalibration: {
          ...cal,
          enabled: hasLiftedBlackPoint ? true : cal.enabled,
          richBlackMode: nextRichBlack,
          iccMode: 'custom_icc',
          customIccMeta: parsed.meta,
        },
      });
    } catch (err) {
      setIccError(err instanceof Error ? err.message : 'Gagal membaca file ICC.');
    } finally {
      setIsUploadingIcc(false);
    }
  };

  const customMeta = cal.customIccMeta;
  const isCustomIccActive = cal.iccMode === 'custom_icc' && Boolean(customMeta);
  const iccDerivedMediaName =
    isCustomIccActive && customMeta
      ? customMeta.mediaName ||
        customMeta.description ||
        customMeta.fileName.replace(/\.(icc|icm)$/i, '')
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

  const rawQualityMode = exportSettings.prtQualityMode ?? '720x2400_8p';
  const activeQualityMode: PrtQualityMode =
    rawQualityMode === 'icc_auto' && (!isCustomIccActive || !customMeta?.xDpi || !customMeta?.yDpi)
      ? '720x2400_8p'
      : rawQualityMode;
  const iccHasCustomResSpec =
    isCustomIccActive &&
    Boolean(customMeta?.xDpi && customMeta?.yDpi && customMeta?.qualityMode === 'icc_auto');
  const isResolutionFollowingIcc =
    isCustomIccActive &&
    Boolean(customMeta?.qualityMode && activeQualityMode === customMeta.qualityMode);

  const isHosonPrt = exportSettings.format === 'hoson_prt';
  const isTiffRgb = exportSettings.format === 'tiff_rgb_w1';
  const isTiffCmyk = exportSettings.format === 'tiff_cmyk_w1';
  const iccMismatchWithFormat =
    cal.iccMode === 'custom_icc' &&
    customMeta &&
    ((isTiffRgb && customMeta.colorSpace === 'CMYK') ||
      (isTiffCmyk && customMeta.colorSpace === 'RGB'));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#34373D] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-sky-400" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Kalibrasi Warna DTF &amp; Profil ICC (RIP Ready)
              </h2>
              <p className="text-[11px] text-slate-400">
                Sesuaikan keseimbangan warna CMYK/RGB sebelum ekspor &amp; sematkan profil .ICC/.ICM ke file TIFF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#31343B]"
            aria-label="Tutup Kalibrasi Warna & ICC"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Live Before/After Preview + ICC Profile Box */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[#181A1E] border border-[#34373D] rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-200">
                  Preview Perbandingan Warna
                </span>
                <div className="flex items-center bg-[#121316] border border-[#34373D] rounded p-0.5 text-[10px]">
                  {activeAsset && (
                    <button
                      type="button"
                      onClick={() => setPreviewSourceMode('asset')}
                      className={`px-2 py-0.5 rounded transition-colors ${
                        previewSourceMode === 'asset'
                          ? 'bg-[#2B2F37] text-slate-100 font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Desain Aktif
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewSourceMode('chart')}
                    className={`px-2 py-0.5 rounded transition-colors ${
                      previewSourceMode === 'chart'
                        ? 'bg-[#2B2F37] text-slate-100 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Test Warna DTF
                  </button>
                </div>
              </div>

              <div className="relative rounded border border-[#2E3238] overflow-hidden checkerboard-film">
                <canvas
                  ref={canvasRef}
                  className="w-full h-auto block"
                />
                {/* Split line indicator */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-sky-400 pointer-events-none shadow"
                  style={{ left: `${splitPercent}%` }}
                />
                <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-medium text-slate-200 pointer-events-none">
                  {cal.enabled && cal.richBlackMode && cal.richBlackMode !== 'off'
                    ? 'Simulasi K100'
                    : 'Asli'}
                </span>
                <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-sky-900/80 border border-sky-500/40 text-[10px] font-medium text-sky-200 pointer-events-none">
                  {cal.enabled && cal.richBlackMode && cal.richBlackMode !== 'off'
                    ? isCustomIccActive
                      ? 'Rich Black + ICC'
                      : 'Rich Black Pekat'
                    : cal.enabled
                      ? isCustomIccActive
                        ? 'Hasil ICC + Kalibrasi'
                        : 'Hasil Kalibrasi'
                      : isCustomIccActive
                        ? 'Simulasi ICC'
                        : 'Kalibrasi Nonaktif'}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                  <span>Geser Batas Before / After</span>
                  <span className="font-mono-num">{splitPercent}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={splitPercent}
                  onChange={(e) => setSplitPercent(parseInt(e.target.value, 10))}
                  className="w-full studio-slider"
                />
              </div>
            </div>

            {/* ICC Profile Embedding Box */}
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5 text-sky-400" />
                  <h3 className="text-xs font-semibold text-slate-100">
                    Profil ICC di File TIFF (Tag 34675)
                  </h3>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="iccMode"
                    checked={cal.iccMode === 'built_in_srgb'}
                    onChange={() => updateCal({ iccMode: 'built_in_srgb' })}
                    className="accent-sky-500"
                  />
                  <span>Standar sRGB IEC61966-2.1 (Bawaan untuk TIFF RGB)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="iccMode"
                    checked={cal.iccMode === 'custom_icc'}
                    onChange={() =>
                      onUpdateExportSettings({
                        ...(customMeta
                          ? {
                              prtMediaName: 'auto',
                              ...(customMeta.qualityMode
                                ? { prtQualityMode: customMeta.qualityMode }
                                : {}),
                            }
                          : {}),
                        colorCalibration: {
                          ...cal,
                          iccMode: 'custom_icc',
                        },
                      })
                    }
                    className="accent-sky-500"
                  />
                  <span>Gunakan File .ICC / .ICM Printer &amp; RIP Sendiri</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="radio"
                    name="iccMode"
                    checked={cal.iccMode === 'none'}
                    onChange={() => updateCal({ iccMode: 'none' })}
                    className="accent-sky-500"
                  />
                  <span>Tanpa Embed ICC (Biarkan RIP baca langsung)</span>
                </label>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".icc,.icm"
                className="hidden"
                onChange={handleIccFilePicked}
              />

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isUploadingIcc}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded bg-[#262930] border border-[#3B404A] text-slate-100 hover:border-sky-500 disabled:opacity-50 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-400" />
                  <span>{customMeta ? 'Ganti File .ICC / .ICM' : 'Upload File .ICC / .ICM'}</span>
                </button>
                {customMeta && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onRemoveCustomIcc();
                      onUpdateExportSettings({
                        ...(exportSettings.prtMediaName === 'auto'
                          ? { prtMediaName: undefined }
                          : {}),
                        ...(exportSettings.prtQualityMode === 'icc_auto'
                          ? { prtQualityMode: '720x2400_8p' }
                          : {}),
                        colorCalibration: {
                          ...cal,
                          iccMode: 'built_in_srgb',
                          customIccMeta: null,
                        },
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded border border-[#34373D] text-slate-400 hover:text-red-300 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>

              {iccError && (
                <p className="text-[11px] text-red-300 bg-red-950/40 border border-red-700/50 rounded p-2">
                  {iccError}
                </p>
              )}

              {customMeta && (
                <div className="bg-[#141518] border border-[#2D3138] rounded p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-emerald-300 flex items-center gap-1 truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{customMeta.description}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                        Tersimpan
                      </span>
                      <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300">
                        {customMeta.colorSpace}
                      </span>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 font-mono-num">
                    {customMeta.fileName} · v{customMeta.version} ·{' '}
                    {(customMeta.sizeBytes / 1024).toFixed(1)} KB
                  </p>
                  <div className="pt-1.5 border-t border-[#23262C] grid grid-cols-1 gap-1 text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Media (dari ICC):</span>
                      <span className="font-mono-num text-slate-200 truncate">
                        {customMeta.mediaName || customMeta.description}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Resolusi (dari ICC):</span>
                      <span className="font-mono-num text-sky-300 truncate">
                        {customMeta.resolutionLabel || 'Ikut pilihan di bawah (tidak tertulis di ICC)'}
                      </span>
                    </div>
                    {typeof customMeta.blackPointLStar === 'number' && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400">Black Point (bkpt):</span>
                        <span
                          className={`font-mono-num truncate ${
                            customMeta.blackPointLStar >= 12 ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          L* {customMeta.blackPointLStar.toFixed(1)}
                          {typeof customMeta.b2aGridSize === 'number'
                            ? ` · B2A ${customMeta.b2aGridSize}³`
                            : ''}
                        </span>
                      </div>
                    )}
                  </div>
                  {typeof customMeta.blackPointLStar === 'number' &&
                    customMeta.blackPointLStar >= 12 && (
                      <p className="mt-1 text-[10px] leading-snug text-amber-200 bg-amber-950/40 border border-amber-700/45 rounded px-2 py-1.5">
                        Titik hitam ICC ini terukur <strong>L*={customMeta.blackPointLStar.toFixed(1)}</strong> (agak abu/matte jika pure K100). Aktifkan <strong>Hitam Pekat DTF</strong> di panel kanan agar hitam langsung cetak <strong>K=100% + C·M·Y backing</strong>.
                      </p>
                    )}
                </div>
              )}

              {iccMismatchWithFormat && customMeta && (
                <div className="bg-amber-950/40 border border-amber-700/50 rounded p-2.5 text-[11px] text-amber-200 space-y-1.5">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      File ICC ini bertipe <strong>{customMeta.colorSpace}</strong>, sedangkan format output saat ini{' '}
                      <strong>{isTiffCmyk ? 'TIFF CMYK' : 'TIFF RGB'}</strong>.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateExportSettings({
                        format: customMeta.colorSpace === 'CMYK' ? 'tiff_cmyk_w1' : 'tiff_rgb_w1',
                      })
                    }
                    className="px-2.5 py-1 text-[10px] font-medium rounded bg-amber-500/20 border border-amber-500/40 text-amber-100 hover:bg-amber-500/30"
                  >
                    Sesuaikan Format ke TIFF {customMeta.colorSpace}
                  </button>
                </div>
              )}

              {isHosonPrt && cal.iccMode === 'custom_icc' && customMeta?.colorSpace === 'CMYK' && (
                <div className="bg-emerald-950/35 border border-emerald-700/40 rounded p-2.5 text-[11px] text-emerald-200 flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    Mode <strong>.PRT Langsung</strong> akan membaca tabel warna ICC CMYK (B2A0/B2A1) ini untuk memisahkan warna ke K·C·M·Y saat ekspor.
                  </span>
                </div>
              )}

              {/* Media & Resolusi .PRT (Otomatis ikut ICC saat di-upload, setara FlexiPRINT) */}
              <div className="pt-2 border-t border-[#2A2D33] space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-200 flex items-center gap-1.5">
                      <span>Media Output</span>
                      {isMediaFollowingIcc && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                          Ikut ICC
                        </span>
                      )}
                    </span>
                    <span className="font-mono-num text-[10px] text-slate-400">FlexiPRINT RIP</span>
                  </div>
                  <select
                    value={
                      MEDIA_PRESETS.includes(activeMediaValue) ||
                      activeMediaValue === iccDerivedMediaName
                        ? activeMediaValue
                        : MEDIA_PRESETS[0]
                    }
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

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-200 flex items-center gap-1.5">
                      <span>Preset Pass &amp; Resolusi .PRT</span>
                      {isResolutionFollowingIcc && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                          Ikut ICC
                        </span>
                      )}
                    </span>
                    <span className="font-mono-num text-[10px] text-sky-400">TT-HS4720-WV-Mini</span>
                  </div>
                  <select
                    value={activeQualityMode}
                    onChange={(e) =>
                      onUpdateExportSettings({
                        prtQualityMode: e.target.value as PrtQualityMode,
                      })
                    }
                    className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  >
                    {iccHasCustomResSpec && (
                      <option value="icc_auto">
                        {resolvePrtQualitySpec('icc_auto', customMeta).label}
                      </option>
                    )}
                    {Object.values(PRT_QUALITY_SPECS).map((spec) => (
                      <option key={spec.id} value={spec.id}>
                        {spec.label}
                        {isCustomIccActive && customMeta?.qualityMode === spec.id ? ' · dari ICC' : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-500">
                    Media &amp; resolusi otomatis mengikuti profil ICC saat di-upload (bisa disesuaikan manual jika perlu).
                  </p>
                </div>
              </div>

              <p className="text-[10px] text-slate-500 leading-relaxed">
                Tips: Jika warna melenceng di mesin DTF, hindari double-ICC (jika RIP sudah memakai ICC printer DTF, cukup pakai{' '}
                <strong className="text-slate-300">Standar sRGB / Tanpa ICC</strong> lalu koreksi warna lewat slider di kanan).
              </p>
            </div>
          </div>

          {/* Right Column: Color Tuning Controls */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-100">
                  <input
                    type="checkbox"
                    checked={cal.enabled}
                    onChange={(e) => updateCal({ enabled: e.target.checked })}
                    className="accent-sky-500 w-4 h-4"
                  />
                  <span>Aktifkan Koreksi Warna saat Export (TIFF / PNG / PDF)</span>
                </label>
                <button
                  type="button"
                  onClick={handleResetNeutral}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-[#34373D] text-slate-300 hover:text-white hover:border-slate-500 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Netral</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(['neutral', 'dtf_vivid', 'dtf_bright_skin'] as const).map((pid) => {
                  const p = COLOR_CALIBRATION_PRESETS[pid];
                  const active = cal.preset === pid && (pid === 'neutral' ? !cal.enabled : cal.enabled);
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => handleSelectPreset(pid)}
                      className={`text-left p-2.5 rounded border text-xs transition-colors ${
                        active
                          ? 'bg-sky-600/20 border-sky-500/60 text-sky-100'
                          : 'bg-[#141518] border-[#2E3238] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className="block font-medium text-[11px]">{p.label}</span>
                    </button>
                  );
                })}
              </div>
              {cal.preset !== 'custom' && (
                <p className="text-[11px] text-slate-400">
                  {COLOR_CALIBRATION_PRESETS[cal.preset].description}
                </p>
              )}
            </div>

            {/* Deep Black DTF (Rich Black C+M+Y+K) */}
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  Kepekatan Hitam DTF (Deep Black)
                </h3>
                <span className="font-mono-num text-[10px] text-slate-400">
                  {cal.enabled && cal.richBlackMode && cal.richBlackMode !== 'off'
                    ? cal.richBlackMode === 'ultra_rich'
                      ? 'C55·M45·Y45·K100'
                      : 'C45·M35·Y35·K100'
                    : 'Pure K100'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {DEEP_BLACK_OPTIONS.map((opt) => {
                  const activeMode: DeepBlackMode = cal.enabled
                    ? (cal.richBlackMode ?? 'off')
                    : 'off';
                  const isActive = activeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateCal({
                          enabled: opt.id !== 'off' ? true : cal.enabled,
                          richBlackMode: opt.id,
                        })
                      }
                      className={`text-left p-2.5 rounded border text-xs transition-colors ${
                        isActive
                          ? 'bg-sky-600/20 border-sky-500/60 text-sky-100'
                          : 'bg-[#141518] border-[#2E3238] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className="block font-medium text-[11px]">{opt.label}</span>
                      <span className="block font-mono-num text-[10px] text-slate-400 mt-0.5">
                        {opt.mix}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400">
                {
                  (
                    DEEP_BLACK_OPTIONS.find(
                      (o) =>
                        o.id ===
                        (cal.enabled ? (cal.richBlackMode ?? 'off') : 'off')
                    ) || DEEP_BLACK_OPTIONS[0]
                  ).hint
                }
              </p>
            </div>

            {/* Tone & Saturation Sliders */}
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-200">
                Koreksi Pencahayaan &amp; Saturasi
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Brightness (Kecerahan)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.brightness > 0 ? `+${cal.brightness}` : cal.brightness}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={cal.brightness}
                    onChange={(e) =>
                      handleSliderChange({ brightness: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Contrast (Ketajaman)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.contrast > 0 ? `+${cal.contrast}` : cal.contrast}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={cal.contrast}
                    onChange={(e) =>
                      handleSliderChange({ contrast: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Gamma / Midtone (Bayangan)</span>
                    <span className="font-mono-num text-slate-200">{cal.gamma.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.4}
                    step={0.02}
                    value={cal.gamma}
                    onChange={(e) =>
                      handleSliderChange({ gamma: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Saturation (Kepekatan Warna)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.saturation > 0 ? `+${cal.saturation}` : cal.saturation}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={cal.saturation}
                    onChange={(e) =>
                      handleSliderChange({ saturation: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            </div>

            {/* Channel Balance & Anti-Purple / Ink Limit */}
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-200">
                Keseimbangan Tinta C-M-Y-K &amp; Kompensasi DTF
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-cyan-300">Cyan (C)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.cyanOffset > 0 ? `+${cal.cyanOffset}%` : `${cal.cyanOffset}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={cal.cyanOffset}
                    onChange={(e) =>
                      handleSliderChange({ cyanOffset: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-pink-300">Magenta (M)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.magentaOffset > 0 ? `+${cal.magentaOffset}%` : `${cal.magentaOffset}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={cal.magentaOffset}
                    onChange={(e) =>
                      handleSliderChange({ magentaOffset: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-yellow-300">Yellow (Y)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.yellowOffset > 0 ? `+${cal.yellowOffset}%` : `${cal.yellowOffset}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={cal.yellowOffset}
                    onChange={(e) =>
                      handleSliderChange({ yellowOffset: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">Black / K</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.blackOffset > 0 ? `+${cal.blackOffset}%` : `${cal.blackOffset}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={cal.blackOffset}
                    onChange={(e) =>
                      handleSliderChange({ blackOffset: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-sky-300">Anti-Ungu Warna Biru</span>
                    <span className="font-mono-num text-slate-200">{cal.blueDePurple}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={cal.blueDePurple}
                    onChange={(e) =>
                      handleSliderChange({ blueDePurple: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">Batas Tinta Total / TIL (CMYK)</span>
                    <span className="font-mono-num text-slate-200">
                      {cal.totalInkLimitPercent >= 400
                        ? 'Tanpa Batas'
                        : `${cal.totalInkLimitPercent}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={220}
                    max={400}
                    step={5}
                    value={cal.totalInkLimitPercent}
                    onChange={(e) =>
                      handleSliderChange({ totalInkLimitPercent: parseInt(e.target.value, 10) })
                    }
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#1C1E22] border-t border-[#34373D] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-400">
            Status:{' '}
            <strong className={cal.enabled ? 'text-sky-300' : 'text-slate-300'}>
              {cal.enabled ? 'Kalibrasi Warna Aktif' : 'Netral (Tanpa Koreksi Warna)'}
            </strong>
            {' · '}
            ICC:{' '}
            <strong className="text-slate-200">
              {cal.iccMode === 'custom_icc' && customMeta
                ? customMeta.description
                : cal.iccMode === 'built_in_srgb'
                  ? 'sRGB Bawaan'
                  : 'Tanpa ICC'}
            </strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 transition-colors"
          >
            Selesai &amp; Terapkan
          </button>
        </div>
      </div>
    </div>
  );
};
