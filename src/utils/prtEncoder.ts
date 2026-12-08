import type {
  ColorCalibrationConfig,
  CustomIccMetadata,
  PrtDitherMode,
  PrtQualityMode,
} from '../types/dtf';
import {
  calibrateRgbToCmyk,
  calibrateRgbToCmykWithIcc,
  isColorAdjustmentActive,
} from './colorCalibration';
import {
  sampleBakedRgbToCmykLut,
  type BakedRgbToCmykLut,
} from './iccProfile';
import { rgbToDtfCmyk } from './tiffEncoder';

export interface PrtQualitySpec {
  id: PrtQualityMode;
  xDpi: number;
  yDpi: number;
  passes: number;
  label: string;
}

export const PRT_QUALITY_SPECS: Record<Exclude<PrtQualityMode, 'icc_auto'>, PrtQualitySpec> = {
  '360x1200_2p': {
    id: '360x1200_2p',
    xDpi: 360,
    yDpi: 1200,
    passes: 2,
    label: 'V360×1200 2Pass',
  },
  '360x1800_3p': {
    id: '360x1800_3p',
    xDpi: 360,
    yDpi: 1800,
    passes: 3,
    label: 'V360×1800 3Pass',
  },
  '360x2400_4p': {
    id: '360x2400_4p',
    xDpi: 360,
    yDpi: 2400,
    passes: 4,
    label: 'V360×2400 4Pass',
  },
  '720x600_2p': {
    id: '720x600_2p',
    xDpi: 720,
    yDpi: 600,
    passes: 2,
    label: 'V720×600 2Pass',
  },
  '720x1200_4p': {
    id: '720x1200_4p',
    xDpi: 720,
    yDpi: 1200,
    passes: 4,
    label: 'V720×1200 4Pass (Cepat & Ringan)',
  },
  '720x1800_6p': {
    id: '720x1800_6p',
    xDpi: 720,
    yDpi: 1800,
    passes: 6,
    label: 'V720×1800 6Pass (Produksi Seimbang)',
  },
  '720x2400_8p': {
    id: '720x2400_8p',
    xDpi: 720,
    yDpi: 2400,
    passes: 8,
    label: 'V720×2400 8Pass (Kualitas Tinggi · FlexiPRINT)',
  },
  '720x3600_12p': {
    id: '720x3600_12p',
    xDpi: 720,
    yDpi: 3600,
    passes: 12,
    label: 'V720×3600 12Pass (Ultra Halus)',
  },
  '360x600_1p': {
    id: '360x600_1p',
    xDpi: 360,
    yDpi: 600,
    passes: 1,
    label: 'V360×600 1Pass (Draft)',
  },
};

export function resolvePrtQualitySpec(
  qualityMode: PrtQualityMode = '720x2400_8p',
  customIccMeta?: CustomIccMetadata | null
): PrtQualitySpec {
  if (qualityMode === 'icc_auto' && customIccMeta?.xDpi && customIccMeta?.yDpi) {
    const xDpi = customIccMeta.xDpi;
    const yDpi = customIccMeta.yDpi;
    const passes =
      customIccMeta.passes ??
      (yDpi >= 3600 ? 12 : yDpi >= 2400 ? 8 : yDpi >= 1800 ? 6 : yDpi >= 1200 ? 4 : 2);
    return {
      id: 'icc_auto',
      xDpi,
      yDpi,
      passes,
      label: `V${xDpi}×${yDpi} ${passes}Pass (dari ICC)`,
    };
  }
  if (qualityMode !== 'icc_auto' && PRT_QUALITY_SPECS[qualityMode]) {
    return PRT_QUALITY_SPECS[qualityMode];
  }
  return PRT_QUALITY_SPECS['720x2400_8p'];
}

export const PRT_MAX_SAFE_BYTES = Math.round(2.5 * 1024 * 1024 * 1024); // 2.50 GiB safe browser/Electron Blob ceiling
export const PRT_STREAM_MAX_BYTES = Math.round(3.95 * 1024 * 1024 * 1024); // 3.95 GiB direct disk-stream ceiling (32-bit safe)

