import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset, PlacedItem } from '../types/dtf';
import {
  alignOrDistributeItems,
  computeSmartSnap,
  DEFAULT_CANVAS_SNAP_CONFIG,
  setItemsRotationAngle,
  toggleItemsMirror,
} from './canvasLayoutTools';

function makeItem(
  id: string,
  xCm: number,
  yCm: number,
  widthCm: number,
  heightCm: number,
  assetId = 'a1',
  sheetIndex = 0
): PlacedItem {
  return {
    id,
    assetId,
    sheetIndex,
    xCm,
    yCm,
    widthCm,
    heightCm,
    rotationDeg: 0,
  };
}

function makeAsset(id: string, widthCm: number, heightCm: number): DesignAsset {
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
    quantity: 1,
    previewUrl: '',
    canvas: {} as HTMLCanvasElement,
    hasTransparency: true,
  };
}

test('computeSmartSnap snaps to canvas center X and emits visible center guide line', () => {
  // Panel width = 57 cm, item width = 10 cm -> center X placement = (57 - 10) / 2 = 23.5 cm
  const res = computeSmartSnap({
    rawXCm: 23.65,
    rawYCm: 10.2,
    itemWidthCm: 10,
    itemHeightCm: 10,
    panelWidthCm: 57,
    panelHeightCm: 100,
    marginCm: 1,
    bottomReserveCm: 3,
    gapCm: 0.5,
    otherItems: [],
    snapConfig: DEFAULT_CANVAS_SNAP_CONFIG,
    maxXCm: 47,
    maxYCm: 90,
  });

  assert.equal(res.xCm, 23.5);
  const centerGuide = res.guides.find((g) => g.axis === 'x' && g.kind === 'center');
  assert.ok(centerGuide, 'Expected center X guide line');
  assert.equal(centerGuide.posCm, 28.5);
});

test('computeSmartSnap snaps to adjacent item gap and top edge', () => {
  const neighbor = makeItem('other', 1, 5, 20, 20);
  // Expect snapping to neighbor right + gap (1 + 20 + 0.5 = 21.5) and neighbor top (5)
  const res = computeSmartSnap({
    rawXCm: 21.62,
    rawYCm: 4.88,
    itemWidthCm: 15,
    itemHeightCm: 15,
    panelWidthCm: 57,
    panelHeightCm: 100,
    marginCm: 1,
    bottomReserveCm: 3,
    gapCm: 0.5,
    otherItems: [neighbor],
    snapConfig: DEFAULT_CANVAS_SNAP_CONFIG,
    maxXCm: 42,
    maxYCm: 85,
  });

  assert.equal(res.xCm, 21.5);
  assert.equal(res.yCm, 5);
  assert.ok(res.guides.some((g) => g.axis === 'x' && g.kind === 'gap'));
  assert.ok(res.guides.some((g) => g.axis === 'y' && g.kind === 'edge' && g.posCm === 5));
});

test('alignOrDistributeItems aligns single item to printable margin center and multi-selection evenly distributes', () => {
  const single = [makeItem('i1', 4, 4, 10, 10)];
  const centered = alignOrDistributeItems({
    placedItems: single,
    selectedIds: ['i1'],
    mode: 'center_x',
    panelWidthCm: 57,
    panelHeightCm: 100,
    marginCm: 1,
    bottomReserveCm: 3,
    gapCm: 0.5,
    lockedSheetIndices: [],
  });
  assert.equal(centered[0].xCm, 23.5);

  const three = [
    makeItem('a', 2, 5, 10, 10),
    makeItem('b', 18, 9, 10, 10),
    makeItem('c', 42, 12, 10, 10),
  ];
  // Span from x=2 to maxRight=52 (total span 50, items width 30 => gap 10 cm => x = 2, 22, 42)
  const distX = alignOrDistributeItems({
    placedItems: three,
    selectedIds: ['a', 'b', 'c'],
    mode: 'distribute_x',
    panelWidthCm: 57,
    panelHeightCm: 100,
    marginCm: 1,
    bottomReserveCm: 3,
    gapCm: 0.5,
    lockedSheetIndices: [],
  });
  assert.deepEqual(
    distX.map((it) => it.xCm),
    [2, 22, 42]
  );

  // Align top across selection aligns all to minY = 5
  const alignedTop = alignOrDistributeItems({
    placedItems: distX,
    selectedIds: ['a', 'b', 'c'],
    mode: 'top',
    panelWidthCm: 57,
    panelHeightCm: 100,
    marginCm: 1,
    bottomReserveCm: 3,
    gapCm: 0.5,
    lockedSheetIndices: [],
  });
  assert.deepEqual(
    alignedTop.map((it) => it.yCm),
    [5, 5, 5]
  );
});

test('toggleItemsMirror flips mirrored flag on unlocked items while respecting locked panels', () => {
  const items = [
    makeItem('unlocked', 2, 2, 10, 10, 'a1', 0),
    makeItem('locked', 2, 2, 10, 10, 'a1', 1),
  ];
  const toggled = toggleItemsMirror(items, ['unlocked', 'locked'], [1]);
  assert.equal(toggled[0].mirrored, true);
  assert.equal(toggled[1].mirrored, undefined);
});

test('setItemsRotationAngle sets arbitrary degree and recalculates bounding box cleanly', () => {
  const assets = [makeAsset('a1', 20, 10)];
  const items = [makeItem('i1', 10, 10, 20, 10, 'a1', 0)];
  const rotated = setItemsRotationAngle({
    placedItems: items,
    selectedIds: ['i1'],
    angleDeg: 45,
    assets,
    panelWidthCm: 57,
    panelHeightCm: 100,
    lockedSheetIndices: [],
  });
  assert.equal(rotated[0].rotationDeg, 45);
  assert.ok(rotated[0].widthCm > 20 && rotated[0].heightCm > 20);
});
