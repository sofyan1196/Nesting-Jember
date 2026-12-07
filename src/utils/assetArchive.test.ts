import test from 'node:test';
import assert from 'node:assert/strict';
import type { DesignAsset } from '../types/dtf';
import {
  buildAssetArchiveFilename,
  cloneAssetForCanvasAppend,
  computeCrc32,
  dedupeArchiveFilenames,
  formatCmCompact,
  injectPngPhysDpi,
} from './assetArchive';

function buildMinimalPngBytes(withExistingPhys = false): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crc = computeCrc32(out.subarray(4, 8 + data.length));
    view.setUint32(8 + data.length, crc, false);
    return out;
  };

  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, 1200, false);
  ihdrView.setUint32(4, 1500, false);
  ihdrData[8] = 8;
  ihdrData[9] = 6;
  const ihdr = makeChunk('IHDR', ihdrData);

  const physData = new Uint8Array(9);
  const physView = new DataView(physData.buffer);
  physView.setUint32(0, 2835, false);
  physView.setUint32(4, 2835, false);
  physData[8] = 1;
  const oldPhys = makeChunk('pHYs', physData);

  const idat = makeChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]));
  const iend = makeChunk('IEND', new Uint8Array(0));

  const chunks = withExistingPhys ? [sig, ihdr, oldPhys, idat, iend] : [sig, ihdr, idat, iend];
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function parsePngChunks(bytes: Uint8Array): Array<{ type: string; data: Uint8Array; crcValid: boolean }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Array<{ type: string; data: Uint8Array; crcValid: boolean }> = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7]
    );
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    const expectedCrc = view.getUint32(pos + 8 + len, false);
    const actualCrc = computeCrc32(bytes.subarray(pos + 4, pos + 8 + len));
    chunks.push({ type, data, crcValid: expectedCrc === actualCrc });
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  return chunks;
}

test('formatCmCompact trims trailing zeros cleanly', () => {
  assert.equal(formatCmCompact(10), '10');
  assert.equal(formatCmCompact(10.0), '10');
  assert.equal(formatCmCompact(10.5), '10.5');
  assert.equal(formatCmCompact(12.254), '12.25');
});

test('buildAssetArchiveFilename outputs NamaAsli_LxTcm.png and sanitizes paths', () => {
  assert.equal(buildAssetArchiveFilename('Logo.psd', 10, 12), 'Logo_10x12cm.png');
  assert.equal(
    buildAssetArchiveFilename('Backprint Tokyo?.ai', 28.5, 34),
    'Backprint_Tokyo_28.5x34cm.png'
  );
  assert.equal(
    buildAssetArchiveFilename('Logo_10x12cm.png', 15, 18),
    'Logo_15x18cm.png'
  );
  assert.equal(buildAssetArchiveFilename('   ', 8, 9), 'Desain_8x9cm.png');
});

test('dedupeArchiveFilenames appends numeric suffixes to duplicate names', () => {
  assert.deepEqual(
    dedupeArchiveFilenames(['Logo_10x12cm.png', 'Logo_10x12cm.png', 'Dada_8x8cm.png']),
    ['Logo_10x12cm.png', 'Logo_10x12cm_2.png', 'Dada_8x8cm.png']
  );
});

test('injectPngPhysDpi embeds valid pHYs chunk with exact physical DPI and CRC', () => {
  const base = buildMinimalPngBytes(true);
  // 1181 px across 10 cm -> 11810 px/m (~300 DPI)
  const injected = injectPngPhysDpi(base, 1181, 1417, 10, 12);
  const chunks = parsePngChunks(injected);

  assert.equal(chunks[0].type, 'IHDR');
  assert.equal(chunks[1].type, 'pHYs');
  assert.equal(chunks.filter((c) => c.type === 'pHYs').length, 1);
  assert.ok(chunks.every((c) => c.crcValid));

  const physView = new DataView(
    chunks[1].data.buffer,
    chunks[1].data.byteOffset,
    chunks[1].data.byteLength
  );
  assert.equal(physView.getUint32(0, false), 11810);
  assert.equal(physView.getUint32(4, false), 11808);
  assert.equal(chunks[1].data[8], 1);
});

test('cloneAssetForCanvasAppend allocates a fresh unique ID and clears old Express flags', () => {
  const source: DesignAsset = {
    id: 'orig_123',
    name: 'Logo.png',
    sourceFormat: 'png',
    pixelWidth: 1181,
    pixelHeight: 1417,
    sourceDpi: 300,
    widthCm: 10,
    heightCm: 12,
    lockAspect: true,
    quantity: 5,
    previewUrl: 'data:image/png;base64,abc',
    canvas: {} as HTMLCanvasElement,
    hasTransparency: true,
    isPriority: true,
    priorityOrder: 2,
  };

  const singlePick = cloneAssetForCanvasAppend(source, {
    canvasCloner: (c) => c,
    idGenerator: () => 'arch_new_1',
  });
  assert.equal(singlePick.id, 'arch_new_1');
  assert.notEqual(singlePick.id, source.id);
  assert.equal(singlePick.quantity, 1);
  assert.equal(singlePick.isPriority, undefined);
  assert.equal(singlePick.priorityOrder, undefined);
  assert.equal(singlePick.widthCm, 10);
  assert.equal(singlePick.heightCm, 12);

  const bulkPick = cloneAssetForCanvasAppend(source, {
    quantity: source.quantity,
    canvasCloner: (c) => c,
    idGenerator: () => 'arch_new_2',
  });
  assert.equal(bulkPick.quantity, 5);
});
