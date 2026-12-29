import type {
  CanvasCutLine,
  CanvasTextLabel,
  DesignAsset,
  ManualCropRectPx,
  PlacedItem,
} from '../types/dtf';
import { cropCanvas, makeThumbUrl } from './canvasTrimmer';
import { type ContourPoint, getAssetContourCutLoops } from './contourCutPath';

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

export interface ItemCutLabelAnchorCm {
  xCm: number;
  yCm: number;
  baseline: 'bottom' | 'top';
}

export interface ItemCutLabelGlyph {
  char: string;
  xCm: number;
  yCm: number;
  angleDeg: number;
}

export interface ItemCutLabelPlacement {
  glyphs: ItemCutLabelGlyph[];
  fontSizeCm: number;
  centerXCm: number;
  centerYCm: number;
  hasCollision: boolean;
  isCurved: boolean;
}

interface Pt2D {
  x: number;
  y: number;
}

interface PolyWithAabb {
  pts: Pt2D[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function computePolyAabb(pts: Pt2D[]): PolyWithAabb {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { pts, minX, minY, maxX, maxY };
}

function signedPolyArea(pts: Pt2D[]): number {
  let area2 = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area2 += a.x * b.y - b.x * a.y;
  }
  return area2 * 0.5;
}

function pointInPoly(x: number, y: number, poly: Pt2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToPolySignedDistCm(x: number, y: number, poly: Pt2D[]): number {
  let minSq = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    let dSq: number;
    if (lenSq <= 1e-12) {
      const ex = x - a.x;
      const ey = y - a.y;
      dSq = ex * ex + ey * ey;
    } else {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lenSq));
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      const ex = x - px;
      const ey = y - py;
      dSq = ex * ex + ey * ey;
    }
    if (dSq < minSq) minSq = dSq;
  }
  const dist = Math.sqrt(minSq);
  return pointInPoly(x, y, poly) ? -dist : dist;
}

