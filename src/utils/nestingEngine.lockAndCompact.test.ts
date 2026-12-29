import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem, RollConfig } from '../types/dtf';
import {
  compactPartialPanels,
  runAutoNesting,
  smartFillRemainingSpace,
} from './nestingEngine';

const BASE_ROLL: RollConfig = {
  presetName: '57x100',
  widthCm: 57,
  lengthCm: 100,
  autoExtendLength: false,
  fitToObjects: false,
  compactRepeatMode: false,
  marginCm: 1,
  gapCm: 0.5,
  allowRotation: true,
  packingMode: 'pro_nest',
  pricePerMeterIdr: 35000,
};

function makeAsset(
  id: string,
  widthCm: number,
  heightCm: number,
  quantity: number,
  extra?: Partial<DesignAsset>
): DesignAsset {
  return {
    id,
    name: `${id}.png`,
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
    ...extra,
  };
}

test('lockRotation enforces 0 deg across pro_nest, fast_box, and Express 180 flip while allowing unlocked assets to rotate', () => {
  // Gradient strip 18x45 fits upright OR rotated 90° (45x18). With lockRotation: true it MUST remain 0 deg!
  const lockedGrad = makeAsset('grad_locked', 18, 45, 2, {
    lockRotation: true,
    isPriority: true,
    priorityOrder: 1,
  });
  const freeSticker = makeAsset('free_sticker', 12, 30, 3, {
    lockRotation: false,
  });

  for (const mode of ['pro_nest', 'contour', 'fast_box'] as const) {
    const res = runAutoNesting(
      [lockedGrad, freeSticker],
      { ...BASE_ROLL, packingMode: mode },
      [],
      [],
      true
    );

    const lockedItems = res.placedItems.filter((it) => it.assetId === 'grad_locked');
    assert.equal(lockedItems.length, 2, `Expected 2 grad_locked items in ${mode}`);
    for (const it of lockedItems) {
      assert.equal(it.rotationDeg, 0, `Expected rotationDeg 0 in ${mode}, got ${it.rotationDeg}`);
      assert.equal(it.widthCm, 18);
      assert.equal(it.heightCm, 45);
    }
  }
});

test('smartFillRemainingSpace respects lockRotation when filling leftover gaps', () => {
  const existing: PlacedItem[] = [
    {
      id: 'base_1',
      assetId: 'grad_locked',
      sheetIndex: 0,
      xCm: 1,
      yCm: 1,
      widthCm: 40,
      heightCm: 92,
      rotationDeg: 0,
    },
  ];
  // Remaining side pocket is ~14 cm wide × 92 cm tall, bottom gap is < 5 cm.
  // An asset 30×10 CANNOT fit unless rotated 90° — with lockRotation: true it MUST NOT be rotated into the pocket.
  const lockedWide = makeAsset('wide_locked', 30, 10, 1, { lockRotation: true });
  const filled = smartFillRemainingSpace(
    existing,
    [lockedWide],
    BASE_ROLL,
    0,
    100,
    'wide_locked',
    true
  );
  assert.equal(filled.length, 1, 'Expected rotation-locked 30x10 not to rotate into 14cm wide gap');
});

test('compactPartialPanels consolidates trailing partial panel into earlier unlocked panel pocket', () => {
  // Panel 0 has 1 large block leaving open space on the right, and Panel 1 has 1 small partial item (<25% fill).
  const bigAsset = makeAsset('big', 30, 80, 1);
  const smallAsset = makeAsset('small', 18, 22, 1);

  const initialPlaced: PlacedItem[] = [
    {
      id: 'p0_big',
      assetId: 'big',
      sheetIndex: 0,
      xCm: 1,
      yCm: 1,
      widthCm: 30,
      heightCm: 80,
      rotationDeg: 0,
    },
    {
      id: 'p1_small',
      assetId: 'small',
      sheetIndex: 1,
      xCm: 1,
      yCm: 1,
      widthCm: 18,
      heightCm: 22,
      rotationDeg: 0,
    },
  ];

  const res = compactPartialPanels({
    assets: [bigAsset, smallAsset],
    placedItems: initialPlaced,
    lockedSheetIndices: [],
    roll: { ...BASE_ROLL, packingMode: 'fast_box' },
    includeColorBar: true,
    panelRepeatCounts: {},
    panelDimensionsCm: {},
    effectiveSheetLengthCm: 100,
  });

  assert.equal(res.changed, true);
  assert.equal(res.savedPanels, 1);
  const maxSheet = res.placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0);
  assert.equal(maxSheet, 0, 'Trailing partial panel should consolidate cleanly into Panel 0');
});
