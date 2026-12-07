import type {
  DesignAsset,
  PackingMode,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
  RotationDeg,
  SheetMetrics,
} from '../types/dtf';
import { getBottomReserveCm } from './colorBarLayout';
import { getPanelWidthCm, resolvePanelHeightCm } from './panelDimensions';
import {
  computeMasterRepeatAllocation,
  getSheetRepeatCount,
  normalizePanelRepeatCounts,
} from './repeatPlanner';

// ---------------------------------------------------------------------------
// 1. Fast MaxRects Bin Packer (Kotak Presisi)
// ---------------------------------------------------------------------------

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

class MaxRectsBin {
  readonly width: number;
  readonly height: number;
  freeRects: Rect[];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.freeRects = [{ x: 0, y: 0, w: width, h: height }];
  }

  insert(
    itemW: number,
    itemH: number,
    allowRotate: boolean
  ): (Rect & { rotated: boolean }) | null {
    let bestScore1 = Number.POSITIVE_INFINITY;
    let bestScore2 = Number.POSITIVE_INFINITY;
    let bestRect: (Rect & { rotated: boolean }) | null = null;

    for (const free of this.freeRects) {
      if (free.w >= itemW - 1e-6 && free.h >= itemH - 1e-6) {
        const leftoverH = Math.abs(free.w - itemW);
        const leftoverV = Math.abs(free.h - itemH);
        const shortSideFit = Math.min(leftoverH, leftoverV);
        const longSideFit = Math.max(leftoverH, leftoverV);
        if (
          shortSideFit < bestScore1 ||
          (Math.abs(shortSideFit - bestScore1) < 1e-6 && longSideFit < bestScore2)
        ) {
          bestScore1 = shortSideFit;
          bestScore2 = longSideFit;
          bestRect = { x: free.x, y: free.y, w: itemW, h: itemH, rotated: false };
        }
      }

      if (
        allowRotate &&
        Math.abs(itemW - itemH) > 1e-3 &&
        free.w >= itemH - 1e-6 &&
        free.h >= itemW - 1e-6
      ) {
        const leftoverH = Math.abs(free.w - itemH);
        const leftoverV = Math.abs(free.h - itemW);
        const shortSideFit = Math.min(leftoverH, leftoverV);
        const longSideFit = Math.max(leftoverH, leftoverV);
        if (
          shortSideFit < bestScore1 ||
          (Math.abs(shortSideFit - bestScore1) < 1e-6 && longSideFit < bestScore2)
        ) {
          bestScore1 = shortSideFit;
          bestScore2 = longSideFit;
          bestRect = { x: free.x, y: free.y, w: itemH, h: itemW, rotated: true };
        }
      }
    }

    if (!bestRect) return null;
    this.placeRect(bestRect);
    return bestRect;
  }

  placeExisting(used: Rect): void {
    this.placeRect(used);
  }

  private placeRect(used: Rect): void {
    const nextFree: Rect[] = [];
    for (const free of this.freeRects) {
      if (!intersects(free, used)) {
        nextFree.push(free);
        continue;
      }
      if (used.x > free.x && used.x < free.x + free.w) {
        nextFree.push({ x: free.x, y: free.y, w: used.x - free.x, h: free.h });
      }
      if (used.x + used.w < free.x + free.w) {
        nextFree.push({
          x: used.x + used.w,
          y: free.y,
          w: free.x + free.w - (used.x + used.w),
          h: free.h,
        });
      }
      if (used.y > free.y && used.y < free.y + free.h) {
        nextFree.push({ x: free.x, y: free.y, w: free.w, h: used.y - free.y });
      }
      if (used.y + used.h < free.y + free.h) {
        nextFree.push({
          x: free.x,
          y: used.y + used.h,
          w: free.w,
          h: free.y + free.h - (used.y + used.h),
        });
      }
    }
    this.freeRects = pruneContained(nextFree);
  }
}

function intersects(a: Rect, b: Rect): boolean {
  return !(
    b.x >= a.x + a.w - 1e-6 ||
    b.x + b.w <= a.x + 1e-6 ||
    b.y >= a.y + a.h - 1e-6 ||
    b.y + b.h <= a.y + 1e-6
  );
}

function pruneContained(rects: Rect[]): Rect[] {
  const result: Rect[] = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (a.w <= 0.05 || a.h <= 0.05) continue;
    let contained = false;
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      const b = rects[j];
      if (
        a.x >= b.x - 1e-6 &&
        a.y >= b.y - 1e-6 &&
        a.x + a.w <= b.x + b.w + 1e-6 &&
        a.y + a.h <= b.y + b.h + 1e-6
      ) {
        contained = true;
        break;
      }
    }
    if (!contained) result.push(a);
  }
  return result;
}

// ---------------------------------------------------------------------------
// 2. True-Shape ProNest & Contour Bitset Engine (Multi-Angle + Part-in-Hole)
// ---------------------------------------------------------------------------

const CONTOUR_CELL_CM = 0.15; // 1.5 mm high-precision contour grid

// Ordered so cardinal & 45° diagonals are tested before finer 15° tilts
const PRO_NEST_ANGLES: readonly RotationDeg[] = [
  0, 90, 180, 270,
  45, 135, 225, 315,
  30, 60, 120, 150, 210, 240, 300, 330,
  15, 75, 105, 165, 195, 255, 285, 345,
];

const CONTOUR_4_ANGLES: readonly RotationDeg[] = [0, 90, 180, 270];

interface ContourMask {
  deg: RotationDeg;
  wCells: number;
  hCells: number;
  widthCm: number;
  heightCm: number;
  inkCellCount: number;
  fillRatio: number;
  maxInkY: number;
  firstInkRow: number;
  rowStride: number;
  rowBits: Uint32Array;
  checkRowOrder: Int16Array;
  edgeDx: Int16Array;
  edgeDy: Int16Array;
  innerDx: Int16Array;
  innerDy: Int16Array;
  probeDx: Int16Array;
  probeDy: Int16Array;
  signature: string;
}

export function getRotatedDimensions(
  wCm: number,
  hCm: number,
  deg: number
): { widthCm: number; heightCm: number } {
  const norm = ((deg % 360) + 360) % 360;
  if (norm === 0 || norm === 180) {
    return {
      widthCm: Number(wCm.toFixed(2)),
      heightCm: Number(hCm.toFixed(2)),
    };
  }
  if (norm === 90 || norm === 270) {
    return {
      widthCm: Number(hCm.toFixed(2)),
      heightCm: Number(wCm.toFixed(2)),
    };
  }
  const rad = (norm * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return {
    widthCm: Number((wCm * cos + hCm * sin).toFixed(2)),
    heightCm: Number((wCm * sin + hCm * cos).toFixed(2)),
  };
}

const rasterProxyCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

function getFastRasterSource(asset: DesignAsset): HTMLCanvasElement {
  const cached = rasterProxyCache.get(asset.canvas);
  if (cached) return cached;

  const src = asset.canvas;
  const maxDim = Math.max(src.width, src.height);
  if (maxDim <= 320 || src.width === 0 || src.height === 0) {
    rasterProxyCache.set(asset.canvas, src);
    return src;
  }

  const scale = 320 / maxDim;
  const proxy = document.createElement('canvas');
  proxy.width = Math.max(1, Math.round(src.width * scale));
  proxy.height = Math.max(1, Math.round(src.height * scale));
  const ctx = proxy.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(src, 0, 0, proxy.width, proxy.height);
    rasterProxyCache.set(asset.canvas, proxy);
    return proxy;
  }

  rasterProxyCache.set(asset.canvas, src);
  return src;
}

function buildContourMaskForAngle(
  asset: DesignAsset,
  deg: RotationDeg,
  rasterSrc: HTMLCanvasElement
): ContourMask {
  const { widthCm: rotW, heightCm: rotH } = getRotatedDimensions(
    asset.widthCm,
    asset.heightCm,
    deg
  );
  const wCells = Math.max(1, Math.ceil(rotW / CONTOUR_CELL_CM));
  const hCells = Math.max(1, Math.ceil(rotH / CONTOUR_CELL_CM));

  const ink = new Uint8Array(wCells * hCells);
  const ssW = wCells * 2;
  const ssH = hCells * 2;

  const work = document.createElement('canvas');
  work.width = ssW;
  work.height = ssH;
  const wCtx = work.getContext('2d', { willReadFrequently: true });

  let inkCellCount = 0;
  if (wCtx && rasterSrc.width > 0 && rasterSrc.height > 0) {
    const rad = (deg * Math.PI) / 180;
    const drawW = (asset.widthCm / CONTOUR_CELL_CM) * 2;
    const drawH = (asset.heightCm / CONTOUR_CELL_CM) * 2;

    wCtx.save();
    wCtx.translate(wCells, hCells);
    if (deg !== 0) {
      wCtx.rotate(rad);
    }
    wCtx.imageSmoothingEnabled = true;
    wCtx.drawImage(rasterSrc, -drawW / 2, -drawH / 2, drawW, drawH);
    wCtx.restore();

    const rgba = wCtx.getImageData(0, 0, ssW, ssH).data;
    for (let y = 0; y < hCells; y++) {
      const sy0 = y * 2 * ssW;
      const sy1 = (y * 2 + 1) * ssW;
      for (let x = 0; x < wCells; x++) {
        const sx = x * 2;
        const a00 = rgba[(sy0 + sx) * 4 + 3];
        const a01 = rgba[(sy0 + sx + 1) * 4 + 3];
        const a10 = rgba[(sy1 + sx) * 4 + 3];
        const a11 = rgba[(sy1 + sx + 1) * 4 + 3];
        if (a00 >= 8 || a01 >= 8 || a10 >= 8 || a11 >= 8) {
          ink[y * wCells + x] = 1;
          inkCellCount++;
        }
      }
    }
  }

  if (inkCellCount === 0) {
    ink.fill(1);
    inkCellCount = wCells * hCells;
  }

  // Pack rows into Uint32Array bitsets + compute active ink rows
  const rowStride = Math.ceil(wCells / 32);
  const rowBits = new Uint32Array(hCells * rowStride);
  const activeRows: number[] = [];
  let minInkRow = hCells - 1;
  let maxInkRow = 0;

  // FNV-1a signature for symmetry deduplication
  let hash = 2166136261;

  for (let y = 0; y < hCells; y++) {
    const rowOff = y * wCells;
    const bitRowOff = y * rowStride;
    let rowHasInk = false;
    for (let x = 0; x < wCells; x++) {
      const v = ink[rowOff + x];
      hash ^= v;
      hash = Math.imul(hash, 16777619);
      if (v) {
        rowBits[bitRowOff + (x >>> 5)] |= 1 << (x & 31);
        rowHasInk = true;
      }
    }
    if (rowHasInk) {
      activeRows.push(y);
      if (y < minInkRow) minInkRow = y;
      if (y > maxInkRow) maxInkRow = y;
    }
  }

  // Interleave activeRows (top, bottom, middle, ...) so fitsAt aborts in minimal row checks
  const checkRowOrder = new Int16Array(activeRows.length);
  if (activeRows.length > 0) {
    const mid = Math.floor(activeRows.length / 2);
    const used = new Uint8Array(activeRows.length);
    let outIdx = 0;
    const pushIdx = (idx: number) => {
      if (idx >= 0 && idx < activeRows.length && !used[idx]) {
        used[idx] = 1;
        checkRowOrder[outIdx++] = activeRows[idx];
      }
    };
    pushIdx(mid);
    let left = 0;
    let right = activeRows.length - 1;
    let toggle = false;
    while (left <= right) {
      pushIdx(toggle ? right-- : left++);
      toggle = !toggle;
    }
  }

  // Partition ink cells into boundary (needs gap dilation) vs interior, plus outer contour probes
  const edgeX: number[] = [];
  const edgeY: number[] = [];
  const innerX: number[] = [];
  const innerY: number[] = [];
  const probeAllX: number[] = [];
  const probeAllY: number[] = [];

  for (let y = 0; y < hCells; y++) {
    const rowOff = y * wCells;
    for (let x = 0; x < wCells; x++) {
      if (!ink[rowOff + x]) continue;
      const up = y > 0 && ink[rowOff - wCells + x];
      const down = y < hCells - 1 && ink[rowOff + wCells + x];
      const left = x > 0 && ink[rowOff + x - 1];
      const right = x < wCells - 1 && ink[rowOff + x + 1];

      if (up && down && left && right) {
        innerX.push(x);
        innerY.push(y);
      } else {
        edgeX.push(x);
        edgeY.push(y);
        if (!up) {
          probeAllX.push(x);
          probeAllY.push(y - 1);
        }
        if (!down) {
          probeAllX.push(x);
          probeAllY.push(y + 1);
        }
        if (!left) {
          probeAllX.push(x - 1);
          probeAllY.push(y);
        }
        if (!right) {
          probeAllX.push(x + 1);
          probeAllY.push(y);
        }
      }
    }
  }

  // Downsample up to 24 evenly spaced outer contour probes for fast true-shape adjacency scoring
  const maxProbes = 24;
  const probeStep = Math.max(1, Math.floor(probeAllX.length / maxProbes));
  const probeCount = Math.min(maxProbes, probeAllX.length);
  const probeDx = new Int16Array(probeCount);
  const probeDy = new Int16Array(probeCount);
  for (let i = 0; i < probeCount; i++) {
    const srcIdx = Math.min(probeAllX.length - 1, i * probeStep);
    probeDx[i] = probeAllX[srcIdx];
    probeDy[i] = probeAllY[srcIdx];
  }

  return {
    deg,
    wCells,
    hCells,
    widthCm: rotW,
    heightCm: rotH,
    inkCellCount,
    fillRatio: inkCellCount / Math.max(1, wCells * hCells),
    maxInkY: maxInkRow,
    firstInkRow: minInkRow,
    rowStride,
    rowBits,
    checkRowOrder,
    edgeDx: Int16Array.from(edgeX),
    edgeDy: Int16Array.from(edgeY),
    innerDx: Int16Array.from(innerX),
    innerDy: Int16Array.from(innerY),
    probeDx,
    probeDy,
    signature: `${wCells}x${hCells}_${inkCellCount}_${hash >>> 0}`,
  };
}

