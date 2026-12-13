import type {
  CanvasCutLine,
  CanvasTextLabel,
  DesignAsset,
  ManualCropRectPx,
  PlacedItem,
} from '../types/dtf';
import { cropCanvas, makeThumbUrl } from './canvasTrimmer';
import { getAssetContourCutLoops } from './contourCutPath';

export const MIN_CROP_SIZE_PX = 8;

export function clampCropRectPx(
  rect: ManualCropRectPx,
  maxWidthPx: number,
  maxHeightPx: number,
  minSizePx = MIN_CROP_SIZE_PX
): ManualCropRectPx {
  const safeMaxW = Math.max(1, Math.round(maxWidthPx));
  const safeMaxH = Math.max(1, Math.round(maxHeightPx));
  const minW = Math.min(safeMaxW, Math.max(1, Math.round(minSizePx)));
  const minH = Math.min(safeMaxH, Math.max(1, Math.round(minSizePx)));

  const x = Math.max(0, Math.min(safeMaxW - minW, Math.round(rect.x)));
  const y = Math.max(0, Math.min(safeMaxH - minH, Math.round(rect.y)));
  const width = Math.max(minW, Math.min(safeMaxW - x, Math.round(rect.width)));
  const height = Math.max(minH, Math.min(safeMaxH - y, Math.round(rect.height)));

  return { x, y, width, height };
}

export function applyAspectRatioToCropRect(
  rect: ManualCropRectPx,
  aspectRatio: number | null,
  maxWidthPx: number,
  maxHeightPx: number,
  minSizePx = MIN_CROP_SIZE_PX
): ManualCropRectPx {
  const base = clampCropRectPx(rect, maxWidthPx, maxHeightPx, minSizePx);
  if (!aspectRatio || !Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return base;
  }

  let nextW = base.width;
  let nextH = Math.round(nextW / aspectRatio);
  if (nextH > maxHeightPx - base.y) {
    nextH = maxHeightPx - base.y;
    nextW = Math.round(nextH * aspectRatio);
  }
  if (nextW > maxWidthPx - base.x) {
    nextW = maxWidthPx - base.x;
    nextH = Math.round(nextW / aspectRatio);
  }
  return clampCropRectPx(
    { x: base.x, y: base.y, width: nextW, height: nextH },
    maxWidthPx,
    maxHeightPx,
    minSizePx
  );
}

export function computeCroppedAssetPhysicalSize(params: {
  srcWidthPx: number;
  srcHeightPx: number;
  srcWidthCm: number;
  srcHeightCm: number;
  cropWidthPx: number;
  cropHeightPx: number;
}): { widthCm: number; heightCm: number } {
  const safeSrcW = Math.max(1, params.srcWidthPx);
  const safeSrcH = Math.max(1, params.srcHeightPx);
  const widthCm = Math.max(
    0.2,
    Number(((params.cropWidthPx / safeSrcW) * params.srcWidthCm).toFixed(2))
  );
  const heightCm = Math.max(
    0.2,
    Number(((params.cropHeightPx / safeSrcH) * params.srcHeightCm).toFixed(2))
  );
  return { widthCm, heightCm };
}

export function cropDesignAssetByPx(
  asset: DesignAsset,
  rect: ManualCropRectPx
): DesignAsset {
  const clamped = clampCropRectPx(rect, asset.canvas.width, asset.canvas.height);
  if (
    clamped.x === 0 &&
    clamped.y === 0 &&
    clamped.width === asset.canvas.width &&
    clamped.height === asset.canvas.height
  ) {
    return asset;
  }

  const nextCanvas = cropCanvas(asset.canvas, {
    x: clamped.x,
    y: clamped.y,
    width: clamped.width,
    height: clamped.height,
    isEmpty: false,
    hasPadding: true,
  });

  const { widthCm, heightCm } = computeCroppedAssetPhysicalSize({
    srcWidthPx: asset.canvas.width,
    srcHeightPx: asset.canvas.height,
    srcWidthCm: asset.widthCm,
    srcHeightCm: asset.heightCm,
    cropWidthPx: nextCanvas.width,
    cropHeightPx: nextCanvas.height,
  });

  return {
    ...asset,
    originalCanvas: asset.originalCanvas || asset.canvas,
    canvas: nextCanvas,
    pixelWidth: nextCanvas.width,
    pixelHeight: nextCanvas.height,
    widthCm,
    heightCm,
    previewUrl: makeThumbUrl(nextCanvas),
  };
}

