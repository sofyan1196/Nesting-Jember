import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLOR_CALIBRATION_PRESETS,
  calibrateRgbToCmyk,
  calibrateRgbTuple,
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

import {
  applyCalibrationPreviewToImageData,
  calibrateRgbToCmykWithIcc,
  DEFAULT_COLOR_CALIBRATION,
} from './colorCalibration';
import { buildRgbToCmykLutFromIcc, parseIccProfile, sampleBakedRgbToCmykLut } from './iccProfile';
import { StreamingPrtBuilder } from './prtEncoder';

function buildSyntheticHs4720IccBytes(): Uint8Array {
  // Construct minimal valid ICC v4.2 CMYK->Lab profile matching HS_4720TH_8PASS_20200701.icc
  // Tags: desc (mluc), wtpt (XYZ Y=0.84436 -> L*93.6), bkpt (XYZ Y=0.03361 -> L*21.4), B2A0 (mft2 3->4, grid=2)
  const descAscii = 'HS_4720TH_8PASS_20200701.icc';
  const descPayloadSize = 28 + descAscii.length * 2;
  const descBytes = new Uint8Array(descPayloadSize);
  const descDv = new DataView(descBytes.buffer);
  descBytes.set([0x6d, 0x6c, 0x75, 0x63], 0); // 'mluc'
  descDv.setUint32(8, 1, false);
  descDv.setUint32(12, 12, false);
  descBytes.set([0x65, 0x6e, 0x55, 0x53], 16); // enUS
  descDv.setUint32(20, descAscii.length * 2, false);
  descDv.setUint32(24, 28, false);
  for (let i = 0; i < descAscii.length; i++) {
    descDv.setUint16(28 + i * 2, descAscii.charCodeAt(i), false);
  }

  const makeXyzTag = (x: number, y: number, z: number): Uint8Array => {
    const buf = new Uint8Array(20);
    const dv = new DataView(buf.buffer);
    buf.set([0x58, 0x59, 0x5a, 0x20], 0); // 'XYZ '
    dv.setInt32(8, Math.round(x * 65536), false);
    dv.setInt32(12, Math.round(y * 65536), false);
    dv.setInt32(16, Math.round(z * 65536), false);
    return buf;
  };
  const wtptBytes = makeXyzTag(0.81216, 0.84436, 0.71112);
  const bkptBytes = makeXyzTag(0.03242, 0.03361, 0.02908); // L* ≈ 21.4

  // Build mft2 B2A0 (in=3, out=4, grid=2, inE=2, outE=2, u16)
  // Identity input/output tables (2 entries per channel), CLUT simulated with washed Kmax=0.78 (51117)
  const clutPoints = 2 * 2 * 2 * 4;
  const b2aSize = 52 + 3 * 2 * 2 + clutPoints * 2 + 4 * 2 * 2;
  const b2aBytes = new Uint8Array(b2aSize);
  const b2aDv = new DataView(b2aBytes.buffer);
  b2aBytes.set([0x6d, 0x66, 0x74, 0x32], 0); // 'mft2'
  b2aBytes[8] = 3; // in=3
  b2aBytes[9] = 4; // out=4
  b2aBytes[10] = 2; // grid=2
  b2aDv.setInt32(12, 65536, false);
  b2aDv.setInt32(28, 65536, false);
  b2aDv.setInt32(44, 65536, false);
  b2aDv.setUint16(48, 2, false); // inE
  b2aDv.setUint16(50, 2, false); // outE

  let cursor = 52;
  for (let ch = 0; ch < 3; ch++) {
    b2aDv.setUint16(cursor, 0, false);
    b2aDv.setUint16(cursor + 2, 65535, false);
    cursor += 4;
  }
  for (let l = 0; l < 2; l++) {
    for (let a = 0; a < 2; a++) {
      for (let b = 0; b < 2; b++) {
        // L*=0 (darkest) -> washed K=51117 (~78% of 65535) with zero CMY
        const isDarkest = l === 0;
        b2aDv.setUint16(cursor, 0, false);
        b2aDv.setUint16(cursor + 2, 0, false);
        b2aDv.setUint16(cursor + 4, 0, false);
        b2aDv.setUint16(cursor + 6, isDarkest ? 51117 : 0, false);
        cursor += 8;
      }
    }
  }
  for (let ch = 0; ch < 4; ch++) {
    b2aDv.setUint16(cursor, 0, false);
    b2aDv.setUint16(cursor + 2, 65535, false);
    cursor += 4;
  }

  const align4 = (n: number) => (n + 3) & ~3;
  const tagCount = 4;
  const headerAndTable = 128 + 4 + tagCount * 12;
  const offDesc = align4(headerAndTable);
  const offWtpt = align4(offDesc + descBytes.length);
  const offBkpt = align4(offWtpt + wtptBytes.length);
  const offB2a0 = align4(offBkpt + bkptBytes.length);
  const totalSize = offB2a0 + b2aBytes.length;

  const icc = new Uint8Array(totalSize);
  const dv = new DataView(icc.buffer);
  dv.setUint32(0, totalSize, false);
  icc[8] = 4;
  icc[9] = 0x20; // v4.2
  icc.set([0x70, 0x72, 0x74, 0x72], 12); // prtr
  icc.set([0x43, 0x4d, 0x59, 0x4b], 16); // CMYK
  icc.set([0x4c, 0x61, 0x62, 0x20], 20); // Lab
  icc.set([0x61, 0x63, 0x73, 0x70], 36); // acsp
  dv.setUint32(128, tagCount, false);

  const writeTag = (idx: number, sig: string, off: number, size: number) => {
    const base = 132 + idx * 12;
    for (let i = 0; i < 4; i++) icc[base + i] = sig.charCodeAt(i);
    dv.setUint32(base + 4, off, false);
    dv.setUint32(base + 8, size, false);
  };
  writeTag(0, 'desc', offDesc, descBytes.length);
  writeTag(1, 'wtpt', offWtpt, wtptBytes.length);
  writeTag(2, 'bkpt', offBkpt, bkptBytes.length);
  writeTag(3, 'B2A0', offB2a0, b2aBytes.length);

  icc.set(descBytes, offDesc);
  icc.set(wtptBytes, offWtpt);
  icc.set(bkptBytes, offBkpt);
  icc.set(b2aBytes, offB2a0);
  return icc;
}

