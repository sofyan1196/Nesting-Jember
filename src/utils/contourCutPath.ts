import type { DesignAsset } from '../types/dtf';

export interface ContourPoint {
  xNorm: number;
  yNorm: number;
}

const INF = 1e12;
const MAX_CONTOUR_GRID_SIDE = 144;
const contourPathCache = new WeakMap<HTMLCanvasElement, Map<string, ContourPoint[][]>>();

function edt1dWeighted(
  f: Float32Array,
  n: number,
  stepSq: number,
  d: Float32Array,
  v: Int32Array,
  z: Float32Array
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;

  for (let q = 1; q < n; q++) {
    let s =
      (f[q] + q * q * stepSq - (f[v[k]] + v[k] * v[k] * stepSq)) /
      (2 * (q - v[k]) * stepSq);
    while (s <= z[k]) {
      k--;
      s =
        (f[q] + q * q * stepSq - (f[v[k]] + v[k] * v[k] * stepSq)) /
        (2 * (q - v[k]) * stepSq);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx * stepSq + f[v[k]];
  }
}

function computeAnisotropicDistanceMmSq(
  seeds: Uint8Array,
  width: number,
  height: number,
  mmPerCellX: number,
  mmPerCellY: number
): Float32Array {
  const total = width * height;
  const maxDim = Math.max(width, height);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);
  const tmp = new Float32Array(total);
  const out = new Float32Array(total);

  const stepXSq = mmPerCellX * mmPerCellX;
  const stepYSq = mmPerCellY * mmPerCellY;

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      f[y] = seeds[y * width + x] ? 0 : INF;
    }
    edt1dWeighted(f, height, stepYSq, d, v, z);
    for (let y = 0; y < height; y++) {
      tmp[y * width + x] = d[y];
    }
  }

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      f[x] = tmp[rowOff + x];
    }
    edt1dWeighted(f, width, stepXSq, d, v, z);
    for (let x = 0; x < width; x++) {
      out[rowOff + x] = d[x];
    }
  }

  return out;
}

function fillInteriorHoles(mask: Uint8Array, width: number, height: number): Uint8Array {
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  if (mask[0] === 0) {
    visited[0] = 1;
    queue[tail++] = 0;
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) {
      const n = idx - 1;
      if (visited[n] === 0 && mask[n] === 0) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = idx + 1;
      if (visited[n] === 0 && mask[n] === 0) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = idx - width;
      if (visited[n] === 0 && mask[n] === 0) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = idx + width;
      if (visited[n] === 0 && mask[n] === 0) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    out[i] = visited[i] === 1 ? 0 : 1;
  }
  return out;
}

interface SegEdge {
  ax2: number;
  ay2: number;
  bx2: number;
  by2: number;
  used: boolean;
}

