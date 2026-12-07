import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLOR_CALIBRATION_PRESETS,
  calibrateRgbToCmyk,
  normalizeCmykDecodedImageData,
  normalizeCmykDecodedPixel,
  rgbToCleanDtfCmyk,
} from './colorCalibration';
import { StreamingTiffBuilder } from './tiffEncoder';

test('rgbToCleanDtfCmyk locks pure black, SWOP/FOGRA39 K100, and ag-psd/pdf.js K100 to solid K=255 with zero CMY tint', () => {
  const blacks: Array<[string, [number, number, number]]> = [
    ['Pure sRGB black', [0, 0, 0]],
    ['SWOP K100 #231F20', [35, 31, 32]],
    ['FOGRA39 K100 #1D1D1B', [29, 29, 27]],
    ['Warm K100 A', [38, 36, 28]],
    ['Warm K100 B', [40, 37, 30]],
    ['ag-psd / pdf.js DeviceCMYK K100', [44, 46, 53]],
  ];

  for (const [label, [r, g, b]] of blacks) {
    assert.deepEqual(
      rgbToCleanDtfCmyk(r, g, b),
      [0, 0, 0, 255],
      `${label} RGB(${r},${g},${b}) should lock cleanly to [0, 0, 0, 255]`
    );
  }
});

test('rgbToCleanDtfCmyk prevents yellow-ink amplification in warm dark near-blacks while preserving high K', () => {
  const warmNearBlacks: Array<[number, number, number, number]> = [
    [46, 42, 34, 235],
    [48, 40, 32, 228],
    [55, 50, 40, 218],
  ];

  for (const [r, g, b, minK] of warmNearBlacks) {
    const [c, m, y, k] = rgbToCleanDtfCmyk(r, g, b);
    assert.ok(k >= minK, `RGB(${r},${g},${b}) K=${k} should stay dense (>= ${minK})`);
    assert.ok(y <= 48, `RGB(${r},${g},${b}) Y=${y} must not spike into noticeable yellow cast`);
    assert.ok(c <= 10 && m <= 28, `RGB(${r},${g},${b}) CM=(${c},${m}) should remain subdued`);
  }
});

test('rgbToCleanDtfCmyk preserves dark chromatic colors, skin tones, vivid primaries, and pure white', () => {
  const [dbC, dbM, dbY, dbK] = rgbToCleanDtfCmyk(72, 33, 19);
  assert.ok(dbM > 120 && dbY > 150 && dbK > 150 && dbC < 40, 'Dark brown stays rich brown');

  const [nvC, nvM, nvY, nvK] = rgbToCleanDtfCmyk(4, 39, 90);
  assert.ok(nvC >= 240 && nvM >= 140 && nvY < 40 && nvK > 140, 'Navy stays rich blue');

  const [drC, drM, drY] = rgbToCleanDtfCmyk(60, 12, 12);
  assert.ok(drM >= 200 && drY >= 200 && drC < 30, 'Deep red stays deep red');

  assert.deepEqual(rgbToCleanDtfCmyk(255, 0, 0), [0, 255, 255, 0]);
  assert.deepEqual(rgbToCleanDtfCmyk(255, 255, 255), [0, 0, 0, 0]);

  const [skC, skM, skY, skK] = rgbToCleanDtfCmyk(233, 174, 149);
  assert.equal(skK, 0);
  assert.ok(skC < 35 && skM > 60 && skY > 90);
});

test('normalizeCmykDecodedPixel pulls CMYK K100 floor to deep neutral black without altering chromatic colors or midtones', () => {
  assert.deepEqual(normalizeCmykDecodedPixel(44, 46, 53), [0, 0, 0]);
  assert.deepEqual(normalizeCmykDecodedPixel(35, 31, 32), [0, 0, 0]);
  assert.deepEqual(normalizeCmykDecodedPixel(40, 37, 30), [0, 0, 0]);

  // Midtones & skin tones & vivid primaries stay untouched
  assert.deepEqual(normalizeCmykDecodedPixel(155, 156, 159), [155, 156, 159]);
  assert.deepEqual(normalizeCmykDecodedPixel(233, 174, 149), [233, 174, 149]);
  assert.deepEqual(normalizeCmykDecodedPixel(255, 46, 23), [255, 46, 23]);
  assert.deepEqual(normalizeCmykDecodedPixel(0, 185, 242), [0, 185, 242]);
  assert.deepEqual(normalizeCmykDecodedPixel(72, 33, 19), [72, 33, 19]);

  // ImageData helper skips transparent pixels and normalizes opaque CMYK black
  const img = new Uint8ClampedArray([
    44, 46, 53, 255,
    44, 46, 53, 0,
    155, 156, 159, 255,
  ]);
  normalizeCmykDecodedImageData(img);
  assert.deepEqual(Array.from(img), [
    0, 0, 0, 255,
    44, 46, 53, 0,
    155, 156, 159, 255,
  ]);
});

test('calibrateRgbToCmyk keeps decoded CMYK K100 free of yellow cast under Vivid preset', () => {
  const vividCfg = {
    ...COLOR_CALIBRATION_PRESETS.dtf_vivid.patch,
    iccMode: 'built_in_srgb' as const,
    customIccMeta: null,
  };
  const [c, m, y, k] = calibrateRgbToCmyk(44, 46, 53, vividCfg);
  assert.equal(y, 0);
  assert.equal(c, 0);
  assert.equal(m, 0);
  assert.ok(k >= 245, `Expected dense K>=245 under Vivid preset, got K=${k}`);
});

test('StreamingTiffBuilder outputs pure K=255 with zero CMY cast for decoded CMYK K100 pixels', async () => {
  const builder = new StreamingTiffBuilder({
    width: 2,
    height: 1,
    dpi: 300,
    colorMode: 'cmyk_w1',
    spotChannelName: 'W1',
    spotPolarity: 'photoshop_inverted',
  });
  const rgba = new Uint8ClampedArray([
    44, 46, 53, 255,
    40, 37, 30, 255,
  ]);
  const spot = new Uint8Array([255, 255]);
  builder.appendStrip(rgba, spot, 1, 0);
  const blob = builder.buildBlob();
  const bytes = new Uint8Array(await blob.arrayBuffer());

  // Strip data sits at the end of the single-strip TIFF (2 pixels * 5 bytes = 10 bytes)
  const pixelBytes = Array.from(bytes.subarray(bytes.length - 10));
  assert.deepEqual(pixelBytes, [
    0, 0, 0, 255, 0,
    0, 0, 0, 255, 0,
  ]);
});
