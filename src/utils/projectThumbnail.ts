import type { DesignAsset, PlacedItem, RollConfig } from '../types/dtf';

export interface ThumbnailRectPlacement {
  xPx: number;
  yPx: number;
  wPx: number;
  hPx: number;
  cxPx: number;
  cyPx: number;
  drawWPx: number;
  drawHPx: number;
  rotationDeg: number;
}

export interface ThumbnailLayoutSpec {
  widthPx: number;
  heightPx: number;
  scalePxPerCm: number;
}

/**
 * Computes compact, crisp thumbnail canvas dimensions preserving aspect ratio
 * of the gang sheet without exceeding maxWidthPx or maxHeightPx.
 */
export function computeThumbnailSheetLayout(params: {
  rollWidthCm: number;
  sheetHeightCm: number;
  maxWidthPx?: number;
  maxHeightPx?: number;
}): ThumbnailLayoutSpec {
  const maxW = params.maxWidthPx ?? 360;
  const maxH = params.maxHeightPx ?? 480;
  const safeRollW = Math.max(1, params.rollWidthCm || 57);
  const safeSheetH = Math.max(1, params.sheetHeightCm || 100);

  let scale = maxW / safeRollW;
  let widthPx = Math.round(safeRollW * scale);
  let heightPx = Math.round(safeSheetH * scale);

  if (heightPx > maxH) {
    scale = maxH / safeSheetH;
    heightPx = maxH;
    widthPx = Math.max(48, Math.round(safeRollW * scale));
  }

  return {
    widthPx: Math.max(48, widthPx),
    heightPx: Math.max(48, heightPx),
    scalePxPerCm: scale,
  };
}

export function mapPlacedItemToThumbnailRect(
  item: PlacedItem,
  assetWidthCm: number,
  assetHeightCm: number,
  scalePxPerCm: number
): ThumbnailRectPlacement {
  const xPx = item.xCm * scalePxPerCm;
  const yPx = item.yCm * scalePxPerCm;
  const wPx = item.widthCm * scalePxPerCm;
  const hPx = item.heightCm * scalePxPerCm;
  return {
    xPx,
    yPx,
    wPx,
    hPx,
    cxPx: xPx + wPx / 2,
    cyPx: yPx + hPx / 2,
    drawWPx: assetWidthCm * scalePxPerCm,
    drawHPx: assetHeightCm * scalePxPerCm,
    rotationDeg: item.rotationDeg || 0,
  };
}

/**
 * Generates a compact composite preview thumbnail (data URL) of the active or first
 * populated panel so .nestprint files & saved archive cards display an instant sheet preview.
 */