export function estimateTextLabelBoxCm(
  label: Pick<CanvasTextLabel, 'text' | 'fontSizeCm' | 'rotationDeg' | 'withWhiteBacking'>
): {
  widthCm: number;
  heightCm: number;
  unrotWidthCm: number;
  unrotHeightCm: number;
  padXCm: number;
  padYCm: number;
} {
  const fontH = Math.max(0.25, Math.min(3.0, Number(label.fontSizeCm) || 0.5));
  const safeText = (label.text || 'LABEL').trim() || 'LABEL';
  const padXCm = label.withWhiteBacking ? Math.max(0.18, fontH * 0.38) : Math.max(0.06, fontH * 0.12);
  const padYCm = label.withWhiteBacking ? Math.max(0.12, fontH * 0.25) : Math.max(0.04, fontH * 0.1);

  // Average proportional uppercase/digit glyph advance in JetBrains Mono / sans (~0.62 * fontSize)
  const textW = Math.max(fontH * 1.2, safeText.length * fontH * 0.62);
  const unrotWidthCm = Number((textW + padXCm * 2).toFixed(2));
  const unrotHeightCm = Number((fontH * 1.25 + padYCm * 2).toFixed(2));

  const normRot = ((Math.round(label.rotationDeg || 0) % 360) + 360) % 360;
  const swapped = normRot === 90 || normRot === 270;

  return {
    widthCm: swapped ? unrotHeightCm : unrotWidthCm,
    heightCm: swapped ? unrotWidthCm : unrotHeightCm,
    unrotWidthCm,
    unrotHeightCm,
    padXCm,
    padYCm,
  };
}

export function clampTextLabelPosition(
  label: CanvasTextLabel,
  panelWidthCm: number,
  panelHeightCm: number
): CanvasTextLabel {
  const box = estimateTextLabelBoxCm(label);
  const maxX = Math.max(0, panelWidthCm - box.widthCm);
  const maxY = Math.max(0, panelHeightCm - box.heightCm);
  return {
    ...label,
    xCm: Number(Math.max(0, Math.min(maxX, label.xCm)).toFixed(2)),
    yCm: Number(Math.max(0, Math.min(maxY, label.yCm)).toFixed(2)),
  };
}

export function createDefaultTextLabel(params: {
  id?: string;
  sheetIndex: number;
  panelWidthCm: number;
  panelHeightCm: number;
  existingCount: number;
  text?: string;
}): CanvasTextLabel {
  const count = Math.max(1, params.existingCount + 1);
  const base: CanvasTextLabel = {
    id:
      params.id ||
      `lbl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    sheetIndex: Math.max(0, params.sheetIndex),
    text: params.text?.trim() || `ORDER #${count} · L`,
    xCm: 1.5,
    yCm: Math.min(Math.max(1, params.panelHeightCm - 3), 1.5 + ((count - 1) % 5) * 1.6),
    fontSizeCm: 0.55,
    rotationDeg: 0,
    colorHex: '#111827',
    withWhiteBacking: true,
    printWhiteUnder: true,
  };
  return clampTextLabelPosition(base, params.panelWidthCm, params.panelHeightCm);
}

export function clampCutLinePosCm(
  posCm: number,
  orientation: CanvasCutLine['orientation'],
  panelWidthCm: number,
  panelHeightCm: number
): number {
  const limit = orientation === 'horizontal' ? panelHeightCm : panelWidthCm;
  const clamped = Math.max(0.2, Math.min(Math.max(0.5, limit - 0.2), posCm));
  return Number(clamped.toFixed(2));
}

export function computeItemCutBoxCm(
  item: Pick<PlacedItem, 'xCm' | 'yCm' | 'widthCm' | 'heightCm' | 'cutMarkOffsetMm'>,
  overrideOffsetMm?: number
): { xCm: number; yCm: number; widthCm: number; heightCm: number } {
  const offsetMm = Math.max(0, Math.min(10, overrideOffsetMm ?? item.cutMarkOffsetMm ?? 2));
  const offsetCm = offsetMm / 10;
  const xCm = Math.max(0, item.xCm - offsetCm);
  const yCm = Math.max(0, item.yCm - offsetCm);
  const rightCm = item.xCm + item.widthCm + offsetCm;
  const bottomCm = item.yCm + item.heightCm + offsetCm;
  return {
    xCm: Number(xCm.toFixed(3)),
    yCm: Number(yCm.toFixed(3)),
    widthCm: Number((rightCm - xCm).toFixed(3)),
    heightCm: Number((bottomCm - yCm).toFixed(3)),
  };
}

