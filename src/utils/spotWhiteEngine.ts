import type { SpotPreviewLayerMode, SpotWhiteConfig } from '../types/dtf';

const INF = 1e9;

export function resolveChokeRadiusPx(
  config: SpotWhiteConfig,
  targetDpi: number,
  referenceExportDpi = targetDpi
): number {
  if (config.chokeUnit === 'px') {
    const px = Math.max(0, config.chokePx ?? 2);
    const refDpi = Math.max(1, referenceExportDpi);
    return px * (targetDpi / refDpi);
  }
  return Math.max(0, (config.chokeMm / 25.4) * targetDpi);
}

export function resolveChokeMm(config: SpotWhiteConfig, exportDpi = 300): number {
  if (config.chokeUnit === 'px') {
    const px = Math.max(0, config.chokePx ?? 2);
    return Number(((px / Math.max(1, exportDpi)) * 25.4).toFixed(2));
  }
  return Math.max(0, config.chokeMm);
}

export function resolveChokePx(config: SpotWhiteConfig, exportDpi = 300): number {
  if (config.chokeUnit === 'px') {
    return Math.max(0, config.chokePx ?? 2);
  }
  return Number(((config.chokeMm / 25.4) * exportDpi).toFixed(2));
}

/**
 * 1D Squared Euclidean Distance Transform (Felzenszwalb & Huttenlocher, O(N)).
 */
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

/**
 * Computes exact Euclidean distance from every opaque pixel to the nearest
 * transparent pixel, then applies smooth circular contract/choke erosion.
 */
export function computeSpotWhiteMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: SpotWhiteConfig,
  dpi: number,
  referenceExportDpi = dpi
): Uint8Array {
  const total = width * height;
  const mask = new Uint8Array(total);
  const threshold = Math.max(1, Math.min(254, config.alphaThreshold));
  const excludePureWhite = config.mode === 'exclude_pure_white';
  const densityScale = Math.max(0, Math.min(1, config.whiteDensityPercent / 100));

  // Build binary foreground mask (1 = ink needed, 0 = outside)
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const a = rgba[idx + 3];
    if (a < threshold) continue;
    if (excludePureWhite && rgba[idx] >= 246 && rgba[idx + 1] >= 246 && rgba[idx + 2] >= 246) {
      continue;
    }
    mask[i] = 1;
  }

  const radiusPx = resolveChokeRadiusPx(config, dpi, referenceExportDpi);
  if (radiusPx <= 0.05) {
    const out = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (!mask[i]) continue;
      const a = rgba[i * 4 + 3];
      out[i] = Math.round(a * densityScale);
    }
    return out;
  }

  // Distance grid: 0 at background pixels, INF inside foreground
  const grid = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    grid[i] = mask[i] ? INF : 0;
  }

  const maxDim = Math.max(width, height);
  const f = new Float32Array(maxDim);
  const d = new Float32Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float32Array(maxDim + 1);

  // Transform columns
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      f[y] = grid[y * width + x];
    }
    edt1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) {
      grid[y * width + x] = d[y];
    }
  }

  // Transform rows
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      f[x] = grid[rowOff + x];
    }
    edt1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) {
      grid[rowOff + x] = d[x];
    }
  }

  // Erode by radiusPx with 1px smooth anti-aliased falloff
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (!mask[i]) continue;
    const dist = Math.sqrt(grid[i]);
    // Distance 1.0 is the outermost foreground pixel adjacent to transparent background.
    // Subtracting radiusPx cleanly removes N outer pixels (e.g. radiusPx=2 removes dist 1 & 2, keeping dist >= 3 at 100%).
    const remaining = dist - radiusPx;
    if (remaining <= 0) continue;
    const edgeAlpha = remaining >= 1 ? 1 : remaining;
    const srcAlpha = rgba[i * 4 + 3] / 255;
    out[i] = Math.min(255, Math.max(0, Math.round(edgeAlpha * srcAlpha * densityScale * 255)));
  }

  return out;
}

/**
 * Renders an inspection preview canvas showing CMYK artwork, Spot White Magenta overlay,
 * Spot White W1 grayscale channel, or Dark Garment heat-press simulation.
 */
