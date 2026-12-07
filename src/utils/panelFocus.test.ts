import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findBestUnlockedSheetIndex,
  getVisiblePanelIndices,
  resolveActiveSheetIndexAfterLock,
} from './panelFocus';

test('findBestUnlockedSheetIndex keeps preferred index when unlocked and shifts forward when locked', () => {
  assert.equal(findBestUnlockedSheetIndex(3, [0], 1), 1);
  assert.equal(findBestUnlockedSheetIndex(3, [0], 0), 1);
  assert.equal(findBestUnlockedSheetIndex(4, [0, 1], 0), 2);
  // Wraps around when trailing panels are locked and earlier panel is open
  assert.equal(findBestUnlockedSheetIndex(3, [1, 2], 2), 0);
  // Falls back safely when all panels are locked
  assert.equal(findBestUnlockedSheetIndex(2, [0, 1], 1), 1);
});

test('resolveActiveSheetIndexAfterLock focuses next unlocked panel after locking active panel', () => {
  assert.equal(
    resolveActiveSheetIndexAfterLock({
      sheetCount: 3,
      lockedSheetIndices: [0],
      currentActiveIndex: 0,
      newlyLockedIndices: [0],
    }),
    1
  );

  assert.equal(
    resolveActiveSheetIndexAfterLock({
      sheetCount: 4,
      lockedSheetIndices: [0, 1],
      currentActiveIndex: 1,
      newlyLockedIndices: [1],
    }),
    2
  );

  // Keeps active panel if it is still unlocked even when another panel gets locked
  assert.equal(
    resolveActiveSheetIndexAfterLock({
      sheetCount: 3,
      lockedSheetIndices: [2],
      currentActiveIndex: 0,
      newlyLockedIndices: [2],
    }),
    0
  );
});

test('getVisiblePanelIndices supports all, unlocked, and single panel modes cleanly', () => {
  assert.deepEqual(
    getVisiblePanelIndices({
      sheetCount: 3,
      lockedSheetIndices: [0],
      activeSheetIndex: 1,
      viewMode: 'all',
    }),
    [0, 1, 2]
  );

  assert.deepEqual(
    getVisiblePanelIndices({
      sheetCount: 3,
      lockedSheetIndices: [0],
      activeSheetIndex: 1,
      viewMode: 'unlocked',
    }),
    [1, 2]
  );

  assert.deepEqual(
    getVisiblePanelIndices({
      sheetCount: 3,
      lockedSheetIndices: [0],
      activeSheetIndex: 1,
      viewMode: 'single',
    }),
    [1]
  );

  // If all panels are locked, unlocked mode falls back to showing all panels so canvas is never blank
  assert.deepEqual(
    getVisiblePanelIndices({
      sheetCount: 2,
      lockedSheetIndices: [0, 1],
      activeSheetIndex: 0,
      viewMode: 'unlocked',
    }),
    [0, 1]
  );
});
