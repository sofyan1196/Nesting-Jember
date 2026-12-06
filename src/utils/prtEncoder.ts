import type {
  ColorCalibrationConfig,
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

export const PRT_QUALITY_SPECS: Record<PrtQualityMode, PrtQualitySpec> = {
  '720x2400_8p': {
    id: '720x2400_8p',
    xDpi: 720,
    yDpi: 2400,
    passes: 8,
    label: 'V720×2400 8Pass DPI (Kualitas Tinggi · FlexiPRINT)',
  },
  '720x1800_6p': {
    id: '720x1800_6p',
    xDpi: 720,
    yDpi: 1800,
    passes: 6,
    label: 'V720×1800 6Pass DPI (Produksi Seimbang)',
  },
  '720x1200_4p': {
    id: '720x1200_4p',
    xDpi: 720,
    yDpi: 1200,
    passes: 4,
    label: 'V720×1200 4Pass DPI (Cepat & File Ringan)',
  },
};

export const PRT_MAX_SAFE_BYTES = 1_850_000_000; // ~1.85 GB safe browser/Electron Blob ceiling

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
  qualityMode: PrtQualityMode = '720x2400_8p'
): PrtSheetMetrics {
  const spec = PRT_QUALITY_SPECS[qualityMode] ?? PRT_QUALITY_SPECS['720x2400_8p'];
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
}

/**
 * Streaming Hosonsoft (.prt) Binary Encoder for TT-HS4720-WV-Mini / HS_4720TH.
 * Verified byte-for-byte against FlexiPRINT .prt output:
 * - 48-byte LE Header (magic 0x00005555, xDpi, yDpi, bytesPerLine, height, width, 0, 5ch, 2bpp, passes, 0, 0)
 * - Line-interleaved 5 channels in exact order: K, C, M, Y, W (Spot_White)
 * - 2-bit MSB-first variable-dot packing (00, 01, 10, 11 -> 0%, 33%, 67%, 100%)
 * - Serpentine Floyd-Steinberg stochastic error diffusion with transparent-edge dot gating.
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
   */
  appendStripFrom720(
    rgba720: Uint8ClampedArray,
    spotWhite720: Uint8Array,
    rows720: number,
    y720Start: number,
    yOutStart: number,
    rowsOut: number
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
    const smoothStrength =
      (this.opts.smoothGradients ? 3.5 : 0) +
      (this.opts.ditherMode === 'smooth_stochastic' ? 2.5 : 0);

    // Step 1: Precompute continuous-tone [K, C, M, Y, W] per 720-DPI source row once
    const srcKCMYW = new Uint8Array(rows720 * w * 5);
    const rowHasInk = new Uint8Array(rows720);
    const rowMinX = new Int32Array(rows720).fill(w);
    const rowMaxX = new Int32Array(rows720).fill(-1);

    for (let r720 = 0; r720 < rows720; r720++) {
      const srcPxBase = r720 * w;
      const dstBase = srcPxBase * 5;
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
            srcKCMYW[dIdx] = k;
            srcKCMYW[dIdx + 1] = c;
            srcKCMYW[dIdx + 2] = m;
            srcKCMYW[dIdx + 3] = y;
          } else {
            const alphaScale = a / 255;
            srcKCMYW[dIdx] = Math.round(k * alphaScale);
            srcKCMYW[dIdx + 1] = Math.round(c * alphaScale);
            srcKCMYW[dIdx + 2] = Math.round(m * alphaScale);
            srcKCMYW[dIdx + 3] = Math.round(y * alphaScale);
          }
        }
        srcKCMYW[dIdx + 4] = whiteVal;

        anyInk = 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }

      rowHasInk[r720] = anyInk;
      rowMinX[r720] = minX;
      rowMaxX[r720] = maxX;
    }

    // Step 2: Emit `rowsOut` scanlines at `yDpi` with Serpentine 2-bit Floyd-Steinberg
    const cOff = bpl;
    const mOff = bpl * 2;
    const yOff = bpl * 3;
    const wOff = bpl * 4;
    const chOffsets = [0, cOff, mOff, yOff, wOff];

    for (let localOut = 0; localOut < rowsOut; localOut++) {
      const globalYOut = yOutStart + localOut;
      const mapped720 = Math.floor((globalYOut * xDpi) / yDpi) - y720Start;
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

        if (scanLeftToRight) {
          for (let x = activeStart; x <= activeEnd; x++) {
            const val = srcKCMYW[srcRowOff + x * 5 + ch];
            const errIdx = x + 1;
            if (val === 0) {
              ec[errIdx] = 0;
              continue;
            }

            let target = val + ec[errIdx];
            if (smoothStrength > 0 && val >= 8 && val <= 247) {
              const h = (((x * 73856093) ^ (globalYOut * 19349663) ^ (ch * 83492791)) >>> 0) & 1023;
              target += ((h / 1023) - 0.5) * 2 * smoothStrength;
            }
            if (target < 0) target = 0;
            else if (target > 255) target = 255;

            const dot = target < 42.5 ? 0 : target < 127.5 ? 1 : target < 212.5 ? 2 : 3;
            if (dot !== 0) {
              const shift = (3 - (x & 3)) << 1;
              rowSlice[chByteBase + (x >> 2)] |= dot << shift;
            }

            const qErr = target - dot * 85;
            ec[errIdx + 1] += qErr * 0.4375; // 7/16
            en[errIdx - 1] += qErr * 0.1875; // 3/16
            en[errIdx] += qErr * 0.3125;     // 5/16
            en[errIdx + 1] += qErr * 0.0625; // 1/16
          }
        } else {
          for (let x = activeEnd; x >= activeStart; x--) {
            const val = srcKCMYW[srcRowOff + x * 5 + ch];
            const errIdx = x + 1;
            if (val === 0) {
              ec[errIdx] = 0;
              continue;
            }

            let target = val + ec[errIdx];
            if (smoothStrength > 0 && val >= 8 && val <= 247) {
              const h = (((x * 73856093) ^ (globalYOut * 19349663) ^ (ch * 83492791)) >>> 0) & 1023;
              target += ((h / 1023) - 0.5) * 2 * smoothStrength;
            }
            if (target < 0) target = 0;
            else if (target > 255) target = 255;

            const dot = target < 42.5 ? 0 : target < 127.5 ? 1 : target < 212.5 ? 2 : 3;
            if (dot !== 0) {
              const shift = (3 - (x & 3)) << 1;
              rowSlice[chByteBase + (x >> 2)] |= dot << shift;
            }

            const qErr = target - dot * 85;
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

  buildBlob(): Blob {
    this.flushBatch();
    return new Blob(this.chunks as BlobPart[], { type: 'application/octet-stream' });
  }

  get writtenRows(): number {
    return this.totalRowsWritten;
  }
}
