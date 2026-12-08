import type {
  ColorCalibrationConfig,
  RipPresetId,
  SpotChannelPolarity,
  SpotDisplayColorMode,
} from '../types/dtf';
import {
  calibrateRgbToCmyk,
  calibrateRgbTuple,
  isColorAdjustmentActive,
  rgbToCleanDtfCmyk,
} from './colorCalibration';

/**
 * Binary TIFF 6.0 Encoder tailored for Adobe Illustrator, Adobe Photoshop,
 * and DTF RIP software (Maintop / PhotoPrint / FlexiPrint / AcroRIP).
 *
 * Produces Uncompressed, IBM-PC Little-Endian ('II') multi-channel TIFFs
 * matching Adobe Photoshop CC multi-channel Spot TIFF structure:
 * - TIFF Tags: 254 (NewSubfileType=0), 274 (Orientation=1), 332/334 (InkSet=1, NumberOfInks=4 for CMYK),
 *   338 (ExtraSamples=[0] Spot plate)
 * - Photoshop ImageResources Tag 34377:
 *   - 8BIM #1006 (Pascal extra channel names ONLY — never process names)
 *   - 8BIM #1045 (UTF-16BE Unicode extra channel names)
 *   - 8BIM #1077 (DisplayInfo v1, 13 bytes per extra channel, CMYK 100/100/100/100 or 0/0/0/0, Solidity = 100%, kind = 2 Spot)
 *   - 8BIM #1053 (AlphaIdentifiers channel ID list)
 */

export interface CmykColorBarBlockPx {
  startX: number;
  endX: number;
  kind: 'C' | 'M' | 'Y' | 'K' | 'W';
}

export interface CmykColorBarBandPx {
  topPx: number;
  bottomPx: number;
  blocks: CmykColorBarBlockPx[];
}

export interface TiffEncodeOptions {
  width: number;
  height: number;
  dpi: number;
  colorMode: 'cmyk_w1' | 'rgb_w1';
  spotChannelName?: string;
  spotPolarity?: SpotChannelPolarity;
  spotDisplayColor?: SpotDisplayColorMode;
  stripRows?: number;
  colorCalibration?: ColorCalibrationConfig;
  iccProfileBytes?: Uint8Array | null;
  cmykColorBar?: CmykColorBarBandPx | null;
}

const RESERVED_PROCESS_NAMES = new Set([
  'cyan',
  'magenta',
  'yellow',
  'black',
  'red',
  'green',
  'blue',
  'cmyk',
  'rgb',
  'c',
  'm',
  'y',
  'k',
  'r',
  'g',
  'b',
  'gray',
  'grey',
  'composite',
  'transparency',
]);

export const SPOT_CHANNEL_PRESETS = ['Spot_white', 'Spot_White', 'W1', 'White', 'Spot1'] as const;

export function getDefaultSpotChannelForRip(rip: RipPresetId): string {
  switch (rip) {
    case 'photoshop_action':
      return 'Spot_white';
    case 'flexiprint_titan':
      return 'Spot_White';
    case 'maintop_photoprint':
      return 'W1';
    case 'acrorip_cadlink':
      return 'Spot1';
    default:
      return 'White';
  }
}

export function isReservedProcessChannelName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return RESERVED_PROCESS_NAMES.has(normalized);
}

export function sanitizeSpotChannelName(rawName?: string): string {
  const cleaned = (rawName || '')
    .replace(/[\0\r\n\t]/g, '')
    .trim()
    .slice(0, 31);
  if (!cleaned || isReservedProcessChannelName(cleaned)) {
    return 'W1';
  }
  return cleaned;
}

function writeAsciiPascalString(str: string): Uint8Array {
  const ascii = str.replace(/[^\x20-\x7e]/g, '_').slice(0, 255);
  const bytes = new TextEncoder().encode(ascii);
  const out = new Uint8Array(1 + bytes.length);
  out[0] = bytes.length;
  out.set(bytes, 1);
  return out;
}

