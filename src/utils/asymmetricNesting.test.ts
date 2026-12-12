import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { DesignAsset, PlacedItem, RollConfig } from '../types/dtf';
import { runAutoNesting } from './nestingEngine';

const IMAGE5_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/O783083_W588610_12-12_14-03_Depan_DTFLogo__25x6__22___Artboard_3_25.06x37.59cm_20fc9738.png'
);

interface RawRgbaCanvas {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  getContext: () => null;
}

function decodePngAlphaCanvas(filePath: string): RawRgbaCanvas {
  const buf = fs.readFileSync(filePath);
  let offset = 8; // skip PNG signature
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idatChunks: Buffer[] = [];

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  assert.equal(bitDepth, 8);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const recon = new Uint8Array(height * stride);

  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[rowIn + x];
      const left = x >= bpp ? recon[rowOut + x - bpp] : 0;
      const up = y > 0 ? recon[rowOut - stride + x] : 0;
      const upLeft = x >= bpp && y > 0 ? recon[rowOut - stride + x - bpp] : 0;
      let val = cur;
      if (filter === 1) val = (cur + left) & 0xff;
      else if (filter === 2) val = (cur + up) & 0xff;
      else if (filter === 3) val = (cur + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (cur + paeth(left, up, upLeft)) & 0xff;
      recon[rowOut + x] = val;
    }
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (bpp === 4) {
      rgba[i * 4] = recon[i * 4];
      rgba[i * 4 + 1] = recon[i * 4 + 1];
      rgba[i * 4 + 2] = recon[i * 4 + 2];
      rgba[i * 4 + 3] = recon[i * 4 + 3];
    } else if (bpp === 2) {
      rgba[i * 4 + 3] = recon[i * 2 + 1];
    } else {
      rgba[i * 4 + 3] = 255;
    }
  }

  return { width, height, rgba, getContext: () => null };
}

function withMockCanvasDocument<T>(fn: () => T): T {
  const prevDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => {
      assert.equal(tag, 'canvas');
      const canvasObj: {
        width: number;
        height: number;
        rgba: Uint8ClampedArray;
        getContext: () => unknown;
      } = {
        width: 0,
        height: 0,
        rgba: new Uint8ClampedArray(0),
        getContext: () => {
          let tx = 0;
          let ty = 0;
          let rot = 0;
          const stack: Array<{ tx: number; ty: number; rot: number }> = [];
          return {
            imageSmoothingEnabled: true,
            imageSmoothingQuality: 'medium',
            save() {
              stack.push({ tx, ty, rot });
            },
            restore() {
              const s = stack.pop();
              if (s) {
                tx = s.tx;
                ty = s.ty;
                rot = s.rot;
              }
            },
            translate(x: number, y: number) {
              tx += x;
              ty += y;
            },
            rotate(rad: number) {
              rot += rad;
            },
            drawImage(
              src: RawRgbaCanvas,
              dx: number,
              dy: number,
              dw: number,
              dh: number
            ) {
              const dstW = canvasObj.width;
              const dstH = canvasObj.height;
              if (canvasObj.rgba.length !== dstW * dstH * 4) {
                canvasObj.rgba = new Uint8ClampedArray(dstW * dstH * 4);
              }
              const cos = Math.cos(-rot);
              const sin = Math.sin(-rot);
              const srcW = src.width;
              const srcH = src.height;
              const srcRgba = src.rgba;
              const dstRgba = canvasObj.rgba;

              for (let y = 0; y < dstH; y++) {
                const vy = y + 0.5 - ty;
                for (let x = 0; x < dstW; x++) {
                  const vx = x + 0.5 - tx;
                  const lx = vx * cos - vy * sin;
                  const ly = vx * sin + vy * cos;
                  const u = (lx - dx) / dw;
                  const v = (ly - dy) / dh;
                  if (u >= 0 && u < 1 && v >= 0 && v < 1) {
                    const sx = Math.min(srcW - 1, Math.max(0, Math.floor(u * srcW)));
                    const sy = Math.min(srcH - 1, Math.max(0, Math.floor(v * srcH)));
                    const si = (sy * srcW + sx) * 4;
                    const di = (y * dstW + x) * 4;
                    dstRgba[di] = srcRgba[si];
                    dstRgba[di + 1] = srcRgba[si + 1];
                    dstRgba[di + 2] = srcRgba[si + 2];
                    dstRgba[di + 3] = srcRgba[si + 3];
                  }
                }
              }
            },
            getImageData(_sx: number, _sy: number, w: number, h: number) {
              return { data: canvasObj.rgba.subarray(0, w * h * 4) };
            },
          };
        },
      };
      return canvasObj;
    },
  };

  try {
    return fn();
  } finally {
    (globalThis as { document?: unknown }).document = prevDocument;
  }
}

function getMaxUsedBottomCm(items: PlacedItem[]): number {
  return items.reduce((m, it) => Math.max(m, it.yCm + it.heightCm), 0);
}

function assertNoBoxOverlap(items: PlacedItem[], tol = 0.02): void {
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (a.sheetIndex !== b.sheetIndex) continue;
      const overlapX = a.xCm < b.xCm + b.widthCm - tol && a.xCm + a.widthCm > b.xCm + tol;
      const overlapY = a.yCm < b.yCm + b.heightCm - tol && a.yCm + a.heightCm > b.yCm + tol;
      assert.equal(
        overlapX && overlapY,
        false,
        `Items ${a.id} and ${b.id} overlap on sheet ${a.sheetIndex}`
      );
    }
  }
}

const IMAGE5_ROLL: RollConfig = {
  presetName: '57x100',
  widthCm: 57,
  lengthCm: 100,
  autoExtendLength: false,
  fitToObjects: false,
  compactRepeatMode: true,
  marginCm: 0.3,
  gapCm: 0.3,
  allowRotation: true,
  packingMode: 'fast_box',
  pricePerMeterIdr: 35000,
};

