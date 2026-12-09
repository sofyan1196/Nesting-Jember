import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem, RollConfig } from '../types/dtf';
import { reconcileIncrementalNesting, runAutoNesting } from './nestingEngine';
import { getSheetRepeatCount } from './repeatPlanner';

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

function summarizeFulfilled(
  placedItems: PlacedItem[],
  repeatCounts: Record<number, number>
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const it of placedItems) {
    const rep = getSheetRepeatCount(repeatCounts, it.sheetIndex);
    counts.set(it.assetId, (counts.get(it.assetId) || 0) + rep);
  }
  return counts;
}

function assertNoOverlapOnSheet(items: PlacedItem[], tol = 0.02): void {
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (a.sheetIndex !== b.sheetIndex) continue;
      const overlapX = a.xCm < b.xCm + b.widthCm - tol && a.xCm + a.widthCm > b.xCm + tol;
      const overlapY = a.yCm < b.yCm + b.heightCm - tol && a.yCm + a.heightCm > b.yCm + tol;
      assert.equal(
        overlapX && overlapY,
        false,
        `Items ${a.id} and ${b.id} overlap on sheet ${a.sheetIndex}`
      );
    }
  }
}

test('200 large + 200 small designs pack small design directly into unused holes of repeat Panel 1 (divisible 25x case)', () => {
  // Large 20x24 fits 8/panel on 55x98 usable roll, leaving a 14.5x98 cm vertical strip empty.
  // Small 6x6 (qty 200) needs 8 copies/panel across 25 repeats and fits inside that empty strip!
  const large = makeAsset('large_200', 20, 24, 200);
  const small = makeAsset('small_200', 6, 6, 200);

  const result = runAutoNesting([large, small], BASE_ROLL, [], [], false, {});

  assert.equal(result.unplacedCount, 0);
  assertNoOverlapOnSheet(result.placedItems);

  const fulfilled = summarizeFulfilled(result.placedItems, result.panelRepeatCounts);
  assert.equal(fulfilled.get('large_200'), 200);
  assert.equal(fulfilled.get('small_200'), 200);

  // Should collapse BOTH 200-qty orders into a SINGLE Panel 1 x 25 with zero extra panel!
  const sheets = new Set(result.placedItems.map((it) => it.sheetIndex));
  assert.equal(sheets.size, 1);
  assert.equal(result.panelRepeatCounts[0], 25);
  assert.equal(
    result.placedItems.filter((it) => it.assetId === 'large_200').length,
    8
  );
  assert.equal(
    result.placedItems.filter((it) => it.assetId === 'small_200').length,
    8
  );
});

test('200 large + 200 small designs with non-divisible remainder co-pack holes on repeat panel and share remainder cleanly', () => {
  // Large 25x25 fits 6/panel (2x3 = 50.5x76 -> 22 cm bottom + 4.5 cm side gaps), 33x repeat + 2 remainder.
  // Small 8x8 (qty 200) puts 6 copies/panel (198 pcs) inside Panel 1's holes, leaving only 2 large + 2 small on Panel 2!
  const large = makeAsset('large_25', 25, 25, 200);
  const small = makeAsset('small_8', 8, 8, 200);

  const result = runAutoNesting([large, small], BASE_ROLL, [], [], true, {});

  assert.equal(result.unplacedCount, 0);
  assertNoOverlapOnSheet(result.placedItems);

  const fulfilled = summarizeFulfilled(result.placedItems, result.panelRepeatCounts);
  assert.equal(fulfilled.get('large_25'), 200);
  assert.equal(fulfilled.get('small_8'), 200);

  const panel0Small = result.placedItems.filter(
    (it) => it.sheetIndex === 0 && it.assetId === 'small_8'
  );
  assert.equal(panel0Small.length, 6, 'Panel 1 repeat holes must absorb 6 small copies per sheet');
  assert.equal(result.panelRepeatCounts[0], 33);

  const sheetIndices = Array.from(new Set(result.placedItems.map((it) => it.sheetIndex))).sort(
    (a, b) => a - b
  );
  assert.deepEqual(sheetIndices, [0, 1], 'Entire 200+200 job must take only 2 panel templates total');
  assert.equal(
    result.placedItems.filter((it) => it.sheetIndex === 1).length,
    4,
    'Panel 2 holds exact remaining 2 large + 2 small'
  );
});