function buildPhotoshopImageResources(
  extraChannelNames: string[],
  baseChannelCount: number,
  spotDisplayColor: SpotDisplayColorMode,
  dpi: number
): Uint8Array {
  const chunks: number[] = [];

  const pushUint16BE = (v: number) => {
    chunks.push((v >> 8) & 0xff, v & 0xff);
  };
  const pushUint32BE = (v: number) => {
    chunks.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  };
  const pushBytes = (arr: Uint8Array | number[]) => {
    for (let i = 0; i < arr.length; i++) chunks.push(arr[i]);
  };

  // Block 0: 8BIM Resource 1005 (0x03ED) — ResolutionInfo (16 bytes)
  const resFixed = Math.round(dpi * 65536);
  pushBytes([0x38, 0x42, 0x49, 0x4d]); // '8BIM'
  pushUint16BE(1005);
  pushUint16BE(0);
  pushUint32BE(16);
  pushUint32BE(resFixed); // hRes (16.16 fixed)
  pushUint16BE(1); // hResUnit = pixels/inch
  pushUint16BE(2); // widthUnit = cm
  pushUint32BE(resFixed); // vRes (16.16 fixed)
  pushUint16BE(1); // vResUnit = pixels/inch
  pushUint16BE(2); // heightUnit = cm

  // Block 1: 8BIM Resource 1006 (0x03EE) — Extra Alpha/Spot Channel Names ONLY
  // CRITICAL: Never include process channel names ('Cyan', 'Magenta', etc.) here,
  // otherwise Adobe Illustrator detects a Spot vs Process name collision.
  const nameParts = extraChannelNames.map((n) => writeAsciiPascalString(n));
  const totalNameBytes = nameParts.reduce((s, p) => s + p.length, 0);
  pushBytes([0x38, 0x42, 0x49, 0x4d]); // '8BIM'
  pushUint16BE(1006);
  pushUint16BE(0); // empty Pascal string name (2 bytes)
  pushUint32BE(totalNameBytes);
  for (const part of nameParts) pushBytes(part);
  if (totalNameBytes % 2 === 1) chunks.push(0);

  // Block 2: 8BIM Resource 1045 (0x0415) — Unicode Extra Channel Names (Adobe CC)
  const unicodeBytes: number[] = [];
  for (const name of extraChannelNames) {
    const lenWithNull = name.length + 1;
    unicodeBytes.push(
      (lenWithNull >>> 24) & 0xff,
      (lenWithNull >>> 16) & 0xff,
      (lenWithNull >>> 8) & 0xff,
      lenWithNull & 0xff
    );
    for (let i = 0; i < name.length; i++) {
      const code = name.charCodeAt(i);
      unicodeBytes.push((code >> 8) & 0xff, code & 0xff);
    }
    unicodeBytes.push(0, 0); // UTF-16 null terminator
  }
  pushBytes([0x38, 0x42, 0x49, 0x4d]); // '8BIM'
  pushUint16BE(1045);
  pushUint16BE(0);
  pushUint32BE(unicodeBytes.length);
  pushBytes(unicodeBytes);
  if (unicodeBytes.length % 2 === 1) chunks.push(0);

  // Block 3: 8BIM Resource 1077 (0x0435) — DisplayInfo v1 (13 bytes per extra channel)
  // ColorSpace = 2 (CMYK): in Photoshop DisplayInfo, 0 = 100% ink and 0xffff = 0% ink.
  // cmyk_100 (0) matches Photoshop Action (Cyan: 100, Magenta: 100, Yellow: 100, Black: 100)
  const cmykVal = spotDisplayColor === 'cmyk_100' ? 0 : 0xffff;
  const blockLen = 4 + extraChannelNames.length * 13;
  pushBytes([0x38, 0x42, 0x49, 0x4d]); // '8BIM'
  pushUint16BE(1077);
  pushUint16BE(0);
  pushUint32BE(blockLen);
  pushUint32BE(1); // Version 1
  for (let i = 0; i < extraChannelNames.length; i++) {
    pushUint16BE(2); // ColorSpace = 2 (CMYK)
    pushUint16BE(cmykVal); // C
    pushUint16BE(cmykVal); // M
    pushUint16BE(cmykVal); // Y
    pushUint16BE(cmykVal); // K
    pushUint16BE(100); // Opacity / Solidity = 100%
    chunks.push(2); // Kind = 2 (Spot Color)
  }
  if (blockLen % 2 === 1) chunks.push(0);

  // Block 4: 8BIM Resource 1053 (0x041D) — AlphaIdentifiers
  const idLen = extraChannelNames.length * 4;
  pushBytes([0x38, 0x42, 0x49, 0x4d]); // '8BIM'
  pushUint16BE(1053);
  pushUint16BE(0);
  pushUint32BE(idLen);
  for (let i = 0; i < extraChannelNames.length; i++) {
    pushUint32BE(baseChannelCount + i);
  }

  return new Uint8Array(chunks);
}

/**
 * Converts sRGB [0..255] pixel to calibrated DTF CMYK [0..255] with clean K generation.
 */
