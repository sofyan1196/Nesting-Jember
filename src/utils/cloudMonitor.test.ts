import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem, RollConfig, SheetMetrics } from '../types/dtf';
import {
  buildCloudWorkspaceMonitorPayload,
  CLOUD_MAX_ASSETS,
  CLOUD_MAX_PANEL_ITEMS,
  CLOUD_MAX_PANELS,
  computeMonitorSyncSignature,
} from './cloudMonitor';

const TEST_ROLL: RollConfig = {
  presetName: '57x100',
  widthCm: 57,
  lengthCm: 100,
  autoExtendLength: false,
  fitToObjects: false,
  compactRepeatMode: true,
  marginCm: 1,
  gapCm: 0.5,
  allowRotation: true,
  packingMode: 'pro_nest',
  pricePerMeterIdr: 35000,
};

function makeAsset(idx: number): DesignAsset {
  return {
    id: `asset_${idx}`,
    name: `Desain_${idx}.png`,
    sourceFormat: 'png',
    pixelWidth: 1000,
    pixelHeight: 1000,
    sourceDpi: 300,
    widthCm: 10,
    heightCm: 10,
    lockAspect: true,
    lockRotation: idx % 2 === 0,
    isPriority: idx === 0,
    quantity: 1,
    previewUrl: 'data:image/png;base64,HUGE_BASE64_SHOULD_NOT_BE_IN_FIRESTORE',
    canvas: {} as HTMLCanvasElement,
    hasTransparency: true,
  };
}

test('buildCloudWorkspaceMonitorPayload enforces Firestore blueprint bounds and strips heavy canvas/base64 blobs', () => {
  const assets = Array.from({ length: 75 }, (_, i) => makeAsset(i));
  const placedItems: PlacedItem[] = [];
  for (let s = 0; s < 35; s++) {
    for (let k = 0; k < 60; k++) {
      placedItems.push({
        id: `it_${s}_${k}`,
        assetId: `asset_${k % 75}`,
        sheetIndex: s,
        xCm: 1,
        yCm: 1,
        widthCm: 10,
        heightCm: 10,
        rotationDeg: 0,
      });
    }
  }

  const metrics: SheetMetrics = {
    sheetCount: 35,
    totalPrintSheets: 35,
    activeSheetWidthCm: 57,
    activeSheetHeightCm: 100,
    activeUsedLengthCm: 60,
    totalUsedRollLengthCm: 2100,
    totalDesignAreaCm2: 12000,
    totalFilmAreaCm2: 199500,
    efficiencyPercent: 72.4,
    wastePercent: 27.6,
    estimatedCostIdr: 735000,
    placedCount: placedItems.length,
    requestedCount: 75,
  };

  const payload = buildCloudWorkspaceMonitorPayload({
    ownerId: 'user_abc_123',
    shopName: 'Percetakan Jember',
    operatorName: 'Sofyan',
    projectName: 'Batch Pagi',
    machineName: 'DTF XP600',
    roll: TEST_ROLL,
    metrics,
    assets,
    placedItems,
    lockedSheetIndices: [0, 1],
    panelRepeatCounts: { 0: 2 },
    panelDimensionsCm: {},
    includeColorBar: true,
  });

  assert.equal(payload.ownerId, 'user_abc_123');
  assert.ok(payload.panels.length <= CLOUD_MAX_PANELS);
  assert.ok(payload.assets.length <= CLOUD_MAX_ASSETS);
  for (const p of payload.panels) {
    assert.ok(p.items.length <= CLOUD_MAX_PANEL_ITEMS);
  }
  const serialized = computeMonitorSyncSignature(payload);
  assert.equal(serialized.includes('data:image/png'), false);
  assert.equal(payload.panels[0].isLocked, true);
  assert.equal(payload.panels[0].repeatCount, 2);
});