test('parseIccProfile extracts bkpt L*≈21.4 and buildRgbToCmykLutFromIcc locks solid black K=255 even on washed B2A0 LUT', () => {
  const iccBytes = buildSyntheticHs4720IccBytes();
  const parsed = parseIccProfile(iccBytes, 'HS_4720TH_8PASS_20200701.icc');
  assert.equal(parsed.valid, true);
  assert.ok(parsed.meta);
  assert.equal(parsed.meta.passes, 8);
  assert.equal(parsed.meta.qualityMode, '720x2400_8p');
  assert.ok(
    parsed.meta.blackPointLStar !== undefined &&
      parsed.meta.blackPointLStar > 20.5 &&
      parsed.meta.blackPointLStar < 22.5,
    `Expected blackPointLStar ≈ 21.4, got ${parsed.meta.blackPointLStar}`
  );

  const lut = buildRgbToCmykLutFromIcc(iccBytes);
  assert.ok(lut);
  assert.equal(sampleBakedRgbToCmykLut(lut, 0, 0, 0)[3], 255);
  assert.deepEqual(sampleBakedRgbToCmykLut(lut, 255, 255, 255), [0, 0, 0, 0]);
});

test('richBlackMode boosts solid/near blacks to DTF Rich Black (C+M+Y+K) with and without ICC while keeping white & colors clean', () => {
  const richCfg = {
    ...DEFAULT_COLOR_CALIBRATION,
    enabled: true,
    richBlackMode: 'rich_dtf' as const,
  };
  const ultraCfg = {
    ...DEFAULT_COLOR_CALIBRATION,
    enabled: true,
    richBlackMode: 'ultra_rich' as const,
  };

  const [rc, rm, ry, rk] = calibrateRgbToCmyk(0, 0, 0, richCfg);
  assert.equal(rk, 255);
  assert.ok(rc >= 115 && rm >= 90 && ry >= 90);

  const [uc, um, uy, uk] = calibrateRgbToCmyk(0, 0, 0, ultraCfg);
  assert.equal(uk, 255);
  assert.ok(uc >= 140 && um >= 115 && uy >= 115);

  // Pure white and vivid colors stay clean
  assert.deepEqual(calibrateRgbToCmyk(255, 255, 255, richCfg), [0, 0, 0, 0]);
  assert.deepEqual(calibrateRgbToCmyk(255, 0, 0, richCfg), [0, 255, 255, 0]);
  const [skC, skM, skY, skK] = calibrateRgbToCmyk(233, 174, 149, richCfg);
  assert.equal(skK, 0);
  assert.ok(skC < 35 && skM > 60 && skY > 90);

  // Even when a washed-out ICC B2A0 outputs K=195 and CMY=0, rich_dtf lifts to full Rich Black
  const [ic, im, iy, ik] = calibrateRgbToCmykWithIcc(
    0,
    0,
    0,
    richCfg,
    () => [0, 0, 0, 195]
  );
  assert.equal(ik, 255);
  assert.ok(ic >= 115 && im >= 90 && iy >= 90);
});

