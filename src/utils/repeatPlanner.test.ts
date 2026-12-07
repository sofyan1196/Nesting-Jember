import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMasterRepeatAllocation,
  getSheetRepeatCount,
  normalizePanelRepeatCounts,
} from './repeatPlanner';

describe('repeatPlanner', () => {
  it('collapses 200 identical items fitting 20/panel into 1 master panel x 10', () => {
    const res = computeMasterRepeatAllocation({
      capacityPerSheet: 20,
      neededQty: 200,
      hasOtherItems: false,
    });
    assert.deepEqual(res, {
      masterItemsPerSheet: 20,
      masterRepeats: 10,
      mixedQty: 0,
    });
  });

  it('drops master repeat 10x -> 9x and releases 20 pcs to mixed panel when another file is added', () => {
    const res = computeMasterRepeatAllocation({
      capacityPerSheet: 20,
      neededQty: 200,
      hasOtherItems: true,
    });
    assert.deepEqual(res, {
      masterItemsPerSheet: 20,
      masterRepeats: 9,
      mixedQty: 20,
    });
    assert.equal(res.masterRepeats * res.masterItemsPerSheet + res.mixedQty, 200);
  });

  it('keeps 10x master + 5 mixed remainder when neededQty is 205 (both alone and with extra files)', () => {
    const alone = computeMasterRepeatAllocation({
      capacityPerSheet: 20,
      neededQty: 205,
      hasOtherItems: false,
    });
    assert.deepEqual(alone, {
      masterItemsPerSheet: 20,
      masterRepeats: 10,
      mixedQty: 5,
    });

    const withOther = computeMasterRepeatAllocation({
      capacityPerSheet: 20,
      neededQty: 205,
      hasOtherItems: true,
    });
    assert.deepEqual(withOther, {
      masterItemsPerSheet: 20,
      masterRepeats: 10,
      mixedQty: 5,
    });
  });

  it('does not activate master repeat when neededQty is under 2 full panels', () => {
    const res = computeMasterRepeatAllocation({
      capacityPerSheet: 20,
      neededQty: 39,
      hasOtherItems: true,
    });
    assert.deepEqual(res, {
      masterItemsPerSheet: 0,
      masterRepeats: 0,
      mixedQty: 39,
    });
  });

  it('handles zero/invalid capacities safely', () => {
    const res = computeMasterRepeatAllocation({
      capacityPerSheet: 0,
      neededQty: 200,
      hasOtherItems: true,
    });
    assert.deepEqual(res, {
      masterItemsPerSheet: 0,
      masterRepeats: 0,
      mixedQty: 200,
    });
  });

  it('normalizes and resolves sheet repeat counts cleanly', () => {
    const normalized = normalizePanelRepeatCounts({
      0: 10,
      1: 1,
      2: 0,
      3: 4.6,
      [-1]: 5,
    });
    assert.deepEqual(normalized, { 0: 10, 3: 5 });
    assert.equal(getSheetRepeatCount(normalized, 0), 10);
    assert.equal(getSheetRepeatCount(normalized, 1), 1);
    assert.equal(getSheetRepeatCount(normalized, 3), 5);
    assert.equal(getSheetRepeatCount(undefined, 0), 1);
  });
});
