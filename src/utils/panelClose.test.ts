import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem } from '../types/dtf';
import {
  closeLockedPanelsAndReindex,
  closePanelAndReindex,
  closePanelsAndReindex,
  resolveCarryoverSuggestedName,
  rolloverProjectContextToToday,
  shouldKeepSessionTargetOnOpen,
  shouldPromptLocationOnQuickSave,
} from './panelClose';
import {
  buildExportFilename,
  getLocalExportDateFolder,
  resolveHotFolderExportSubdir,
} from './exportPipeline';
import { sanitizeHotFolderSubdir } from './hotFolderBridge';
import {
  getDateKeyFromTimestamp,
  resolveRestoredWorkspaceProjectContext,
} from './workspaceStorage';

function makeAsset(id: string, quantity: number): DesignAsset {
  return {
    id,
    name: `${id}.png`,
    sourceFormat: 'png',
    pixelWidth: 1000,
    pixelHeight: 1000,
    sourceDpi: 300,
    widthCm: 10,
    heightCm: 10,
    lockAspect: true,
    quantity,
    previewUrl: '',
    canvas: {} as HTMLCanvasElement,
    hasTransparency: true,
  };
}

function makeItem(id: string, assetId: string, sheetIndex: number): PlacedItem {
  return {
    id,
    assetId,
    sheetIndex,
    xCm: 1,
    yCm: 1,
    widthCm: 10,
    heightCm: 10,
    rotationDeg: 0,
  };
}

test('closing Panel 1 (sheetIndex 0) shifts Panel 2 to Panel 1 so export automatically targets DTF1', () => {
  const assets = [makeAsset('today_done', 200), makeAsset('tomorrow_order', 5)];
  const placedItems = [
    makeItem('p0_a', 'today_done', 0),
    makeItem('p0_b', 'today_done', 0),
    makeItem('p1_a', 'tomorrow_order', 1),
    makeItem('p2_a', 'tomorrow_order', 2),
  ];

  const closed = closePanelAndReindex({
    targetSheetIndex: 0,
    assets,
    placedItems,
    lockedSheetIndices: [0, 2],
    panelRepeatCounts: { 0: 100, 2: 3 },
    panelDimensionsCm: {
      0: { widthCm: 57, lengthCm: 100 },
      1: { widthCm: 57, lengthCm: 45 },
      2: { widthCm: 57, lengthCm: 80 },
    },
    activeSheetIndex: 0,
    selectedItemId: 'p0_a',
    selectedAssetId: 'today_done',
  });

  assert.equal(closed.removedItemCount, 2);
  assert.equal(closed.removedPieceCount, 200);
  assert.deepEqual(
    closed.assets.map((a) => ({ id: a.id, qty: a.quantity })),
    [{ id: 'tomorrow_order', qty: 5 }]
  );
  assert.deepEqual(
    closed.placedItems.map((it) => ({ id: it.id, sheetIndex: it.sheetIndex })),
    [
      { id: 'p1_a', sheetIndex: 0 },
      { id: 'p2_a', sheetIndex: 1 },
    ]
  );
  assert.deepEqual(closed.lockedSheetIndices, [1]);
  assert.deepEqual(closed.panelRepeatCounts, { 1: 3 });
  assert.deepEqual(closed.panelDimensionsCm, {
    0: { widthCm: 57, lengthCm: 45 },
    1: { widthCm: 57, lengthCm: 80 },
  });
  assert.equal(closed.activeSheetIndex, 0);
  assert.equal(closed.selectedItemId, null);
  assert.equal(closed.selectedAssetId, 'tomorrow_order');

  assert.equal(
    buildExportFilename({
      sheetIndex: closed.activeSheetIndex,
      filePrefix: 'DTF',
      repeatCount: 1,
      format: 'tiff_cmyk_w1',
    }),
    'DTF1.tiff'
  );
});