export function rgbToDtfCmyk(
  r: number,
  g: number,
  b: number
): [number, number, number, number] {
  return rgbToCleanDtfCmyk(r, g, b);
}

export class StreamingTiffBuilder {
  private readonly opts: Omit<
    Required<TiffEncodeOptions>,
    'colorCalibration' | 'iccProfileBytes' | 'cmykColorBar'
  > & {
    colorCalibration?: ColorCalibrationConfig;
    iccProfileBytes?: Uint8Array | null;
    cmykColorBar?: CmykColorBarBandPx | null;
  };
  private readonly stripBuffers: Uint8Array[] = [];
  private readonly samplesPerPixel: number;

  constructor(options: TiffEncodeOptions) {
    this.opts = {
      ...options,
      spotChannelName: sanitizeSpotChannelName(options.spotChannelName),
      spotPolarity: options.spotPolarity || 'photoshop_inverted',
      spotDisplayColor: options.spotDisplayColor || 'cmyk_100',
      stripRows: options.stripRows || 256,
    };
    this.samplesPerPixel = options.colorMode === 'cmyk_w1' ? 5 : 4;
  }

  appendStrip(
    rgba: Uint8ClampedArray,
    spotWhite: Uint8Array,
    rowsInStrip: number,
    yStart = 0
  ): void {
    const pixelCount = this.opts.width * rowsInStrip;
    const buf = new Uint8Array(pixelCount * this.samplesPerPixel);
    const isCmyk = this.opts.colorMode === 'cmyk_w1';
    const invertSpot = this.opts.spotPolarity === 'photoshop_inverted';
    const calCfg = this.opts.colorCalibration;
    const calActive = isColorAdjustmentActive(calCfg);

    if (isCmyk) {
      for (let i = 0; i < pixelCount; i++) {
        const sIdx = i * 4;
        const dIdx = i * 5;
        const a = rgba[sIdx + 3];
        const w = spotWhite[i];
        const spotByte = invertSpot ? 255 - w : w;

        if (a === 0) {
          buf[dIdx + 4] = spotByte;
          continue;
        }
        const [c, m, y, k] = calActive
          ? calibrateRgbToCmyk(rgba[sIdx], rgba[sIdx + 1], rgba[sIdx + 2], calCfg)
          : rgbToDtfCmyk(rgba[sIdx], rgba[sIdx + 1], rgba[sIdx + 2]);
        const alphaScale = a / 255;
        buf[dIdx] = Math.round(c * alphaScale);
        buf[dIdx + 1] = Math.round(m * alphaScale);
        buf[dIdx + 2] = Math.round(y * alphaScale);
        buf[dIdx + 3] = Math.round(k * alphaScale);
        buf[dIdx + 4] = spotByte;
      }

      const cb = this.opts.cmykColorBar;
      if (cb && yStart + rowsInStrip > cb.topPx && yStart < cb.bottomPx) {
        const w = this.opts.width;
        const rStart = Math.max(0, cb.topPx - yStart);
        const rEnd = Math.min(rowsInStrip, cb.bottomPx - yStart);
        for (let r = rStart; r < rEnd; r++) {
          const rowPxBase = r * w;
          for (let x = 0; x < w; x++) {
            const dIdx = (rowPxBase + x) * 5;
            buf[dIdx] = 0;
            buf[dIdx + 1] = 0;
            buf[dIdx + 2] = 0;
            buf[dIdx + 3] = 0;
          }
          for (const blk of cb.blocks) {
            if (blk.kind === 'W') continue;
            const chOff =
              blk.kind === 'C' ? 0 : blk.kind === 'M' ? 1 : blk.kind === 'Y' ? 2 : 3;
            const x0 = Math.max(0, blk.startX);
            const x1 = Math.min(w, blk.endX);
            for (let x = x0; x < x1; x++) {
              buf[(rowPxBase + x) * 5 + chOff] = 255;
            }
          }
        }
      }
    } else {
      // RGB + Spot White: ExtraSamples=0 is a Spot plate (not Alpha), so composite empty areas onto white (255,255,255)
      for (let i = 0; i < pixelCount; i++) {
        const sIdx = i * 4;
        const dIdx = i * 4;
        const a = rgba[sIdx + 3];
        const w = spotWhite[i];
        const spotByte = invertSpot ? 255 - w : w;

        if (a === 0) {
          buf[dIdx] = 255;
          buf[dIdx + 1] = 255;
          buf[dIdx + 2] = 255;
          buf[dIdx + 3] = spotByte;
          continue;
        }

        let rr = rgba[sIdx];
        let gg = rgba[sIdx + 1];
        let bb = rgba[sIdx + 2];
        if (calActive && calCfg) {
          [rr, gg, bb] = calibrateRgbTuple(rr, gg, bb, calCfg);
        }

        if (a === 255) {
          buf[dIdx] = rr;
          buf[dIdx + 1] = gg;
          buf[dIdx + 2] = bb;
          buf[dIdx + 3] = spotByte;
        } else {
          const alpha = a / 255;
          const inv = 255 * (1 - alpha);
          buf[dIdx] = Math.round(rr * alpha + inv);
          buf[dIdx + 1] = Math.round(gg * alpha + inv);
          buf[dIdx + 2] = Math.round(bb * alpha + inv);
          buf[dIdx + 3] = spotByte;
        }
      }
    }

    this.stripBuffers.push(buf);
  }

