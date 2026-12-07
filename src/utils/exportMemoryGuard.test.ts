import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessBatchMemorySafety,
  assessPanelMemorySafety,
  formatBytesCompact,
  MAX_FULL_CANVAS_DIM_PX,
} from './exportMemoryGuard';

test('formatBytesCompact formats MB and GB accurately', () => {
  assert.equal(formatBytesCompact(512 * 1024 * 1024), '512 MB');
  assert.equal(formatBytesCompact(1.5 * 1024 * 1024 * 1024), '1.50 GB');
});

test('320 cm @ 300 DPI PNG/PDF is blocked due to Chromium canvas dim limit and recommends Strip-TIFF', () => {
  const res = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 320,
    format: 'png_rgba',
    dpi: 300,
  });
  assert.ok(res.pixelHeight > MAX_FULL_CANVAS_DIM_PX);
  assert.equal(res.severity, 'blocked');
  assert.equal(res.isStripRendered, false);
  assert.equal(res.recommendedAction, 'switch_to_strip_tiff');
});

test('250 cm & 320 cm @ 300 DPI CMYK+Spot TIFF remain allowed in caution strip-render mode', () => {
  const res250 = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 250,
    format: 'tiff_cmyk_w1',
    dpi: 300,
  });
  assert.equal(res250.isStripRendered, true);
  assert.equal(res250.severity, 'caution');

  const res320 = assessPanelMemorySafety({
    sheetIndex: 1,
    rollWidthCm: 57,
    sheetHeightCm: 320,
    format: 'tiff_cmyk_w1',
    dpi: 300,
  });
  assert.equal(res320.isStripRendered, true);
  assert.equal(res320.severity, 'caution');
});

test('500 cm @ 300 DPI CMYK+Spot TIFF exceeds 1.75 GB safe cap and blocks with 150 DPI suggestion', () => {
  const res = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 500,
    format: 'tiff_cmyk_w1',
    dpi: 300,
  });
  assert.equal(res.severity, 'blocked');
  assert.equal(res.recommendedAction, 'lower_dpi_150');

  const res150 = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 500,
    format: 'tiff_cmyk_w1',
    dpi: 150,
  });
  assert.notEqual(res150.severity, 'blocked');
});

test('assessBatchMemorySafety aggregates worst severity and total bytes across multiple panels', () => {
  const batch = assessBatchMemorySafety({
    sheetTargets: [
      { sheetIndex: 0, sheetHeightCm: 100 },
      { sheetIndex: 1, sheetHeightCm: 320 },
    ],
    rollWidthCm: 57,
    format: 'pdf_print',
    dpi: 300,
  });
  assert.equal(batch.worstSeverity, 'blocked');
  assert.equal(batch.blockedPanels.length, 1);
  assert.equal(batch.blockedPanels[0].sheetIndex, 1);
  assert.equal(batch.primaryRecommendation, 'switch_to_strip_tiff');
});
