import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PanelDimensionsMap, PlacedItem, RollConfig } from '../types/dtf';
import {
  calculateSheetMetrics,
  getPanelHeightCm,
  reconcileIncrementalNesting,
} from './nestingEngine';
import {
  freezePanelDimensionsForIndices,
  getPanelWidthCm,
  normalizePanelDimensionsMap,
  resolvePanelHeightCm,
  retainLockedPanelDimensions,
} from './panelDimensions';

const BASE_ROLL: RollConfig = {
  presetName: '57x100',
  widthCm: 57,
  lengthCm: 100,
  autoExtendLength: false,
  fitToObjects: false,
  compactRepeatMode: true,
  marginCm: 1,
  gapCm: 0.5,
  allowRotation: true,
  packingMode: 'fast_box',
  pricePerMeterIdr: 35000,
};

function makeAsset(
  id: string,
  widthCm: number,
  heightCm: number,
  quantity: number
): DesignAsset {
  return {
    id,
    name: id,
    sourceFormat: 'png',
    pixelWidth: Math.round(widthCm * 100),
    pixelHeight: Math.round(heightCm * 100),
    sourceDpi: 300,
    widthCm,
    heightCm,
    lockAspect: true,
    quantity,
    previewUrl: '',
    canvas: {} as HTMLCanvasElement,
    hasTransparency: true,
  };
}

function makeItem(
  sheetIndex: number,
  xCm: number,
  yCm: number,
  widthCm: number,
  heightCm: number,
  assetId: string = 'asset_1',
  idSuffix: string = 'a'
): PlacedItem {
  return {
    id: `item_${sheetIndex}_${assetId}_${idSuffix}`,
    assetId,
    sheetIndex,
    xCm,
    yCm,
    widthCm,
    heightCm,
    rotationDeg: 0,
  };
}

test('freezePanelDimensionsForIndices locks both width and length independently of later global roll changes', () => {
  const placedItems: PlacedItem[] = [
    makeItem(0, 1, 1, 20, 92, 'a0', '1'),
    makeItem(1, 1, 1, 20, 88, 'a1', '1'),
    makeItem(2, 1, 1, 20, 84, 'a2', '1'),
    makeItem(3, 1, 1, 20, 30, 'a3', '1'),
  ];

  // Panels 0, 1, 2 are exported & locked at 57 x 100 cm
  const frozen = freezePanelDimensionsForIndices({
    targetIndices: [0, 1, 2],
    placedItems,
    roll: BASE_ROLL,
    includeColorBar: true,
    existingDimensions: {},
    lockedSheetIndices: [],
  });

  assert.deepEqual(frozen[0], { widthCm: 57, lengthCm: 100 });
  assert.deepEqual(frozen[1], { widthCm: 57, lengthCm: 100 });
  assert.deepEqual(frozen[2], { widthCm: 57, lengthCm: 100 });
  assert.equal(frozen[3], undefined);

  // User fits only active Panel 3 to its objects (1 + 30 + 2.0 colorBar reserve = 33 cm)
  const panel3Fitted = resolvePanelHeightCm({
    placedItems,
    sheetIndex: 3,
    roll: { ...BASE_ROLL, fitToObjects: true },
    includeColorBar: true,
  });
  assert.equal(panel3Fitted, 33);

  const dimsWithPanel3: PanelDimensionsMap = {
    ...frozen,
    3: {
      widthCm: BASE_ROLL.widthCm,
      lengthCm: panel3Fitted,
    },
  };

  // Even if roll width/length changes globally, locked panels 0..2 retain 57 x 100 cm
  const changedRoll: RollConfig = { ...BASE_ROLL, widthCm: 30, lengthCm: 200 };
  for (const lockedIdx of [0, 1, 2]) {
    assert.equal(getPanelWidthCm(lockedIdx, changedRoll, dimsWithPanel3), 57);
    assert.equal(
      getPanelHeightCm(
        placedItems,
        lockedIdx,
        changedRoll,
        changedRoll.lengthCm,
        true,
        dimsWithPanel3,
        [0, 1, 2]
      ),
      100
    );
  }

  // Unlocked Panel 3 keeps its fitted 33 cm height and 57 cm width, while a brand-new Panel 4 follows changedRoll
  assert.equal(getPanelWidthCm(3, changedRoll, dimsWithPanel3), 57);
  assert.equal(
    getPanelHeightCm(placedItems, 3, changedRoll, changedRoll.lengthCm, true, dimsWithPanel3, [0, 1, 2]),
    33
  );
  assert.equal(getPanelWidthCm(4, changedRoll, dimsWithPanel3), 30);
  assert.equal(
    getPanelHeightCm(placedItems, 4, changedRoll, changedRoll.lengthCm, true, dimsWithPanel3, [0, 1, 2]),
    200
  );
});