const contourVariantCache = new WeakMap<HTMLCanvasElement, Map<string, ContourMask[]>>();

function getAssetContourVariants(
  asset: DesignAsset,
  allowRotation: boolean,
  mode: PackingMode
): ContourMask[] {
  let byKey = contourVariantCache.get(asset.canvas);
  if (!byKey) {
    byKey = new Map();
    contourVariantCache.set(asset.canvas, byKey);
  }

  const angleKey = !allowRotation
    ? 'fixed'
    : mode === 'pro_nest'
      ? 'pro24'
      : '4way';
  const key = `${asset.widthCm}_${asset.heightCm}_${angleKey}`;
  const cached = byKey.get(key);
  if (cached) return cached;

  const rasterSrc = getFastRasterSource(asset);
  const angles: readonly RotationDeg[] = !allowRotation
    ? [0]
    : mode === 'pro_nest'
      ? PRO_NEST_ANGLES
      : CONTOUR_4_ANGLES;

  const variants: ContourMask[] = [];
  const seenSignatures = new Set<string>();

  for (const deg of angles) {
    const mask = buildContourMaskForAngle(asset, deg, rasterSrc);
    if (!seenSignatures.has(mask.signature)) {
      seenSignatures.add(mask.signature);
      variants.push(mask);
    }
  }

  byKey.set(key, variants);
  return variants;
}

function buildCircularGapOffsets(gapCm: number): { dx: Int16Array; dy: Int16Array } {
  if (gapCm <= 0.02) {
    return { dx: Int16Array.from([0]), dy: Int16Array.from([0]) };
  }
  const radiusCells = gapCm / CONTOUR_CELL_CM + 0.25;
  const rCeil = Math.ceil(radiusCells);
  const dxList: number[] = [];
  const dyList: number[] = [];
  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      if (Math.hypot(dx, dy) <= radiusCells) {
        dxList.push(dx);
        dyList.push(dy);
      }
    }
  }
  return {
    dx: Int16Array.from(dxList),
    dy: Int16Array.from(dyList),
  };
}

class ContourBin {
  readonly wCells: number;
  readonly hCells: number;
  readonly wordsPerRow: number;
  readonly gapRadiusCells: number;
  readonly circleDx: Int16Array;
  readonly circleDy: Int16Array;
  readonly blockedBits: Uint32Array;
  readonly rowBlockedCount: Int32Array;
  maxInkRow = 0;
  maxSearchRow = 0;

  constructor(usableWidthCm: number, usableHeightCm: number, gapCm: number) {
    this.wCells = Math.max(1, Math.floor(usableWidthCm / CONTOUR_CELL_CM));
    this.hCells = Math.max(1, Math.floor(usableHeightCm / CONTOUR_CELL_CM));
    this.wordsPerRow = Math.ceil(this.wCells / 32) + 1;
    this.gapRadiusCells = gapCm <= 0.02 ? 0 : Math.ceil(gapCm / CONTOUR_CELL_CM + 0.25);
    const circle = buildCircularGapOffsets(gapCm);
    this.circleDx = circle.dx;
    this.circleDy = circle.dy;
    this.blockedBits = new Uint32Array(this.hCells * this.wordsPerRow);
    this.rowBlockedCount = new Int32Array(this.hCells);
  }

  private fitsAt(mask: ContourMask, gx: number, gy: number): boolean {
    if (gx + mask.wCells > this.wCells || gy + mask.hCells > this.hCells) {
      return false;
    }

    const wordIdx = gx >>> 5;
    const shift = gx & 31;
    const maskStride = mask.rowStride;
    const binStride = this.wordsPerRow;
    const rowBits = mask.rowBits;
    const blockedBits = this.blockedBits;
    const checkRows = mask.checkRowOrder;
    const checkCount = checkRows.length;

    if (shift === 0) {
      for (let i = 0; i < checkCount; i++) {
        const ly = checkRows[i];
        const binOff = (gy + ly) * binStride + wordIdx;
        const maskOff = ly * maskStride;
        for (let k = 0; k < maskStride; k++) {
          if ((rowBits[maskOff + k] & blockedBits[binOff + k]) !== 0) {
            return false;
          }
        }
      }
      return true;
    }

    const invShift = 32 - shift;
    for (let i = 0; i < checkCount; i++) {
      const ly = checkRows[i];
      const binOff = (gy + ly) * binStride + wordIdx;
      const maskOff = ly * maskStride;
      let carry = 0;
      for (let k = 0; k < maskStride; k++) {
        const mw = rowBits[maskOff + k];
        if ((((mw << shift) | carry) & blockedBits[binOff + k]) !== 0) {
          return false;
        }
        carry = mw >>> invShift;
      }
      if (carry !== 0 && (carry & blockedBits[binOff + maskStride]) !== 0) {
        return false;
      }
    }
    return true;
  }

  private contourAdjacency(mask: ContourMask, gx: number, gy: number): number {
    let score = 0;
    const gw = this.wCells;
    const gh = this.hCells;
    const stride = this.wordsPerRow;
    const blockedBits = this.blockedBits;
    const pdx = mask.probeDx;
    const pdy = mask.probeDy;
    const len = pdx.length;

    for (let i = 0; i < len; i++) {
      const px = gx + pdx[i];
      const py = gy + pdy[i];
      if (px < 0 || px >= gw || py < 0 || py >= gh) {
        score += 1;
      } else if (((blockedBits[py * stride + (px >>> 5)] >>> (px & 31)) & 1) !== 0) {
        score += 1;
      }
    }
    return score;
  }

  private markBlockedCell(cx: number, cy: number): void {
    const idx = cy * this.wordsPerRow + (cx >>> 5);
    const bit = 1 << (cx & 31);
    if ((this.blockedBits[idx] & bit) === 0) {
      this.blockedBits[idx] |= bit;
      this.rowBlockedCount[cy]++;
    }
  }

  stampMask(mask: ContourMask, gx: number, gy: number): void {
    const gw = this.wCells;
    const gh = this.hCells;

    // 1. Interior ink cells (already shielded by boundary halos)
    const inDx = mask.innerDx;
    const inDy = mask.innerDy;
    for (let i = 0; i < inDx.length; i++) {
      const cx = gx + inDx[i];
      const cy = gy + inDy[i];
      if (cx >= 0 && cx < gw && cy >= 0 && cy < gh) {
        this.markBlockedCell(cx, cy);
      }
    }

    // 2. Boundary ink cells + circular Euclidean gap halo
    const edDx = mask.edgeDx;
    const edDy = mask.edgeDy;
    const cDx = this.circleDx;
    const cDy = this.circleDy;
    const cLen = cDx.length;

    for (let i = 0; i < edDx.length; i++) {
      const bx = gx + edDx[i];
      const by = gy + edDy[i];
      for (let j = 0; j < cLen; j++) {
        const cx = bx + cDx[j];
        const cy = by + cDy[j];
        if (cx >= 0 && cx < gw && cy >= 0 && cy < gh) {
          this.markBlockedCell(cx, cy);
        }
      }
    }

    const placedBottom = Math.min(gh, gy + mask.maxInkY + 1);
    if (placedBottom > this.maxInkRow) {
      this.maxInkRow = placedBottom;
    }
    const haloBottom = Math.min(gh, placedBottom + this.gapRadiusCells);
    if (haloBottom > this.maxSearchRow) {
      this.maxSearchRow = haloBottom;
    }
  }

  stampExistingRect(xCm: number, yCm: number, wCm: number, hCm: number): void {
    const r = this.gapRadiusCells;
    const gx0 = Math.max(0, Math.floor(xCm / CONTOUR_CELL_CM) - r);
    const gy0 = Math.max(0, Math.floor(yCm / CONTOUR_CELL_CM) - r);
    const gx1 = Math.min(
      this.wCells - 1,
      Math.ceil((xCm + wCm) / CONTOUR_CELL_CM) + r - 1
    );
    const gy1 = Math.min(
      this.hCells - 1,
      Math.ceil((yCm + hCm) / CONTOUR_CELL_CM) + r - 1
    );
    for (let y = gy0; y <= gy1; y++) {
      for (let x = gx0; x <= gx1; x++) {
        this.markBlockedCell(x, y);
      }
    }
    const rectBottom = Math.min(
      this.hCells,
      Math.ceil((yCm + hCm) / CONTOUR_CELL_CM)
    );
    if (rectBottom > this.maxInkRow) this.maxInkRow = rectBottom;
    if (gy1 + 1 > this.maxSearchRow) this.maxSearchRow = gy1 + 1;
  }

  insertBest(
    variants: ContourMask[]
  ): { xCells: number; yCells: number; mask: ContourMask } | null {
    let bestCost = Number.POSITIVE_INFINITY;
    let bestChoice: { xCells: number; yCells: number; mask: ContourMask } | null = null;

    const currentMaxRow = this.maxInkRow;
    const searchLimitRow = Math.min(this.hCells - 1, this.maxSearchRow + 1);
    const binStride = this.wordsPerRow;
    const blockedBits = this.blockedBits;

    for (let vIdx = 0; vIdx < variants.length; vIdx++) {
      const mask = variants[vIdx];
      if (mask.wCells > this.wCells || mask.hCells > this.hCells) continue;

      const maxX = this.wCells - mask.wCells;
      const maxY = Math.min(this.hCells - mask.hCells, searchLimitRow);
      const maxAdjBonus = mask.probeDx.length * 1.15;
      const probeRowOff = mask.firstInkRow;

      for (let gy = 0; gy <= maxY; gy++) {
        if (this.rowBlockedCount[gy] >= this.wCells) continue;

        const newMaxRow = Math.max(currentMaxRow, gy + mask.maxInkY + 1);
        const rowBaseCost = newMaxRow * 24 + gy * 4;
        if (rowBaseCost - maxAdjBonus > bestCost) {
          break;
        }

        const firstInkBinRowOff = (gy + probeRowOff) * binStride;
        let lastRowFitValid = false;

        for (let gx = 0; gx <= maxX; gx++) {
          // Fast skip fully-blocked 32-cell words when aligned to word boundary
          if ((gx & 31) === 0 && blockedBits[firstInkBinRowOff + (gx >>> 5)] === 0xffffffff) {
            lastRowFitValid = false;
            gx += 31;
            continue;
          }

          if (rowBaseCost + gx * 0.12 - maxAdjBonus > bestCost) {
            break;
          }

          const ok = this.fitsAt(mask, gx, gy);
          if (!ok) {
            lastRowFitValid = false;
            continue;
          }

          // Skip redundant interior open-space steps while keeping pocket entry edges
          if (lastRowFitValid && gx + 1 <= maxX && (gx & 1) === 1) {
            continue;
          }
          lastRowFitValid = true;

          const adj = this.contourAdjacency(mask, gx, gy);
          const cost = rowBaseCost + gx * 0.12 - adj * 1.15;

          if (cost < bestCost) {
            bestCost = cost;
            bestChoice = { xCells: gx, yCells: gy, mask };
          }
        }
      }
    }

    if (!bestChoice) return null;
    this.stampMask(bestChoice.mask, bestChoice.xCells, bestChoice.yCells);
    return bestChoice;
  }
}

