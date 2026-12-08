import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PANTONE_CHART_PRESETS,
  PANTONE_SOLID_COATED_SWATCHES,
  computePantoneChartLayout,
  filterPantoneSwatches,
  formatCmykLabel,
  hexToRgbTuple,
  rgbToCmykPercent,
} from './pantoneLibrary';

test('Pantone library provides 350+ unique Solid Coated codes and valid 6-digit hex colors', () => {
  assert.ok(
    PANTONE_SOLID_COATED_SWATCHES.length >= 350,
    `Expected >= 350 swatches, got ${PANTONE_SOLID_COATED_SWATCHES.length}`
  );
  const seen = new Set<string>();
  for (const sw of PANTONE_SOLID_COATED_SWATCHES) {
    assert.ok(!seen.has(sw.code), `Duplicate Pantone code found: ${sw.code}`);
    seen.add(sw.code);
    assert.match(sw.hex, /^#[0-9A-F]{6}$/i, `Invalid hex ${sw.hex} for ${sw.code}`);
  }
});

test('rgbToCmykPercent and formatCmykLabel compute standard CMYK percentages', () => {
  assert.deepEqual(rgbToCmykPercent([255, 0, 0]), [0, 100, 100, 0]);
  assert.equal(formatCmykLabel('#C8102E'), 'C0 M92 Y77 K22');
  assert.equal(formatCmykLabel('#0032A0'), 'C100 M69 Y0 K37');
  assert.equal(formatCmykLabel('#000000'), 'C0 M0 Y0 K100');
  assert.equal(formatCmykLabel('#FFFFFF'), 'C0 M0 Y0 K0');
});

test('filterPantoneSwatches searches by code, PMS prefix, hex, CMYK, family, and popular flag', () => {
  const red186 = filterPantoneSwatches({ query: '186' });
  assert.equal(red186.length, 1);
  assert.equal(red186[0].code, '186 C');
  assert.deepEqual(hexToRgbTuple(red186[0].hex), [200, 16, 46]);

  const pmsBlue = filterPantoneSwatches({ query: 'PMS 286', family: 'blue' });
  assert.equal(pmsBlue.length, 1);
  assert.equal(pmsBlue[0].code, '286 C');

  const cmykMatch = filterPantoneSwatches({ query: 'C0 M92 Y77' });
  assert.ok(cmykMatch.some((sw) => sw.code === '186 C'));

  const popular = filterPantoneSwatches({ popularOnly: true });
  assert.ok(
    popular.length >= 75 && popular.length <= 125,
    `Unexpected popular count: ${popular.length}`
  );
});

test('computePantoneChartLayout handles 370+ colors across Standard A3 and 53 cm Roll presets at 300 DPI', () => {
  const a3Preset = PANTONE_CHART_PRESETS.standard_a3;
  const a3Layout = computePantoneChartLayout({
    swatchCount: PANTONE_SOLID_COATED_SWATCHES.length,
    widthCm: a3Preset.widthCm,
    maxCols: a3Preset.maxCols,
    dpi: 300,
  });

  assert.equal(a3Layout.dpi, 300);
  assert.equal(a3Layout.widthCm, 29);
  assert.equal(a3Layout.cols, 13);
  assert.equal(a3Layout.rows, Math.ceil(PANTONE_SOLID_COATED_SWATCHES.length / 13));
  assert.equal(a3Layout.cellH, Math.round(a3Layout.cellW * 1.38));
  assert.ok(a3Layout.pixelWidth >= 3400 && a3Layout.pixelHeight > a3Layout.pixelWidth);
  assert.ok(a3Layout.heightCm < 100, `Expected standard_a3 height < 100 cm, got ${a3Layout.heightCm} cm`);

  const rollPreset = PANTONE_CHART_PRESETS.jumbo_roll;
  const rollLayout = computePantoneChartLayout({
    swatchCount: PANTONE_SOLID_COATED_SWATCHES.length,
    widthCm: rollPreset.widthCm,
    maxCols: rollPreset.maxCols,
    dpi: 300,
  });

  assert.equal(rollLayout.widthCm, 53);
  assert.equal(rollLayout.cols, 18);
  assert.ok(
    rollLayout.heightCm < 100,
    `Expected jumbo_roll height < 100 cm to fit 1 DTF panel, got ${rollLayout.heightCm} cm`
  );
});