test('unlocking a panel retains its frozen dimensions until explicitly cleared by retainLockedPanelDimensions', () => {
  const dims: PanelDimensionsMap = {
    0: { widthCm: 57, lengthCm: 100 },
    1: { widthCm: 57, lengthCm: 42.5 },
  };
  // After unlocking Panel 1, lockedSheetIndices becomes [0] while dims[1] stays preserved
  const afterUnlockLocked = [0];
  assert.equal(
    resolvePanelHeightCm({
      placedItems: [makeItem(1, 1, 1, 20, 20)],
      sheetIndex: 1,
      roll: { ...BASE_ROLL, lengthCm: 150 },
      panelDimensionsCm: dims,
      lockedSheetIndices: afterUnlockLocked,
    }),
    42.5
  );

  // When a global preset/reset runs, only locked panel overrides are preserved
  const retained = retainLockedPanelDimensions(dims, afterUnlockLocked);
  assert.deepEqual(retained, { 0: { widthCm: 57, lengthCm: 100 } });
});

test('reconcileIncrementalNesting leaves locked panels intact and spills past shortened active panel into a fresh full panel', () => {
  const assetLocked = makeAsset('locked_a', 50, 90, 3);
  const assetSmall = makeAsset('small_b', 20, 30, 1);
  const assetNext = makeAsset('next_c', 25, 45, 1);

  const existingPlaced: PlacedItem[] = [
    makeItem(0, 1, 1, 50, 90, 'locked_a', '0'),
    makeItem(1, 1, 1, 50, 90, 'locked_a', '1'),
    makeItem(2, 1, 1, 50, 90, 'locked_a', '2'),
    makeItem(3, 1, 1, 20, 30, 'small_b', '3'),
  ];

  const panelDimensionsCm: PanelDimensionsMap = {
    0: { widthCm: 57, lengthCm: 100 },
    1: { widthCm: 57, lengthCm: 100 },
    2: { widthCm: 57, lengthCm: 100 },
    3: { widthCm: 57, lengthCm: 35 }, // User clicked "Pas Objek" on Panel 3
  };

  const result = reconcileIncrementalNesting(
    [assetLocked, assetSmall, assetNext],
    existingPlaced,
    [0, 1, 2],
    BASE_ROLL,
    true,
    {},
    panelDimensionsCm
  );

  assert.equal(result.unplacedCount, 0);
  // Locked panels 0..2 untouched
  assert.equal(result.placedItems.filter((it) => it.sheetIndex === 0).length, 1);
  assert.equal(result.placedItems.filter((it) => it.sheetIndex === 1).length, 1);
  assert.equal(result.placedItems.filter((it) => it.sheetIndex === 2).length, 1);
  // 45 cm tall item cannot fit vertically on 35 cm Panel 3, OR fits rotated if width allows:
  // Actually 25x45 rotated is 45x25, wait: x=1..21 occupied by 20x30 on Panel 3 so remaining X width is 34.5 cm (<45 cm).
  // Therefore next_c (25x45) MUST spill into Panel 4 (100 cm full height), leaving Panel 3 intact!
  const onPanel3 = result.placedItems.filter((it) => it.sheetIndex === 3);
  const onPanel4 = result.placedItems.filter((it) => it.sheetIndex === 4);
  assert.equal(onPanel3.length, 1);
  assert.equal(onPanel3[0].assetId, 'small_b');
  assert.equal(onPanel4.length, 1);
  assert.equal(onPanel4[0].assetId, 'next_c');
});

test('calculateSheetMetrics uses per-panel width and height accurately for active and multi-panel roll calculations', () => {
  const placedItems: PlacedItem[] = [
    makeItem(0, 1, 1, 50, 90, 'a', '0'),
    makeItem(1, 1, 1, 20, 30, 'b', '1'),
  ];
  const panelDimensionsCm: PanelDimensionsMap = {
    0: { widthCm: 57, lengthCm: 100 },
    1: { widthCm: 30, lengthCm: 40 },
  };

  const metricsPanel1 = calculateSheetMetrics(
    placedItems,
    [makeAsset('a', 50, 90, 1), makeAsset('b', 20, 30, 1)],
    BASE_ROLL,
    BASE_ROLL.lengthCm,
    1,
    [0],
    true,
    {},
    panelDimensionsCm
  );

  assert.equal(metricsPanel1.sheetCount, 2);
  assert.equal(metricsPanel1.activeSheetWidthCm, 30);
  assert.equal(metricsPanel1.activeSheetHeightCm, 40);
  // Film area = (57 * 100) + (30 * 40) = 5700 + 1200 = 6900
  assert.equal(metricsPanel1.totalFilmAreaCm2, 6900);
});

test('normalizePanelDimensionsMap sanitizes invalid entries and clamps valid bounds', () => {
  const normalized = normalizePanelDimensionsMap({
    '-1': { widthCm: 57, lengthCm: 100 },
    '0': { widthCm: 200, lengthCm: 1000 },
    '1': { widthCm: 42.34, lengthCm: 0.1 },
    bad: { widthCm: Number.NaN, lengthCm: 50 },
  });

  assert.deepEqual(normalized, {
    0: { widthCm: 160, lengthCm: 500 },
    1: { widthCm: 42.3, lengthCm: 0.5 },
  });
});
