import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem, RollConfig } from '../types/dtf';
import { compareAssetPriority, runAutoNesting, smartFillRemainingSpace } from './nestingEngine';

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

test('compactRepeatMode consolidates Express item onto Panel 1 bottom exit edge ahead of regular repeat master', () => {
  // 40 pieces of 25x25 cm regular repeat master (6/panel -> 6x + 4 rem) + 1 piece of 15x15 cm Express urgent order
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
    'Panel containing Express item must automatically reorder to Panel 1 (sheetIndex 0)'
  );
  assert.equal(
    result.panelRepeatCounts[expressItem.sheetIndex] ?? 1,
    1,
    'Panel 1 with Express item must print 1x without overprinting urgent_logo'
  );
  const bulkOnPanel0 = result.placedItems.filter(
    (it) => it.sheetIndex === 0 && it.assetId === 'bulk_logo'
  );
  assert.equal(bulkOnPanel0.length, 4, 'Panel 1 efficiently shares space with the 4 bulk remainder items');
  const panel0MaxBottom = Math.max(
    ...result.placedItems.filter((it) => it.sheetIndex === 0).map((it) => it.yCm + it.heightCm)
  );
  assert.ok(
    expressItem.yCm + expressItem.heightCm >= panel0MaxBottom - 0.01,
    'Express item must sit flush on the bottom exit edge of Panel 1 so it feeds out first'
  );
  assert.equal(
    result.panelRepeatCounts[1],
    6,
    'Pure 6x bulk repeat shifts cleanly to Panel 2'
  );
});

test('Express small items peel 1m from Regular A3 repeat, claim Panel 1 holes ahead of Regular small items, and save meters', () => {
  const regA3 = makeAsset('reg_a3', 28, 34, 9); // 3/meter -> 3 meters base
  const expLogo = makeAsset('exp_logo', 9.5, 9.5, 6, {
    isPriority: true,
    priorityOrder: 1,
  });
  // Too many small regular items to share all holes cleanly in 1 sheet: Express must take Panel 1 holes first
  const regTag = makeAsset('reg_tag', 8, 8, 12);

  const result = runAutoNesting(
    [regA3, expLogo, regTag],
    { ...TEST_ROLL, compactRepeatMode: true },
    [],
    [],
    false,
    {}
  );

  assert.equal(result.unplacedCount, 0);
  const sheets = Array.from(new Set(result.placedItems.map((it) => it.sheetIndex))).sort(
    (a, b) => a - b
  );
  let totalMeters = 0;
  for (const s of sheets) {
    totalMeters += result.panelRepeatCounts[s] ?? 1;
  }
  assert.equal(totalMeters, 3, 'Entire job must consolidate into 3 meters total with zero extra roll waste');

  const panel0Items = result.placedItems.filter((it) => it.sheetIndex === 0);
  const expOnPanel0 = panel0Items.filter((it) => it.assetId === 'exp_logo');
  const expRep0 = result.panelRepeatCounts[0] ?? 1;
  assert.equal(
    expOnPanel0.length * expRep0,
    6,
    'All 6 Express logos must sit on Panel 1 ahead of non-Express repeat panels'
  );
  const panel0RegBottom = Math.max(
    ...panel0Items.filter((it) => it.assetId === 'reg_a3').map((it) => it.yCm + it.heightCm)
  );
  assert.ok(
    expOnPanel0.some((it) => it.yCm >= panel0RegBottom - 0.01) ||
      Math.max(...expOnPanel0.map((it) => it.yCm + it.heightCm)) >= panel0RegBottom - 0.01,
    'Express logos must orient toward bottom exit edge of Panel 1'
  );
});

test('smartFillRemainingSpace prefers Express design first when no asset is manually selected', () => {
  const regSmall = makeAsset('reg_tiny', 4, 4, 1);
  const expSmall = makeAsset('exp_badge', 7, 7, 1, {
    isPriority: true,
    priorityOrder: 1,
  });
  const large = makeAsset('big', 40, 60, 1);
  const existing = [makeItem(0, 1, 1, 40, 60, 'big', 'b0')];

  const filled = smartFillRemainingSpace(
    existing,
    [regSmall, expSmall, large],
    TEST_ROLL,
    0,
    100,
    null,
    false
  );

  const added = filled.slice(existing.length);
  assert.ok(added.length > 0, 'Smart fill should add items into free pockets');
  assert.ok(
    added.every((it) => it.assetId === 'exp_badge'),
    'Smart fill default candidate must prioritize Express item ahead of smaller regular item'
  );
});

