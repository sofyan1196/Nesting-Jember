import type {
  DesignAsset,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
  SheetMetrics,
} from '../types/dtf';
import { getPanelHeightCm } from './nestingEngine';
import { getPanelWidthCm } from './panelDimensions';
import { getSheetRepeatCount } from './repeatPlanner';

export const CLOUD_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const CLOUD_MAX_SHOP_NAME = 120;
export const CLOUD_MAX_OPERATOR_NAME = 80;
export const CLOUD_MAX_PROJECT_NAME = 140;
export const CLOUD_MAX_MACHINE_NAME = 120;
export const CLOUD_MAX_PANELS = 30;
export const CLOUD_MAX_ASSETS = 50;
export const CLOUD_MAX_PANEL_ITEMS = 45;

export interface CloudPanelItemRect {
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
  rotationDeg: number;
  isPriority: boolean;
  lockRotation: boolean;
  label: string;
}

export interface CloudPanelSummary {
  sheetIndex: number;
  widthCm: number;
  heightCm: number;
  usedCm: number;
  efficiencyPercent: number;
  itemCount: number;
  isLocked: boolean;
  repeatCount: number;
  items: CloudPanelItemRect[];
}

export interface CloudAssetSummary {
  id: string;
  name: string;
  widthCm: number;
  heightCm: number;
  quantity: number;
  isPriority: boolean;
  lockRotation: boolean;
}

export interface CloudWorkspaceMonitorPayload {
  ownerId: string;
  shopName: string;
  operatorName: string;
  projectName: string;
  machineName: string;
  rollWidthCm: number;
  rollLengthCm: number;
  totalUsedMeters: number;
  efficiencyPercent: number;
  estimatedCostIdr: number;
  placedCount: number;
  requestedCount: number;
  sheetCount: number;
  totalPrintSheets: number;
  panels: CloudPanelSummary[];
  assets: CloudAssetSummary[];
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function buildCloudWorkspaceMonitorPayload(params: {
  ownerId: string;
  shopName: string;
  operatorName: string;
  projectName: string;
  machineName: string;
  roll: RollConfig;
  metrics: SheetMetrics;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts: Record<number, number>;
  panelDimensionsCm: PanelDimensionsMap;
  includeColorBar: boolean;
}): CloudWorkspaceMonitorPayload {
  const {
    ownerId,
    shopName,
    operatorName,
    projectName,
    machineName,
    roll,
    metrics,
    assets,
    placedItems,
    lockedSheetIndices,
    panelRepeatCounts,
    panelDimensionsCm,
    includeColorBar,
  } = params;

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const lockedSet = new Set(lockedSheetIndices);

  const maxSheetIdx = Math.max(
    metrics.sheetCount - 1,
    placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0)
  );

  const panels: CloudPanelSummary[] = [];
  for (let s = 0; s <= maxSheetIdx && panels.length < CLOUD_MAX_PANELS; s++) {
    const sheetItems = placedItems.filter((it) => it.sheetIndex === s);
    if (s > 0 && sheetItems.length === 0 && !lockedSet.has(s)) continue;

    const widthCm = clampNum(getPanelWidthCm(s, roll, panelDimensionsCm), 1, 500, 57);
    const heightCm = clampNum(
      getPanelHeightCm(
        placedItems,
        s,
        roll,
        metrics.activeSheetHeightCm,
        includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      ),
      1,
      1000,
      100
    );

    let maxBottom = 0;
    let designArea = 0;
    const itemRects: CloudPanelItemRect[] = [];
    for (const it of sheetItems) {
      maxBottom = Math.max(maxBottom, it.yCm + it.heightCm);
      designArea += it.widthCm * it.heightCm;
      if (itemRects.length < CLOUD_MAX_PANEL_ITEMS) {
        const asset = assetMap.get(it.assetId);
        itemRects.push({
          xCm: Number(clampNum(it.xCm, 0, 500, 0).toFixed(2)),
          yCm: Number(clampNum(it.yCm, 0, 1000, 0).toFixed(2)),
          widthCm: Number(clampNum(it.widthCm, 0.2, 500, 1).toFixed(2)),
          heightCm: Number(clampNum(it.heightCm, 0.2, 1000, 1).toFixed(2)),
          rotationDeg: Math.round(it.rotationDeg || 0),
          isPriority: Boolean(asset?.isPriority),
          lockRotation: Boolean(asset?.lockRotation),
          label: clampStr(it.cutMarkLabel || asset?.name || 'Desain', 48),
        });
      }
    }

    const panelArea = Math.max(1, widthCm * heightCm);
    const effPct = clampNum(Math.round((designArea / panelArea) * 1000) / 10, 0, 100, 0);

    panels.push({
      sheetIndex: s,
      widthCm: Number(widthCm.toFixed(1)),
      heightCm: Number(heightCm.toFixed(1)),
      usedCm: Number(clampNum(maxBottom, 0, 1000, 0).toFixed(1)),
      efficiencyPercent: effPct,
      itemCount: sheetItems.length,
      isLocked: lockedSet.has(s),
      repeatCount: Math.max(1, getSheetRepeatCount(panelRepeatCounts, s)),
      items: itemRects,
    });
  }

  const cloudAssets: CloudAssetSummary[] = assets.slice(0, CLOUD_MAX_ASSETS).map((a) => ({
    id: clampStr(a.id, 64, 'asset'),
    name: clampStr(a.name, 80, 'Desain'),
    widthCm: Number(clampNum(a.widthCm, 0.2, 500, 1).toFixed(2)),
    heightCm: Number(clampNum(a.heightCm, 0.2, 500, 1).toFixed(2)),
    quantity: Math.round(clampNum(a.quantity, 0, 100000, 1)),
    isPriority: Boolean(a.isPriority),
    lockRotation: Boolean(a.lockRotation),
  }));

  return {
    ownerId: clampStr(ownerId, 128),
    shopName: clampStr(shopName || 'Workshop DTF', CLOUD_MAX_SHOP_NAME),
    operatorName: clampStr(operatorName || 'Operator Utama', CLOUD_MAX_OPERATOR_NAME),
    projectName: clampStr(projectName || 'Roll Produksi Aktif', CLOUD_MAX_PROJECT_NAME),
    machineName: clampStr(machineName || 'Printer DTF', CLOUD_MAX_MACHINE_NAME),
    rollWidthCm: Number(clampNum(roll.widthCm, 1, 500, 57).toFixed(1)),
    rollLengthCm: Number(clampNum(roll.lengthCm, 1, 1000, 100).toFixed(1)),
    totalUsedMeters: Number(clampNum(metrics.totalUsedRollLengthCm / 100, 0, 10000, 0).toFixed(2)),
    efficiencyPercent: Number(clampNum(metrics.efficiencyPercent, 0, 100, 0).toFixed(1)),
    estimatedCostIdr: Math.round(clampNum(metrics.estimatedCostIdr, 0, 1000000000, 0)),
    placedCount: Math.round(clampNum(metrics.placedCount, 0, 100000, 0)),
    requestedCount: Math.round(clampNum(metrics.requestedCount, 0, 100000, 0)),
    sheetCount: Math.round(clampNum(metrics.sheetCount, 0, 1000, 0)),
    totalPrintSheets: Math.round(
      clampNum(metrics.totalPrintSheets ?? metrics.sheetCount, 0, 100000, 0)
    ),
    panels,
    assets: cloudAssets,
  };
}

export function computeMonitorSyncSignature(payload: CloudWorkspaceMonitorPayload): string {
  return JSON.stringify(payload);
}