// ---------------------------------------------------------------------------
// 3. Multi-Pass Nesting, Incremental Append & Smart Fill API
// ---------------------------------------------------------------------------

export interface NestingResult {
  placedItems: PlacedItem[];
  unplacedCount: number;
  effectiveSheetLengthCm: number;
  panelRepeatCounts: Record<number, number>;
}

export interface IncrementalNestingResult extends NestingResult {
  addedCount: number;
  landedSheetIndices: number[];
}

interface QueueItem {
  asset: DesignAsset;
  w: number;
  h: number;
  inkAreaCm2: number;
  fillRatio: number;
}

export function compareAssetPriority(a: DesignAsset, b: DesignAsset): number {
  const pa = a.isPriority ? 1 : 0;
  const pb = b.isPriority ? 1 : 0;
  if (pb !== pa) return pb - pa;
  if (pa && pb) {
    const oa = typeof a.priorityOrder === 'number' ? a.priorityOrder : Number.MAX_SAFE_INTEGER;
    const ob = typeof b.priorityOrder === 'number' ? b.priorityOrder : Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
  }
  return 0;
}

function getNextUnlockedSheetIndex(
  startFrom: number,
  lockedSet: Set<number>,
  alreadyOpenSet?: Set<number>
): number {
  let idx = Math.max(0, startFrom);
  while (lockedSet.has(idx) || (alreadyOpenSet && alreadyOpenSet.has(idx))) {
    idx++;
  }
  return idx;
}

function createPrepopulatedContourBin(
  sheetItems: PlacedItem[],
  assetMap: Map<string, DesignAsset>,
  variantCache: Map<string, ContourMask[]>,
  roll: RollConfig,
  usableW: number,
  usableH: number
): ContourBin {
  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);
  const bin = new ContourBin(usableW, usableH, gap);

  for (const item of sheetItems) {
    const a = assetMap.get(item.assetId);
    if (!a) {
      bin.stampExistingRect(
        Math.max(0, item.xCm - margin),
        Math.max(0, item.yCm - margin),
        item.widthCm,
        item.heightCm
      );
      continue;
    }
    let variants = variantCache.get(a.id);
    if (!variants) {
      variants = getAssetContourVariants(a, true, roll.packingMode);
      variantCache.set(a.id, variants);
    }
    const targetDeg = (((item.rotationDeg || 0) % 360) + 360) % 360;
    let matched = variants.find((v) => Math.abs(v.deg - targetDeg) < 0.5);
    if (!matched) {
      matched = buildContourMaskForAngle(a, targetDeg, getFastRasterSource(a));
    }
    const gx = Math.max(0, Math.round((item.xCm - margin) / CONTOUR_CELL_CM));
    const gy = Math.max(0, Math.round((item.yCm - margin) / CONTOUR_CELL_CM));
    bin.stampMask(matched, gx, gy);
  }

  return bin;
}

function createPrepopulatedMaxRectsBin(
  sheetItems: PlacedItem[],
  roll: RollConfig,
  usableW: number,
  usableH: number
): MaxRectsBin {
  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);
  const bin = new MaxRectsBin(usableW + gap, usableH + gap);

  for (const item of sheetItems) {
    bin.placeExisting({
      x: Math.max(0, item.xCm - margin),
      y: Math.max(0, item.yCm - margin),
      w: item.widthCm + gap,
      h: item.heightCm + gap,
    });
  }

  return bin;
}

function itemMatchesAssetSize(item: PlacedItem, asset: DesignAsset): boolean {
  const { widthCm: expectedW, heightCm: expectedH } = getRotatedDimensions(
    asset.widthCm,
    asset.heightCm,
    item.rotationDeg || 0
  );
  return (
    Math.abs(item.widthCm - expectedW) <= 0.1 &&
    Math.abs(item.heightCm - expectedH) <= 0.1
  );
}

interface PassOutcome {
  placedItems: PlacedItem[];
  unplacedCount: number;
  effectiveSheetLengthCm: number;
  sheetCount: number;
  totalUsedLengthCm: number;
}

function runContourPackingPass(
  orderedQueue: QueueItem[],
  variantCache: Map<string, ContourMask[]>,
  roll: RollConfig,
  lockedItems: PlacedItem[],
  lockedSet: Set<number>,
  usableW: number,
  maxFixedUsableH: number,
  uidPrefix: string,
  includeColorBar: boolean
): PassOutcome {
  const margin = Math.max(0, roll.marginCm);
  const bottomReserve = getBottomReserveCm(margin, includeColorBar);
  const gap = Math.max(0, roll.gapCm);
  const isAutoExtend = Boolean(roll.autoExtendLength);

  if (isAutoExtend) {
    const maxRollUsableH = Math.max(0.25, 500 - margin - bottomReserve);
    const openSheetSet = new Set<number>();
    const firstSheetIdx = getNextUnlockedSheetIndex(0, lockedSet, openSheetSet);
    openSheetSet.add(firstSheetIdx);
    const bins: Array<{ sheetIndex: number; bin: ContourBin }> = [
      { sheetIndex: firstSheetIdx, bin: new ContourBin(usableW, maxRollUsableH, gap) },
    ];
    const placedItems: PlacedItem[] = [...lockedItems];
    let unplacedCount = 0;

    for (let i = 0; i < orderedQueue.length; i++) {
      const q = orderedQueue[i];
      const variants = variantCache.get(q.asset.id) || [];
      const canFitAnywhere = variants.some(
        (v) => v.wCells <= bins[0].bin.wCells && v.hCells <= bins[0].bin.hCells
      );
      if (!canFitAnywhere) {
        unplacedCount++;
        continue;
      }

      let placed = false;
      for (const entry of bins) {
        const fit = entry.bin.insertBest(variants);
        if (fit) {
          placedItems.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: entry.sheetIndex,
            xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
            yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
            widthCm: fit.mask.widthCm,
            heightCm: fit.mask.heightCm,
            rotationDeg: fit.mask.deg,
          });
          placed = true;
          break;
        }
      }

      if (!placed) {
        const nextSheetIdx = getNextUnlockedSheetIndex(
          bins[bins.length - 1].sheetIndex + 1,
          lockedSet,
          openSheetSet
        );
        openSheetSet.add(nextSheetIdx);
        const newBin = new ContourBin(usableW, maxRollUsableH, gap);
        const fit = newBin.insertBest(variants);
        if (fit) {
          bins.push({ sheetIndex: nextSheetIdx, bin: newBin });
          placedItems.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: nextSheetIdx,
            xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
            yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
            widthCm: fit.mask.widthCm,
            heightCm: fit.mask.heightCm,
            rotationDeg: fit.mask.deg,
          });
        } else {
          unplacedCount++;
        }
      }
    }

    let maxBottomCm = margin;
    let totalUsedLengthCm = 0;
    for (const b of bins) {
      if (b.bin.maxInkRow > 0) {
        const bottom = b.bin.maxInkRow * CONTOUR_CELL_CM + margin + bottomReserve;
        maxBottomCm = Math.max(maxBottomCm, bottom);
        totalUsedLengthCm += bottom;
      }
    }

    return {
      placedItems,
      unplacedCount,
      effectiveSheetLengthCm: Math.max(roll.lengthCm, Math.ceil(maxBottomCm)),
      sheetCount: bins.length,
      totalUsedLengthCm,
    };
  }

  // Multi-panel fixed roll skipping locked sheets
  const openSheetSet = new Set<number>();
  const firstSheetIdx = getNextUnlockedSheetIndex(0, lockedSet, openSheetSet);
  openSheetSet.add(firstSheetIdx);
  const bins: Array<{ sheetIndex: number; bin: ContourBin }> = [
    { sheetIndex: firstSheetIdx, bin: new ContourBin(usableW, maxFixedUsableH, gap) },
  ];
  const placedItems: PlacedItem[] = [...lockedItems];
  let unplacedCount = 0;

  for (let i = 0; i < orderedQueue.length; i++) {
    const q = orderedQueue[i];
    const variants = variantCache.get(q.asset.id) || [];
    const canFitAnywhere = variants.some(
      (v) => v.wCells <= bins[0].bin.wCells && v.hCells <= bins[0].bin.hCells
    );
    if (!canFitAnywhere) {
      unplacedCount++;
      continue;
    }

    let placed = false;
    for (const entry of bins) {
      const fit = entry.bin.insertBest(variants);
      if (fit) {
        placedItems.push({
          id: `${uidPrefix}_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: entry.sheetIndex,
          xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
          yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
          widthCm: fit.mask.widthCm,
          heightCm: fit.mask.heightCm,
          rotationDeg: fit.mask.deg,
        });
        placed = true;
        break;
      }
    }

    if (!placed) {
      const nextSheetIdx = getNextUnlockedSheetIndex(
        bins[bins.length - 1].sheetIndex + 1,
        lockedSet,
        openSheetSet
      );
      openSheetSet.add(nextSheetIdx);
      const newBin = new ContourBin(usableW, maxFixedUsableH, gap);
      const fit = newBin.insertBest(variants);
      if (fit) {
        bins.push({ sheetIndex: nextSheetIdx, bin: newBin });
        placedItems.push({
          id: `${uidPrefix}_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: nextSheetIdx,
          xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
          yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
          widthCm: fit.mask.widthCm,
          heightCm: fit.mask.heightCm,
          rotationDeg: fit.mask.deg,
        });
      } else {
        unplacedCount++;
      }
    }
  }

  let totalUsedLengthCm = 0;
  for (const b of bins) {
    if (b.bin.maxInkRow > 0) {
      totalUsedLengthCm += b.bin.maxInkRow * CONTOUR_CELL_CM + margin + bottomReserve;
    }
  }

  const effectiveSheetLengthCm = roll.fitToObjects
    ? getPanelHeightCm(placedItems, firstSheetIdx, roll, roll.lengthCm, includeColorBar)
    : roll.lengthCm;

  return {
    placedItems,
    unplacedCount,
    effectiveSheetLengthCm,
    sheetCount: bins.length,
    totalUsedLengthCm,
  };
}

function isBetterOutcome(candidate: PassOutcome, current: PassOutcome): boolean {
  if (candidate.unplacedCount !== current.unplacedCount) {
    return candidate.unplacedCount < current.unplacedCount;
  }
  if (candidate.sheetCount !== current.sheetCount) {
    return candidate.sheetCount < current.sheetCount;
  }
  return candidate.totalUsedLengthCm < current.totalUsedLengthCm - 0.05;
}