test('closing the only remaining panel resets cleanly to empty Panel 1 for next-day DTF1', () => {
  const closed = closePanelAndReindex({
    targetSheetIndex: 0,
    assets: [makeAsset('logo', 20)],
    placedItems: [makeItem('i1', 'logo', 0), makeItem('i2', 'logo', 0)],
    lockedSheetIndices: [0],
    panelRepeatCounts: { 0: 10 },
    panelDimensionsCm: { 0: { widthCm: 57, lengthCm: 100 } },
    activeSheetIndex: 0,
    selectedItemId: 'i1',
    selectedAssetId: 'logo',
  });

  assert.equal(closed.assets.length, 0);
  assert.equal(closed.placedItems.length, 0);
  assert.deepEqual(closed.lockedSheetIndices, []);
  assert.deepEqual(closed.panelRepeatCounts, {});
  assert.deepEqual(closed.panelDimensionsCm, {});
  assert.equal(closed.activeSheetIndex, 0);
  assert.equal(closed.remainingSheetCount, 1);
  assert.equal(
    buildExportFilename({
      sheetIndex: 0,
      filePrefix: 'DTF',
      repeatCount: 1,
      format: 'tiff_cmyk_w1',
    }),
    'DTF1.tiff'
  );
});

test('closing Panel 1 subtracts partial printed qty when asset still has remaining items on Panel 2', () => {
  const closed = closePanelAndReindex({
    targetSheetIndex: 0,
    assets: [makeAsset('shared', 15)],
    placedItems: [
      makeItem('p0_1', 'shared', 0),
      makeItem('p0_2', 'shared', 0),
      makeItem('p1_1', 'shared', 1),
    ],
    lockedSheetIndices: [],
    panelRepeatCounts: { 0: 5 }, // 2 * 5 = 10 pcs on Panel 1, leaving 5 pcs on Panel 2
    panelDimensionsCm: {},
    activeSheetIndex: 1,
    selectedItemId: 'p1_1',
    selectedAssetId: 'shared',
  });

  assert.equal(closed.assets.length, 1);
  assert.equal(closed.assets[0].quantity, 5);
  assert.equal(closed.placedItems[0].sheetIndex, 0);
  assert.equal(closed.activeSheetIndex, 0);
  assert.equal(closed.selectedItemId, 'p1_1');
});

test('closeLockedPanelsAndReindex closes Panels 1..9 at once and promotes leftover Panel 10 to Panel 1 (DTF1) with intact coordinates', () => {
  const assets = [
    makeAsset('order_hari_ini', 18),
    makeAsset('order_sisa_besok', 4),
  ];

  const placedItems: PlacedItem[] = [];
  for (let s = 0; s < 9; s++) {
    placedItems.push(makeItem(`p${s}_1`, 'order_hari_ini', s));
    placedItems.push(makeItem(`p${s}_2`, 'order_hari_ini', s));
  }
  placedItems.push({
    id: 'p9_keep_a',
    assetId: 'order_sisa_besok',
    sheetIndex: 9,
    xCm: 3.5,
    yCm: 12.25,
    widthCm: 14,
    heightCm: 20,
    rotationDeg: 90,
  });
  placedItems.push({
    id: 'p9_keep_b',
    assetId: 'order_sisa_besok',
    sheetIndex: 9,
    xCm: 22.75,
    yCm: 14,
    widthCm: 10,
    heightCm: 10,
    rotationDeg: 0,
  });

  const closed = closeLockedPanelsAndReindex({
    assets,
    placedItems,
    lockedSheetIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    panelRepeatCounts: { 0: 2 }, // Note: total order_hari_ini = 18 items, Panel 0 has 2 items * 2 repeat = 4 -> test excess subtraction clamps cleanly
    panelDimensionsCm: {
      0: { widthCm: 57, lengthCm: 100 },
      9: { widthCm: 57, lengthCm: 65 },
    },
    activeSheetIndex: 8,
    selectedItemId: 'p8_1',
    selectedAssetId: 'order_hari_ini',
  });

  assert.equal(closed.closedPanelCount, 9);
  assert.equal(closed.removedItemCount, 18);
  assert.equal(closed.removedPieceCount, 20);
  assert.deepEqual(closed.lockedSheetIndices, []);
  assert.deepEqual(closed.assets.map((a) => a.id), ['order_sisa_besok']);
  assert.equal(closed.assets[0].quantity, 4);
  assert.equal(closed.placedItems.length, 2);
  assert.deepEqual(
    closed.placedItems.map((it) => ({
      id: it.id,
      sheetIndex: it.sheetIndex,
      xCm: it.xCm,
      yCm: it.yCm,
      rotationDeg: it.rotationDeg,
    })),
    [
      { id: 'p9_keep_a', sheetIndex: 0, xCm: 3.5, yCm: 12.25, rotationDeg: 90 },
      { id: 'p9_keep_b', sheetIndex: 0, xCm: 22.75, yCm: 14, rotationDeg: 0 },
    ]
  );
  assert.deepEqual(closed.panelDimensionsCm, {
    0: { widthCm: 57, lengthCm: 65 },
  });
  assert.equal(closed.activeSheetIndex, 0);
  assert.equal(closed.selectedItemId, null);
  assert.equal(closed.selectedAssetId, 'order_sisa_besok');
  assert.equal(
    buildExportFilename({
      sheetIndex: closed.activeSheetIndex,
      filePrefix: 'DTF',
      repeatCount: 1,
      format: 'tiff_cmyk_w1',
    }),
    'DTF1.tiff'
  );
});

