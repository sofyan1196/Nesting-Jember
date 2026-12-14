import type {
  CanvasCutLine,
  CanvasTextLabel,
  DesignAsset,
  PanelDimensionsMap,
  PlacedItem,
} from '../types/dtf';
import { normalizePanelDimensionsMap } from './panelDimensions';
import { findBestUnlockedSheetIndex } from './panelFocus';
import { getSheetRepeatCount, normalizePanelRepeatCounts } from './repeatPlanner';
import { remapAnnotationsOnClosePanels } from './canvasAnnotations';

export interface ClosePanelsParams {
  targetSheetIndices: number[];
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts: Record<number, number>;
  panelDimensionsCm: PanelDimensionsMap;
  activeSheetIndex: number;
  selectedItemId: string | null;
  selectedAssetId: string | null;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
}

export interface ClosePanelParams {
  targetSheetIndex: number;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts: Record<number, number>;
  panelDimensionsCm: PanelDimensionsMap;
  activeSheetIndex: number;
  selectedItemId: string | null;
  selectedAssetId: string | null;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
}

export interface ClosePanelResult {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts: Record<number, number>;
  panelDimensionsCm: PanelDimensionsMap;
  activeSheetIndex: number;
  selectedItemId: string | null;
  selectedAssetId: string | null;
  textLabels: CanvasTextLabel[];
  manualCutLines: CanvasCutLine[];
  closedPanelCount: number;
  removedItemCount: number;
  removedPieceCount: number;
  remainingSheetCount: number;
}

/**
 * Closes one or more finished/printed panels (`targetSheetIndices`), subtracts their
 * printed piece quantities from the order queue, and compactly re-indexes all surviving
 * panels starting at Panel 1 (`sheetIndex = 0` -> `DTF1`).
 */
