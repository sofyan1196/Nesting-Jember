import type { PanelDimensionsMap, PlacedItem, RollConfig } from '../types/dtf';
import { getBottomReserveCm } from './colorBarLayout';
import { getPanelHeightCm } from './nestingEngine';
import { getPanelWidthCm } from './panelDimensions';
import { getSheetRepeatCount } from './repeatPlanner';

export const PARTIAL_PANEL_FILL_THRESHOLD = 0.75;

export interface PanelExportSummary {
  sheetIndex: number;
  itemCount: number;
  repeatCount: number;
  panelWidthCm: number;
  panelHeightCm: number;
  usedLengthCm: number;
  fillRatio: number;
  fillPercent: number;
  isLocked: boolean;
  isPartial: boolean;
}

export type ExportModalTarget = number | 'all' | 'unlocked' | 'full_unlocked';

export function summarizePanelsForExport(params: {
  placedItems: PlacedItem[];
  roll: RollConfig;
  sheetCount: number;
  activeSheetHeightCm: number;
  includeColorBar: boolean;
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
}): PanelExportSummary[] {
  const {
    placedItems,
    roll,
    sheetCount,
    activeSheetHeightCm,
    includeColorBar,
    lockedSheetIndices,
    panelRepeatCounts = {},
    panelDimensionsCm = {},
  } = params;

  const bottomReserve = getBottomReserveCm(roll.marginCm, includeColorBar);
  const lockedSet = new Set(lockedSheetIndices);
  const isFixedLength = !roll.autoExtendLength && !roll.fitToObjects;
  const count = Math.max(1, sheetCount);
  const summaries: PanelExportSummary[] = [];

  for (let s = 0; s < count; s++) {
    const items = placedItems.filter((it) => it.sheetIndex === s);
    const repeatCount = getSheetRepeatCount(panelRepeatCounts, s);
    const panelWidthCm = getPanelWidthCm(s, roll, panelDimensionsCm);
    const panelHeightCm = getPanelHeightCm(
      placedItems,
      s,
      roll,
      activeSheetHeightCm,
      includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );

    let maxBottom = 0;
    for (const it of items) {
      maxBottom = Math.max(maxBottom, it.yCm + it.heightCm + bottomReserve);
    }

    const usedLengthCm = Number(maxBottom.toFixed(1));
    const fillRatio =
      items.length === 0 || panelHeightCm <= 0
        ? 0
        : Math.min(1, usedLengthCm / panelHeightCm);
    const fillPercent = Math.round(fillRatio * 100);
    const isLocked = lockedSet.has(s);
    const hasCustomLength = Boolean(panelDimensionsCm[s]);
    const isPartial =
      items.length > 0 &&
      isFixedLength &&
      !hasCustomLength &&
      repeatCount <= 1 &&
      panelHeightCm > 0 &&
      usedLengthCm < panelHeightCm * PARTIAL_PANEL_FILL_THRESHOLD;

    summaries.push({
      sheetIndex: s,
      itemCount: items.length,
      repeatCount,
      panelWidthCm,
      panelHeightCm,
      usedLengthCm,
      fillRatio,
      fillPercent,
      isLocked,
      isPartial,
    });
  }

  return summaries;
}

export function getUnlockedNonEmptySheetIndices(
  summaries: PanelExportSummary[]
): number[] {
  return summaries
    .filter((s) => s.itemCount > 0 && !s.isLocked)
    .map((s) => s.sheetIndex);
}

export function getFullUnlockedSheetIndices(
  summaries: PanelExportSummary[]
): number[] {
  return summaries
    .filter((s) => s.itemCount > 0 && !s.isLocked && !s.isPartial)
    .map((s) => s.sheetIndex);
}

export function resolveInitialExportSelection(params: {
  summaries: PanelExportSummary[];
  initialTarget: ExportModalTarget;
}): number[] {
  const { summaries, initialTarget } = params;
  const nonEmpty = summaries.filter((s) => s.itemCount > 0).map((s) => s.sheetIndex);

  if (typeof initialTarget === 'number') {
    if (summaries.some((s) => s.sheetIndex === initialTarget)) {
      return [initialTarget];
    }
    return nonEmpty.length > 0 ? [nonEmpty[0]] : [0];
  }

  const unlocked = getUnlockedNonEmptySheetIndices(summaries);
  const fullUnlocked = getFullUnlockedSheetIndices(summaries);

  if (initialTarget === 'full_unlocked') {
    if (fullUnlocked.length > 0) return fullUnlocked;
    if (unlocked.length > 0) return unlocked;
    return nonEmpty.length > 0 ? nonEmpty : [0];
  }

  if (initialTarget === 'unlocked') {
    if (unlocked.length > 0) return unlocked;
    return nonEmpty.length > 0 ? nonEmpty : [0];
  }

  return nonEmpty.length > 0 ? nonEmpty : [0];
}
