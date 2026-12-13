import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Layers, CheckCircle2, ShieldAlert, RotateCcw, Sparkles } from 'lucide-react';
import type {
  DesignAsset,
  DtfPreflightReport,
  ExportSettings,
  SpotChannelPolarity,
  SpotDisplayColorMode,
  SpotPreviewLayerMode,
  SpotWhiteConfig,
  WhiteUnderBlackMode,
} from '../types/dtf';
import {
  renderSpotInspectionCanvas,
  resolveChokeMm,
  resolveChokePx,
} from '../utils/spotWhiteEngine';
import {
  analyzeDtfPreflightFromRgba,
  renderPreflightRiskOverlayCanvas,
} from '../utils/dtfPreflight';
import { SpotChannelSelector } from './SpotChannelSelector';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';

interface SpotWhiteInspectorViewProps {
  assets: DesignAsset[];
  selectedAssetId: string | null;
  spotConfig: SpotWhiteConfig;
  exportDpi?: 150 | 300;
  exportFormat?: ExportSettings['format'];
  initialLayerMode?: SpotPreviewLayerMode;
  onSelectAsset: (assetId: string) => void;
  onUpdateSpot: (patch: Partial<SpotWhiteConfig>) => void;
  onUpdateExportFormat?: (format: ExportSettings['format']) => void;
  onApplyPreflightFix?: (
    assetId: string,
    action: 'thicken_lines' | 'harden_alpha' | 'reset'
  ) => void;
  onLoadSamples: () => void;
}

