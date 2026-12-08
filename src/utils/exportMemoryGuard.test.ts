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

test('100 cm @ 57 cm 720x2400 8Pass .PRT (1.78 GB) is NOT blocked and never recommends 4Pass downgrade', () => {
  const res = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 100,
    format: 'hoson_prt',
    dpi: 300,
    prtQualityMode: '720x2400_8p',
    canStreamToDisk: false,
  });
  assert.equal(res.severity, 'caution');
  assert.equal(res.recommendedAction, null);
});

test('180 cm @ 57 cm 720x2400 8Pass .PRT allows direct disk stream and browser fallback recommends Strip-TIFF (300 DPI)', () => {
  const streamed = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 180,
    format: 'hoson_prt',
    dpi: 300,
    prtQualityMode: '720x2400_8p',
    canStreamToDisk: true,
  });
  assert.equal(streamed.severity, 'caution');
  assert.equal(streamed.recommendedAction, null);

  const nonStreamed = assessPanelMemorySafety({
    sheetIndex: 0,
    rollWidthCm: 57,
    sheetHeightCm: 180,
    format: 'hoson_prt',
    dpi: 300,
    prtQualityMode: '720x2400_8p',
    canStreamToDisk: false,
  });
  assert.equal(nonStreamed.severity, 'blocked');
  assert.equal(nonStreamed.recommendedAction, 'switch_to_strip_tiff');
});

test('StreamingTiffBuilder writeHeaderToSink + flushToSink emits bytes identical to buildBlob', async () => {
  const { StreamingTiffBuilder } = await import('./tiffEncoder');
  const width = 12;
  const height = 10;
  const stripRows = 4;

  const blobBuilder = new StreamingTiffBuilder({
    width,
    height,
    dpi: 300,
    colorMode: 'cmyk_w1',
    spotChannelName: 'Spot_White',
    stripRows,
  });
  const streamBuilder = new StreamingTiffBuilder({
    width,
    height,
    dpi: 300,
    colorMode: 'cmyk_w1',
    spotChannelName: 'Spot_White',
    stripRows,
  });

  const chunks: Uint8Array[] = [];
  const sink = {
    writeChunk: async (chunk: Uint8Array) => {
      chunks.push(new Uint8Array(chunk));
    },
  };
  await streamBuilder.writeHeaderToSink(sink);

  for (let y = 0; y < height; y += stripRows) {
    const rows = Math.min(stripRows, height - y);
    const rgba = new Uint8ClampedArray(width * rows * 4);
    const white = new Uint8Array(width * rows);
    for (let i = 0; i < width * rows; i++) {
      rgba[i * 4] = (i * 19 + y) & 255;
      rgba[i * 4 + 1] = (i * 37) & 255;
      rgba[i * 4 + 2] = (i * 71) & 255;
      rgba[i * 4 + 3] = 255;
      white[i] = 240;
    }
    blobBuilder.appendStrip(rgba, white, rows, y);
    streamBuilder.appendStrip(rgba, white, rows, y);
    await streamBuilder.flushToSink(sink);
  }

  const expected = new Uint8Array(await blobBuilder.buildBlob().arrayBuffer());
  const totalLen = chunks.reduce((s, c) => s + c.byteLength, 0);
  const actual = new Uint8Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    actual.set(c, off);
    off += c.byteLength;
  }

  assert.equal(actual.byteLength, expected.byteLength);
  assert.deepEqual(actual, expected);
});
