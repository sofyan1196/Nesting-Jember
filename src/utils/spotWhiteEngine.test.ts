import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpotWhiteConfig } from '../types/dtf';
import {
  computeBlackUnderbaseFactor,
  computeSpotWhiteMask,
  resolveBlackWhiteMode,
} from './spotWhiteEngine';
import { DEFAULT_COLOR_CALIBRATION } from './colorCalibration';
import { StreamingPrtBuilder } from './prtEncoder';
import type { BakedRgbToCmykLut } from './iccProfile';

const BASE_SPOT: SpotWhiteConfig = {
  mode: 'all_opaque',
  chokeMm: 0.17,
  chokePx: 2,
  chokeUnit: 'px',
  whiteDensityPercent: 100,
  alphaThreshold: 20,
  blackWhiteMode: 'anti_luber_auto',
  ripPreset: 'flexiprint_titan',
  spotChannelName: 'Spot_white',
};

test('resolveBlackWhiteMode defaults to anti_luber_auto for legacy configs', () => {
  const legacy = { ...BASE_SPOT };
  delete legacy.blackWhiteMode;
  assert.equal(resolveBlackWhiteMode(legacy), 'anti_luber_auto');
});

test('computeBlackUnderbaseFactor reduces white selectively on CMYK black while preserving vivid colors & white', () => {
  // Neutral / Illustrator CMYK blacks
  const autoPureBlack = computeBlackUnderbaseFactor(0, 0, 0, 'anti_luber_auto');
  const autoIllustratorK100 = computeBlackUnderbaseFactor(35, 31, 32, 'anti_luber_auto');
  const autoDarkGray = computeBlackUnderbaseFactor(44, 46, 53, 'anti_luber_auto');
  assert.ok(autoPureBlack >= 0.54 && autoPureBlack <= 0.56, `Pure black auto factor=${autoPureBlack}`);
  assert.ok(autoIllustratorK100 >= 0.54 && autoIllustratorK100 <= 0.58, `K100 auto factor=${autoIllustratorK100}`);
  assert.ok(autoDarkGray >= 0.54 && autoDarkGray <= 0.65, `Dark gray auto factor=${autoDarkGray}`);

  // Dark garment & knockout modes
  const darkGarmentBlack = computeBlackUnderbaseFactor(0, 0, 0, 'dark_garment');
  const knockoutBlack = computeBlackUnderbaseFactor(0, 0, 0, 'knockout_black');
  const fullBlack = computeBlackUnderbaseFactor(0, 0, 0, 'full_100');
  assert.ok(darkGarmentBlack >= 0.29 && darkGarmentBlack <= 0.31);
  assert.equal(knockoutBlack, 0);
  assert.equal(fullBlack, 1);

  // Deep dark chromatic (Navy) gets gentle support reduction in anti_luber_auto (~78%)
  const navy = computeBlackUnderbaseFactor(10, 14, 42, 'anti_luber_auto');
  assert.ok(navy >= 0.68 && navy <= 0.86, `Navy auto factor=${navy}`);

  // Bright colors, skin tone, and white MUST remain 100% (1.0) in ALL modes
  const preservedColors: [number, number, number][] = [
    [255, 0, 0],     // Red
    [255, 242, 0],   // Yellow
    [0, 174, 239],   // Cyan
    [255, 255, 255], // White
    [233, 174, 149], // Skin tone
  ];
  for (const mode of ['anti_luber_auto', 'dark_garment', 'knockout_black', 'full_100'] as const) {
    for (const [r, g, b] of preservedColors) {
      assert.equal(
        computeBlackUnderbaseFactor(r, g, b, mode),
        1,
        `RGB(${r},${g},${b}) must stay 1.0 in ${mode}`
      );
    }
  }
});

test('computeSpotWhiteMask applies anti-luber density + extra dark-edge choke only on black borders, preserving white square 2px choke', () => {
  const width = 40;
  const height = 20;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Paint left 12x12 solid black square: x=2..13, y=4..15
  for (let y = 4; y <= 15; y++) {
    for (let x = 2; x <= 13; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 0;
      rgba[idx + 1] = 0;
      rgba[idx + 2] = 0;
      rgba[idx + 3] = 255;
    }
  }
  // Paint right 12x12 solid white square: x=24..35, y=4..15
  for (let y = 4; y <= 15; y++) {
    for (let x = 24; x <= 35; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 255;
      rgba[idx + 1] = 255;
      rgba[idx + 2] = 255;
      rgba[idx + 3] = 255;
    }
  }

  const maskAuto = computeSpotWhiteMask(rgba, width, height, BASE_SPOT, 300, 300);

  // Center of black square (x=8, y=10) -> ~55% of 255 (=140)
  const blackCenterW = maskAuto[10 * width + 8];
  assert.ok(blackCenterW >= 136 && blackCenterW <= 144, `Black center W=${blackCenterW}`);

  // Center of white square (x=30, y=10) -> 100% (255)
  const whiteCenterW = maskAuto[10 * width + 30];
  assert.equal(whiteCenterW, 255, 'White square center stays 255');

  // At 2px inside outer border (dist = 3 from transparent):
  // White square (radiusPx=2) -> dist 3 - 2 = 1 -> full 255
  // Black square (radiusPx=2 + extraDark=1.25 = 3.25) -> dist 3 - 3.25 <= 0 -> 0 (extra dark bleed barrier!)
  const whiteRow2Inside = maskAuto[6 * width + 30]; // y=6 is dist 3 from y=3 transparent
  const blackRow2Inside = maskAuto[6 * width + 8];  // y=6 is dist 3 from y=3 transparent
  assert.equal(whiteRow2Inside, 255, 'White square preserves crisp 2px choke');
  assert.equal(blackRow2Inside, 0, 'Black border gets extra anti-luber choke');

  // With chokePx = 0, no geometric erosion on outer edge pixels of either square
  const maskNoChoke = computeSpotWhiteMask(
    rgba,
    width,
    height,
    { ...BASE_SPOT, chokePx: 0 },
    300,
    300
  );
  assert.ok(maskNoChoke[4 * width + 2] > 0, 'chokePx=0 preserves black outer pixel');
  assert.equal(maskNoChoke[4 * width + 24], 255, 'chokePx=0 preserves white outer pixel');
});

