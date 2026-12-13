import type {
  DesignAsset,
  DtfPreflightReport,
  PreflightRiskLevel,
  SpotWhiteConfig,
} from '../types/dtf';
import { resolveChokeRadiusPx } from './spotWhiteEngine';

const INF = 1e9;

function edt1d(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;

  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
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
    d[q] = dx * dx + f[v[k]];
  }
}

function compute2dDistanceSq(
  seeds: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const total = width * height;
  const maxDim = Math.max(width, height);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);
  const tmp = new Float32Array(total);
  const out = new Float32Array(total);

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      f[y] = seeds[y * width + x] ? 0 : INF;
    }
    edt1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) {
      tmp[y * width + x] = d[y];
    }
  }

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      f[x] = tmp[rowOff + x];
    }
    edt1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) {
      out[rowOff + x] = d[x];
    }
  }

  return out;
}

export interface DtfPreflightAnalysis {
  report: DtfPreflightReport;
  /** 0 = safe, 1 = thin-line dropout risk, 2 = soft semi-transparent shadow/halo risk */
  riskMap: Uint8Array;
}

export function analyzeDtfPreflightFromRgba(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  effectiveDpi: number;
  spotConfig: SpotWhiteConfig;
  exportDpi?: number;
}): DtfPreflightAnalysis {
  const { rgba, width, height, effectiveDpi, spotConfig, exportDpi = 300 } = params;
  const total = width * height;
  const riskMap = new Uint8Array(total);

  const threshold = Math.max(1, Math.min(254, spotConfig.alphaThreshold || 128));
  const chokeRadiusPx = resolveChokeRadiusPx(spotConfig, effectiveDpi, exportDpi);
  // Safe minimum half-width of stroke for powder adhesion & surviving Spot White choke (~0.50 mm full width)
  const safeHalfWidthMm = 0.25;
  const safeHalfWidthPx = Math.max(chokeRadiusPx + 0.85, (safeHalfWidthMm / 25.4) * effectiveDpi);

  const bgSeeds = new Uint8Array(total);
  let totalForegroundPixels = 0;
  let softShadowPixels = 0;

  for (let i = 0; i < total; i++) {
    const a = rgba[i * 4 + 3];
    if (a >= threshold) {
      totalForegroundPixels++;
      bgSeeds[i] = 0;
    } else {
      bgSeeds[i] = 1;
      if (a >= 10) {
        softShadowPixels++;
        riskMap[i] = 2;
      }
    }
    // Also flag semi-opaque inner haze (threshold..195) that prints weak chalky white
    if (a >= threshold && a < 195) {
      softShadowPixels++;
      riskMap[i] = 2;
    }
  }

  if (totalForegroundPixels === 0) {
    return {
      report: {
        riskLevel: 'aman',
        minStrokeMm: 0,
        dropoutRiskPixels: 0,
        dropoutRiskPercent: 0,
        softShadowPixels: 0,
        softShadowPercent: 0,
        totalForegroundPixels: 0,
        chokeRadiusPx: Number(chokeRadiusPx.toFixed(2)),
        summary: 'Desain kosong (belum ada piksel cetak).',
      },
      riskMap,
    };
  }

  const distToBgSq = compute2dDistanceSq(bgSeeds, width, height);
  const coreSeeds = new Uint8Array(total);
  let hasCore = false;
  let maxHalfPx = 0;
  const safeHalfSq = safeHalfWidthPx * safeHalfWidthPx;

  for (let i = 0; i < total; i++) {
    if (bgSeeds[i]) continue;
    const dSq = distToBgSq[i];
    if (dSq > maxHalfPx * maxHalfPx) {
      maxHalfPx = Math.sqrt(dSq);
    }
    if (dSq >= safeHalfSq) {
      coreSeeds[i] = 1;
      hasCore = true;
    }
  }

  let dropoutRiskPixels = 0;
  let minThinHalfPx = maxHalfPx;

  if (!hasCore) {
    // Entire artwork is thinner than safeHalfWidthPx
    for (let i = 0; i < total; i++) {
      if (bgSeeds[i]) continue;
      dropoutRiskPixels++;
      if (riskMap[i] === 0) riskMap[i] = 1;
    }
  } else {
    const distToCoreSq = compute2dDistanceSq(coreSeeds, width, height);
    const maxReachFromCore = safeHalfWidthPx + 1.35;
    const maxReachSq = maxReachFromCore * maxReachFromCore;
    for (let i = 0; i < total; i++) {
      if (bgSeeds[i]) continue;
      if (distToCoreSq[i] > maxReachSq) {
        dropoutRiskPixels++;
        riskMap[i] = 1;
        const r = Math.sqrt(distToBgSq[i]);
        if (r > 0 && r < minThinHalfPx) {
          minThinHalfPx = r;
        }
      }
    }
  }

  const measuredHalfPx = dropoutRiskPixels > 0 ? Math.max(0.5, minThinHalfPx) : maxHalfPx;
  const minStrokeMm = Number((((measuredHalfPx * 2) / Math.max(1, effectiveDpi)) * 25.4).toFixed(2));
  const dropoutRiskPercent = Number(
    ((dropoutRiskPixels / Math.max(1, totalForegroundPixels)) * 100).toFixed(1)
  );
  const softShadowPercent = Number(
    ((softShadowPixels / Math.max(1, totalForegroundPixels + softShadowPixels)) * 100).toFixed(1)
  );

  let riskLevel: PreflightRiskLevel = 'aman';
  if (dropoutRiskPercent >= 3.5 || softShadowPercent >= 10 || (dropoutRiskPixels >= 25 && !hasCore)) {
    riskLevel = 'kritis';
  } else if (dropoutRiskPixels >= 8 || softShadowPixels >= 35 || dropoutRiskPercent >= 0.8 || softShadowPercent >= 2.5) {
    riskLevel = 'perlu_perhatian';
  }

  let summary = 'Aman dipress · Garis & tepi solid siap cetak DTF.';
  if (riskLevel !== 'aman') {
    const parts: string[] = [];
    if (dropoutRiskPixels >= 8) {
      parts.push(`Garis tipis ~${minStrokeMm} mm (${dropoutRiskPercent}% area rawan termakan choke/rontok)`);
    }
    if (softShadowPixels >= 35 || softShadowPercent >= 2.5) {
      parts.push(`Bayangan/tepi halus ${softShadowPercent}% rawan putih pecah`);
    }
    summary = parts.length > 0 ? parts.join(' · ') : 'Perlu cek tepi pada Inspeksi Spot White.';
  }

  return {
    report: {
      riskLevel,
      minStrokeMm,
      dropoutRiskPixels,
      dropoutRiskPercent,
      softShadowPixels,
      softShadowPercent,
      totalForegroundPixels,
      chokeRadiusPx: Number(chokeRadiusPx.toFixed(2)),
      summary,
    },
    riskMap,
  };
}

