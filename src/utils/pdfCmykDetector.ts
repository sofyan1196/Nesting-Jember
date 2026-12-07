const CMYK_ASCII_NEEDLES = [
  '/DeviceCMYK',
  '/CalCMYK',
  'U.S. Web Coated',
  'Coated FOGRA',
  'Japan Color',
  'photoshop:ColorMode="4"',
  '<photoshop:ColorMode>4</photoshop:ColorMode>',
  '%%DocumentProcessColors:',
];

function containsAsciiNeedle(haystack: Uint8Array, start: number, end: number, needle: string): boolean {
  const nLen = needle.length;
  if (end - start < nLen) return false;
  const first = needle.charCodeAt(0);
  for (let i = start; i <= end - nLen; i++) {
    if (haystack[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < nLen; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function scanChunkForCmykMarkers(bytes: Uint8Array, start: number, end: number): boolean {
  for (const needle of CMYK_ASCII_NEEDLES) {
    if (needle === '%%DocumentProcessColors:') {
      if (!containsAsciiNeedle(bytes, start, end, needle)) continue;
      // Inspect up to 160 bytes following %%DocumentProcessColors: for Cyan/Magenta/Yellow/Black
      const idx = findAsciiOffset(bytes, start, end, needle);
      if (idx !== -1) {
        const lineEnd = Math.min(end, idx + 160);
        if (
          containsAsciiNeedle(bytes, idx, lineEnd, 'Black') ||
          containsAsciiNeedle(bytes, idx, lineEnd, 'Cyan') ||
          containsAsciiNeedle(bytes, idx, lineEnd, 'Magenta') ||
          containsAsciiNeedle(bytes, idx, lineEnd, 'Yellow')
        ) {
          return true;
        }
      }
      continue;
    }
    if (containsAsciiNeedle(bytes, start, end, needle)) {
      return true;
    }
  }
  return false;
}

function findAsciiOffset(
  haystack: Uint8Array,
  start: number,
  end: number,
  needle: string
): number {
  const nLen = needle.length;
  const first = needle.charCodeAt(0);
  for (let i = start; i <= end - nLen; i++) {
    if (haystack[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < nLen; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

/**
 * Scans both head (including Illustrator PostScript DSC header before %PDF-)
 * and tail (trailing XMP / trailer dictionaries) for CMYK declarations.
 */
export function rawBytesIndicateCmyk(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length === 0) return false;
  const headEnd = Math.min(bytes.length, 4 * 1024 * 1024);
  if (scanChunkForCmykMarkers(bytes, 0, headEnd)) {
    return true;
  }
  if (bytes.length > headEnd) {
    const tailStart = Math.max(headEnd - 512, bytes.length - 512 * 1024);
    if (scanChunkForCmykMarkers(bytes, tailStart, bytes.length)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks PDF/AI XMP metadata XML (extracted via pdfDoc.getMetadata()) for CMYK color mode.
 * Explicitly respects photoshop:ColorMode="3" (RGB) so Illustrator's default swatch
 * definitions in an RGB document do not cause false positives unless DeviceCMYK is present.
 */
export function xmpMetadataIndicatesCmyk(rawXmp?: string | null): boolean {
  if (!rawXmp) return false;
  if (/photoshop:ColorMode\s*=\s*["']4["']|<photoshop:ColorMode>\s*4\s*<\/photoshop:ColorMode>/i.test(rawXmp)) {
    return true;
  }
  if (/\/DeviceCMYK|OutputIntent.*CMYK|U\.S\.\s*Web\s*Coated|Coated\s*FOGRA|Japan\s*Color/i.test(rawXmp)) {
    return true;
  }
  const explicitlyRgb =
    /photoshop:ColorMode\s*=\s*["']3["']|<photoshop:ColorMode>\s*3\s*<\/photoshop:ColorMode>/i.test(
      rawXmp
    );
  if (explicitlyRgb) {
    return false;
  }
  return /xmpTPg:mode\s*=\s*["']CMYK["']|<xmpTPg:mode>\s*CMYK\s*<\/xmpTPg:mode>/i.test(rawXmp);
}

// Colorimetric RGB values that pdf.js and Adobe CMYK->RGB produce for pure K=100% (C0 M0 Y0 K100)
const KNOWN_CMYK_K100_HEXES = new Set([
  '#2c2e35', // pdf.js DeviceCMYK fallback (44, 46, 53)
  '#231f20', // Adobe SWOP v2 K100 (35, 31, 32)
  '#30292b', // Adobe Illustrator RGB/Preview CMYK K100 (48, 41, 43)
  '#1d1d1b', // Coated FOGRA39 K100 (29, 29, 27)
  '#221e1f', // SWOP variant (34, 30, 31)
]);

export interface PdfOpsSubset {
  setFillCMYKColor?: number;
  setStrokeCMYKColor?: number;
  setFillColorSpace?: number;
  setStrokeColorSpace?: number;
  setFillRGBColor?: number;
  setStrokeRGBColor?: number;
  setFillColor?: number;
  setStrokeColor?: number;
  setFillColorN?: number;
  setStrokeColorN?: number;
}

const DEFAULT_PDF_OPS: Required<PdfOpsSubset> = {
  setFillColorSpace: 50, // fallback note: pdfjs OPS uses 50=strokeCS, 51=fillCS; callers pass pdfjsLib.OPS
  setStrokeColorSpace: 51,
  setStrokeColor: 52,
  setStrokeColorN: 53,
  setFillColor: 54,
  setFillColorN: 55,
  setStrokeRGBColor: 58,
  setFillRGBColor: 59,
  setStrokeCMYKColor: 60,
  setFillCMYKColor: 61,
};

function isKnownCmykBlackArg(arg: unknown): boolean {
  if (!Array.isArray(arg) || arg.length === 0) return false;
  const first = arg[0];
  if (typeof first === 'string') {
    return KNOWN_CMYK_K100_HEXES.has(first.trim().toLowerCase());
  }
  if (
    arg.length >= 3 &&
    typeof arg[0] === 'number' &&
    typeof arg[1] === 'number' &&
    typeof arg[2] === 'number'
  ) {
    const [r, g, b] = arg as number[];
    const matchesTuple = (tr: number, tg: number, tb: number) =>
      Math.abs(r - tr) <= 2 && Math.abs(g - tg) <= 2 && Math.abs(b - tb) <= 2;
    return (
      matchesTuple(44, 46, 53) ||
      matchesTuple(35, 31, 32) ||
      matchesTuple(48, 41, 43) ||
      matchesTuple(29, 29, 27)
    );
  }
  return false;
}

/**
 * Inspects pdf.js operator list for explicit CMYK operators, CMYK color spaces,
 * or pdf.js's pre-converted DeviceCMYK K100 RGB fill/stroke colors (#2c2e35, #231f20, #30292b).
 */
export function pdfOpListUsesCmyk(
  opList: { fnArray?: number[]; argsArray?: unknown[] },
  ops?: PdfOpsSubset
): boolean {
  const fns = opList.fnArray;
  const args = opList.argsArray;
  if (!fns) return false;

  const fillCmyk = ops?.setFillCMYKColor ?? DEFAULT_PDF_OPS.setFillCMYKColor;
  const strokeCmyk = ops?.setStrokeCMYKColor ?? DEFAULT_PDF_OPS.setStrokeCMYKColor;
  const fillCs = ops?.setFillColorSpace ?? 51;
  const strokeCs = ops?.setStrokeColorSpace ?? 50;
  const fillRgb = ops?.setFillRGBColor ?? 59;
  const strokeRgb = ops?.setStrokeRGBColor ?? 58;
  const fillGeneric = ops?.setFillColor ?? 54;
  const strokeGeneric = ops?.setStrokeColor ?? 52;
  const fillN = ops?.setFillColorN ?? 55;
  const strokeN = ops?.setStrokeColorN ?? 53;

  for (let i = 0; i < fns.length; i++) {
    const fn = fns[i];
    if (fn === fillCmyk || fn === strokeCmyk) {
      return true;
    }
    const arg = args?.[i];
    if ((fn === fillCs || fn === strokeCs) && arg) {
      if (
        arg === 'DeviceCMYK' ||
        (Array.isArray(arg) &&
          (arg[0] === 'DeviceCMYK' ||
            (arg[0] === 'ICCBased' && Number(arg[1]) === 4)))
      ) {
        return true;
      }
    }
    if ((fn === fillRgb || fn === strokeRgb) && isKnownCmykBlackArg(arg)) {
      return true;
    }
    if (
      (fn === fillGeneric || fn === strokeGeneric || fn === fillN || fn === strokeN) &&
      Array.isArray(arg) &&
      arg.length === 4 &&
      arg.every((v) => typeof v === 'number' && v >= 0 && v <= 1)
    ) {
      return true;
    }
  }
  return false;
}

function nearTuple(r: number, g: number, b: number, tr: number, tg: number, tb: number, tol = 4): boolean {
  return (
    Math.abs(r - tr) <= tol &&
    Math.abs(g - tg) <= tol &&
    Math.abs(b - tb) <= tol
  );
}

/**
 * Fallback pixel detector for .AI / .PDF pages rendered to canvas when compressed CMYK
 * color spaces or Illustrator RGB/Preview CMYK K100 colors (#231F20, #30292B, #2C2E35)
 * were emitted directly without explicit DeviceCMYK metadata.
 */
export function renderedCanvasHasLiftedCmykBlack(
  rgba: Uint8ClampedArray,
  sampleStep = 2
): boolean {
  const totalPixels = Math.floor(rgba.length / 4);
  if (totalPixels === 0) return false;
  const step = Math.max(1, sampleStep);

  let k100SignatureCount = 0;
  for (let p = 0; p < totalPixels; p += step) {
    const i = p * 4;
    if (rgba[i + 3] < 240) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    if (
      nearTuple(r, g, b, 35, 31, 32, 4) || // Adobe SWOP #231F20
      nearTuple(r, g, b, 48, 41, 43, 4) || // Illustrator RGB/Preview #30292B
      nearTuple(r, g, b, 44, 46, 53, 4) || // pdf.js DeviceCMYK #2C2E35
      nearTuple(r, g, b, 29, 29, 27, 3)    // FOGRA39 #1D1D1B
    ) {
      k100SignatureCount++;
      if (k100SignatureCount >= 16) {
        return true;
      }
    }
  }
  return false;
}