export function remapAnnotationsOnClosePanels(params: {
  textLabels: CanvasTextLabel[];
  manualCutLines: CanvasCutLine[];
  targetSet: Set<number>;
  remap: Map<number, number>;
}): {
  textLabels: CanvasTextLabel[];
  manualCutLines: CanvasCutLine[];
} {
  const nextLabels: CanvasTextLabel[] = [];
  for (const lbl of params.textLabels) {
    if (params.targetSet.has(lbl.sheetIndex)) continue;
    const mapped = params.remap.get(lbl.sheetIndex);
    if (mapped === undefined) continue;
    nextLabels.push({ ...lbl, sheetIndex: mapped });
  }

  const nextLines: CanvasCutLine[] = [];
  for (const line of params.manualCutLines) {
    if (params.targetSet.has(line.sheetIndex)) continue;
    const mapped = params.remap.get(line.sheetIndex);
    if (mapped === undefined) continue;
    nextLines.push({ ...line, sheetIndex: mapped });
  }

  return {
    textLabels: nextLabels,
    manualCutLines: nextLines,
  };
}

export function drawTextLabelsToContext(params: {
  ctx: CanvasRenderingContext2D;
  textLabels: CanvasTextLabel[];
  pxPerCm: number;
  sheetWidthCm: number;
  mirrorHorizontal: boolean;
  /** 'cmyk' draws visual colors; 'white_mask' paints solid white for Spot White extraction */
  pass: 'cmyk' | 'white_mask';
  whiteDensityPercent?: number;
}): void {
  const {
    ctx,
    textLabels,
    pxPerCm,
    sheetWidthCm,
    mirrorHorizontal,
    pass,
    whiteDensityPercent = 100,
  } = params;

  if (textLabels.length === 0) return;

  const whiteAlpha = Math.max(0, Math.min(1, whiteDensityPercent / 100));

  for (const label of textLabels) {
    const safeText = (label.text || '').trim();
    if (!safeText) continue;

    if (pass === 'white_mask' && !label.printWhiteUnder && !label.withWhiteBacking) {
      continue;
    }

    const box = estimateTextLabelBoxCm(label);
    const rawX = mirrorHorizontal
      ? sheetWidthCm - (label.xCm + box.widthCm)
      : label.xCm;
    const cx = (rawX + box.widthCm / 2) * pxPerCm;
    const cy = (label.yCm + box.heightCm / 2) * pxPerCm;
    const drawW = box.unrotWidthCm * pxPerCm;
    const drawH = box.unrotHeightCm * pxPerCm;
    const fontPx = Math.max(8, Math.round(label.fontSizeCm * pxPerCm));

    ctx.save();
    ctx.translate(cx, cy);
    if (mirrorHorizontal) {
      ctx.scale(-1, 1);
    }
    const rot = ((label.rotationDeg || 0) % 360 + 360) % 360;
    if (rot !== 0) {
      ctx.rotate((rot * Math.PI) / 180);
    }

    if (pass === 'white_mask') {
      ctx.fillStyle = `rgba(255, 255, 255, ${whiteAlpha})`;
      if (label.withWhiteBacking) {
        ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
      } else if (label.printWhiteUnder) {
        ctx.font = `700 ${fontPx}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(safeText, 0, 0);
      }
      ctx.restore();
      continue;
    }

    // CMYK visual pass
    if (label.withWhiteBacking) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1, pxPerCm * 0.025);
      ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
    }

    ctx.fillStyle = label.colorHex || '#111827';
    ctx.font = `700 ${fontPx}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(safeText, 0, 0);
    ctx.restore();
  }
}

export function drawManualCutGuidesToContext(params: {
  ctx: CanvasRenderingContext2D;
  sheetItems: PlacedItem[];
  assets?: DesignAsset[];
  manualCutLines: CanvasCutLine[];
  pxPerCm: number;
  sheetWidthCm: number;
  sheetHeightCm: number;
  mirrorHorizontal: boolean;
  /** 'cmyk' draws cut guides; 'white_mask' draws only lines with skipWhiteInk === false */
  pass: 'cmyk' | 'white_mask';
  whiteDensityPercent?: number;
}): void {
  const {
    ctx,
    sheetItems,
    assets = [],
    manualCutLines,
    pxPerCm,
    sheetWidthCm,
    sheetHeightCm,
    mirrorHorizontal,
    pass,
    whiteDensityPercent = 100,
  } = params;

  const lineWidthPx = Math.max(1, Math.round(pxPerCm * 0.032)); // ~0.32 mm hairline
  const dashPx = Math.max(3, Math.round(pxPerCm * 0.25));
  const gapPx = Math.max(2, Math.round(pxPerCm * 0.16));
  const cornerLenPx = Math.max(6, Math.round(pxPerCm * 0.4));
  const whiteAlpha = Math.max(0, Math.min(1, whiteDensityPercent / 100));
  const assetById = new Map<string, DesignAsset>();
  for (const a of assets) assetById.set(a.id, a);

  // 1) Per-item crop marks / contour cut paths / dashed cut boxes (CMYK-only thin lines by default so zero fabric adhesive)
  if (pass === 'cmyk') {
    for (const item of sheetItems) {
      const mode = item.cutMarkMode || 'none';
      if (mode === 'none') continue;

      if (mode === 'contour') {
        const asset = assetById.get(item.assetId);
        const loops = asset
          ? getAssetContourCutLoops(asset, item.cutMarkOffsetMm ?? 2)
          : [];
        if (asset && loops.length > 0) {
          const rawX = mirrorHorizontal
            ? sheetWidthCm - (item.xCm + item.widthCm)
            : item.xCm;
          const cx = (rawX + item.widthCm / 2) * pxPerCm;
          const cy = (item.yCm + item.heightCm / 2) * pxPerCm;
          const drawW = asset.widthCm * pxPerCm;
          const drawH = asset.heightCm * pxPerCm;

          ctx.save();
          ctx.translate(cx, cy);
          if (mirrorHorizontal) ctx.scale(-1, 1);
          const deg = item.rotationDeg || 0;
          if (deg !== 0) ctx.rotate((deg * Math.PI) / 180);
          if (item.mirrored) ctx.scale(-1, 1);

          ctx.strokeStyle = '#0F172A';
          ctx.lineWidth = lineWidthPx;
          ctx.setLineDash([dashPx, gapPx]);
          ctx.beginPath();
          for (const loop of loops) {
            if (loop.length < 3) continue;
            for (let i = 0; i < loop.length; i++) {
              const px = (loop[i].xNorm - 0.5) * drawW;
              const py = (loop[i].yNorm - 0.5) * drawH;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          }
          ctx.stroke();
          ctx.restore();
          continue;
        }
      }

      const box = computeItemCutBoxCm(item);
      const rawX = mirrorHorizontal
        ? sheetWidthCm - (box.xCm + box.widthCm)
        : box.xCm;
      const xPx = rawX * pxPerCm;
      const yPx = box.yCm * pxPerCm;
      const wPx = box.widthCm * pxPerCm;
      const hPx = box.heightCm * pxPerCm;

      ctx.save();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = lineWidthPx;

      if (mode === 'dashed_box' || mode === 'contour') {
        ctx.setLineDash([dashPx, gapPx]);
        ctx.strokeRect(xPx, yPx, wPx, hPx);
      } else {
        // corner_marks: 4 sharp L-shaped cut ticks
        const len = Math.min(cornerLenPx, wPx * 0.35, hPx * 0.35);
        ctx.beginPath();
        // Top-left
        ctx.moveTo(xPx, yPx + len);
        ctx.lineTo(xPx, yPx);
        ctx.lineTo(xPx + len, yPx);
        // Top-right
        ctx.moveTo(xPx + wPx - len, yPx);
        ctx.lineTo(xPx + wPx, yPx);
        ctx.lineTo(xPx + wPx, yPx + len);
        // Bottom-left
        ctx.moveTo(xPx, yPx + hPx - len);
        ctx.lineTo(xPx, yPx + hPx);
        ctx.lineTo(xPx + len, yPx + hPx);
        // Bottom-right
        ctx.moveTo(xPx + wPx - len, yPx + hPx);
        ctx.lineTo(xPx + wPx, yPx + hPx);
        ctx.lineTo(xPx + wPx, yPx + hPx - len);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 2) Manual panel-wide divider cut lines (H / V)
  const sheetWpx = sheetWidthCm * pxPerCm;
  const sheetHpx = sheetHeightCm * pxPerCm;

  for (const line of manualCutLines) {
    if (pass === 'white_mask' && line.skipWhiteInk) continue;

    ctx.save();
    ctx.lineWidth = lineWidthPx;
    if (line.style === 'dashed') {
      ctx.setLineDash([dashPx, gapPx]);
    }
    ctx.strokeStyle =
      pass === 'white_mask'
        ? `rgba(255, 255, 255, ${whiteAlpha})`
        : line.colorMode === 'cyan'
          ? '#0284C7'
          : '#0F172A';

    ctx.beginPath();
    if (line.orientation === 'horizontal') {
      const yPx = line.posCm * pxPerCm;
      ctx.moveTo(0, yPx);
      ctx.lineTo(sheetWpx, yPx);
    } else {
      const rawXCm = mirrorHorizontal ? sheetWidthCm - line.posCm : line.posCm;
      const xPx = rawXCm * pxPerCm;
      ctx.moveTo(xPx, 0);
      ctx.lineTo(xPx, sheetHpx);
    }
    ctx.stroke();
    ctx.restore();
  }
}
