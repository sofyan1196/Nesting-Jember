import type { CustomIccMetadata, PrtQualityMode } from '../types/dtf';

const ICC_DB_NAME = 'sofnest_icc_profiles_db';
const ICC_DB_VERSION = 1;
const ICC_STORE_NAME = 'icc_files';
const CUSTOM_ICC_KEY = 'active_custom_icc_v1';

export interface ParsedIccResult {
  valid: boolean;
  meta?: CustomIccMetadata;
  error?: string;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i++) {
    const code = bytes[offset + i];
    if (code === 0) break;
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function extractIccTagString(bytes: Uint8Array, tagOffset: number, tagSize: number): string {
  if (tagOffset + 8 > bytes.length || tagSize < 9) return '';
  const typeSig = readAscii(bytes, tagOffset, 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (typeSig === 'desc') {
    if (tagOffset + 12 > bytes.length || tagSize < 12) return '';
    const asciiLen = view.getUint32(tagOffset + 8, false);
    const maxLen = Math.min(asciiLen, Math.max(0, tagSize - 12));
    if (maxLen > 0 && tagOffset + 12 + maxLen <= bytes.length) {
      return readAscii(bytes, tagOffset + 12, maxLen).trim();
    }
  } else if (typeSig === 'mluc') {
    if (tagOffset + 28 <= bytes.length) {
      const recordCount = view.getUint32(tagOffset + 8, false);
      if (recordCount >= 1) {
        const strLen = view.getUint32(tagOffset + 20, false);
        const strRelOffset = view.getUint32(tagOffset + 24, false);
        const start = tagOffset + strRelOffset;
        if (start + strLen <= bytes.length && strLen >= 2) {
          let text = '';
          for (let i = 0; i + 1 < strLen; i += 2) {
            const ch = (bytes[start + i] << 8) | bytes[start + i + 1];
            if (ch !== 0) text += String.fromCharCode(ch);
          }
          return text.trim();
        }
      }
    }
  } else if (typeSig === 'text') {
    const maxLen = Math.min(tagSize - 8, bytes.length - (tagOffset + 8));
    if (maxLen > 0) {
      return readAscii(bytes, tagOffset + 8, maxLen).trim();
    }
  }
  return '';
}

function extractPrintableAsciiRuns(bytes: Uint8Array, offset: number, size: number): string {
  if (offset < 0 || size <= 0 || offset + size > bytes.length || size > 16384) return '';
  const runs: string[] = [];
  let current = '';
  for (let i = 0; i < size; i++) {
    const b = bytes[offset + i];
    if (b >= 32 && b <= 126) {
      current += String.fromCharCode(b);
    } else {
      if (current.trim().length >= 4) {
        runs.push(current.trim());
      }
      current = '';
    }
  }
  if (current.trim().length >= 4) {
    runs.push(current.trim());
  }
  return runs.join(' ');
}

function mapDeviceClassLabel(sig: string): string {
  switch (sig) {
    case 'prtr':
      return 'Printer / Output (prtr)';
    case 'mntr':
      return 'Monitor / Display (mntr)';
    case 'scnr':
      return 'Scanner / Input (scnr)';
    case 'spac':
      return 'ColorSpace (spac)';
    case 'link':
      return 'DeviceLink (link)';
    case 'abst':
      return 'Abstract (abst)';
    default:
      return sig || 'Unknown';
  }
}

const STANDARD_NON_TEXT_TAGS = new Set([
  'A2B0', 'A2B1', 'A2B2', 'B2A0', 'B2A1', 'B2A2',
  'gamt', 'pre0', 'pre1', 'pre2',
  'rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC', 'kTRC',
  'wtpt', 'bkpt', 'chad', 'chrm', 'clro', 'clrt', 'lumi', 'meas', 'view', 'vcgt',
]);

function inferPassToPrtDefaults(passes: number): {
  xDpi: number;
  yDpi: number;
  qualityMode: PrtQualityMode;
} | null {
  if (passes === 1) return { xDpi: 360, yDpi: 600, qualityMode: '360x600_1p' };
  if (passes === 2) return { xDpi: 360, yDpi: 1200, qualityMode: '360x1200_2p' };
  if (passes === 3) return { xDpi: 360, yDpi: 1800, qualityMode: '360x1800_3p' };
  if (passes === 4) return { xDpi: 720, yDpi: 1200, qualityMode: '720x1200_4p' };
  if (passes === 6) return { xDpi: 720, yDpi: 1800, qualityMode: '720x1800_6p' };
  if (passes === 8) return { xDpi: 720, yDpi: 2400, qualityMode: '720x2400_8p' };
  if (passes === 12) return { xDpi: 720, yDpi: 3600, qualityMode: '720x3600_12p' };
  return null;
}

function mapResolutionToPrtQuality(
  xDpi?: number,
  yDpi?: number,
  passes?: number
): PrtQualityMode | undefined {
  if (xDpi === 360 && yDpi === 600 && (!passes || passes === 1)) return '360x600_1p';
  if (xDpi === 360 && yDpi === 1200 && (!passes || passes === 2)) return '360x1200_2p';
  if (xDpi === 360 && yDpi === 1800 && (!passes || passes === 3)) return '360x1800_3p';
  if (xDpi === 360 && yDpi === 2400 && (!passes || passes === 4)) return '360x2400_4p';
  if (xDpi === 720 && yDpi === 600 && (!passes || passes === 2)) return '720x600_2p';
  if (xDpi === 720 && yDpi === 1200 && (!passes || passes === 4)) return '720x1200_4p';
  if (xDpi === 720 && yDpi === 1800 && (!passes || passes === 6)) return '720x1800_6p';
  if (xDpi === 720 && yDpi === 2400 && (!passes || passes === 8)) return '720x2400_8p';
  if (xDpi === 720 && yDpi === 3600 && (!passes || passes === 12)) return '720x3600_12p';
  if (xDpi && yDpi) return 'icc_auto';
  if (passes === 12) return '720x3600_12p';
  if (passes === 8) return '720x2400_8p';
  if (passes === 6) return '720x1800_6p';
  if (passes === 4) return '720x1200_4p';
  if (passes === 3) return '360x1800_3p';
  if (passes === 2) return '360x1200_2p';
  if (passes === 1) return '360x600_1p';
  return undefined;
}

function extractMediaAndResolutionFromIcc(params: {
  fileName: string;
  description: string;
  deviceModel: string;
  deviceMfg: string;
  targetText: string;
  privateText: string;
}): {
  mediaName: string;
  resolutionLabel?: string;
  xDpi?: number;
  yDpi?: number;
  passes?: number;
  qualityMode?: PrtQualityMode;
} {
  const { fileName, description, deviceModel, deviceMfg, targetText, privateText } = params;
  const combinedText = [description, deviceModel, targetText, privateText, fileName]
    .filter(Boolean)
    .join(' | ');

  // 1. Explicit Media=... key-value if embedded in targ or private tag
  const explicitMediaMatch =
    `${targetText}\n${privateText}`.match(/(?:^|[\s|;])media(?:\s*name|\s*type)?\s*[:=]\s*([^\r\n|;]+)/i);

  // 2. Explicit Resolution / Pass detection (treat _ and - as boundaries too, e.g. HS_4720TH_8PASS_20200701.icc)
  let xDpi: number | undefined;
  let yDpi: number | undefined;
  let passes: number | undefined;

  const resPairRegex = /(?:^|[\s_\-.\/|,vV])(\d{3,4})\s*[x×*]\s*(\d{3,4})(?=$|[\s_\-.\/|,])/g;
  let pairMatch: RegExpExecArray | null;
  while ((pairMatch = resPairRegex.exec(combinedText)) !== null) {
    const a = parseInt(pairMatch[1], 10);
    const b = parseInt(pairMatch[2], 10);
    if (a >= 300 && a <= 4800 && b >= 300 && b <= 4800) {
      if (a >= 1200 && b <= 720) {
        xDpi = b;
        yDpi = a;
      } else {
        xDpi = a;
        yDpi = b;
      }
      break;
    }
  }

  const passMatch =
    combinedText.match(/(?:^|[\s_\-.\/|])(\d{1,2})\s*[-]?\s*pass(?:es)?(?=$|[\s_\-.\/|])/i) ||
    combinedText.match(/(?:^|[\s_\-.\/|])(\d{1,2})p(?=$|[\s_\-.\/|])/i);
  if (passMatch) {
    const p = parseInt(passMatch[1], 10);
    if (p >= 1 && p <= 32) {
      passes = p;
    }
  }

  if (!xDpi || !yDpi) {
    const singleDpiMatch = combinedText.match(/(?:^|[\s_\-.\/|])(\d{3,4})\s*dpi(?=$|[\s_\-.\/|])/i);
    if (singleDpiMatch) {
      const d = parseInt(singleDpiMatch[1], 10);
      if (d >= 150 && d <= 4800) {
        if (passes && d === 720) {
          if (passes === 2) {
            xDpi = 720;
            yDpi = 600;
          } else {
            const inferred = inferPassToPrtDefaults(passes);
            if (inferred) {
              xDpi = inferred.xDpi;
              yDpi = inferred.yDpi;
            }
          }
        }
        if (!xDpi || !yDpi) {
          xDpi = d;
          yDpi = d;
        }
      }
    }
  }

  if ((!xDpi || !yDpi) && passes) {
    const inferred = inferPassToPrtDefaults(passes);
    if (inferred) {
      xDpi = inferred.xDpi;
      yDpi = inferred.yDpi;
    }
  }

  if (!passes && xDpi === 720) {
    if (yDpi === 3600) passes = 12;
    else if (yDpi === 2400) passes = 8;
    else if (yDpi === 1800) passes = 6;
    else if (yDpi === 1200) passes = 4;
    else if (yDpi === 600) passes = 2;
  } else if (!passes && xDpi === 360) {
    if (yDpi === 2400) passes = 4;
    else if (yDpi === 1800) passes = 3;
    else if (yDpi === 1200) passes = 2;
    else if (yDpi === 600) passes = 1;
  }

  const qualityMode = mapResolutionToPrtQuality(xDpi, yDpi, passes);

  let resolutionLabel: string | undefined;
  if (xDpi && yDpi && passes) {
    resolutionLabel = `V${xDpi}×${yDpi} ${passes}Pass`;
  } else if (xDpi && yDpi) {
    resolutionLabel = xDpi === yDpi ? `${xDpi} DPI` : `V${xDpi}×${yDpi}`;
  } else if (passes) {
    resolutionLabel = `${passes}Pass`;
  }

  // 3. FlexiPRINT-style Media name: match explicit Media tag if present, otherwise use profile desc / filename without extension
  let mediaName = explicitMediaMatch ? explicitMediaMatch[1].trim() : '';
  if (!mediaName) {
    const cleanFileBase = fileName.replace(/\.(icc|icm)$/i, '').trim();
    const cleanDesc = description.trim();
    if (cleanDesc) {
      mediaName = cleanDesc;
    } else if (
      deviceModel.trim() &&
      deviceModel.trim().toLowerCase() !== deviceMfg.trim().toLowerCase()
    ) {
      mediaName = deviceModel.trim();
    } else {
      mediaName = cleanFileBase;
    }
  }

  return {
    mediaName,
    resolutionLabel,
    xDpi,
    yDpi,
    passes,
    qualityMode,
  };
}

function extractXyzTagLStar(bytes: Uint8Array, tagOffset: number, tagSize: number): number | undefined {
  if (tagOffset + 20 > bytes.length || tagSize < 20) return undefined;
  if (readAscii(bytes, tagOffset, 4).trim() !== 'XYZ') return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const y = Math.max(0, view.getInt32(tagOffset + 12, false) / 65536);
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  const lStar = Math.max(0, Math.min(100, 116 * fy - 16));
  return Number(lStar.toFixed(1));
}

export function parseIccProfile(bytes: Uint8Array, fileName: string): ParsedIccResult {
  if (bytes.byteLength < 132) {
    return { valid: false, error: 'File ICC/ICM terlalu kecil atau rusak.' };
  }

  const signature = readAscii(bytes, 36, 4);
  if (signature !== 'acsp') {
    return {
      valid: false,
      error: 'Format file tidak valid (signature ICC "acsp" tidak ditemukan).',
    };
  }

  const majorVer = bytes[8];
  const minorVer = (bytes[9] >> 4) & 0x0f;
  const bugfixVer = bytes[9] & 0x0f;
  const version = `${majorVer}.${minorVer}.${bugfixVer}`;

  const deviceClassSig = readAscii(bytes, 12, 4);
  const colorSpaceRaw = readAscii(bytes, 16, 4).trim();
  const colorSpace: CustomIccMetadata['colorSpace'] =
    colorSpaceRaw === 'RGB'
      ? 'RGB'
      : colorSpaceRaw === 'CMYK'
        ? 'CMYK'
        : colorSpaceRaw === 'GRAY'
          ? 'GRAY'
          : 'OTHER';

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tagCount = view.getUint32(128, false);
  let description = '';
  let deviceManufacturer = '';
  let deviceModel = '';
  let targetText = '';
  let blackPointLStar: number | undefined;
  let whitePointLStar: number | undefined;
  let b2aTagType: string | undefined;
  let b2aGridSize: number | undefined;
  const privateTexts: string[] = [];

  const maxTags = Math.min(tagCount, 200);
  for (let i = 0; i < maxTags; i++) {
    const entryOff = 132 + i * 12;
    if (entryOff + 12 > bytes.length) break;
    const tagSig = readAscii(bytes, entryOff, 4);
    const tOff = view.getUint32(entryOff + 4, false);
    const tSize = view.getUint32(entryOff + 8, false);

    if (tagSig === 'desc') {
      description = extractIccTagString(bytes, tOff, tSize) || description;
    } else if (tagSig === 'dmnd') {
      deviceManufacturer = extractIccTagString(bytes, tOff, tSize) || deviceManufacturer;
    } else if (tagSig === 'dmdd') {
      deviceModel = extractIccTagString(bytes, tOff, tSize) || deviceModel;
    } else if (tagSig === 'targ') {
      targetText = extractIccTagString(bytes, tOff, tSize) || targetText;
    } else if (tagSig === 'bkpt') {
      blackPointLStar = extractXyzTagLStar(bytes, tOff, tSize) ?? blackPointLStar;
    } else if (tagSig === 'wtpt') {
      whitePointLStar = extractXyzTagLStar(bytes, tOff, tSize) ?? whitePointLStar;
    } else if ((tagSig === 'B2A0' || tagSig === 'B2A1') && !b2aTagType && tOff + 12 <= bytes.length) {
      const sigType = readAscii(bytes, tOff, 4);
      if (sigType === 'mft2' || sigType === 'mft1') {
        b2aTagType = sigType;
        b2aGridSize = bytes[tOff + 10];
      } else if (sigType === 'mBA' && tOff + 28 <= bytes.length) {
        b2aTagType = 'mBA';
        const offClut = view.getUint32(tOff + 24, false);
        if (offClut > 0 && tOff + offClut < bytes.length) {
          b2aGridSize = bytes[tOff + offClut];
        }
      }
    } else if (!STANDARD_NON_TEXT_TAGS.has(tagSig) && tagSig !== 'cprt') {
      const str =
        extractIccTagString(bytes, tOff, tSize) ||
        extractPrintableAsciiRuns(bytes, tOff, tSize);
      if (str) privateTexts.push(str);
    }
  }

  const resolvedDesc = description || fileName.replace(/\.(icc|icm)$/i, '');
  const extracted = extractMediaAndResolutionFromIcc({
    fileName,
    description: resolvedDesc,
    deviceModel,
    deviceMfg: deviceManufacturer,
    targetText,
    privateText: privateTexts.join(' | '),
  });

  return {
    valid: true,
    meta: {
      fileName,
      description: resolvedDesc,
      colorSpace,
      deviceClass: mapDeviceClassLabel(deviceClassSig),
      version,
      sizeBytes: bytes.byteLength,
      mediaName: extracted.mediaName,
      resolutionLabel: extracted.resolutionLabel,
      xDpi: extracted.xDpi,
      yDpi: extracted.yDpi,
      passes: extracted.passes,
      qualityMode: extracted.qualityMode,
      deviceManufacturer: deviceManufacturer || undefined,
      deviceModel: deviceModel || undefined,
      blackPointLStar,
      whitePointLStar,
      b2aTagType,
      b2aGridSize,
    },
  };
}

let cachedSrgbProfile: Uint8Array | null = null;

/**
 * Generates an ICC v2.1 sRGB IEC61966-2.1 profile with exact 1024-entry
 * piecewise TRC matching Adobe Photoshop sRGB exports for TIFF Tag 34675.
 */
export function createBuiltInSrgbIccProfile(): Uint8Array {
  if (cachedSrgbProfile) return cachedSrgbProfile;

  const chunks: number[] = [];
  const pushU16 = (v: number) => chunks.push((v >> 8) & 0xff, v & 0xff);
  const pushU32 = (v: number) =>
    chunks.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  const pushAscii = (str: string) => {
    for (let i = 0; i < str.length; i++) chunks.push(str.charCodeAt(i) & 0xff);
  };
  const pushFixed1516 = (val: number) => {
    const fixed = Math.round(val * 65536);
    pushU32(fixed);
  };
  const pad4 = () => {
    while (chunks.length % 4 !== 0) chunks.push(0);
  };

  // Reserve 128-byte header
  for (let i = 0; i < 128; i++) chunks.push(0);

  interface TagData {
    sig: string;
    data: number[];
  }
  const tagDatas: TagData[] = [];

  const makeXyzTag = (x: number, y: number, z: number): number[] => {
    const arr: number[] = [];
    const w32 = (v: number) =>
      arr.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    arr.push(0x58, 0x59, 0x5a, 0x20); // 'XYZ '
    w32(0);
    w32(Math.round(x * 65536));
    w32(Math.round(y * 65536));
    w32(Math.round(z * 65536));
    return arr;
  };

  const makeDescTag = (text: string): number[] => {
    const arr: number[] = [];
    const w32 = (v: number) =>
      arr.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    arr.push(0x64, 0x65, 0x73, 0x63); // 'desc'
    w32(0);
    w32(text.length + 1);
    for (let i = 0; i < text.length; i++) arr.push(text.charCodeAt(i));
    arr.push(0); // NUL
    w32(0); // unicode code
    w32(0); // unicode count
    arr.push(0, 0); // scriptcode
    arr.push(0); // mac count
    for (let i = 0; i < 67; i++) arr.push(0);
    return arr;
  };

  const makeTextTag = (text: string): number[] => {
    const arr: number[] = [];
    arr.push(0x74, 0x65, 0x78, 0x74); // 'text'
    arr.push(0, 0, 0, 0);
    for (let i = 0; i < text.length; i++) arr.push(text.charCodeAt(i));
    arr.push(0);
    return arr;
  };

  // Exact 1024-entry piecewise sRGB IEC61966-2.1 TRC table (matches Photoshop sRGB profile)
  const makeSrgbPiecewiseCurvTag = (): number[] => {
    const count = 1024;
    const arr: number[] = [
      0x63, 0x75, 0x72, 0x76, // 'curv'
      0, 0, 0, 0,
      (count >>> 24) & 0xff,
      (count >>> 16) & 0xff,
      (count >>> 8) & 0xff,
      count & 0xff,
    ];
    for (let i = 0; i < count; i++) {
      const x = i / (count - 1);
      const linear = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      const u16 = Math.max(0, Math.min(65535, Math.round(linear * 65535)));
      arr.push((u16 >> 8) & 0xff, u16 & 0xff);
    }
    return arr;
  };

  const curvBytes = makeSrgbPiecewiseCurvTag();
  tagDatas.push({ sig: 'cprt', data: makeTextTag('SofNest Studio sRGB') });
  tagDatas.push({ sig: 'desc', data: makeDescTag('sRGB IEC61966-2.1') });
  tagDatas.push({ sig: 'wtpt', data: makeXyzTag(0.9505, 1.0, 1.089) });
  tagDatas.push({ sig: 'bkpt', data: makeXyzTag(0, 0, 0) });
  tagDatas.push({ sig: 'rXYZ', data: makeXyzTag(0.4361, 0.2225, 0.0139) });
  tagDatas.push({ sig: 'gXYZ', data: makeXyzTag(0.3851, 0.7169, 0.0971) });
  tagDatas.push({ sig: 'bXYZ', data: makeXyzTag(0.1431, 0.0606, 0.7141) });
  tagDatas.push({ sig: 'rTRC', data: curvBytes });
  tagDatas.push({ sig: 'gTRC', data: curvBytes });
  tagDatas.push({ sig: 'bTRC', data: curvBytes });

  // Tag count
  pushU32(tagDatas.length);
  const tagTableStart = chunks.length;
  for (let i = 0; i < tagDatas.length * 12; i++) chunks.push(0);

  const offsets: Array<{ offset: number; size: number }> = [];
  for (const td of tagDatas) {
    pad4();
    const off = chunks.length;
    for (let i = 0; i < td.data.length; i++) chunks.push(td.data[i]);
    offsets.push({ offset: off, size: td.data.length });
  }
  pad4();

  const result = new Uint8Array(chunks);
  const view = new DataView(result.buffer);

  // Fill tag table
  for (let i = 0; i < tagDatas.length; i++) {
    const eOff = tagTableStart + i * 12;
    const sig = tagDatas[i].sig;
    for (let c = 0; c < 4; c++) result[eOff + c] = sig.charCodeAt(c);
    view.setUint32(eOff + 4, offsets[i].offset, false);
    view.setUint32(eOff + 8, offsets[i].size, false);
  }

  // Fill 128-byte header
  view.setUint32(0, result.byteLength, false); // Profile size
  const writeHeaderAscii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) result[off + i] = s.charCodeAt(i);
  };
  writeHeaderAscii(4, 'lcms'); // Preferred CMM
  result[8] = 2; // ICC v2.1.0
  result[9] = 0x10;
  writeHeaderAscii(12, 'mntr'); // Display profile
  writeHeaderAscii(16, 'RGB '); // Color space
  writeHeaderAscii(20, 'XYZ '); // PCS
  view.setUint16(24, 2026, false);
  view.setUint16(26, 1, false);
  view.setUint16(28, 1, false);
  writeHeaderAscii(36, 'acsp'); // Magic signature
  writeHeaderAscii(40, 'MSFT'); // Primary platform
  view.setUint32(64, 0, false); // Rendering intent: Perceptual
  // D50 illuminant
  const pcsOff = 68;
  const setFixed = (byteOff: number, v: number) =>
    view.setInt32(byteOff, Math.round(v * 65536), false);
  setFixed(pcsOff, 0.9642);
  setFixed(pcsOff + 4, 1.0);
  setFixed(pcsOff + 8, 0.8249);
  writeHeaderAscii(80, 'SOFN');

  // Unused helpers kept clean
  void pushU16;
  void pushAscii;
  void pushFixed1516;

  cachedSrgbProfile = result;
  return result;
}

function openIccDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia.'));
      return;
    }
    const req = indexedDB.open(ICC_DB_NAME, ICC_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ICC_STORE_NAME)) {
        db.createObjectStore(ICC_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan ICC.'));
  });
}

export async function saveCustomIccBytes(bytes: Uint8Array): Promise<void> {
  const db = await openIccDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ICC_STORE_NAME, 'readwrite');
    tx.objectStore(ICC_STORE_NAME).put(bytes.slice().buffer, CUSTOM_ICC_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menyimpan profil ICC.'));
    };
  });
}

export async function loadCustomIccBytes(): Promise<Uint8Array | null> {
  try {
    const db = await openIccDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(ICC_STORE_NAME, 'readonly');
      const req = tx.objectStore(ICC_STORE_NAME).get(CUSTOM_ICC_KEY);
      req.onsuccess = () => {
        db.close();
        const val = req.result;
        if (val instanceof ArrayBuffer) {
          resolve(new Uint8Array(val));
        } else if (val instanceof Uint8Array) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function clearCustomIccBytes(): Promise<void> {
  try {
    const db = await openIccDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ICC_STORE_NAME, 'readwrite');
      tx.objectStore(ICC_STORE_NAME).delete(CUSTOM_ICC_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

export interface BakedRgbToCmykLut {
  size: number;
  data: Uint8Array; // size^3 * 4 (C, M, Y, K in [0..255])
  tagUsed: string;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function srgbToLinear(c255: number): number {
  const u = c255 / 255;
  return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
}

function srgbToPcs01(
  r255: number,
  g255: number,
  b255: number,
  pcs: 'Lab' | 'XYZ',
  isIccV4: boolean
): [number, number, number] {
  const rl = srgbToLinear(r255);
  const gl = srgbToLinear(g255);
  const bl = srgbToLinear(b255);

  // sRGB linear -> CIE XYZ (D50 chromatically adapted via Bradford)
  const x = 0.4360747 * rl + 0.3850649 * gl + 0.1430804 * bl;
  const y = 0.2225045 * rl + 0.7168786 * gl + 0.0606169 * bl;
  const z = 0.0139322 * rl + 0.0971045 * gl + 0.7141733 * bl;

  if (pcs === 'XYZ') {
    const maxXyz = 1 + 32767 / 32768;
    return [clamp01(x / maxXyz), clamp01(y / maxXyz), clamp01(z / maxXyz)];
  }

  // CIE XYZ D50 -> CIE Lab
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / 0.9642);
  const fy = f(y / 1.0);
  const fz = f(z / 0.8249);
  const lStar = 116 * fy - 16;
  const aStar = 500 * (fx - fy);
  const bStar = 200 * (fy - fz);

  if (isIccV4) {
    return [
      clamp01(lStar / 100),
      clamp01((aStar + 128) / 255.996),
      clamp01((bStar + 128) / 255.996),
    ];
  }
  return [
    clamp01((lStar / 100) * (65280 / 65535)),
    clamp01(((aStar + 128) * 256) / 65535),
    clamp01(((bStar + 128) * 256) / 65535),
  ];
}

function eval1DTableU16(
  view: DataView,
  tableByteOff: number,
  entries: number,
  x01: number
): number {
  const pos = clamp01(x01) * (entries - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(entries - 1, i0 + 1);
  const t = pos - i0;
  const v0 = view.getUint16(tableByteOff + i0 * 2, false) / 65535;
  const v1 = view.getUint16(tableByteOff + i1 * 2, false) / 65535;
  return v0 + (v1 - v0) * t;
}

function eval1DTableU8(
  bytes: Uint8Array,
  tableByteOff: number,
  entries: number,
  x01: number
): number {
  const pos = clamp01(x01) * (entries - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(entries - 1, i0 + 1);
  const t = pos - i0;
  const v0 = bytes[tableByteOff + i0] / 255;
  const v1 = bytes[tableByteOff + i1] / 255;
  return v0 + (v1 - v0) * t;
}

function evalIccCurve(
  bytes: Uint8Array,
  view: DataView,
  curveOff: number,
  x01: number
): { val: number; nextOff: number } {
  const x = clamp01(x01);
  if (curveOff + 12 > bytes.length) return { val: x, nextOff: bytes.length };
  const sig = readAscii(bytes, curveOff, 4);

  if (sig === 'curv') {
    const count = view.getUint32(curveOff + 8, false);
    const rawSize = 12 + count * 2;
    const paddedOff = curveOff + ((rawSize + 3) & ~3);
    if (count === 0) return { val: x, nextOff: paddedOff };
    if (count === 1) {
      const gamma = view.getUint16(curveOff + 12, false) / 256;
      return { val: Math.pow(x, gamma || 1), nextOff: paddedOff };
    }
    if (curveOff + 12 + count * 2 <= bytes.length) {
      return { val: eval1DTableU16(view, curveOff + 12, count, x), nextOff: paddedOff };
    }
    return { val: x, nextOff: paddedOff };
  }

  if (sig === 'para') {
    const funcType = view.getUint16(curveOff + 8, false);
    const paramCounts = [1, 3, 4, 5, 7];
    const pCount = paramCounts[funcType] ?? 1;
    const rawSize = 12 + pCount * 4;
    const paddedOff = curveOff + ((rawSize + 3) & ~3);
    const p = (idx: number) =>
      curveOff + 12 + idx * 4 + 4 <= bytes.length
        ? view.getInt32(curveOff + 12 + idx * 4, false) / 65536
        : 0;
    const g = p(0);
    let val = x;
    if (funcType === 0) {
      val = Math.pow(x, g);
    } else if (funcType === 1) {
      const a = p(1);
      const b = p(2);
      val = x >= -b / (a || 1) ? Math.pow(a * x + b, g) : 0;
    } else if (funcType === 2) {
      const a = p(1);
      const b = p(2);
      const c = p(3);
      val = x >= -b / (a || 1) ? Math.pow(a * x + b, g) + c : c;
    } else if (funcType === 3) {
      const a = p(1);
      const b = p(2);
      const c = p(3);
      const d = p(4);
      val = x >= d ? Math.pow(a * x + b, g) : c * x;
    } else if (funcType === 4) {
      const a = p(1);
      const b = p(2);
      const c = p(3);
      const d = p(4);
      const e = p(5);
      const f = p(6);
      val = x >= d ? Math.pow(a * x + b, g) + e : c * x + f;
    }
    return { val: clamp01(val), nextOff: paddedOff };
  }

  return { val: x, nextOff: curveOff + 12 };
}

function buildEvaluatorFromIccTag(
  bytes: Uint8Array,
  pcs: 'Lab' | 'XYZ'
): {
  evalPcs: (p0: number, p1: number, p2: number) => [number, number, number, number];
  isV4: boolean;
  tagUsed: string;
} | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tagCount = view.getUint32(128, false);
  const maxTags = Math.min(tagCount, 200);

  let targetOff = -1;
  let targetSize = 0;
  let tagUsed = '';

  // Prefer B2A1 (Relative Colorimetric) over B2A0 (Perceptual): B2A1 preserves bright DTF hues
  // and paper white cleanly without B2A0's heavy perceptual gamut darkening on yellow/magenta/cyan.
  for (const preferred of ['B2A1', 'B2A0']) {
    for (let i = 0; i < maxTags; i++) {
      const entryOff = 132 + i * 12;
      if (entryOff + 12 > bytes.length) break;
      if (readAscii(bytes, entryOff, 4) === preferred) {
        const off = view.getUint32(entryOff + 4, false);
        const sz = view.getUint32(entryOff + 8, false);
        if (off + 52 <= bytes.length && off + sz <= bytes.length) {
          targetOff = off;
          targetSize = sz;
          tagUsed = preferred;
          break;
        }
      }
    }
    if (targetOff >= 0) break;
  }

  if (targetOff < 0 || targetSize < 52) return null;

  const typeSig = readAscii(bytes, targetOff, 4);
  const inCh = bytes[targetOff + 8];
  const outCh = bytes[targetOff + 9];
  if (inCh !== 3 || outCh !== 4) return null;

  if (typeSig === 'mft2' || typeSig === 'mft1') {
    const isU16 = typeSig === 'mft2';
    const grid = bytes[targetOff + 10];
    if (grid < 2 || grid > 65) return null;

    const mat: number[] = [];
    for (let m = 0; m < 9; m++) {
      mat.push(view.getInt32(targetOff + 12 + m * 4, false) / 65536);
    }
    const inEntries = isU16 ? Math.max(2, view.getUint16(targetOff + 48, false)) : 256;
    const outEntries = isU16 ? Math.max(2, view.getUint16(targetOff + 50, false)) : 256;
    const elemSize = isU16 ? 2 : 1;

    const inTablesOff = targetOff + (isU16 ? 52 : 48);
    const clutOff = inTablesOff + 3 * inEntries * elemSize;
    const clutCount = grid * grid * grid * 4;
    const outTablesOff = clutOff + clutCount * elemSize;
    const requiredEnd = outTablesOff + 4 * outEntries * elemSize;
    if (requiredEnd > bytes.length) return null;

    const readClut = (g0: number, g1: number, g2: number, ch: number): number => {
      const idx = ((g0 * grid + g1) * grid + g2) * 4 + ch;
      return isU16
        ? view.getUint16(clutOff + idx * 2, false) / 65535
        : bytes[clutOff + idx] / 255;
    };

    return {
      isV4: false,
      tagUsed,
      evalPcs: (raw0, raw1, raw2) => {
        let p0 = raw0;
        let p1 = raw1;
        let p2 = raw2;
        if (pcs === 'XYZ') {
          const x0 = mat[0] * p0 + mat[1] * p1 + mat[2] * p2;
          const x1 = mat[3] * p0 + mat[4] * p1 + mat[5] * p2;
          const x2 = mat[6] * p0 + mat[7] * p1 + mat[8] * p2;
          p0 = clamp01(x0);
          p1 = clamp01(x1);
          p2 = clamp01(x2);
        }

        const i0 = isU16
          ? eval1DTableU16(view, inTablesOff, inEntries, p0)
          : eval1DTableU8(bytes, inTablesOff, inEntries, p0);
        const i1 = isU16
          ? eval1DTableU16(view, inTablesOff + inEntries * elemSize, inEntries, p1)
          : eval1DTableU8(bytes, inTablesOff + inEntries, inEntries, p1);
        const i2 = isU16
          ? eval1DTableU16(view, inTablesOff + 2 * inEntries * elemSize, inEntries, p2)
          : eval1DTableU8(bytes, inTablesOff + 2 * inEntries, inEntries, p2);

        const s0 = clamp01(i0) * (grid - 1);
        const s1 = clamp01(i1) * (grid - 1);
        const s2 = clamp01(i2) * (grid - 1);
        const a0 = Math.floor(s0);
        const a1 = Math.floor(s1);
        const a2 = Math.floor(s2);
        const b0 = Math.min(grid - 1, a0 + 1);
        const b1 = Math.min(grid - 1, a1 + 1);
        const b2 = Math.min(grid - 1, a2 + 1);
        const f0 = s0 - a0;
        const f1 = s1 - a1;
        const f2 = s2 - a2;

        const out: [number, number, number, number] = [0, 0, 0, 0];
        for (let ch = 0; ch < 4; ch++) {
          const c000 = readClut(a0, a1, a2, ch);
          const c001 = readClut(a0, a1, b2, ch);
          const c010 = readClut(a0, b1, a2, ch);
          const c011 = readClut(a0, b1, b2, ch);
          const c100 = readClut(b0, a1, a2, ch);
          const c101 = readClut(b0, a1, b2, ch);
          const c110 = readClut(b0, b1, a2, ch);
          const c111 = readClut(b0, b1, b2, ch);

          const c00 = c000 + (c001 - c000) * f2;
          const c01 = c010 + (c011 - c010) * f2;
          const c10 = c100 + (c101 - c100) * f2;
          const c11 = c110 + (c111 - c110) * f2;
          const c0 = c00 + (c01 - c00) * f1;
          const c1 = c10 + (c11 - c10) * f1;
          const v = c0 + (c1 - c0) * f0;

          const oOff = outTablesOff + ch * outEntries * elemSize;
          out[ch] = isU16
            ? eval1DTableU16(view, oOff, outEntries, v)
            : eval1DTableU8(bytes, oOff, outEntries, v);
        }
        return out;
      },
    };
  }

  if (typeSig === 'mBA ') {
    const offB = view.getUint32(targetOff + 12, false);
    const offMat = view.getUint32(targetOff + 16, false);
    const offM = view.getUint32(targetOff + 20, false);
    const offClut = view.getUint32(targetOff + 24, false);
    const offA = view.getUint32(targetOff + 28, false);
    if (offClut === 0) return null;

    const clutAbs = targetOff + offClut;
    if (clutAbs + 20 > bytes.length) return null;
    const g0 = bytes[clutAbs];
    const g1 = bytes[clutAbs + 1];
    const g2 = bytes[clutAbs + 2];
    const precision = bytes[clutAbs + 16];
    if (g0 < 2 || g1 < 2 || g2 < 2 || (precision !== 1 && precision !== 2)) return null;
    const clutData = clutAbs + 20;
    if (clutData + g0 * g1 * g2 * 4 * precision > bytes.length) return null;

    const readClut4 = (x: number, y: number, z: number, ch: number) => {
      const idx = ((x * g1 + y) * g2 + z) * 4 + ch;
      return precision === 2
        ? view.getUint16(clutData + idx * 2, false) / 65535
        : bytes[clutData + idx] / 255;
    };

    const matVals: number[] = [];
    if (offMat > 0 && targetOff + offMat + 48 <= bytes.length) {
      for (let m = 0; m < 12; m++) {
        matVals.push(view.getInt32(targetOff + offMat + m * 4, false) / 65536);
      }
    }

    return {
      isV4: true,
      tagUsed,
      evalPcs: (raw0, raw1, raw2) => {
        let p0 = raw0;
        let p1 = raw1;
        let p2 = raw2;

        if (offB > 0) {
          let cur = targetOff + offB;
          const b0 = evalIccCurve(bytes, view, cur, p0);
          cur = b0.nextOff;
          const b1 = evalIccCurve(bytes, view, cur, p1);
          cur = b1.nextOff;
          const b2 = evalIccCurve(bytes, view, cur, p2);
          p0 = b0.val;
          p1 = b1.val;
          p2 = b2.val;
        }
        if (matVals.length === 12) {
          const x0 = matVals[0] * p0 + matVals[1] * p1 + matVals[2] * p2 + matVals[9];
          const x1 = matVals[3] * p0 + matVals[4] * p1 + matVals[5] * p2 + matVals[10];
          const x2 = matVals[6] * p0 + matVals[7] * p1 + matVals[8] * p2 + matVals[11];
          p0 = clamp01(x0);
          p1 = clamp01(x1);
          p2 = clamp01(x2);
        }
        if (offM > 0) {
          let cur = targetOff + offM;
          const m0 = evalIccCurve(bytes, view, cur, p0);
          cur = m0.nextOff;
          const m1 = evalIccCurve(bytes, view, cur, p1);
          cur = m1.nextOff;
          const m2 = evalIccCurve(bytes, view, cur, p2);
          p0 = m0.val;
          p1 = m1.val;
          p2 = m2.val;
        }

        const s0 = clamp01(p0) * (g0 - 1);
        const s1 = clamp01(p1) * (g1 - 1);
        const s2 = clamp01(p2) * (g2 - 1);
        const a0 = Math.floor(s0);
        const a1 = Math.floor(s1);
        const a2 = Math.floor(s2);
        const b0 = Math.min(g0 - 1, a0 + 1);
        const b1 = Math.min(g1 - 1, a1 + 1);
        const b2 = Math.min(g2 - 1, a2 + 1);
        const f0 = s0 - a0;
        const f1 = s1 - a1;
        const f2 = s2 - a2;

        const out: [number, number, number, number] = [0, 0, 0, 0];
        let aCur = offA > 0 ? targetOff + offA : -1;
        for (let ch = 0; ch < 4; ch++) {
          const c000 = readClut4(a0, a1, a2, ch);
          const c001 = readClut4(a0, a1, b2, ch);
          const c010 = readClut4(a0, b1, a2, ch);
          const c011 = readClut4(a0, b1, b2, ch);
          const c100 = readClut4(b0, a1, a2, ch);
          const c101 = readClut4(b0, a1, b2, ch);
          const c110 = readClut4(b0, b1, a2, ch);
          const c111 = readClut4(b0, b1, b2, ch);

          const c00 = c000 + (c001 - c000) * f2;
          const c01 = c010 + (c011 - c010) * f2;
          const c10 = c100 + (c101 - c100) * f2;
          const c11 = c110 + (c111 - c110) * f2;
          const c0 = c00 + (c01 - c00) * f1;
          const c1 = c10 + (c11 - c10) * f1;
          let v = c0 + (c1 - c0) * f0;

          if (aCur > 0) {
            const res = evalIccCurve(bytes, view, aCur, v);
            v = res.val;
            aCur = res.nextOff;
          }
          out[ch] = clamp01(v);
        }
        return out;
      },
    };
  }

  return null;
}

/**
 * Parses a custom CMYK .ICC/.ICM profile's B2A1/B2A0 table and pre-bakes a fast 33x33x33
 * sRGB [0..255] -> CMYK [0..255] 3D lookup table (~143 KB) for direct PRT raster conversion.
 */
export function buildRgbToCmykLutFromIcc(bytes?: Uint8Array | null): BakedRgbToCmykLut | null {
  if (!bytes || bytes.byteLength < 132) return null;
  if (readAscii(bytes, 36, 4) !== 'acsp') return null;
  if (readAscii(bytes, 16, 4).trim() !== 'CMYK') return null;

  const pcsRaw = readAscii(bytes, 20, 4).trim();
  const pcs: 'Lab' | 'XYZ' = pcsRaw === 'XYZ' ? 'XYZ' : 'Lab';
  const evaluator = buildEvaluatorFromIccTag(bytes, pcs);
  if (!evaluator) return null;

  const size = 33;
  const data = new Uint8Array(size * size * size * 4);

  for (let ri = 0; ri < size; ri++) {
    const r = (ri / (size - 1)) * 255;
    for (let gi = 0; gi < size; gi++) {
      const g = (gi / (size - 1)) * 255;
      for (let bi = 0; bi < size; bi++) {
        const b = (bi / (size - 1)) * 255;
        const idx = ((ri * size + gi) * size + bi) * 4;
        // Pure sRGB white (255,255,255) must produce zero ink on transparent/white paper
        if (ri === size - 1 && gi === size - 1 && bi === size - 1) {
          continue;
        }
        const [p0, p1, p2] = srgbToPcs01(r, g, b, pcs, evaluator.isV4);
        const [c, m, y, k] = evaluator.evalPcs(p0, p1, p2);
        let cB = Math.min(255, Math.max(0, Math.round(c * 255)));
        let mB = Math.min(255, Math.max(0, Math.round(m * 255)));
        let yB = Math.min(255, Math.max(0, Math.round(y * 255)));
        let kB = Math.min(255, Math.max(0, Math.round(k * 255)));

        const minRgb = Math.min(r, g, b);
        const maxRgb = Math.max(r, g, b);
        const chromaRgb = maxRgb - minRgb;
        const lumRgb = 0.299 * r + 0.587 * g + 0.114 * b;

        // Pure Hue / Highlight Guard (matching FlexiPRINT Pure Primaries):
        // Prevents out-of-gamut bright sRGB yellows, cyans, magentas, pinks, and neon greens
        // from getting darkened/muddied by stray K or minor complementary-channel ink dust.
        if (maxRgb >= 210 && minRgb <= 45 && chromaRgb >= 170) {
          const vividW =
            clamp01((maxRgb - 210) / 35) *
            clamp01((chromaRgb - 170) / 60) *
            clamp01(1 - minRgb / 45);
          if (vividW > 0.01) {
            kB = Math.round(kB * (1 - 0.94 * vividW));
            if (kB <= 12) kB = 0;
            const maxCmy = Math.max(cB, mB, yB);
            if (maxCmy >= 150) {
              if (r >= 215 && cB > 0 && cB <= 24) cB = Math.round(cB * (1 - vividW));
              if (g >= 215 && mB > 0 && mB <= 24) mB = Math.round(mB * (1 - vividW));
              if (b >= 215 && yB > 0 && yB <= 24) yB = Math.round(yB * (1 - vividW));
            }
          }
        }

        // Ensure solid & near-black neutrals hit full K=255 (dot=3 in .PRT) instead of printing washed-out gray
        if ((maxRgb <= 32 && chromaRgb <= 10) || (lumRgb <= 36 && chromaRgb <= 8)) {
          kB = 255;
        } else if (lumRgb <= 60 && chromaRgb <= 14 && kB < 252) {
          const lumT = 1 - (lumRgb - 36) / (60 - 36);
          const chrT = 1 - chromaRgb / 14;
          const shadowW = Math.max(0, Math.min(1, lumT * chrT));
          kB = Math.max(kB, Math.round(kB + (255 - kB) * shadowW));
        }

        data[idx] = cB <= 4 ? 0 : cB;
        data[idx + 1] = mB <= 4 ? 0 : mB;
        data[idx + 2] = yB <= 4 ? 0 : yB;
        data[idx + 3] = kB <= 4 ? 0 : kB;
      }
    }
  }

  return { size, data, tagUsed: evaluator.tagUsed || 'B2A1/B2A0' };
}

export function sampleBakedRgbToCmykLut(
  lut: BakedRgbToCmykLut,
  r255: number,
  g255: number,
  b255: number
): [number, number, number, number] {
  const minRgb = Math.min(r255, g255, b255);
  const maxRgb = Math.max(r255, g255, b255);
  if (minRgb >= 251 && maxRgb - minRgb <= 6) {
    return [0, 0, 0, 0];
  }

  const s = lut.size;
  const scale = (s - 1) / 255;
  const sr = r255 * scale;
  const sg = g255 * scale;
  const sb = b255 * scale;

  const r0 = Math.floor(sr);
  const g0 = Math.floor(sg);
  const b0 = Math.floor(sb);
  const r1 = r0 + 1 < s ? r0 + 1 : r0;
  const g1 = g0 + 1 < s ? g0 + 1 : g0;
  const b1 = b0 + 1 < s ? b0 + 1 : b0;

  const fr = sr - r0;
  const fg = sg - g0;
  const fb = sb - b0;

  const data = lut.data;
  const s2 = s * s;
  const i000 = (r0 * s2 + g0 * s + b0) * 4;
  const i001 = (r0 * s2 + g0 * s + b1) * 4;
  const i010 = (r0 * s2 + g1 * s + b0) * 4;
  const i011 = (r0 * s2 + g1 * s + b1) * 4;
  const i100 = (r1 * s2 + g0 * s + b0) * 4;
  const i101 = (r1 * s2 + g0 * s + b1) * 4;
  const i110 = (r1 * s2 + g1 * s + b0) * 4;
  const i111 = (r1 * s2 + g1 * s + b1) * 4;

  const interp = (ch: number): number => {
    const c00 = data[i000 + ch] + (data[i001 + ch] - data[i000 + ch]) * fb;
    const c01 = data[i010 + ch] + (data[i011 + ch] - data[i010 + ch]) * fb;
    const c10 = data[i100 + ch] + (data[i101 + ch] - data[i100 + ch]) * fb;
    const c11 = data[i110 + ch] + (data[i111 + ch] - data[i110 + ch]) * fb;
    const c0 = c00 + (c01 - c00) * fg;
    const c1 = c10 + (c11 - c10) * fg;
    const val = Math.min(255, Math.max(0, Math.round(c0 + (c1 - c0) * fr)));
    return val <= 4 ? 0 : val >= 251 ? 255 : val;
  };

  return [interp(0), interp(1), interp(2), interp(3)];
}


