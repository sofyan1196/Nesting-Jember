import test from 'node:test';
import assert from 'node:assert/strict';
import type { PlacedItem, RollConfig } from '../types/dtf';
import {
  getFullUnlockedSheetIndices,
  getUnlockedNonEmptySheetIndices,
  resolveInitialExportSelection,
  summarizePanelsForExport,
} from './exportSelection';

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
  packingMode: 'pro_nest',
  pricePerMeterIdr: 35000,
};

function makeItem(
  sheetIndex: number,
  yCm: number,
  heightCm: number,
  idSuffix: string = 'a'
): PlacedItem {
  return {
    id: `item_${sheetIndex}_${idSuffix}`,
    assetId: 'asset_1',
    sheetIndex,
    xCm: 1,
    yCm,
    widthCm: 20,
    heightCm,
    rotationDeg: 0,
  };
}

test('flags unlocked <75% fixed panel as partial while keeping >=75% and repeat panels full', () => {
  const placedItems: PlacedItem[] = [
    makeItem(0, 1, 95, 'full1'), // 95 + 1 + 2.4 = 98.4 cm (>= 75 cm) -> full
    makeItem(1, 1, 20, 'rep1'), // repeatCount=4 -> always full
    makeItem(2, 1, 25, 'part1'), // 25 + 1 + 2.4 = 28.4 cm (< 75 cm) -> partial
  ];

  const summaries = summarizePanelsForExport({
    placedItems,
    roll: BASE_ROLL,
    sheetCount: 3,
    activeSheetHeightCm: 100,
    includeColorBar: true,
    lockedSheetIndices: [],
    panelRepeatCounts: { 1: 4 },
  });

  assert.equal(summaries[0].isPartial, false);
  assert.equal(summaries[1].isPartial, false);
  assert.equal(summaries[2].isPartial, true);
  assert.deepEqual(getFullUnlockedSheetIndices(summaries), [0, 1]);
  assert.deepEqual(getUnlockedNonEmptySheetIndices(summaries), [0, 1, 2]);
});

test('never flags partial panels when fitToObjects or autoExtendLength is enabled', () => {
  const placedItems: PlacedItem[] = [makeItem(0, 1, 25, 'p0'), makeItem(1, 1, 25, 'p1')];

  const fitSummaries = summarizePanelsForExport({
    placedItems,
    roll: { ...BASE_ROLL, fitToObjects: true },
    sheetCount: 2,
    activeSheetHeightCm: 30,
    includeColorBar: true,
    lockedSheetIndices: [],
  });
  assert.equal(fitSummaries.some((s) => s.isPartial), false);

  const extendSummaries = summarizePanelsForExport({
    placedItems,
    roll: { ...BASE_ROLL, autoExtendLength: true },
    sheetCount: 2,
    activeSheetHeightCm: 100,
    includeColorBar: true,
    lockedSheetIndices: [],
  });
  assert.equal(extendSummaries.some((s) => s.isPartial), false);
});

test('resolveInitialExportSelection selects full_unlocked, unlocked, all, and single sheet accurately', () => {
  const placedItems: PlacedItem[] = [
    makeItem(0, 1, 92, 's0'),
    makeItem(1, 1, 90, 's1'),
    makeItem(2, 1, 30, 's2'),
  ];

  const summaries = summarizePanelsForExport({
    placedItems,
    roll: BASE_ROLL,
    sheetCount: 3,
    activeSheetHeightCm: 100,
    includeColorBar: true,
    lockedSheetIndices: [0],
  });

  assert.deepEqual(
    resolveInitialExportSelection({ summaries, initialTarget: 'full_unlocked' }),
    [1]
  );
  assert.deepEqual(
    resolveInitialExportSelection({ summaries, initialTarget: 'unlocked' }),
    [1, 2]
  );
  assert.deepEqual(
    resolveInitialExportSelection({ summaries, initialTarget: 'all' }),
    [0, 1, 2]
  );
  assert.deepEqual(
    resolveInitialExportSelection({ summaries, initialTarget: 2 }),
    [2]
  );
});

test('resolveInitialExportSelection falls back cleanly when only partial unlocked panels exist', () => {
  const placedItems: PlacedItem[] = [
    makeItem(0, 1, 92, 'lockedFull'),
    makeItem(1, 1, 22, 'onlyPartial'),
  ];

  const summaries = summarizePanelsForExport({
    placedItems,
    roll: BASE_ROLL,
    sheetCount: 2,
    activeSheetHeightCm: 100,
    includeColorBar: true,
    lockedSheetIndices: [0],
  });

  assert.deepEqual(
    resolveInitialExportSelection({ summaries, initialTarget: 'full_unlocked' }),
    [1]
  );
});

test('summarizePanelsForExport respects per-panel overrides and skips partial flag on custom-fitted panels', () => {
  const placedItems: PlacedItem[] = [
    makeItem(0, 1, 90, 'locked0'),
    makeItem(1, 1, 25, 'fitted1'),
  ];

  const summaries = summarizePanelsForExport({
    placedItems,
    roll: BASE_ROLL,
    sheetCount: 2,
    activeSheetHeightCm: 100,
    includeColorBar: true,
    lockedSheetIndices: [0],
    panelDimensionsCm: {
      0: { widthCm: 57, lengthCm: 100 },
      1: { widthCm: 57, lengthCm: 28.4 },
    },
  });

  assert.equal(summaries[0].panelWidthCm, 57);
  assert.equal(summaries[0].panelHeightCm, 100);
  assert.equal(summaries[1].panelWidthCm, 57);
  assert.equal(summaries[1].panelHeightCm, 28.4);
  assert.equal(summaries[1].isPartial, false);
});