export function renderSpotInspectionCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  config: SpotWhiteConfig,
  mode: SpotPreviewLayerMode,
  effectivePreviewDpi: number,
  referenceExportDpi = 300
): { coveragePercent: number; chokedPixelsRemoved: number; radiusPx: number } {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  targetCanvas.width = w;
  targetCanvas.height = h;

  const sCtx = sourceCanvas.getContext('2d');
  const tCtx = targetCanvas.getContext('2d');
  if (!sCtx || !tCtx) {
    return { coveragePercent: 0, chokedPixelsRemoved: 0, radiusPx: 0 };
  }

  const srcImg = sCtx.getImageData(0, 0, w, h);
  const rgba = srcImg.data;
  const whiteMask = computeSpotWhiteMask(
    rgba,
    w,
    h,
    config,
    effectivePreviewDpi,
    referenceExportDpi
  );
  const outImg = tCtx.createImageData(w, h);
  const out = outImg.data;

  let opaquePixels = 0;
  let whitePixels = 0;
  const threshold = Math.max(1, Math.min(254, config.alphaThreshold));

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const a = rgba[idx + 3];
    const wVal = whiteMask[i];

    if (a >= threshold) opaquePixels++;
    if (wVal > 0) whitePixels++;

    if (mode === 'composite_cmyk') {
      out[idx] = r;
      out[idx + 1] = g;
      out[idx + 2] = b;
      out[idx + 3] = a;
    } else if (mode === 'spot_white_only') {
      // Show Spot White ink density on transparent film checkerboard (0 = empty transparent film)
      out[idx] = 255;
      out[idx + 1] = 255;
      out[idx + 2] = 255;
      out[idx + 3] = wVal;
    } else if (mode === 'overlay_magenta') {
      if (a < 8 && wVal === 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      } else if (wVal > 0) {
        // Blend original color with Spot Magenta (#EC4899) to visualize W1 coverage
        const blend = 0.58 * (wVal / 255);
        out[idx] = Math.round(r * (1 - blend) + 236 * blend);
        out[idx + 1] = Math.round(g * (1 - blend) + 72 * blend);
        out[idx + 2] = Math.round(b * (1 - blend) + 153 * blend);
        out[idx + 3] = Math.max(a, wVal);
      } else {
        // Fringe pixels where color prints WITHOUT white underbase (choke margin!)
        out[idx] = 56;
        out[idx + 1] = 189;
        out[idx + 2] = 248;
        out[idx + 3] = Math.max(180, a);
      }
    } else {
      // press_simulation: dark cotton fabric (#0F1115) with white ink underbase + top ink
      const bgR = 15;
      const bgG = 17;
      const bgB = 21;
      const wNorm = wVal / 255;
      const aNorm = a / 255;
      // White ink layer on dark fabric, then color printed over white underbase
      const underR = bgR * (1 - wNorm) + 250 * wNorm;
      const underG = bgG * (1 - wNorm) + 250 * wNorm;
      const underB = bgB * (1 - wNorm) + 252 * wNorm;

      // Without white underbase on dark cotton, color ink looks 75% darker
      const inkSupport = 0.25 + 0.75 * wNorm;
      const topR = r * inkSupport;
      const topG = g * inkSupport;
      const topB = b * inkSupport;

      out[idx] = Math.round(underR * (1 - aNorm) + topR * aNorm);
      out[idx + 1] = Math.round(underG * (1 - aNorm) + topG * aNorm);
      out[idx + 2] = Math.round(underB * (1 - aNorm) + topB * aNorm);
      out[idx + 3] = 255;
    }
  }

  tCtx.putImageData(outImg, 0, 0);

  return {
    coveragePercent: w * h > 0 ? Number(((whitePixels / (w * h)) * 100).toFixed(1)) : 0,
    chokedPixelsRemoved: Math.max(0, opaquePixels - whitePixels),
    radiusPx: Number(resolveChokeRadiusPx(config, referenceExportDpi, referenceExportDpi).toFixed(2)),
  };
}
