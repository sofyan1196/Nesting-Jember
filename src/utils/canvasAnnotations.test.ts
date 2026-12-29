import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasCutLine, CanvasTextLabel, PlacedItem } from '../types/dtf';
import {
  applyAspectRatioToCropRect,
  clampCropRectPx,
  clampCutLinePosCm,
  computeCroppedAssetPhysicalSize,
  computeItemCutBoxCm,
  computeItemCutLabelAnchorCm,
  computeItemCutLabelPlacement,
  createDefaultTextLabel,
  drawManualCutGuidesToContext,
  estimateTextLabelBoxCm,
  remapAnnotationsOnClosePanels,
} from './canvasAnnotations';
import type { ContourPoint } from './contourCutPath';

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

test('computeItemCutLabelAnchorCm follows contour peak, handles 90deg rotation, and clamps top edge', () => {
  const diamondLoop: ContourPoint[] = [
    { xNorm: 0.25, yNorm: 0.1 },
    { xNorm: 0.9, yNorm: 0.5 },
    { xNorm: 0.5, yNorm: 0.95 },
    { xNorm: 0.1, yNorm: 0.5 },
  ];

  const item0: PlacedItem = {
    id: 'c1',
    assetId: 'a1',
    sheetIndex: 0,
    xCm: 10,
    yCm: 10,
    widthCm: 10,
    heightCm: 10,
    rotationDeg: 0,
    cutMarkMode: 'contour',
    cutMarkOffsetMm: 2,
    cutMarkLabel: 'BUDI · XL',
    cutMarkLabelPos: 'top',
  };

  const topAnchor = computeItemCutLabelAnchorCm({
    item: item0,
    asset: { widthCm: 10, heightCm: 10 },
    contourLoops: [diamondLoop],
    sheetWidthCm: 57,
    sheetHeightCm: 100,
  });
  assert.ok(Math.abs(topAnchor.xCm - 12.5) < 0.05);
  assert.ok(Math.abs(topAnchor.yCm - 10.85) < 0.02);
  assert.equal(topAnchor.baseline, 'bottom');

  const botAnchor = computeItemCutLabelAnchorCm({
    item: { ...item0, cutMarkLabelPos: 'bottom' },
    asset: { widthCm: 10, heightCm: 10 },
    contourLoops: [diamondLoop],
    sheetWidthCm: 57,
    sheetHeightCm: 100,
  });
  assert.ok(Math.abs(botAnchor.xCm - 15) < 0.05);
  assert.ok(Math.abs(botAnchor.yCm - 19.65) < 0.02);
  assert.equal(botAnchor.baseline, 'top');

  const rotAnchor = computeItemCutLabelAnchorCm({
    item: { ...item0, rotationDeg: 90 },
    asset: { widthCm: 10, heightCm: 10 },
    contourLoops: [diamondLoop],
    sheetWidthCm: 57,
    sheetHeightCm: 100,
  });
  assert.ok(Math.abs(rotAnchor.xCm - 15) < 0.05);
  assert.ok(Math.abs(rotAnchor.yCm - 10.85) < 0.02);

  const nearTop = computeItemCutLabelAnchorCm({
    item: { ...item0, yCm: 0, cutMarkMode: 'corner_marks' },
    sheetWidthCm: 57,
    sheetHeightCm: 100,
  });
  assert.ok(nearTop.yCm >= 0.05);
  assert.equal(nearTop.baseline, 'top');
});

