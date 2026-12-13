import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crop, RotateCcw, Sparkles, X } from 'lucide-react';
import type { DesignAsset, ManualCropRectPx } from '../types/dtf';
import {
  applyAspectRatioToCropRect,
  clampCropRectPx,
  computeCroppedAssetPhysicalSize,
  MIN_CROP_SIZE_PX,
} from '../utils/canvasAnnotations';
import { computeTrimBounds } from '../utils/canvasTrimmer';

interface ManualCropModalProps {
  asset: DesignAsset | null;
  onApplyCrop: (assetId: string, rectPx: ManualCropRectPx) => void;
  onRestoreOriginal: (assetId: string) => void;
  onClose: () => void;
}

type DragHandle =
  | 'move'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w';

type AspectPresetId = 'free' | '1:1' | '4:3' | 'a4';

const ASPECT_PRESETS: Array<{ id: AspectPresetId; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Bebas', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: 'a4', label: 'A4 (1:1.41)', ratio: 1 / Math.SQRT2 },
];

export const ManualCropModal: React.FC<ManualCropModalProps> = ({
  asset,
  onApplyCrop,
  onRestoreOriginal,
  onClose,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [rectPx, setRectPx] = useState<ManualCropRectPx>({
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  });
  const [aspectPreset, setAspectPreset] = useState<AspectPresetId>('free');
  const [displayScale, setDisplayScale] = useState<number>(1);
  const [dragOp, setDragOp] = useState<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    origRect: ManualCropRectPx;
  } | null>(null);

  const srcW = asset?.canvas.width ?? 1;
  const srcH = asset?.canvas.height ?? 1;
  const activeRatio =
    ASPECT_PRESETS.find((p) => p.id === aspectPreset)?.ratio ?? null;

  // Initialize crop frame to full asset bounds when modal opens for an asset
  useEffect(() => {
    if (!asset) return;
    setRectPx({
      x: 0,
      y: 0,
      width: asset.canvas.width,
      height: asset.canvas.height,
    });
    setAspectPreset('free');
  }, [asset?.id, asset?.canvas.width, asset?.canvas.height]);

  // Draw asset source canvas into bounded studio preview canvas
  useEffect(() => {
    if (!asset) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const maxW = 540;
    const maxH = 400;
    const scale = Math.min(maxW / asset.canvas.width, maxH / asset.canvas.height, 4);
    const drawW = Math.max(120, Math.round(asset.canvas.width * scale));
    const drawH = Math.max(120, Math.round(asset.canvas.height * scale));
    canvas.width = drawW;
    canvas.height = drawH;
    setDisplayScale(drawW / asset.canvas.width);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, drawW, drawH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(asset.canvas, 0, 0, drawW, drawH);
    }
  }, [asset]);

  // Close on Escape unless dragging
  useEffect(() => {
    if (!asset) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [asset, onClose]);

  // Pointer drag for moving/resizing crop box
  useEffect(() => {
    if (!dragOp || !asset) return;
    const maxW = asset.canvas.width;
    const maxH = asset.canvas.height;
    const minPx = Math.min(maxW, maxH, MIN_CROP_SIZE_PX);

    const onMove = (e: PointerEvent) => {
      const stageEl = stageRef.current;
      const scaleX = stageEl ? stageEl.clientWidth / maxW : displayScale;
      const scaleY = stageEl ? stageEl.clientHeight / maxH : displayScale;
      const dx = Math.round((e.clientX - dragOp.startClientX) / Math.max(0.01, scaleX));
      const dy = Math.round((e.clientY - dragOp.startClientY) / Math.max(0.01, scaleY));
      const o = dragOp.origRect;

      if (dragOp.handle === 'move') {
        const nextX = Math.max(0, Math.min(maxW - o.width, o.x + dx));
        const nextY = Math.max(0, Math.min(maxH - o.height, o.y + dy));
        setRectPx({ x: nextX, y: nextY, width: o.width, height: o.height });
        return;
      }

      let left = o.x;
      let top = o.y;
      let right = o.x + o.width;
      let bottom = o.y + o.height;

      if (dragOp.handle.includes('w')) {
        left = Math.max(0, Math.min(right - minPx, o.x + dx));
      }
      if (dragOp.handle.includes('e')) {
        right = Math.min(maxW, Math.max(left + minPx, o.x + o.width + dx));
      }
      if (dragOp.handle.includes('n')) {
        top = Math.max(0, Math.min(bottom - minPx, o.y + dy));
      }
      if (dragOp.handle.includes('s')) {
        bottom = Math.min(maxH, Math.max(top + minPx, o.y + o.height + dy));
      }

      let nextRect: ManualCropRectPx = {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
      };
      if (activeRatio) {
        nextRect = applyAspectRatioToCropRect(
          nextRect,
          activeRatio,
          maxW,
          maxH,
          minPx
        );
      } else {
        nextRect = clampCropRectPx(nextRect, maxW, maxH, minPx);
      }
      setRectPx(nextRect);
    };

    const onUp = () => setDragOp(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragOp, asset, activeRatio, displayScale]);

  const physicalSize = useMemo(() => {
    if (!asset) return { widthCm: 0, heightCm: 0 };
    return computeCroppedAssetPhysicalSize({
      srcWidthPx: asset.canvas.width,
      srcHeightPx: asset.canvas.height,
      srcWidthCm: asset.widthCm,
      srcHeightCm: asset.heightCm,
      cropWidthPx: rectPx.width,
      cropHeightPx: rectPx.height,
    });
  }, [asset, rectPx.width, rectPx.height]);

  if (!asset) return null;

  const pxPerCmX = srcW / Math.max(0.1, asset.widthCm);
  const pxPerCmY = srcH / Math.max(0.1, asset.heightCm);
  const xCm = Number((rectPx.x / pxPerCmX).toFixed(2));
  const yCm = Number((rectPx.y / pxPerCmY).toFixed(2));
  const isUnchanged =
    rectPx.x === 0 &&
    rectPx.y === 0 &&
    rectPx.width === srcW &&
    rectPx.height === srcH;

  const handleSelectAspect = (presetId: AspectPresetId) => {
    setAspectPreset(presetId);
    const ratio = ASPECT_PRESETS.find((p) => p.id === presetId)?.ratio ?? null;
    if (ratio) {
      setRectPx((prev) => applyAspectRatioToCropRect(prev, ratio, srcW, srcH));
    }
  };

  const handleAutoTrim = () => {
    const bounds = computeTrimBounds(asset.canvas, 8);
    if (bounds.isEmpty) return;
    setAspectPreset('free');
    setRectPx(
      clampCropRectPx(
        { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        srcW,
        srcH
      )
    );
  };

  const handleResetFull = () => {
    setAspectPreset('free');
    setRectPx({ x: 0, y: 0, width: srcW, height: srcH });
  };

  const updateFromCm = (field: 'x' | 'y' | 'w' | 'h', valueCm: number) => {
    if (!Number.isFinite(valueCm)) return;
    setRectPx((prev) => {
      let next = { ...prev };
      if (field === 'x') next.x = Math.round(valueCm * pxPerCmX);
      if (field === 'y') next.y = Math.round(valueCm * pxPerCmY);
      if (field === 'w') next.width = Math.round(valueCm * pxPerCmX);
      if (field === 'h') next.height = Math.round(valueCm * pxPerCmY);
      if (activeRatio && (field === 'w' || field === 'h')) {
        if (field === 'w') {
          next.height = Math.round(next.width / activeRatio);
        } else {
          next.width = Math.round(next.height * activeRatio);
        }
        return applyAspectRatioToCropRect(next, activeRatio, srcW, srcH);
      }
      return clampCropRectPx(next, srcW, srcH);
    });
  };

  const leftPct = (rectPx.x / srcW) * 100;
  const topPct = (rectPx.y / srcH) * 100;
  const widthPct = (rectPx.width / srcW) * 100;
  const heightPct = (rectPx.height / srcH) * 100;

  const startHandleDrag = (e: React.PointerEvent, handle: DragHandle) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOp({
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origRect: rectPx,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-crop-title"
        data-testid="manual-crop-modal"
        className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden text-[#F1F5F9]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#1A1B1E] border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crop className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="manual-crop-title"
                className="font-display text-sm font-semibold text-slate-100 truncate"
              >
                Crop Desain Manual — {asset.name}
              </h2>
              <p className="font-mono-num text-[11px] text-slate-400">
                Asli: {srcW}×{srcH} px ({asset.widthCm}×{asset.heightCm} cm) → Hasil:{' '}
                <span className="text-sky-300">
                  {rectPx.width}×{rectPx.height} px ({physicalSize.widthCm}×{physicalSize.heightCm} cm)
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela crop"
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#31343B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-[1fr_250px] gap-5">
          {/* Interactive Crop Stage */}
          <div className="bg-[#141518] border border-[#34373D] rounded-md p-4 flex items-center justify-center min-h-[320px] overflow-hidden select-none">
            <div
              ref={stageRef}
              className="relative checkerboard-sm border border-[#434750] shadow-lg inline-block"
            >
              <canvas
                ref={previewCanvasRef}
                className="block max-w-full max-h-[420px]"
              />

              {/* Darkened outside scrim bands */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 bg-black/55 pointer-events-none"
                style={{ height: `${topPct}%` }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 bg-black/55 pointer-events-none"
                style={{ top: `${topPct + heightPct}%` }}
              />
              <div
                aria-hidden="true"
                className="absolute left-0 bg-black/55 pointer-events-none"
                style={{
                  top: `${topPct}%`,
                  height: `${heightPct}%`,
                  width: `${leftPct}%`,
                }}
              />
              <div
                aria-hidden="true"
                className="absolute right-0 bg-black/55 pointer-events-none"
                style={{
                  top: `${topPct}%`,
                  height: `${heightPct}%`,
                  left: `${leftPct + widthPct}%`,
                }}
              />

              {/* Interactive Crop Frame */}
              <div
                data-testid="crop-selection-frame"
                onPointerDown={(e) => startHandleDrag(e, 'move')}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
                className="absolute border-2 border-sky-400 cursor-move"
              >
                {/* Rule-of-thirds Hairlines */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3"
                >
                  <div className="border-r border-b border-sky-300/25" />
                  <div className="border-r border-b border-sky-300/25" />
                  <div className="border-b border-sky-300/25" />
                  <div className="border-r border-b border-sky-300/25" />
                  <div className="border-r border-b border-sky-300/25" />
                  <div className="border-b border-sky-300/25" />
                  <div className="border-r border-sky-300/25" />
                  <div className="border-r border-sky-300/25" />
                  <div />
                </div>

                {/* 8 Resize Handles */}
                {(
                  [
                    { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                    { id: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                    { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                    { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
                    { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                    { id: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                    { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                    { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
                  ] as const
                ).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    aria-label={`Ubah batas crop ${h.id}`}
                    onPointerDown={(e) => startHandleDrag(e, h.id)}
                    className={`absolute w-3 h-3 bg-white border border-sky-600 rounded-[2px] shadow ${h.cls}`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Right Controls Column */}
          <div className="space-y-4">
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-3 space-y-2.5">
              <span className="block text-[11px] font-medium text-slate-300">
                Rasio Area Potong
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {ASPECT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectAspect(preset.id)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                      aspectPreset === preset.id
                        ? 'border-sky-500/70 bg-sky-600/20 text-sky-200'
                        : 'border-[#34373D] bg-[#232529] text-slate-300 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-3 space-y-2.5">
              <span className="block text-[11px] font-medium text-slate-300">
                Posisi &amp; Ukuran Area Crop (cm)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-[10px] text-slate-400 mb-1">X Kiri (cm)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max={asset.widthCm}
                    value={xCm}
                    onChange={(e) => updateFromCm('x', parseFloat(e.target.value))}
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] text-slate-400 mb-1">Y Atas (cm)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max={asset.heightCm}
                    value={yCm}
                    onChange={(e) => updateFromCm('y', parseFloat(e.target.value))}
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] text-slate-400 mb-1">Lebar Hasil (cm)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.2"
                    max={asset.widthCm}
                    value={physicalSize.widthCm}
                    onChange={(e) => updateFromCm('w', parseFloat(e.target.value))}
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] text-slate-400 mb-1">Tinggi Hasil (cm)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.2"
                    max={asset.heightCm}
                    value={physicalSize.heightCm}
                    onChange={(e) => updateFromCm('h', parseFloat(e.target.value))}
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
              </div>
              <p className="font-mono-num text-[10px] text-slate-400 pt-1">
                Piksel: X={rectPx.x} · Y={rectPx.y} · {rectPx.width}×{rectPx.height} px
              </p>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                data-testid="crop-autotrim-btn"
                onClick={handleAutoTrim}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-200 hover:border-sky-500/60 hover:text-sky-300 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Auto-Trim Transparan</span>
              </button>
              <button
                type="button"
                onClick={handleResetFull}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#1A1B1E] text-slate-300 hover:text-white transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reset ke Area Penuh</span>
              </button>
              {asset.originalCanvas && (
                <button
                  type="button"
                  data-testid="crop-restore-original-btn"
                  onClick={() => onRestoreOriginal(asset.id)}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Pulihkan File Asli</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#1A1B1E] border-t border-[#34373D] flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-400">
            Crop bersifat non-destruktif; file asli disimpan sementara dan dapat dipulihkan kapan saja.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-300 hover:text-white transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              data-testid="apply-manual-crop-btn"
              disabled={isUnchanged}
              onClick={() => onApplyCrop(asset.id, rectPx)}
              className="px-4 py-1.5 text-xs font-semibold rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              Terapkan Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
