import type {
  DesignAsset,
  PlacedItem,
  RollConfig,
  RotationDeg,
  SheetMetrics,
} from '../types/dtf';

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
// 2. 4-Way Contour Packing Engine (0°, 90°, 180°, 270°)
// ---------------------------------------------------------------------------

const CONTOUR_CELL_CM = 0.25; // 2.5 mm precision grid

interface ContourMask {
  deg: RotationDeg;
  wCells: number;
  hCells: number;
  widthCm: number;
  heightCm: number;
  /** Tight ink occupancy cells */
  inkCells: Uint8Array;
  /** Pre-split dx/dy offsets sorted to fail fast on collision without modulo/div */
  checkDx: Int16Array;
  checkDy: Int16Array;
}

function buildBaseAssetOccupancy(
  asset: DesignAsset,
  wCells: number,
  hCells: number
): Uint8Array {
  const mask = new Uint8Array(wCells * hCells);
  const src = asset.canvas;
  const srcCtx = src.getContext('2d', { willReadFrequently: true });
  if (!srcCtx || src.width === 0 || src.height === 0) {
    mask.fill(1);
    return mask;
  }

  // Sample pixel blocks onto grid so thin lines never disappear
  const work = document.createElement('canvas');
  work.width = wCells;
  work.height = hCells;
  const wCtx = work.getContext('2d', { willReadFrequently: true });
  if (!wCtx) {
    mask.fill(1);
    return mask;
  }
  wCtx.imageSmoothingEnabled = true;
  wCtx.drawImage(src, 0, 0, wCells, hCells);
  const data = wCtx.getImageData(0, 0, wCells, hCells).data;

  let anyOpaque = false;
  for (let i = 0; i < wCells * hCells; i++) {
    if (data[i * 4 + 3] >= 6) {
      mask[i] = 1;
      anyOpaque = true;
    }
  }

  // Fallback to full box if completely faint/empty
  if (!anyOpaque) mask.fill(1);
  return mask;
}

function rotateGridMask(
  base: Uint8Array,
  bw: number,
  bh: number,
  deg: RotationDeg
): { data: Uint8Array; w: number; h: number } {
  if (deg === 0) return { data: base, w: bw, h: bh };

  const outW = deg === 90 || deg === 270 ? bh : bw;
  const outH = deg === 90 || deg === 270 ? bw : bh;
  const out = new Uint8Array(outW * outH);

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!base[y * bw + x]) continue;
      let nx = x;
      let ny = y;
      if (deg === 90) {
        nx = bh - 1 - y;
        ny = x;
      } else if (deg === 180) {
        nx = bw - 1 - x;
        ny = bh - 1 - y;
      } else if (deg === 270) {
        nx = y;
        ny = bw - 1 - x;
      }
      out[ny * outW + nx] = 1;
    }
  }
  return { data: out, w: outW, h: outH };
}

function buildCheckOffsets(
  mask: Uint8Array,
  w: number,
  h: number
): { checkDx: Int16Array; checkDy: Int16Array } {
  const occupiedX: number[] = [];
  const occupiedY: number[] = [];
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[rowOff + x]) {
        occupiedX.push(x);
        occupiedY.push(y);
      }
    }
  }
  const len = occupiedX.length;
  const checkDx = new Int16Array(len);
  const checkDy = new Int16Array(len);
  // Interleave perimeter + interior indices so collisions abort in O(1) checks
  let left = 0;
  let right = len - 1;
  let idx = 0;
  let toggle = false;
  while (left <= right) {
    const pick = toggle ? right-- : left++;
    checkDx[idx] = occupiedX[pick];
    checkDy[idx] = occupiedY[pick];
    idx++;
    toggle = !toggle;
  }
  return { checkDx, checkDy };
}

const contourVariantCache = new WeakMap<HTMLCanvasElement, Map<string, ContourMask[]>>();