export function closePanelsAndReindex(params: ClosePanelsParams): ClosePanelResult {
  const {
    targetSheetIndices,
    assets,
    placedItems,
    lockedSheetIndices,
    panelRepeatCounts,
    panelDimensionsCm,
    activeSheetIndex,
    selectedItemId,
    selectedAssetId,
    textLabels = [],
    manualCutLines = [],
  } = params;

  const targetSet = new Set(
    targetSheetIndices.filter((idx) => Number.isInteger(idx) && idx >= 0)
  );

  if (targetSet.size === 0) {
    const maxPlacedIdx = placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0);
    const maxLockedIdx = lockedSheetIndices.length > 0 ? Math.max(...lockedSheetIndices) : 0;
    const sheetCount =
      placedItems.length === 0 && lockedSheetIndices.length === 0
        ? 1
        : Math.max(maxPlacedIdx, maxLockedIdx) + 1;
    return {
      assets,
      placedItems,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      activeSheetIndex,
      selectedItemId,
      selectedAssetId,
      textLabels,
      manualCutLines,
      closedPanelCount: 0,
      removedItemCount: 0,
      removedPieceCount: 0,
      remainingSheetCount: sheetCount,
    };
  }

  const removedItems = placedItems.filter((it) => targetSet.has(it.sheetIndex));
  const removedItemIds = new Set(removedItems.map((it) => it.id));

  let removedPieceCount = 0;
  const closedPiecesByAsset = new Map<string, number>();
  for (const it of removedItems) {
    const rep = getSheetRepeatCount(panelRepeatCounts, it.sheetIndex);
    removedPieceCount += rep;
    closedPiecesByAsset.set(
      it.assetId,
      (closedPiecesByAsset.get(it.assetId) || 0) + rep
    );
  }

  const survivingPlaced = placedItems.filter((it) => !targetSet.has(it.sheetIndex));
  const survivingLocked = lockedSheetIndices.filter((idx) => !targetSet.has(idx));

  const survivingSheetIndices = Array.from(
    new Set<number>([
      ...survivingPlaced.map((it) => it.sheetIndex),
      ...survivingLocked,
    ])
  ).sort((a, b) => a - b);

  const remap = new Map<number, number>();
  survivingSheetIndices.forEach((origIdx, newIdx) => {
    remap.set(origIdx, newIdx);
  });

  const nextPlacedItems: PlacedItem[] = survivingPlaced.map((it) => ({
    ...it,
    sheetIndex: remap.get(it.sheetIndex) ?? 0,
  }));

  const remainingPlacedByAsset = new Map<string, number>();
  for (const origItem of survivingPlaced) {
    const origSheetRepeat = getSheetRepeatCount(panelRepeatCounts, origItem.sheetIndex);
    remainingPlacedByAsset.set(
      origItem.assetId,
      (remainingPlacedByAsset.get(origItem.assetId) || 0) + origSheetRepeat
    );
  }

  const nextAssets: DesignAsset[] = [];
  for (const asset of assets) {
    const closedCount = closedPiecesByAsset.get(asset.id) || 0;
    if (closedCount <= 0) {
      nextAssets.push(asset);
      continue;
    }
    const nextQty = Math.max(0, Math.round(asset.quantity) - closedCount);
    const remainingPlaced = remainingPlacedByAsset.get(asset.id) || 0;
    if (nextQty > 0 || remainingPlaced > 0) {
      nextAssets.push({
        ...asset,
        quantity: nextQty > 0 ? nextQty : remainingPlaced,
      });
    }
  }

  const nextLocked = Array.from(
    new Set(
      survivingLocked
        .map((idx) => remap.get(idx))
        .filter((idx): idx is number => idx !== undefined)
    )
  ).sort((a, b) => a - b);

  const shiftedRepeatRaw: Record<number, number> = {};
  for (const [k, v] of Object.entries(panelRepeatCounts)) {
    const origIdx = Number(k);
    const nextIdx = remap.get(origIdx);
    if (nextIdx === undefined) continue;
    shiftedRepeatRaw[nextIdx] = v;
  }
  const nextRepeatCounts = normalizePanelRepeatCounts(shiftedRepeatRaw);

  const shiftedDimsRaw: PanelDimensionsMap = {};
  for (const [k, v] of Object.entries(panelDimensionsCm)) {
    const origIdx = Number(k);
    const nextIdx = remap.get(origIdx);
    if (nextIdx === undefined || !v) continue;
    shiftedDimsRaw[nextIdx] = { ...v };
  }
  const nextDimensions = normalizePanelDimensionsMap(shiftedDimsRaw);

  const remainingSheetCount =
    survivingSheetIndices.length > 0 ? survivingSheetIndices.length : 1;

  const remappedActive = remap.get(activeSheetIndex);
  const closedBelowActive = Array.from(targetSet).filter(
    (idx) => idx < activeSheetIndex
  ).length;
  const preferredActive =
    remappedActive !== undefined
      ? remappedActive
      : Math.max(0, Math.min(activeSheetIndex - closedBelowActive, remainingSheetCount - 1));

  const nextActiveSheetIndex = findBestUnlockedSheetIndex(
    remainingSheetCount,
    nextLocked,
    preferredActive
  );

  const nextSelectedItemId =
    selectedItemId && removedItemIds.has(selectedItemId) ? null : selectedItemId;

  const nextSelectedAssetId =
    selectedAssetId && nextAssets.some((a) => a.id === selectedAssetId)
      ? selectedAssetId
      : nextAssets[0]?.id || null;

  const remappedAnnotations = remapAnnotationsOnClosePanels({
    textLabels,
    manualCutLines,
    targetSet,
    remap,
  });

  return {
    assets: nextAssets,
    placedItems: nextPlacedItems,
    lockedSheetIndices: nextLocked,
    panelRepeatCounts: nextRepeatCounts,
    panelDimensionsCm: nextDimensions,
    activeSheetIndex: nextActiveSheetIndex,
    selectedItemId: nextSelectedItemId,
    selectedAssetId: nextSelectedAssetId,
    textLabels: remappedAnnotations.textLabels,
    manualCutLines: remappedAnnotations.manualCutLines,
    closedPanelCount: targetSet.size,
    removedItemCount: removedItems.length,
    removedPieceCount,
    remainingSheetCount,
  };
}