test('incremental add of small 200-qty design fills existing unlocked repeat Panel 1 holes without separate bloat panels', () => {
  const large = makeAsset('large_main', 20, 24, 200);
  const step1 = runAutoNesting([large], BASE_ROLL, [], [], false, {});
  assert.equal(step1.panelRepeatCounts[0], 25);

  const small = makeAsset('small_label', 5, 5, 200);
  const step2 = reconcileIncrementalNesting(
    [large, small],
    step1.placedItems,
    [],
    BASE_ROLL,
    false,
    step1.panelRepeatCounts
  );

  assert.equal(step2.unplacedCount, 0);
  assertNoOverlapOnSheet(step2.placedItems);
  const fulfilled = summarizeFulfilled(step2.placedItems, step2.panelRepeatCounts);
  assert.equal(fulfilled.get('large_main'), 200);
  assert.equal(fulfilled.get('small_label'), 200);

  const sheets = new Set(step2.placedItems.map((it) => it.sheetIndex));
  assert.equal(sheets.size, 1);
  assert.equal(step2.panelRepeatCounts[0], 25);
});

test('co-packing respects contour packing mode when filling holes of a repeated master panel', () => {
  const prevDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => null,
    }),
  };

  try {
    const large = makeAsset('contour_big', 20, 24, 200, { hasTransparency: false });
    const small = makeAsset('contour_small', 6, 6, 200, { hasTransparency: false });
    const contourRoll: RollConfig = { ...BASE_ROLL, packingMode: 'contour' };

    const result = runAutoNesting([large, small], contourRoll, [], [], false, {});
    assert.equal(result.unplacedCount, 0);
    assertNoOverlapOnSheet(result.placedItems, 0.2);

    const fulfilled = summarizeFulfilled(result.placedItems, result.panelRepeatCounts);
    assert.equal(fulfilled.get('contour_big'), 200);
    assert.equal(fulfilled.get('contour_small'), 200);

    const sheets = new Set(result.placedItems.map((it) => it.sheetIndex));
    assert.equal(sheets.size, 1, 'Contour mode must absorb all 200 small items into Panel 1 holes');
    assert.equal(result.panelRepeatCounts[0], 25);
  } finally {
    (globalThis as { document?: unknown }).document = prevDocument;
  }
});

test('never over-prints small item whose remaining qty is smaller than master repeat count', () => {
  const large = makeAsset('big_100', 25, 25, 100); // 6/panel -> 16x (96), rem 4
  const tinyOrder = makeAsset('tiny_5', 5, 5, 5); // 5 < 16 repeats -> cannot go on 16x panel!

  const result = runAutoNesting([large, tinyOrder], BASE_ROLL, [], [], false, {});
  assert.equal(result.unplacedCount, 0);
  const fulfilled = summarizeFulfilled(result.placedItems, result.panelRepeatCounts);
  assert.equal(fulfilled.get('big_100'), 100);
  assert.equal(fulfilled.get('tiny_5'), 5, 'Exact quantity 5 must never be overprinted by 16x');
});

test('fitToObjects repeat master only co-packs into side holes within master height so panel height stays minimal', () => {
  const fitRoll: RollConfig = { ...BASE_ROLL, fitToObjects: true };
  // Large 24x30 fits 2x3=6/panel -> occupies 48.5 cm wide x 91 cm tall (leaves 6.5x91 cm right side hole, NO extra bottom needed).
  // Wait: pick 24x20 -> 2x4=8/panel -> height = 81.5 cm, side strip = 6.5 x 81.5 cm!
  const large = makeAsset('fit_big', 24, 20, 200); // 8/panel -> 25x, height ~ 83.5 cm
  const small = makeAsset('fit_small', 5, 5, 200); // 8/panel fits in 6.5x81.5 cm right strip!

  const solo = runAutoNesting([large], fitRoll, [], [], false, {});
  const combo = runAutoNesting([large, small], fitRoll, [], [], false, {});

  assert.equal(combo.unplacedCount, 0);
  const fulfilled = summarizeFulfilled(combo.placedItems, combo.panelRepeatCounts);
  assert.equal(fulfilled.get('fit_big'), 200);
  assert.equal(fulfilled.get('fit_small'), 200);
  assert.ok(
    combo.effectiveSheetLengthCm <= solo.effectiveSheetLengthCm + 0.2,
    `Expected fitToObjects height ${combo.effectiveSheetLengthCm} <= solo ${solo.effectiveSheetLengthCm}`
  );
});