test('applyCalibrationPreviewToImageData differentiates Pure K100 baseline vs Rich Black calibrated output', () => {
  const iccBytes = buildSyntheticHs4720IccBytes();
  const parsed = parseIccProfile(iccBytes, 'HS_4720TH_8PASS_20200701.icc');
  const lut = buildRgbToCmykLutFromIcc(iccBytes);
  const cfg = {
    ...DEFAULT_COLOR_CALIBRATION,
    enabled: true,
    iccMode: 'custom_icc' as const,
    richBlackMode: 'rich_dtf' as const,
    customIccMeta: parsed.meta ?? null,
  };

  const basePx = new Uint8ClampedArray([0, 0, 0, 255]);
  const calPx = new Uint8ClampedArray([0, 0, 0, 255]);
  applyCalibrationPreviewToImageData(basePx, cfg, lut, 'baseline');
  applyCalibrationPreviewToImageData(calPx, cfg, lut, 'calibrated');

  assert.ok(basePx[0] >= 30, `Baseline K100 soft-proof should look lighter (${basePx[0]})`);
  assert.ok(calPx[0] <= 12, `Rich Black soft-proof should look deep jet black (${calPx[0]})`);
});

test('StreamingPrtBuilder emits solid dot=3 for K and active CMY ink on Rich Black while keeping white pixels blank', async () => {
  const prt = new StreamingPrtBuilder({
    widthPx: 4,
    heightPx: 1,
    xDpi: 720,
    yDpi: 600,
    passes: 2,
    useColorCorrection: true,
    colorCalibration: {
      ...DEFAULT_COLOR_CALIBRATION,
      enabled: true,
      richBlackMode: 'rich_dtf',
    },
  });
  // Pixel 0: Pure black RGBA(0,0,0,255) + W=255; Pixels 1..3: Empty transparent background
  const rgba720 = new Uint8ClampedArray([
    0, 0, 0, 255,
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, 0, 0,
  ]);
  const spotWhite720 = new Uint8Array([255, 0, 0, 0]);
  prt.appendStripFrom720(rgba720, spotWhite720, 1, 0, 0, 1);

  const blobBytes = new Uint8Array(await prt.buildBlob().arrayBuffer());
  const headerLen = 48;
  const bpl = 4; // 4px * 2bpp rounded to 32-bit DWORD
  const data = blobBytes.subarray(headerLen);
  const kPixel0Dot = (data[0] >> 6) & 0x03;
  const cPixel0Dot = (data[bpl] >> 6) & 0x03;
  const mPixel0Dot = (data[bpl * 2] >> 6) & 0x03;
  const yPixel0Dot = (data[bpl * 3] >> 6) & 0x03;
  const wPixel0Dot = (data[bpl * 4] >> 6) & 0x03;

  assert.equal(kPixel0Dot, 3, 'K channel at Rich Black must emit full dot=3');
  assert.equal(wPixel0Dot, 3, 'W channel must emit full dot=3');
  assert.ok(cPixel0Dot > 0 && mPixel0Dot > 0 && yPixel0Dot > 0, 'Rich Black backs K with CMY dots');
  assert.equal(data[0] & 0x3f, 0, 'Empty background pixels must stay zero-dot');
});

test('Illustrator RGB/Preview K100 [48,41,43] normalizes to [0,0,0] and Vivid/Bright calibration preserves jet black in TIFF RGB + W1', async () => {
  assert.deepEqual(normalizeCmykDecodedPixel(48, 41, 43), [0, 0, 0]);
  assert.deepEqual(rgbToCleanDtfCmyk(48, 41, 43), [0, 0, 0, 255]);

  const vividCfg = {
    ...COLOR_CALIBRATION_PRESETS.dtf_vivid.patch,
    iccMode: 'built_in_srgb' as const,
    richBlackMode: 'rich_dtf' as const,
    customIccMeta: null,
  };
  const brightSkinCfg = {
    ...COLOR_CALIBRATION_PRESETS.dtf_bright_skin.patch,
    iccMode: 'built_in_srgb' as const,
    richBlackMode: 'off' as const,
    customIccMeta: null,
  };

  assert.deepEqual(calibrateRgbTuple(0, 0, 0, vividCfg), [0, 0, 0]);
  assert.deepEqual(calibrateRgbTuple(0, 0, 0, brightSkinCfg), [0, 0, 0]);
  assert.deepEqual(calibrateRgbTuple(48, 41, 43, vividCfg), [0, 0, 0]);

  const [skR] = calibrateRgbTuple(233, 174, 149, brightSkinCfg);
  assert.ok(skR >= 233);

  const builder = new StreamingTiffBuilder({
    width: 2,
    height: 1,
    dpi: 300,
    colorMode: 'rgb_w1',
    spotChannelName: 'Spot_white',
    spotPolarity: 'photoshop_inverted',
    colorCalibration: vividCfg,
  });
  const rgba = new Uint8ClampedArray([
    48, 41, 43, 255,
    0, 0, 0, 255,
  ]);
  builder.appendStrip(rgba, new Uint8Array([255, 255]), 1, 0);
  const bytes = new Uint8Array(await builder.buildBlob().arrayBuffer());
  assert.deepEqual(Array.from(bytes.subarray(bytes.length - 8)), [
    0, 0, 0, 0,
    0, 0, 0, 0,
  ]);
});