export function applyThinLineBoostToRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  passes = 1
): Uint8ClampedArray {
  let current = new Uint8ClampedArray(rgba);
  for (let p = 0; p < passes; p++) {
    const next = new Uint8ClampedArray(current);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const curA = current[idx + 3];
        if (curA >= 230) continue;

        let bestA = curA;
        let bestR = current[idx];
        let bestG = current[idx + 1];
        let bestB = current[idx + 2];

        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = (ny * width + nx) * 4;
            const nA = current[nIdx + 3];
            // Diagonal gets slightly softer expansion for round join
            const weightedA = dx !== 0 && dy !== 0 ? Math.round(nA * 0.85) : nA;
            if (weightedA > bestA) {
              bestA = weightedA;
              bestR = current[nIdx];
              bestG = current[nIdx + 1];
              bestB = current[nIdx + 2];
            }
          }
        }

        if (bestA > curA) {
          next[idx] = bestR;
          next[idx + 1] = bestG;
          next[idx + 2] = bestB;
          next[idx + 3] = bestA;
        }
      }
    }
    current = next;
  }
  return current;
}

export function applyAlphaHardenToRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cutoffAlpha = 36,
  solidFloorAlpha = 215
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const total = width * height;
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const a = out[idx + 3];
    if (a === 0 || a >= 250) continue;
    if (a < cutoffAlpha) {
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
    } else if (a < solidFloorAlpha) {
      out[idx + 3] = 255;
    }
  }
  return out;
}