test('computeItemCutLabelPlacement curves along circular contour and dodges blocked neighbors automatically', () => {
  // 32-vertex circle contour centered at (0.5, 0.5) with radius 0.45
  const circleLoop: ContourPoint[] = Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return {
      xNorm: 0.5 + Math.cos(a) * 0.45,
      yNorm: 0.5 + Math.sin(a) * 0.45,
    };
  });

  const circleItem: PlacedItem = {
    id: 'emblem1',
    assetId: 'a_circle',
    sheetIndex: 0,
    xCm: 20,
    yCm: 20,
    widthCm: 10,
    heightCm: 10,
    rotationDeg: 0,
    cutMarkMode: 'contour',
    cutMarkOffsetMm: 2,
    cutMarkLabel: 'BUDI · XL · SABLON',
    cutMarkLabelPos: 'auto',
  };

  // Free circle: curves smoothly along top arc and reads left-to-right upright
  const freePlacement = computeItemCutLabelPlacement({
    item: circleItem,
    asset: { widthCm: 10, heightCm: 10 },
    contourLoops: [circleLoop],
    otherItems: [circleItem],
    sheetWidthCm: 57,
    sheetHeightCm: 100,
  });
  assert.ok(freePlacement);
  assert.equal(freePlacement.glyphs.length, 'BUDI · XL · SABLON'.length);
  assert.equal(freePlacement.isCurved, true);
  assert.equal(freePlacement.hasCollision, false);
  assert.ok(
    freePlacement.glyphs[0].xCm < freePlacement.glyphs[freePlacement.glyphs.length - 1].xCm,
    'Expected left-to-right glyph progression'
  );
  // First and last glyphs on curved circle have noticeably different angles
  assert.ok(
    Math.abs(
      freePlacement.glyphs[freePlacement.glyphs.length - 1].angleDeg -
        freePlacement.glyphs[0].angleDeg
    ) > 10
  );

  // Now block TOP, RIGHT, and BOTTOM with tight neighbor items so only LEFT gap is free
  const blockers: PlacedItem[] = [
    circleItem,
    {
      id: 'blk_top',
      assetId: 'b1',
      sheetIndex: 0,
      xCm: 18,
      yCm: 15,
      widthCm: 14,
      heightCm: 5.2,
      rotationDeg: 0,
    },
    {
      id: 'blk_right',
      assetId: 'b2',
      sheetIndex: 0,
      xCm: 29.5,
      yCm: 18,
      widthCm: 6,
      heightCm: 14,
      rotationDeg: 0,
    },
    {
      id: 'blk_bottom',
      assetId: 'b3',
      sheetIndex: 0,
      xCm: 18,
      yCm: 29.5,
      widthCm: 14,
      heightCm: 6,
      rotationDeg: 0,
    },
  ];

  const dodged = computeItemCutLabelPlacement({
    item: circleItem,
    asset: { widthCm: 10, heightCm: 10 },
    contourLoops: [circleLoop],
    otherItems: blockers,
    sheetWidthCm: 57,
    sheetHeightCm: 100,
  });
  assert.ok(dodged);
  assert.equal(dodged.hasCollision, false);
  // Placed cleanly on the open left half (< 23.5 cm vs circle center 25 cm)
  assert.ok(
    dodged.centerXCm < 23.5,
    `Expected marker to move to open left arc (<23.5 cm), got centerX=${dodged.centerXCm}`
  );
});

test('drawManualCutGuidesToContext draws curved glyphs only in cmyk pass and never in white_mask', () => {
  const drawnTexts: string[] = [];
  const fakeCtx = {
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    setLineDash: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    stroke: () => {},
    strokeRect: () => {},
    fillText: (text: string) => {
      drawnTexts.push(text);
    },
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'bottom',
  } as unknown as CanvasRenderingContext2D;

  const item: PlacedItem = {
    id: 'm1',
    assetId: 'a1',
    sheetIndex: 0,
    xCm: 5,
    yCm: 5,
    widthCm: 10,
    heightCm: 10,
    rotationDeg: 0,
    cutMarkMode: 'none',
    cutMarkLabel: 'SINTA',
    cutMarkLabelPos: 'auto',
  };

  drawManualCutGuidesToContext({
    ctx: fakeCtx,
    sheetItems: [item],
    manualCutLines: [],
    pxPerCm: 10,
    sheetWidthCm: 57,
    sheetHeightCm: 100,
    mirrorHorizontal: false,
    pass: 'white_mask',
  });
  assert.equal(drawnTexts.length, 0);

  drawManualCutGuidesToContext({
    ctx: fakeCtx,
    sheetItems: [item],
    manualCutLines: [],
    pxPerCm: 10,
    sheetWidthCm: 57,
    sheetHeightCm: 100,
    mirrorHorizontal: true,
    pass: 'cmyk',
  });
  assert.equal(drawnTexts.join(''), 'SINTA');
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