import { createBuiltInSrgbIccProfile } from './iccProfile';

test('Repeat-order parity: normalizeCmykDecodedPixel leaves 75% gray, shield gray, and muted dark tones untouched', () => {
  const unchangedSamples: Array<[string, [number, number, number]]> = [
    ['75% dark gray', [64, 64, 64]],
    ['Speaker cone mid-dark gray', [88, 80, 77]],
    ['Shield gray', [104, 102, 103]],
    ['Dark olive muted tone', [70, 75, 45]],
    ['Dark navy slate', [45, 58, 82]],
    ['Lime green', [182, 212, 51]],
    ['Skin tone', [233, 174, 149]],
  ];

  for (const [label, rgb] of unchangedSamples) {
    assert.deepEqual(
      normalizeCmykDecodedPixel(rgb[0], rgb[1], rgb[2]),
      rgb,
      `${label} RGB(${rgb.join(',')}) must remain identical for repeat orders`
    );
  }
});

test('Repeat-order parity: StreamingTiffBuilder rgb_w1 in Neutral mode outputs bit-exact RGB pixels and valid sRGB IEC61966-2.1 TRC', async () => {
  const srgbIcc = createBuiltInSrgbIccProfile();
  const parsedSrgb = parseIccProfile(srgbIcc, 'sRGB.icc');
  assert.equal(parsedSrgb.valid, true);
  assert.equal(parsedSrgb.meta?.colorSpace, 'RGB');
  assert.ok(srgbIcc.byteLength > 6000, 'Built-in sRGB ICC should contain 1024-entry piecewise curv LUTs');

  const builder = new StreamingTiffBuilder({
    width: 4,
    height: 1,
    dpi: 300,
    colorMode: 'rgb_w1',
    spotChannelName: 'Spot_white',
    spotPolarity: 'photoshop_inverted',
    colorCalibration: DEFAULT_COLOR_CALIBRATION,
    iccProfileBytes: srgbIcc,
  });
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    64, 64, 64, 255,
    182, 212, 51, 255,
    233, 174, 149, 255,
  ]);
  builder.appendStrip(rgba, new Uint8Array([255, 255, 255, 0]), 1, 0);
  const bytes = new Uint8Array(await builder.buildBlob().arrayBuffer());
  assert.deepEqual(Array.from(bytes.subarray(bytes.length - 16)), [
    0, 0, 0, 0,
    64, 64, 64, 0,
    182, 212, 51, 0,
    233, 174, 149, 255,
  ]);
});

