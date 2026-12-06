export const COLOR_BAR_HEIGHT_CM = 1.2;
export const COLOR_BAR_GAP_ABOVE_CM = 0.5;
export const COLOR_BAR_BOTTOM_PAD_CM = 0.3;
export const COLOR_BAR_TOTAL_FOOTPRINT_CM =
  COLOR_BAR_GAP_ABOVE_CM + COLOR_BAR_HEIGHT_CM + COLOR_BAR_BOTTOM_PAD_CM;

export const COLOR_BAR_SWATCHES = [
  { kind: 'C', fill: '#00AEEF', label: 'C' },
  { kind: 'M', fill: '#EC008C', label: 'M' },
  { kind: 'Y', fill: '#FFF200', label: 'Y' },
  { kind: 'K', fill: '#000000', label: 'K' },
  { kind: 'W', fill: '#FFFFFF', label: 'W' },
] as const;

export type ColorBarSwatchKind = (typeof COLOR_BAR_SWATCHES)[number]['kind'];

export interface ColorBarBlockCm {
  startCm: number;
  widthCm: number;
  kind: ColorBarSwatchKind;
  fill: string;
  label: string;
}

/**
 * Returns the bottom margin/footer height (cm) that nesting must keep clear
 * so the automatic CMYK+W purge strip never overlaps any placed design.
 */
export function getBottomReserveCm(marginCm: number, includeColorBar?: boolean): number {
  const safeMargin = Math.max(0, marginCm);
  if (!includeColorBar) return safeMargin;
  return Math.max(safeMargin, COLOR_BAR_TOTAL_FOOTPRINT_CM);
}

/**
 * Computes the vertical placement (cm from top of panel) of the bottom CMYK+W bar.
 */
export function getColorBarPlacementCm(panelHeightCm: number): {
  topCm: number;
  heightCm: number;
  bottomCm: number;
} {
  const bottomCm = Math.max(
    0.4,
    panelHeightCm - Math.min(COLOR_BAR_BOTTOM_PAD_CM, panelHeightCm * 0.15)
  );
  const heightCm = Math.min(COLOR_BAR_HEIGHT_CM, Math.max(0.3, bottomCm - 0.1));
  const topCm = Math.max(0, bottomCm - heightCm);
  return {
    topCm: Number(topCm.toFixed(3)),
    heightCm: Number(heightCm.toFixed(3)),
    bottomCm: Number((topCm + heightCm).toFixed(3)),
  };
}

/**
 * Computes repeating C-M-Y-K-W horizontal swatches across the printable sheet width.
 */
export function buildColorBarBlocksCm(
  sheetWidthCm: number,
  marginCm: number
): ColorBarBlockCm[] {
  const insetCm = Math.min(sheetWidthCm * 0.25, Math.max(0.3, marginCm));
  const startEdgeCm = insetCm;
  const endEdgeCm = Math.max(startEdgeCm + 0.5, sheetWidthCm - insetCm);
  const blockW = 1.8;
  const gapCm = 0.2;
  const blocks: ColorBarBlockCm[] = [];

  let x = startEdgeCm;
  let idx = 0;
  while (x + 0.6 <= endEdgeCm) {
    const swatch = COLOR_BAR_SWATCHES[idx % COLOR_BAR_SWATCHES.length];
    const w = Math.min(blockW, endEdgeCm - x);
    blocks.push({
      startCm: Number(x.toFixed(3)),
      widthCm: Number(w.toFixed(3)),
      kind: swatch.kind,
      fill: swatch.fill,
      label: swatch.label,
    });
    x += w + gapCm;
    idx++;
  }

  return blocks;
}