/**
 * Closes a single finished/printed panel (`targetSheetIndex`), subtracts its printed
 * piece quantities from the order queue, and shifts all higher-indexed panels
 * down so the next active panel becomes Panel 1 (`sheetIndex = 0` -> `DTF1`).
 */
export function closePanelAndReindex(params: ClosePanelParams): ClosePanelResult {
  return closePanelsAndReindex({
    ...params,
    targetSheetIndices: [params.targetSheetIndex],
  });
}

/**
 * Closes all currently locked ("Sudah Print") panels in one step and shifts any
 * leftover unlocked panels down to Panel 1 (`sheetIndex = 0` -> `DTF1`).
 */
export function closeLockedPanelsAndReindex(
  params: Omit<ClosePanelsParams, 'targetSheetIndices'>
): ClosePanelResult {
  return closePanelsAndReindex({
    ...params,
    targetSheetIndices: params.lockedSheetIndices,
  });
}

export interface ProjectDateRolloverResult {
  projectId: string | null;
  projectName: string;
  projectDate: string;
  rolledOverFromDate: string | null;
  shouldPromptSaveLocation: boolean;
  askSaveLocationEachSave: boolean;
}

export function resolveCarryoverSuggestedName(
  projectName: string,
  todayDateKey: string
): string {
  const trimmed = (projectName || '').trim();
  return trimmed || `Lanjutan ${todayDateKey}`;
}

/**
 * When a saved project from an earlier date is continued on a new day (after closing
 * printed panels), detach from the previous day's project ID so yesterday's archive
 * and `.nestprint` file remain intact, and advance date/auto-dated name to today.
 */
export function rolloverProjectContextToToday(params: {
  projectId: string | null;
  projectName: string;
  projectDate: string;
  todayDateKey: string;
  hasRemainingAssets: boolean;
}): ProjectDateRolloverResult {
  const {
    projectId,
    projectName,
    projectDate,
    todayDateKey,
    hasRemainingAssets,
  } = params;

  if (!projectDate || projectDate === todayDateKey) {
    return {
      projectId,
      projectName,
      projectDate: todayDateKey,
      rolledOverFromDate: null,
      shouldPromptSaveLocation: false,
      askSaveLocationEachSave: false,
    };
  }

  const trimmedName = projectName.trim();
  const nextName =
    hasRemainingAssets && trimmedName
      ? trimmedName.includes(projectDate)
        ? trimmedName.split(projectDate).join(todayDateKey)
        : trimmedName
      : '';

  return {
    projectId: null,
    projectName: nextName,
    projectDate: todayDateKey,
    rolledOverFromDate: projectDate,
    shouldPromptSaveLocation: hasRemainingAssets,
    askSaveLocationEachSave: hasRemainingAssets,
  };
}

/**
 * Ctrl+S should prompt for a save location only while a rollover carryover session
 * has not yet been placed/saved into an archive or chosen folder.
 */
export function shouldPromptLocationOnQuickSave(params: {
  askSaveLocationEachSave: boolean;
  activeProjectId: string | null;
  hasSessionFolderTarget: boolean;
}): boolean {
  return (
    Boolean(params.askSaveLocationEachSave) &&
    !params.activeProjectId &&
    !params.hasSessionFolderTarget
  );
}

/**
 * Only attach an opened `.nestprint` file path as the active Ctrl+S target when
 * the file belongs to today's production date so earlier-date archives are never
 * overwritten accidentally by same-session edits.
 */
export function shouldKeepSessionTargetOnOpen(
  projectDate: string,
  todayDateKey: string
): boolean {
  return Boolean(projectDate && todayDateKey && projectDate.trim() === todayDateKey.trim());
}