test('buildRgbToCmykLutFromIcc prefers B2A1 over B2A0 and cleans stray K/mud on bright primaries', () => {
  // Build a synthetic ICC containing BOTH B2A0 (muddy perceptual) and B2A1 (relative colorimetric with minor K/C)
  const makeB2aMft2 = (c16: number, m16: number, y16: number, k16: number): Uint8Array => {
    const sz = 52 + 3 * 2 * 2 + 2 * 2 * 2 * 4 * 2 + 4 * 2 * 2;
    const b = new Uint8Array(sz);
    const dv = new DataView(b.buffer);
    b.set([0x6d, 0x66, 0x74, 0x32], 0);
    b[8] = 3;
    b[9] = 4;
    b[10] = 2;
    dv.setInt32(12, 65536, false);
    dv.setInt32(28, 65536, false);
    dv.setInt32(44, 65536, false);
    dv.setUint16(48, 2, false);
    dv.setUint16(50, 2, false);
    let cur = 52;
    for (let i = 0; i < 3; i++) {
      dv.setUint16(cur, 0, false);
      dv.setUint16(cur + 2, 65535, false);
      cur += 4;
    }
    for (let l = 0; l < 2; l++) {
      for (let a = 0; a < 2; a++) {
        for (let bb = 0; bb < 2; bb++) {
          dv.setUint16(cur, c16, false);
          dv.setUint16(cur + 2, m16, false);
          dv.setUint16(cur + 4, y16, false);
          dv.setUint16(cur + 6, l === 0 ? 52000 : k16, false);
          cur += 8;
        }
      }
    }
    for (let i = 0; i < 4; i++) {
      dv.setUint16(cur, 0, false);
      dv.setUint16(cur + 2, 65535, false);
      cur += 4;
    }
    return b;
  };

  // B2A0: heavy muddy CMYK; B2A1: yellow with minor C=12/255, K=20/255 contamination
  const b2a0 = makeB2aMft2(16000, 18000, 50000, 15000);
  const b2a1 = makeB2aMft2(3000, 0, 65535, 5100);
  const align4 = (n: number) => (n + 3) & ~3;
  const off0 = align4(128 + 4 + 2 * 12);
  const off1 = align4(off0 + b2a0.length);
  const icc = new Uint8Array(off1 + b2a1.length);
  const dv = new DataView(icc.buffer);
  dv.setUint32(0, icc.length, false);
  icc[8] = 4;
  icc[9] = 0x20;
  icc.set([0x70, 0x72, 0x74, 0x72], 12);
  icc.set([0x43, 0x4d, 0x59, 0x4b], 16);
  icc.set([0x4c, 0x61, 0x62, 0x20], 20);
  icc.set([0x61, 0x63, 0x73, 0x70], 36);
  dv.setUint32(128, 2, false);
  const writeTag = (idx: number, sig: string, off: number, len: number) => {
    const base = 132 + idx * 12;
    for (let i = 0; i < 4; i++) icc[base + i] = sig.charCodeAt(i);
    dv.setUint32(base + 4, off, false);
    dv.setUint32(base + 8, len, false);
  };
  writeTag(0, 'B2A0', off0, b2a0.length);
  writeTag(1, 'B2A1', off1, b2a1.length);
  icc.set(b2a0, off0);
  icc.set(b2a1, off1);

  const lut = buildRgbToCmykLutFromIcc(icc);
  assert.ok(lut);
  assert.equal(lut.tagUsed, 'B2A1');

  // Bright yellow (255,242,0) must have stray K & C dust cleaned to 0 while Y stays full
  const [c, m, y, k] = sampleBakedRgbToCmykLut(lut, 255, 242, 0);
  assert.equal(c, 0, `Expected stray Cyan=0 on bright yellow, got ${c}`);
  assert.equal(m, 0);
  assert.equal(y, 255);
  assert.equal(k, 0, `Expected stray K=0 on bright yellow, got ${k}`);

  // Pure white remains zero ink
  assert.deepEqual(Array.from(sampleBakedRgbToCmykLut(lut, 255, 255, 255)), [0, 0, 0, 0]);
});

test('StreamingPrtBuilder calibrated midtone dot-gain avoids flooding medium/large dots on light ~42% Cyan', async () => {
  // Light bright cyan (#00F0FF -> ~42% Cyan via calibrated LUT) should fire dot=1 (small droplets), not dot=2/3 flood
  const size = 2;
  const data = new Uint8Array(size * size * size * 4);
  for (let i = 0; i < size * size * size; i++) {
    data[i * 4] = 108; // ~42% Cyan
  }
  const prt = new StreamingPrtBuilder({
    widthPx: 4,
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
    iccLut: { size, data, tagUsed: 'B2A1' },
  });
  const rgba = new Uint8ClampedArray([
    0, 240, 255, 255,
    0, 240, 255, 255,
    0, 240, 255, 255,
    0, 240, 255, 255,
  ]);
  prt.appendStripFrom720(rgba, new Uint8Array([255, 255, 255, 255]), 1, 0, 0, 1);
  const bytes = new Uint8Array(await prt.buildBlob().arrayBuffer());
  const cByte = bytes[48 + 4]; // bpl = 4 -> C channel at offset 4
  const cDots = [
    (cByte >> 6) & 0x03,
    (cByte >> 4) & 0x03,
    (cByte >> 2) & 0x03,
    cByte & 0x03,
  ];
  assert.ok(
    cDots.every((d) => d <= 1) && cDots.some((d) => d === 1),
    `Expected light ~42% Cyan to use small dot=1 drops instead of medium/large flood, got dots=${cDots.join(',')}`
  );
});


