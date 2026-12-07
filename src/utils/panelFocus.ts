export type PanelViewMode = 'all' | 'unlocked' | 'single';

export function clampSheetIndex(sheetIndex: number, sheetCount: number): number {
  const safeCount = Math.max(1, Math.floor(sheetCount || 1));
  if (!Number.isFinite(sheetIndex)) return 0;
  return Math.max(0, Math.min(safeCount - 1, Math.floor(sheetIndex)));
}

/**
 * Finds the best unlocked sheet index to focus.
 * - If `preferredIndex` is unlocked, returns it.
 * - Otherwise searches forward after `preferredIndex` first, then wraps around to the earliest unlocked sheet.
 * - If every sheet is locked, returns the clamped `preferredIndex`.
 */
export function findBestUnlockedSheetIndex(
  sheetCount: number,
  lockedSheetIndices: readonly number[],
  preferredIndex: number = 0
): number {
  const safeCount = Math.max(1, Math.floor(sheetCount || 1));
  const safePreferred = clampSheetIndex(preferredIndex, safeCount);
  const lockedSet = new Set(lockedSheetIndices);

  if (!lockedSet.has(safePreferred)) {
    return safePreferred;
  }

  for (let i = safePreferred + 1; i < safeCount; i++) {
    if (!lockedSet.has(i)) return i;
  }
  for (let i = 0; i < safePreferred; i++) {
    if (!lockedSet.has(i)) return i;
  }

  return safePreferred;
}

/**
 * Resolves which sheet index should stay active after locking one or more panels.
 * Always shifts focus away from a locked active panel toward an unlocked panel when available.
 */
export function resolveActiveSheetIndexAfterLock(params: {
  sheetCount: number;
  lockedSheetIndices: readonly number[];
  currentActiveIndex: number;
  newlyLockedIndices?: readonly number[];
}): number {
  const { sheetCount, lockedSheetIndices, currentActiveIndex, newlyLockedIndices = [] } = params;
  const safeCount = Math.max(1, Math.floor(sheetCount || 1));
  const safeCurrent = clampSheetIndex(currentActiveIndex, safeCount);
  const lockedSet = new Set(lockedSheetIndices);

  if (!lockedSet.has(safeCurrent)) {
    return safeCurrent;
  }

  // Prefer the first unlocked sheet after the highest newly locked sheet (or current active)
  const anchor =
    newlyLockedIndices.length > 0
      ? Math.max(safeCurrent, ...newlyLockedIndices.map((idx) => clampSheetIndex(idx, safeCount)))
      : safeCurrent;

  return findBestUnlockedSheetIndex(safeCount, lockedSheetIndices, anchor);
}

/**
 * Computes which panel indices should be rendered on the canvas for a given view mode.
 */
export function getVisiblePanelIndices(params: {
  sheetCount: number;
  lockedSheetIndices: readonly number[];
  activeSheetIndex: number;
  viewMode: PanelViewMode;
}): number[] {
  const { sheetCount, lockedSheetIndices, activeSheetIndex, viewMode } = params;
  const safeCount = Math.max(1, Math.floor(sheetCount || 1));
  const safeActive = clampSheetIndex(activeSheetIndex, safeCount);

  if (safeCount <= 1 || viewMode === 'single') {
    return [safeActive];
  }

  if (viewMode === 'unlocked') {
    const lockedSet = new Set(lockedSheetIndices);
    const unlocked: number[] = [];
    for (let i = 0; i < safeCount; i++) {
      if (!lockedSet.has(i)) unlocked.push(i);
    }
    if (unlocked.length > 0) {
      return unlocked;
    }
  }

  return Array.from({ length: safeCount }, (_, i) => i);
}
