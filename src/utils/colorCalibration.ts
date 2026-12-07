import type {
  ColorCalibrationConfig,
  ColorCalibrationPresetId,
  CustomIccMetadata,
  DeepBlackMode,
} from '../types/dtf';
import type { BakedRgbToCmykLut } from './iccProfile';
import { sampleBakedRgbToCmykLut } from './iccProfile';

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
  richBlackMode: 'off',
  customIccMeta: null,
};

export const COLOR_CALIBRATION_PRESETS: Record<
  Exclude<ColorCalibrationPresetId, 'custom'>,
  {
    label: string;
    description: string;
    patch: Omit<ColorCalibrationConfig, 'iccMode' | 'customIccMeta' | 'richBlackMode'>;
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
    cfg.totalInkLimitPercent < 399 ||
    Boolean(cfg.richBlackMode && cfg.richBlackMode !== 'off')
  );
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

export function isSolidBlackForDtf(rIn: number, gIn: number, bIn: number): boolean {
  const maxIn = Math.max(rIn, gIn, bIn);
  const minIn = Math.min(rIn, gIn, bIn);
  const chromaIn = maxIn - minIn;
  const lumIn = 0.299 * rIn + 0.587 * gIn + 0.114 * bIn;
  return (
    (maxIn <= 40 && chromaIn <= 12) ||
    (maxIn <= 51 && chromaIn <= 10) ||
    (lumIn <= 48.5 && chromaIn <= 10)
  );
}

/**
 * Applies brightness, contrast, gamma, saturation, CMYK balance simulation,
 * and blue anti-purple compensation in RGB [0..255] space while keeping solid #000000 anchored.
 */
