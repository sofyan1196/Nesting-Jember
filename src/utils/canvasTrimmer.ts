export interface TrimBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  isEmpty: boolean;
  hasPadding: boolean;
}

let cachedWebpSupport: boolean | null = null;
function supportsWebpDataUrl(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

export function makeThumbUrl(canvas: HTMLCanvasElement, maxThumb = 220): string {
  const scale = Math.min(1, maxThumb / Math.max(1, Math.max(canvas.width, canvas.height)));
  const thumb = document.createElement('canvas');
  thumb.width = Math.max(1, Math.round(canvas.width * scale));
  thumb.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = thumb.getContext('2d');
  if (ctx) {
    ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  }
  return supportsWebpDataUrl()
    ? thumb.toDataURL('image/webp', 0.88)
    : thumb.toDataURL('image/png');
}

export function computeTrimBounds(
  canvas: HTMLCanvasElement,
  alphaThreshold = 8
): TrimBounds {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w === 0 || h === 0) {
    return { x: 0, y: 0, width: w, height: h, isEmpty: true, hasPadding: false };
  }

  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width: w, height: h, isEmpty: true, hasPadding: false };
  }

  // Keep 1px micro-padding if available to preserve anti-aliased edges
  const padMinX = Math.max(0, minX - 1);
  const padMinY = Math.max(0, minY - 1);
  const padMaxX = Math.min(w - 1, maxX + 1);
  const padMaxY = Math.min(h - 1, maxY + 1);

  const cropW = padMaxX - padMinX + 1;
  const cropH = padMaxY - padMinY + 1;
  const hasPadding = padMinX > 2 || padMinY > 2 || w - 1 - padMaxX > 2 || h - 1 - padMaxY > 2;

  return {
    x: padMinX,
    y: padMinY,
    width: cropW,
    height: cropH,
    isEmpty: false,
    hasPadding,
  };
}

export function cropCanvas(
  source: HTMLCanvasElement,
  bounds: TrimBounds
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.max(1, bounds.width);
  out.height = Math.max(1, bounds.height);
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.drawImage(
      source,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      0,
      0,
      bounds.width,
      bounds.height
    );
  }
  return out;
}

export interface SplitIslandResult {
  canvas: HTMLCanvasElement;
  widthCm: number;
  heightCm: number;
}

/**
 * Splits a single canvas containing multiple separated graphics into distinct cropped
 * design canvases. Uses a downsampled spatial grid with morphological dilation so
 * nearby letters/parts of the same logo merge into one object cleanly.
 */
export function splitCanvasIntoIslands(
  source: HTMLCanvasElement,
  physicalWidthCm: number,
  physicalHeightCm: number,
  mergeGapMm = 4
): SplitIslandResult[] {
  const srcW = source.width;
  const srcH = source.height;
  if (srcW < 4 || srcH < 4) return [];

  const gridMax = 360;
  const scale = Math.min(1, gridMax / Math.max(srcW, srcH));
  const gw = Math.max(16, Math.round(srcW * scale));
  const gh = Math.max(16, Math.round(srcH * scale));

  const work = document.createElement('canvas');
  work.width = gw;
  work.height = gh;
  const wCtx = work.getContext('2d', { willReadFrequently: true });
  if (!wCtx) return [];
  wCtx.drawImage(source, 0, 0, gw, gh);
  const img = wCtx.getImageData(0, 0, gw, gh).data;

  // Binary occupancy grid
  const occupied = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    if (img[i * 4 + 3] >= 10) occupied[i] = 1;
  }

  // Dilate by half mergeGapMm so letters/elements within mergeGapMm connect
  const pxPerCmGrid = gw / Math.max(0.5, physicalWidthCm);
  const gapRadius = Math.max(1, Math.min(12, Math.round(((mergeGapMm / 10) * pxPerCmGrid) / 2)));

  const dilated = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (!occupied[y * gw + x]) continue;
      const x0 = Math.max(0, x - gapRadius);
      const x1 = Math.min(gw - 1, x + gapRadius);
      const y0 = Math.max(0, y - gapRadius);
      const y1 = Math.min(gh - 1, y + gapRadius);
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * gw;
        for (let xx = x0; xx <= x1; xx++) {
          dilated[row + xx] = 1;
        }
      }
    }
  }

  // BFS Connected Components on dilated grid, tracking bounding boxes of ORIGINAL occupied pixels
  const visited = new Uint8Array(gw * gh);
  const queue = new Int32Array(gw * gh);
  const boxes: Array<{ minX: number; minY: number; maxX: number; maxY: number; area: number }> = [];

  for (let i = 0; i < gw * gh; i++) {
    if (!dilated[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = gw;
    let minY = gh;
    let maxX = -1;
    let maxY = -1;
    let area = 0;

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % gw;
      const cy = (curr / gw) | 0;

      if (occupied[curr]) {
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
      }

      if (cx > 0 && dilated[curr - 1] && !visited[curr - 1]) {
        visited[curr - 1] = 1;
        queue[tail++] = curr - 1;
      }
      if (cx + 1 < gw && dilated[curr + 1] && !visited[curr + 1]) {
        visited[curr + 1] = 1;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && dilated[curr - gw] && !visited[curr - gw]) {
        visited[curr - gw] = 1;
        queue[tail++] = curr - gw;
      }
      if (cy + 1 < gh && dilated[curr + gw] && !visited[curr + gw]) {
        visited[curr + gw] = 1;
        queue[tail++] = curr + gw;
      }
    }

    if (area >= 4 && maxX >= minX && maxY >= minY) {
      boxes.push({ minX, minY, maxX, maxY, area });
    }
  }

  // Map back to full-res coordinates & refine via tight trim
  const invX = srcW / gw;
  const invY = srcH / gh;
  const pad = Math.ceil(Math.max(invX, invY)) + 2;
  const results: SplitIslandResult[] = [];

  // Sort top-to-bottom, left-to-right
  boxes.sort((a, b) => (Math.abs(a.minY - b.minY) > 10 ? a.minY - b.minY : a.minX - b.minX));

  for (const b of boxes) {
    const sx = Math.max(0, Math.floor(b.minX * invX) - pad);
    const sy = Math.max(0, Math.floor(b.minY * invY) - pad);
    const ex = Math.min(srcW, Math.ceil((b.maxX + 1) * invX) + pad);
    const ey = Math.min(srcH, Math.ceil((b.maxY + 1) * invY) + pad);
    const cw = ex - sx;
    const ch = ey - sy;
    if (cw < 4 || ch < 4) continue;

    const coarse = cropCanvas(source, {
      x: sx,
      y: sy,
      width: cw,
      height: ch,
      isEmpty: false,
      hasPadding: true,
    });

    const tight = computeTrimBounds(coarse);
    if (tight.isEmpty) continue;
    const finalCanvas = cropCanvas(coarse, tight);

    results.push({
      canvas: finalCanvas,
      widthCm: Number(((finalCanvas.width / srcW) * physicalWidthCm).toFixed(2)),
      heightCm: Number(((finalCanvas.height / srcH) * physicalHeightCm).toFixed(2)),
    });
  }

  return results;
}