function packSingleMasterSheet(
  asset: DesignAsset,
  maxNeeded: number,
  roll: RollConfig,
  usableW: number,
  usableH: number,
  variantCache: Map<string, ContourMask[]>
): Array<{
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
  rotationDeg: RotationDeg;
}> {
  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);
  const capLimit = Math.min(Math.max(0, maxNeeded), 500);
  const placed: Array<{
    xCm: number;
    yCm: number;
    widthCm: number;
    heightCm: number;
    rotationDeg: RotationDeg;
  }> = [];

  if (capLimit === 0) return placed;

  if (roll.packingMode !== 'fast_box') {
    let variants = variantCache.get(asset.id);
    if (!variants) {
      variants = getAssetContourVariants(asset, roll.allowRotation, roll.packingMode);
      variantCache.set(asset.id, variants);
    }
    const bin = new ContourBin(usableW, usableH, gap);
    const fitsAtAll = variants.some((v) => v.wCells <= bin.wCells && v.hCells <= bin.hCells);
    if (!fitsAtAll) return placed;
    for (let i = 0; i < capLimit; i++) {
      const fit = bin.insertBest(variants);
      if (!fit) break;
      placed.push({
        xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
        yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
        widthCm: fit.mask.widthCm,
        heightCm: fit.mask.heightCm,
        rotationDeg: fit.mask.deg,
      });
    }
    return placed;
  }

  const bin = new MaxRectsBin(usableW + gap, usableH + gap);
  const w = Math.max(0.5, asset.widthCm);
  const h = Math.max(0.5, asset.heightCm);
  const boxW = w + gap;
  const boxH = h + gap;
  const fitsWidth = boxW <= usableW + gap && boxH <= usableH + gap;
  const fitsRotated = roll.allowRotation && boxH <= usableW + gap && boxW <= usableH + gap;
  if (!fitsWidth && !fitsRotated) return placed;

  for (let i = 0; i < capLimit; i++) {
    const fit = bin.insert(boxW, boxH, roll.allowRotation);
    if (!fit) break;
    const placedW = fit.rotated ? h : w;
    const placedH = fit.rotated ? w : h;
    placed.push({
      xCm: Number((margin + fit.x).toFixed(2)),
      yCm: Number((margin + fit.y).toFixed(2)),
      widthCm: Number(placedW.toFixed(2)),
      heightCm: Number(placedH.toFixed(2)),
      rotationDeg: fit.rotated ? 90 : 0,
    });
  }
  return placed;
}

function packMixedAssetsQueue(
  mixedAssetsWithQty: Array<{ asset: DesignAsset; qty: number }>,
  roll: RollConfig,
  blockedSheetSet: Set<number>,
  usableW: number,
  maxFixedUsableH: number,
  uidPrefix: string,
  includeColorBar: boolean,
  variantCache: Map<string, ContourMask[]>
): { placedItems: PlacedItem[]; unplacedCount: number } {
  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);

  if (mixedAssetsWithQty.length === 0) {
    return { placedItems: [], unplacedCount: 0 };
  }

  if (roll.packingMode !== 'fast_box') {
    const queue: QueueItem[] = [];
    for (const entry of mixedAssetsWithQty) {
      let variants = variantCache.get(entry.asset.id);
      if (!variants) {
        variants = getAssetContourVariants(entry.asset, roll.allowRotation, roll.packingMode);
        variantCache.set(entry.asset.id, variants);
      }
      const baseVariant = variants[0];
      const fillRatio = baseVariant ? baseVariant.fillRatio : 1;
      const w = Math.max(0.5, entry.asset.widthCm);
      const h = Math.max(0.5, entry.asset.heightCm);
      const inkAreaCm2 = w * h * fillRatio;
      for (let i = 0; i < entry.qty; i++) {
        queue.push({ asset: entry.asset, w, h, inkAreaCm2, fillRatio });
      }
    }
    if (queue.length === 0) return { placedItems: [], unplacedCount: 0 };

    const sorters: Array<(a: QueueItem, b: QueueItem) => number> = [
      (a, b) => {
        const pDiff = compareAssetPriority(a.asset, b.asset);
        if (pDiff !== 0) return pDiff;
        const scoreA = a.w * a.h * (1.35 - a.fillRatio * 0.35);
        const scoreB = b.w * b.h * (1.35 - b.fillRatio * 0.35);
        if (Math.abs(scoreB - scoreA) > 0.25) return scoreB - scoreA;
        return a.asset.id.localeCompare(b.asset.id);
      },
      (a, b) => {
        const pDiff = compareAssetPriority(a.asset, b.asset);
        if (pDiff !== 0) return pDiff;
        const diff = b.inkAreaCm2 - a.inkAreaCm2;
        if (Math.abs(diff) > 0.2) return diff;
        return Math.max(b.w, b.h) - Math.max(a.w, a.h);
      },
    ];
    const distinctCount = new Set(queue.map((q) => q.asset.id)).size;
    const maxPasses = queue.length <= 1 || distinctCount <= 1 ? 1 : 2;
    let best: PassOutcome | null = null;
    for (let p = 0; p < maxPasses; p++) {
      const ordered = [...queue].sort(sorters[p]);
      const outcome = runContourPackingPass(
        ordered,
        variantCache,
        roll,
        [],
        blockedSheetSet,
        usableW,
        maxFixedUsableH,
        `${uidPrefix}_mx${p}`,
        includeColorBar
      );
      if (!best || isBetterOutcome(outcome, best)) {
        best = outcome;
      }
    }
    return {
      placedItems: best ? best.placedItems : [],
      unplacedCount: best ? best.unplacedCount : 0,
    };
  }

  // Fast box mixed packing
  const fastQueue: Array<{ asset: DesignAsset; w: number; h: number }> = [];
  for (const entry of mixedAssetsWithQty) {
    for (let i = 0; i < entry.qty; i++) {
      fastQueue.push({
        asset: entry.asset,
        w: Math.max(0.5, entry.asset.widthCm),
        h: Math.max(0.5, entry.asset.heightCm),
      });
    }
  }
  fastQueue.sort(
    (a, b) =>
      compareAssetPriority(a.asset, b.asset) ||
      b.w * b.h - a.w * a.h ||
      Math.max(b.w, b.h) - Math.max(a.w, a.h)
  );

  const maxUsableW = usableW + gap;
  const maxBoxFixedH = maxFixedUsableH + gap;
  const openSheetSet = new Set<number>();
  const firstSheetIdx = getNextUnlockedSheetIndex(0, blockedSheetSet, openSheetSet);
  openSheetSet.add(firstSheetIdx);
  const bins: Array<{ sheetIndex: number; bin: MaxRectsBin }> = [
    { sheetIndex: firstSheetIdx, bin: new MaxRectsBin(maxUsableW, maxBoxFixedH) },
  ];
  const placedItems: PlacedItem[] = [];
  let unplacedCount = 0;

  for (let i = 0; i < fastQueue.length; i++) {
    const q = fastQueue[i];
    const boxW = q.w + gap;
    const boxH = q.h + gap;
    const fitsWidth = boxW <= maxUsableW && boxH <= maxBoxFixedH;
    const fitsRotated = roll.allowRotation && boxH <= maxUsableW && boxW <= maxBoxFixedH;
    if (!fitsWidth && !fitsRotated) {
      unplacedCount++;
      continue;
    }

    let placed = false;
    for (const entry of bins) {
      const fit = entry.bin.insert(boxW, boxH, roll.allowRotation);
      if (fit) {
        const placedW = fit.rotated ? q.h : q.w;
        const placedH = fit.rotated ? q.w : q.h;
        placedItems.push({
          id: `${uidPrefix}_mx_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: entry.sheetIndex,
          xCm: Number((margin + fit.x).toFixed(2)),
          yCm: Number((margin + fit.y).toFixed(2)),
          widthCm: Number(placedW.toFixed(2)),
          heightCm: Number(placedH.toFixed(2)),
          rotationDeg: fit.rotated ? 90 : 0,
        });
        placed = true;
        break;
      }
    }

    if (!placed) {
      const nextSheetIdx = getNextUnlockedSheetIndex(
        bins[bins.length - 1].sheetIndex + 1,
        blockedSheetSet,
        openSheetSet
      );
      openSheetSet.add(nextSheetIdx);
      const newBin = new MaxRectsBin(maxUsableW, maxBoxFixedH);
      const fit = newBin.insert(boxW, boxH, roll.allowRotation);
      if (fit) {
        bins.push({ sheetIndex: nextSheetIdx, bin: newBin });
        const placedW = fit.rotated ? q.h : q.w;
        const placedH = fit.rotated ? q.w : q.h;
        placedItems.push({
          id: `${uidPrefix}_mx_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: nextSheetIdx,
          xCm: Number((margin + fit.x).toFixed(2)),
          yCm: Number((margin + fit.y).toFixed(2)),
          widthCm: Number(placedW.toFixed(2)),
          heightCm: Number(placedH.toFixed(2)),
          rotationDeg: fit.rotated ? 90 : 0,
        });
      } else {
        unplacedCount++;
      }
    }
  }

  return { placedItems, unplacedCount };
}

function tryBuildRepeatCompressedNesting(params: {
  assets: DesignAsset[];
  neededByAsset: Map<string, number>;
  roll: RollConfig;
  lockedItems: PlacedItem[];
  lockedSet: Set<number>;
  lockedRepeatCounts: Record<number, number>;
  usableW: number;
  maxFixedUsableH: number;
  uidPrefix: string;
  includeColorBar: boolean;
}): NestingResult | null {
  const {
    assets,
    neededByAsset,
    roll,
    lockedItems,
    lockedSet,
    lockedRepeatCounts,
    usableW,
    maxFixedUsableH,
    uidPrefix,
    includeColorBar,
  } = params;

  if (roll.compactRepeatMode === false || roll.autoExtendLength) {
    return null;
  }

  const variantCache = new Map<string, ContourMask[]>();
  const masterCandidates: Array<{
    asset: DesignAsset;
    needed: number;
    template: ReturnType<typeof packSingleMasterSheet>;
    rawRepeats: number;
    remainder: number;
  }> = [];
  const nonMasterItems: Array<{ asset: DesignAsset; qty: number }> = [];

  for (const asset of assets) {
    const needed = neededByAsset.get(asset.id) || 0;
    if (needed <= 0) continue;

    if (needed >= 2) {
      const template = packSingleMasterSheet(
        asset,
        needed,
        roll,
        usableW,
        maxFixedUsableH,
        variantCache
      );
      const cap = template.length;
      if (cap >= 1 && Math.floor(needed / cap) >= 2) {
        const rawRepeats = Math.floor(needed / cap);
        masterCandidates.push({
          asset,
          needed,
          template,
          rawRepeats,
          remainder: needed - rawRepeats * cap,
        });
        continue;
      }
    }

    nonMasterItems.push({ asset, qty: needed });
  }

  if (masterCandidates.length === 0) {
    return null;
  }

  const priorityMasters = masterCandidates
    .filter((c) => c.asset.isPriority)
    .sort(
      (a, b) =>
        compareAssetPriority(a.asset, b.asset) ||
        b.rawRepeats - a.rawRepeats ||
        b.needed - a.needed
    );
  const regularMasters = masterCandidates
    .filter((c) => !c.asset.isPriority)
    .sort((a, b) => b.rawRepeats - a.rawRepeats || b.needed - a.needed);

  const priorityMixed = nonMasterItems.filter((entry) => entry.asset.isPriority);
  const regularMixed = nonMasterItems.filter((entry) => !entry.asset.isPriority);

  const combinedBlockedSet = new Set<number>(lockedSet);
  const repeatCounts: Record<number, number> = { ...lockedRepeatCounts };
  const masterPlaced: PlacedItem[] = [];
  let totalUnplacedCount = 0;

  const packMasterGroup = (
    group: typeof masterCandidates,
    targetMixed: Array<{ asset: DesignAsset; qty: number }>
  ) => {
    const hasMixed = targetMixed.length > 0;
    const anyRemainder = group.some((m) => m.remainder > 0);
    let stoleOne = false;

    for (const cand of group) {
      const shouldYieldOne =
        hasMixed && !anyRemainder && !stoleOne && cand.remainder === 0;
      const alloc = computeMasterRepeatAllocation({
        capacityPerSheet: cand.template.length,
        neededQty: cand.needed,
        hasOtherItems: shouldYieldOne,
      });
      if (shouldYieldOne && alloc.masterRepeats < cand.rawRepeats) {
        stoleOne = true;
      }
      if (alloc.masterRepeats >= 1) {
        const sheetIdx = getNextUnlockedSheetIndex(0, combinedBlockedSet);
        combinedBlockedSet.add(sheetIdx);
        if (alloc.masterRepeats > 1) {
          repeatCounts[sheetIdx] = alloc.masterRepeats;
        }
        cand.template.forEach((slot, slotIdx) => {
          masterPlaced.push({
            id: `${uidPrefix}_rep_${sheetIdx}_${slotIdx}_${cand.asset.id}`,
            assetId: cand.asset.id,
            sheetIndex: sheetIdx,
            xCm: slot.xCm,
            yCm: slot.yCm,
            widthCm: slot.widthCm,
            heightCm: slot.heightCm,
            rotationDeg: slot.rotationDeg,
          });
        });
      }
      if (alloc.mixedQty > 0) {
        targetMixed.push({ asset: cand.asset, qty: alloc.mixedQty });
      }
    }
  };

  // Phase A: Priority repeat masters + priority mixed items occupy the earliest unlocked panels
  const priorityMixedQueue = [...priorityMixed];
  if (priorityMasters.length > 0) {
    packMasterGroup(priorityMasters, priorityMixedQueue);
  }
  const priorityMixedPlaced: PlacedItem[] = [];
  if (priorityMixedQueue.length > 0) {
    const priRes = packMixedAssetsQueue(
      priorityMixedQueue,
      roll,
      combinedBlockedSet,
      usableW,
      maxFixedUsableH,
      `${uidPrefix}_pri`,
      includeColorBar,
      variantCache
    );
    priorityMixedPlaced.push(...priRes.placedItems);
    totalUnplacedCount += priRes.unplacedCount;
    for (const it of priRes.placedItems) {
      combinedBlockedSet.add(it.sheetIndex);
    }
  }

  // Phase B: Regular repeat masters + regular mixed items pack into subsequent unlocked panels
  const regularMixedQueue = [...regularMixed];
  if (regularMasters.length > 0) {
    packMasterGroup(regularMasters, regularMixedQueue);
  }
  const mixedResult = packMixedAssetsQueue(
    regularMixedQueue,
    roll,
    combinedBlockedSet,
    usableW,
    maxFixedUsableH,
    uidPrefix,
    includeColorBar,
    variantCache
  );
  totalUnplacedCount += mixedResult.unplacedCount;

  const allPlaced = [
    ...lockedItems,
    ...masterPlaced,
    ...priorityMixedPlaced,
    ...mixedResult.placedItems,
  ];
  const firstSheet = getNextUnlockedSheetIndex(0, lockedSet);
  const effectiveSheetLengthCm = roll.fitToObjects
    ? getPanelHeightCm(allPlaced, firstSheet, roll, roll.lengthCm, includeColorBar)
    : roll.lengthCm;

  return {
    placedItems: allPlaced,
    unplacedCount: totalUnplacedCount,
    effectiveSheetLengthCm,
    panelRepeatCounts: normalizePanelRepeatCounts(repeatCounts),
  };
}

