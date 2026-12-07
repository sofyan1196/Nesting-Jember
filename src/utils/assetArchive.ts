import type { DesignAsset } from '../types/dtf';

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function formatCmCompact(cm: number): string {
  if (!Number.isFinite(cm) || cm <= 0) return '1';
  const rounded = Math.round(cm * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, '') || '1';
}

export function stripKnownDesignExtension(rawName: string): string {
  let name = String(rawName || '').trim();
  const extPattern = /\.(png|psd|ai|pdf|svg|jpe?g|webp|tiff?)$/i;
  while (extPattern.test(name)) {
    name = name.replace(extPattern, '');
  }
  // Avoid stacking _WxHcm suffixes when an archived PNG is re-exported at a new size
  name = name.replace(/_\d+(?:\.\d+)?x\d+(?:\.\d+)?cm$/i, '');
  return name.trim();
}

export function sanitizeArchiveStem(rawName: string): string {
  const stripped = stripKnownDesignExtension(rawName);
  const cleaned = stripped
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'Desain';
}

export function buildAssetArchiveFilename(
  name: string,
  widthCm: number,
  heightCm: number
): string {
  const stem = sanitizeArchiveStem(name);
  const wLabel = formatCmCompact(widthCm);
  const hLabel = formatCmCompact(heightCm);
  return `${stem}_${wLabel}x${hLabel}cm.png`;
}

export function dedupeArchiveFilenames(filenames: string[]): string[] {
  const seen = new Map<string, number>();
  return filenames.map((raw) => {
    const key = raw.toLowerCase();
    const count = (seen.get(key) || 0) + 1;
    seen.set(key, count);
    if (count === 1) return raw;
    const dotIdx = raw.lastIndexOf('.');
    if (dotIdx > 0) {
      return `${raw.slice(0, dotIdx)}_${count}${raw.slice(dotIdx)}`;
    }
    return `${raw}_${count}`;
  });
}

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function buildPngPhysChunk(
  widthPx: number,
  heightPx: number,
  widthCm: number,
  heightCm: number
): Uint8Array {
  const safeWpx = Math.max(1, widthPx);
  const safeHpx = Math.max(1, heightPx);
  const safeWcm = Math.max(0.01, widthCm);
  const safeHcm = Math.max(0.01, heightCm);

  const ppux = Math.max(1, Math.round((safeWpx / safeWcm) * 100));
  const ppuy = Math.max(1, Math.round((safeHpx / safeHcm) * 100));

  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false); // payload length
  // 'pHYs'
  chunk[4] = 0x70;
  chunk[5] = 0x48;
  chunk[6] = 0x59;
  chunk[7] = 0x73;
  view.setUint32(8, ppux, false);
  view.setUint32(12, ppuy, false);
  chunk[16] = 1; // unit = meters

  const crc = computeCrc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);
  return chunk;
}

/**
 * Embeds a valid PNG pHYs (pixels-per-meter) chunk matching the active
 * physical cm dimensions so re-importing the PNG later preserves exact size.
 */
export function injectPngPhysDpi(
  pngBytes: Uint8Array,
  widthPx: number,
  heightPx: number,
  widthCm: number,
  heightCm: number
): Uint8Array {
  if (!hasPngSignature(pngBytes)) return pngBytes;

  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const physChunk = buildPngPhysChunk(widthPx, heightPx, widthCm, heightCm);
  const keptSlices: Uint8Array[] = [PNG_SIGNATURE];
  let physInserted = false;
  let pos = 8;

  while (pos + 12 <= pngBytes.length) {
    const len = view.getUint32(pos, false);
    const totalChunkLen = 12 + len;
    if (pos + totalChunkLen > pngBytes.length) {
      return pngBytes;
    }

    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );

    if (type === 'pHYs') {
      pos += totalChunkLen;
      continue;
    }

    if (type === 'IDAT' && !physInserted) {
      keptSlices.push(physChunk);
      physInserted = true;
    }

    keptSlices.push(pngBytes.subarray(pos, pos + totalChunkLen));

    if (type === 'IHDR' && !physInserted) {
      keptSlices.push(physChunk);
      physInserted = true;
    }

    pos += totalChunkLen;
    if (type === 'IEND') break;
  }

  if (!physInserted) {
    return pngBytes;
  }

  let totalLength = 0;
  for (const s of keptSlices) totalLength += s.length;

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const s of keptSlices) {
    out.set(s, offset);
    offset += s.length;
  }
  return out;
}

export async function exportAssetToPngBlob(
  asset: Pick<DesignAsset, 'canvas' | 'pixelWidth' | 'pixelHeight' | 'widthCm' | 'heightCm'>
): Promise<Blob> {
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    asset.canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal mengonversi desain ke file PNG.'));
    }, 'image/png');
  });

  const buffer = await rawBlob.arrayBuffer();
  const withDpi = injectPngPhysDpi(
    new Uint8Array(buffer),
    asset.pixelWidth || asset.canvas.width,
    asset.pixelHeight || asset.canvas.height,
    asset.widthCm,
    asset.heightCm
  );
  const copied = new Uint8Array(withDpi.length);
  copied.set(withDpi);
  return new Blob([copied.buffer], { type: 'image/png' });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export function cloneAssetCanvas(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  if (typeof document === 'undefined') return sourceCanvas;
  const copy = document.createElement('canvas');
  copy.width = Math.max(1, sourceCanvas.width);
  copy.height = Math.max(1, sourceCanvas.height);
  const ctx = copy.getContext('2d');
  if (ctx) {
    ctx.drawImage(sourceCanvas, 0, 0);
  }
  return copy;
}

export function cloneAssetForCanvasAppend(
  asset: DesignAsset,
  options?: {
    quantity?: number;
    canvasCloner?: (src: HTMLCanvasElement) => HTMLCanvasElement;
    idGenerator?: () => string;
  }
): DesignAsset {
  const nextId = options?.idGenerator
    ? options.idGenerator()
    : `arch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const cloner = options?.canvasCloner || cloneAssetCanvas;
  const clonedCanvas = cloner(asset.canvas);
  const nextQty =
    typeof options?.quantity === 'number'
      ? Math.max(1, Math.round(options.quantity))
      : 1;

  return {
    ...asset,
    id: nextId,
    canvas: clonedCanvas,
    quantity: nextQty,
    isPriority: undefined,
    priorityOrder: undefined,
  };
}