function getAssetContourVariants(
  asset: DesignAsset,
  allow4Way: boolean
): ContourMask[] {
  let byKey = contourVariantCache.get(asset.canvas);
  if (!byKey) {
    byKey = new Map();
    contourVariantCache.set(asset.canvas, byKey);
  }
  const key = `${asset.widthCm}_${asset.heightCm}_${allow4Way ? 1 : 0}`;
  const cached = byKey.get(key);
  if (cached) return cached;

  const wCells = Math.max(1, Math.ceil(asset.widthCm / CONTOUR_CELL_CM));
  const hCells = Math.max(1, Math.ceil(asset.heightCm / CONTOUR_CELL_CM));
  const base = buildBaseAssetOccupancy(asset, wCells, hCells);

  const degrees: RotationDeg[] = allow4Way ? [0, 90, 180, 270] : [0];
  const variants = degrees.map((deg) => {
    const rot = rotateGridMask(base, wCells, hCells, deg);
    const isSwapped = deg === 90 || deg === 270;
    const { checkDx, checkDy } = buildCheckOffsets(rot.data, rot.w, rot.h);
    return {
      deg,
      wCells: rot.w,
      hCells: rot.h,
      widthCm: Number((isSwapped ? asset.heightCm : asset.widthCm).toFixed(2)),
      heightCm: Number((isSwapped ? asset.widthCm : asset.heightCm).toFixed(2)),
      inkCells: rot.data,
      checkDx,
      checkDy,
    };
  });

  byKey.set(key, variants);
  return variants;
}

class ContourBin {
  readonly wCells: number;
  readonly hCells: number;
  readonly gapCells: number;
  /** 1 = occupied ink or gap halo around already-placed items */
  readonly blocked: Uint8Array;
  readonly rowBlockedCount: Int32Array;
  maxUsedRow = 0;

  constructor(usableWidthCm: number, usableHeightCm: number, gapCm: number) {
    this.wCells = Math.max(1, Math.floor(usableWidthCm / CONTOUR_CELL_CM));
    this.hCells = Math.max(1, Math.floor(usableHeightCm / CONTOUR_CELL_CM));
    this.gapCells = Math.max(0, Math.round(gapCm / CONTOUR_CELL_CM));
    this.blocked = new Uint8Array(this.wCells * this.hCells);
    this.rowBlockedCount = new Int32Array(this.hCells);
  }

  private fitsAt(mask: ContourMask, gx: number, gy: number): boolean {
    if (gx + mask.wCells > this.wCells || gy + mask.hCells > this.hCells) {
      return false;
    }
    const dxArr = mask.checkDx;
    const dyArr = mask.checkDy;
    const gw = this.wCells;
    const blocked = this.blocked;
    const len = dxArr.length;

    for (let i = 0; i < len; i++) {
      if (blocked[(gy + dyArr[i]) * gw + (gx + dxArr[i])]) {
        return false;
      }
    }
    return true;
  }

  /**
   * Computes how snug a placement is against existing artwork/edges (higher = tighter interlock).
   */
  private adjacencyScore(mask: ContourMask, gx: number, gy: number): number {
    let score = 0;
    const mw = mask.wCells;
    const mh = mask.hCells;
    const gw = this.wCells;
    const gh = this.hCells;
    const blocked = this.blocked;

    // Sample perimeter contact
    const step = Math.max(1, Math.floor(Math.max(mw, mh) / 14));
    for (let lx = 0; lx < mw; lx += step) {
      if (gy === 0 || blocked[(gy - 1) * gw + (gx + lx)]) score += 2;
      if (gy + mh < gh && blocked[(gy + mh) * gw + (gx + lx)]) score += 1;
    }
    for (let ly = 0; ly < mh; ly += step) {
      if (gx === 0 || blocked[(gy + ly) * gw + (gx - 1)]) score += 2;
      if (gx + mw < gw && blocked[(gy + ly) * gw + (gx + mw)]) score += 1;
    }
    return score;
  }

