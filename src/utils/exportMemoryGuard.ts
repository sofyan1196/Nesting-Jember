import type {
  CustomIccMetadata,
  ExportSettings,
  PrtQualityMode,
} from '../types/dtf';
import {
  PRT_MAX_SAFE_BYTES,
  PRT_STREAM_MAX_BYTES,
  resolvePrtMetrics,
} from './prtEncoder';

export type MemoryGuardSeverity = 'ok' | 'caution' | 'blocked';

export type MemoryGuardAction =
  | 'switch_to_strip_tiff'
  | 'lower_dpi_150'
  | 'split_shorter_panel';

export interface PanelMemoryAssessment {
  sheetIndex: number;
  sheetHeightCm: number;
  pixelWidth: number;
  pixelHeight: number;
  totalPixels: number;
  estimatedOutputBytes: number;
  estimatedPeakRamBytes: number;
  isStripRendered: boolean;
  severity: MemoryGuardSeverity;
  headline: string;
  detail: string;
  recommendedAction: MemoryGuardAction | null;
}

export interface BatchMemoryAssessment {
  panels: PanelMemoryAssessment[];
  worstSeverity: MemoryGuardSeverity;
  blockedPanels: PanelMemoryAssessment[];
  cautionPanels: PanelMemoryAssessment[];
  totalEstimatedOutputBytes: number;
  maxPeakRamBytes: number;
  primaryRecommendation: MemoryGuardAction | null;
}

/**
 * Chromium / Electron Skia hard bitmap limit is 32,767 px per side and ~268M px area.
 * Staying below 240M px and 32,767 px prevents silent blank canvas exports on PNG/PDF/Mask.
 */
export const MAX_FULL_CANVAS_DIM_PX = 32767;
export const MAX_FULL_CANVAS_AREA_PX = 240_000_000;

/**
 * Safe contiguous Blob / ArrayBuffer output cap for uncompressed TIFF in browser memory.
 * With direct disk streaming (Hot Folder / Desktop .exe), 32-bit Classic TIFF remains safe up to 3.85 GiB.
 */
export const TIFF_SAFE_MAX_BYTES = Math.round(1.75 * 1024 * 1024 * 1024);
export const TIFF_STREAM_MAX_BYTES = Math.round(3.85 * 1024 * 1024 * 1024);

/**
 * Panel height / output size threshold where we show an informational strip-render status.
 */