test('computeSpotWhiteMask tapers semi-transparent dark anti-aliased fringe more aggressively than full_100', () => {
  const rgba = new Uint8ClampedArray([10, 10, 10, 140]);
  const noChokeAuto = computeSpotWhiteMask(rgba, 1, 1, { ...BASE_SPOT, chokePx: 0 }, 300, 300);
  const noChokeFull = computeSpotWhiteMask(
    rgba,
    1,
    1,
    { ...BASE_SPOT, chokePx: 0, blackWhiteMode: 'full_100' },
    300,
    300
  );
  assert.ok(
    noChokeAuto[0] < noChokeFull[0] * 0.45,
    `Dark fringe auto (${noChokeAuto[0]}) should be sharply lower than full_100 (${noChokeFull[0]})`
  );
});

test('StreamingPrtBuilder caps combined CMYK+W film ink on heavy ICC black while leaving vivid colors untouched', async () => {
  // Build a constant heavy-black ICC LUT (size=2 grid -> C=180, M=150, Y=140, K=255 => 284% CMYK)
  // while leaving vivid red near [255,0,0] as C=0, M=255, Y=255, K=0 (200% CMYK)
  const size = 2;
  const lutData = new Uint8Array(size * size * size * 4);
  for (let ri = 0; ri < size; ri++) {
    for (let gi = 0; gi < size; gi++) {
      for (let bi = 0; bi < size; bi++) {
        const off = ((ri * size + gi) * size + bi) * 4;
        if (ri === 1 && gi === 0 && bi === 0) {
          // Pure red node -> C=0, M=255, Y=255, K=0
          lutData[off] = 0;
          lutData[off + 1] = 255;
          lutData[off + 2] = 255;
          lutData[off + 3] = 0;
        } else {
          // Heavy ICC black node -> ~284% CMYK
          lutData[off] = 180;
          lutData[off + 1] = 150;
          lutData[off + 2] = 140;
          lutData[off + 3] = 255;
        }
      }
    }
  }
  const heavyIccLut: BakedRgbToCmykLut = {
    size,
    data: lutData,
    tagUsed: 'B2A0/B2A1',
  };

  const prt = new StreamingPrtBuilder({
    widthPx: 8,
    heightPx: 1,
    xDpi: 720,
    yDpi: 600,
    passes: 2,
    useColorCorrection: true,
    colorCalibration: {
      ...DEFAULT_COLOR_CALIBRATION,
      enabled: true,
      iccMode: 'custom_icc',
      richBlackMode: 'off',
    },
    iccLut: heavyIccLut,
    maxTotalFilmInkPercent: 305,
  });

  // Pixel 0..3: Heavy ICC black (284% CMYK + W=255 = 384% raw -> W capped to ~56 (~22%), total ~306% instead of 384%!)
  // Pixel 4..7: Vivid Red (200% CMYK + W=255 = 300% <= 305% -> W remains solid 255 dot=3)
  const rgba720 = new Uint8ClampedArray(8 * 4);
  const spotWhite720 = new Uint8Array(8);
  for (let x = 0; x < 4; x++) {
    rgba720[x * 4] = 0;
    rgba720[x * 4 + 1] = 0;
    rgba720[x * 4 + 2] = 0;
    rgba720[x * 4 + 3] = 255;
    spotWhite720[x] = 255;
  }
  for (let x = 4; x < 8; x++) {
    rgba720[x * 4] = 255;
    rgba720[x * 4 + 1] = 0;
    rgba720[x * 4 + 2] = 0;
    rgba720[x * 4 + 3] = 255;
    spotWhite720[x] = 255;
  }

  prt.appendStripFrom720(rgba720, spotWhite720, 1, 0, 0, 1);

  const blobBytes = new Uint8Array(await prt.buildBlob().arrayBuffer());
  const data = blobBytes.subarray(48);
  const bpl = 4; // 8px * 2bpp = 16 bits -> 4 bytes DWORD aligned

  // Byte 0 covers pixels 0..3 (black); Byte 1 covers pixels 4..7 (vivid red)
  const kByteBlack = data[0];
  const wByteBlack = data[bpl * 4];
  const wByteRed = data[bpl * 4 + 1];

  // Black K must stay 100% solid dot=3 across all 4 pixels (0b11_11_11_11 = 0xFF)
  assert.equal(kByteBlack, 0xff, 'Black K channel must remain full dot=3');
  // Black W must be capped well below solid 0xFF (no 100% dot=3 flood on black)
  assert.ok(wByteBlack < 0xff, `Black W dots should be capped below solid flood (got 0x${wByteBlack.toString(16)})`);
  // Vivid Red W must stay 100% solid dot=3 across all 4 pixels (0xFF)
  assert.equal(wByteRed, 0xff, 'Vivid Red W channel must remain full 100% dot=3');
});