export const SpotWhiteInspectorView: React.FC<SpotWhiteInspectorViewProps> = ({
  assets,
  selectedAssetId,
  spotConfig,
  exportDpi = 300,
  exportFormat = 'tiff_rgb_w1',
  initialLayerMode,
  onSelectAsset,
  onUpdateSpot,
  onUpdateExportFormat,
  onApplyPreflightFix,
  onLoadSamples,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [layerMode, setLayerMode] = useState<SpotPreviewLayerMode>(
    initialLayerMode || 'overlay_magenta'
  );
  const [loupeZoom, setLoupeZoom] = useState<number>(2);
  const [canvasPixelWidth, setCanvasPixelWidth] = useState<number | null>(null);
  const [preflightReport, setPreflightReport] = useState<DtfPreflightReport | null>(null);

  useEffect(() => {
    if (initialLayerMode) {
      setLayerMode(initialLayerMode);
    }
  }, [initialLayerMode]);
  const [stats, setStats] = useState({
    coveragePercent: 0,
    chokedPixelsRemoved: 0,
    radiusPx: 0,
  });

  const activeAsset =
    assets.find((a) => a.id === selectedAssetId) || assets[0] || null;

  const cachedWorkRef = useRef<{
    assetCanvas: HTMLCanvasElement;
    widthCm: number;
    heightCm: number;
    workCanvas: HTMLCanvasElement;
    effectiveDpi: number;
  } | null>(null);

  useEffect(() => {
    if (!activeAsset || !canvasRef.current) return;

    let rafId: number | null = window.requestAnimationFrame(() => {
      rafId = null;
      if (!canvasRef.current) return;

      const prev = cachedWorkRef.current;
      let workCanvas: HTMLCanvasElement;
      let effectiveDpi: number;

      if (
        prev &&
        prev.assetCanvas === activeAsset.canvas &&
        prev.widthCm === activeAsset.widthCm &&
        prev.heightCm === activeAsset.heightCm
      ) {
        workCanvas = prev.workCanvas;
        effectiveDpi = prev.effectiveDpi;
      } else {
        // Bounded working preview canvas (max 680px) scaled accurately to physical cm @ 150 DPI ratio
        const targetPreviewDpi = 150;
        const maxDim = 680;
        const desiredW = Math.round((activeAsset.widthCm / 2.54) * targetPreviewDpi);
        const desiredH = Math.round((activeAsset.heightCm / 2.54) * targetPreviewDpi);
        const scale = Math.min(1, maxDim / Math.max(1, Math.max(desiredW, desiredH)));
        const w = Math.max(24, Math.round(desiredW * scale));
        const h = Math.max(24, Math.round(desiredH * scale));
        effectiveDpi = targetPreviewDpi * scale;

        workCanvas = document.createElement('canvas');
        workCanvas.width = w;
        workCanvas.height = h;
        const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (wCtx) {
          wCtx.imageSmoothingEnabled = true;
          wCtx.imageSmoothingQuality = 'high';
          wCtx.drawImage(activeAsset.canvas, 0, 0, w, h);
        }
        cachedWorkRef.current = {
          assetCanvas: activeAsset.canvas,
          widthCm: activeAsset.widthCm,
          heightCm: activeAsset.heightCm,
          workCanvas,
          effectiveDpi,
        };
      }

      if (layerMode === 'preflight_risk') {
        const pfReport = renderPreflightRiskOverlayCanvas(
          workCanvas,
          canvasRef.current,
          spotConfig,
          effectiveDpi,
          exportDpi
        );
        setPreflightReport(pfReport);
        const spotStats = renderSpotInspectionCanvas(
          workCanvas,
          document.createElement('canvas'),
          spotConfig,
          'overlay_magenta',
          effectiveDpi,
          exportDpi
        );
        setStats(spotStats);
      } else {
        const res = renderSpotInspectionCanvas(
          workCanvas,
          canvasRef.current,
          spotConfig,
          layerMode,
          effectiveDpi,
          exportDpi
        );
        setStats(res);
        const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (wCtx) {
          const img = wCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
          const { report } = analyzeDtfPreflightFromRgba({
            rgba: img.data,
            width: workCanvas.width,
            height: workCanvas.height,
            effectiveDpi,
            spotConfig,
            exportDpi,
          });
          setPreflightReport(report);
        }
      }
      setCanvasPixelWidth(workCanvas.width);
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [activeAsset, spotConfig, layerMode, exportDpi]);

  const chokePxAtExport = resolveChokePx(spotConfig, exportDpi);
  const chokeMmEffective = resolveChokeMm(spotConfig, exportDpi);
  const chokeUnit = spotConfig.chokeUnit ?? 'mm';
  const blackWhiteMode = spotConfig.blackWhiteMode ?? 'anti_luber_auto';
  const spotPolarity = spotConfig.spotPolarity ?? 'photoshop_inverted';
  const spotDisplayColor = spotConfig.spotDisplayColor ?? 'cmyk_100';
  const safeSpotName = sanitizeSpotChannelName(spotConfig.spotChannelName);

  const isPhotoshopActionActive =
    spotConfig.spotChannelName === 'Spot_white' &&
    chokeUnit === 'px' &&
    (spotConfig.chokePx ?? 2) === 2 &&
    spotPolarity === 'photoshop_inverted' &&
    spotDisplayColor === 'cmyk_100';

  const handleApplyPhotoshopPreset = () => {
    onUpdateSpot({
      ripPreset: 'photoshop_action',
      spotChannelName: 'Spot_white',
      chokeUnit: 'px',
      chokePx: 2,
      alphaThreshold: 128,
      whiteDensityPercent: 100,
      mode: 'all_opaque',
      spotPolarity: 'photoshop_inverted',
      spotDisplayColor: 'cmyk_100',
    });
    if (onUpdateExportFormat) {
      onUpdateExportFormat('tiff_rgb_w1');
    }
  };

  if (!activeAsset) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#141518] p-8">
        <div className="max-w-md text-center space-y-4 bg-[#1E2024] border border-[#34373D] rounded-lg p-7">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Inspektor Spot White (W1) &amp; Contract / Choke
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Tambahkan file desain terlebih dahulu untuk memeriksa lapisan Spot White W1,
            mengatur penyusutan tepi (choke) agar tinta putih tidak bocor di pinggiran objek,
            dan menguji simulasi press di kain gelap.
          </p>
          <button
            type="button"
            onClick={onLoadSamples}
            className="px-4 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 transition-colors"
          >
            Muat 4 Contoh Desain DTF
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex h-full overflow-hidden bg-[#141518]">
      {/* Left Inspection Viewport */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="h-11 shrink-0 bg-[#1E2024] border-b border-[#34373D] px-4 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-400">Desain:</span>
            <select
              value={activeAsset.id}
              onChange={(e) => onSelectAsset(e.target.value)}
              className="text-xs bg-[#15171A] border border-[#34373D] rounded px-2.5 py-1 text-slate-100 max-w-[240px] focus:outline-none focus:border-sky-500"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.widthCm}×{a.heightCm} cm)
                </option>
              ))}
            </select>
          </div>

          {/* Layer Mode Switcher */}
          <div className="flex items-center bg-[#15171A] border border-[#34373D] rounded p-0.5 shrink-0">
            {(
              [
                { id: 'composite_cmyk', label: 'CMYK Normal' },
                { id: 'overlay_magenta', label: `Overlay Choke (${safeSpotName})` },
                { id: 'spot_white_only', label: `Channel ${safeSpotName} Saja` },
                { id: 'press_simulation', label: 'Simulasi Kaos Hitam' },
                { id: 'preflight_risk', label: 'Peta Risiko DTF' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setLayerMode(m.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  layerMode === m.id
                    ? m.id === 'preflight_risk'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-[#2B2F37] text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Loupe Zoom */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setLoupeZoom((z) => Math.max(1, z - 1))}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#2A2D32]"
              aria-label="Perkecil inspeksi"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-num text-[11px] text-slate-200 w-10 text-center">
              {loupeZoom * 100}%
            </span>
            <button
              type="button"
              onClick={() => setLoupeZoom((z) => Math.min(6, z + 1))}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#2A2D32]"
              aria-label="Perbesar inspeksi"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Canvas Inspection Well */}
        <div className="flex-1 overflow-auto p-8 flex items-center justify-center">
          <div className="relative inline-block checkerboard-film border border-[#34373D] rounded shadow-2xl overflow-auto max-w-full max-h-full p-4">
            <canvas
              ref={canvasRef}
              style={{
                width: canvasPixelWidth ? canvasPixelWidth * (loupeZoom * 0.5) : 'auto',
                imageRendering: loupeZoom >= 3 ? 'pixelated' : 'auto',
              }}
              className="block mx-auto"
            />
          </div>
        </div>

        {/* Legend bar */}
        <div className="h-9 shrink-0 bg-[#1E2024] border-t border-[#34373D] px-4 flex items-center justify-between text-[11px] text-slate-400">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-pink-400" />
              <span>
                {layerMode === 'preflight_risk' ? (
                  <>
                    Peta Risiko DTF: area <strong className="text-red-400 font-medium">Merah</strong> = garis tipis &lt;0.5 mm rawan rontok · area{' '}
                    <strong className="text-amber-300 font-medium">Kuning</strong> = bayangan/alpha halus rawan putih pecah
                  </>
                ) : layerMode === 'spot_white_only' ? (
                  <>
                    Channel <strong className="text-white font-medium">{safeSpotName}</strong>: area{' '}
                    <strong className="text-white font-medium">Putih</strong> = dicetak tinta putih · area{' '}
                    <strong className="text-slate-200 font-medium">kotak-kotak transparan</strong> = kosong (0% tinta, tidak ikut tercetak)
                  </>
                ) : (
                  <>
                    Mode Overlay: area <strong className="text-pink-300 font-medium">Magenta</strong> = tinta putih {safeSpotName}, tepi{' '}
                    <strong className="text-sky-300 font-medium">Cyan</strong> = margin penyusutan Choke
                  </>
                )}
              </span>
            </span>
          </div>
          <span className="font-mono-num text-slate-300">
            Cakupan {safeSpotName}: {stats.coveragePercent}% · Choke: {chokePxAtExport} px ({chokeMmEffective.toFixed(2)} mm @ {exportDpi} DPI)
          </span>
        </div>
      </div>

      {/* Right Technical Spot White Panel */}
      <aside className="w-[320px] shrink-0 bg-[#232529] border-l border-[#34373D] p-5 overflow-y-auto space-y-5">
        {/* DTF Dropout & Shadow Preflight Panel */}
        <div
          data-testid="preflight-inspector-card"
          className="rounded-md border border-[#34373D] bg-[#1A1B1E] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <ShieldAlert
                className={`w-3.5 h-3.5 shrink-0 ${
                  preflightReport?.riskLevel === 'kritis'
                    ? 'text-red-400'
                    : preflightReport?.riskLevel === 'perlu_perhatian'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              />
              <span>Preflight Anti-Rontok DTF</span>
            </h3>
            <span
              className={`font-mono-num text-[11px] font-medium ${
                preflightReport?.riskLevel === 'kritis'
                  ? 'text-red-400'
                  : preflightReport?.riskLevel === 'perlu_perhatian'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {preflightReport?.riskLevel === 'kritis'
                ? 'Risiko Tinggi'
                : preflightReport?.riskLevel === 'perlu_perhatian'
                  ? 'Perlu Cek'
                  : 'Aman Press'}
            </span>
          </div>

          {preflightReport && (
            <>
              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div>
                  <span className="block text-[10px] text-slate-400">Garis Min</span>
                  <span className="font-mono-num text-slate-100 font-medium">
                    {preflightReport.dropoutRiskPixels > 0
                      ? `${preflightReport.minStrokeMm} mm`
                      : '≥ 0.5 mm'}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Area Tipis</span>
                  <span className="font-mono-num text-slate-100 font-medium">
                    {preflightReport.dropoutRiskPercent}%
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Alpha Halus</span>
                  <span className="font-mono-num text-slate-100 font-medium">
                    {preflightReport.softShadowPercent}%
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-300 leading-snug">
                {preflightReport.summary}
              </p>

              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setLayerMode((m) =>
                      m === 'preflight_risk' ? 'overlay_magenta' : 'preflight_risk'
                    )
                  }
                  className={`flex-1 px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                    layerMode === 'preflight_risk'
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/50'
                  }`}
                >
                  {layerMode === 'preflight_risk' ? 'Tutup Peta Risiko' : 'Lihat Peta Risiko'}
                </button>
              </div>

              {onApplyPreflightFix && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onApplyPreflightFix(activeAsset.id, 'thicken_lines')}
                    title="Tebalkan garis tipis +1 px non-destruktif agar lem powder menempel kuat"
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>Perkuat Garis</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPreflightFix(activeAsset.id, 'harden_alpha')}
                    title="Padatkan bayangan/alpha semi-transparan agar tidak mencetak putih pucat"
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>Keraskan Alpha</span>
                  </button>
                </div>
              )}

              {onApplyPreflightFix && activeAsset.originalCanvas && (
                <button
                  type="button"
                  onClick={() => onApplyPreflightFix(activeAsset.id, 'reset')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded border border-[#34373D] bg-[#232529] text-slate-300 hover:text-white hover:border-slate-500 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Kembalikan ke File Asli</span>
                </button>
              )}
            </>
          )}
        </div>

        <div>
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Pengaturan Contract / Choke ({safeSpotName})
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Menyusutkan lapisan dasar tinta putih ke dalam batas warna agar tidak muncul garis putih tipis di tepi sablon pada film transparan.
          </p>
          <button
            type="button"
            onClick={handleApplyPhotoshopPreset}
            className={`mt-3 w-full px-3 py-2 text-xs font-medium rounded border transition-colors text-left flex items-center justify-between ${
              isPhotoshopActionActive
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                : 'border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
            }`}
          >
            <span>Samakan Action PS (contract 2)</span>
            <span className="font-mono-num text-[10px] opacity-90">
              {isPhotoshopActionActive ? 'Aktif' : '2px · Spot_white'}
            </span>
          </button>
        </div>

        <div className="space-y-4 pt-3 border-t border-[#34373D]">
          <SpotChannelSelector
            value={spotConfig.spotChannelName}
            onChange={(spotChannelName) => onUpdateSpot({ spotChannelName })}
          />
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-300 font-medium">Nilai Contract / Choke</span>
              <div className="flex items-center bg-[#15171A] border border-[#34373D] rounded p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSpot({
                      chokeUnit: 'px',
                      chokePx: Math.round(resolveChokePx(spotConfig, exportDpi)),
                    })
                  }
                  className={`px-2 py-0.5 rounded font-mono-num ${
                    chokeUnit === 'px' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  px
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSpot({
                      chokeUnit: 'mm',
                      chokeMm: resolveChokeMm(spotConfig, exportDpi),
                    })
                  }
                  className={`px-2 py-0.5 rounded font-mono-num ${
                    chokeUnit === 'mm' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  mm
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="text-slate-400">
                {chokeUnit === 'px' ? `Contract Photoshop (${exportDpi} DPI)` : 'Jarak Erosi Fisik'}
              </span>
              <span className="font-mono-num text-sky-400 font-semibold">
                {chokeUnit === 'px'
                  ? `${chokePxAtExport} px (${chokeMmEffective.toFixed(2)} mm)`
                  : `${chokeMmEffective.toFixed(2)} mm (${chokePxAtExport} px)`}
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
                <div className="grid grid-cols-5 gap-1.5 mt-2">
                  {[0, 1, 2, 3, 4].map((px) => (
                    <button
                      key={px}
                      type="button"
                      onClick={() => onUpdateSpot({ chokeUnit: 'px', chokePx: px })}
                      className={`py-1 font-mono-num text-[11px] rounded border transition-colors ${
                        Math.round(spotConfig.chokePx ?? 2) === px
                          ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                          : 'border-[#34373D] bg-[#1A1B1E] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {px} px
                    </button>
                  ))}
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
                <div className="grid grid-cols-4 gap-1.5 mt-2">
                  {[0, 0.1, 0.17, 0.35].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onUpdateSpot({ chokeUnit: 'mm', chokeMm: preset })}
                      className={`py-1 font-mono-num text-[11px] rounded border transition-colors ${
                        Math.abs(spotConfig.chokeMm - preset) < 0.01
                          ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                          : 'border-[#34373D] bg-[#1A1B1E] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset.toFixed(2)}mm
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-300 font-medium">Ambang Transparansi (Threshold)</span>
              <span className="font-mono-num text-slate-200">{spotConfig.alphaThreshold} / 255</span>
            </div>
            <input
              type="range"
              min="10"
              max="240"
              step="5"
              value={spotConfig.alphaThreshold}
              onChange={(e) => onUpdateSpot({ alphaThreshold: parseInt(e.target.value, 10) })}
              className="w-full studio-slider"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Nilai 128 sesuai seleksi transparansi standar Photoshop (50%); turunkan ke 30 bila desain punya tepi tipis.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-300 font-medium">Kepekatan Putih (Density W1)</span>
              <span className="font-mono-num text-slate-200">{spotConfig.whiteDensityPercent}%</span>
            </div>
            <input
              type="range"
              min="50"
              max="100"
              step="5"
              value={spotConfig.whiteDensityPercent}
              onChange={(e) =>
                onUpdateSpot({ whiteDensityPercent: parseInt(e.target.value, 10) })
              }
              className="w-full studio-slider"
            />
          </div>

          <label className="block">
            <span className="block text-xs text-slate-300 font-medium mb-1.5">
              Strategi Tinta Putih
            </span>
            <select
              value={spotConfig.mode}
              onChange={(e) =>
                onUpdateSpot({
                  mode: e.target.value as SpotWhiteConfig['mode'],
                })
              }
              className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
            >
              <option value="all_opaque">Semua Area Solid (Kaos Gelap &amp; Warna)</option>
              <option value="exclude_pure_white">Kecualikan Putih Murni (Kaos Putih)</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs text-slate-300 font-medium mb-1.5">
              Putih di Area CMYK Hitam (Anti-Luber)
            </span>
            <select
              aria-label="Putih di Area CMYK Hitam"
              value={blackWhiteMode}
              onChange={(e) =>
                onUpdateSpot({
                  blackWhiteMode: e.target.value as WhiteUnderBlackMode,
                })
              }
              className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
            >
              <option value="anti_luber_auto">
                Anti-Luber Otomatis (55% di Hitam + Choke Ekstra · Aman Semua Kaos)
              </option>
              <option value="dark_garment">
                Mode Kaos Gelap (30% di Hitam · Ekstra Anti-Luber)
              </option>
              <option value="knockout_black">
                Knockout Hitam 0% (Tanpa Putih · Khusus Kaos Hitam)
              </option>
              <option value="full_100">
                Putih Penuh 100% (Tanpa Pengurangan Hitam)
              </option>
            </select>
            <p className="text-[11px] text-slate-400 mt-1">
              Mencegah tinta putih menggenang dan meluber di atas tinta CMYK hitam yang tebal tanpa memengaruhi kecerahan warna lain.
            </p>
          </label>

          <label className="block">
            <span className="block text-xs text-slate-300 font-medium mb-1.5">
              Polaritas Channel Spot di TIFF
            </span>
            <select
              value={spotPolarity}
              onChange={(e) =>
                onUpdateSpot({
                  spotPolarity: e.target.value as SpotChannelPolarity,
                })
              }
              className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
            >
              <option value="photoshop_inverted">
                Standar Photoshop &amp; RIP DTF (0 = Tinta Putih, 255 = Kosong · Anti-Ngblok)
              </option>
              <option value="positive_alpha">
                Alpha Positif (255 = Tinta Putih, 0 = Kosong)
              </option>
            </select>
            <p className="text-[11px] text-slate-400 mt-1">
              Gunakan <strong>Standar Photoshop &amp; RIP DTF</strong> (sesuai Action PS <em>Invert</em> &amp; file referensi TIFF): area kosong bernilai 255 sehingga tidak tercetak putih ngblok. Pilih <strong>Alpha Positif</strong> hanya jika RIP Anda memakai 255 = tinta putih.
            </p>
          </label>

          <label className="block">
            <span className="block text-xs text-slate-300 font-medium mb-1.5">
              Warna Swatch Spot di Photoshop
            </span>
            <select
              value={spotDisplayColor}
              onChange={(e) =>
                onUpdateSpot({
                  spotDisplayColor: e.target.value as SpotDisplayColorMode,
                })
              }
              className="w-full text-xs bg-[#1A1B1E] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
            >
              <option value="cmyk_100">CMYK 100/100/100/100 · Solidity 100% (Action PS)</option>
              <option value="cmyk_white">CMYK 0/0/0/0 (Putih) · Solidity 100%</option>
            </select>
          </label>
        </div>

        {/* Technical RIP Channel Verification Table */}
        <div className="pt-4 border-t border-[#34373D] space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Struktur TIFF Kompatibel AI / PS / RIP</span>
          </div>
          <dl className="space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <dt className="text-slate-400">Susunan Channel</dt>
              <dd className="font-mono-num text-slate-200">
                {exportFormat === 'hoson_prt'
                  ? 'K, C, M, Y, W (5-Ch 2-bit .PRT)'
                  : exportFormat === 'tiff_cmyk_w1'
                    ? `C, M, Y, K + ${safeSpotName} (5-Ch)`
                    : `R, G, B + ${safeSpotName} (4-Ch)`}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Nama Spot Channel</dt>
              <dd className="font-mono-num text-slate-200">{safeSpotName} (Spot Color)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Polaritas Spot</dt>
              <dd className="font-mono-num text-slate-200">
                {spotPolarity === 'photoshop_inverted'
                  ? 'Invert PS (0=Tinta, 255=Kosong)'
                  : 'Positif (255=Tinta, 0=Kosong)'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Swatch Display PS</dt>
              <dd className="font-mono-num text-slate-200">
                {spotDisplayColor === 'cmyk_100' ? 'CMYK 100/100/100/100' : 'CMYK 0/0/0/0'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Kompresi TIFF</dt>
              <dd className="font-mono-num text-slate-200">None (Uncompressed)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Byte Order</dt>
              <dd className="font-mono-num text-slate-200">IBM PC (Little-Endian)</dd>
            </div>
          </dl>
        </div>
      </aside>
    </div>
  );
};
