import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasCutLine, CanvasTextLabel, PlacedItem } from '../types/dtf';
import {
  applyAspectRatioToCropRect,
  clampCropRectPx,
  clampCutLinePosCm,
  computeCroppedAssetPhysicalSize,
  computeItemCutBoxCm,
  createDefaultTextLabel,
  estimateTextLabelBoxCm,
  remapAnnotationsOnClosePanels,
} from './canvasAnnotations';

test('clampCropRectPx & computeCroppedAssetPhysicalSize enforce bounds and scale cm accurately', () => {
  const clamped = clampCropRectPx(
    { x: -20, y: 10, width: 500, height: 250 },
    400,
    300
  );
  assert.deepEqual(clamped, { x: 0, y: 10, width: 400, height: 250 });

  const tiny = clampCropRectPx({ x: 398, y: 298, width: 2, height: 2 }, 400, 300, 8);
  assert.equal(tiny.width, 8);
  assert.equal(tiny.height, 8);
  assert.ok(tiny.x <= 392 && tiny.y <= 292);

  const dims = computeCroppedAssetPhysicalSize({
    srcWidthPx: 1000,
    srcHeightPx: 500,
    srcWidthCm: 20,
    srcHeightCm: 10,
    cropWidthPx: 500,
    cropHeightPx: 250,
  });
  assert.deepEqual(dims, { widthCm: 10, heightCm: 5 });
});

test('applyAspectRatioToCropRect maintains requested aspect ratio within canvas bounds', () => {
  const sq = applyAspectRatioToCropRect(
    { x: 50, y: 50, width: 300, height: 120 },
    1,
    400,
    300
  );
  assert.equal(sq.width, sq.height);
  assert.ok(sq.x + sq.width <= 400);
  assert.ok(sq.y + sq.height <= 300);
});

test('estimateTextLabelBoxCm swaps dimensions when rotated 90 or 270 degrees', () => {
  const flat = estimateTextLabelBoxCm({
    text: 'BUDI - XL',
    fontSizeCm: 0.6,
    rotationDeg: 0,
    withWhiteBacking: true,
  });
  const rot90 = estimateTextLabelBoxCm({
    text: 'BUDI - XL',
    fontSizeCm: 0.6,
    rotationDeg: 90,
    withWhiteBacking: true,
  });
  assert.ok(flat.widthCm > flat.heightCm);
  assert.equal(rot90.widthCm, flat.heightCm);
  assert.equal(rot90.heightCm, flat.widthCm);

  const created = createDefaultTextLabel({
    sheetIndex: 0,
    panelWidthCm: 57,
    panelHeightCm: 100,
    existingCount: 0,
  });
  assert.ok(created.xCm >= 0 && created.yCm >= 0);
  assert.equal(created.printWhiteUnder, true);
});

test('computeItemCutBoxCm & clampCutLinePosCm calculate bleed-safe cut bounds', () => {
  const item: PlacedItem = {
    id: 'it1',
    assetId: 'a1',
    sheetIndex: 0,
    xCm: 5,
    yCm: 8,
    widthCm: 10,
    heightCm: 12,
    rotationDeg: 0,
    cutMarkMode: 'corner_marks',
    cutMarkOffsetMm: 3,
  };
  const box = computeItemCutBoxCm(item);
  assert.deepEqual(box, { xCm: 4.7, yCm: 7.7, widthCm: 10.6, heightCm: 12.6 });

  assert.equal(clampCutLinePosCm(-2, 'horizontal', 57, 100), 0.2);
  assert.equal(clampCutLinePosCm(120, 'horizontal', 57, 100), 99.8);
  assert.equal(clampCutLinePosCm(28.5, 'vertical', 57, 100), 28.5);
});

test('remapAnnotationsOnClosePanels removes closed-sheet annotations and shifts surviving indices', () => {
  const labels: CanvasTextLabel[] = [
    {
      id: 'l1',
      sheetIndex: 0,
      text: 'OLD',
      xCm: 1,
      yCm: 1,
      fontSizeCm: 0.5,
      rotationDeg: 0,
      colorHex: '#111827',
      withWhiteBacking: true,
      printWhiteUnder: true,
    },
    {
      id: 'l2',
      sheetIndex: 2,
      text: 'KEEP',
      xCm: 2,
      yCm: 2,
      fontSizeCm: 0.5,
      rotationDeg: 0,
      colorHex: '#111827',
      withWhiteBacking: true,
      printWhiteUnder: true,
    },
  ];
  const lines: CanvasCutLine[] = [
    {
      id: 'c1',
      sheetIndex: 0,
      orientation: 'horizontal',
      posCm: 20,
      style: 'dashed',
      colorMode: 'dark',
      skipWhiteInk: true,
    },
    {
      id: 'c2',
      sheetIndex: 2,
      orientation: 'vertical',
      posCm: 30,
      style: 'solid',
      colorMode: 'cyan',
      skipWhiteInk: true,
    },
  ];

  const targetSet = new Set([0]);
  const remap = new Map([[2, 0]]);
  const res = remapAnnotationsOnClosePanels({
    textLabels: labels,
    manualCutLines: lines,
    targetSet,
    remap,
  });

  assert.equal(res.textLabels.length, 1);
  assert.equal(res.textLabels[0].id, 'l2');
  assert.equal(res.textLabels[0].sheetIndex, 0);

  assert.equal(res.manualCutLines.length, 1);
  assert.equal(res.manualCutLines[0].id, 'c2');
  assert.equal(res.manualCutLines[0].sheetIndex, 0);
});