export const CAUTION_OUTPUT_BYTES = 700 * 1024 * 1024;
export const CAUTION_PANEL_LENGTH_CM = 200;

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${mb.toFixed(1)} MB`;
}

export function assessPanelMemorySafety(params: {
  sheetIndex: number;
  rollWidthCm: number;
  sheetHeightCm: number;
  format: ExportSettings['format'];
  dpi: 150 | 300;
  prtQualityMode?: PrtQualityMode;
  customIccMeta?: CustomIccMetadata | null;
  canStreamToDisk?: boolean;
}): PanelMemoryAssessment {
  const {
    sheetIndex,
    rollWidthCm,
    sheetHeightCm,
    format,
    dpi,
    prtQualityMode = '720x2400_8p',
    customIccMeta,
    canStreamToDisk = false,
  } = params;

  const pxPerCm = dpi / 2.54;

  if (format === 'hoson_prt') {
    const metrics = resolvePrtMetrics(rollWidthCm, sheetHeightCm, prtQualityMode, customIccMeta);
    const estBytes = metrics.estimatedBytes;
    const totalPixels = metrics.widthPx * metrics.heightPx;
    // Strip canvas holds ~widthPx * 280 * 4 bytes + 4 MB chunk buffer when streaming directly to disk
    const scratchRam = metrics.widthPx * 300 * 16 + 16 * 1024 * 1024;
    const peakRam = canStreamToDisk ? scratchRam : estBytes + scratchRam;
    const activeMaxBytes = canStreamToDisk ? PRT_STREAM_MAX_BYTES : PRT_MAX_SAFE_BYTES;

    if (estBytes > activeMaxBytes) {
      return {
        sheetIndex,
        sheetHeightCm,
        pixelWidth: metrics.widthPx,
        pixelHeight: metrics.heightPx,
        totalPixels,
        estimatedOutputBytes: estBytes,
        estimatedPeakRamBytes: peakRam,
        isStripRendered: true,
        severity: 'blocked',
        headline: `Panel ${sheetIndex + 1} terlalu besar untuk .PRT (${formatBytesCompact(estBytes)})`,
        detail: canStreamToDisk
          ? `Ukuran .PRT melebihi batas format 32-bit (${formatBytesCompact(PRT_STREAM_MAX_BYTES)}). Gunakan TIFF CMYK + Spot agar tetap 300 DPI tanpa turun ke 4Pass, atau bagi panel lebih pendek.`
          : `Ukuran .PRT melebihi batas unduhan browser (${formatBytesCompact(PRT_MAX_SAFE_BYTES)}). Pakai TIFF CMYK + Spot (tetap 300 DPI, jauh lebih ringkas), atau aktifkan Hot Folder / Desktop .exe untuk stream ke disk.`,
        recommendedAction: 'switch_to_strip_tiff',
      };
    }

    if (estBytes >= CAUTION_OUTPUT_BYTES || sheetHeightCm > CAUTION_PANEL_LENGTH_CM) {
      return {
        sheetIndex,
        sheetHeightCm,
        pixelWidth: metrics.widthPx,
        pixelHeight: metrics.heightPx,
        totalPixels,
        estimatedOutputBytes: estBytes,
        estimatedPeakRamBytes: peakRam,
        isStripRendered: true,
        severity: 'caution',
        headline: canStreamToDisk
          ? `Stream Langsung ke Disk Aktif · .PRT ${sheetHeightCm} cm (${formatBytesCompact(estBytes)})`
          : `Mode Hemat Memori Aktif · .PRT ${sheetHeightCm} cm (${formatBytesCompact(estBytes)})`,
        detail: canStreamToDisk
          ? 'Dirender per 256 baris dan langsung ditulis ke disk per 4 MB — RAM aman tanpa menurunkan pass.'
          : 'Dirender bertahap per 256 baris dalam 8/12-Pass penuh agar tetap stabil tanpa menurunkan kualitas cetak.',
        recommendedAction: null,
      };
    }

    return {
      sheetIndex,
      sheetHeightCm,
      pixelWidth: metrics.widthPx,
      pixelHeight: metrics.heightPx,
      totalPixels,
      estimatedOutputBytes: estBytes,
      estimatedPeakRamBytes: peakRam,
      isStripRendered: true,
      severity: 'ok',
      headline: `Aman (${formatBytesCompact(estBytes)})`,
      detail: 'Strip-rendering aktif.',
      recommendedAction: null,
    };
  }

  const pixelWidth = Math.max(1, Math.round(rollWidthCm * pxPerCm));
  const pixelHeight = Math.max(1, Math.round(sheetHeightCm * pxPerCm));
  const totalPixels = pixelWidth * pixelHeight;

  if (format === 'tiff_cmyk_w1' || format === 'tiff_rgb_w1') {
    const spp = format === 'tiff_cmyk_w1' ? 5 : 4;
    const estBytes = totalPixels * spp + 64 * 1024;
    const stripScratchBytes = pixelWidth * 280 * 8 + 8 * 1024 * 1024;
    const peakRam = canStreamToDisk ? stripScratchBytes : estBytes + stripScratchBytes;
    const activeMaxBytes = canStreamToDisk ? TIFF_STREAM_MAX_BYTES : TIFF_SAFE_MAX_BYTES;

    if (estBytes > activeMaxBytes) {
      const maxSafeCm = Math.floor(
        ((activeMaxBytes - 64 * 1024) / (pixelWidth * spp) / pxPerCm) * 10
      ) / 10;
      return {
        sheetIndex,
        sheetHeightCm,
        pixelWidth,
        pixelHeight,
        totalPixels,
        estimatedOutputBytes: estBytes,
        estimatedPeakRamBytes: peakRam,
        isStripRendered: true,
        severity: 'blocked',
        headline: `Panel ${sheetIndex + 1} (${sheetHeightCm} cm @ ${dpi} DPI) melebihi batas aman ${formatBytesCompact(activeMaxBytes)}`,
        detail: `Estimasi file TIFF ${formatBytesCompact(estBytes)}. Untuk ${dpi} DPI maksimal ±${maxSafeCm} cm per panel — turunkan ke 150 DPI atau pecah panjang roll menjadi beberapa panel.`,
        recommendedAction: dpi === 300 ? 'lower_dpi_150' : 'split_shorter_panel',
      };
    }

    if (estBytes >= CAUTION_OUTPUT_BYTES || sheetHeightCm > CAUTION_PANEL_LENGTH_CM) {
      return {
        sheetIndex,
        sheetHeightCm,
        pixelWidth,
        pixelHeight,
        totalPixels,
        estimatedOutputBytes: estBytes,
        estimatedPeakRamBytes: peakRam,
        isStripRendered: true,
        severity: 'caution',
        headline: `Mode Hemat Memori Aktif · Panel ${sheetHeightCm} cm (${formatBytesCompact(estBytes)})`,
        detail: canStreamToDisk
          ? 'Dirender bertahap per 256 baris dan langsung ditulis ke disk agar hemat RAM.'
          : 'Dirender bertahap per 256 baris agar tetap aman untuk panel panjang.',
        recommendedAction: null,
      };
    }

    return {
      sheetIndex,
      sheetHeightCm,
      pixelWidth,
      pixelHeight,
      totalPixels,
      estimatedOutputBytes: estBytes,
      estimatedPeakRamBytes: peakRam,
      isStripRendered: true,
      severity: 'ok',
      headline: `Aman (${formatBytesCompact(estBytes)})`,
      detail: 'Strip-rendering 256 baris aktif.',
      recommendedAction: null,
    };
  }

  // Full-canvas formats: png_rgba, pdf_print, w1_mask_png
  const estOutputBytes =
    format === 'pdf_print'
      ? Math.round(totalPixels * 1.4)
      : Math.round(totalPixels * 1.2);
  // Full canvas backing store + getImageData + PNG/PDF encode buffer (~12 bytes/px worst case)
  const peakRam = totalPixels * 12;

  const exceedsDim =
    pixelWidth > MAX_FULL_CANVAS_DIM_PX || pixelHeight > MAX_FULL_CANVAS_DIM_PX;
  const exceedsArea = totalPixels > MAX_FULL_CANVAS_AREA_PX;

  if (exceedsDim || exceedsArea) {
    const maxSafeCm = Math.floor((MAX_FULL_CANVAS_DIM_PX / pxPerCm) * 10) / 10;
    return {
      sheetIndex,
      sheetHeightCm,
      pixelWidth,
      pixelHeight,
      totalPixels,
      estimatedOutputBytes: estOutputBytes,
      estimatedPeakRamBytes: peakRam,
      isStripRendered: false,
      severity: 'blocked',
      headline: `Panel ${sheetIndex + 1} (${pixelWidth}×${pixelHeight} px) melebihi batas kanvas PNG/PDF`,
      detail: `Format PNG/PDF memakai kanvas tunggal (maks ${MAX_FULL_CANVAS_DIM_PX.toLocaleString('id-ID')} px / ±${maxSafeCm} cm @ ${dpi} DPI). Gunakan TIFF Strip-Render agar panel >2–3 meter tetap aman.`,
      recommendedAction: 'switch_to_strip_tiff',
    };
  }

  if (peakRam >= CAUTION_OUTPUT_BYTES || sheetHeightCm > CAUTION_PANEL_LENGTH_CM) {
    return {
      sheetIndex,
      sheetHeightCm,
      pixelWidth,
      pixelHeight,
      totalPixels,
      estimatedOutputBytes: estOutputBytes,
      estimatedPeakRamBytes: peakRam,
      isStripRendered: false,
      severity: 'caution',
      headline: `Panel panjang (${sheetHeightCm} cm) · Estimasi RAM kanvas ${formatBytesCompact(peakRam)}`,
      detail:
        'Untuk panel di atas 2 meter, format TIFF (Strip-Render) jauh lebih hemat memori dibanding PNG/PDF.',
      recommendedAction: 'switch_to_strip_tiff',
    };
  }

  return {
    sheetIndex,
    sheetHeightCm,
    pixelWidth,
    pixelHeight,
    totalPixels,
    estimatedOutputBytes: estOutputBytes,
    estimatedPeakRamBytes: peakRam,
    isStripRendered: false,
    severity: 'ok',
    headline: `Aman (${formatBytesCompact(estOutputBytes)})`,
    detail: 'Ukuran kanvas masih dalam batas memori standar.',
    recommendedAction: null,
  };
}

export function assessBatchMemorySafety(params: {
  sheetTargets: Array<{ sheetIndex: number; sheetHeightCm: number; rollWidthCm?: number }>;
  rollWidthCm: number;
  format: ExportSettings['format'];
  dpi: 150 | 300;
  prtQualityMode?: PrtQualityMode;
  customIccMeta?: CustomIccMetadata | null;
  canStreamToDisk?: boolean;
}): BatchMemoryAssessment {
  const panels = params.sheetTargets.map((target) =>
    assessPanelMemorySafety({
      sheetIndex: target.sheetIndex,
      rollWidthCm: target.rollWidthCm ?? params.rollWidthCm,
      sheetHeightCm: target.sheetHeightCm,
      format: params.format,
      dpi: params.dpi,
      prtQualityMode: params.prtQualityMode,
      customIccMeta: params.customIccMeta,
      canStreamToDisk: params.canStreamToDisk,
    })
  );

  const blockedPanels = panels.filter((p) => p.severity === 'blocked');
  const cautionPanels = panels.filter((p) => p.severity === 'caution');
  const worstSeverity: MemoryGuardSeverity =
    blockedPanels.length > 0
      ? 'blocked'
      : cautionPanels.length > 0
        ? 'caution'
        : 'ok';

  const totalEstimatedOutputBytes = panels.reduce(
    (sum, p) => sum + p.estimatedOutputBytes,
    0
  );
  const maxPeakRamBytes = panels.reduce(
    (max, p) => Math.max(max, p.estimatedPeakRamBytes),
    0
  );

  const primaryRecommendation =
    blockedPanels[0]?.recommendedAction ||
    cautionPanels[0]?.recommendedAction ||
    null;

  return {
    panels,
    worstSeverity,
    blockedPanels,
    cautionPanels,
    totalEstimatedOutputBytes,
    maxPeakRamBytes,
    primaryRecommendation,
  };
}