function bboxesOverlapWithMargin(a: PlacedItem, b: PlacedItem, tol = 0.01): boolean {
  return (
    a.xCm < b.xCm + b.widthCm - tol &&
    a.xCm + a.widthCm > b.xCm + tol &&
    a.yCm < b.yCm + b.heightCm - tol &&
    a.yCm + a.heightCm > b.yCm + tol
  );
}

/**
 * In DTF roll printers, the bottom edge of a panel exits the printer first.
 * After packing Express designs first so they land on the earliest open panels,
 * mirror open panels that contain Express items vertically so Express sits at
 * the bottom of the packed block and comes out first without wasting PET film.
 */
function orientPriorityPanelsBottomFirst(params: {
  placedItems: PlacedItem[];
  assets: DesignAsset[];
  roll: RollConfig;
  lockedSet: Set<number>;
}): PlacedItem[] {
  const { placedItems, assets, roll, lockedSet } = params;
  if (placedItems.length === 0) return placedItems;

  const priorityAssetIds = new Set(
    assets.filter((a) => a.isPriority).map((a) => a.id)
  );
  if (priorityAssetIds.size === 0) return placedItems;

  const margin = Math.max(0, roll.marginCm);
  const itemsBySheet = new Map<number, PlacedItem[]>();
  for (const item of placedItems) {
    if (lockedSet.has(item.sheetIndex)) continue;
    const list = itemsBySheet.get(item.sheetIndex);
    if (list) list.push(item);
    else itemsBySheet.set(item.sheetIndex, [item]);
  }

  const transformedMap = new Map<string, PlacedItem>();

  for (const [, sheetItems] of itemsBySheet) {
    if (sheetItems.length <= 1) continue;
    const hasPriority = sheetItems.some((it) => priorityAssetIds.has(it.assetId));
    if (!hasPriority) continue;

    let maxBottom = margin;
    let maxRight = margin;
    for (const it of sheetItems) {
      maxBottom = Math.max(maxBottom, it.yCm + it.heightCm);
      maxRight = Math.max(maxRight, it.xCm + it.widthCm);
    }

    const useFull180Flip =
      roll.packingMode !== 'fast_box' && Boolean(roll.allowRotation);

    if (useFull180Flip) {
      for (const it of sheetItems) {
        const nextX = Number((margin + (maxRight - (it.xCm + it.widthCm))).toFixed(2));
        const nextY = Number((margin + (maxBottom - (it.yCm + it.heightCm))).toFixed(2));
        const nextRot = (((it.rotationDeg || 0) + 180) % 360 + 360) % 360;
        transformedMap.set(it.id, {
          ...it,
          xCm: Math.max(margin, nextX),
          yCm: Math.max(margin, nextY),
          rotationDeg: nextRot,
        });
      }
      continue;
    }

    const yFlipped = sheetItems.map((it) => {
      const nextY = Number((margin + (maxBottom - (it.yCm + it.heightCm))).toFixed(2));
      return {
        ...it,
        yCm: Math.max(margin, nextY),
      };
    });

    let hasBboxCollision = false;
    if (roll.packingMode !== 'fast_box') {
      outer: for (let i = 0; i < yFlipped.length; i++) {
        for (let j = i + 1; j < yFlipped.length; j++) {
          if (bboxesOverlapWithMargin(yFlipped[i], yFlipped[j])) {
            hasBboxCollision = true;
            break outer;
          }
        }
      }
    }

    if (!hasBboxCollision) {
      for (const it of yFlipped) {
        transformedMap.set(it.id, it);
      }
    } else {
      const assetMap = new Map(assets.map((a) => [a.id, a]));
      const counts = new Map<string, number>();
      for (const it of sheetItems) {
        counts.set(it.assetId, (counts.get(it.assetId) || 0) + 1);
      }
      const usableW = Math.max(0.5, roll.widthCm - margin * 2);
      const maxFixedH = Math.max(0.25, maxBottom - margin);
      const fallbackQueue: Array<{ asset: DesignAsset; w: number; h: number }> = [];
      for (const [assetId, qty] of counts) {
        const asset = assetMap.get(assetId);
        if (!asset) continue;
        for (let i = 0; i < qty; i++) {
          fallbackQueue.push({
            asset,
            w: Math.max(0.5, asset.widthCm),
            h: Math.max(0.5, asset.heightCm),
          });
        }
      }
      fallbackQueue.sort(
        (a, b) =>
          compareAssetPriority(a.asset, b.asset) ||
          b.w * b.h - a.w * a.h
      );
      const gap = Math.max(0, roll.gapCm);
      const bin = new MaxRectsBin(usableW + gap, maxFixedH + gap + 50);
      const repacked: PlacedItem[] = [];
      let repackedMaxBottom = margin;
      let allFit = true;
      for (let i = 0; i < fallbackQueue.length; i++) {
        const q = fallbackQueue[i];
        const fit = bin.insert(q.w + gap, q.h + gap, false);
        if (!fit) {
          allFit = false;
          break;
        }
        const yCm = Number((margin + fit.y).toFixed(2));
        repackedMaxBottom = Math.max(repackedMaxBottom, yCm + q.h);
        repacked.push({
          ...sheetItems[i],
          assetId: q.asset.id,
          xCm: Number((margin + fit.x).toFixed(2)),
          yCm,
          widthCm: Number(q.w.toFixed(2)),
          heightCm: Number(q.h.toFixed(2)),
          rotationDeg: 0,
        });
      }
      if (allFit && repacked.length === sheetItems.length) {
        for (const it of repacked) {
          const nextY = Number((margin + (repackedMaxBottom - (it.yCm + it.heightCm))).toFixed(2));
          transformedMap.set(it.id, { ...it, yCm: Math.max(margin, nextY) });
        }
      }
    }
  }

  if (transformedMap.size === 0) return placedItems;
  return placedItems.map((it) => transformedMap.get(it.id) ?? it);
}

/**
 * Full re-pack of all UNLOCKED panels while keeping every item on locked panels frozen.
 */