export function analyzeDesignAssetPreflight(
  asset: DesignAsset,
  spotConfig: SpotWhiteConfig,
  exportDpi = 300
): DtfPreflightReport {
  if (typeof document === 'undefined' || !asset.canvas || !asset.canvas.width || !asset.canvas.height) {
    return {
      riskLevel: 'aman',
      minStrokeMm: 0.8,
      dropoutRiskPixels: 0,
      dropoutRiskPercent: 0,
      softShadowPixels: 0,
      softShadowPercent: 0,
      totalForegroundPixels: 1,
      chokeRadiusPx: 0,
      summary: 'Aman dipress · Siap cetak DTF.',
    };
  }

  const targetDpi = 150;
  const maxDim = 480;
  const desiredW = Math.max(16, Math.round((asset.widthCm / 2.54) * targetDpi));
  const desiredH = Math.max(16, Math.round((asset.heightCm / 2.54) * targetDpi));
  const scale = Math.min(1, maxDim / Math.max(desiredW, desiredH));
  const w = Math.max(16, Math.round(desiredW * scale));
  const h = Math.max(16, Math.round(desiredH * scale));
  const effectiveDpi = targetDpi * scale;

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      riskLevel: 'aman',
      minStrokeMm: 0.8,
      dropoutRiskPixels: 0,
      dropoutRiskPercent: 0,
      softShadowPixels: 0,
      softShadowPercent: 0,
      totalForegroundPixels: 1,
      chokeRadiusPx: 0,
      summary: 'Aman dipress · Siap cetak DTF.',
    };
  }
  ctx.drawImage(asset.canvas, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  return analyzeDtfPreflightFromRgba({
    rgba,
    width: w,
    height: h,
    effectiveDpi,
    spotConfig,
    exportDpi,
  }).report;
}

export function renderPreflightRiskOverlayCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  spotConfig: SpotWhiteConfig,
  effectiveDpi: number,
  exportDpi = 300
): DtfPreflightReport {
  const w = Math.max(1, sourceCanvas.width);
  const h = Math.max(1, sourceCanvas.height);
  targetCanvas.width = w;
  targetCanvas.height = h;

  const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const tCtx = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx || !tCtx) {
    return {
      riskLevel: 'aman',
      minStrokeMm: 0,
      dropoutRiskPixels: 0,
      dropoutRiskPercent: 0,
      softShadowPixels: 0,
      softShadowPercent: 0,
      totalForegroundPixels: 0,
      chokeRadiusPx: 0,
      summary: 'Gagal membaca piksel desain.',
    };
  }

  const srcData = sCtx.getImageData(0, 0, w, h);
  const { report, riskMap } = analyzeDtfPreflightFromRgba({
    rgba: srcData.data,
    width: w,
    height: h,
    effectiveDpi,
    spotConfig,
    exportDpi,
  });

  const out = tCtx.createImageData(w, h);
  const s = srcData.data;
  const o = out.data;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const risk = riskMap[i];
    if (risk === 1) {
      // High-visibility crimson highlight for thin-line dropout risk
      o[idx] = Math.round(s[idx] * 0.25 + 239 * 0.75);
      o[idx + 1] = Math.round(s[idx + 1] * 0.25 + 68 * 0.75);
      o[idx + 2] = Math.round(s[idx + 2] * 0.25 + 68 * 0.75);
      o[idx + 3] = 240;
    } else if (risk === 2) {
      // Amber highlight for soft semi-transparent shadow / fringe
      o[idx] = Math.round(s[idx] * 0.25 + 245 * 0.75);
      o[idx + 1] = Math.round(s[idx + 1] * 0.25 + 158 * 0.75);
      o[idx + 2] = Math.round(s[idx + 2] * 0.25 + 11 * 0.75);
      o[idx + 3] = 230;
    } else {
      // Dimmed safe artwork context
      o[idx] = Math.round(s[idx] * 0.45);
      o[idx + 1] = Math.round(s[idx + 1] * 0.45);
      o[idx + 2] = Math.round(s[idx + 2] * 0.45);
      o[idx + 3] = s[idx + 3];
    }
  }

  tCtx.putImageData(out, 0, 0);
  return report;
}

export function createMitigatedAssetCanvas(
  sourceCanvas: HTMLCanvasElement,
  action: 'thicken_lines' | 'harden_alpha'
): HTMLCanvasElement {
  const outCanvas = document.createElement('canvas');
  outCanvas.width = sourceCanvas.width;
  outCanvas.height = sourceCanvas.height;
  const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const oCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx || !oCtx) {
    return sourceCanvas;
  }
  const img = sCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const fixedRgba =
    action === 'thicken_lines'
      ? applyThinLineBoostToRgba(img.data, sourceCanvas.width, sourceCanvas.height, 1)
      : applyAlphaHardenToRgba(img.data, sourceCanvas.width, sourceCanvas.height);
  const outImg = new ImageData(new Uint8ClampedArray(fixedRgba), sourceCanvas.width, sourceCanvas.height);
  oCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}
