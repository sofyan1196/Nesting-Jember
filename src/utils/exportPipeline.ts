import { jsPDF } from 'jspdf';
import type {
  CanvasCutLine,
  CanvasTextLabel,
  DesignAsset,
  ExportSettings,
  PlacedItem,
  RollConfig,
  SpotWhiteConfig,
} from '../types/dtf';
import {
  drawManualCutGuidesToContext,
  drawTextLabelsToContext,
  estimateTextLabelBoxCm,
} from './canvasAnnotations';
import {
  computeSpotWhiteMask,
  resolveBlackWhiteMode,
  resolveChokeRadiusPx,
} from './spotWhiteEngine';
import { sanitizeSpotChannelName, StreamingTiffBuilder } from './tiffEncoder';
import {
  applyColorCalibrationToImageData,
  isColorAdjustmentActive,
} from './colorCalibration';
import {
  buildRgbToCmykLutFromIcc,
  createBuiltInSrgbIccProfile,
} from './iccProfile';
import {
  type BinaryChunkSink,
  PRT_MAX_SAFE_BYTES,
  PRT_STREAM_MAX_BYTES,
  resolvePrtMetrics,
  resolvePrtQualitySpec,
  StreamingPrtBuilder,
} from './prtEncoder';
import {
  buildColorBarBlocksCm,
  getColorBarPlacementCm,
  type ColorBarSwatchKind,
} from './colorBarLayout';
import { assessPanelMemorySafety } from './exportMemoryGuard';

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function sanitizeExportPrefix(rawPrefix?: string): string {
  const cleaned = String(rawPrefix ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'DTF';
}

export function buildExportFilename(params: {
  sheetIndex: number;
  filePrefix?: string;
  repeatCount?: number;
  format: ExportSettings['format'];
}): string {
  const prefix = sanitizeExportPrefix(params.filePrefix);
  const panelNum = Math.max(1, Math.floor(params.sheetIndex) + 1);
  const safeRepeat = Math.max(1, Math.min(9999, Math.round(params.repeatCount || 1)));
  const repeatTag = safeRepeat > 1 ? `_x${safeRepeat}` : '';
  const stem = `${prefix}${panelNum}${repeatTag}`;

  switch (params.format) {
    case 'tiff_cmyk_w1':
    case 'tiff_rgb_w1':
      return `${stem}.tiff`;
    case 'hoson_prt':
      return `${stem}.prt`;
    case 'w1_mask_png':
      return `${stem}_MASK.png`;
    case 'pdf_print':
      return `${stem}.pdf`;
    case 'png_rgba':
      return `${stem}.png`;
  }
}

export function getLocalExportDateFolder(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveHotFolderExportSubdir(
  organizeByDateFolder?: boolean,
  date: Date = new Date()
): string | undefined {
  if (organizeByDateFolder === false) return undefined;
  return getLocalExportDateFolder(date);
}

function drawPlacedItemToContext(
  ctx: CanvasRenderingContext2D,
  item: PlacedItem,
  asset: DesignAsset,
  pxPerCm: number,
  sheetWidthCm: number,
  mirrorHorizontal: boolean
): void {
  const rawX = mirrorHorizontal
    ? sheetWidthCm - (item.xCm + item.widthCm)
    : item.xCm;
  const xPx = rawX * pxPerCm;
  const yPx = item.yCm * pxPerCm;
  const wPx = item.widthCm * pxPerCm;
  const hPx = item.heightCm * pxPerCm;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const cx = xPx + wPx / 2;
  const cy = yPx + hPx / 2;
  ctx.translate(cx, cy);
  if (mirrorHorizontal) {
    ctx.scale(-1, 1);
  }
  const deg = item.rotationDeg || 0;
  if (deg !== 0) {
    ctx.rotate((deg * Math.PI) / 180);
  }
  if (item.mirrored) {
    ctx.scale(-1, 1);
  }
  const drawW = asset.widthCm * pxPerCm;
  const drawH = asset.heightCm * pxPerCm;
  ctx.drawImage(asset.canvas, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function drawCutMarks(
  ctx: CanvasRenderingContext2D,
  sheetWidthPx: number,
  sheetHeightPx: number,
  marginCm: number,
  pxPerCm: number
): void {
  const m = marginCm * pxPerCm;
  const markLen = Math.round(0.45 * pxPerCm);
  ctx.save();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = Math.max(1, Math.round(pxPerCm * 0.03));

  const corners: Array<[number, number, number, number]> = [
    [m, m, 1, 1],
    [sheetWidthPx - m, m, -1, 1],
    [m, sheetHeightPx - m, 1, -1],
    [sheetWidthPx - m, sheetHeightPx - m, -1, -1],
  ];

  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + markLen * dx, cy);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy + markLen * dy);
    ctx.stroke();
  }
  ctx.restore();
}

interface ColorBarBlock {
  startX: number;
  endX: number;
  kind: ColorBarSwatchKind;
  fill: string;
}

function buildColorBarLayout(
  sheetWidthPx: number,
  marginCm: number,
  pxPerCm: number
): ColorBarBlock[] {
  const sheetWidthCm = sheetWidthPx / Math.max(1e-6, pxPerCm);
  return buildColorBarBlocksCm(sheetWidthCm, marginCm).map((blk) => ({
    startX: Math.max(0, Math.round(blk.startCm * pxPerCm)),
    endX: Math.min(sheetWidthPx, Math.round((blk.startCm + blk.widthCm) * pxPerCm)),
    kind: blk.kind,
    fill: blk.fill,
  }));
}

function getColorBarBandPx(
  sheetHeightPx: number,
  pxPerCm: number
): { barTopPx: number; barBottomPx: number; barHeightPx: number } {
  const sheetHeightCm = sheetHeightPx / Math.max(1e-6, pxPerCm);
  const placement = getColorBarPlacementCm(sheetHeightCm);
  const barTopPx = Math.max(0, Math.round(placement.topCm * pxPerCm));
  const barBottomPx = Math.min(sheetHeightPx, Math.round(placement.bottomCm * pxPerCm));
  return {
    barTopPx,
    barBottomPx,
    barHeightPx: Math.max(1, barBottomPx - barTopPx),
  };
}

function drawBottomColorBar(
  ctx: CanvasRenderingContext2D,
  sheetWidthPx: number,
  sheetHeightPx: number,
  marginCm: number,
  pxPerCm: number
): void {
  const { barTopPx, barHeightPx } = getColorBarBandPx(sheetHeightPx, pxPerCm);
  const blocks = buildColorBarLayout(sheetWidthPx, marginCm, pxPerCm);

  ctx.save();
  // Clear CMYK+W bar band cleanly before drawing purge blocks
  ctx.clearRect(0, barTopPx, sheetWidthPx, barHeightPx);
  for (const blk of blocks) {
    if (blk.kind === 'W') {
      // Leave alpha = 0 for White block in canvas so CMYK stays 0/0/0/0,
      // while Spot White mask fills it with white ink
      continue;
    }
    ctx.fillStyle = blk.fill;
    ctx.fillRect(blk.startX, barTopPx, blk.endX - blk.startX, barHeightPx);
  }
  ctx.restore();
}

function applyBottomColorBarToSpotMask(
  spotMask: Uint8Array,
  bandTopPx: number,
  bandHeight: number,
  sheetWidthPx: number,
  sheetHeightPx: number,
  marginCm: number,
  pxPerCm: number,
  whiteDensityPercent: number
): void {
  const { barTopPx, barBottomPx } = getColorBarBandPx(sheetHeightPx, pxPerCm);
  const bandBottomPx = bandTopPx + bandHeight;
  if (bandBottomPx <= barTopPx || bandTopPx >= barBottomPx) return;

  const blocks = buildColorBarLayout(sheetWidthPx, marginCm, pxPerCm);
  const whiteVal = Math.min(255, Math.max(0, Math.round((whiteDensityPercent / 100) * 255)));

  const rowStart = Math.max(0, barTopPx - bandTopPx);
  const rowEnd = Math.min(bandHeight, barBottomPx - bandTopPx);
  for (let r = rowStart; r < rowEnd; r++) {
    const rowOff = r * sheetWidthPx;
    spotMask.fill(0, rowOff, rowOff + sheetWidthPx);
    for (const blk of blocks) {
      if (blk.kind === 'W') {
        spotMask.fill(whiteVal, rowOff + blk.startX, rowOff + blk.endX);
      }
    }
  }
}

function resolveTiffIccProfileBytes(
  exportSettings: ExportSettings,
  colorMode: 'cmyk_w1' | 'rgb_w1',
  customIccBytes?: Uint8Array | null
): Uint8Array | null {
  const cal = exportSettings.colorCalibration;
  const iccMode = cal?.iccMode ?? 'built_in_srgb';
  if (iccMode === 'none') return null;

  if (iccMode === 'custom_icc' && customIccBytes && customIccBytes.byteLength > 0) {
    const cs = cal?.customIccMeta?.colorSpace;
    if (colorMode === 'cmyk_w1' && cs === 'CMYK') return customIccBytes;
    if (colorMode === 'rgb_w1' && cs === 'RGB') return customIccBytes;
    // Incompatible ICC space with TIFF photometric mode: fall back cleanly
    return colorMode === 'rgb_w1' ? createBuiltInSrgbIccProfile() : null;
  }

  if (colorMode === 'rgb_w1' && iccMode === 'built_in_srgb') {
    return createBuiltInSrgbIccProfile();
  }
  return null;
}

export async function exportSheetPrintFile(params: {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  sheetIndex: number;
  roll: RollConfig;
  sheetHeightCm: number;
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
  customIccBytes?: Uint8Array | null;
  chunkSink?: BinaryChunkSink | null;
  onProgress: (percent: number, label: string) => void;
}): Promise<{
  blob: Blob | null;
  byteLength: number;
  filename: string;
  pixelWidth: number;
  pixelHeight: number;
}> {
  const {
    assets,
    placedItems,
    textLabels = [],
    manualCutLines = [],
    sheetIndex,
    roll,
    sheetHeightCm,
    spotConfig,
    exportSettings,
    customIccBytes,
    chunkSink = null,
    onProgress,
  } = params;

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const sheetItems = placedItems.filter((it) => it.sheetIndex === sheetIndex);
  const sheetLabels = textLabels.filter((l) => l.sheetIndex === sheetIndex);
  const sheetCutLines = manualCutLines.filter((c) => c.sheetIndex === sheetIndex);
  const hasItemCutMarks = sheetItems.some(
    (it) =>
      (it.cutMarkMode && it.cutMarkMode !== 'none') ||
      Boolean(it.cutMarkLabel && it.cutMarkLabel.trim())
  );
  const hasManualCutGuides = hasItemCutMarks || sheetCutLines.length > 0;
  const hasWhiteAnnotations =
    sheetLabels.some((l) => l.printWhiteUnder || l.withWhiteBacking) ||
    sheetCutLines.some((c) => !c.skipWhiteInk);

  const applyAnnotationSpotOverlay = (
    mask: Uint8Array,
    bandTopPx: number,
    bandW: number,
    bandH: number,
    pxPerCmScale: number
  ) => {
    if (!hasWhiteAnnotations || typeof document === 'undefined') return;
    const mCanvas = document.createElement('canvas');
    mCanvas.width = bandW;
    mCanvas.height = bandH;
    const mCtx = mCanvas.getContext('2d', { willReadFrequently: true });
    if (!mCtx) return;
    mCtx.save();
    mCtx.translate(0, -bandTopPx);
    drawTextLabelsToContext({
      ctx: mCtx,
      textLabels: sheetLabels,
      pxPerCm: pxPerCmScale,
      sheetWidthCm: roll.widthCm,
      mirrorHorizontal: exportSettings.mirrorHorizontal,
      pass: 'white_mask',
      whiteDensityPercent: spotConfig.whiteDensityPercent,
    });
    drawManualCutGuidesToContext({
      ctx: mCtx,
      sheetItems,
      manualCutLines: sheetCutLines,
      pxPerCm: pxPerCmScale,
      sheetWidthCm: roll.widthCm,
      sheetHeightCm,
      mirrorHorizontal: exportSettings.mirrorHorizontal,
      pass: 'white_mask',
      whiteDensityPercent: spotConfig.whiteDensityPercent,
    });
    mCtx.restore();
    const mData = mCtx.getImageData(0, 0, bandW, bandH).data;
    const total = bandW * bandH;
    for (let i = 0; i < total; i++) {
      const a = mData[i * 4 + 3];
      if (a > mask[i]) mask[i] = a;
    }
    mCanvas.width = 0;
    mCanvas.height = 0;
  };

  const dpi = exportSettings.dpi;
  const pxPerCm = dpi / 2.54;
  const widthPx = Math.max(1, Math.round(roll.widthCm * pxPerCm));
  const heightPx = Math.max(1, Math.round(sheetHeightCm * pxPerCm));

  const safeSpotName = sanitizeSpotChannelName(spotConfig.spotChannelName);
  const resolvedFilename = buildExportFilename({
    sheetIndex,
    filePrefix: exportSettings.filePrefix,
    repeatCount: exportSettings.repeatCount,
    format: exportSettings.format,
  });

  const canStreamToDisk = Boolean(
    chunkSink &&
      (exportSettings.format === 'hoson_prt' ||
        exportSettings.format === 'tiff_cmyk_w1' ||
        exportSettings.format === 'tiff_rgb_w1')
  );

  const memoryAssessment = assessPanelMemorySafety({
    sheetIndex,
    rollWidthCm: roll.widthCm,
    sheetHeightCm,
    format: exportSettings.format,
    dpi,
    prtQualityMode: exportSettings.prtQualityMode,
    customIccMeta: exportSettings.colorCalibration?.customIccMeta,
    canStreamToDisk,
  });
  if (memoryAssessment.severity === 'blocked') {
    throw new Error(`${memoryAssessment.headline}. ${memoryAssessment.detail}`);
  }

  if (exportSettings.format === 'hoson_prt') {
    const qualityMode = exportSettings.prtQualityMode ?? '720x2400_8p';
    const customIccMeta = exportSettings.colorCalibration?.customIccMeta;
    const qualitySpec = resolvePrtQualitySpec(qualityMode, customIccMeta);
    const prtMetrics = resolvePrtMetrics(roll.widthCm, sheetHeightCm, qualityMode, customIccMeta);

    const activePrtCap = chunkSink ? PRT_STREAM_MAX_BYTES : PRT_MAX_SAFE_BYTES;
    if (prtMetrics.estimatedBytes > activePrtCap) {
      const estGb = (prtMetrics.estimatedBytes / (1024 * 1024 * 1024)).toFixed(2);
      throw new Error(
        `Ukuran file .PRT (${estGb} GB) melebihi batas aman. Gunakan TIFF CMYK + Spot agar tetap 300 DPI, atau perpendek panel.`
      );
    }

    onProgress(2, 'Menyiapkan encoder Hoson .PRT & tabel warna...');
    await yieldToMain();

    const useColorCorrection = (exportSettings.prtColorCorrection ?? 'use_icc') !== 'none';
    const iccLut =
      useColorCorrection &&
      exportSettings.colorCalibration?.iccMode === 'custom_icc' &&
      customIccBytes
        ? buildRgbToCmykLutFromIcc(customIccBytes)
        : null;

    const xDpi = prtMetrics.xDpi; // 720
    const yDpi = prtMetrics.yDpi; // 2400 | 1800 | 1200
    const pxPerCm720 = xDpi / 2.54;
    const width720 = prtMetrics.widthPx;
    const height720Total = Math.max(1, Math.round(sheetHeightCm * pxPerCm720));
    const blackMode = resolveBlackWhiteMode(spotConfig);
    const darkExtraPad720 =
      blackMode === 'full_100' ? 0 : Math.ceil(1.5 * (xDpi / Math.max(1, dpi || 300)));
    const padRows720 =
      Math.ceil(resolveChokeRadiusPx(spotConfig, xDpi, dpi || 300)) + darkExtraPad720 + 4;
    const stripRowsOut = 256;

    const { barTopPx: barTop720, barBottomPx: barBottom720 } = getColorBarBandPx(
      height720Total,
      pxPerCm720
    );
    const whiteVal720 = Math.min(
      255,
      Math.max(0, Math.round((spotConfig.whiteDensityPercent / 100) * 255))
    );
    const prtColorBarOverlay = exportSettings.includeColorBar
      ? {
          barTop720,
          barBottom720,
          blocks: buildColorBarLayout(width720, roll.marginCm, pxPerCm720).map((blk) => ({
            startX: blk.startX,
            endX: blk.endX,
            kind: blk.kind,
          })),
          whiteVal: whiteVal720,
        }
      : null;

    const maxTotalFilmInkPercent =
      blackMode === 'anti_luber_auto'
        ? 305
        : blackMode === 'dark_garment'
          ? 265
          : blackMode === 'knockout_black'
            ? 265
            : undefined;

    const prtBuilder = new StreamingPrtBuilder({
      widthPx: prtMetrics.widthPx,
      heightPx: prtMetrics.heightPx,
      xDpi,
      yDpi,
      passes: qualitySpec.passes,
      useColorCorrection,
      ditherMode: exportSettings.prtDitherMode ?? 'stochastic_fs',
      smoothGradients: Boolean(exportSettings.prtSmoothGradients),
      colorCalibration: exportSettings.colorCalibration,
      iccLut,
      colorBarOverlay: prtColorBarOverlay,
      maxTotalFilmInkPercent,
    });

    const stripCanvas = document.createElement('canvas');
    stripCanvas.width = width720;
    const sCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) throw new Error('Kanvas strip export .PRT tidak tersedia.');

    const totalStrips = Math.ceil(prtMetrics.heightPx / stripRowsOut);

    let streamedPrtBytes = 0;
    const countingPrtSink: BinaryChunkSink | null = chunkSink
      ? {
          writeChunk: async (chunk: Uint8Array) => {
            await chunkSink.writeChunk(chunk);
            streamedPrtBytes += chunk.byteLength;
          },
        }
      : null;

    // Hosonsoft PrintExp reads/prints .PRT scanlines bottom-up (row 0 = leading edge / bottom of sheet).
    const totalOutH = prtMetrics.heightPx;
    try {
      for (let s = 0; s < totalStrips; s++) {
        const yOutStart = s * stripRowsOut;
        const rowsOut = Math.min(stripRowsOut, totalOutH - yOutStart);
        const canvasYOutMin = Math.max(0, totalOutH - (yOutStart + rowsOut));
        const canvasYOutMax = Math.max(canvasYOutMin, totalOutH - 1 - yOutStart);
        const y720Start = Math.floor((canvasYOutMin * xDpi) / yDpi);
        const y720End = Math.min(
          height720Total - 1,
          Math.floor((canvasYOutMax * xDpi) / yDpi)
        );
        const rows720 = Math.max(1, y720End - y720Start + 1);

        const padTop = Math.min(padRows720, y720Start);
        const padBottom = Math.min(padRows720, Math.max(0, height720Total - (y720Start + rows720)));
        const bandHeight720 = padTop + rows720 + padBottom;
        const bandTopPx720 = y720Start - padTop;

        const bandHasItems = sheetItems.some((item) => {
          const hasCutMode = Boolean(item.cutMarkMode && item.cutMarkMode !== 'none');
          const hasCutLabel = Boolean(item.cutMarkLabel && item.cutMarkLabel.trim());
          const offsetPad =
            (hasCutMode
              ? Math.ceil(((item.cutMarkOffsetMm ?? 2) / 10) * pxPerCm720) + 12
              : 4) + (hasCutLabel ? Math.ceil(0.6 * pxPerCm720) : 0);
          const itemTop = item.yCm * pxPerCm720;
          const itemBot = (item.yCm + item.heightCm) * pxPerCm720;
          return (
            itemBot >= bandTopPx720 - offsetPad &&
            itemTop <= bandTopPx720 + bandHeight720 + offsetPad
          );
        });
        const bandHasLabels = sheetLabels.some((lbl) => {
          const box = estimateTextLabelBoxCm(lbl);
          const lblTop = lbl.yCm * pxPerCm720;
          const lblBot = (lbl.yCm + box.heightCm) * pxPerCm720;
          return lblBot >= bandTopPx720 - 4 && lblTop <= bandTopPx720 + bandHeight720 + 4;
        });
        const bandHasCutLines = sheetCutLines.some((line) => {
          if (line.orientation === 'vertical') return true;
          const ly = line.posCm * pxPerCm720;
          return ly >= bandTopPx720 - 8 && ly <= bandTopPx720 + bandHeight720 + 8;
        });
        const bandHasColorBar =
          exportSettings.includeColorBar &&
          bandTopPx720 + bandHeight720 > barTop720 &&
          bandTopPx720 < barBottom720;
        const bandHasCutMarks =
          exportSettings.includeCutMarks &&
          (bandTopPx720 < Math.round(1.6 * pxPerCm720) ||
            bandTopPx720 + bandHeight720 > height720Total - Math.round(1.6 * pxPerCm720));

        if (
          !bandHasItems &&
          !bandHasLabels &&
          !bandHasCutLines &&
          !bandHasColorBar &&
          !bandHasCutMarks
        ) {
          prtBuilder.appendEmptyRows(rowsOut);
        } else {
          stripCanvas.height = bandHeight720;
          sCtx.clearRect(0, 0, width720, bandHeight720);
          sCtx.save();
          sCtx.translate(0, -bandTopPx720);

          for (const item of sheetItems) {
            const asset = assetMap.get(item.assetId);
            if (!asset) continue;
            const itemTop = item.yCm * pxPerCm720;
            const itemBot = (item.yCm + item.heightCm) * pxPerCm720;
            if (itemBot < bandTopPx720 - 4 || itemTop > bandTopPx720 + bandHeight720 + 4) {
              continue;
            }
            drawPlacedItemToContext(
              sCtx,
              item,
              asset,
              pxPerCm720,
              roll.widthCm,
              exportSettings.mirrorHorizontal
            );
          }

          drawTextLabelsToContext({
            ctx: sCtx,
            textLabels: sheetLabels,
            pxPerCm: pxPerCm720,
            sheetWidthCm: roll.widthCm,
            mirrorHorizontal: exportSettings.mirrorHorizontal,
            pass: 'cmyk',
          });

          if (exportSettings.includeCutMarks) {
            drawCutMarks(sCtx, width720, height720Total, roll.marginCm, pxPerCm720);
          }
          if (exportSettings.includeColorBar) {
            drawBottomColorBar(sCtx, width720, height720Total, roll.marginCm, pxPerCm720);
          }
          sCtx.restore();

          let bandImg = sCtx.getImageData(0, 0, width720, bandHeight720);
          const fullSpotMask = computeSpotWhiteMask(
            bandImg.data,
            width720,
            bandHeight720,
            spotConfig,
            xDpi,
            dpi || 300
          );

          if (exportSettings.includeColorBar) {
            applyBottomColorBarToSpotMask(
              fullSpotMask,
              bandTopPx720,
              bandHeight720,
              width720,
              height720Total,
              roll.marginCm,
              pxPerCm720,
              spotConfig.whiteDensityPercent
            );
          }
          applyAnnotationSpotOverlay(
            fullSpotMask,
            bandTopPx720,
            width720,
            bandHeight720,
            pxPerCm720
          );

          if (hasManualCutGuides) {
            sCtx.save();
            sCtx.translate(0, -bandTopPx720);
            drawManualCutGuidesToContext({
              ctx: sCtx,
              sheetItems,
              assets,
              textLabels: sheetLabels,
              manualCutLines: sheetCutLines,
              pxPerCm: pxPerCm720,
              sheetWidthCm: roll.widthCm,
              sheetHeightCm,
              mirrorHorizontal: exportSettings.mirrorHorizontal,
              pass: 'cmyk',
            });
            sCtx.restore();
            bandImg = sCtx.getImageData(0, 0, width720, bandHeight720);
          }

          const slicePxStart = padTop * width720;
          const slicePxCount = rows720 * width720;
          const stripRgba = bandImg.data.subarray(
            slicePxStart * 4,
            (slicePxStart + slicePxCount) * 4
          );
          const stripWhite = fullSpotMask.subarray(slicePxStart, slicePxStart + slicePxCount);

          prtBuilder.appendStripFrom720(
            stripRgba,
            stripWhite,
            rows720,
            y720Start,
            yOutStart,
            rowsOut,
            true
          );
        }

        if (countingPrtSink) {
          await prtBuilder.flushToSink(countingPrtSink);
        }

        if (s % 2 === 0 || s === totalStrips - 1) {
          const pct = Math.max(3, Math.round(((s + 1) / totalStrips) * 95));
          onProgress(
            pct,
            `Merender halftone 2-bit KCMYW .PRT (${s + 1}/${totalStrips})...`
          );
          await yieldToMain();
        }
      }

      onProgress(98, 'Menyusun header biner 48-byte & file .PRT...');
      await yieldToMain();
      if (countingPrtSink) {
        await prtBuilder.finishToSink(countingPrtSink);
        onProgress(100, 'File .PRT siap mesin selesai ditulis ke disk.');
        return {
          blob: null,
          byteLength: streamedPrtBytes,
          filename: resolvedFilename,
          pixelWidth: prtMetrics.widthPx,
          pixelHeight: prtMetrics.heightPx,
        };
      }

      const blob = prtBuilder.buildBlob();
      onProgress(100, 'File .PRT siap mesin selesai dibuat.');

      return {
        blob,
        byteLength: blob.size,
        filename: resolvedFilename,
        pixelWidth: prtMetrics.widthPx,
        pixelHeight: prtMetrics.heightPx,
      };
    } finally {
      stripCanvas.width = 0;
      stripCanvas.height = 0;
    }
  }

  if (exportSettings.format === 'tiff_cmyk_w1' || exportSettings.format === 'tiff_rgb_w1') {
    const colorMode = exportSettings.format === 'tiff_cmyk_w1' ? 'cmyk_w1' : 'rgb_w1';
    const stripRows = 256;
    const tiffDarkExtra = resolveBlackWhiteMode(spotConfig) === 'full_100' ? 0 : 2;
    const padRows = Math.ceil(resolveChokeRadiusPx(spotConfig, dpi, dpi)) + tiffDarkExtra + 4;
    const iccProfileBytes = resolveTiffIccProfileBytes(
      exportSettings,
      colorMode,
      customIccBytes
    );

    const tiffColorBar =
      colorMode === 'cmyk_w1' && exportSettings.includeColorBar
        ? (() => {
            const { barTopPx, barBottomPx } = getColorBarBandPx(heightPx, pxPerCm);
            return {
              topPx: barTopPx,
              bottomPx: barBottomPx,
              blocks: buildColorBarLayout(widthPx, roll.marginCm, pxPerCm).map((blk) => ({
                startX: blk.startX,
                endX: blk.endX,
                kind: blk.kind,
              })),
            };
          })()
        : null;

    const builder = new StreamingTiffBuilder({
      width: widthPx,
      height: heightPx,
      dpi,
      colorMode,
      spotChannelName: safeSpotName,
      spotPolarity: spotConfig.spotPolarity ?? 'photoshop_inverted',
      spotDisplayColor: spotConfig.spotDisplayColor ?? 'cmyk_100',
      stripRows,
      colorCalibration: exportSettings.colorCalibration,
      iccProfileBytes,
      cmykColorBar: tiffColorBar,
    });

    const stripCanvas = document.createElement('canvas');
    stripCanvas.width = widthPx;
    const sCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) throw new Error('Kanvas strip export tidak tersedia.');

    const totalStrips = Math.ceil(heightPx / stripRows);
    let streamedTiffBytes = 0;
    const countingTiffSink: BinaryChunkSink | null = chunkSink
      ? {
          writeChunk: async (chunk: Uint8Array) => {
            await chunkSink.writeChunk(chunk);
            streamedTiffBytes += chunk.byteLength;
          },
        }
      : null;

    try {
      if (countingTiffSink) {
        await builder.writeHeaderToSink(countingTiffSink);
      }

      for (let s = 0; s < totalStrips; s++) {
        const yStart = s * stripRows;
        const rowsInStrip = Math.min(stripRows, heightPx - yStart);

        const padTop = Math.min(padRows, yStart);
        const padBottom = Math.min(padRows, heightPx - (yStart + rowsInStrip));
        const bandHeight = padTop + rowsInStrip + padBottom;
        const bandTopPx = yStart - padTop;

        stripCanvas.height = bandHeight;
        sCtx.clearRect(0, 0, widthPx, bandHeight);
        sCtx.save();
        sCtx.translate(0, -bandTopPx);

        for (const item of sheetItems) {
          const asset = assetMap.get(item.assetId);
          if (!asset) continue;
          const itemTopPx = item.yCm * pxPerCm;
          const itemBotPx = (item.yCm + item.heightCm) * pxPerCm;
          if (itemBotPx < bandTopPx - 4 || itemTopPx > bandTopPx + bandHeight + 4) {
            continue;
          }
          drawPlacedItemToContext(
            sCtx,
            item,
            asset,
            pxPerCm,
            roll.widthCm,
            exportSettings.mirrorHorizontal
          );
        }

        drawTextLabelsToContext({
          ctx: sCtx,
          textLabels: sheetLabels,
          pxPerCm,
          sheetWidthCm: roll.widthCm,
          mirrorHorizontal: exportSettings.mirrorHorizontal,
          pass: 'cmyk',
        });

        if (exportSettings.includeCutMarks) {
          drawCutMarks(sCtx, widthPx, heightPx, roll.marginCm, pxPerCm);
        }
        if (exportSettings.includeColorBar) {
          drawBottomColorBar(sCtx, widthPx, heightPx, roll.marginCm, pxPerCm);
        }
        sCtx.restore();

        let bandImg = sCtx.getImageData(0, 0, widthPx, bandHeight);
        const fullSpotMask = computeSpotWhiteMask(
          bandImg.data,
          widthPx,
          bandHeight,
          spotConfig,
          dpi
        );

        if (exportSettings.includeColorBar) {
          applyBottomColorBarToSpotMask(
            fullSpotMask,
            bandTopPx,
            bandHeight,
            widthPx,
            heightPx,
            roll.marginCm,
            pxPerCm,
            spotConfig.whiteDensityPercent
          );
        }
        applyAnnotationSpotOverlay(
          fullSpotMask,
          bandTopPx,
          widthPx,
          bandHeight,
          pxPerCm
        );

        if (hasManualCutGuides) {
          sCtx.save();
          sCtx.translate(0, -bandTopPx);
          drawManualCutGuidesToContext({
            ctx: sCtx,
            sheetItems,
            assets,
            textLabels: sheetLabels,
            manualCutLines: sheetCutLines,
            pxPerCm,
            sheetWidthCm: roll.widthCm,
            sheetHeightCm,
            mirrorHorizontal: exportSettings.mirrorHorizontal,
            pass: 'cmyk',
          });
          sCtx.restore();
          bandImg = sCtx.getImageData(0, 0, widthPx, bandHeight);
        }

        const slicePixelStart = padTop * widthPx;
        const slicePixelCount = rowsInStrip * widthPx;
        const stripRgba = bandImg.data.subarray(
          slicePixelStart * 4,
          (slicePixelStart + slicePixelCount) * 4
        );
        const stripWhite = fullSpotMask.subarray(
          slicePixelStart,
          slicePixelStart + slicePixelCount
        );

        builder.appendStrip(stripRgba, stripWhite, rowsInStrip, yStart);
        if (countingTiffSink) {
          await builder.flushToSink(countingTiffSink);
        }

        const pct = Math.round(((s + 1) / totalStrips) * 92);
        onProgress(
          pct,
          `Merender & mengompilasi Spot ${safeSpotName} (${s + 1}/${totalStrips})...`
        );
        await yieldToMain();
      }

      if (countingTiffSink) {
        onProgress(100, 'File TIFF siap RIP selesai ditulis ke disk.');
        return {
          blob: null,
          byteLength: streamedTiffBytes,
          filename: resolvedFilename,
          pixelWidth: widthPx,
          pixelHeight: heightPx,
        };
      }

      onProgress(97, `Menyematkan header TIFF & tag Spot Channel ${safeSpotName}...`);
      await yieldToMain();
      const blob = builder.buildBlob();
      onProgress(100, 'File TIFF siap RIP selesai dibuat.');

      return {
        blob,
        byteLength: blob.size,
        filename: resolvedFilename,
        pixelWidth: widthPx,
        pixelHeight: heightPx,
      };
    } finally {
      stripCanvas.width = 0;
      stripCanvas.height = 0;
    }
  }

  // Full composite canvas for PNG / W1 Mask / PDF
  onProgress(20, 'Menyiapkan kanvas komposit resolusi cetak...');
  await yieldToMain();

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = widthPx;
  fullCanvas.height = heightPx;
  const ctx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Kanvas komposit tidak tersedia.');

  try {
    for (let i = 0; i < sheetItems.length; i++) {
      const item = sheetItems[i];
      const asset = assetMap.get(item.assetId);
      if (!asset) continue;
      drawPlacedItemToContext(
        ctx,
        item,
        asset,
        pxPerCm,
        roll.widthCm,
        exportSettings.mirrorHorizontal
      );
      if (i % 6 === 0) {
        onProgress(
          20 + Math.round(((i + 1) / Math.max(1, sheetItems.length)) * 45),
          'Menyusun layer desain...'
        );
        await yieldToMain();
      }
    }

    if (isColorAdjustmentActive(exportSettings.colorCalibration) && exportSettings.format !== 'w1_mask_png') {
      onProgress(68, 'Menerapkan kalibrasi warna DTF...');
      await yieldToMain();
      const imgData = ctx.getImageData(0, 0, widthPx, heightPx);
      applyColorCalibrationToImageData(imgData.data, exportSettings.colorCalibration);
      ctx.putImageData(imgData, 0, 0);
    }

    drawTextLabelsToContext({
      ctx,
      textLabels: sheetLabels,
      pxPerCm,
      sheetWidthCm: roll.widthCm,
      mirrorHorizontal: exportSettings.mirrorHorizontal,
      pass: 'cmyk',
    });

    if (exportSettings.includeCutMarks) {
      drawCutMarks(ctx, widthPx, heightPx, roll.marginCm, pxPerCm);
    }
    if (exportSettings.includeColorBar) {
      drawBottomColorBar(ctx, widthPx, heightPx, roll.marginCm, pxPerCm);
    }

    if (exportSettings.format === 'w1_mask_png') {
      onProgress(72, `Menghitung erosi Spot White (${safeSpotName})...`);
      await yieldToMain();
      const imgData = ctx.getImageData(0, 0, widthPx, heightPx);
      const mask = computeSpotWhiteMask(imgData.data, widthPx, heightPx, spotConfig, dpi);
      if (exportSettings.includeColorBar) {
        applyBottomColorBarToSpotMask(
          mask,
          0,
          heightPx,
          widthPx,
          heightPx,
          roll.marginCm,
          pxPerCm,
          spotConfig.whiteDensityPercent
        );
      }
      applyAnnotationSpotOverlay(mask, 0, widthPx, heightPx, pxPerCm);
      const out = ctx.createImageData(widthPx, heightPx);
      for (let i = 0; i < widthPx * heightPx; i++) {
        const idx = i * 4;
        const w = mask[i];
        out.data[idx] = w;
        out.data[idx + 1] = w;
        out.data[idx + 2] = w;
        out.data[idx + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
      onProgress(95, `Mengekspor masker Spot White ${safeSpotName}...`);
      const blob = await new Promise<Blob>((resolve, reject) =>
        fullCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat PNG.'))), 'image/png')
      );
      onProgress(100, `Masker ${safeSpotName} selesai.`);
      return {
        blob,
        byteLength: blob.size,
        filename: resolvedFilename,
        pixelWidth: widthPx,
        pixelHeight: heightPx,
      };
    }

    if (hasManualCutGuides) {
      drawManualCutGuidesToContext({
        ctx,
        sheetItems,
        assets,
        textLabels: sheetLabels,
        manualCutLines: sheetCutLines,
        pxPerCm,
        sheetWidthCm: roll.widthCm,
        sheetHeightCm,
        mirrorHorizontal: exportSettings.mirrorHorizontal,
        pass: 'cmyk',
      });
    }

    if (exportSettings.format === 'pdf_print') {
      onProgress(78, 'Menyusun dokumen PDF skala fisik...');
      await yieldToMain();
      const pdf = new jsPDF({
        orientation: roll.widthCm > sheetHeightCm ? 'landscape' : 'portrait',
        unit: 'cm',
        format: [roll.widthCm, sheetHeightCm],
        compress: true,
      });
      const pngDataUrl = fullCanvas.toDataURL('image/png');
      pdf.addImage(pngDataUrl, 'PNG', 0, 0, roll.widthCm, sheetHeightCm, undefined, 'FAST');
      const blob = pdf.output('blob');
      onProgress(100, 'File PDF siap cetak selesai.');
      return {
        blob,
        byteLength: blob.size,
        filename: resolvedFilename,
        pixelWidth: widthPx,
        pixelHeight: heightPx,
      };
    }

    // png_rgba
    onProgress(85, 'Mengekspor PNG transparan...');
    const blob = await new Promise<Blob>((resolve, reject) =>
      fullCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat PNG.'))), 'image/png')
    );
    onProgress(100, 'File PNG transparan selesai.');
    return {
      blob,
      byteLength: blob.size,
      filename: resolvedFilename,
      pixelWidth: widthPx,
      pixelHeight: heightPx,
    };
  } finally {
    fullCanvas.width = 0;
    fullCanvas.height = 0;
  }
}