export interface PrtSheetMetrics {
  xDpi: number;
  yDpi: number;
  passes: number;
  widthPx: number;
  heightPx: number;
  bytesPerLine: number;
  rowStrideBytes: number;
  estimatedBytes: number;
}

export function resolvePrtMetrics(
  widthCm: number,
  sheetHeightCm: number,
  qualityMode: PrtQualityMode = '720x2400_8p',
  customIccMeta?: CustomIccMetadata | null
): PrtSheetMetrics {
  const spec = resolvePrtQualitySpec(qualityMode, customIccMeta);
  const widthPx = Math.max(1, Math.round((widthCm / 2.54) * spec.xDpi));
  const heightPx = Math.max(1, Math.round((sheetHeightCm / 2.54) * spec.yDpi));
  const bytesPerLine = Math.ceil((widthPx * 2) / 32) * 4;
  const channels = 5; // K, C, M, Y, W
  const rowStrideBytes = bytesPerLine * channels;
  const estimatedBytes = 48 + rowStrideBytes * heightPx;

  return {
    xDpi: spec.xDpi,
    yDpi: spec.yDpi,
    passes: spec.passes,
    widthPx,
    heightPx,
    bytesPerLine,
    rowStrideBytes,
    estimatedBytes,
  };
}

export interface PrtColorBarBlock {
  startX: number;
  endX: number;
  kind: 'C' | 'M' | 'Y' | 'K' | 'W';
}

export interface PrtColorBarOverlay {
  barTop720: number;
  barBottom720: number;
  blocks: PrtColorBarBlock[];
  whiteVal: number;
}

export interface BinaryChunkSink {
  writeChunk: (chunk: Uint8Array) => Promise<void>;
  close?: () => Promise<void>;
}

export interface PrtEncodeOptions {
  widthPx: number;
  heightPx: number;
  xDpi: number;
  yDpi: number;
  passes: number;
  useColorCorrection?: boolean;
  ditherMode?: PrtDitherMode;
  smoothGradients?: boolean;
  colorCalibration?: ColorCalibrationConfig;
  iccLut?: BakedRgbToCmykLut | null;
  colorBarOverlay?: PrtColorBarOverlay | null;
  /** Optional PET film CMYK+W total ink cap (e.g. 305 = 305%) that trims excess W ink on heavy CMYK blacks without reducing CMYK density. */
  maxTotalFilmInkPercent?: number;
}

/**
 * Streaming Hosonsoft (.prt) Binary Encoder for TT-HS4720-WV-Mini / HS_4720TH.
 * Verified byte-for-byte against FlexiPRINT .prt output:
 * - 48-byte LE Header (magic 0x00005555, xDpi, yDpi, bytesPerLine, height, width, 0, 5ch, 2bpp, passes, 0, 0)
 * - Line-interleaved 5 channels in exact order: K, C, M, Y, W (Spot_White)
 * - 2-bit MSB-first variable-dot packing (00, 01, 10, 11 -> 0%, 24%, 54%, 100% calibrated Epson VSD drops)
 * - Serpentine Floyd-Steinberg stochastic error diffusion with zero-bias de-worming and solid lock.
 */
export class StreamingPrtBuilder {
  private readonly opts: PrtEncodeOptions;
  private readonly bytesPerLine: number;
  private readonly rowStrideBytes: number;
  private readonly chunks: Uint8Array[] = [];

  // Persistent rolling error rows per channel [0=K, 1=C, 2=M, 3=Y, 4=W]
  private errCurr: Float32Array[];
  private errNext: Float32Array[];
  private errActive = false;
  private totalRowsWritten = 0;

  // Batch ~4 MB per Blob part to minimize BlobPart overhead
  private readonly batchSizeRows: number;
  private batchBuf: Uint8Array;
  private batchUsedBytes = 0;