export function calibrateRgbTuple(
  rIn: number,
  gIn: number,
  bIn: number,
  cfg: ColorCalibrationConfig
): [number, number, number] {
  let srcR = rIn;
  let srcG = gIn;
  let srcB = bIn;

  // When Rich Black / Deep Black mode is active, also normalize CMYK-decoded blacks
  // (#231F20, #30292B, #2C2E35) down to #000000 for RGB exports (TIFF RGB + W1, PNG, PDF).
  if (cfg.richBlackMode && cfg.richBlackMode !== 'off') {
    [srcR, srcG, srcB] = normalizeCmykDecodedPixel(srcR, srcG, srcB);
  }

  const maxSrc = Math.max(srcR, srcG, srcB);
  const minSrc = Math.min(srcR, srcG, srcB);
  if (maxSrc <= 8 && maxSrc - minSrc <= 4 && cfg.blackOffset >= -10) {
    return [0, 0, 0];
  }

  let r = srcR / 255;
  let g = srcG / 255;
  let b = srcB / 255;

  // 1. Brightness (-30..+30 -> -0.18..+0.18), tapered near deep shadows so blacks don't wash out
  if (cfg.brightness !== 0) {
    const lumSrc = 0.299 * r + 0.587 * g + 0.114 * b;
    const shadowGuard = cfg.brightness > 0 ? smoothstep(0.03, 0.18, lumSrc) : 1;
    const bShift = (cfg.brightness / 30) * 0.16 * shadowGuard;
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

  if (lum >= 118 || chroma >= 44) {
    return [r, g, b];
  }

  const chromaW = 1 - smoothstep(11, 44, chroma);
  if (lum <= 50 || (maxRgb <= 54 && chroma <= 11)) {
    return [
      Math.round(r * (1 - chromaW)),
      Math.round(g * (1 - chromaW)),
      Math.round(b * (1 - chromaW)),
    ];
  }

  // Smoothly bridge lum 50..118 from 0 up to natural luminance without crushing 90% shadows
  const tRamp = (lum - 50) / (118 - 50);
  const lumW = 1 - tRamp;
  const w = lumW * chromaW;
  const bpFloor = 50 * w;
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
 * locks pure/dark blacks (#000000..#30292B/#231F20 and decoded CMYK K100) to solid K=255 without CMY cast,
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

  // 2. Solid Black & CMYK K100 lock (covers #000000, SWOP #231F20, Illustrator RGB/Preview #30292B,
  //    FOGRA39 #1D1D1B, and ag-psd/pdf.js DeviceCMYK K100 [44,46,53] + warm K100 blacks)
  if (isSolidBlackForDtf(rr, gg, bb)) {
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

const RICH_BLACK_TARGETS: Record<Exclude<DeepBlackMode, 'off'>, [number, number, number]> = {
  rich_dtf: [115 / 255, 90 / 255, 90 / 255],
  ultra_rich: [140 / 255, 115 / 255, 115 / 255],
};

function applyRichBlackToCmyk(
  rIn: number,
  gIn: number,
  bIn: number,
  cIn: number,
  mIn: number,
  yIn: number,
  kIn: number,
  cfg: ColorCalibrationConfig
): [number, number, number, number] {
  const mode = cfg.richBlackMode;
  if (!mode || mode === 'off') {
    return [cIn, mIn, yIn, kIn];
  }
  const minIn = Math.min(rIn, gIn, bIn);
  const maxIn = Math.max(rIn, gIn, bIn);
  const chroma = maxIn - minIn;
  if (minIn >= 250 && chroma <= 6) {
    return [0, 0, 0, 0];
  }

  const lum = 0.299 * rIn + 0.587 * gIn + 0.114 * bIn;
  if (lum >= 105 || chroma >= 28) {
    return [cIn, mIn, yIn, kIn];
  }

  const isDeepNeutral = (maxIn <= 36 && chroma <= 12) || (lum <= 38 && chroma <= 12);
  const w = isDeepNeutral
    ? 1
    : (1 - smoothstep(38, 105, lum)) * (1 - smoothstep(12, 28, chroma));
  if (w <= 0.001) {
    return [cIn, mIn, yIn, kIn];
  }

  const [baseC, baseM, baseY] = RICH_BLACK_TARGETS[mode];
  const offsetScale = 1 + (cfg.blackOffset || 0) / 100;
  const targetC = clamp01(baseC * offsetScale);
  const targetM = clamp01(baseM * offsetScale);
  const targetY = clamp01(baseY * offsetScale);

  const kOut = Math.max(kIn, kIn + (1 - kIn) * w);
  const cOut = Math.max(cIn, targetC * w);
  const mOut = Math.max(mIn, targetM * w);
  const yOut = Math.max(yIn, targetY * w);
  return [cOut, mOut, yOut, kOut];
}

/**
 * Converts sRGB [0..255] to calibrated DTF CMYK [0..255] applying
 * tonal curve, C/M/Y/K channel balance, anti-purple blue trim, Rich Black, and Total Ink Limit (TIL).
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

  const solidBlack = isSolidBlackForDtf(rIn, gIn, bIn);
  const isSourceSolidBlack = solidBlack;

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

  // Apply DTF Rich Black (C+M+Y+K) when explicitly enabled
  [c, m, y, k] = applyRichBlackToCmyk(rIn, gIn, bIn, c, m, y, k, cfg);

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

  [c, m, y, k] = applyRichBlackToCmyk(rIn, gIn, bIn, c, m, y, k, cfg);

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

function labLStarToSrgb255(lStar: number): number {
  const fy = (Math.max(0, Math.min(100, lStar)) + 16) / 116;
  const delta = 6 / 29;
  const y = fy > delta ? fy * fy * fy : 3 * delta * delta * (fy - 4 / 29);
  const srgb = y <= 0.0031308 ? 12.92 * y : 1.055 * Math.pow(y, 1 / 2.4) - 0.055;
  return clamp255(srgb * 255);
}

/**
 * Converts exported CMYK [0..255] values into a physical DTF film soft-proof RGB preview.
 * Models single-channel K100 charcoal reflectance (including measured ICC blackPoint L*)
 * vs deep jet density when K is backed by C+M+Y ink (Rich Black).
 */
export function cmykToDtfSoftProofRgb(
  c255: number,
  m255: number,
  y255: number,
  k255: number,
  customIccMeta?: CustomIccMetadata | null
): [number, number, number] {
  const c = c255 / 255;
  const m = m255 / 255;
  const y = y255 / 255;
  const k = k255 / 255;

  const baseR = (1 - c * 0.94) * (1 - k * 0.96) * 255;
  const baseG = (1 - m * 0.94) * (1 - k * 0.96) * 255;
  const baseB = (1 - y * 0.94) * (1 - k * 0.96) * 255;

  const measuredFloor =
    customIccMeta?.blackPointLStar && customIccMeta.blackPointLStar >= 8
      ? Math.min(58, Math.max(24, labLStarToSrgb255(customIccMeta.blackPointLStar)))
      : 32;
  const cmyBacking = clamp01((c + m + y) / (0.35 * 3));
  const floor = measuredFloor * (1 - 0.85 * cmyBacking) * k;

  return [
    clamp255(Math.max(floor, baseR)),
    clamp255(Math.max(floor, baseG)),
    clamp255(Math.max(floor, baseB)),
  ];
}

/**
 * Renders the DTF comparison preview for either the "Asli / K100" side or the
 * "Hasil Kalibrasi / ICC + Rich Black" side in ColorCalibrationModal.
 */
export function applyCalibrationPreviewToImageData(
  data: Uint8ClampedArray,
  cfg: ColorCalibrationConfig | null | undefined,
  bakedIccLut: BakedRgbToCmykLut | null | undefined,
  side: 'baseline' | 'calibrated'
): void {
  const hasRichBlack = Boolean(cfg?.enabled && cfg.richBlackMode && cfg.richBlackMode !== 'off');
  const useCustomIcc = Boolean(bakedIccLut && cfg?.iccMode === 'custom_icc');
  const active = isColorAdjustmentActive(cfg);

  if (side === 'baseline') {
    if (!hasRichBlack && !useCustomIcc) return;
    // Show matte Pure-K100 / lifted-ICC black floor ONLY on dark neutral blacks so bright colors stay pure
    const floorVal =
      cfg?.customIccMeta?.blackPointLStar && cfg.customIccMeta.blackPointLStar >= 8
        ? Math.min(54, Math.max(28, labLStarToSrgb255(cfg.customIccMeta.blackPointLStar)))
        : 34;
    const len = data.length;
    for (let i = 0; i < len; i += 4) {
      if (data[i + 3] === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const maxRgb = Math.max(r, g, b);
      const chroma = maxRgb - Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 56 && chroma < 16) {
        const w = (1 - smoothstep(18, 56, lum)) * (1 - smoothstep(4, 16, chroma));
        data[i] = clamp255(r + (floorVal - r) * w * 0.92);
        data[i + 1] = clamp255(g + (floorVal - g) * w * 0.92);
        data[i + 2] = clamp255(b + (floorVal - b) * w * 0.92);
      }
    }
    return;
  }

  // Calibrated / Right half
  if (!active && !useCustomIcc) return;

  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (useCustomIcc && bakedIccLut) {
      const [c, m, y, k] = calibrateRgbToCmykWithIcc(r, g, b, cfg, (sr, sg, sb) =>
        sampleBakedRgbToCmykLut(bakedIccLut, sr, sg, sb)
      );
      const [pr, pg, pb] = cmykToDtfSoftProofRgb(c, m, y, k, cfg?.customIccMeta);
      data[i] = pr;
      data[i + 1] = pg;
      data[i + 2] = pb;
    } else if (hasRichBlack && cfg) {
      const [rAdj, gAdj, bAdj] = calibrateRgbTuple(r, g, b, cfg);
      const [c, m, y, k] = calibrateRgbToCmyk(r, g, b, cfg);
      const maxRgb = Math.max(r, g, b);
      const chroma = maxRgb - Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 90 && chroma < 24) {
        const [pr, pg, pb] = cmykToDtfSoftProofRgb(c, m, y, k, null);
        const w = (1 - smoothstep(32, 90, lum)) * (1 - smoothstep(8, 24, chroma));
        data[i] = clamp255(rAdj + (pr - rAdj) * w);
        data[i + 1] = clamp255(gAdj + (pg - gAdj) * w);
        data[i + 2] = clamp255(bAdj + (pb - bAdj) * w);
      } else {
        data[i] = rAdj;
        data[i + 1] = gAdj;
        data[i + 2] = bAdj;
      }
    } else if (cfg) {
      const [rAdj, gAdj, bAdj] = calibrateRgbTuple(r, g, b, cfg);
      data[i] = rAdj;
      data[i + 1] = gAdj;
      data[i + 2] = bAdj;
    }
  }
}