  private buildMetadataHeader(stripByteCounts: number[]): Uint8Array {
    const {
      width,
      height,
      dpi,
      colorMode,
      spotChannelName,
      spotDisplayColor,
      stripRows,
      iccProfileBytes,
    } = this.opts;
    const isCmyk = colorMode === 'cmyk_w1';
    const spp = this.samplesPerPixel;
    const baseChannels = isCmyk ? 4 : 3;
    const numStrips = stripByteCounts.length;

    const safeSpotName = sanitizeSpotChannelName(spotChannelName);
    const softwareBytes = new TextEncoder().encode('SofNest Studio DTF\0');
    const photoshopResources = buildPhotoshopImageResources(
      [safeSpotName],
      baseChannels,
      spotDisplayColor,
      dpi
    );

    interface TagSpec {
      tag: number;
      type: number; // 1=BYTE, 2=ASCII, 3=SHORT, 4=LONG, 5=RATIONAL, 7=UNDEFINED
      count: number;
      valueOrData: number | Uint8Array;
    }

    const bitsPerSampleBytes = new Uint8Array(spp * 2);
    const bpsView = new DataView(bitsPerSampleBytes.buffer);
    for (let i = 0; i < spp; i++) bpsView.setUint16(i * 2, 8, true);

    const xResBytes = new Uint8Array(8);
    new DataView(xResBytes.buffer).setUint32(0, Math.round(dpi), true);
    new DataView(xResBytes.buffer).setUint32(4, 1, true);

    const yResBytes = new Uint8Array(8);
    new DataView(yResBytes.buffer).setUint32(0, Math.round(dpi), true);
    new DataView(yResBytes.buffer).setUint32(4, 1, true);

    const stripOffsetsBytes = new Uint8Array(numStrips * 4);
    const stripByteCountsBytes = new Uint8Array(numStrips * 4);
    const sbcView = new DataView(stripByteCountsBytes.buffer);
    for (let i = 0; i < numStrips; i++) {
      sbcView.setUint32(i * 4, stripByteCounts[i], true);
    }

    const tags: TagSpec[] = [
      { tag: 254, type: 4, count: 1, valueOrData: 0 }, // NewSubfileType
      { tag: 256, type: 4, count: 1, valueOrData: width },
      { tag: 257, type: 4, count: 1, valueOrData: height },
      { tag: 258, type: 3, count: spp, valueOrData: bitsPerSampleBytes },
      { tag: 259, type: 3, count: 1, valueOrData: 1 }, // Uncompressed
      { tag: 262, type: 3, count: 1, valueOrData: isCmyk ? 5 : 2 }, // 5=CMYK, 2=RGB
      { tag: 273, type: 4, count: numStrips, valueOrData: stripOffsetsBytes },
      { tag: 274, type: 3, count: 1, valueOrData: 1 }, // Orientation = TopLeft
      { tag: 277, type: 3, count: 1, valueOrData: spp },
      { tag: 278, type: 4, count: 1, valueOrData: stripRows },
      { tag: 279, type: 4, count: numStrips, valueOrData: stripByteCountsBytes },
      { tag: 282, type: 5, count: 1, valueOrData: xResBytes },
      { tag: 283, type: 5, count: 1, valueOrData: yResBytes },
      { tag: 284, type: 3, count: 1, valueOrData: 1 }, // Chunky
      { tag: 296, type: 3, count: 1, valueOrData: 2 }, // Inch
      { tag: 305, type: 2, count: softwareBytes.length, valueOrData: softwareBytes },
    ];

    if (isCmyk) {
      // Keep InkSet = 1 (CMYK) and omit NumberOfInks (Tag 334): libtiff rejects
      // NumberOfInks=4 when SamplesPerPixel=5 (4 CMYK + 1 ExtraSamples spot plate).
      tags.push({ tag: 332, type: 3, count: 1, valueOrData: 1 });
    }

    tags.push(
      { tag: 338, type: 3, count: 1, valueOrData: 0 }, // ExtraSamples = Unspecified (Spot Color)
      { tag: 34377, type: 1, count: photoshopResources.length, valueOrData: photoshopResources }
    );

    if (iccProfileBytes && iccProfileBytes.byteLength > 0) {
      // TIFF Tag 34675 (InterColorProfile)
      tags.push({
        tag: 34675,
        type: 7,
        count: iccProfileBytes.byteLength,
        valueOrData: iccProfileBytes,
      });
    }

    tags.sort((a, b) => a.tag - b.tag);

    const headerSize = 8;
    const ifdSize = 2 + tags.length * 12 + 4;
    let extraDataOffset = headerSize + ifdSize;

    const extraBlocks: Array<{ tagIdx: number; offset: number; data: Uint8Array }> = [];
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      if (t.valueOrData instanceof Uint8Array && t.valueOrData.byteLength > 4) {
        if (extraDataOffset % 2 === 1) extraDataOffset++;
        extraBlocks.push({ tagIdx: i, offset: extraDataOffset, data: t.valueOrData });
        extraDataOffset += t.valueOrData.byteLength;
      }
    }

