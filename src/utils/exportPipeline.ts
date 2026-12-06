import { jsPDF } from 'jspdf';
import type {
  DesignAsset,
  ExportSettings,
  PlacedItem,
  RollConfig,
  SpotWhiteConfig,
} from '../types/dtf';
import { computeSpotWhiteMask, resolveChokeRadiusPx } from './spotWhiteEngine';
import { sanitizeSpotChannelName, StreamingTiffBuilder } from './tiffEncoder';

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
    case 'w1_mask_png':
      return `${stem}_MASK.png`;
    case 'pdf_print':
      return `${stem}.pdf`;
    case 'png_rgba':
      return `${stem}.png`;
  }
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
  if (deg === 90 || deg === 270) {
    ctx.drawImage(asset.canvas, -hPx / 2, -wPx / 2, hPx, wPx);
  } else {
    ctx.drawImage(asset.canvas, -wPx / 2, -hPx / 2, wPx, hPx);
  }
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

const COLOR_BAR_SWATCHES = [
  { kind: 'C', fill: '#00AEEF' },
  { kind: 'M', fill: '#EC008C' },
  { kind: 'Y', fill: '#FFF200' },
  { kind: 'K', fill: '#000000' },
  { kind: 'W', fill: '#FFFFFF' },
] as const;

interface ColorBarBlock {
  startX: number;
  endX: number;
  kind: 'C' | 'M' | 'Y' | 'K' | 'W';
  fill: string;
}

function buildColorBarLayout(
  sheetWidthPx: number,
  marginCm: number,
  pxPerCm: number
): ColorBarBlock[] {
  const marginPx = Math.round(marginCm * pxPerCm);
  const startPx = marginPx;
  const endPx = sheetWidthPx - marginPx;
  const blockW = Math.max(8, Math.round(2.0 * pxPerCm));
  const gapPx = Math.max(2, Math.round(0.2 * pxPerCm));
  const blocks: ColorBarBlock[] = [];

  let x = startPx;
  let idx = 0;
  while (x + 4 < endPx) {
    const swatch = COLOR_BAR_SWATCHES[idx % COLOR_BAR_SWATCHES.length];
    const blockEnd = Math.min(endPx, x + blockW);
    blocks.push({
      startX: x,
      endX: blockEnd,
      kind: swatch.kind,
      fill: swatch.fill,
    });
    x = blockEnd + gapPx;
    idx++;
  }
  return blocks;
}

function drawBottomColorBar(
  ctx: CanvasRenderingContext2D,
  sheetWidthPx: number,
  sheetHeightPx: number,
  marginCm: number,
  pxPerCm: number
): void {
  const barHeightPx = Math.round(2.0 * pxPerCm);
  const barTopPx = Math.max(0, sheetHeightPx - barHeightPx);
  const blocks = buildColorBarLayout(sheetWidthPx, marginCm, pxPerCm);

  ctx.save();
  // Clear bottom 2cm band cleanly before drawing purge blocks
  ctx.clearRect(0, barTopPx, sheetWidthPx, barHeightPx);
  for (const blk of blocks) {
    if (blk.kind === 'W') {
      // Leave alpha = 0 for White block in canvas so CMYK stays 0/0/0/0,
      // while Spot White mask fills it with 100% white ink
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
  const barHeightPx = Math.round(2.0 * pxPerCm);
  const barTopPx = Math.max(0, sheetHeightPx - barHeightPx);
  const bandBottomPx = bandTopPx + bandHeight;
  if (bandBottomPx <= barTopPx) return;

  const blocks = buildColorBarLayout(sheetWidthPx, marginCm, pxPerCm);
  const whiteVal = Math.min(255, Math.max(0, Math.round((whiteDensityPercent / 100) * 255)));

  const rowStart = Math.max(0, barTopPx - bandTopPx);
  for (let r = rowStart; r < bandHeight; r++) {
    const rowOff = r * sheetWidthPx;
    spotMask.fill(0, rowOff, rowOff + sheetWidthPx);
    for (const blk of blocks) {
      if (blk.kind === 'W') {
        spotMask.fill(whiteVal, rowOff + blk.startX, rowOff + blk.endX);
      }
    }
  }
}

export async function exportSheetPrintFile(params: {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  sheetIndex: number;
  roll: RollConfig;
  sheetHeightCm: number;
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
  onProgress: (percent: number, label: string) => void;
}): Promise<{ blob: Blob; filename: string; pixelWidth: number; pixelHeight: number }> {
  const {
    assets,
    placedItems,
    sheetIndex,
    roll,
    sheetHeightCm,
    spotConfig,
    exportSettings,
    onProgress,
  } = params;

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const sheetItems = placedItems.filter((it) => it.sheetIndex === sheetIndex);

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

  if (exportSettings.format === 'tiff_cmyk_w1' || exportSettings.format === 'tiff_rgb_w1') {
    const colorMode = exportSettings.format === 'tiff_cmyk_w1' ? 'cmyk_w1' : 'rgb_w1';
    const stripRows = 256;
    const padRows = Math.ceil(resolveChokeRadiusPx(spotConfig, dpi, dpi)) + 4;

    const builder = new StreamingTiffBuilder({
      width: widthPx,
      height: heightPx,
      dpi,
      colorMode,
      spotChannelName: safeSpotName,
      spotPolarity: spotConfig.spotPolarity ?? 'photoshop_inverted',
      spotDisplayColor: spotConfig.spotDisplayColor ?? 'cmyk_100',
      stripRows,
    });

    const stripCanvas = document.createElement('canvas');
    stripCanvas.width = widthPx;
    const sCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) throw new Error('Kanvas strip export tidak tersedia.');

    const totalStrips = Math.ceil(heightPx / stripRows);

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

      if (exportSettings.includeCutMarks) {
        drawCutMarks(sCtx, widthPx, heightPx, roll.marginCm, pxPerCm);
      }
      if (exportSettings.includeColorBar) {
        drawBottomColorBar(sCtx, widthPx, heightPx, roll.marginCm, pxPerCm);
      }
      sCtx.restore();

      const bandImg = sCtx.getImageData(0, 0, widthPx, bandHeight);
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

      builder.appendStrip(stripRgba, stripWhite, rowsInStrip);

      const pct = Math.round(((s + 1) / totalStrips) * 92);
      onProgress(
        pct,
        `Merender & mengompilasi Spot ${safeSpotName} (${s + 1}/${totalStrips})...`
      );
      await yieldToMain();
    }

    onProgress(97, `Menyematkan header TIFF & tag Spot Channel ${safeSpotName}...`);
    await yieldToMain();
    const blob = builder.buildBlob();
    onProgress(100, 'File TIFF siap RIP selesai dibuat.');

    return {
      blob,
      filename: resolvedFilename,
      pixelWidth: widthPx,
      pixelHeight: heightPx,
    };
  }

  // Full composite canvas for PNG / W1 Mask / PDF
  onProgress(20, 'Menyiapkan kanvas komposit resolusi cetak...');
  await yieldToMain();

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = widthPx;
  fullCanvas.height = heightPx;
  const ctx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Kanvas komposit tidak tersedia.');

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
      filename: resolvedFilename,
      pixelWidth: widthPx,
      pixelHeight: heightPx,
    };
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
    filename: resolvedFilename,
    pixelWidth: widthPx,
    pixelHeight: heightPx,
  };
}