export function generateProjectSheetThumbnail(params: {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  roll: RollConfig;
  sheetHeightCm: number;
  targetSheetIndex?: number;
}): string | undefined {
  if (typeof document === 'undefined') return undefined;
  if (params.assets.length === 0) return undefined;

  const targetSheet =
    typeof params.targetSheetIndex === 'number' && params.targetSheetIndex >= 0
      ? params.targetSheetIndex
      : 0;
  let sheetItems = params.placedItems.filter((it) => it.sheetIndex === targetSheet);
  if (sheetItems.length === 0 && params.placedItems.length > 0) {
    const firstSheet = params.placedItems[0].sheetIndex;
    sheetItems = params.placedItems.filter((it) => it.sheetIndex === firstSheet);
  }

  const maxItemBottom = sheetItems.reduce(
    (max, it) => Math.max(max, it.yCm + it.heightCm + params.roll.marginCm),
    0
  );
  const renderHeightCm =
    maxItemBottom > 0
      ? Math.max(Math.min(params.sheetHeightCm, maxItemBottom), Math.min(params.sheetHeightCm, 30))
      : Math.max(20, Math.min(params.sheetHeightCm || 100, 100));

  const layout = computeThumbnailSheetLayout({
    rollWidthCm: params.roll.widthCm,
    sheetHeightCm: renderHeightCm,
    maxWidthPx: 320,
    maxHeightPx: 420,
  });

  const canvas = document.createElement('canvas');
  canvas.width = layout.widthPx;
  canvas.height = layout.heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  // Dark studio PET film backing with subtle grid so white & colorful logos are both visible
  ctx.fillStyle = '#181C22';
  ctx.fillRect(0, 0, layout.widthPx, layout.heightPx);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
  ctx.lineWidth = 1;
  const gridStep = Math.max(10, Math.round(5 * layout.scalePxPerCm));
  for (let x = gridStep; x < layout.widthPx; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, layout.heightPx);
    ctx.stroke();
  }
  for (let y = gridStep; y < layout.heightPx; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(layout.widthPx, y + 0.5);
    ctx.stroke();
  }

  // Printable safe margin outline
  const mPx = Math.max(1, Math.round(params.roll.marginCm * layout.scalePxPerCm));
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(mPx + 0.5, mPx + 0.5, layout.widthPx - mPx * 2 - 1, layout.heightPx - mPx * 2 - 1);
  ctx.setLineDash([]);

  const assetMap = new Map(params.assets.map((a) => [a.id, a]));
  if (sheetItems.length > 0) {
    for (const item of sheetItems) {
      const asset = assetMap.get(item.assetId);
      if (!asset) continue;
      const rect = mapPlacedItemToThumbnailRect(
        item,
        asset.widthCm,
        asset.heightCm,
        layout.scalePxPerCm
      );
      ctx.save();
      ctx.translate(rect.cxPx, rect.cyPx);
      if (rect.rotationDeg !== 0) {
        ctx.rotate((rect.rotationDeg * Math.PI) / 180);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(
        asset.canvas,
        -rect.drawWPx / 2,
        -rect.drawHPx / 2,
        rect.drawWPx,
        rect.drawHPx
      );
      ctx.restore();
    }
  } else {
    // Fallback: draw first asset centered if no items placed yet
    const first = params.assets[0];
    const ratio = Math.min(
      (layout.widthPx * 0.75) / Math.max(1, first.canvas.width),
      (layout.heightPx * 0.75) / Math.max(1, first.canvas.height)
    );
    const dw = Math.max(8, first.canvas.width * ratio);
    const dh = Math.max(8, first.canvas.height * ratio);
    ctx.drawImage(
      first.canvas,
      (layout.widthPx - dw) / 2,
      (layout.heightPx - dh) / 2,
      dw,
      dh
    );
  }

  try {
    const webp = canvas.toDataURL('image/webp', 0.82);
    if (webp.startsWith('data:image/webp')) {
      canvas.width = 0;
      canvas.height = 0;
      return webp;
    }
  } catch {
    // Fallback to PNG below
  }

  const png = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return png.startsWith('data:image/') ? png : undefined;
}

/**
 * Fast regex/JSON extractor for thumbnailDataUrl from a .nestprint file string
 * so preview browsers don't have to decode large embedded asset canvases.
 */
export function extractProjectThumbnailFromRawText(rawText: string): {
  name?: string;
  projectDate?: string;
  thumbnailDataUrl?: string;
  assetCount?: number;
  placedCount?: number;
} | null {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned) as {
      format?: string;
      name?: string;
      projectDate?: string;
      thumbnailDataUrl?: string;
      assets?: Array<{ pngDataUrl?: string }>;
      placedItems?: unknown[];
    };
    if (!parsed || parsed.format !== 'nestprint_project_v1') {
      return null;
    }
    const thumb =
      typeof parsed.thumbnailDataUrl === 'string' &&
      parsed.thumbnailDataUrl.startsWith('data:image/')
        ? parsed.thumbnailDataUrl
        : typeof parsed.assets?.[0]?.pngDataUrl === 'string' &&
            parsed.assets[0].pngDataUrl.startsWith('data:image/')
          ? parsed.assets[0].pngDataUrl
          : undefined;

    return {
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
      projectDate: typeof parsed.projectDate === 'string' ? parsed.projectDate : undefined,
      thumbnailDataUrl: thumb,
      assetCount: Array.isArray(parsed.assets) ? parsed.assets.length : 0,
      placedCount: Array.isArray(parsed.placedItems) ? parsed.placedItems.length : 0,
    };
  } catch {
    return null;
  }
}