  stampMask(mask: ContourMask, gx: number, gy: number): void {
    const mw = mask.wCells;
    const mh = mask.hCells;
    const ink = mask.inkCells;
    const r = this.gapCells;
    const gw = this.wCells;
    const gh = this.hCells;

    for (let ly = 0; ly < mh; ly++) {
      const inkRow = ly * mw;
      const cy = gy + ly;
      for (let lx = 0; lx < mw; lx++) {
        const pInk = inkRow + lx;
        if (!ink[pInk]) continue;
        const cx = gx + lx;

        // Interior ink cells (surrounded by 8 ink neighbors) are already covered by boundary halos
        if (
          r > 0 &&
          lx > 0 &&
          lx < mw - 1 &&
          ly > 0 &&
          ly < mh - 1 &&
          ink[pInk - 1] &&
          ink[pInk + 1] &&
          ink[pInk - mw] &&
          ink[pInk + mw] &&
          ink[pInk - mw - 1] &&
          ink[pInk - mw + 1] &&
          ink[pInk + mw - 1] &&
          ink[pInk + mw + 1]
        ) {
          if (cy >= 0 && cy < gh && cx >= 0 && cx < gw) {
            const p = cy * gw + cx;
            if (!this.blocked[p]) {
              this.blocked[p] = 1;
              this.rowBlockedCount[cy]++;
            }
            if (cy + 1 > this.maxUsedRow) this.maxUsedRow = cy + 1;
          }
          continue;
        }

        const x0 = Math.max(0, cx - r);
        const x1 = Math.min(gw - 1, cx + r);
        const y0 = Math.max(0, cy - r);
        const y1 = Math.min(gh - 1, cy + r);
        for (let yy = y0; yy <= y1; yy++) {
          const rowOff = yy * gw;
          for (let xx = x0; xx <= x1; xx++) {
            const p = rowOff + xx;
            if (!this.blocked[p]) {
              this.blocked[p] = 1;
              this.rowBlockedCount[yy]++;
            }
          }
        }
        if (y1 + 1 > this.maxUsedRow) this.maxUsedRow = y1 + 1;
      }
    }
  }

  stampExistingRect(xCm: number, yCm: number, wCm: number, hCm: number): void {
    const gx0 = Math.max(0, Math.floor(xCm / CONTOUR_CELL_CM) - this.gapCells);
    const gy0 = Math.max(0, Math.floor(yCm / CONTOUR_CELL_CM) - this.gapCells);
    const gx1 = Math.min(
      this.wCells - 1,
      Math.ceil((xCm + wCm) / CONTOUR_CELL_CM) + this.gapCells - 1
    );
    const gy1 = Math.min(
      this.hCells - 1,
      Math.ceil((yCm + hCm) / CONTOUR_CELL_CM) + this.gapCells - 1
    );
    for (let y = gy0; y <= gy1; y++) {
      const rowOff = y * this.wCells;
      for (let x = gx0; x <= gx1; x++) {
        if (!this.blocked[rowOff + x]) {
          this.blocked[rowOff + x] = 1;
          this.rowBlockedCount[y]++;
        }
      }
    }
    if (gy1 + 1 > this.maxUsedRow) this.maxUsedRow = gy1 + 1;
  }

  insertBest(
    variants: ContourMask[]
  ): { xCells: number; yCells: number; mask: ContourMask } | null {
    let bestCost = Number.POSITIVE_INFINITY;
    let bestAdj = -1;
    let bestChoice: { xCells: number; yCells: number; mask: ContourMask } | null = null;

    const searchMaxRow = Math.min(this.hCells - 1, this.maxUsedRow + 2);

    for (const mask of variants) {
      if (mask.wCells > this.wCells || mask.hCells > this.hCells) continue;
      const maxX = this.wCells - mask.wCells;
      const maxY = Math.min(this.hCells - mask.hCells, searchMaxRow);

      for (let gy = 0; gy <= maxY; gy++) {
        // Skip rows that are completely full
        if (this.rowBlockedCount[gy] >= this.wCells) continue;
        // Early stop if even best possible cost at this gy cannot beat bestChoice
        if (gy * 10 > bestCost + 5) break;

        for (let gx = 0; gx <= maxX; gx++) {
          if (!this.fitsAt(mask, gx, gy)) continue;

          // Primary objective: lowest bottom-edge / top-most row, secondary: leftmost tuck
          const bottomRow = gy + mask.hCells;
          const cost = gy * 10 + bottomRow * 1.2 + gx * 0.08;
          const adj = this.adjacencyScore(mask, gx, gy);

          if (cost < bestCost - 0.5 || (Math.abs(cost - bestCost) <= 0.5 && adj > bestAdj)) {
            bestCost = cost;
            bestAdj = adj;
            bestChoice = { xCells: gx, yCells: gy, mask };
          }
          // Once we found the first valid left-most fit in this row for this variant,
          // no need to scan further right on the same row.
          break;
        }
      }
    }

    if (!bestChoice) return null;
    this.stampMask(bestChoice.mask, bestChoice.xCells, bestChoice.yCells);
    return bestChoice;
  }
}