export function runAutoNesting(
  assets: DesignAsset[],
  roll: RollConfig,
  existingPlaced: PlacedItem[] = [],
  lockedSheetIndices: number[] = [],
  includeColorBar: boolean = false,
  existingRepeatCounts: Record<number, number> = {}
): NestingResult {
  const lockedSet = new Set(lockedSheetIndices);
  const lockedItems = existingPlaced.filter((it) => lockedSet.has(it.sheetIndex));
  const lockedRepeatCounts: Record<number, number> = {};
  for (const s of lockedSet) {
    const rep = getSheetRepeatCount(existingRepeatCounts, s);
    if (rep > 1) lockedRepeatCounts[s] = rep;
  }

  const lockedCountByAsset = new Map<string, number>();
  for (const it of lockedItems) {
    const rep = getSheetRepeatCount(existingRepeatCounts, it.sheetIndex);
    lockedCountByAsset.set(it.assetId, (lockedCountByAsset.get(it.assetId) || 0) + rep);
  }

  const margin = Math.max(0, roll.marginCm);
  const bottomReserve = getBottomReserveCm(margin, includeColorBar);
  const gap = Math.max(0, roll.gapCm);
  const usableW = Math.max(0.5, roll.widthCm - margin * 2);
  const maxFixedUsableH = Math.max(0.25, roll.lengthCm - margin - bottomReserve);

  if (assets.length === 0) {
    return {
      placedItems: lockedItems,
      unplacedCount: 0,
      effectiveSheetLengthCm: roll.lengthCm,
      panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
    };
  }

  const uidPrefix = `item_${Date.now().toString(36)}`;

  const neededByAsset = new Map<string, number>();
  for (const asset of assets) {
    const lockedCount = lockedCountByAsset.get(asset.id) || 0;
    neededByAsset.set(asset.id, Math.max(0, Math.round(asset.quantity) - lockedCount));
  }

  const repeatCompressed = tryBuildRepeatCompressedNesting({
    assets,
    neededByAsset,
    roll,
    lockedItems,
    lockedSet,
    lockedRepeatCounts,
    usableW,
    maxFixedUsableH,
    uidPrefix,
    includeColorBar,
  });
  if (repeatCompressed) {
    return {
      ...repeatCompressed,
      placedItems: orientPriorityPanelsBottomFirst({
        placedItems: repeatCompressed.placedItems,
        assets,
        roll,
        lockedSet,
      }),
    };
  }

  // Use True-Shape Bitset Contour / ProNest Packing when packingMode !== 'fast_box'
  if (roll.packingMode !== 'fast_box') {
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const variantCache = new Map<string, ContourMask[]>();
    for (const asset of assets) {
      variantCache.set(
        asset.id,
        getAssetContourVariants(asset, roll.allowRotation, roll.packingMode)
      );
    }

    const queue: QueueItem[] = [];
    for (const asset of assets) {
      const lockedCount = lockedCountByAsset.get(asset.id) || 0;
      const count = Math.max(0, Math.round(asset.quantity) - lockedCount);
      const baseVariant = variantCache.get(asset.id)?.[0];
      const fillRatio = baseVariant ? baseVariant.fillRatio : 1;
      const w = Math.max(0.5, asset.widthCm);
      const h = Math.max(0.5, asset.heightCm);
      const inkAreaCm2 = w * h * fillRatio;

      for (let i = 0; i < count; i++) {
        queue.push({ asset, w, h, inkAreaCm2, fillRatio });
      }
    }

    if (queue.length === 0) {
      return {
        placedItems: lockedItems,
        unplacedCount: 0,
        effectiveSheetLengthCm: roll.lengthCm,
        panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
      };
    }

    // Build multiple ProNest ordering strategies (hollow/frames first, grouped identicals, etc.)
    const sorters: Array<(a: QueueItem, b: QueueItem) => number> = [
      // Strategy 1: Express priority first, then hollow-aware bounding area descending
      (a, b) => {
        const pDiff = compareAssetPriority(a.asset, b.asset);
        if (pDiff !== 0) return pDiff;
        const scoreA = a.w * a.h * (1.35 - a.fillRatio * 0.35);
        const scoreB = b.w * b.h * (1.35 - b.fillRatio * 0.35);
        if (Math.abs(scoreB - scoreA) > 0.25) return scoreB - scoreA;
        return a.asset.id.localeCompare(b.asset.id);
      },
      // Strategy 2: Express priority first, then actual ink area descending + longest side
      (a, b) => {
        const pDiff = compareAssetPriority(a.asset, b.asset);
        if (pDiff !== 0) return pDiff;
        const diff = b.inkAreaCm2 - a.inkAreaCm2;
        if (Math.abs(diff) > 0.2) return diff;
        return Math.max(b.w, b.h) - Math.max(a.w, a.h);
      },
      // Strategy 3: Express priority first, then max dimension descending
      (a, b) => {
        const pDiff = compareAssetPriority(a.asset, b.asset);
        if (pDiff !== 0) return pDiff;
        const maxDiff = Math.max(b.w, b.h) - Math.max(a.w, a.h);
        if (Math.abs(maxDiff) > 0.2) return maxDiff;
        return b.w * b.h - a.w * a.h;
      },
      // Strategy 4: Express priority first, then perimeter descending
      (a, b) => {
        const pDiff = compareAssetPriority(a.asset, b.asset);
        if (pDiff !== 0) return pDiff;
        const perimDiff = (b.w + b.h) - (a.w + a.h);
        if (Math.abs(perimDiff) > 0.2) return perimDiff;
        return b.inkAreaCm2 - a.inkAreaCm2;
      },
    ];

    let bestOutcome: PassOutcome | null = null;
    const distinctAssets = new Set(queue.map((q) => q.asset.id)).size;
    const maxPasses =
      queue.length <= 1 || distinctAssets <= 1
        ? 1
        : queue.length <= 160
          ? sorters.length
          : 2;

    for (let p = 0; p < maxPasses; p++) {
      if (p > 0) {
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
        if (elapsed > 420) break;
      }
      const ordered = [...queue].sort(sorters[p]);
      const outcome = runContourPackingPass(
        ordered,
        variantCache,
        roll,
        lockedItems,
        lockedSet,
        usableW,
        maxFixedUsableH,
        `${uidPrefix}_p${p}`,
        includeColorBar
      );
      if (!bestOutcome || isBetterOutcome(outcome, bestOutcome)) {
        bestOutcome = outcome;
      }
    }

    return {
      placedItems: orientPriorityPanelsBottomFirst({
        placedItems: bestOutcome!.placedItems,
        assets,
        roll,
        lockedSet,
      }),
      unplacedCount: bestOutcome!.unplacedCount,
      effectiveSheetLengthCm: bestOutcome!.effectiveSheetLengthCm,
      panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
    };
  }

  // Fast Bounding-Box MaxRects mode
  const fastQueue: Array<{ asset: DesignAsset; w: number; h: number }> = [];
  for (const asset of assets) {
    const lockedCount = lockedCountByAsset.get(asset.id) || 0;
    const count = Math.max(0, Math.round(asset.quantity) - lockedCount);
    for (let i = 0; i < count; i++) {
      fastQueue.push({
        asset,
        w: Math.max(0.5, asset.widthCm),
        h: Math.max(0.5, asset.heightCm),
      });
    }
  }

  fastQueue.sort((a, b) => {
    const pDiff = compareAssetPriority(a.asset, b.asset);
    if (pDiff !== 0) return pDiff;
    const areaDiff = b.w * b.h - a.w * a.h;
    if (Math.abs(areaDiff) > 0.1) return areaDiff;
    return Math.max(b.w, b.h) - Math.max(a.w, a.h);
  });

  if (fastQueue.length === 0) {
    return {
      placedItems: lockedItems,
      unplacedCount: 0,
      effectiveSheetLengthCm: roll.lengthCm,
      panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
    };
  }

  const maxUsableW = usableW + gap;
  const maxBoxFixedH = maxFixedUsableH + gap;

  if (roll.autoExtendLength) {
    const maxRollH = Math.max(0.25, 500 - margin - bottomReserve) + gap;
    const openSheetSet = new Set<number>();
    const firstSheetIdx = getNextUnlockedSheetIndex(0, lockedSet, openSheetSet);
    openSheetSet.add(firstSheetIdx);
    const bins: Array<{ sheetIndex: number; bin: MaxRectsBin; maxBottomCm: number }> = [
      { sheetIndex: firstSheetIdx, bin: new MaxRectsBin(maxUsableW, maxRollH), maxBottomCm: margin },
    ];
    const placedItems: PlacedItem[] = [...lockedItems];
    let unplacedCount = 0;

    for (let i = 0; i < fastQueue.length; i++) {
      const q = fastQueue[i];
      const boxW = q.w + gap;
      const boxH = q.h + gap;
      const fitsWidth = boxW <= maxUsableW && boxH <= maxRollH;
      const fitsRotated = roll.allowRotation && boxH <= maxUsableW && boxW <= maxRollH;
      if (!fitsWidth && !fitsRotated) {
        unplacedCount++;
        continue;
      }

      let placed = false;
      for (const entry of bins) {
        const fit = entry.bin.insert(boxW, boxH, roll.allowRotation);
        if (fit) {
          const placedW = fit.rotated ? q.h : q.w;
          const placedH = fit.rotated ? q.w : q.h;
          const xCm = Number((margin + fit.x).toFixed(2));
          const yCm = Number((margin + fit.y).toFixed(2));
          entry.maxBottomCm = Math.max(entry.maxBottomCm, yCm + placedH + bottomReserve);

          placedItems.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: entry.sheetIndex,
            xCm,
            yCm,
            widthCm: Number(placedW.toFixed(2)),
            heightCm: Number(placedH.toFixed(2)),
            rotationDeg: fit.rotated ? 90 : 0,
          });
          placed = true;
          break;
        }
      }

      if (!placed) {
        const nextSheetIdx = getNextUnlockedSheetIndex(
          bins[bins.length - 1].sheetIndex + 1,
          lockedSet,
          openSheetSet
        );
        openSheetSet.add(nextSheetIdx);
        const newBin = new MaxRectsBin(maxUsableW, maxRollH);
        const fit = newBin.insert(boxW, boxH, roll.allowRotation);
        if (fit) {
          const placedW = fit.rotated ? q.h : q.w;
          const placedH = fit.rotated ? q.w : q.h;
          const xCm = Number((margin + fit.x).toFixed(2));
          const yCm = Number((margin + fit.y).toFixed(2));
          bins.push({
            sheetIndex: nextSheetIdx,
            bin: newBin,
            maxBottomCm: yCm + placedH + bottomReserve,
          });
          placedItems.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: nextSheetIdx,
            xCm,
            yCm,
            widthCm: Number(placedW.toFixed(2)),
            heightCm: Number(placedH.toFixed(2)),
            rotationDeg: fit.rotated ? 90 : 0,
          });
        } else {
          unplacedCount++;
        }
      }
    }

    const overallMaxBottom = bins.reduce((m, b) => Math.max(m, b.maxBottomCm), margin);
    return {
      placedItems: orientPriorityPanelsBottomFirst({
        placedItems,
        assets,
        roll,
        lockedSet,
      }),
      unplacedCount,
      effectiveSheetLengthCm: Math.max(roll.lengthCm, Math.ceil(overallMaxBottom)),
      panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
    };
  }

  const openSheetSet = new Set<number>();
  const firstSheetIdx = getNextUnlockedSheetIndex(0, lockedSet, openSheetSet);
  openSheetSet.add(firstSheetIdx);
  const bins: Array<{ sheetIndex: number; bin: MaxRectsBin }> = [
    { sheetIndex: firstSheetIdx, bin: new MaxRectsBin(maxUsableW, maxBoxFixedH) },
  ];
  const placedItems: PlacedItem[] = [...lockedItems];
  let unplacedCount = 0;

  for (let i = 0; i < fastQueue.length; i++) {
    const q = fastQueue[i];
    const boxW = q.w + gap;
    const boxH = q.h + gap;

    const fitsWidth = boxW <= maxUsableW && boxH <= maxBoxFixedH;
    const fitsRotated = roll.allowRotation && boxH <= maxUsableW && boxW <= maxBoxFixedH;
    if (!fitsWidth && !fitsRotated) {
      unplacedCount++;
      continue;
    }

    let placed = false;
    for (const entry of bins) {
      const fit = entry.bin.insert(boxW, boxH, roll.allowRotation);
      if (fit) {
        const placedW = fit.rotated ? q.h : q.w;
        const placedH = fit.rotated ? q.w : q.h;
        placedItems.push({
          id: `${uidPrefix}_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: entry.sheetIndex,
          xCm: Number((margin + fit.x).toFixed(2)),
          yCm: Number((margin + fit.y).toFixed(2)),
          widthCm: Number(placedW.toFixed(2)),
          heightCm: Number(placedH.toFixed(2)),
          rotationDeg: fit.rotated ? 90 : 0,
        });
        placed = true;
        break;
      }
    }

    if (!placed) {
      const nextSheetIdx = getNextUnlockedSheetIndex(
        bins[bins.length - 1].sheetIndex + 1,
        lockedSet,
        openSheetSet
      );
      openSheetSet.add(nextSheetIdx);
      const newBin = new MaxRectsBin(maxUsableW, maxBoxFixedH);
      const fit = newBin.insert(boxW, boxH, roll.allowRotation);
      if (fit) {
        bins.push({ sheetIndex: nextSheetIdx, bin: newBin });
        const placedW = fit.rotated ? q.h : q.w;
        const placedH = fit.rotated ? q.w : q.h;
        placedItems.push({
          id: `${uidPrefix}_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: nextSheetIdx,
          xCm: Number((margin + fit.x).toFixed(2)),
          yCm: Number((margin + fit.y).toFixed(2)),
          widthCm: Number(placedW.toFixed(2)),
          heightCm: Number(placedH.toFixed(2)),
          rotationDeg: fit.rotated ? 90 : 0,
        });
      } else {
        unplacedCount++;
      }
    }
  }

  const orientedPlaced = orientPriorityPanelsBottomFirst({
    placedItems,
    assets,
    roll,
    lockedSet,
  });

  return {
    placedItems: orientedPlaced,
    unplacedCount,
    effectiveSheetLengthCm: roll.fitToObjects
      ? getPanelHeightCm(orientedPlaced, firstSheetIdx, roll, roll.lengthCm, includeColorBar)
      : roll.lengthCm,
    panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
  };
}

/**
 * Incremental Append Nesting:
 * Keeps ALL items on locked panels AND valid existing items on open panels in place.
 * Only packs newly added designs / extra quantities into open panels' remaining space
 * or spills cleanly into new unlocked panels.
 */