function traceMarchingSquaresLoops(mask: Uint8Array, width: number, height: number): Array<Array<{ x: number; y: number }>> {
  const edges: SegEdge[] = [];
  const byStart = new Map<number, number[]>();

  const pushEdge = (ax2: number, ay2: number, bx2: number, by2: number) => {
    const idx = edges.length;
    edges.push({ ax2, ay2, bx2, by2, used: false });
    const key = ay2 * 4096 + ax2;
    const list = byStart.get(key);
    if (list) list.push(idx);
    else byStart.set(key, [idx]);
  };

  for (let cy = 0; cy < height - 1; cy++) {
    const row0 = cy * width;
    const row1 = (cy + 1) * width;
    for (let cx = 0; cx < width - 1; cx++) {
      const tl = mask[row0 + cx];
      const tr = mask[row0 + cx + 1];
      const br = mask[row1 + cx + 1];
      const bl = mask[row1 + cx];
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;

      const x2 = cx * 2;
      const y2 = cy * 2;
      const tx = x2 + 1;
      const ty = y2;
      const rx = x2 + 2;
      const ry = y2 + 1;
      const bx = x2 + 1;
      const by = y2 + 2;
      const lx = x2;
      const ly = y2 + 1;

      switch (code) {
        case 1:
          pushEdge(lx, ly, bx, by);
          break;
        case 2:
          pushEdge(bx, by, rx, ry);
          break;
        case 3:
          pushEdge(lx, ly, rx, ry);
          break;
        case 4:
          pushEdge(rx, ry, tx, ty);
          break;
        case 5:
          pushEdge(lx, ly, tx, ty);
          pushEdge(rx, ry, bx, by);
          break;
        case 6:
          pushEdge(bx, by, tx, ty);
          break;
        case 7:
          pushEdge(lx, ly, tx, ty);
          break;
        case 8:
          pushEdge(tx, ty, lx, ly);
          break;
        case 9:
          pushEdge(tx, ty, bx, by);
          break;
        case 10:
          pushEdge(tx, ty, rx, ry);
          pushEdge(bx, by, lx, ly);
          break;
        case 11:
          pushEdge(tx, ty, rx, ry);
          break;
        case 12:
          pushEdge(rx, ry, lx, ly);
          break;
        case 13:
          pushEdge(rx, ry, bx, by);
          break;
        case 14:
          pushEdge(bx, by, lx, ly);
          break;
      }
    }
  }

  const loops: Array<Array<{ x: number; y: number }>> = [];
  for (let i = 0; i < edges.length; i++) {
    if (edges[i].used) continue;
    const pts: Array<{ x: number; y: number }> = [];
    let curIdx = i;
    const startAx2 = edges[i].ax2;
    const startAy2 = edges[i].ay2;

    while (curIdx !== -1 && !edges[curIdx].used) {
      const e = edges[curIdx];
      e.used = true;
      pts.push({ x: e.ax2 / 2, y: e.ay2 / 2 });
      if (e.bx2 === startAx2 && e.by2 === startAy2) {
        break;
      }
      const nextKey = e.by2 * 4096 + e.bx2;
      const candidates = byStart.get(nextKey);
      let nextIdx = -1;
      if (candidates) {
        for (const c of candidates) {
          if (!edges[c].used) {
            nextIdx = c;
            break;
          }
        }
      }
      curIdx = nextIdx;
    }

    if (pts.length >= 4) {
      loops.push(pts);
    }
  }

  return loops;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function simplifyOpenRdp(pts: ContourPoint[], epsSq: number): ContourPoint[] {
  if (pts.length <= 2) return pts;
  let maxDistSq = 0;
  let index = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];

  for (let i = 1; i < pts.length - 1; i++) {
    const dSq = pointToSegmentDistSq(
      pts[i].xNorm,
      pts[i].yNorm,
      first.xNorm,
      first.yNorm,
      last.xNorm,
      last.yNorm
    );
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      index = i;
    }
  }

  if (maxDistSq > epsSq) {
    const left = simplifyOpenRdp(pts.slice(0, index + 1), epsSq);
    const right = simplifyOpenRdp(pts.slice(index), epsSq);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function simplifyClosedLoop(pts: ContourPoint[], epsSq: number): ContourPoint[] {
  if (pts.length <= 4) return pts;
  let splitIdx = 0;
  let maxDistSq = -1;
  const anchor = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].xNorm - anchor.xNorm;
    const dy = pts[i].yNorm - anchor.yNorm;
    const dSq = dx * dx + dy * dy;
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      splitIdx = i;
    }
  }
  if (splitIdx <= 1 || splitIdx >= pts.length - 1) return pts;
  const halfA = simplifyOpenRdp(pts.slice(0, splitIdx + 1), epsSq);
  const halfB = simplifyOpenRdp([...pts.slice(splitIdx), pts[0]], epsSq);
  return [...halfA.slice(0, -1), ...halfB.slice(0, -1)];
}

function smoothClosedChaikin(pts: ContourPoint[]): ContourPoint[] {
  if (pts.length < 4 || pts.length > 260) return pts;
  const out: ContourPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    out.push({
      xNorm: Number((0.75 * a.xNorm + 0.25 * b.xNorm).toFixed(5)),
      yNorm: Number((0.75 * a.yNorm + 0.25 * b.yNorm).toFixed(5)),
    });
    out.push({
      xNorm: Number((0.25 * a.xNorm + 0.75 * b.xNorm).toFixed(5)),
      yNorm: Number((0.25 * a.yNorm + 0.75 * b.yNorm).toFixed(5)),
    });
  }
  return out;
}

function polygonAreaAbs(pts: ContourPoint[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.xNorm * b.yNorm - b.xNorm * a.yNorm;
  }
  return Math.abs(area) * 0.5;
}

