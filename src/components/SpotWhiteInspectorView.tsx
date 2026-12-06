import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Layers, CheckCircle2 } from 'lucide-react';
import type {
  DesignAsset,
  SpotPreviewLayerMode,
  SpotWhiteConfig,
} from '../types/dtf';
import { renderSpotInspectionCanvas } from '../utils/spotWhiteEngine';
import { SpotChannelSelector } from './SpotChannelSelector';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';

interface SpotWhiteInspectorViewProps {
  assets: DesignAsset[];
  selectedAssetId: string | null;
  spotConfig: SpotWhiteConfig;
  onSelectAsset: (assetId: string) => void;
  onUpdateSpot: (patch: Partial<SpotWhiteConfig>) => void;
  onLoadSamples: () => void;
}

export const SpotWhiteInspectorView: React.FC<SpotWhiteInspectorViewProps> = ({
  assets,
  selectedAssetId,
  spotConfig,
  onSelectAsset,
  onUpdateSpot,
  onLoadSamples,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [layerMode, setLayerMode] = useState<SpotPreviewLayerMode>('overlay_magenta');
  const [loupeZoom, setLoupeZoom] = useState<number>(2);
  const [canvasPixelWidth, setCanvasPixelWidth] = useState<number | null>(null);
  const [stats, setStats] = useState({
    coveragePercent: 0,
    chokedPixelsRemoved: 0,
    radiusPx: 0,
  });

  const activeAsset =
    assets.find((a) => a.id === selectedAssetId) || assets[0] || null;

  useEffect(() => {
    if (!activeAsset || !canvasRef.current) return;

    // Create bounded working preview canvas (max 900px) scaled accurately to physical cm @ 300 DPI ratio
    const targetPreviewDpi = 150;
    const maxDim = 900;
    const desiredW = Math.round((activeAsset.widthCm / 2.54) * targetPreviewDpi);
    const desiredH = Math.round((activeAsset.heightCm / 2.54) * targetPreviewDpi);
    const scale = Math.min(1, maxDim / Math.max(1, Math.max(desiredW, desiredH)));
    const w = Math.max(24, Math.round(desiredW * scale));
    const h = Math.max(24, Math.round(desiredH * scale));
    const effectiveDpi = targetPreviewDpi * scale;

    const workCanvas = document.createElement('canvas');
    workCanvas.width = w;
    workCanvas.height = h;
    const wCtx = workCanvas.getContext('2d');
    if (wCtx) {
      wCtx.imageSmoothingEnabled = true;
      wCtx.imageSmoothingQuality = 'high';
      wCtx.drawImage(activeAsset.canvas, 0, 0, w, h);
    }

    const res = renderSpotInspectionCanvas(
      workCanvas,
      canvasRef.current,
      spotConfig,
      layerMode,
      effectiveDpi
    );
    setCanvasPixelWidth(w);
    setStats(res);
  }, [activeAsset, spotConfig, layerMode]);

  const chokePxAt300 = ((spotConfig.chokeMm / 25.4) * 300).toFixed(2);
  const safeSpotName = sanitizeSpotChannelName(spotConfig.spotChannelName);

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
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setLayerMode(m.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  layerMode === m.id
                    ? 'bg-[#2B2F37] text-sky-300'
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
                Mode Overlay: area <strong className="text-pink-300 font-medium">Magenta</strong> = tinta putih {safeSpotName}, tepi <strong className="text-sky-300 font-medium">Cyan</strong> = margin penyusutan Choke
              </span>
            </span>
          </div>
          <span className="font-mono-num text-slate-300">
            Cakupan {safeSpotName}: {stats.coveragePercent}% · Choke: {chokePxAt300} px @ 300 DPI
          </span>
        </div>
      </div>

      {/* Right Technical Spot White Panel */}
      <aside className="w-[320px] shrink-0 bg-[#232529] border-l border-[#34373D] p-5 overflow-y-auto space-y-5">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Pengaturan Contract / Choke ({safeSpotName})
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Menyusutkan lapisan dasar tinta putih ke dalam batas warna agar tidak muncul garis putih tipis di tepi sablon pada film transparan.
          </p>
        </div>

        <div className="space-y-4 pt-3 border-t border-[#34373D]">
          <SpotChannelSelector
            value={spotConfig.spotChannelName}
            onChange={(spotChannelName) => onUpdateSpot({ spotChannelName })}
          />
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-300 font-medium">Nilai Contract / Choke</span>
              <span className="font-mono-num text-sky-400 font-semibold">
                {spotConfig.chokeMm.toFixed(2)} mm ({chokePxAt300} px)
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="0.80"
              step="0.05"
              value={spotConfig.chokeMm}
              onChange={(e) => onUpdateSpot({ chokeMm: parseFloat(e.target.value) })}
              className="w-full studio-slider"
            />
            <div className="grid grid-cols-4 gap-1.5 mt-2">
              {[0, 0.1, 0.2, 0.35].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUpdateSpot({ chokeMm: preset })}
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
              Membuang piksel semi-transparan buram (anti-aliasing halus) sebelum membuat channel W1.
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
              <dd className="font-mono-num text-slate-200">C, M, Y, K + {safeSpotName} (5-Ch)</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">Nama Spot Channel</dt>
              <dd className="font-mono-num text-slate-200">{safeSpotName} (Spot Color)</dd>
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