  constructor(options: PrtEncodeOptions) {
    this.opts = options;
    this.bytesPerLine = Math.ceil((options.widthPx * 2) / 32) * 4;
    this.rowStrideBytes = this.bytesPerLine * 5;

    const errLen = options.widthPx + 2;
    this.errCurr = Array.from({ length: 5 }, () => new Float32Array(errLen));
    this.errNext = Array.from({ length: 5 }, () => new Float32Array(errLen));

    this.chunks.push(this.buildHeader48Bytes());

    const targetBatchBytes = 4 * 1024 * 1024;
    this.batchSizeRows = Math.max(8, Math.floor(targetBatchBytes / this.rowStrideBytes));
    this.batchBuf = new Uint8Array(this.batchSizeRows * this.rowStrideBytes);
  }

  private buildHeader48Bytes(): Uint8Array {
    const header = new Uint8Array(48);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x00005555, true); // Hosonsoft .PRT magic signature
    view.setUint32(4, this.opts.xDpi, true);
    view.setUint32(8, this.opts.yDpi, true);
    view.setUint32(12, this.bytesPerLine, true);
    view.setUint32(16, this.opts.heightPx, true);
    view.setUint32(20, this.opts.widthPx, true);
    view.setUint32(24, 0, true); // compression = 0 (raw uncompressed)
    view.setUint32(28, 5, true); // 5 channels (K, C, M, Y, W)
    view.setUint32(32, 2, true); // 2 bits per pixel
    view.setUint32(36, this.opts.passes, true);
    view.setUint32(40, 0, true);
    view.setUint32(44, 0, true);
    return header;
  }

  private flushBatch(): void {
    if (this.batchUsedBytes === 0) return;
    if (this.batchUsedBytes === this.batchBuf.byteLength) {
      this.chunks.push(this.batchBuf);
      this.batchBuf = new Uint8Array(this.batchSizeRows * this.rowStrideBytes);
    } else {
      this.chunks.push(this.batchBuf.slice(0, this.batchUsedBytes));
    }
    this.batchUsedBytes = 0;
  }

  private allocateRowSlice(): Uint8Array {
    if (this.batchUsedBytes + this.rowStrideBytes > this.batchBuf.byteLength) {
      this.flushBatch();
    }
    const slice = this.batchBuf.subarray(
      this.batchUsedBytes,
      this.batchUsedBytes + this.rowStrideBytes
    );
    this.batchUsedBytes += this.rowStrideBytes;
    return slice;
  }

  /**
   * Fast-path for completely blank vertical bands (zero pixels, resets active dithering error).
   */
  appendEmptyRows(rowsOut: number): void {
    if (this.errActive) {
      for (let ch = 0; ch < 5; ch++) {
        this.errCurr[ch].fill(0);
        this.errNext[ch].fill(0);
      }
      this.errActive = false;
    }
    for (let i = 0; i < rowsOut; i++) {
      this.allocateRowSlice();
      this.totalRowsWritten++;
    }
  }

  /**
   * Converts a 720x720 DPI continuous-tone RGBA + Spot_White strip into `rowsOut`
   * 2-bit halftoned scanlines at `yDpi` (`1200`/`1800`/`2400`), packing `K, C, M, Y, W`.
   * When `flipVertical` is true, output scanlines are emitted bottom-to-top
   * (leading edge first, matching Hosonsoft PrintExp .PRT roll orientation).
   */
  appendStripFrom720(
    rgba720: Uint8ClampedArray,
    spotWhite720: Uint8Array,
    rows720: number,
    y720Start: number,
    yOutStart: number,
    rowsOut: number,
    flipVertical = false
  ): void {
    const w = this.opts.widthPx;
    const bpl = this.bytesPerLine;
    const xDpi = this.opts.xDpi;
    const yDpi = this.opts.yDpi;
    const useColorCorrection = this.opts.useColorCorrection !== false;
    const calCfg = useColorCorrection ? this.opts.colorCalibration : undefined;
    const calActive = useColorCorrection && isColorAdjustmentActive(calCfg);
    const iccLut = useColorCorrection ? (this.opts.iccLut ?? null) : null;
    const iccSample = iccLut
      ? (r: number, g: number, b: number) => sampleBakedRgbToCmykLut(iccLut, r, g, b)
      : null;
    const jitterAmp =
      (this.opts.smoothGradients ? 6.5 : 0) +
      (this.opts.ditherMode === 'smooth_stochastic' ? 5.5 : 3.5);
    const cb = this.opts.colorBarOverlay ?? null;
    const maxFilmInkBytes =
      this.opts.maxTotalFilmInkPercent && this.opts.maxTotalFilmInkPercent > 0
        ? Math.round((this.opts.maxTotalFilmInkPercent / 100) * 255)
        : 0;

    // Step 1: Precompute continuous-tone [K, C, M, Y, W] per 720-DPI source row once
    const srcKCMYW = new Uint8Array(rows720 * w * 5);
    const rowHasInk = new Uint8Array(rows720);
    const rowMinX = new Int32Array(rows720).fill(w);
    const rowMaxX = new Int32Array(rows720).fill(-1);

    for (let r720 = 0; r720 < rows720; r720++) {
      const globalY720 = y720Start + r720;
      const srcPxBase = r720 * w;
      const dstBase = srcPxBase * 5;

      // Pure single-channel override for CMYK-W nozzle purge Color Bar (zero cross-channel noise)
      if (cb && globalY720 >= cb.barTop720 && globalY720 < cb.barBottom720) {
        let minX = w;
        let maxX = -1;
        let anyInk = 0;
        for (const blk of cb.blocks) {
          const chIdx =
            blk.kind === 'K'
              ? 0
              : blk.kind === 'C'
                ? 1
                : blk.kind === 'M'
                  ? 2
                  : blk.kind === 'Y'
                    ? 3
                    : 4;
          const fillVal = blk.kind === 'W' ? cb.whiteVal : 255;
          if (fillVal === 0) continue;
          const x0 = Math.max(0, blk.startX);
          const x1 = Math.min(w, blk.endX);
          for (let x = x0; x < x1; x++) {
            srcKCMYW[dstBase + x * 5 + chIdx] = fillVal;
          }
          if (x0 < x1) {
            anyInk = 1;
            if (x0 < minX) minX = x0;
            if (x1 - 1 > maxX) maxX = x1 - 1;
          }
        }
        rowHasInk[r720] = anyInk;
        rowMinX[r720] = minX;
        rowMaxX[r720] = maxX;
        continue;
      }

      let anyInk = 0;
      let minX = w;
      let maxX = -1;

      for (let x = 0; x < w; x++) {
        const pxIdx = srcPxBase + x;
        const sIdx = pxIdx * 4;
        const a = rgba720[sIdx + 3];
        const whiteVal = spotWhite720[pxIdx];

        if (a === 0 && whiteVal === 0) {
          continue;
        }

        const dIdx = dstBase + x * 5;
        if (a > 0) {
          const rr = rgba720[sIdx];
          const gg = rgba720[sIdx + 1];
          const bb = rgba720[sIdx + 2];

          const [c, m, y, k] = !useColorCorrection
            ? rgbToDtfCmyk(rr, gg, bb)
            : iccSample
              ? calibrateRgbToCmykWithIcc(rr, gg, bb, calCfg, iccSample)
              : calActive
                ? calibrateRgbToCmyk(rr, gg, bb, calCfg)
                : rgbToDtfCmyk(rr, gg, bb);

          if (a === 255) {
            srcKCMYW[dIdx] = k <= 4 ? 0 : k >= 246 ? 255 : k;
            srcKCMYW[dIdx + 1] = c <= 4 ? 0 : c >= 246 ? 255 : c;
            srcKCMYW[dIdx + 2] = m <= 4 ? 0 : m >= 246 ? 255 : m;
            srcKCMYW[dIdx + 3] = y <= 4 ? 0 : y >= 246 ? 255 : y;
          } else {
            const alphaScale = a / 255;
            const kA = Math.round(k * alphaScale);
            const cA = Math.round(c * alphaScale);
            const mA = Math.round(m * alphaScale);
            const yA = Math.round(y * alphaScale);
            srcKCMYW[dIdx] = kA <= 4 ? 0 : kA;
            srcKCMYW[dIdx + 1] = cA <= 4 ? 0 : cA;
            srcKCMYW[dIdx + 2] = mA <= 4 ? 0 : mA;
            srcKCMYW[dIdx + 3] = yA <= 4 ? 0 : yA;
          }
        }
        let clampedWhiteVal = whiteVal;
        if (maxFilmInkBytes > 0 && clampedWhiteVal > 0 && a > 0) {
          const cmykSum =
            srcKCMYW[dIdx] + srcKCMYW[dIdx + 1] + srcKCMYW[dIdx + 2] + srcKCMYW[dIdx + 3];
          if (cmykSum + clampedWhiteVal > maxFilmInkBytes) {
            const minAnchor = Math.min(clampedWhiteVal, 56);
            clampedWhiteVal = Math.max(minAnchor, maxFilmInkBytes - cmykSum);
          }
        }
        srcKCMYW[dIdx + 4] = clampedWhiteVal;

        anyInk = 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }

      rowHasInk[r720] = anyInk;
      rowMinX[r720] = minX;
      rowMaxX[r720] = maxX;
    }

    // Step 2: Emit `rowsOut` scanlines at `yDpi` with Serpentine 2-bit Floyd-Steinberg
    // Calibrated Epson 4720 / I3200 physical drop area + PET film dot-gain [0, ~42%, ~74%, 100%]
    // Accounts for droplet spread (Area ~ Volume^(2/3)) so highlights/midtones match FlexiPRINT lightness.
    const DOT_LEVEL_1 = 108;
    const DOT_LEVEL_2 = 189;
    const DOT_LEVEL_3 = 255;
    const THRESH_1 = 54;
    const THRESH_2 = 148.5;
    const THRESH_3 = 222;

    const cOff = bpl;
    const mOff = bpl * 2;
    const yOff = bpl * 3;
    const wOff = bpl * 4;
    const chOffsets = [0, cOff, mOff, yOff, wOff];

    const totalOutH = this.opts.heightPx;
    for (let localOut = 0; localOut < rowsOut; localOut++) {
      const globalYOut = yOutStart + localOut;
      const sampleYOut = flipVertical ? totalOutH - 1 - globalYOut : globalYOut;
      const mapped720 = Math.floor((sampleYOut * xDpi) / yDpi) - y720Start;
      const r720 = mapped720 < 0 ? 0 : mapped720 >= rows720 ? rows720 - 1 : mapped720;

      const rowSlice = this.allocateRowSlice();
      this.totalRowsWritten++;

      if (!rowHasInk[r720]) {
        if (this.errActive) {
          for (let ch = 0; ch < 5; ch++) {
            this.errCurr[ch].fill(0);
            this.errNext[ch].fill(0);
          }
          this.errActive = false;
        }
        continue;
      }

      this.errActive = true;
      rowSlice.fill(0);

      const scanLeftToRight = (globalYOut & 1) === 0;
      const activeStart = Math.max(0, rowMinX[r720] - 2);
      const activeEnd = Math.min(w - 1, rowMaxX[r720] + 2);
      const srcRowOff = r720 * w * 5;

      for (let ch = 0; ch < 5; ch++) {
        const ec = this.errCurr[ch];
        const en = this.errNext[ch];
        const chByteBase = chOffsets[ch];
        const minInkVal = ch < 4 ? 4 : 0;

        if (scanLeftToRight) {
          for (let x = activeStart; x <= activeEnd; x++) {
            const val = srcKCMYW[srcRowOff + x * 5 + ch];
            const errIdx = x + 1;
            if (val <= minInkVal) {
              ec[errIdx] = 0;
              continue;
            }

            if (val >= 244) {
              const shift = (3 - (x & 3)) << 1;
              rowSlice[chByteBase + (x >> 2)] |= 3 << shift;
              ec[errIdx] = 0;
              continue;
            }

            let target = val + ec[errIdx];
            if (target < 0) target = 0;
            else if (target > 255) target = 255;

            let j = 0;
            if (val >= 10 && val <= 243) {
              const h =
                (Math.imul(x, 73856093) ^ Math.imul(globalYOut, 19349663) ^ Math.imul(ch, 83492791)) >>>
                22;
              j = ((h / 1023) - 0.5) * 2 * jitterAmp;
            }

            let dot: number;
            let dotLevel: number;
            if (target < THRESH_1 + j) {
              dot = 0;
              dotLevel = 0;
            } else if (target < THRESH_2 + j) {
              dot = 1;
              dotLevel = DOT_LEVEL_1;
            } else if (target < THRESH_3 + j) {
              dot = 2;
              dotLevel = DOT_LEVEL_2;
            } else {
              dot = 3;
              dotLevel = DOT_LEVEL_3;
            }

            if (dot !== 0) {
              const shift = (3 - (x & 3)) << 1;
              rowSlice[chByteBase + (x >> 2)] |= dot << shift;
            }

            const qErr = target - dotLevel;
            ec[errIdx + 1] += qErr * 0.4375; // 7/16
            en[errIdx - 1] += qErr * 0.1875; // 3/16
            en[errIdx] += qErr * 0.3125;     // 5/16
            en[errIdx + 1] += qErr * 0.0625; // 1/16
          }
        } else {
          for (let x = activeEnd; x >= activeStart; x--) {
            const val = srcKCMYW[srcRowOff + x * 5 + ch];
            const errIdx = x + 1;
            if (val <= minInkVal) {
              ec[errIdx] = 0;
              continue;
            }

            if (val >= 244) {
              const shift = (3 - (x & 3)) << 1;
              rowSlice[chByteBase + (x >> 2)] |= 3 << shift;
              ec[errIdx] = 0;
              continue;
            }

            let target = val + ec[errIdx];
            if (target < 0) target = 0;
            else if (target > 255) target = 255;

            let j = 0;
            if (val >= 10 && val <= 243) {
              const h =
                (Math.imul(x, 73856093) ^ Math.imul(globalYOut, 19349663) ^ Math.imul(ch, 83492791)) >>>
                22;
              j = ((h / 1023) - 0.5) * 2 * jitterAmp;
            }

            let dot: number;
            let dotLevel: number;
            if (target < THRESH_1 + j) {
              dot = 0;
              dotLevel = 0;
            } else if (target < THRESH_2 + j) {
              dot = 1;
              dotLevel = DOT_LEVEL_1;
            } else if (target < THRESH_3 + j) {
              dot = 2;
              dotLevel = DOT_LEVEL_2;
            } else {
              dot = 3;
              dotLevel = DOT_LEVEL_3;
            }

            if (dot !== 0) {
              const shift = (3 - (x & 3)) << 1;
              rowSlice[chByteBase + (x >> 2)] |= dot << shift;
            }

            const qErr = target - dotLevel;
            ec[errIdx - 1] += qErr * 0.4375; // 7/16
            en[errIdx + 1] += qErr * 0.1875; // 3/16
            en[errIdx] += qErr * 0.3125;     // 5/16
            en[errIdx - 1] += qErr * 0.0625; // 1/16
          }
        }

        // Swap error buffers and clear next row for upcoming scanline
        this.errCurr[ch] = en;
        this.errNext[ch] = ec;
        ec.fill(0);
      }
    }
  }

  async flushToSink(sink: BinaryChunkSink): Promise<void> {
    if (this.chunks.length === 0) return;
    for (const chunk of this.chunks) {
      await sink.writeChunk(chunk);
    }
    this.chunks.length = 0;
  }

  async finishToSink(sink: BinaryChunkSink): Promise<void> {
    this.flushBatch();
    await this.flushToSink(sink);
  }

  buildBlob(): Blob {
    this.flushBatch();
    const blob = new Blob(this.chunks as BlobPart[], { type: 'application/octet-stream' });
    this.chunks.length = 0;
    return blob;
  }

  get writtenRows(): number {
    return this.totalRowsWritten;
  }
}