function countTotalPrintSheets(placedItems: PlacedItem[], repeatCounts: Record<number, number>): number {
  const sheets = new Set(placedItems.map((it) => it.sheetIndex));
  let total = 0;
  for (const s of sheets) {
    total += getSheetRepeatCount(repeatCounts, s);
  }
  return total;
}

test('A3 3pcs/meter x 9 (3m) + Logo x 10 peels 1 meter for 3 A3 + 10 Logo leaving 2x A3 (3 meters total)', () => {
  // 28x34 A3 fits 3 pcs per 57x100 cm meter (with empty side pocket ~26x50 cm).
  // Qty 9 = 3 meters. Adding Logo 6x6 (qty 10) should take 1 meter (3 A3 + 10 Logo) and leave 2x (3 A3).
  const a3 = makeAsset('a3_order', 28, 34, 9);
  const logo = makeAsset('logo_10', 6, 6, 10);

  const res = runAutoNesting([a3, logo], BASE_ROLL, [], [], false, {});

  assert.equal(res.unplacedCount, 0);
  assertNoOverlapOnSheet(res.placedItems);

  const fulfilled = summarizeFulfilled(res.placedItems, res.panelRepeatCounts);
  assert.equal(fulfilled.get('a3_order'), 9);
  assert.equal(fulfilled.get('logo_10'), 10);

  // Total physical print sheets must be 3 (NOT 4!)
  assert.equal(countTotalPrintSheets(res.placedItems, res.panelRepeatCounts), 3);

  const sheets = Array.from(new Set(res.placedItems.map((it) => it.sheetIndex))).sort((a, b) => a - b);
  assert.equal(sheets.length, 2, 'Must consolidate into 2 templates: 1 pure 2x A3 + 1 mixed (3 A3 + 10 Logo)');

  const hasPure2x = sheets.some((s) => {
    const rep = getSheetRepeatCount(res.panelRepeatCounts, s);
    const items = res.placedItems.filter((it) => it.sheetIndex === s);
    return rep === 2 && items.length === 3 && items.every((it) => it.assetId === 'a3_order');
  });
  const hasMixed1x = sheets.some((s) => {
    const rep = getSheetRepeatCount(res.panelRepeatCounts, s);
    const items = res.placedItems.filter((it) => it.sheetIndex === s);
    const a3Cnt = items.filter((it) => it.assetId === 'a3_order').length;
    const logoCnt = items.filter((it) => it.assetId === 'logo_10').length;
    return rep === 1 && a3Cnt === 3 && logoCnt === 10;
  });

  assert.equal(hasPure2x, true, 'Remaining 2 meters must stay as clean 2x master of 3 A3');
  assert.equal(hasMixed1x, true, '1 meter must hold 3 A3 + all 10 Logos');
});

test('incremental additional small orders continue peeling remaining 2x A3 meters until all 3 meters are filled without extra roll', () => {
  const a3 = makeAsset('a3_main', 28, 34, 9);
  const step1 = runAutoNesting([a3], BASE_ROLL, [], [], false, {});
  assert.equal(countTotalPrintSheets(step1.placedItems, step1.panelRepeatCounts), 3);
  assert.equal(step1.panelRepeatCounts[0], 3);

  // Add first small order: Logo x10 (fits in 1st peeled meter holes alongside 3 A3)
  const logo1 = makeAsset('logo_batch1', 6, 6, 10);
  const step2 = reconcileIncrementalNesting(
    [a3, logo1],
    step1.placedItems,
    [],
    BASE_ROLL,
    false,
    step1.panelRepeatCounts
  );
  assert.equal(step2.unplacedCount, 0);
  assertNoOverlapOnSheet(step2.placedItems);
  assert.equal(countTotalPrintSheets(step2.placedItems, step2.panelRepeatCounts), 3);
  assert.equal(summarizeFulfilled(step2.placedItems, step2.panelRepeatCounts).get('a3_main'), 9);
  assert.equal(summarizeFulfilled(step2.placedItems, step2.panelRepeatCounts).get('logo_batch1'), 10);

  // Add second small order: Tag 8x8 x10 (fills holes in the remaining A3 meters!)
  const tag2 = makeAsset('tag_batch2', 8, 8, 10);
  const step3 = reconcileIncrementalNesting(
    [a3, logo1, tag2],
    step2.placedItems,
    [],
    BASE_ROLL,
    false,
    step2.panelRepeatCounts
  );
  assert.equal(step3.unplacedCount, 0);
  assertNoOverlapOnSheet(step3.placedItems);
  assert.equal(
    countTotalPrintSheets(step3.placedItems, step3.panelRepeatCounts),
    3,
    'Second small order must peel/fill remaining A3 holes and still use only 3 meters total'
  );
  const f3 = summarizeFulfilled(step3.placedItems, step3.panelRepeatCounts);
  assert.equal(f3.get('a3_main'), 9);
  assert.equal(f3.get('logo_batch1'), 10);
  assert.equal(f3.get('tag_batch2'), 10);
});