export function extractContourCutLoopsFromRgba(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  physicalWidthCm: number;
  physicalHeightCm: number;
  offsetMm?: number;
  alphaThreshold?: number;
}): ContourPoint[][] {
  const {
    rgba,
    width,
    height,
    physicalWidthCm,
    physicalHeightCm,
    offsetMm = 2,
    alphaThreshold = 32,
  } = params;

  if (
    width <= 0 ||
    height <= 0 ||
    physicalWidthCm <= 0 ||
    physicalHeightCm <= 0 ||
    rgba.length < width * height * 4
  ) {
    return [];
  }

  const scale = Math.min(1, MAX_CONTOUR_GRID_SIDE / Math.max(width, height));
  const gw = Math.max(16, Math.round(width * scale));
  const gh = Math.max(16, Math.round(height * scale));

  const mmPerCellX = (physicalWidthCm * 10) / gw;
  const mmPerCellY = (physicalHeightCm * 10) / gh;
  const clampedOffsetMm = Math.max(0, Math.min(12, Number.isFinite(offsetMm) ? offsetMm : 2));

  const padX = Math.max(2, Math.ceil(clampedOffsetMm / Math.max(0.05, mmPerCellX)) + 2);
  const padY = Math.max(2, Math.ceil(clampedOffsetMm / Math.max(0.05, mmPerCellY)) + 2);
  const pw = gw + padX * 2;
  const ph = gh + padY * 2;

  const seeds = new Uint8Array(pw * ph);
  let hasAnySolid = false;

  // Area max-pooling ensures thin strokes are never dropped when downsampling
  for (let gy = 0; gy < gh; gy++) {
    const srcY0 = Math.floor((gy * height) / gh);
    const srcY1 = Math.max(srcY0 + 1, Math.floor(((gy + 1) * height) / gh));
    for (let gx = 0; gx < gw; gx++) {
      const srcX0 = Math.floor((gx * width) / gw);
      const srcX1 = Math.max(srcX0 + 1, Math.floor(((gx + 1) * width) / gw));
      let solid = 0;
      for (let sy = srcY0; sy < srcY1 && !solid; sy++) {
        const rowBase = sy * width;
        for (let sx = srcX0; sx < srcX1; sx++) {
          if (rgba[(rowBase + sx) * 4 + 3] >= alphaThreshold) {
            solid = 1;
            break;
          }
        }
      }
      if (solid) {
        seeds[(gy + padY) * pw + (gx + padX)] = 1;
        hasAnySolid = true;
      }
    }
  }

  if (!hasAnySolid) return [];

  const thresholdMm = Math.max(0.18, clampedOffsetMm);
  const thresholdSq = thresholdMm * thresholdMm;
  const distSq = computeAnisotropicDistanceMmSq(seeds, pw, ph, mmPerCellX, mmPerCellY);

  const dilated = new Uint8Array(pw * ph);
  for (let i = 0; i < pw * ph; i++) {
    if (distSq[i] <= thresholdSq) {
      dilated[i] = 1;
    }
  }

  const envelope = fillInteriorHoles(dilated, pw, ph);
  const rawLoops = traceMarchingSquaresLoops(envelope, pw, ph);
  if (rawLoops.length === 0) return [];

  const epsX = 0.04 / Math.max(0.5, physicalWidthCm); // ~0.4 mm tolerance
  const epsY = 0.04 / Math.max(0.5, physicalHeightCm);
  const epsSq = Math.max(1e-6, Math.min(epsX, epsY) ** 2);

  const normalizedLoops: ContourPoint[][] = [];
  for (const loop of rawLoops) {
    const mapped: ContourPoint[] = loop.map((p) => ({
      xNorm: Number(((p.x - padX) / gw).toFixed(5)),
      yNorm: Number(((p.y - padY) / gh).toFixed(5)),
    }));
    const simplified = simplifyClosedLoop(mapped, epsSq);
    if (simplified.length < 3) continue;
    const smoothed = smoothClosedChaikin(simplified);
    if (polygonAreaAbs(smoothed) < 0.00015) continue;
    normalizedLoops.push(smoothed);
  }

  return normalizedLoops;
}

export function getAssetContourCutLoops(
  asset: Pick<DesignAsset, 'canvas' | 'widthCm' | 'heightCm'>,
  offsetMm: number = 2
): ContourPoint[][] {
  if (!asset.canvas || asset.canvas.width <= 0 || asset.canvas.height <= 0) {
    return [];
  }
  const safeOffset = Math.max(0, Math.min(12, Number.isFinite(offsetMm) ? offsetMm : 2));
  const key = `${safeOffset.toFixed(1)}_${asset.widthCm.toFixed(2)}_${asset.heightCm.toFixed(2)}`;

  let byKey = contourPathCache.get(asset.canvas);
  if (byKey) {
    const cached = byKey.get(key);
    if (cached) return cached;
  }

  const maxReadSide = 432;
  const readScale = Math.min(
    1,
    maxReadSide / Math.max(asset.canvas.width, asset.canvas.height)
  );
  const rw = Math.max(16, Math.round(asset.canvas.width * readScale));
  const rh = Math.max(16, Math.round(asset.canvas.height * readScale));

  let imgData: ImageData | null = null;
  if (typeof document !== 'undefined') {
    const scratch = document.createElement('canvas');
    scratch.width = rw;
    scratch.height = rh;
    const sCtx = scratch.getContext('2d', { willReadFrequently: true });
    if (sCtx) {
      sCtx.clearRect(0, 0, rw, rh);
      sCtx.drawImage(asset.canvas, 0, 0, rw, rh);
      imgData = sCtx.getImageData(0, 0, rw, rh);
    }
    scratch.width = 0;
    scratch.height = 0;
  }

  if (!imgData) {
    const ctx = asset.canvas.getContext('2d');
    if (!ctx) return [];
    imgData = ctx.getImageData(0, 0, asset.canvas.width, asset.canvas.height);
  }

  const loops = extractContourCutLoopsFromRgba({
    rgba: imgData.data,
    width: imgData.width,
    height: imgData.height,
    physicalWidthCm: asset.widthCm,
    physicalHeightCm: asset.heightCm,
    offsetMm: safeOffset,
    alphaThreshold: readScale < 1 ? 16 : 32,
  });

  if (!byKey) {
    byKey = new Map();
    contourPathCache.set(asset.canvas, byKey);
  }
  byKey.set(key, loops);
  return loops;
}