test('closePanelsAndReindex handles non-contiguous locked panels and no-op empty target list safely', () => {
  const baseAssets = [makeAsset('a', 2), makeAsset('b', 1)];
  const basePlaced = [
    makeItem('s0', 'a', 0),
    makeItem('s1', 'b', 1),
    makeItem('s2', 'a', 2),
  ];

  const noop = closePanelsAndReindex({
    targetSheetIndices: [],
    assets: baseAssets,
    placedItems: basePlaced,
    lockedSheetIndices: [],
    panelRepeatCounts: {},
    panelDimensionsCm: {},
    activeSheetIndex: 1,
    selectedItemId: 's1',
    selectedAssetId: 'b',
  });
  assert.equal(noop.closedPanelCount, 0);
  assert.equal(noop.placedItems.length, 3);
  assert.equal(noop.activeSheetIndex, 1);

  const closedNonContig = closeLockedPanelsAndReindex({
    assets: baseAssets,
    placedItems: basePlaced,
    lockedSheetIndices: [0, 2],
    panelRepeatCounts: {},
    panelDimensionsCm: { 1: { widthCm: 57, lengthCm: 70 } },
    activeSheetIndex: 2,
    selectedItemId: 's2',
    selectedAssetId: 'a',
  });
  assert.equal(closedNonContig.closedPanelCount, 2);
  assert.deepEqual(closedNonContig.assets.map((x) => x.id), ['b']);
  assert.equal(closedNonContig.placedItems.length, 1);
  assert.equal(closedNonContig.placedItems[0].sheetIndex, 0);
  assert.equal(closedNonContig.activeSheetIndex, 0);
  assert.deepEqual(closedNonContig.panelDimensionsCm, {
    0: { widthCm: 57, lengthCm: 70 },
  });
});

test('daily export date folder formats local YYYY-MM-DD and guards traversal characters', () => {
  const sampleDate = new Date(2026, 11, 9, 8, 30, 0);
  assert.equal(getLocalExportDateFolder(sampleDate), '2026-12-09');
  assert.equal(resolveHotFolderExportSubdir(true, sampleDate), '2026-12-09');
  assert.equal(resolveHotFolderExportSubdir(undefined, sampleDate), '2026-12-09');
  assert.equal(resolveHotFolderExportSubdir(false, sampleDate), undefined);
  assert.equal(sanitizeHotFolderSubdir('2026-12-09'), '2026-12-09');
  assert.equal(sanitizeHotFolderSubdir('..'), undefined);
  assert.equal(sanitizeHotFolderSubdir('   '), undefined);
});

test('rolloverProjectContextToToday detaches previous-day project ID, prompts save location when assets remain, and keeps empty roll quiet', () => {
  const autoDated = rolloverProjectContextToToday({
    projectId: 'proj_2026_12_08',
    projectName: 'Order DTF 2026-12-08',
    projectDate: '2026-12-08',
    todayDateKey: '2026-12-09',
    hasRemainingAssets: true,
  });
  assert.equal(autoDated.projectId, null);
  assert.equal(autoDated.projectDate, '2026-12-09');
  assert.equal(autoDated.projectName, 'Order DTF 2026-12-09');
  assert.equal(autoDated.rolledOverFromDate, '2026-12-08');
  assert.equal(autoDated.shouldPromptSaveLocation, true);
  assert.equal(autoDated.askSaveLocationEachSave, true);

  const customNamed = rolloverProjectContextToToday({
    projectId: 'proj_toko_a',
    projectName: 'Order Toko A',
    projectDate: '2026-12-08',
    todayDateKey: '2026-12-09',
    hasRemainingAssets: true,
  });
  assert.equal(customNamed.projectId, null);
  assert.equal(customNamed.projectDate, '2026-12-09');
  assert.equal(customNamed.projectName, 'Order Toko A');
  assert.equal(customNamed.shouldPromptSaveLocation, true);
  assert.equal(customNamed.askSaveLocationEachSave, true);

  const emptyAfterClose = rolloverProjectContextToToday({
    projectId: 'proj_2026_12_08',
    projectName: 'Order DTF 2026-12-08',
    projectDate: '2026-12-08',
    todayDateKey: '2026-12-09',
    hasRemainingAssets: false,
  });
  assert.equal(emptyAfterClose.projectId, null);
  assert.equal(emptyAfterClose.rolledOverFromDate, '2026-12-08');
  assert.equal(emptyAfterClose.shouldPromptSaveLocation, false);
  assert.equal(emptyAfterClose.askSaveLocationEachSave, false);

  const sameDay = rolloverProjectContextToToday({
    projectId: 'proj_today',
    projectName: 'Order Toko A',
    projectDate: '2026-12-09',
    todayDateKey: '2026-12-09',
    hasRemainingAssets: true,
  });
  assert.equal(sameDay.projectId, 'proj_today');
  assert.equal(sameDay.rolledOverFromDate, null);
  assert.equal(sameDay.shouldPromptSaveLocation, false);
  assert.equal(sameDay.askSaveLocationEachSave, false);
});