function transformLoopToSheetCm(
  loop: ContourPoint[],
  item: Pick<PlacedItem, 'xCm' | 'yCm' | 'widthCm' | 'heightCm' | 'rotationDeg' | 'mirrored'>,
  asset: Pick<DesignAsset, 'widthCm' | 'heightCm'>
): Pt2D[] {
  const cxCm = item.xCm + item.widthCm / 2;
  const cyCm = item.yCm + item.heightCm / 2;
  const rad = ((item.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const mirrored = Boolean(item.mirrored);
  return loop.map((pt) => {
    const lxRaw = (pt.xNorm - 0.5) * asset.widthCm;
    const lx = mirrored ? -lxRaw : lxRaw;
    const ly = (pt.yNorm - 0.5) * asset.heightCm;
    return {
      x: cxCm + lx * cos - ly * sin,
      y: cyCm + lx * sin + ly * cos,
    };
  });
}

function pickLargestLoop(loops: ContourPoint[][]): ContourPoint[] | null {
  if (loops.length === 0) return null;
  if (loops.length === 1) return loops[0];
  let best = loops[0];
  let bestArea = -1;
  for (const loop of loops) {
    if (loop.length < 3) continue;
    let area = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      area += a.xNorm * b.yNorm - b.xNorm * a.yNorm;
    }
    const absA = Math.abs(area);
    if (absA > bestArea) {
      bestArea = absA;
      best = loop;
    }
  }
  return best;
}

function boxToClockwisePoly(box: {
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
}): Pt2D[] {
  return [
    { x: box.xCm, y: box.yCm },
    { x: box.xCm + box.widthCm, y: box.yCm },
    { x: box.xCm + box.widthCm, y: box.yCm + box.heightCm },
    { x: box.xCm, y: box.yCm + box.heightCm },
  ];
}

function resampleClockwiseSmoothLoop(
  pts: Pt2D[],
  stepCm: number,
  smoothPasses: number
): Pt2D[] {
  if (pts.length < 3) return [];
  const oriented = signedPolyArea(pts) >= 0 ? [...pts] : [...pts].reverse();
  const n = oriented.length;
  const cumLen = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = oriented[i];
    const b = oriented[(i + 1) % n];
    cumLen[i + 1] = cumLen[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const perim = cumLen[n];
  if (perim < 0.25) return [];

  const targetCount = Math.max(32, Math.min(160, Math.round(perim / stepCm)));
  const resampled: Pt2D[] = [];
  let seg = 0;
  for (let k = 0; k < targetCount; k++) {
    const s = (k / targetCount) * perim;
    while (seg < n - 1 && cumLen[seg + 1] < s) seg++;
    const segLen = Math.max(1e-9, cumLen[seg + 1] - cumLen[seg]);
    const t = Math.max(0, Math.min(1, (s - cumLen[seg]) / segLen));
    const a = oriented[seg];
    const b = oriented[(seg + 1) % n];
    resampled.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }

  let cur = resampled;
  for (let pass = 0; pass < smoothPasses; pass++) {
    const next: Pt2D[] = [];
    const m = cur.length;
    for (let i = 0; i < m; i++) {
      const prev = cur[(i - 1 + m) % m];
      const curr = cur[i];
      const nxt = cur[(i + 1) % m];
      next.push({
        x: 0.25 * prev.x + 0.5 * curr.x + 0.25 * nxt.x,
        y: 0.25 * prev.y + 0.5 * curr.y + 0.25 * nxt.y,
      });
    }
    cur = next;
  }
  return cur;
}

function wrapDiffDeg(a: number, b: number): number {
  let d = ((b - a + 180) % 360 + 360) % 360 - 180;
  if (d < -180) d += 360;
  return d;
}

export function computeItemCutLabelPlacement(params: {
  item: PlacedItem;
  asset?: DesignAsset | Pick<DesignAsset, 'widthCm' | 'heightCm'>;
  contourLoops?: ContourPoint[][];
  otherItems?: PlacedItem[];
  assetById?: Map<string, DesignAsset>;
  textLabels?: CanvasTextLabel[];
  sheetWidthCm?: number;
  sheetHeightCm?: number;
  fontSizeCm?: number;
}): ItemCutLabelPlacement | null {
  const {
    item,
    asset,
    contourLoops,
    otherItems = [],
    assetById,
    textLabels = [],
    sheetWidthCm = 57,
    sheetHeightCm = 100,
    fontSizeCm: requestedFontSizeCm,
  } = params;

  const labelText = (item.cutMarkLabel || '').trim();
  if (!labelText) return null;

  const mode = item.cutMarkMode || 'none';
  let activeLoops = contourLoops;
  if (
    (!activeLoops || activeLoops.length === 0) &&
    asset &&
    'canvas' in asset &&
    asset.canvas &&
    (mode === 'contour' || mode === 'none')
  ) {
    activeLoops = getAssetContourCutLoops(asset, item.cutMarkOffsetMm ?? 2);
  }

  const mainContourLoop =
    activeLoops && activeLoops.length > 0 ? pickLargestLoop(activeLoops) : null;
  const hasContour = Boolean(
    mainContourLoop && asset && (mode === 'contour' || mode === 'none')
  );

  const selfRawPoly: Pt2D[] = hasContour
    ? transformLoopToSheetCm(mainContourLoop!, item, asset!)
    : boxToClockwisePoly(computeItemCutBoxCm(item));

  const smoothLoop = resampleClockwiseSmoothLoop(
    selfRawPoly,
    0.22,
    hasContour ? 2 : 0
  );
  if (smoothLoop.length < 8) return null;

  let fontSizeCm = Math.max(0.2, Math.min(1.0, requestedFontSizeCm ?? 0.42));

  const m = smoothLoop.length;
  const outClearanceCm = fontSizeCm * 0.52 + 0.14;
  const rawOutPts: Pt2D[] = [];
  for (let i = 0; i < m; i++) {
    const prev = smoothLoop[(i - 1 + m) % m];
    const next = smoothLoop[(i + 1) % m];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    // Clockwise outward normal in screen Y-down coords: (dy, -dx) / len
    const nx = dy / len;
    const ny = -dx / len;
    rawOutPts.push({
      x: smoothLoop[i].x + nx * outClearanceCm,
      y: smoothLoop[i].y + ny * outClearanceCm,
    });
  }

  const outPts: Pt2D[] = hasContour
    ? rawOutPts.map((_, i) => {
        const p0 = rawOutPts[(i - 1 + m) % m];
        const p1 = rawOutPts[i];
        const p2 = rawOutPts[(i + 1) % m];
        return {
          x: 0.2 * p0.x + 0.6 * p1.x + 0.2 * p2.x,
          y: 0.2 * p0.y + 0.6 * p1.y + 0.2 * p2.y,
        };
      })
    : rawOutPts;

  const outCumLen = new Float64Array(m + 1);
  for (let i = 0; i < m; i++) {
    const a = outPts[i];
    const b = outPts[(i + 1) % m];
    outCumLen[i + 1] = outCumLen[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const outTotalLen = outCumLen[m];
  if (outTotalLen < 0.5) return null;

  if (labelText.length * fontSizeCm * 0.72 > outTotalLen * 0.54) {
    fontSizeCm = Math.max(
      0.16,
      Number(((outTotalLen * 0.54) / Math.max(1, labelText.length * 0.72)).toFixed(3))
    );
  }
  const charAdvanceCm = fontSizeCm * 0.72;
  const halfFontCm = fontSizeCm * 0.5;
  const totalTextLen = labelText.length * charAdvanceCm;

  const sampleAt = (sRaw: number): Pt2D => {
    const s = ((sRaw % outTotalLen) + outTotalLen) % outTotalLen;
    let lo = 0;
    let hi = m - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (outCumLen[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    const segLen = Math.max(1e-9, outCumLen[lo + 1] - outCumLen[lo]);
    const t = Math.max(0, Math.min(1, (s - outCumLen[lo]) / segLen));
    const a = outPts[lo];
    const b = outPts[(lo + 1) % m];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    };
  };

  // Build nearby obstacle polygons (other placed items + manual sheet text labels)
  const searchMargin = totalTextLen * 0.6 + 1.5;
  const selfAabb = computePolyAabb(selfRawPoly);
  const obstaclePolys: PolyWithAabb[] = [];

  for (const other of otherItems) {
    if (other.id === item.id || other.sheetIndex !== item.sheetIndex) continue;
    if (
      other.xCm + other.widthCm < selfAabb.minX - searchMargin ||
      other.xCm > selfAabb.maxX + searchMargin ||
      other.yCm + other.heightCm < selfAabb.minY - searchMargin ||
      other.yCm > selfAabb.maxY + searchMargin
    ) {
      continue;
    }
    const oAsset = assetById?.get(other.assetId);
    const oLoops =
      oAsset && oAsset.canvas
        ? getAssetContourCutLoops(
            oAsset,
            other.cutMarkMode === 'contour' ? other.cutMarkOffsetMm ?? 2 : 0.5
          )
        : [];
    const oMain = oLoops.length > 0 ? pickLargestLoop(oLoops) : null;
    const oPts =
      oMain && oAsset
        ? transformLoopToSheetCm(oMain, other, oAsset)
        : boxToClockwisePoly({
            xCm: other.xCm,
            yCm: other.yCm,
            widthCm: other.widthCm,
            heightCm: other.heightCm,
          });
    obstaclePolys.push(computePolyAabb(oPts));
  }

  for (const lbl of textLabels) {
    if (lbl.sheetIndex !== item.sheetIndex) continue;
    const box = estimateTextLabelBoxCm(lbl);
    if (
      lbl.xCm + box.widthCm < selfAabb.minX - searchMargin ||
      lbl.xCm > selfAabb.maxX + searchMargin ||
      lbl.yCm + box.heightCm < selfAabb.minY - searchMargin ||
      lbl.yCm > selfAabb.maxY + searchMargin
    ) {
      continue;
    }
    obstaclePolys.push(
      computePolyAabb(
        boxToClockwisePoly({
          xCm: lbl.xCm,
          yCm: lbl.yCm,
          widthCm: box.widthCm,
          heightCm: box.heightCm,
        })
      )
    );
  }

  const posMode = item.cutMarkLabelPos ?? 'auto';
  const numCandidates = 32;
  const tanProbeCm = Math.max(0.14, charAdvanceCm * 0.9);
  const checkR = halfFontCm + 0.14;

  let bestScore = -Infinity;
  let bestGlyphs: ItemCutLabelGlyph[] = [];
  let bestCenterX = item.xCm + item.widthCm / 2;
  let bestCenterY = item.yCm;
  let bestHasCollision = false;

  for (let k = 0; k < numCandidates; k++) {
    const sMid = (k / numCandidates) * outTotalLen;
    const pMid = sampleAt(sMid);
    const pBefore = sampleAt(sMid - tanProbeCm);
    const pAfter = sampleAt(sMid + tanProbeCm);
    const dxMid = pAfter.x - pBefore.x;
    const dyMid = pAfter.y - pBefore.y;
    const lenMid = Math.hypot(dxMid, dyMid) || 1;
    const txMid = dxMid / lenMid;
    const tyMid = dyMid / lenMid;
    // Clockwise outward normal at mid: (tyMid, -txMid)
    const nxMid = tyMid;
    const nyMid = -txMid;

    // Reverse walk along bottom half so text always reads left-to-right upright
    const walkDir =
      Math.abs(txMid) > 0.12
        ? txMid > 0
          ? 1
          : -1
        : nyMid > 0.2
          ? -1
          : 1;

    const glyphs: ItemCutLabelGlyph[] = [];
    let score = 0;
    let hasCollision = false;
    let minClearance = 1.5;
    let angleTurnSum = 0;
    let prevAngleDeg: number | null = null;

    for (let i = 0; i < labelText.length; i++) {
      const offset = (i + 0.5 - labelText.length / 2) * charAdvanceCm;
      const sGlyph = sMid + walkDir * offset;
      const gPos = sampleAt(sGlyph);
      const gPrev = sampleAt(sGlyph - walkDir * tanProbeCm);
      const gNext = sampleAt(sGlyph + walkDir * tanProbeCm);
      const angleDeg =
        (Math.atan2(gNext.y - gPrev.y, gNext.x - gPrev.x) * 180) / Math.PI;

      if (prevAngleDeg !== null) {
        angleTurnSum += Math.abs(wrapDiffDeg(prevAngleDeg, angleDeg));
      }
      prevAngleDeg = angleDeg;

      glyphs.push({
        char: labelText[i],
        xCm: Number(gPos.x.toFixed(3)),
        yCm: Number(gPos.y.toFixed(3)),
        angleDeg: Number(angleDeg.toFixed(2)),
      });

      // Sheet boundary guard
      const boundPad = halfFontCm + 0.05;
      if (
        gPos.x < boundPad ||
        gPos.x > sheetWidthCm - boundPad ||
        gPos.y < boundPad ||
        gPos.y > sheetHeightCm - boundPad
      ) {
        const overflow = Math.max(
          boundPad - gPos.x,
          gPos.x - (sheetWidthCm - boundPad),
          boundPad - gPos.y,
          gPos.y - (sheetHeightCm - boundPad),
          0
        );
        score -= 8000 + overflow * 1000;
        hasCollision = true;
      }

      // Self-collision guard (deep concave pockets)
      const selfDist = pointToPolySignedDistCm(gPos.x, gPos.y, selfRawPoly);
      if (selfDist < halfFontCm + 0.04) {
        score -= 4000;
        hasCollision = true;
      }

      // Neighbor obstacle check
      for (const obs of obstaclePolys) {
        if (
          gPos.x < obs.minX - checkR ||
          gPos.x > obs.maxX + checkR ||
          gPos.y < obs.minY - checkR ||
          gPos.y > obs.maxY + checkR
        ) {
          continue;
        }
        const dist = pointToPolySignedDistCm(gPos.x, gPos.y, obs.pts);
        const clearance = dist - halfFontCm;
        if (clearance < 0.08) {
          hasCollision = true;
          score -= 3000 + Math.max(0, 0.08 - clearance) * 1500;
        } else if (clearance < minClearance) {
          minClearance = clearance;
        }
      }
    }

    // Clearance bonus when free
    score += Math.min(1.2, Math.max(0, minClearance)) * 45;

    // Gentle penalty on sharp 90-deg corner bends so straight sides / smooth curves win
    score -= angleTurnSum * 0.45;

    // Upright reading bias: horizontal top/bottom > gentle diagonal > vertical sides
    const midAngleDeg =
      (Math.atan2(walkDir * tyMid, walkDir * txMid) * 180) / Math.PI;
    const uprightness = Math.max(0, 1 - Math.abs(midAngleDeg) / 95);
    score += uprightness * 28;
    if (nyMid < -0.35) score += 6;
    else if (nyMid > 0.35) score += 3;

    // Explicit user preference ('top' or 'bottom') biases toward that half while still dodging obstacles
    if (posMode === 'top') {
      score += -nyMid * 110;
    } else if (posMode === 'bottom') {
      score += nyMid * 110;
    }

    if (score > bestScore) {
      bestScore = score;
      bestGlyphs = glyphs;
      bestCenterX = pMid.x;
      bestCenterY = pMid.y;
      bestHasCollision = hasCollision;
    }
  }

  let maxDelta = 0;
  for (let i = 1; i < bestGlyphs.length; i++) {
    maxDelta = Math.max(
      maxDelta,
      Math.abs(wrapDiffDeg(bestGlyphs[i - 1].angleDeg, bestGlyphs[i].angleDeg))
    );
  }
  const hasCurvedSpan =
    bestGlyphs.length > 1 &&
    Math.abs(wrapDiffDeg(bestGlyphs[0].angleDeg, bestGlyphs[bestGlyphs.length - 1].angleDeg)) >
      3;

  return {
    glyphs: bestGlyphs,
    fontSizeCm,
    centerXCm: Number(bestCenterX.toFixed(3)),
    centerYCm: Number(bestCenterY.toFixed(3)),
    hasCollision: bestHasCollision,
    isCurved: hasContour && (hasCurvedSpan || maxDelta > 0.8),
  };
}

export function computeItemCutLabelAnchorCm(params: {
  item: Pick<
    PlacedItem,
    | 'xCm'
    | 'yCm'
    | 'widthCm'
    | 'heightCm'
    | 'rotationDeg'
    | 'mirrored'
    | 'cutMarkMode'
    | 'cutMarkOffsetMm'
    | 'cutMarkLabelPos'
  >;
  asset?: Pick<DesignAsset, 'widthCm' | 'heightCm'>;
  contourLoops?: ContourPoint[][];
  sheetWidthCm?: number;
  sheetHeightCm?: number;
}): ItemCutLabelAnchorCm {
  const { item, asset, contourLoops, sheetWidthCm, sheetHeightCm } = params;
  const pos: 'top' | 'bottom' = item.cutMarkLabelPos === 'bottom' ? 'bottom' : 'top';
  const box = computeItemCutBoxCm(item);

  let anchorX = box.xCm + box.widthCm / 2;
  let edgeY = pos === 'top' ? box.yCm : box.yCm + box.heightCm;

  if (
    item.cutMarkMode === 'contour' &&
    asset &&
    contourLoops &&
    contourLoops.length > 0
  ) {
    const cxCm = item.xCm + item.widthCm / 2;
    const cyCm = item.yCm + item.heightCm / 2;
    const deg = item.rotationDeg || 0;
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const mirrored = Boolean(item.mirrored);

    let minY = Infinity;
    let maxY = -Infinity;
    const transformed: Array<{ x: number; y: number }> = [];

    for (const loop of contourLoops) {
      for (const pt of loop) {
        const lxRaw = (pt.xNorm - 0.5) * asset.widthCm;
        const lx = mirrored ? -lxRaw : lxRaw;
        const ly = (pt.yNorm - 0.5) * asset.heightCm;
        const sx = cxCm + lx * cos - ly * sin;
        const sy = cyCm + lx * sin + ly * cos;
        transformed.push({ x: sx, y: sy });
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
    }

    if (transformed.length > 0 && Number.isFinite(minY) && Number.isFinite(maxY)) {
      const bandCm = 0.16;
      let nearMinX = Infinity;
      let nearMaxX = -Infinity;
      if (pos === 'top') {
        edgeY = minY;
        for (const p of transformed) {
          if (p.y <= minY + bandCm) {
            if (p.x < nearMinX) nearMinX = p.x;
            if (p.x > nearMaxX) nearMaxX = p.x;
          }
        }
      } else {
        edgeY = maxY;
        for (const p of transformed) {
          if (p.y >= maxY - bandCm) {
            if (p.x < nearMinX) nearMinX = p.x;
            if (p.x > nearMaxX) nearMaxX = p.x;
          }
        }
      }
      if (Number.isFinite(nearMinX) && Number.isFinite(nearMaxX)) {
        anchorX = (nearMinX + nearMaxX) / 2;
      }
    }
  }

  const gapCm = 0.15;
  let yCm: number;
  let baseline: 'bottom' | 'top';

  if (pos === 'top') {
    if (edgeY - gapCm >= 0.3) {
      yCm = edgeY - gapCm;
      baseline = 'bottom';
    } else if (edgeY >= 0.28) {
      yCm = 0.3;
      baseline = 'bottom';
    } else {
      yCm = Math.max(0.06, edgeY + 0.12);
      baseline = 'top';
    }
  } else {
    if (sheetHeightCm !== undefined && edgeY + gapCm > sheetHeightCm - 0.3) {
      if (sheetHeightCm - edgeY < 0.28) {
        yCm = Math.max(0.06, Math.min(sheetHeightCm - 0.06, edgeY - 0.12));
        baseline = 'bottom';
      } else {
        yCm = Math.max(0.06, sheetHeightCm - 0.3);
        baseline = 'top';
      }
    } else {
      yCm = edgeY + gapCm;
      baseline = 'top';
    }
  }

  let clampedX = anchorX;
  if (sheetWidthCm !== undefined && sheetWidthCm > 0) {
    const padX = Math.min(sheetWidthCm / 2, 0.8);
    clampedX = Math.max(padX, Math.min(sheetWidthCm - padX, clampedX));
  }

  return {
    xCm: Number(clampedX.toFixed(3)),
    yCm: Number(Math.max(0, yCm).toFixed(3)),
    baseline,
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
  textLabels?: CanvasTextLabel[];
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
    textLabels = [],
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

  // 1) Per-item crop marks / contour cut paths / dashed cut boxes + per-item marker text (CMYK-only so zero fabric adhesive)
  if (pass === 'cmyk') {
    for (const item of sheetItems) {
      const mode = item.cutMarkMode || 'none';
      const cutLabel = (item.cutMarkLabel || '').trim();
      if (mode === 'none' && !cutLabel) continue;

      const asset = assetById.get(item.assetId);
      const loops =
        mode === 'contour' && asset
          ? getAssetContourCutLoops(asset, item.cutMarkOffsetMm ?? 2)
          : [];

      if (mode === 'contour' && asset && loops.length > 0) {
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
      } else if (mode !== 'none') {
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

      if (cutLabel) {
        const placement = computeItemCutLabelPlacement({
          item,
          asset,
          contourLoops: loops,
          otherItems: sheetItems,
          assetById,
          textLabels,
          sheetWidthCm,
          sheetHeightCm,
        });

        if (placement && placement.glyphs.length > 0) {
          const fontPx = Math.max(4, Math.round(placement.fontSizeCm * pxPerCm));
          ctx.save();
          ctx.font = `700 ${fontPx}px "JetBrains Mono", "Plus Jakarta Sans", monospace`;
          ctx.fillStyle = '#0F172A';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          for (const g of placement.glyphs) {
            const drawXCm = mirrorHorizontal ? sheetWidthCm - g.xCm : g.xCm;
            const drawAngleRad = (g.angleDeg * Math.PI) / 180;
            ctx.save();
            ctx.translate(drawXCm * pxPerCm, g.yCm * pxPerCm);
            if (mirrorHorizontal) ctx.scale(-1, 1);
            if (drawAngleRad !== 0) {
              ctx.rotate(drawAngleRad);
            }
            ctx.fillText(g.char, 0, 0);
            ctx.restore();
          }
          ctx.restore();
        }
      }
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