function makeImage5Asset(quantity: number, canvas: RawRgbaCanvas): DesignAsset {
  return {
    id: `img5_qty_${quantity}`,
    name: 'SafetyRidingUNEJ_25.06x37.59.png',
    sourceFormat: 'png',
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
    sourceDpi: 189,
    widthCm: 25.06,
    heightCm: 37.59,
    lockAspect: true,
    quantity,
    previewUrl: '',
    canvas: canvas as unknown as HTMLCanvasElement,
    hasTransparency: true,
  };
}

test('fast_box (Kotak Presisi) pairs 25.06x37.59 side-by-side instead of locking into single-column 90deg strip', () => {
  const dummyCanvas = { width: 100, height: 150, rgba: new Uint8ClampedArray(0), getContext: () => null };

  // qty = 2 -> two upright items side-by-side (~38 cm), NOT stacked 90deg (~51 cm)
  const res2 = runAutoNesting([makeImage5Asset(2, dummyCanvas)], IMAGE5_ROLL, [], [], true, {});
  assert.equal(res2.unplacedCount, 0);
  assertNoBoxOverlap(res2.placedItems);
  assert.ok(
    getMaxUsedBottomCm(res2.placedItems) <= 38.5,
    `Expected qty=2 bottom <= 38.5 cm, got ${getMaxUsedBottomCm(res2.placedItems)}`
  );

  // qty = 3 -> down from old ~88 cm to <= 64 cm
  const res3 = runAutoNesting([makeImage5Asset(3, dummyCanvas)], IMAGE5_ROLL, [], [], true, {});
  assert.equal(res3.unplacedCount, 0);
  assertNoBoxOverlap(res3.placedItems);
  assert.ok(
    getMaxUsedBottomCm(res3.placedItems) <= 64.0,
    `Expected qty=3 bottom <= 64.0 cm (was ~88 cm), got ${getMaxUsedBottomCm(res3.placedItems)}`
  );

  // qty = 4 -> all 4 fit cleanly in 2x2 on 1 panel (~75.8 cm) instead of overflowing to Panel 2
  const res4 = runAutoNesting([makeImage5Asset(4, dummyCanvas)], IMAGE5_ROLL, [], [], true, {});
  assert.equal(res4.unplacedCount, 0);
  assertNoBoxOverlap(res4.placedItems);
  assert.equal(new Set(res4.placedItems.map((i) => i.sheetIndex)).size, 1);
  assert.ok(
    getMaxUsedBottomCm(res4.placedItems) <= 77.0,
    `Expected qty=4 bottom <= 77.0 cm on 1 panel, got ${getMaxUsedBottomCm(res4.placedItems)}`
  );
});

test('contour & pro_nest pack real Image 5 silhouette in compact column-interlocking layout across qty=2,3,4,5', () => {
  const realCanvas = decodePngAlphaCanvas(IMAGE5_PATH);

  withMockCanvasDocument(() => {
    for (const mode of ['contour', 'pro_nest'] as const) {
      const roll: RollConfig = { ...IMAGE5_ROLL, packingMode: mode };

      // qty = 2: side-by-side <= 38.5 cm
      const res2 = runAutoNesting([makeImage5Asset(2, realCanvas)], roll, [], [], true, {});
      assert.equal(res2.unplacedCount, 0);
      const b2 = getMaxUsedBottomCm(res2.placedItems);
      assert.ok(b2 <= 38.5, `${mode} qty=2 expected <= 38.5 cm, got ${b2.toFixed(2)} cm`);

      // qty = 3: compact <= 58.0 cm (vs old ~62-63 cm)
      const res3 = runAutoNesting([makeImage5Asset(3, realCanvas)], roll, [], [], true, {});
      assert.equal(res3.unplacedCount, 0);
      const b3 = getMaxUsedBottomCm(res3.placedItems);
      assert.ok(b3 <= 58.0, `${mode} qty=3 expected <= 58.0 cm, got ${b3.toFixed(2)} cm`);

      // qty = 4: compact <= 72.5 cm (vs old ~79.5 cm)
      const res4 = runAutoNesting([makeImage5Asset(4, realCanvas)], roll, [], [], true, {});
      assert.equal(res4.unplacedCount, 0);
      const b4 = getMaxUsedBottomCm(res4.placedItems);
      assert.ok(b4 <= 72.5, `${mode} qty=4 expected <= 72.5 cm, got ${b4.toFixed(2)} cm`);

      // qty = 5: fits ALL 5 on 1 single 100cm panel (old greedy capped at 4/panel!)
      const res5 = runAutoNesting([makeImage5Asset(5, realCanvas)], roll, [], [], true, {});
      assert.equal(res5.unplacedCount, 0);
      assert.equal(
        new Set(res5.placedItems.map((i) => i.sheetIndex)).size,
        1,
        `${mode} qty=5 must fit all 5 items on 1 panel`
      );
      const b5 = getMaxUsedBottomCm(res5.placedItems);
      assert.ok(b5 <= 95.0, `${mode} qty=5 expected <= 95.0 cm, got ${b5.toFixed(2)} cm`);

      // qty = 10 with compactRepeatMode -> 5 pcs/panel x 2 repeats on 1 master panel
      const res10 = runAutoNesting([makeImage5Asset(10, realCanvas)], roll, [], [], true, {});
      assert.equal(res10.unplacedCount, 0);
      assert.equal(new Set(res10.placedItems.map((i) => i.sheetIndex)).size, 1);
      assert.equal(res10.panelRepeatCounts[0], 2);
      assert.equal(res10.placedItems.length, 5);
    }
  });
});
