import type {
  PanelDimensionSpec,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
} from '../types/dtf';
import { getBottomReserveCm } from './colorBarLayout';

export function clampPanelWidthCm(widthCm: number): number {
  if (!Number.isFinite(widthCm)) return 57;
  return Math.max(10, Math.min(160, Number(widthCm.toFixed(1))));
}

export function clampPanelLengthCm(lengthCm: number): number {
  if (!Number.isFinite(lengthCm)) return 100;
  return Math.max(0.5, Math.min(500, Number(lengthCm.toFixed(1))));
}

export function normalizePanelDimensionsMap(
  raw?: Record<number | string, Partial<PanelDimensionSpec> | undefined> | null
): PanelDimensionsMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: PanelDimensionsMap = {};
  for (const [key, val] of Object.entries(raw)) {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx < 0 || !val || typeof val !== 'object') {
      continue;
    }
    const w = Number(val.widthCm);
    const l = Number(val.lengthCm);
    if (!Number.isFinite(w) || !Number.isFinite(l) || w <= 0 || l <= 0) {
      continue;
    }
    result[idx] = {
      widthCm: clampPanelWidthCm(w),
      lengthCm: clampPanelLengthCm(l),
    };
  }
  return result;
}

export function getPanelWidthCm(
  sheetIndex: number,
  roll: RollConfig,
  panelDimensionsCm?: PanelDimensionsMap
): number {
  const override = panelDimensionsCm?.[sheetIndex];
  if (override && Number.isFinite(override.widthCm) && override.widthCm > 0) {
    return override.widthCm;
  }
  return roll.widthCm;
}

export function resolvePanelHeightCm(params: {
  placedItems: PlacedItem[];
  sheetIndex: number;
  roll: RollConfig;
  effectiveSheetLengthCm?: number;
  includeColorBar?: boolean;
  panelDimensionsCm?: PanelDimensionsMap;
  lockedSheetIndices?: number[];
}): number {
  const {
    placedItems,
    sheetIndex,
    roll,
    effectiveSheetLengthCm,
    includeColorBar = false,
    panelDimensionsCm,
    lockedSheetIndices,
  } = params;

  const override = panelDimensionsCm?.[sheetIndex];
  if (override && Number.isFinite(override.lengthCm) && override.lengthCm > 0) {
    return Math.max(0.5, override.lengthCm);
  }

  const isLockedLegacy = Boolean(
    lockedSheetIndices && lockedSheetIndices.includes(sheetIndex)
  );
  if (isLockedLegacy) {
    return Math.max(0.5, roll.lengthCm);
  }

  const bottomReserve = getBottomReserveCm(roll.marginCm, includeColorBar);
  if (roll.fitToObjects) {
    let maxBottom = 0;
    for (const it of placedItems) {
      if (it.sheetIndex === sheetIndex) {
        maxBottom = Math.max(maxBottom, it.yCm + it.heightCm + bottomReserve);
      }
    }
    if (maxBottom <= 0) {
      return Math.max(0.5, roll.lengthCm);
    }
    return Math.max(0.5, Number((Math.ceil(maxBottom * 10) / 10).toFixed(1)));
  }

  if (roll.autoExtendLength) {
    return effectiveSheetLengthCm ?? roll.lengthCm;
  }

  return roll.lengthCm;
}

/**
 * Freezes concrete widthCm & lengthCm for panels being locked (or exported with auto-lock)
 * so later global roll edits or Pas Objek operations cannot resize locked panels.
 */
export function freezePanelDimensionsForIndices(params: {
  targetIndices: number[];
  placedItems: PlacedItem[];
  roll: RollConfig;
  effectiveSheetLengthCm?: number;
  includeColorBar?: boolean;
  existingDimensions?: PanelDimensionsMap;
  lockedSheetIndices?: number[];
}): PanelDimensionsMap {
  const {
    targetIndices,
    placedItems,
    roll,
    effectiveSheetLengthCm,
    includeColorBar = false,
    existingDimensions = {},
    lockedSheetIndices = [],
  } = params;

  const next: PanelDimensionsMap = { ...existingDimensions };
  for (const idx of targetIndices) {
    if (!Number.isInteger(idx) || idx < 0) continue;
    const existing = next[idx];
    if (
      existing &&
      Number.isFinite(existing.widthCm) &&
      existing.widthCm > 0 &&
      Number.isFinite(existing.lengthCm) &&
      existing.lengthCm > 0
    ) {
      continue;
    }
    const widthCm = getPanelWidthCm(idx, roll, next);
    const lengthCm = resolvePanelHeightCm({
      placedItems,
      sheetIndex: idx,
      roll,
      effectiveSheetLengthCm,
      includeColorBar,
      panelDimensionsCm: next,
      lockedSheetIndices,
    });
    next[idx] = {
      widthCm: clampPanelWidthCm(widthCm),
      lengthCm: clampPanelLengthCm(lengthCm),
    };
  }
  return next;
}

/**
 * Keeps only dimension entries belonging to locked sheets (used when resetting
 * unlocked layout via full Auto-Nest or changing global roll preset/width).
 */
export function retainLockedPanelDimensions(
  panelDimensionsCm: PanelDimensionsMap,
  lockedSheetIndices: number[]
): PanelDimensionsMap {
  if (!panelDimensionsCm) return {};
  const lockedSet = new Set(lockedSheetIndices);
  const next: PanelDimensionsMap = {};
  for (const [k, val] of Object.entries(panelDimensionsCm)) {
    const idx = Number(k);
    if (lockedSet.has(idx) && val) {
      next[idx] = { ...val };
    }
  }
  return next;
}
