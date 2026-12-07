import type {
  ColorCalibrationConfig,
  ColorCalibrationPresetId,
} from '../types/dtf';

export const DEFAULT_COLOR_CALIBRATION: ColorCalibrationConfig = {
  enabled: false,
  preset: 'neutral',
  brightness: 0,
  contrast: 0,
  gamma: 1,
  saturation: 0,
  cyanOffset: 0,
  magentaOffset: 0,
  yellowOffset: 0,
  blackOffset: 0,
  blueDePurple: 0,
  totalInkLimitPercent: 400,
  iccMode: 'built_in_srgb',
  customIccMeta: null,
};

export const COLOR_CALIBRATION_PRESETS: Record<
  Exclude<ColorCalibrationPresetId, 'custom'>,
  {
    label: string;
    description: string;
    patch: Omit<ColorCalibrationConfig, 'iccMode' | 'customIccMeta'>;
  }
> = {
  neutral: {
    label: 'Netral (Asli Desain)',
    description: 'Warna persis seperti file desain asli tanpa modifikasi.',
    patch: {
      enabled: false,
      preset: 'neutral',
      brightness: 0,
      contrast: 0,
      gamma: 1,
      saturation: 0,
      cyanOffset: 0,
      magentaOffset: 0,
      yellowOffset: 0,
      blackOffset: 0,
      blueDePurple: 0,
      totalInkLimitPercent: 400,
    },
  },
  dtf_vivid: {
    label: 'DTF Vivid & Biru Anti-Ungu',
    description:
      'Menajamkan kontras & saturasi serta mengurangi Magenta di warna biru tua agar biru tidak tercetak ungu.',
    patch: {
      enabled: true,
      preset: 'dtf_vivid',
      brightness: 2,
      contrast: 6,
      gamma: 1.04,
      saturation: 12,
      cyanOffset: 2,
      magentaOffset: -4,
      yellowOffset: 0,
      blackOffset: -2,
      blueDePurple: 45,
      totalInkLimitPercent: 290,
    },
  },
  dtf_bright_skin: {
    label: 'DTF Terang & Skin Tone Aman',
    description:
      'Mengangkat midtone & menjaga batas tinta (TIL 265%) agar foto, wajah, dan area gelap tidak kusam/ngeblok.',
    patch: {
      enabled: true,
      preset: 'dtf_bright_skin',
      brightness: 6,
      contrast: 2,
      gamma: 1.12,
      saturation: 4,
      cyanOffset: -3,
      magentaOffset: 0,
      yellowOffset: 2,
      blackOffset: -8,
      blueDePurple: 30,
      totalInkLimitPercent: 265,
    },
  },
};

export function normalizeColorCalibration(
  cfg?: ColorCalibrationConfig | null
): ColorCalibrationConfig {
  return {
    ...DEFAULT_COLOR_CALIBRATION,
    ...(cfg || {}),
  };
}