// ---------------------------------------------------------------------------
// 3. Public Nesting, Incremental Append & Smart Fill API
// ---------------------------------------------------------------------------

export interface NestingResult {
  placedItems: PlacedItem[];
  unplacedCount: number;
  effectiveSheetLengthCm: number;
}

export interface IncrementalNestingResult extends NestingResult {
  addedCount: number;
  landedSheetIndices: number[];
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
      variants = getAssetContourVariants(a, true);
      variantCache.set(a.id, variants);
    }
    const matched = variants.find((v) => v.deg === item.rotationDeg) || variants[0];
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
  const swapped = item.rotationDeg === 90 || item.rotationDeg === 270;
  const expectedW = swapped ? asset.heightCm : asset.widthCm;
  const expectedH = swapped ? asset.widthCm : asset.heightCm;
  return (
    Math.abs(item.widthCm - expectedW) <= 0.08 &&
    Math.abs(item.heightCm - expectedH) <= 0.08
  );
}

/**
 * Full re-pack of all UNLOCKED panels while keeping every item on locked panels frozen.
 */
export function runAutoNesting(
  assets: DesignAsset[],
  roll: RollConfig,
  existingPlaced: PlacedItem[] = [],
  lockedSheetIndices: number[] = []
): NestingResult {
  const lockedSet = new Set(lockedSheetIndices);
  const lockedItems = existingPlaced.filter((it) => lockedSet.has(it.sheetIndex));

  const lockedCountByAsset = new Map<string, number>();
  for (const it of lockedItems) {
    lockedCountByAsset.set(it.assetId, (lockedCountByAsset.get(it.assetId) || 0) + 1);
  }

  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);
  const usableW = Math.max(0.5, roll.widthCm - margin * 2);
  const maxFixedUsableH = Math.max(0.25, roll.lengthCm - margin * 2);

  interface QueueItem {
    asset: DesignAsset;
    w: number;
    h: number;
  }

  const queue: QueueItem[] = [];
  for (const asset of assets) {
    const lockedCount = lockedCountByAsset.get(asset.id) || 0;
    const count = Math.max(0, Math.round(asset.quantity) - lockedCount);
    for (let i = 0; i < count; i++) {
      queue.push({
        asset,
        w: Math.max(0.5, asset.widthCm),
        h: Math.max(0.5, asset.heightCm),
      });
    }
  }

  queue.sort((a, b) => {
    const areaDiff = b.w * b.h - a.w * a.h;
    if (Math.abs(areaDiff) > 0.1) return areaDiff;
    return Math.max(b.w, b.h) - Math.max(a.w, a.h);
  });

  if (queue.length === 0) {
    return {
      placedItems: lockedItems,
      unplacedCount: 0,
      effectiveSheetLengthCm: roll.lengthCm,
    };
  }

  const uidPrefix = `item_${Date.now().toString(36)}`;

  // Use 4-way Contour Packing when packingMode === 'contour'
  if (roll.packingMode !== 'fast_box') {
    const variantCache = new Map<string, ContourMask[]>();
    for (const asset of assets) {
      variantCache.set(asset.id, getAssetContourVariants(asset, roll.allowRotation));
    }

    const isDynamicLength = Boolean(roll.fitToObjects || roll.autoExtendLength);

    if (isDynamicLength) {
      const targetSheet = getNextUnlockedSheetIndex(0, lockedSet);
      const maxRollH = 500;
      const bin = new ContourBin(usableW, maxRollH, gap);
      const placedItems: PlacedItem[] = [...lockedItems];
      let unplacedCount = 0;
      let maxBottomCm = margin;

      for (let i = 0; i < queue.length; i++) {
        const q = queue[i];
        const variants = variantCache.get(q.asset.id) || [];
        const fit = bin.insertBest(variants);
        if (!fit) {
          unplacedCount++;
          continue;
        }
        const xCm = Number((margin + fit.xCells * CONTOUR_CELL_CM).toFixed(2));
        const yCm = Number((margin + fit.yCells * CONTOUR_CELL_CM).toFixed(2));
        maxBottomCm = Math.max(maxBottomCm, yCm + fit.mask.heightCm + margin);

        placedItems.push({
          id: `${uidPrefix}_${i}_${q.asset.id}`,
          assetId: q.asset.id,
          sheetIndex: targetSheet,
          xCm,
          yCm,
          widthCm: fit.mask.widthCm,
          heightCm: fit.mask.heightCm,
          rotationDeg: fit.mask.deg,
        });
      }

      const effectiveLength = roll.fitToObjects
        ? Math.max(0.5, Math.ceil(maxBottomCm * 10) / 10)
        : Math.max(roll.lengthCm, Math.ceil(maxBottomCm));
      return {
        placedItems,
        unplacedCount,
        effectiveSheetLengthCm: effectiveLength,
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

    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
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

    return {
      placedItems,
      unplacedCount,
      effectiveSheetLengthCm: roll.lengthCm,
    };
  }

  // Fast Bounding-Box MaxRects mode
  const maxUsableW = usableW + gap;
  const maxBoxFixedH = maxFixedUsableH + gap;

  if (roll.fitToObjects || roll.autoExtendLength) {
    const targetSheet = getNextUnlockedSheetIndex(0, lockedSet);
    const maxRollH = 500;
    const bin = new MaxRectsBin(maxUsableW, maxRollH);
    const placedItems: PlacedItem[] = [...lockedItems];
    let unplacedCount = 0;
    let maxBottomCm = margin;

    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      const boxW = q.w + gap;
      const boxH = q.h + gap;
      if (boxW > maxUsableW && (!roll.allowRotation || boxH > maxUsableW)) {
        unplacedCount++;
        continue;
      }
      const fit = bin.insert(boxW, boxH, roll.allowRotation);
      if (!fit) {
        unplacedCount++;
        continue;
      }
      const placedW = fit.rotated ? q.h : q.w;
      const placedH = fit.rotated ? q.w : q.h;
      const xCm = Number((margin + fit.x).toFixed(2));
      const yCm = Number((margin + fit.y).toFixed(2));
      maxBottomCm = Math.max(maxBottomCm, yCm + placedH + margin);

      placedItems.push({
        id: `${uidPrefix}_${i}_${q.asset.id}`,
        assetId: q.asset.id,
        sheetIndex: targetSheet,
        xCm,
        yCm,
        widthCm: Number(placedW.toFixed(2)),
        heightCm: Number(placedH.toFixed(2)),
        rotationDeg: fit.rotated ? 90 : 0,
      });
    }

    const effectiveLength = roll.fitToObjects
      ? Math.max(0.5, Math.ceil(maxBottomCm * 10) / 10)
      : Math.max(roll.lengthCm, Math.ceil(maxBottomCm));
    return {
      placedItems,
      unplacedCount,
      effectiveSheetLengthCm: effectiveLength,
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

  for (let i = 0; i < queue.length; i++) {
    const q = queue[i];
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

  return {
    placedItems,
    unplacedCount,
    effectiveSheetLengthCm: roll.lengthCm,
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
  roll: RollConfig
): IncrementalNestingResult {
  const lockedSet = new Set(lockedSheetIndices);
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const lockedItems = existingPlaced.filter((it) => lockedSet.has(it.sheetIndex));
  const isDynamicLength = Boolean(roll.fitToObjects || roll.autoExtendLength);
  const sheetHeightLimit = isDynamicLength ? 500 : roll.lengthCm;

  const openCandidates = existingPlaced.filter((it) => {
    if (lockedSet.has(it.sheetIndex)) return false;
    const asset = assetMap.get(it.assetId);
    if (!asset) return false;
    if (!itemMatchesAssetSize(it, asset)) return false;
    if (it.xCm + it.widthCm > roll.widthCm + 0.08) return false;
    if (it.yCm + it.heightCm > sheetHeightLimit + 0.08) return false;
    return true;
  });

  const lockedCountByAsset = new Map<string, number>();
  for (const it of lockedItems) {
    lockedCountByAsset.set(it.assetId, (lockedCountByAsset.get(it.assetId) || 0) + 1);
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
    let maxB = 0;
    for (const it of items) {
      if (!lockedSet.has(it.sheetIndex)) {
        maxB = Math.max(maxB, it.yCm + it.heightCm + roll.marginCm);
      }
    }
    if (roll.fitToObjects) {
      return maxB > 0 ? Math.max(0.5, Math.ceil(maxB * 10) / 10) : roll.lengthCm;
    }
    return Math.max(roll.lengthCm, Math.ceil(Math.max(roll.marginCm, maxB)));
  };

  if (newQueue.length === 0) {
    return {
      placedItems: basePlaced,
      unplacedCount: 0,
      effectiveSheetLengthCm: computeEffectiveLen(basePlaced),
      addedCount: 0,
      landedSheetIndices: [],
    };
  }

  newQueue.sort((a, b) => {
    const areaDiff = b.w * b.h - a.w * a.h;
    if (Math.abs(areaDiff) > 0.1) return areaDiff;
    return Math.max(b.w, b.h) - Math.max(a.w, a.h);
  });

  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);
  const usableW = Math.max(0.5, roll.widthCm - margin * 2);
  const usableH = Math.max(0.25, (isDynamicLength ? 500 : roll.lengthCm) - margin * 2);

  // Collect existing unlocked sheet indices sorted ascending
  const openSheetIndices = Array.from(
    new Set(keptOpenItems.map((it) => it.sheetIndex))
  ).sort((a, b) => a - b);

  // Ensure at least one unlocked panel exists to receive items if all existing are empty or locked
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
      insertCache.set(asset.id, getAssetContourVariants(asset, roll.allowRotation));
    }

    const bins: Array<{ sheetIndex: number; bin: ContourBin }> = openSheetIndices.map(
      (sheetIndex) => ({
        sheetIndex,
        bin: createPrepopulatedContourBin(
          keptOpenItems.filter((it) => it.sheetIndex === sheetIndex),
          assetMap,
          prepopCache,
          roll,
          usableW,
          usableH
        ),
      })
    );

    for (let i = 0; i < newQueue.length; i++) {
      const q = newQueue[i];
      const variants = insertCache.get(q.asset.id) || [];
      const fitsSheet = variants.some(
        (v) => v.wCells <= bins[0].bin.wCells && v.hCells <= bins[0].bin.hCells
      );
      if (!fitsSheet) {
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

      if (!placed && !isDynamicLength) {
        const lastIdx = bins[bins.length - 1].sheetIndex;
        const nextIdx = getNextUnlockedSheetIndex(
          Math.max(lastIdx + 1, maxLockedIdx + 1),
          lockedSet,
          openSheetSet
        );
        openSheetSet.add(nextIdx);
        const newBin = new ContourBin(usableW, usableH, gap);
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
      } else if (!placed) {
        unplacedCount++;
      }
    }
  } else {
    const maxUsableW = usableW + gap;
    const maxUsableH = usableH + gap;

    const bins: Array<{ sheetIndex: number; bin: MaxRectsBin }> = openSheetIndices.map(
      (sheetIndex) => ({
        sheetIndex,
        bin: createPrepopulatedMaxRectsBin(
          keptOpenItems.filter((it) => it.sheetIndex === sheetIndex),
          roll,
          usableW,
          usableH
        ),
      })
    );

    for (let i = 0; i < newQueue.length; i++) {
      const q = newQueue[i];
      const boxW = q.w + gap;
      const boxH = q.h + gap;
      const fitsWidth = boxW <= maxUsableW && boxH <= maxUsableH;
      const fitsRot = roll.allowRotation && boxH <= maxUsableW && boxW <= maxUsableH;
      if (!fitsWidth && !fitsRot) {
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

      if (!placed && !isDynamicLength) {
        const lastIdx = bins[bins.length - 1].sheetIndex;
        const nextIdx = getNextUnlockedSheetIndex(
          Math.max(lastIdx + 1, maxLockedIdx + 1),
          lockedSet,
          openSheetSet
        );
        openSheetSet.add(nextIdx);
        const newBin = new MaxRectsBin(maxUsableW, maxUsableH);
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
      } else if (!placed) {
        unplacedCount++;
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
  };
}

/**
 * Smart Fill: packs extra copies of the smallest design (or chosen asset)
 * into leftover free pockets on the target panel using 4-way Contour Packing.
 */
export function smartFillRemainingSpace(
  existingItems: PlacedItem[],
  assets: DesignAsset[],
  roll: RollConfig,
  sheetIndex: number,
  sheetHeightCm: number,
  preferredAssetId?: string | null
): PlacedItem[] {
  if (assets.length === 0) return existingItems;
  const candidate =
    (preferredAssetId ? assets.find((a) => a.id === preferredAssetId) : null) ||
    [...assets].sort((a, b) => a.widthCm * a.heightCm - b.widthCm * b.heightCm)[0];

  if (!candidate) return existingItems;

  const margin = Math.max(0, roll.marginCm);
  const gap = Math.max(0, roll.gapCm);
  const usableW = Math.max(0.5, roll.widthCm - margin * 2);
  const usableH = Math.max(0.25, sheetHeightCm - margin * 2);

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

    const candVariants = getAssetContourVariants(candidate, roll.allowRotation);
    for (let guard = 0; guard < 120; guard++) {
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
  for (let guard = 0; guard < 120; guard++) {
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

export function calculateSheetMetrics(
  placedItems: PlacedItem[],
  assets: DesignAsset[],
  roll: RollConfig,
  effectiveSheetLengthCm: number,
  activeSheetIndex: number,
  lockedSheetIndices: number[] = []
): SheetMetrics {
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
    (maxY, it) => Math.max(maxY, it.yCm + it.heightCm + roll.marginCm),
    0
  );

  let totalDesignAreaCm2 = 0;
  let totalUsedLengthCm = 0;

  for (let s = 0; s < sheetCount; s++) {
    const items = placedItems.filter((it) => it.sheetIndex === s);
    let sheetBottom = 0;
    for (const it of items) {
      totalDesignAreaCm2 += it.widthCm * it.heightCm;
      sheetBottom = Math.max(sheetBottom, it.yCm + it.heightCm + roll.marginCm);
    }
    totalUsedLengthCm += sheetBottom;
  }

  const sheetH =
    roll.fitToObjects || roll.autoExtendLength ? effectiveSheetLengthCm : roll.lengthCm;
  const activeUsedLengthCm =
    activeItems.length === 0
      ? 0
      : Math.max(0.5, Number((Math.ceil(activeMaxBottom * 10) / 10).toFixed(1)));
  const totalFilmAreaCm2 =
    placedItems.length === 0
      ? roll.widthCm * sheetH
      : roll.widthCm *
        Math.max(
          totalUsedLengthCm,
          sheetCount > 1 ? sheetCount * sheetH : activeMaxBottom
        );

  const efficiencyBaseArea =
    placedItems.length === 0
      ? roll.widthCm * sheetH
      : roll.widthCm * Math.max(0.5, totalUsedLengthCm);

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
    activeSheetHeightCm: sheetH,
    activeUsedLengthCm,
    totalUsedRollLengthCm: Number(totalUsedLengthCm.toFixed(1)),
    totalDesignAreaCm2: Number(totalDesignAreaCm2.toFixed(1)),
    totalFilmAreaCm2: Number(totalFilmAreaCm2.toFixed(1)),
    efficiencyPercent: Number(efficiencyPercent.toFixed(1)),
    wastePercent: Number(wastePercent.toFixed(1)),
    estimatedCostIdr,
    placedCount: placedItems.length,
    requestedCount,
  };
}