test('non-Express small order keeps pure repeat Panel 1 first, while toggling Express shifts mixed sheet to Panel 1', () => {
  const a3 = makeAsset('a3_base', 28, 34, 9);
  const logoRegular = makeAsset('logo_small', 9.5, 9.5, 10);

  const regularRes = runAutoNesting([a3, logoRegular], BASE_ROLL, [], [], false, {});
  assert.equal(regularRes.unplacedCount, 0);
  assert.equal(countTotalPrintSheets(regularRes.placedItems, regularRes.panelRepeatCounts), 3);
  assert.equal(
    getSheetRepeatCount(regularRes.panelRepeatCounts, 0),
    2,
    'Without Express, Panel 1 should remain the pure 2x repeat master'
  );
  assert.equal(
    regularRes.placedItems.filter((it) => it.sheetIndex === 1 && it.assetId === 'logo_small').length,
    10,
    'Without Express, mixed batch sits on Panel 2'
  );

  const logoExpress = makeAsset('logo_small', 9.5, 9.5, 10, {
    isPriority: true,
    priorityOrder: 1,
  });
  const expressRes = runAutoNesting([a3, logoExpress], BASE_ROLL, [], [], true, {});
  assert.equal(expressRes.unplacedCount, 0);
  assert.equal(countTotalPrintSheets(expressRes.placedItems, expressRes.panelRepeatCounts), 3);
  assert.equal(
    getSheetRepeatCount(expressRes.panelRepeatCounts, 0),
    1,
    'With Express active, peeled mixed panel automatically becomes Panel 1 (1x)'
  );
  assert.equal(
    expressRes.placedItems.filter((it) => it.sheetIndex === 0 && it.assetId === 'logo_small').length,
    10,
    'All 10 Express logos move into Panel 1 alongside 3 A3s'
  );
  assert.equal(
    getSheetRepeatCount(expressRes.panelRepeatCounts, 1),
    2,
    'Remaining 2x A3 repeat shifts cleanly to Panel 2'
  );
});

test('adding 12 new small orders onto leftover non-repeat Panel 1 preserves existing item coordinates and packs only into free holes', () => {
  const existingAsset = makeAsset('yesterday_leftover', 28, 34, 2);
  const pinnedItems: PlacedItem[] = [
    {
      id: 'pinned_1',
      assetId: 'yesterday_leftover',
      sheetIndex: 0,
      xCm: 1.5,
      yCm: 2.0,
      widthCm: 28,
      heightCm: 34,
      rotationDeg: 0,
    },
    {
      id: 'pinned_2',
      assetId: 'yesterday_leftover',
      sheetIndex: 0,
      xCm: 1.5,
      yCm: 37.5,
      widthCm: 28,
      heightCm: 34,
      rotationDeg: 0,
    },
  ];

  // Next-day addition of 12 logos (needed >= 8): must NOT trigger repeat-repack that shifts pinned items!
  const newLogos = makeAsset('today_logos', 6, 6, 12);
  const res = reconcileIncrementalNesting(
    [existingAsset, newLogos],
    pinnedItems,
    [],
    BASE_ROLL,
    true,
    {}
  );

  assert.equal(res.unplacedCount, 0);
  assertNoOverlapOnSheet(res.placedItems);

  const kept1 = res.placedItems.find((it) => it.id === 'pinned_1');
  const kept2 = res.placedItems.find((it) => it.id === 'pinned_2');
  assert.ok(kept1 && kept2);
  assert.equal(kept1.sheetIndex, 0);
  assert.equal(kept1.xCm, 1.5);
  assert.equal(kept1.yCm, 2.0);
  assert.equal(kept2.sheetIndex, 0);
  assert.equal(kept2.xCm, 1.5);
  assert.equal(kept2.yCm, 37.5);

  const addedLogos = res.placedItems.filter((it) => it.assetId === 'today_logos');
  assert.equal(addedLogos.length, 12);
  assert.ok(
    addedLogos.every((it) => it.sheetIndex === 0),
    'All 12 small logos should pack into the leftover 25cm side/bottom holes of Panel 1'
  );
});