/**
 * Generates an Adobe Illustrator ExtendScript (.jsx) that converts objects placed
 * OUTSIDE the artboard (pasteboard) into dedicated Artboards so SofNest Studio
 * can read every single design directly from the saved .AI / .PDF file.
 */
export function generateIllustratorPasteboardJsx(): string {
  return `// SofNest Studio — Pemindah Objek Luar Artboard ke Artboard Otomatis (Pas Objek · 0 Margin)
// Cara pakai di Adobe Illustrator: File > Scripts > Other Script... pilih file .jsx ini.
#target illustrator

(function () {
  if (app.documents.length === 0) {
    alert("Buka file .AI yang berisi desain terlebih dahulu.");
    return;
  }

  var doc = app.activeDocument;
  var abList = doc.artboards;

  function rectsIntersect(a, b) {
    // Illustrator coordinates: [left, top, right, bottom] (top > bottom)
    return !(b[0] > a[2] || b[2] < a[0] || b[1] < a[3] || b[3] > a[1]);
  }

  function findClipPathBounds(groupItem) {
    for (var i = 0; i < groupItem.pageItems.length; i++) {
      var child = groupItem.pageItems[i];
      if ((child.typename === "PathItem" || child.typename === "CompoundPathItem") && child.clipping) {
        return child.geometricBounds;
      }
      if (child.typename === "PathItem" && i === 0 && groupItem.clipped) {
        return child.geometricBounds;
      }
    }
    return null;
  }

  function getExactBounds(item) {
    if (item.typename === "GroupItem" && item.clipped) {
      var clipBounds = findClipPathBounds(item);
      if (clipBounds) return clipBounds;
    }
    return item.visibleBounds || item.geometricBounds;
  }

  function isInsideAnyArtboard(bounds) {
    for (var i = 0; i < abList.length; i++) {
      if (rectsIntersect(abList[i].artboardRect, bounds)) {
        return true;
      }
    }
    return false;
  }

  var outsideItems = [];

  function collectFromLayer(layer) {
    if (!layer.visible || layer.locked) return;
    for (var p = 0; p < layer.pageItems.length; p++) {
      var item = layer.pageItems[p];
      if (item.hidden || item.locked || item.guides) continue;
      var vb = getExactBounds(item);
      if (!isInsideAnyArtboard(vb)) {
        outsideItems.push({ item: item, bounds: vb });
      }
    }
    for (var s = 0; s < layer.layers.length; s++) {
      collectFromLayer(layer.layers[s]);
    }
  }

  for (var l = 0; l < doc.layers.length; l++) {
    collectFromLayer(doc.layers[l]);
  }

  if (outsideItems.length === 0) {
    alert("Semua objek terlihat sudah berada di dalam Artboard.");
    return;
  }

  var marginPt = 0; // Pas tepat di tepi objek tanpa margin tambahan
  var added = 0;
  var maxArtboards = 100;

  for (var k = 0; k < outsideItems.length; k++) {
    if (doc.artboards.length >= maxArtboards) {
      alert("Batas maksimal 100 Artboard di Illustrator tercapai. Sebagian objek tidak bisa dibuatkan artboard baru.");
      break;
    }
    var entry = outsideItems[k];
    var b = entry.bounds;
    var w = b[2] - b[0];
    var h = b[1] - b[3];
    if (w < 2 || h < 2) continue;

    var newRect = [b[0] - marginPt, b[1] + marginPt, b[2] + marginPt, b[3] - marginPt];
    var ab = doc.artboards.add(newRect);
    ab.name = (entry.item.name && entry.item.name.length > 0)
      ? entry.item.name
      : ("Desain_" + (doc.artboards.length));
    added++;
  }

  alert("Selesai! " + added + " objek di luar artboard berhasil dibuatkan Artboard baru (pas ukuran objek tanpa margin).\\n\\nSekarang klik File > Save (pastikan 'Create PDF Compatible File' dicentang), lalu buka kembali file .AI tersebut di SofNest Studio.");
})();
`;
}