export function reconcileIncrementalNesting(
  assets: DesignAsset[],
  existingPlaced: PlacedItem[],
  lockedSheetIndices: number[],
  roll: RollConfig,
  includeColorBar: boolean = false,
  existingRepeatCounts: Record<number, number> = {},
  panelDimensionsCm: PanelDimensionsMap = {}
): IncrementalNestingResult {
  const lockedSet = new Set(lockedSheetIndices);
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const lockedItems = existingPlaced.filter((it) => lockedSet.has(it.sheetIndex));
  const lockedRepeatCounts: Record<number, number> = {};
  for (const s of lockedSet) {
    const rep = getSheetRepeatCount(existingRepeatCounts, s);
    if (rep > 1) lockedRepeatCounts[s] = rep;
  }

  const isAutoExtend = Boolean(roll.autoExtendLength);

  const getOpenSheetBounds = (sheetIdx: number) => {
    const sheetW = getPanelWidthCm(sheetIdx, roll, panelDimensionsCm);
    const override = panelDimensionsCm[sheetIdx];
    const sheetH = isAutoExtend
      ? 500
      : override && override.lengthCm > 0
        ? override.lengthCm
        : roll.lengthCm;
    return { widthCm: sheetW, heightCm: sheetH };
  };

  const openCandidates = existingPlaced.filter((it) => {
    if (lockedSet.has(it.sheetIndex)) return false;
    const asset = assetMap.get(it.assetId);
    if (!asset) return false;
    if (!itemMatchesAssetSize(it, asset)) return false;
    const bounds = getOpenSheetBounds(it.sheetIndex);
    if (it.xCm + it.widthCm > bounds.widthCm + 0.08) return false;
    if (it.yCm + it.heightCm > bounds.heightCm + 0.08) return false;
    return true;
  });

  const lockedCountByAsset = new Map<string, number>();
  for (const it of lockedItems) {
    const rep = getSheetRepeatCount(existingRepeatCounts, it.sheetIndex);
    lockedCountByAsset.set(it.assetId, (lockedCountByAsset.get(it.assetId) || 0) + rep);
  }

  const margin = Math.max(0, roll.marginCm);
  const bottomReserve = getBottomReserveCm(margin, includeColorBar);
  const gap = Math.max(0, roll.gapCm);
  const usableW = Math.max(0.5, roll.widthCm - margin * 2);
  const usableH = Math.max(0.25, (isAutoExtend ? 500 : roll.lengthCm) - margin - bottomReserve);

  const hasUnlockedRepeats = openCandidates.some(
    (it) => getSheetRepeatCount(existingRepeatCounts, it.sheetIndex) > 1
  );

  if (roll.compactRepeatMode !== false && !isAutoExtend) {
    const neededByAsset = new Map<string, number>();
    let shouldCheckRepeatMode = hasUnlockedRepeats;
    for (const asset of assets) {
      const targetQty = Math.max(0, Math.round(asset.quantity));
      const lockedQty = lockedCountByAsset.get(asset.id) || 0;
      const needed = Math.max(0, targetQty - lockedQty);
      neededByAsset.set(asset.id, needed);
      if (
        !shouldCheckRepeatMode &&
        needed >= 2 &&
        (needed * Math.max(0.25, asset.widthCm * asset.heightCm) >= usableW * usableH * 0.25 ||
          needed >= 8)
      ) {
        shouldCheckRepeatMode = true;
      }
    }

    if (shouldCheckRepeatMode) {
      const repeatResult = tryBuildRepeatCompressedNesting({
        assets,
        neededByAsset,
        roll,
        lockedItems,
        lockedSet,
        lockedRepeatCounts,
        usableW,
        maxFixedUsableH: usableH,
        uidPrefix: `inc_${Date.now().toString(36)}`,
        includeColorBar,
      });

      if (repeatResult) {
        const landedSheets = Array.from(
          new Set(
            repeatResult.placedItems
              .filter((it) => !lockedSet.has(it.sheetIndex))
              .map((it) => it.sheetIndex)
          )
        ).sort((a, b) => a - b);
        return {
          ...repeatResult,
          addedCount: repeatResult.placedItems.length - lockedItems.length,
          landedSheetIndices: landedSheets,
        };
      }

      // Previously had unlocked repeat sheets, now dropped below 2 repeats: do a clean re-pack
      if (hasUnlockedRepeats) {
        const fallback = runAutoNesting(
          assets,
          roll,
          lockedItems,
          lockedSheetIndices,
          includeColorBar,
          lockedRepeatCounts
        );
        const landedSheets = Array.from(
          new Set(
            fallback.placedItems
              .filter((it) => !lockedSet.has(it.sheetIndex))
              .map((it) => it.sheetIndex)
          )
        ).sort((a, b) => a - b);
        return {
          ...fallback,
          addedCount: fallback.placedItems.length - lockedItems.length,
          landedSheetIndices: landedSheets,
        };
      }
    }
  }

  const openByAsset = new Map<string, PlacedItem[]>();
  for (const it of openCandidates) {
    const arr = openByAsset.get(it.assetId) || [];
    arr.push(it);
    openByAsset.set(it.assetId, arr);
  }

  const keptOpenItems: PlacedItem[] = [];
  const newQueue: Array<{ asset: DesignAsset; w: number; h: number }> = [];

  for (const asset of assets) {
    const targetQty = Math.max(0, Math.round(asset.quantity));
    const lockedQty = lockedCountByAsset.get(asset.id) || 0;
    const allowedOpen = Math.max(0, targetQty - lockedQty);

    const existingOpen = (openByAsset.get(asset.id) || []).sort(
      (a, b) => a.sheetIndex - b.sheetIndex || a.yCm - b.yCm || a.xCm - b.xCm
    );
    const kept = existingOpen.slice(0, allowedOpen);
    keptOpenItems.push(...kept);

    const missing = allowedOpen - kept.length;
    for (let i = 0; i < missing; i++) {
      newQueue.push({
        asset,
        w: Math.max(0.5, asset.widthCm),
        h: Math.max(0.5, asset.heightCm),
      });
    }
  }

  const basePlaced = [...lockedItems, ...keptOpenItems];

  const computeEffectiveLen = (items: PlacedItem[]): number => {
    if (!roll.fitToObjects && !roll.autoExtendLength) return roll.lengthCm;
    if (roll.fitToObjects) {
      const firstOpen = getNextUnlockedSheetIndex(0, lockedSet);
      return getPanelHeightCm(
        items,
        firstOpen,
        roll,
        roll.lengthCm,
        includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
    }
    let maxB = 0;
    for (const it of items) {
      if (!lockedSet.has(it.sheetIndex)) {
        maxB = Math.max(maxB, it.yCm + it.heightCm + bottomReserve);
      }
    }
    return Math.max(roll.lengthCm, Math.ceil(Math.max(bottomReserve, maxB)));
  };

  if (newQueue.length === 0) {
    return {
      placedItems: basePlaced,
      unplacedCount: 0,
      effectiveSheetLengthCm: computeEffectiveLen(basePlaced),
      addedCount: 0,
      landedSheetIndices: [],
      panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
    };
  }

  newQueue.sort((a, b) => {
    const pDiff = compareAssetPriority(a.asset, b.asset);
    if (pDiff !== 0) return pDiff;
    const areaDiff = b.w * b.h - a.w * a.h;
    if (Math.abs(areaDiff) > 0.1) return areaDiff;
    return Math.max(b.w, b.h) - Math.max(a.w, a.h);
  });

  const openSheetIndices = Array.from(
    new Set(keptOpenItems.map((it) => it.sheetIndex))
  ).sort((a, b) => a - b);

  const openSheetSet = new Set(openSheetIndices);
  const maxLockedIdx =
    lockedSheetIndices.length > 0 ? Math.max(...lockedSheetIndices) : -1;

  if (openSheetIndices.length === 0) {
    const firstOpen = getNextUnlockedSheetIndex(maxLockedIdx + 1, lockedSet, openSheetSet);
    openSheetIndices.push(firstOpen);
    openSheetSet.add(firstOpen);
  }

  const uidPrefix = `inc_${Date.now().toString(36)}`;
  const newlyPlaced: PlacedItem[] = [];
  const landedSet = new Set<number>();
  let unplacedCount = 0;

  if (roll.packingMode !== 'fast_box') {
    const prepopCache = new Map<string, ContourMask[]>();
    const insertCache = new Map<string, ContourMask[]>();
    for (const asset of assets) {
      insertCache.set(
        asset.id,
        getAssetContourVariants(asset, roll.allowRotation, roll.packingMode)
      );
    }

    const bins: Array<{ sheetIndex: number; bin: ContourBin }> = openSheetIndices.map(
      (sheetIndex) => {
        const bounds = getOpenSheetBounds(sheetIndex);
        const binUsableW = Math.max(0.5, bounds.widthCm - margin * 2);
        const binUsableH = Math.max(0.25, bounds.heightCm - margin - bottomReserve);
        return {
          sheetIndex,
          bin: createPrepopulatedContourBin(
            keptOpenItems.filter((it) => it.sheetIndex === sheetIndex),
            assetMap,
            prepopCache,
            roll,
            binUsableW,
            binUsableH
          ),
        };
      }
    );

    const defaultWCells = Math.max(1, Math.floor(usableW / CONTOUR_CELL_CM));
    const defaultHCells = Math.max(1, Math.floor(usableH / CONTOUR_CELL_CM));

    for (let i = 0; i < newQueue.length; i++) {
      const q = newQueue[i];
      const variants = insertCache.get(q.asset.id) || [];
      const fitsNewSheet = variants.some(
        (v) => v.wCells <= defaultWCells && v.hCells <= defaultHCells
      );
      const fitsExistingBin = bins.some((entry) =>
        variants.some(
          (v) => v.wCells <= entry.bin.wCells && v.hCells <= entry.bin.hCells
        )
      );
      if (!fitsNewSheet && !fitsExistingBin) {
        unplacedCount++;
        continue;
      }

      let placed = false;
      for (const entry of bins) {
        const fit = entry.bin.insertBest(variants);
        if (fit) {
          newlyPlaced.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: entry.sheetIndex,
            xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
            yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
            widthCm: fit.mask.widthCm,
            heightCm: fit.mask.heightCm,
            rotationDeg: fit.mask.deg,
          });
          landedSet.add(entry.sheetIndex);
          placed = true;
          break;
        }
      }

      if (!placed) {
        const lastIdx = bins[bins.length - 1].sheetIndex;
        const nextIdx = getNextUnlockedSheetIndex(
          Math.max(lastIdx + 1, maxLockedIdx + 1),
          lockedSet,
          openSheetSet
        );
        openSheetSet.add(nextIdx);
        const nextBounds = getOpenSheetBounds(nextIdx);
        const nextUsableW = Math.max(0.5, nextBounds.widthCm - margin * 2);
        const nextUsableH = Math.max(0.25, nextBounds.heightCm - margin - bottomReserve);
        const newBin = new ContourBin(nextUsableW, nextUsableH, gap);
        const fit = newBin.insertBest(variants);
        if (fit) {
          bins.push({ sheetIndex: nextIdx, bin: newBin });
          newlyPlaced.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: nextIdx,
            xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
            yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
            widthCm: fit.mask.widthCm,
            heightCm: fit.mask.heightCm,
            rotationDeg: fit.mask.deg,
          });
          landedSet.add(nextIdx);
        } else {
          unplacedCount++;
        }
      }
    }
  } else {
    const maxUsableW = usableW + gap;
    const maxUsableH = usableH + gap;

    const bins: Array<{ sheetIndex: number; bin: MaxRectsBin }> = openSheetIndices.map(
      (sheetIndex) => {
        const bounds = getOpenSheetBounds(sheetIndex);
        const binUsableW = Math.max(0.5, bounds.widthCm - margin * 2);
        const binUsableH = Math.max(0.25, bounds.heightCm - margin - bottomReserve);
        return {
          sheetIndex,
          bin: createPrepopulatedMaxRectsBin(
            keptOpenItems.filter((it) => it.sheetIndex === sheetIndex),
            roll,
            binUsableW,
            binUsableH
          ),
        };
      }
    );

    for (let i = 0; i < newQueue.length; i++) {
      const q = newQueue[i];
      const boxW = q.w + gap;
      const boxH = q.h + gap;
      const fitsWidth = boxW <= maxUsableW && boxH <= maxUsableH;
      const fitsRot = roll.allowRotation && boxH <= maxUsableW && boxW <= maxUsableH;
      const fitsAnyExisting = bins.some(
        (entry) =>
          (boxW <= entry.bin.width && boxH <= entry.bin.height) ||
          (roll.allowRotation && boxH <= entry.bin.width && boxW <= entry.bin.height)
      );
      if (!fitsWidth && !fitsRot && !fitsAnyExisting) {
        unplacedCount++;
        continue;
      }

      let placed = false;
      for (const entry of bins) {
        const fit = entry.bin.insert(boxW, boxH, roll.allowRotation);
        if (fit) {
          const placedW = fit.rotated ? q.h : q.w;
          const placedH = fit.rotated ? q.w : q.h;
          newlyPlaced.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: entry.sheetIndex,
            xCm: Number((margin + fit.x).toFixed(2)),
            yCm: Number((margin + fit.y).toFixed(2)),
            widthCm: Number(placedW.toFixed(2)),
            heightCm: Number(placedH.toFixed(2)),
            rotationDeg: fit.rotated ? 90 : 0,
          });
          landedSet.add(entry.sheetIndex);
          placed = true;
          break;
        }
      }

      if (!placed) {
        const lastIdx = bins[bins.length - 1].sheetIndex;
        const nextIdx = getNextUnlockedSheetIndex(
          Math.max(lastIdx + 1, maxLockedIdx + 1),
          lockedSet,
          openSheetSet
        );
        openSheetSet.add(nextIdx);
        const nextBounds = getOpenSheetBounds(nextIdx);
        const nextMaxW = Math.max(0.5, nextBounds.widthCm - margin * 2) + gap;
        const nextMaxH = Math.max(0.25, nextBounds.heightCm - margin - bottomReserve) + gap;
        const newBin = new MaxRectsBin(nextMaxW, nextMaxH);
        const fit = newBin.insert(boxW, boxH, roll.allowRotation);
        if (fit) {
          bins.push({ sheetIndex: nextIdx, bin: newBin });
          const placedW = fit.rotated ? q.h : q.w;
          const placedH = fit.rotated ? q.w : q.h;
          newlyPlaced.push({
            id: `${uidPrefix}_${i}_${q.asset.id}`,
            assetId: q.asset.id,
            sheetIndex: nextIdx,
            xCm: Number((margin + fit.x).toFixed(2)),
            yCm: Number((margin + fit.y).toFixed(2)),
            widthCm: Number(placedW.toFixed(2)),
            heightCm: Number(placedH.toFixed(2)),
            rotationDeg: fit.rotated ? 90 : 0,
          });
          landedSet.add(nextIdx);
        } else {
          unplacedCount++;
        }
      }
    }
  }

  const allPlaced = [...basePlaced, ...newlyPlaced];
  return {
    placedItems: allPlaced,
    unplacedCount,
    effectiveSheetLengthCm: computeEffectiveLen(allPlaced),
    addedCount: newlyPlaced.length,
    landedSheetIndices: Array.from(landedSet).sort((a, b) => a - b),
    panelRepeatCounts: normalizePanelRepeatCounts(lockedRepeatCounts),
  };
}