    if (extraDataOffset % 4 !== 0) {
      extraDataOffset += 4 - (extraDataOffset % 4);
    }

    let cursor = extraDataOffset;
    const soView = new DataView(stripOffsetsBytes.buffer);
    for (let i = 0; i < numStrips; i++) {
      soView.setUint32(i * 4, cursor, true);
      cursor += stripByteCounts[i];
    }

    const metaBuf = new Uint8Array(extraDataOffset);
    const view = new DataView(metaBuf.buffer);

    metaBuf[0] = 0x49;
    metaBuf[1] = 0x49;
    view.setUint16(2, 42, true);
    view.setUint32(4, headerSize, true);

    view.setUint16(headerSize, tags.length, true);
    let entryOff = headerSize + 2;

    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      view.setUint16(entryOff, t.tag, true);
      view.setUint16(entryOff + 2, t.type, true);
      view.setUint32(entryOff + 4, t.count, true);

      if (typeof t.valueOrData === 'number') {
        if (t.type === 3) {
          view.setUint16(entryOff + 8, t.valueOrData, true);
        } else {
          view.setUint32(entryOff + 8, t.valueOrData, true);
        }
      } else if (t.valueOrData.byteLength <= 4) {
        metaBuf.set(t.valueOrData, entryOff + 8);
      } else {
        const blk = extraBlocks.find((b) => b.tagIdx === i)!;
        view.setUint32(entryOff + 8, blk.offset, true);
        metaBuf.set(blk.data, blk.offset);
      }
      entryOff += 12;
    }

    view.setUint32(entryOff, 0, true);
    return metaBuf;
  }

  async writeHeaderToSink(sink: { writeChunk: (chunk: Uint8Array) => Promise<void> }): Promise<number> {
    const numStrips = Math.ceil(this.opts.height / this.opts.stripRows);
    const stripByteCounts: number[] = [];
    for (let s = 0; s < numStrips; s++) {
      const rows = Math.min(this.opts.stripRows, this.opts.height - s * this.opts.stripRows);
      stripByteCounts.push(rows * this.opts.width * this.samplesPerPixel);
    }
    const metaBuf = this.buildMetadataHeader(stripByteCounts);
    await sink.writeChunk(metaBuf);
    return metaBuf.byteLength;
  }

  async flushToSink(sink: { writeChunk: (chunk: Uint8Array) => Promise<void> }): Promise<number> {
    if (this.stripBuffers.length === 0) return 0;
    let written = 0;
    for (const buf of this.stripBuffers) {
      await sink.writeChunk(buf);
      written += buf.byteLength;
    }
    this.stripBuffers.length = 0;
    return written;
  }

  buildBlob(): Blob {
    const stripByteCounts = this.stripBuffers.map((b) => b.byteLength);
    const metaBuf = this.buildMetadataHeader(stripByteCounts);

    const parts: BlobPart[] = [metaBuf as unknown as BlobPart];
    for (const strip of this.stripBuffers) {
      parts.push(strip as unknown as BlobPart);
    }

    const blob = new Blob(parts, { type: 'image/tiff' });
    this.stripBuffers.length = 0;
    return blob;
  }
}
