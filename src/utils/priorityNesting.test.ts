import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem, RollConfig } from '../types/dtf';
import { compareAssetPriority, runAutoNesting } from './nestingEngine';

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
  packingMode: 'fast_box',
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
    ...extra,
  };
}

function makeItem(
  sheetIndex: number,
  xCm: number,
  yCm: number,
  widthCm: number,
  heightCm: number,
  assetId: string,
  idSuffix: string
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

test('compareAssetPriority orders Express assets before regular assets in FIFO priorityOrder', () => {
  const regularA = makeAsset('reg_a', 20, 20, 1);
  const regularB = makeAsset('reg_b', 30, 30, 1);
  const expressSecond = makeAsset('exp_2', 10, 10, 1, {
    isPriority: true,
    priorityOrder: 2,
  });
  const expressFirst = makeAsset('exp_1', 15, 15, 1, {
    isPriority: true,
    priorityOrder: 1,
  });

  const sorted = [regularA, expressSecond, regularB, expressFirst].sort(compareAssetPriority);
  assert.deepEqual(
    sorted.map((a) => a.id),
    ['exp_1', 'exp_2', 'reg_a', 'reg_b']
  );
});

test('runAutoNesting places Express small item at bottom of Panel 1 below larger regular items so it exits first', () => {
  const largeRegular = makeAsset('large_reg', 50, 70, 2);
  const smallExpress = makeAsset('small_exp', 10, 10, 1, {
    isPriority: true,
    priorityOrder: 1,
  });

  const result = runAutoNesting(
    [largeRegular, smallExpress],
    { ...TEST_ROLL, compactRepeatMode: false },
    [],
    [],
    true,
    {}
  );

  assert.equal(result.unplacedCount, 0);
  const expressPlacement = result.placedItems.find((it) => it.assetId === 'small_exp');
  assert.ok(expressPlacement, 'Express item must be placed');
  assert.equal(expressPlacement.sheetIndex, 0, 'Express item should land on Panel 1 (sheetIndex 0)');

  const regularOnPanel0 = result.placedItems.filter(
    (it) => it.sheetIndex === 0 && it.assetId === 'large_reg'
  );
  assert.equal(regularOnPanel0.length, 1);
  assert.ok(
    expressPlacement.yCm >= regularOnPanel0[0].yCm + regularOnPanel0[0].heightCm,
    'Express item must sit below regular items on Panel 1 so it feeds out of the printer first'
  );
});

test('runAutoNesting keeps locked panels intact and moves Express item to bottom of earliest unlocked panel', () => {
  const lockedAsset = makeAsset('locked_job', 50, 90, 1);
  const regularOpen = makeAsset('open_reg', 50, 70, 2);
  const expressBottom = makeAsset('urgent_exp', 12, 12, 1, {
    isPriority: true,
    priorityOrder: 1,
  });

  const lockedPlacement = makeItem(0, 1, 1, 50, 90, 'locked_job', 'locked0');
  const oldOpen1 = makeItem(1, 1, 1, 50, 70, 'open_reg', 'open1');
  const oldOpen2 = makeItem(2, 1, 1, 50, 70, 'open_reg', 'open2');
  const oldExpress = makeItem(3, 1, 1, 12, 12, 'urgent_exp', 'oldexp');

  const result = runAutoNesting(
    [lockedAsset, regularOpen, expressBottom],
    { ...TEST_ROLL, compactRepeatMode: false },
    [lockedPlacement, oldOpen1, oldOpen2, oldExpress],
    [0],
    true,
    { 0: 1 }
  );

  assert.equal(result.unplacedCount, 0);

  // Locked Panel 0 stays 100% untouched
  const panel0 = result.placedItems.filter((it) => it.sheetIndex === 0);
  assert.equal(panel0.length, 1);
  assert.equal(panel0[0].id, lockedPlacement.id);
  assert.equal(panel0[0].assetId, 'locked_job');

  // Express asset jumps ahead of second regularOpen into Panel 1 (earliest unlocked panel) and sits at bottom
  const expressPlacement = result.placedItems.find((it) => it.assetId === 'urgent_exp');
  assert.ok(expressPlacement);
  assert.equal(expressPlacement.sheetIndex, 1);
  const regularOnPanel1 = result.placedItems.find(
    (it) => it.sheetIndex === 1 && it.assetId === 'open_reg'
  );
  assert.ok(regularOnPanel1);
  assert.ok(
    expressPlacement.yCm >= regularOnPanel1.yCm + regularOnPanel1.heightCm,
    'Express item must sit below regular item on Panel 2 (sheetIndex 1)'
  );
});

test('runAutoNesting places first Express item below second Express item so earliest priority exits first', () => {
  const expFirst = makeAsset('exp_first', 45, 20, 1, {
    isPriority: true,
    priorityOrder: 1,
  });
  const expSecond = makeAsset('exp_second', 45, 20, 1, {
    isPriority: true,
    priorityOrder: 2,
  });

  const result = runAutoNesting(
    [expSecond, expFirst],
    { ...TEST_ROLL, compactRepeatMode: false },
    [],
    [],
    true,
    {}
  );

  assert.equal(result.unplacedCount, 0);
  const p1 = result.placedItems.find((it) => it.assetId === 'exp_first')!;
  const p2 = result.placedItems.find((it) => it.assetId === 'exp_second')!;
  assert.equal(p1.sheetIndex, 0);
  assert.equal(p2.sheetIndex, 0);
  assert.ok(p1.yCm > p2.yCm, 'First Express priority must sit lower (higher yCm) than second Express');
});

test('compactRepeatMode places Express item on Panel 1 ahead of a non-Express bulk repeat master', () => {
  // 40 pieces of 25x25 cm regular repeat master + 1 piece of 15x15 cm Express urgent order
  const bulkRepeat = makeAsset('bulk_logo', 25, 25, 40);
  const urgentExpress = makeAsset('urgent_logo', 15, 15, 1, {
    isPriority: true,
    priorityOrder: 1,
  });

  const result = runAutoNesting(
    [bulkRepeat, urgentExpress],
    { ...TEST_ROLL, compactRepeatMode: true },
    [],
    [],
    true,
    {}
  );

  assert.equal(result.unplacedCount, 0);
  const expressItem = result.placedItems.find((it) => it.assetId === 'urgent_logo');
  assert.ok(expressItem, 'Express item must be placed');
  assert.equal(
    expressItem.sheetIndex,
    0,
    'Express item must be placed on Panel 1 ahead of non-Express repeat master panel'
  );
  assert.equal(expressItem.yCm, TEST_ROLL.marginCm);
  assert.equal(
    result.panelRepeatCounts[expressItem.sheetIndex] ?? 1,
    1,
    'Express panel must print 1x without being duplicated by the bulk repeat count'
  );
});