export function isColorAdjustmentActive(cfg?: ColorCalibrationConfig | null): boolean {
  if (!cfg || !cfg.enabled) return false;
  return (
    cfg.brightness !== 0 ||
    cfg.contrast !== 0 ||
    Math.abs(cfg.gamma - 1) > 0.005 ||
    cfg.saturation !== 0 ||
    cfg.cyanOffset !== 0 ||
    cfg.magentaOffset !== 0 ||
    cfg.yellowOffset !== 0 ||
    cfg.blackOffset !== 0 ||
    cfg.blueDePurple > 0 ||
    cfg.totalInkLimitPercent < 399
  );
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/**
 * Applies brightness, contrast, gamma, saturation, CMYK balance simulation,
 * and blue anti-purple compensation in RGB [0..255] space.
 */
export function calibrateRgbTuple(
  rIn: number,
  gIn: number,
  bIn: number,
  cfg: ColorCalibrationConfig
): [number, number, number] {
  let r = rIn / 255;
  let g = gIn / 255;
  let b = bIn / 255;

  // 1. Brightness (-30..+30 -> -0.18..+0.18)
  if (cfg.brightness !== 0) {
    const bShift = (cfg.brightness / 30) * 0.16;
    r += bShift;
    g += bShift;
    b += bShift;
  }

  // 2. Gamma / Midtone
  const safeGamma = Math.max(0.5, Math.min(1.8, cfg.gamma || 1));
  if (Math.abs(safeGamma - 1) > 0.005) {
    const invGamma = 1 / safeGamma;
    r = Math.pow(clamp01(r), invGamma);
    g = Math.pow(clamp01(g), invGamma);
    b = Math.pow(clamp01(b), invGamma);
  } else {
    r = clamp01(r);
    g = clamp01(g);
    b = clamp01(b);
  }

  // 3. Contrast (-30..+30)
  if (cfg.contrast !== 0) {
    const factor = 1 + (cfg.contrast / 30) * 0.45;
    r = clamp01((r - 0.5) * factor + 0.5);
    g = clamp01((g - 0.5) * factor + 0.5);
    b = clamp01((b - 0.5) * factor + 0.5);
  }

  // 4. Saturation (-40..+40)
  if (cfg.saturation !== 0) {
    const satScale = 1 + cfg.saturation / 55;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = clamp01(lum + (r - lum) * satScale);
    g = clamp01(lum + (g - lum) * satScale);
    b = clamp01(lum + (b - lum) * satScale);
  }

  // 5. Blue Anti-Purple Compensation (pulls purplish royal blue toward true cyan-blue)
  if (cfg.blueDePurple > 0) {
    const blueDominance = b - Math.max(r, g);
    if (blueDominance > 0.03) {
      const strength = (cfg.blueDePurple / 100) * Math.min(1, blueDominance * 2.1);
      // Lifting green slightly and reducing red contamination eliminates purple cast
      r = clamp01(r * (1 - 0.28 * strength));
      g = clamp01(g + (b - g) * (0.24 * strength));
    }
  }

  // 6. Complementary CMYK Channel Offsets
  if (cfg.cyanOffset !== 0) {
    r = clamp01(r - (cfg.cyanOffset / 100) * 0.75);
  }
  if (cfg.magentaOffset !== 0) {
    g = clamp01(g - (cfg.magentaOffset / 100) * 0.75);
  }
  if (cfg.yellowOffset !== 0) {
    b = clamp01(b - (cfg.yellowOffset / 100) * 0.75);
  }
  if (cfg.blackOffset !== 0) {
    const kShift = (cfg.blackOffset / 100) * 0.65;
    r = clamp01(r - kShift);
    g = clamp01(g - kShift);
    b = clamp01(b - kShift);
  }

  return [clamp255(r * 255), clamp255(g * 255), clamp255(b * 255)];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Applies smooth Black-Point Compensation (BPC) to sRGB pixels decoded from CMYK
 * sources (e.g. Photoshop CMYK PSD / DeviceCMYK PDF / CMYK JPEG) where pure K=100%
 * is decoded with a lifted coated-paper black floor (~RGB [44,46,53] or [35,31,32]).
 * Midtones, skin tones, and chromatic colors remain untouched.
 */
export function normalizeCmykDecodedPixel(
  rIn: number,
  gIn: number,
  bIn: number
): [number, number, number] {
  const r = clamp255(rIn);
  const g = clamp255(gIn);
  const b = clamp255(bIn);

  const maxRgb = Math.max(r, g, b);
  const minRgb = Math.min(r, g, b);
  const chroma = maxRgb - minRgb;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;

  if (lum >= 115 || chroma >= 44) {
    return [r, g, b];
  }

  const chromaW = 1 - smoothstep(10, 44, chroma);
  if (lum <= 47) {
    return [
      Math.round(r * (1 - chromaW)),
      Math.round(g * (1 - chromaW)),
      Math.round(b * (1 - chromaW)),
    ];
  }

  // Smoothly bridge lum 47..115 from 0 up to natural luminance without crushing 90% shadows
  const tRamp = (lum - 47) / (115 - 47);
  const lumW = 1 - tRamp;
  const w = lumW * chromaW;
  const bpFloor = 47 * w;
  const scale = 255 / Math.max(1, 255 - bpFloor);

  const r2 = clamp255((r - bpFloor) * scale);
  const g2 = clamp255((g - bpFloor) * scale);
  const b2 = clamp255((b - bpFloor) * scale);

  const neutPull = lumW * lumW * (1 - smoothstep(8, 22, chroma));
  const avg = 0.299 * r2 + 0.587 * g2 + 0.114 * b2;

  return [
    clamp255(r2 + (avg - r2) * neutPull),
    clamp255(g2 + (avg - g2) * neutPull),
    clamp255(b2 + (avg - b2) * neutPull),
  ];
}

export function normalizeCmykDecodedImageData(data: Uint8ClampedArray): void {
  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b] = normalizeCmykDecodedPixel(data[i], data[i + 1], data[i + 2]);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/**
 * Converts sRGB [0..255] to clean, high-density DTF CMYK [0..255].
 * Uses saturation-aware GCR to prevent K pepper noise in vivid colors,
 * locks pure/dark blacks (#000000..#231F20 and decoded CMYK K100) to solid K=255 without CMY cast,
 * prevents warm-shadow yellow amplification, and gates sub-threshold minor-channel dust.
 */
export function rgbToCleanDtfCmyk(
  rIn: number,
  gIn: number,
  bIn: number
): [number, number, number, number] {
  const rr = rIn < 0 ? 0 : rIn > 255 ? 255 : rIn;
  const gg = gIn < 0 ? 0 : gIn > 255 ? 255 : gIn;
  const bb = bIn < 0 ? 0 : bIn > 255 ? 255 : bIn;

  const maxRgb = Math.max(rr, gg, bb);
  const minRgb = Math.min(rr, gg, bb);
  const chroma255 = maxRgb - minRgb;
  const lum01 = (0.299 * rr + 0.587 * gg + 0.114 * bb) / 255;
  const lum255 = lum01 * 255;

  // 1. White / near-white highlight gate (zero speckle dots on white background)
  if (minRgb >= 250 && chroma255 <= 6) {
    return [0, 0, 0, 0];
  }

  // 2. Solid Black & CMYK K100 lock (covers #000000, SWOP #231F20, FOGRA39 #1D1D1B,
  //    and ag-psd/pdf.js DeviceCMYK K100 [44,46,53] + warm K100 blacks)
  if ((maxRgb <= 40 && chroma255 <= 12) || (lum255 <= 46.5 && chroma255 <= 10)) {
    return [0, 0, 0, 255];
  }

  // 3. Smooth DTF richness lift for mid-to-solid tones (keeps pastels & skin tones accurate)
  const boostDominantInk = (v: number): number => {
    if (v <= 0) return 0;
    if (v >= 0.945) return 1;
    if (v <= 0.32) return v;
    const w = Math.min(1, (v - 0.32) / 0.28);
    const boosted = Math.pow(v / 0.945, 0.85);
    return v + (boosted - v) * w;
  };

  const neutralKRaw = clamp01(1 - lum01);
  let neutralK = boostDominantInk(Math.min(1, neutralKRaw * 1.04));
  if (lum255 <= 46.5) {
    neutralK = 1;
  } else if (lum255 < 110) {
    // Smooth shadow density curve bridging CMYK K100 into neutral gray ramp
    const shadowT = 1 - (lum255 - 46.5) / (110 - 46.5);
    neutralK = neutralK + (1 - neutralK) * (shadowT * shadowT * 0.42);
  }

  if (chroma255 <= 4) {
    const outK = clamp255(neutralK * 255);
    return [0, 0, 0, outK <= 4 ? 0 : outK >= 251 ? 255 : outK];
  }

  const rf = rr / 255;
  const gf = gg / 255;
  const bf = bb / 255;

  const c0 = 1 - rf;
  const m0 = 1 - gf;
  const y0 = 1 - bf;

  const minCmy = Math.min(c0, m0, y0);
  const maxCmy = Math.max(c0, m0, y0);
  const chroma01 = maxCmy - minCmy;

  // 4. Saturation-aware GCR: keep K out of bright vivid hues
  const gcrStart = 0.03 + 0.19 * chroma01;
  let k = minCmy <= gcrStart ? 0 : (minCmy - gcrStart) / (1 - gcrStart);
  const invK = k >= 0.996 ? 0.004 : 1 - k;

  let c = k >= 0.996 ? 0 : Math.max(0, (c0 - k) / invK);
  let m = k >= 0.996 ? 0 : Math.max(0, (m0 - k) / invK);
  let y = k >= 0.996 ? 0 : Math.max(0, (y0 - k) / invK);

  // 5. Opposite-channel noise suppression + dominant ink density lift
  // Only boost dominant CMY channel when the color actually has meaningful chroma;
  // prevents amplifying minor warm/yellow tints inside dark blacks!
  const minCh = Math.min(c, m, y);
  const maxCh = Math.max(c, m, y);
  const spanCh = Math.max(0.001, maxCh - minCh);
  const dustFloor = chroma01 > 0.35 ? 0.096 * chroma01 : 0.018;
  const dustZero = dustFloor * 0.88;
  const vividBoostWeight = clamp01((chroma01 - 0.08) / 0.16);

  const shapeChannel = (ch: number): number => {
    if (ch <= dustZero) return 0;
    if (ch <= dustFloor) {
      const t = (ch - dustZero) / Math.max(1e-5, dustFloor - dustZero);
      return ch * t;
    }
    const rel = (ch - minCh) / spanCh;
    if (rel < 0.22 || vividBoostWeight <= 0) {
      return ch;
    }
    const boosted = boostDominantInk(ch);
    return ch + (boosted - ch) * vividBoostWeight;
  };

  c = shapeChannel(c);
  m = shapeChannel(m);
  y = shapeChannel(y);
  if (k > 0) {
    k = boostDominantInk(k);
  }

  // Deep shadow low-chroma stabilization: avoids 1/(1-k) magnifying tiny warm RGB deltas into yellow ink
  const shadowNeutralEnd = lum255 < 85 ? 16 + 10 * (1 - lum255 / 85) : 16;
  if (chroma255 < shadowNeutralEnd) {
    const cw = (chroma255 - 4) / (shadowNeutralEnd - 4);
    const damped = cw * cw;
    c *= damped;
    m *= damped;
    y *= damped;
    k = neutralK + (k - neutralK) * cw;
  }

  const outC = clamp255(c * 255);
  const outM = clamp255(m * 255);
  const outY = clamp255(y * 255);
  const outK = clamp255(k * 255);

  return [
    outC <= 4 ? 0 : outC >= 251 ? 255 : outC,
    outM <= 4 ? 0 : outM >= 251 ? 255 : outM,
    outY <= 4 ? 0 : outY >= 251 ? 255 : outY,
    outK <= 4 ? 0 : outK >= 251 ? 255 : outK,
  ];
}

/**
 * Converts sRGB [0..255] to calibrated DTF CMYK [0..255] applying
 * tonal curve, C/M/Y/K channel balance, anti-purple blue trim, and Total Ink Limit (TIL).
 */
export function calibrateRgbToCmyk(
  rIn: number,
  gIn: number,
  bIn: number,
  cfg?: ColorCalibrationConfig | null
): [number, number, number, number] {
  const active = isColorAdjustmentActive(cfg);
  let r = rIn;
  let g = gIn;
  let b = bIn;

  const maxIn = Math.max(rIn, gIn, bIn);
  const minIn = Math.min(rIn, gIn, bIn);
  const chromaIn = maxIn - minIn;
  const lumIn = 0.299 * rIn + 0.587 * gIn + 0.114 * bIn;
  const isSourceSolidBlack =
    (maxIn <= 40 && chromaIn <= 12) || (lumIn <= 46.5 && chromaIn <= 10);

  if (active && cfg && !isSourceSolidBlack) {
    // Apply tone + saturation in RGB first (without double-applying CMYK offsets)
    const toneOnly: ColorCalibrationConfig = {
      ...cfg,
      cyanOffset: 0,
      magentaOffset: 0,
      yellowOffset: 0,
      blackOffset: 0,
      blueDePurple: 0,
    };
    [r, g, b] = calibrateRgbTuple(rIn, gIn, bIn, toneOnly);
  }

  const [baseC, baseM, baseY, baseK] = isSourceSolidBlack
    ? ([0, 0, 0, 255] as [number, number, number, number])
    : rgbToCleanDtfCmyk(r, g, b);
  if (!active || !cfg) {
    return [baseC, baseM, baseY, baseK];
  }

  let c = baseC / 255;
  let m = baseM / 255;
  let y = baseY / 255;
  let k = baseK / 255;

  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;

  // Blue Anti-Purple directly trims Magenta inside blue-dominant shades
  if (cfg.blueDePurple > 0 && !isSourceSolidBlack) {
    const blueDom = bf - Math.max(rf, gf);
    if (blueDom > 0.03) {
      const strength = (cfg.blueDePurple / 100) * Math.min(1, blueDom * 2.1);
      m = clamp01(m * (1 - 0.42 * strength));
      c = clamp01(c + 0.06 * strength);
    }
  }

  // Channel Balance offsets (-30..+30%) scaled proportionally where ink is present (plus light floor)
  const applyInkOffset = (ink: number, offsetPct: number) => {
    if (offsetPct === 0) return ink;
    if (offsetPct > 0) {
      return clamp01(ink + (offsetPct / 100) * (0.35 + 0.65 * ink));
    }
    return clamp01(ink * (1 + offsetPct / 100));
  };

  if (!(baseC === 0 && baseM === 0 && baseY === 0 && baseK >= 250)) {
    c = applyInkOffset(c, cfg.cyanOffset);
    m = applyInkOffset(m, cfg.magentaOffset);
    y = applyInkOffset(y, cfg.yellowOffset);
  }
  k = applyInkOffset(k, cfg.blackOffset);

  // Total Ink Limit (TIL): 220%..400% -> 2.20..4.00
  const tilLimit = Math.max(2.0, Math.min(4.0, (cfg.totalInkLimitPercent || 400) / 100));
  const totalInk = c + m + y + k;
  if (totalInk > tilLimit && totalInk > 0.001) {
    const cmySum = c + m + y;
    const maxCmyAllowed = Math.max(0, tilLimit - k);
    if (cmySum > maxCmyAllowed && cmySum > 0.001) {
      const cmyScale = maxCmyAllowed / cmySum;
      c *= cmyScale;
      m *= cmyScale;
      y *= cmyScale;
    }
    const afterTotal = c + m + y + k;
    if (afterTotal > tilLimit) {
      const allScale = tilLimit / afterTotal;
      c *= allScale;
      m *= allScale;
      y *= allScale;
      k *= allScale;
    }
  }

  const outC = clamp255(c * 255);
  const outM = clamp255(m * 255);
  const outY = clamp255(y * 255);
  const outK = clamp255(k * 255);
  return [
    outC <= 4 ? 0 : outC,
    outM <= 4 ? 0 : outM,
    outY <= 4 ? 0 : outY,
    outK <= 4 ? 0 : outK,
  ];
}

export function calibrateRgbToCmykWithIcc(
  rIn: number,
  gIn: number,
  bIn: number,
  cfg: ColorCalibrationConfig | null | undefined,
  iccSample: (r: number, g: number, b: number) => [number, number, number, number]
): [number, number, number, number] {
  const active = isColorAdjustmentActive(cfg);
  let r = rIn;
  let g = gIn;
  let b = bIn;

  if (active && cfg) {
    const toneOnly: ColorCalibrationConfig = {
      ...cfg,
      cyanOffset: 0,
      magentaOffset: 0,
      yellowOffset: 0,
      blackOffset: 0,
      blueDePurple: 0,
    };
    [r, g, b] = calibrateRgbTuple(rIn, gIn, bIn, toneOnly);
  }

  const [cRaw, mRaw, yRaw, kRaw] = iccSample(r, g, b);
  if (!active || !cfg) {
    return [
      cRaw <= 4 ? 0 : cRaw,
      mRaw <= 4 ? 0 : mRaw,
      yRaw <= 4 ? 0 : yRaw,
      kRaw <= 4 ? 0 : kRaw,
    ];
  }

  let c = cRaw / 255;
  let m = mRaw / 255;
  let y = yRaw / 255;
  let k = kRaw / 255;

  if (cfg.blueDePurple > 0) {
    const rf = r / 255;
    const gf = g / 255;
    const bf = b / 255;
    const blueDom = bf - Math.max(rf, gf);
    if (blueDom > 0.03) {
      const strength = (cfg.blueDePurple / 100) * Math.min(1, blueDom * 2.1);
      m = clamp01(m * (1 - 0.42 * strength));
      c = clamp01(c + 0.06 * strength);
    }
  }

  const applyInkOffset = (ink: number, offsetPct: number) => {
    if (offsetPct === 0) return ink;
    if (offsetPct > 0) {
      return clamp01(ink + (offsetPct / 100) * (0.35 + 0.65 * ink));
    }
    return clamp01(ink * (1 + offsetPct / 100));
  };

  c = applyInkOffset(c, cfg.cyanOffset);
  m = applyInkOffset(m, cfg.magentaOffset);
  y = applyInkOffset(y, cfg.yellowOffset);
  k = applyInkOffset(k, cfg.blackOffset);

  const tilLimit = Math.max(2.0, Math.min(4.0, (cfg.totalInkLimitPercent || 400) / 100));
  const totalInk = c + m + y + k;
  if (totalInk > tilLimit && totalInk > 0.001) {
    const cmySum = c + m + y;
    const maxCmyAllowed = Math.max(0, tilLimit - k);
    if (cmySum > maxCmyAllowed && cmySum > 0.001) {
      const cmyScale = maxCmyAllowed / cmySum;
      c *= cmyScale;
      m *= cmyScale;
      y *= cmyScale;
    }
    const afterTotal = c + m + y + k;
    if (afterTotal > tilLimit) {
      const allScale = tilLimit / afterTotal;
      c *= allScale;
      m *= allScale;
      y *= allScale;
      k *= allScale;
    }
  }

  const outC = clamp255(c * 255);
  const outM = clamp255(m * 255);
  const outY = clamp255(y * 255);
  const outK = clamp255(k * 255);
  return [
    outC <= 4 ? 0 : outC,
    outM <= 4 ? 0 : outM,
    outY <= 4 ? 0 : outY,
    outK <= 4 ? 0 : outK,
  ];
}

export function applyColorCalibrationToImageData(
  data: Uint8ClampedArray,
  cfg?: ColorCalibrationConfig | null
): void {
  if (!cfg || !isColorAdjustmentActive(cfg)) return;
  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b] = calibrateRgbTuple(data[i], data[i + 1], data[i + 2], cfg);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}
