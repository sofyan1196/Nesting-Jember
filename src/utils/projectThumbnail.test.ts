import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeThumbnailSheetLayout,
  extractProjectThumbnailFromRawText,
  mapPlacedItemToThumbnailRect,
} from './projectThumbnail';

test('computeThumbnailSheetLayout preserves aspect ratio within max bounds', () => {
  const spec = computeThumbnailSheetLayout({
    rollWidthCm: 57,
    sheetHeightCm: 100,
    maxWidthPx: 320,
    maxHeightPx: 420,
  });
  assert.ok(spec.widthPx <= 320);
  assert.ok(spec.heightPx <= 420);
  const ratio = spec.heightPx / spec.widthPx;
  assert.ok(Math.abs(ratio - 100 / 57) < 0.05);
});

test('mapPlacedItemToThumbnailRect computes exact scaled coordinates', () => {
  const rect = mapPlacedItemToThumbnailRect(
    {
      id: 'i1',
      assetId: 'a1',
      sheetIndex: 0,
      xCm: 10,
      yCm: 20,
      widthCm: 15,
      heightCm: 10,
      rotationDeg: 90,
    },
    10,
    15,
    4
  );
  assert.equal(rect.xPx, 40);
  assert.equal(rect.yPx, 80);
  assert.equal(rect.wPx, 60);
  assert.equal(rect.hPx, 40);
  assert.equal(rect.rotationDeg, 90);
});

test('extractProjectThumbnailFromRawText reads embedded sheet thumbnail or falls back to first asset', () => {
  const withSheetThumb = JSON.stringify({
    format: 'nestprint_project_v1',
    name: 'Order Kaos',
    projectDate: '2026-12-07',
    thumbnailDataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
    assets: [{ pngDataUrl: 'data:image/png;base64,AAAA' }],
    placedItems: [{ id: '1' }, { id: '2' }],
  });
  const extracted = extractProjectThumbnailFromRawText(withSheetThumb);
  assert.ok(extracted);
  assert.equal(extracted.name, 'Order Kaos');
  assert.equal(extracted.thumbnailDataUrl, 'data:image/webp;base64,UklGRh4AAABXRUJQ');
  assert.equal(extracted.assetCount, 1);
  assert.equal(extracted.placedCount, 2);

  const legacyWithoutThumb = JSON.stringify({
    format: 'nestprint_project_v1',
    name: 'Legacy',
    assets: [{ pngDataUrl: 'data:image/png;base64,BBBB' }],
    placedItems: [],
  });
  const legacyRes = extractProjectThumbnailFromRawText(legacyWithoutThumb);
  assert.equal(legacyRes?.thumbnailDataUrl, 'data:image/png;base64,BBBB');

  assert.equal(extractProjectThumbnailFromRawText('not json'), null);
});