/**
 * Smart Fill: packs extra copies of the smallest design (or chosen asset)
 * into leftover free pockets and interior cavities on the target panel.
 */
export function smartFillRemainingSpace(
  existingItems: PlacedItem[],
  assets: DesignAsset[],
  roll: RollConfig,
  sheetIndex: number,
  sheetHeightCm: number,
  preferredAssetId?: string | null,
  includeColorBar: boolean = false
): PlacedItem[] {
  if (assets.length === 0) return existingItems;
  const candidate =
    (preferredAssetId ? assets.find((a) => a.id === preferredAssetId) : null) ||
    [...assets].sort((a, b) => a.widthCm * a.heightCm - b.widthCm * b.heightCm)[0];

  if (!candidate) return existingItems;

  const margin = Math.max(0, roll.marginCm);
  const bottomReserve = getBottomReserveCm(margin, includeColorBar);
  const gap = Math.max(0, roll.gapCm);
  const usableW = Math.max(0.5, roll.widthCm - margin * 2);
  const usableH = Math.max(0.25, sheetHeightCm - margin - bottomReserve);

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const sheetItems = existingItems.filter((it) => it.sheetIndex === sheetIndex);
  const added: PlacedItem[] = [];

  if (roll.packingMode !== 'fast_box') {
    const prepopCache = new Map<string, ContourMask[]>();
    const bin = createPrepopulatedContourBin(
      sheetItems,
      assetMap,
      prepopCache,
      roll,
      usableW,
      usableH
    );

    const candVariants = getAssetContourVariants(
      candidate,
      roll.allowRotation,
      roll.packingMode
    );
    for (let guard = 0; guard < 150; guard++) {
      const fit = bin.insertBest(candVariants);
      if (!fit) break;
      added.push({
        id: `fill_${Date.now().toString(36)}_${guard}`,
        assetId: candidate.id,
        sheetIndex,
        xCm: Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2)),
        yCm: Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2)),
        widthCm: fit.mask.widthCm,
        heightCm: fit.mask.heightCm,
        rotationDeg: fit.mask.deg,
      });
    }
    return [...existingItems, ...added];
  }

  const bin = createPrepopulatedMaxRectsBin(sheetItems, roll, usableW, usableH);

  const boxW = candidate.widthCm + gap;
  const boxH = candidate.heightCm + gap;
  for (let guard = 0; guard < 150; guard++) {
    const fit = bin.insert(boxW, boxH, roll.allowRotation);
    if (!fit) break;
    const placedW = fit.rotated ? candidate.heightCm : candidate.widthCm;
    const placedH = fit.rotated ? candidate.widthCm : candidate.heightCm;
    added.push({
      id: `fill_${Date.now().toString(36)}_${guard}`,
      assetId: candidate.id,
      sheetIndex,
      xCm: Number((margin + fit.x).toFixed(2)),
      yCm: Number((margin + fit.y).toFixed(2)),
      widthCm: Number(placedW.toFixed(2)),
      heightCm: Number(placedH.toFixed(2)),
      rotationDeg: fit.rotated ? 90 : 0,
    });
  }

  return [...existingItems, ...added];
}

export function getPanelHeightCm(
  placedItems: PlacedItem[],
  sheetIndex: number,
  roll: RollConfig,
  effectiveSheetLengthCm?: number,
  includeColorBar: boolean = false,
  panelDimensionsCm?: PanelDimensionsMap,
  lockedSheetIndices?: number[]
): number {
  return resolvePanelHeightCm({
    placedItems,
    sheetIndex,
    roll,
    effectiveSheetLengthCm,
    includeColorBar,
    panelDimensionsCm,
    lockedSheetIndices,
  });
}

export function calculateSheetMetrics(
  placedItems: PlacedItem[],
  assets: DesignAsset[],
  roll: RollConfig,
  effectiveSheetLengthCm: number,
  activeSheetIndex: number,
  lockedSheetIndices: number[] = [],
  includeColorBar: boolean = false,
  panelRepeatCounts: Record<number, number> = {},
  panelDimensionsCm: PanelDimensionsMap = {}
): SheetMetrics {
  const bottomReserve = getBottomReserveCm(roll.marginCm, includeColorBar);
  const requestedCount = assets.reduce(
    (sum, a) => sum + Math.max(0, Math.round(a.quantity)),
    0
  );
  const maxPlacedIdx = placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0);
  const maxLockedIdx =
    lockedSheetIndices.length > 0 ? Math.max(...lockedSheetIndices) : 0;
  const maxSheetIdx = Math.max(maxPlacedIdx, maxLockedIdx);
  const sheetCount =
    placedItems.length === 0 && lockedSheetIndices.length === 0 ? 1 : maxSheetIdx + 1;

  const activeItems = placedItems.filter((it) => it.sheetIndex === activeSheetIndex);
  const activeMaxBottom = activeItems.reduce(
    (maxY, it) => Math.max(maxY, it.yCm + it.heightCm + bottomReserve),
    0
  );

  let totalDesignAreaCm2 = 0;
  let totalUsedLengthCm = 0;
  let totalFittedFilmAreaCm2 = 0;
  let totalWeightedUsedAreaCm2 = 0;
  let totalPlacedPieces = 0;
  let totalPrintSheets = 0;

  for (let s = 0; s < sheetCount; s++) {
    const items = placedItems.filter((it) => it.sheetIndex === s);
    const rep = getSheetRepeatCount(panelRepeatCounts, s);
    if (items.length > 0 || lockedSheetIndices.includes(s)) {
      totalPrintSheets += rep;
    }
    let sheetBottom = 0;
    let sheetArea = 0;
    for (const it of items) {
      sheetArea += it.widthCm * it.heightCm;
      sheetBottom = Math.max(sheetBottom, it.yCm + it.heightCm + bottomReserve);
    }
    const panelW = getPanelWidthCm(s, roll, panelDimensionsCm);
    const panelH = getPanelHeightCm(
      placedItems,
      s,
      roll,
      effectiveSheetLengthCm,
      includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );
    totalPlacedPieces += items.length * rep;
    totalDesignAreaCm2 += sheetArea * rep;
    totalUsedLengthCm += sheetBottom * rep;
    totalWeightedUsedAreaCm2 += panelW * sheetBottom * rep;
    totalFittedFilmAreaCm2 += panelW * panelH * rep;
  }

  if (totalPrintSheets === 0) {
    totalPrintSheets = 1;
  }

  const activeSheetWidthCm = getPanelWidthCm(activeSheetIndex, roll, panelDimensionsCm);
  const sheetH = getPanelHeightCm(
    placedItems,
    activeSheetIndex,
    roll,
    effectiveSheetLengthCm,
    includeColorBar,
    panelDimensionsCm,
    lockedSheetIndices
  );
  const activeUsedLengthCm =
    activeItems.length === 0
      ? 0
      : Math.max(0.5, Number((Math.ceil(activeMaxBottom * 10) / 10).toFixed(1)));
  const hasPerPanelOverrides = Object.keys(panelDimensionsCm).length > 0;
  const totalFilmAreaCm2 =
    placedItems.length === 0
      ? activeSheetWidthCm * sheetH
      : roll.fitToObjects || hasPerPanelOverrides
        ? totalFittedFilmAreaCm2
        : totalPrintSheets > 1
          ? Math.max(totalWeightedUsedAreaCm2, totalFittedFilmAreaCm2)
          : Math.max(totalWeightedUsedAreaCm2, activeSheetWidthCm * activeMaxBottom);

  const efficiencyBaseArea =
    placedItems.length === 0
      ? activeSheetWidthCm * sheetH
      : Math.max(0.5, totalWeightedUsedAreaCm2);

  const efficiencyPercent =
    placedItems.length === 0
      ? 0
      : Math.min(99.9, (totalDesignAreaCm2 / efficiencyBaseArea) * 100);

  const wastePercent =
    placedItems.length === 0 ? 0 : Math.max(0, 100 - efficiencyPercent);

  const billedMeters = placedItems.length === 0 ? 0 : totalUsedLengthCm / 100;
  const estimatedCostIdr = Math.round(billedMeters * roll.pricePerMeterIdr);

  return {
    sheetCount,
    totalPrintSheets,
    activeSheetWidthCm,
    activeSheetHeightCm: sheetH,
    activeUsedLengthCm,
    totalUsedRollLengthCm: Number(totalUsedLengthCm.toFixed(1)),
    totalDesignAreaCm2: Number(totalDesignAreaCm2.toFixed(1)),
    totalFilmAreaCm2: Number(totalFilmAreaCm2.toFixed(1)),
    efficiencyPercent: Number(efficiencyPercent.toFixed(1)),
    wastePercent: Number(wastePercent.toFixed(1)),
    estimatedCostIdr,
    placedCount: totalPlacedPieces,
    requestedCount,
  };
}
