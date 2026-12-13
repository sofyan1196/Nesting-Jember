import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContourCutLoopsFromRgba } from './contourCutPath';

function makeRgbaBuffer(
  width: number,
  height: number,
  fillFn: (x: number, y: number) => number
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = fillFn(x, y);
      const idx = (y * width + x) * 4;
      rgba[idx] = 255;
      rgba[idx + 1] = 80;
      rgba[idx + 2] = 40;
      rgba[idx + 3] = a;
    }
  }
  return rgba;
}

test('extractContourCutLoopsFromRgba returns empty array for completely transparent artwork', () => {
  const rgba = makeRgbaBuffer(64, 64, () => 0);
  const loops = extractContourCutLoopsFromRgba({
    rgba,
    width: 64,
    height: 64,
    physicalWidthCm: 10,
    physicalHeightCm: 10,
    offsetMm: 2,
  });
  assert.equal(loops.length, 0);
});

test('extractContourCutLoopsFromRgba follows circular shape instead of square bounding box and fills interior donut holes', () => {
  const w = 100;
  const h = 100;
  const rgba = makeRgbaBuffer(w, h, (x, y) => {
    const dx = x - 50;
    const dy = y - 50;
    const dist = Math.hypot(dx, dy);
    // Donut ring: outer radius 32, inner hole radius 14
    return dist <= 32 && dist >= 14 ? 255 : 0;
  });

  const loops = extractContourCutLoopsFromRgba({
    rgba,
    width: w,
    height: h,
    physicalWidthCm: 10,
    physicalHeightCm: 10,
    offsetMm: 2,
  });

  // Interior hole is filled so only the outer contour envelope is traced
  assert.equal(loops.length, 1);
  const ring = loops[0];
  assert.ok(ring.length >= 12);

  // Corner of the bounding box (0.18, 0.18) must NOT appear inside a circular contour
  // All contour points should stay roughly radius ~0.34 from center (0.5, 0.5)
  for (const pt of ring) {
    const r = Math.hypot(pt.xNorm - 0.5, pt.yNorm - 0.5);
    assert.ok(r > 0.28 && r < 0.42, `Expected circular radius near 0.34, got ${r.toFixed(3)}`);
  }
});

test('extractContourCutLoopsFromRgba follows concave L-shape contour and expands outward with larger offsetMm', () => {
  const w = 100;
  const h = 100;
  const rgba = makeRgbaBuffer(w, h, (x, y) => {
    const inLeftBar = x >= 15 && x <= 38 && y >= 15 && y <= 85;
    const inBottomBar = x >= 15 && x <= 85 && y >= 62 && y <= 85;
    return inLeftBar || inBottomBar ? 255 : 0;
  });

  const loopsTight = extractContourCutLoopsFromRgba({
    rgba,
    width: w,
    height: h,
    physicalWidthCm: 10,
    physicalHeightCm: 10,
    offsetMm: 1,
  });
  const loopsWide = extractContourCutLoopsFromRgba({
    rgba,
    width: w,
    height: h,
    physicalWidthCm: 10,
    physicalHeightCm: 10,
    offsetMm: 5,
  });

  assert.equal(loopsTight.length, 1);
  assert.equal(loopsWide.length, 1);

  // Concave upper-right notch (0.75, 0.25) must remain outside the L-shape contour
  const hasPointNearNotch = loopsTight[0].some(
    (p) => p.xNorm > 0.65 && p.yNorm < 0.4
  );
  assert.equal(hasPointNearNotch, false);

  // Wider offsetMm produces a strictly wider bounding span
  const minXTight = Math.min(...loopsTight[0].map((p) => p.xNorm));
  const minXWide = Math.min(...loopsWide[0].map((p) => p.xNorm));
  assert.ok(minXWide < minXTight, `Expected wider offset minX (${minXWide}) < tight (${minXTight})`);
});
