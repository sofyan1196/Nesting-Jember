import type { DesignAsset, PlacedItem } from '../types/dtf';

export type DpiQualityLevel = 'critical' | 'medium' | 'good';

export interface AssetDpiReport {
  effectiveDpi: number;
  level: DpiQualityLevel;
  shortLabel: string;
}

/**
 * Evaluates actual print DPI based on source pixels vs current physical print dimensions (cm).
 * Vectors (AI/SVG/PDF) or crisp high-res rasters will report high effective DPI unless scaled up far past their pixel size.
 */
export function evaluateAssetDpi(asset: DesignAsset): AssetDpiReport {
  const widthInch = Math.max(0.05, asset.widthCm / 2.54);
  const heightInch = Math.max(0.05, asset.heightCm / 2.54);
  const dpiX = asset.pixelWidth / widthInch;
  const dpiY = asset.pixelHeight / heightInch;
  const effectiveDpi = Math.max(1, Math.round(Math.min(dpiX, dpiY)));

  if (effectiveDpi < 150) {
    return {
      effectiveDpi,
      level: 'critical',
      shortLabel: `Pecah · ${effectiveDpi} DPI`,
    };
  }
  if (effectiveDpi < 220) {
    return {
      effectiveDpi,
      level: 'medium',
      shortLabel: `Sedang · ${effectiveDpi} DPI`,
    };
  }
  return {
    effectiveDpi,
    level: 'good',
    shortLabel: `${effectiveDpi} DPI`,
  };
}

export interface SheetDpiWarningItem {
  assetId: string;
  name: string;
  effectiveDpi: number;
  level: 'critical' | 'medium';
}

export function collectLowDpiWarningsForSheets(
  assets: DesignAsset[],
  placedItems: PlacedItem[],
  targetSheetIndices: number[]
): SheetDpiWarningItem[] {
  const sheetSet = new Set(targetSheetIndices);
  const usedAssetIds = new Set<string>();
  for (const it of placedItems) {
    if (sheetSet.has(it.sheetIndex)) {
      usedAssetIds.add(it.assetId);
    }
  }

  const warnings: SheetDpiWarningItem[] = [];
  for (const asset of assets) {
    if (!usedAssetIds.has(asset.id)) continue;
    const report = evaluateAssetDpi(asset);
    if (report.level === 'critical' || report.level === 'medium') {
      warnings.push({
        assetId: asset.id,
        name: asset.name,
        effectiveDpi: report.effectiveDpi,
        level: report.level,
      });
    }
  }

  return warnings.sort((a, b) => a.effectiveDpi - b.effectiveDpi);
}
