import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpotWhiteConfig } from '../types/dtf';
import {
  analyzeDtfPreflightFromRgba,
  applyAlphaHardenToRgba,
  applyThinLineBoostToRgba,
} from './dtfPreflight';

const BASE_SPOT: SpotWhiteConfig = {
  mode: 'all_opaque',
  chokeMm: 0.17,
  chokeUnit: 'px',
  chokePx: 2,
  alphaThreshold: 128,
  whiteDensityPercent: 100,
  blackWhiteMode: 'anti_luber_auto',
  ripPreset: 'photoshop_action',
  spotChannelName: 'Spot_white',
};

test('analyzeDtfPreflightFromRgba passes thick solid block cleanly without false thin-line alarm', () => {
  const w = 120;
  const h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 20; y < 100; y++) {
    for (let x = 20; x < 100; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 240;
      rgba[idx + 1] = 40;
      rgba[idx + 2] = 40;
      rgba[idx + 3] = 255;
    }
  }

  const res = analyzeDtfPreflightFromRgba({
    rgba,
    width: w,
    height: h,
    effectiveDpi: 300,
    spotConfig: BASE_SPOT,
    exportDpi: 300,
  });

  assert.equal(res.report.riskLevel, 'aman');
  assert.equal(res.report.dropoutRiskPixels, 0);
  assert.equal(res.report.softShadowPixels, 0);
});

test('analyzeDtfPreflightFromRgba detects hairline stroke dropout risk and applyThinLineBoostToRgba resolves it', () => {
  const w = 120;
  const h = 120;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Draw a 2px (~0.17mm at 300 DPI) vertical hairline
  for (let y = 10; y < 110; y++) {
    for (let x = 59; x <= 60; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 255;
      rgba[idx + 1] = 255;
      rgba[idx + 2] = 255;
      rgba[idx + 3] = 255;
    }
  }

  const before = analyzeDtfPreflightFromRgba({
    rgba,
    width: w,
    height: h,
    effectiveDpi: 300,
    spotConfig: BASE_SPOT,
    exportDpi: 300,
  });
  assert.equal(before.report.riskLevel, 'kritis');
  assert.ok(before.report.dropoutRiskPixels > 100);

  // Boost 3 passes (~0.5-0.65mm thick) so stroke clears safe powder-adhesive width
  const boosted = applyThinLineBoostToRgba(rgba, w, h, 3);
  const after = analyzeDtfPreflightFromRgba({
    rgba: boosted,
    width: w,
    height: h,
    effectiveDpi: 300,
    spotConfig: BASE_SPOT,
    exportDpi: 300,
  });
  assert.equal(after.report.riskLevel, 'aman');
  assert.equal(after.report.dropoutRiskPixels, 0);
});

test('analyzeDtfPreflightFromRgba detects soft semi-transparent drop shadow and applyAlphaHardenToRgba cleans it', () => {
  const w = 100;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 20; y < 80; y++) {
    for (let x = 20; x < 80; x++) {
      const idx = (y * w + x) * 4;
      if (x < 60 && y < 60) {
        rgba[idx] = 20;
        rgba[idx + 1] = 160;
        rgba[idx + 2] = 220;
        rgba[idx + 3] = 255;
      } else {
        // Soft outer drop-shadow halo (alpha 95)
        rgba[idx] = 10;
        rgba[idx + 1] = 10;
        rgba[idx + 2] = 10;
        rgba[idx + 3] = 95;
      }
    }
  }

  const before = analyzeDtfPreflightFromRgba({
    rgba,
    width: w,
    height: h,
    effectiveDpi: 300,
    spotConfig: BASE_SPOT,
    exportDpi: 300,
  });
  assert.notEqual(before.report.riskLevel, 'aman');
  assert.ok(before.report.softShadowPixels > 500);

  const hardened = applyAlphaHardenToRgba(rgba, w, h);
  const after = analyzeDtfPreflightFromRgba({
    rgba: hardened,
    width: w,
    height: h,
    effectiveDpi: 300,
    spotConfig: BASE_SPOT,
    exportDpi: 300,
  });
  assert.equal(after.report.softShadowPixels, 0);
  assert.equal(after.report.riskLevel, 'aman');
});