test('resolveCarryoverSuggestedName & resolveRestoredWorkspaceProjectContext handle overnight restarts cleanly', () => {
  assert.equal(resolveCarryoverSuggestedName('', '2026-12-09'), 'Lanjutan 2026-12-09');
  assert.equal(
    resolveCarryoverSuggestedName('  Order Kaos A  ', '2026-12-09'),
    'Order Kaos A'
  );

  const yesterdayTs = new Date(2026, 11, 8, 17, 45, 0).getTime();
  assert.equal(getDateKeyFromTimestamp(yesterdayTs), '2026-12-08');

  const legacyOvernight = resolveRestoredWorkspaceProjectContext({
    savedAt: yesterdayTs,
  });
  assert.equal(legacyOvernight.projectDate, '2026-12-08');
  assert.equal(legacyOvernight.projectId, null);
  assert.equal(legacyOvernight.projectName, '');
  assert.equal(legacyOvernight.askSaveLocationEachSave, false);

  const explicitCarryoverSaved = resolveRestoredWorkspaceProjectContext({
    savedAt: yesterdayTs,
    projectId: 'proj_123',
    projectName: 'Batch Sore',
    projectDate: '2026-12-08',
    askSaveLocationEachSave: true,
  });
  assert.equal(explicitCarryoverSaved.projectId, 'proj_123');
  assert.equal(explicitCarryoverSaved.projectName, 'Batch Sore');
  assert.equal(explicitCarryoverSaved.projectDate, '2026-12-08');
  assert.equal(explicitCarryoverSaved.askSaveLocationEachSave, false);

  const explicitCarryoverUnsaved = resolveRestoredWorkspaceProjectContext({
    savedAt: yesterdayTs,
    projectId: null,
    projectName: 'Batch Sore',
    projectDate: '2026-12-08',
    askSaveLocationEachSave: true,
  });
  assert.equal(explicitCarryoverUnsaved.askSaveLocationEachSave, true);
});

test('shouldPromptLocationOnQuickSave stops prompting once project is saved to an archive or folder', () => {
  assert.equal(
    shouldPromptLocationOnQuickSave({
      askSaveLocationEachSave: true,
      activeProjectId: null,
      hasSessionFolderTarget: false,
    }),
    true
  );
  assert.equal(
    shouldPromptLocationOnQuickSave({
      askSaveLocationEachSave: true,
      activeProjectId: 'prj_saved_1',
      hasSessionFolderTarget: false,
    }),
    false
  );
  assert.equal(
    shouldPromptLocationOnQuickSave({
      askSaveLocationEachSave: true,
      activeProjectId: null,
      hasSessionFolderTarget: true,
    }),
    false
  );
  assert.equal(
    shouldPromptLocationOnQuickSave({
      askSaveLocationEachSave: false,
      activeProjectId: null,
      hasSessionFolderTarget: false,
    }),
    false
  );
});

test('shouldKeepSessionTargetOnOpen attaches direct file target only for today date', () => {
  assert.equal(shouldKeepSessionTargetOnOpen('2026-12-14', '2026-12-14'), true);
  assert.equal(shouldKeepSessionTargetOnOpen('2026-12-13', '2026-12-14'), false);
  assert.equal(shouldKeepSessionTargetOnOpen('', '2026-12-14'), false);
});



