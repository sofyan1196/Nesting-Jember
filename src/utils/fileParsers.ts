import { readPsd, type Layer } from 'ag-psd';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  DesignAsset,
  ImportCandidate,
  ImportSession,
  SourceFormat,
} from '../types/dtf';
import {
  computeTrimBounds,
  cropCanvas,
  makeThumbUrl,
  splitCanvasIntoIslands,
} from './canvasTrimmer';
import { normalizeCmykDecodedImageData } from './colorCalibration';
import {
  pdfOpListUsesCmyk,
  rawBytesIndicateCmyk,
  renderedCanvasHasLiftedCmykBlack,
  xmpMetadataIndicatesCmyk,
} from './pdfCmykDetector';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function uid(prefix = 'asset'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

function detectTransparency(canvas: HTMLCanvasElement): boolean {
  const w = canvas.width;
  const h = canvas.height;
  if (w === 0 || h === 0) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

  // Fast 1x1 corner check first (handles 99% of transparent DTF artwork instantaneously)
  const corners = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  for (const [cx, cy] of corners) {
    if (ctx.getImageData(cx, cy, 1, 1).data[3] < 250) return true;
  }

  // Downsample to 64x64 instead of reading back dozens of MB from full-res bitmaps
  const sampleSize = 64;
  const sw = Math.min(sampleSize, w);
  const sh = Math.min(sampleSize, h);
  const scratch = document.createElement('canvas');
  scratch.width = sw;
  scratch.height = sh;
  const sCtx = scratch.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return false;
  sCtx.drawImage(canvas, 0, 0, sw, sh);
  const data = sCtx.getImageData(0, 0, sw, sh).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) return true;
  }
  return false;
}

function findPdfHeaderOffset(bytes: Uint8Array): number {
  const signature = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  const limit = Math.min(bytes.length - 5, 4096);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === signature[0] &&
      bytes[i + 1] === signature[1] &&
      bytes[i + 2] === signature[2] &&
      bytes[i + 3] === signature[3] &&
      bytes[i + 4] === signature[4]
    ) {
      return i;
    }
  }
  return -1;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal mendekode gambar ke kanvas.'));
    img.src = src;
  });
}

function parseSvgPhysicalDimensionsCm(svgText: string): { widthCm: number; heightCm: number } | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) return null;

  const parseUnit = (raw: string | null): number | null => {
    if (!raw) return null;
    const m = raw.trim().match(/^([\d.]+)\s*(cm|mm|in|pt|px)?$/i);
    if (!m) return null;
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val) || val <= 0) return null;
    const unit = (m[2] || 'px').toLowerCase();
    if (unit === 'cm') return val;
    if (unit === 'mm') return val / 10;
    if (unit === 'in') return val * 2.54;
    if (unit === 'pt') return (val / 72) * 2.54;
    return (val / 96) * 2.54;
  };

  const wCm = parseUnit(svgEl.getAttribute('width'));
  const hCm = parseUnit(svgEl.getAttribute('height'));
  if (wCm && hCm) return { widthCm: wCm, heightCm: hCm };
  return null;
}

export type RasterImportDpiMode = 'auto_300' | 'auto_600' | 'force_600';

export interface ParseDesignFileOptions {
  dpiMode?: RasterImportDpiMode;
}

function isValidDpiValue(dpi: number): boolean {
  return Number.isFinite(dpi) && dpi >= 24 && dpi <= 4800;
}

function parseTiffExifDpi(tiffBytes: Uint8Array): { dpiX: number; dpiY: number } | null {
  if (tiffBytes.length < 14) return null;
  const view = new DataView(tiffBytes.buffer, tiffBytes.byteOffset, tiffBytes.byteLength);
  const b0 = tiffBytes[0];
  const b1 = tiffBytes[1];
  let littleEndian: boolean;
  if (b0 === 0x49 && b1 === 0x49) {
    littleEndian = true; // II
  } else if (b0 === 0x4d && b1 === 0x4d) {
    littleEndian = false; // MM
  } else {
    return null;
  }

  if (view.getUint16(2, littleEndian) !== 42) return null;
  const ifd0Offset = view.getUint32(4, littleEndian);
  if (ifd0Offset + 2 > tiffBytes.length) return null;

  const entryCount = view.getUint16(ifd0Offset, littleEndian);
  let xResRaw: number | null = null;
  let yResRaw: number | null = null;
  let unit = 2; // EXIF default: inches

  const readRational = (valOffset: number): number | null => {
    if (valOffset + 8 > tiffBytes.length) return null;
    const num = view.getUint32(valOffset, littleEndian);
    const den = view.getUint32(valOffset + 4, littleEndian);
    if (den === 0) return null;
    return num / den;
  };

  for (let i = 0; i < entryCount; i++) {
    const entryPos = ifd0Offset + 2 + i * 12;
    if (entryPos + 12 > tiffBytes.length) break;
    const tag = view.getUint16(entryPos, littleEndian);
    const type = view.getUint16(entryPos + 2, littleEndian);
    const count = view.getUint32(entryPos + 4, littleEndian);

    if (tag === 0x011a && type === 5 && count >= 1) {
      xResRaw = readRational(view.getUint32(entryPos + 8, littleEndian));
    } else if (tag === 0x011b && type === 5 && count >= 1) {
      yResRaw = readRational(view.getUint32(entryPos + 8, littleEndian));
    } else if (tag === 0x0128 && type === 3 && count >= 1) {
      unit = view.getUint16(entryPos + 8, littleEndian);
    }
  }

  const xVal = xResRaw ?? yResRaw;
  const yVal = yResRaw ?? xResRaw;
  if (!xVal || !yVal) return null;

  // unit 3 = centimeters, unit 2 = inches (default)
  const factor = unit === 3 ? 2.54 : 1;
  const dpiX = Math.round(xVal * factor);
  const dpiY = Math.round(yVal * factor);
  if (isValidDpiValue(dpiX) && isValidDpiValue(dpiY)) {
    return { dpiX, dpiY };
  }
  return null;
}

function extractPngDpi(bytes: Uint8Array): { dpiX: number; dpiY: number } | null {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let exifFallback: { dpiX: number; dpiY: number } | null = null;

  while (pos + 12 <= bytes.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7]
    );
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;

    if (type === 'pHYs' && len >= 9) {
      const ppux = view.getUint32(dataStart, false);
      const ppuy = view.getUint32(dataStart + 4, false);
      const unit = bytes[dataStart + 8];
      if (unit === 1 && ppux > 0 && ppuy > 0) {
        const dpiX = Math.round(ppux * 0.0254);
        const dpiY = Math.round(ppuy * 0.0254);
        if (isValidDpiValue(dpiX) && isValidDpiValue(dpiY)) {
          return { dpiX, dpiY };
        }
      }
    } else if (type === 'eXIf' && len >= 14 && !exifFallback) {
      const slice = bytes.subarray(dataStart, dataEnd);
      exifFallback = parseTiffExifDpi(slice);
    }

    if (type === 'IEND') break;
    pos = dataEnd + 4;
  }

  return exifFallback;
}

function extractJpegDpi(bytes: Uint8Array): { dpiX: number; dpiY: number } | null {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;
  let jfifCandidate: { dpiX: number; dpiY: number } | null = null;
  let exifCandidate: { dpiX: number; dpiY: number } | null = null;

  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > bytes.length) break;

    const segLen = view.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > bytes.length) break;
    const dataStart = pos + 2;
    const dataLen = segLen - 2;

    if (
      marker === 0xe0 &&
      dataLen >= 12 &&
      bytes[dataStart] === 0x4a &&
      bytes[dataStart + 1] === 0x46 &&
      bytes[dataStart + 2] === 0x49 &&
      bytes[dataStart + 3] === 0x46 &&
      bytes[dataStart + 4] === 0x00
    ) {
      const units = bytes[dataStart + 7];
      const xDen = view.getUint16(dataStart + 8, false);
      const yDen = view.getUint16(dataStart + 10, false);
      if (units === 1 && isValidDpiValue(xDen) && isValidDpiValue(yDen)) {
        jfifCandidate = { dpiX: xDen, dpiY: yDen };
      } else if (units === 2 && xDen > 0 && yDen > 0) {
        const dpiX = Math.round(xDen * 2.54);
        const dpiY = Math.round(yDen * 2.54);
        if (isValidDpiValue(dpiX) && isValidDpiValue(dpiY)) {
          jfifCandidate = { dpiX, dpiY };
        }
      }
    } else if (
      marker === 0xe1 &&
      dataLen >= 18 &&
      bytes[dataStart] === 0x45 &&
      bytes[dataStart + 1] === 0x78 &&
      bytes[dataStart + 2] === 0x69 &&
      bytes[dataStart + 3] === 0x66 &&
      bytes[dataStart + 4] === 0x00 &&
      bytes[dataStart + 5] === 0x00
    ) {
      exifCandidate = parseTiffExifDpi(bytes.subarray(dataStart + 6, dataStart + dataLen));
    }

    pos += segLen;
  }

  if (exifCandidate && jfifCandidate) {
    // Prefer EXIF unless EXIF is 72/96 placeholder while JFIF carries print DPI
    if (exifCandidate.dpiX <= 96 && jfifCandidate.dpiX >= 150) {
      return jfifCandidate;
    }
    return exifCandidate;
  }
  return exifCandidate || jfifCandidate;
}

function extractWebpDpi(bytes: Uint8Array): { dpiX: number; dpiY: number } | null {
  if (
    bytes.length < 20 ||
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'RIFF' ||
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) !== 'WEBP'
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const fourCC = String.fromCharCode(
      bytes[pos],
      bytes[pos + 1],
      bytes[pos + 2],
      bytes[pos + 3]
    );
    const size = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > bytes.length) break;
    if (fourCC === 'EXIF' && size >= 14) {
      const hasExifHeader =
        bytes[dataStart] === 0x45 &&
        bytes[dataStart + 1] === 0x78 &&
        bytes[dataStart + 2] === 0x69 &&
        bytes[dataStart + 3] === 0x66 &&
        bytes[dataStart + 4] === 0x00 &&
        bytes[dataStart + 5] === 0x00;
      const tiffSlice = bytes.subarray(hasExifHeader ? dataStart + 6 : dataStart, dataEnd);
      const parsed = parseTiffExifDpi(tiffSlice);
      if (parsed) return parsed;
    }
    pos = dataEnd + (size % 2);
  }
  return null;
}

export function extractRasterDpiFromBytes(
  bytes: Uint8Array,
  ext: string
): { dpiX: number; dpiY: number } | null {
  const lower = ext.toLowerCase();
  if (lower === 'png') return extractPngDpi(bytes);
  if (lower === 'jpg' || lower === 'jpeg') return extractJpegDpi(bytes);
  if (lower === 'webp') return extractWebpDpi(bytes);
  return null;
}

/**
 * Detects 4-channel (CMYK / YCCK) JPEGs by reading the SOF frame component count.
 */
export function isCmykJpegBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;

  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > bytes.length) break;

    const segLen = view.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > bytes.length) break;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (segLen >= 8 && pos + 7 < bytes.length) {
        const numComponents = bytes[pos + 7];
        return numComponents === 4;
      }
      return false;
    }

    pos += segLen;
  }
  return false;
}

function normalizeCmykDecodedCanvas(canvas: HTMLCanvasElement): void {
  if (canvas.width === 0 || canvas.height === 0) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  normalizeCmykDecodedImageData(imgData.data);
  ctx.putImageData(imgData, 0, 0);
}

function canvasHasLiftedCmykBlack(canvas: HTMLCanvasElement): boolean {
  if (canvas.width === 0 || canvas.height === 0) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return renderedCanvasHasLiftedCmykBlack(imgData.data);
}

function buildImportCandidate(params: {
  label: string;
  kind: ImportCandidate['kind'];
  sourceFormat: SourceFormat;
  sourceDpi: number;
  rawCanvas: HTMLCanvasElement;
  rawWidthCm: number;
  rawHeightCm: number;
  selected?: boolean;
  cmykBlackNormalized?: boolean;
}): ImportCandidate {
  const {
    label,
    kind,
    sourceFormat,
    sourceDpi,
    rawCanvas,
    rawWidthCm,
    rawHeightCm,
    selected = true,
    cmykBlackNormalized = false,
  } = params;

  const bounds = computeTrimBounds(rawCanvas);
  const trimmedCanvas = bounds.isEmpty ? rawCanvas : cropCanvas(rawCanvas, bounds);
  const ratioW = rawCanvas.width > 0 ? trimmedCanvas.width / rawCanvas.width : 1;
  const ratioH = rawCanvas.height > 0 ? trimmedCanvas.height / rawCanvas.height : 1;

  const safeRawW = Number(Math.max(0.5, rawWidthCm).toFixed(2));
  const safeRawH = Number(Math.max(0.5, rawHeightCm).toFixed(2));
  const trimmedWidthCm = Number(Math.max(0.5, safeRawW * ratioW).toFixed(2));
  const trimmedHeightCm = Number(Math.max(0.5, safeRawH * ratioH).toFixed(2));

  const rawPreviewUrl = makeThumbUrl(rawCanvas);
  const trimmedPreviewUrl =
    bounds.hasPadding && !bounds.isEmpty ? makeThumbUrl(trimmedCanvas) : rawPreviewUrl;

  return {
    id: uid('cand'),
    label,
    kind,
    sourceFormat,
    sourceDpi,
    rawCanvas,
    rawWidthCm: safeRawW,
    rawHeightCm: safeRawH,
    rawPreviewUrl,
    trimmedCanvas,
    trimmedWidthCm,
    trimmedHeightCm,
    trimmedPreviewUrl,
    hasEmptyPadding: bounds.hasPadding,
    isEmpty: bounds.isEmpty,
    autoTrim: true,
    selected: selected && !bounds.isEmpty,
    quantity: 1,
    cmykBlackNormalized,
  };
}

function renderPsdLayerBranch(
  layer: Layer,
  docW: number,
  docH: number,
  scale: number
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(docW * scale));
  out.height = Math.max(1, Math.round(docH * scale));
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  const drawNode = (node: Layer, parentOpacity: number) => {
    if (node.hidden) return;
    const effOpacity = parentOpacity * (node.opacity ?? 1);
    if (node.children && node.children.length > 0) {
      for (const child of node.children) {
        drawNode(child, effOpacity);
      }
      return;
    }
    if (node.canvas) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, effOpacity));
      const x = (node.left ?? 0) * scale;
      const y = (node.top ?? 0) * scale;
      const w = node.canvas.width * scale;
      const h = node.canvas.height * scale;
      ctx.drawImage(node.canvas, x, y, w, h);
      ctx.restore();
    }
  };

  drawNode(layer, 1);
  return out;
}

/**
 * Extracts all artboards/pages from .AI/.PDF or all top-level groups/composite from .PSD
 * so the operator can choose designs via the Pop-Up Picker Modal.
 */
export async function extractImportSession(file: File): Promise<ImportSession> {
  const ext = (file.name.split('.').pop()?.toLowerCase() || '') as SourceFormat;

  if (ext === 'ai' || ext === 'pdf') {
    const buffer = await file.arrayBuffer();
    const rawBytes = new Uint8Array(buffer);
    const pdfOffset = findPdfHeaderOffset(rawBytes);

    if (pdfOffset === -1) {
      throw new Error(
        `File "${file.name}" tidak memiliki stream PDF kompatibel. Simpan ulang di Adobe Illustrator dengan mencentang opsi "Create PDF Compatible File", atau gunakan Skrip .JSX untuk objek di luar Artboard.`
      );
    }

    const pdfBytes = pdfOffset === 0 ? rawBytes : rawBytes.slice(pdfOffset);
    const rawHasCmykDecl = rawBytesIndicateCmyk(rawBytes);
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes });
    const pdfDoc = await loadingTask.promise;

    let xmpHasCmyk = false;
    try {
      const meta = await pdfDoc.getMetadata();
      const rawXmp = (meta?.metadata as { getRaw?: () => string } | null)?.getRaw?.();
      xmpHasCmyk = xmpMetadataIndicatesCmyk(rawXmp);
    } catch {
      // Ignore metadata extraction errors
    }

    const docUsesCmyk = rawHasCmykDecl || xmpHasCmyk;
    let anyPageNormalized = false;

    const maxPages = Math.min(pdfDoc.numPages, 40);
    const candidates: ImportCandidate[] = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const vp72 = page.getViewport({ scale: 1 });
      const physicalWidthCm = (vp72.width / 72) * 2.54;
      const physicalHeightCm = (vp72.height / 72) * 2.54;

      const targetRenderDpi = 250;
      const maxPx = 2800;
      let scale = targetRenderDpi / 72;
      const longest72 = Math.max(vp72.width, vp72.height);
      if (longest72 * scale > maxPx) {
        scale = maxPx / longest72;
      }

      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas,
        background: 'rgba(0,0,0,0)',
      }).promise;

      let pageUsesCmyk = docUsesCmyk;
      if (!pageUsesCmyk) {
        try {
          const opList = await page.getOperatorList();
          pageUsesCmyk = pdfOpListUsesCmyk(opList, pdfjsLib.OPS);
        } catch {
          // Ignore operator list inspection errors
        }
      }
      if (!pageUsesCmyk) {
        pageUsesCmyk = canvasHasLiftedCmykBlack(canvas);
      }
      if (pageUsesCmyk) {
        normalizeCmykDecodedCanvas(canvas);
        anyPageNormalized = true;
      }

      const effectiveDpi = Math.round(72 * scale);

      candidates.push(
        buildImportCandidate({
          label: `Artboard ${pageNum}`,
          kind: 'artboard',
          sourceFormat: ext,
          sourceDpi: effectiveDpi,
          rawCanvas: canvas,
          rawWidthCm: physicalWidthCm,
          rawHeightCm: physicalHeightCm,
          selected: true,
          cmykBlackNormalized: pageUsesCmyk,
        })
      );
    }

    return {
      fileName: file.name,
      sourceFormat: ext,
      totalArtboardsOrGroups: pdfDoc.numPages,
      cmykBlackNormalized: anyPageNormalized,
      candidates,
    };
  }

  if (ext === 'psd') {
    const buffer = await file.arrayBuffer();
    const psd = readPsd(buffer, {
      skipLayerImageData: false,
      skipThumbnail: true,
    });

    const hRes = psd.imageResources?.resolutionInfo?.horizontalResolution;
    const dpi = hRes && hRes >= 36 && hRes <= 1200 ? Math.round(hRes) : 300;
    const maxPx = 4096;
    const scale = Math.min(1, maxPx / Math.max(1, Math.max(psd.width, psd.height)));
    const effectiveDpi = Math.round(dpi * scale);

    const rawWidthCm = (psd.width / dpi) * 2.54;
    const rawHeightCm = (psd.height / dpi) * 2.54;

    const candidates: ImportCandidate[] = [];

    const isCmykPsd = psd.colorMode === 4;

    // 1. Composite image
    let compCanvas = psd.canvas as HTMLCanvasElement | undefined;
    if (!compCanvas || scale < 1) {
      const scaledComp = document.createElement('canvas');
      scaledComp.width = Math.max(1, Math.round(psd.width * scale));
      scaledComp.height = Math.max(1, Math.round(psd.height * scale));
      const ctx = scaledComp.getContext('2d');
      if (ctx) {
        if (compCanvas) {
          ctx.drawImage(compCanvas, 0, 0, scaledComp.width, scaledComp.height);
        } else if (psd.children) {
          for (const child of psd.children) {
            const branch = renderPsdLayerBranch(child, psd.width, psd.height, scale);
            ctx.drawImage(branch, 0, 0);
          }
        }
      }
      compCanvas = scaledComp;
    }

    if (isCmykPsd) {
      normalizeCmykDecodedCanvas(compCanvas);
    }

    const visibleChildren = (psd.children || []).filter((c) => !c.hidden);

      candidates.push(
        buildImportCandidate({
          label: 'Gabungan Utuh (Composite)',
          kind: 'psd_composite',
          sourceFormat: 'psd',
          sourceDpi: effectiveDpi,
          rawCanvas: compCanvas,
          rawWidthCm,
          rawHeightCm,
          selected: visibleChildren.length <= 1,
          cmykBlackNormalized: isCmykPsd,
        })
      );

      // 2. Individual top-level groups / visible layers
      for (let i = 0; i < visibleChildren.length; i++) {
        const layer = visibleChildren[i];
        const layerCanvas = renderPsdLayerBranch(layer, psd.width, psd.height, scale);
        if (isCmykPsd) {
          normalizeCmykDecodedCanvas(layerCanvas);
        }
        const cand = buildImportCandidate({
          label: layer.name?.trim() || `Grup / Layer ${i + 1}`,
          kind: 'psd_group',
          sourceFormat: 'psd',
          sourceDpi: effectiveDpi,
          rawCanvas: layerCanvas,
          rawWidthCm,
          rawHeightCm,
          selected: visibleChildren.length > 1,
          cmykBlackNormalized: isCmykPsd,
        });
        if (!cand.isEmpty) {
          candidates.push(cand);
        }
      }

      return {
        fileName: file.name,
        sourceFormat: 'psd',
        totalArtboardsOrGroups: Math.max(1, visibleChildren.length),
        cmykBlackNormalized: isCmykPsd,
        candidates,
      };
  }

  throw new Error('Gunakan parseDesignFile untuk format gambar langsung.');
}

export function candidatesToDesignAssets(
  candidates: ImportCandidate[],
  sourceFileName: string
): DesignAsset[] {
  const baseName = sourceFileName.replace(/\.[^.]+$/, '');
  return candidates
    .filter((c) => c.selected && !c.isEmpty)
    .map((c) => {
      const canvas = c.autoTrim ? c.trimmedCanvas : c.rawCanvas;
      const widthCm = c.autoTrim ? c.trimmedWidthCm : c.rawWidthCm;
      const heightCm = c.autoTrim ? c.trimmedHeightCm : c.rawHeightCm;
      const previewUrl = c.autoTrim ? c.trimmedPreviewUrl : c.rawPreviewUrl;

      return {
        id: uid(c.sourceFormat),
        name: candidates.length === 1 ? sourceFileName : `${baseName} · ${c.label}`,
        sourceFormat: c.sourceFormat,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        sourceDpi: c.sourceDpi,
        widthCm,
        heightCm,
        lockAspect: true,
        quantity: Math.max(1, c.quantity),
        canvas,
        previewUrl,
        hasTransparency: detectTransparency(canvas),
      };
    });
}

export function trimDesignAsset(asset: DesignAsset): DesignAsset {
  const bounds = computeTrimBounds(asset.canvas);
  if (bounds.isEmpty || !bounds.hasPadding) return asset;
  const cropped = cropCanvas(asset.canvas, bounds);
  const ratioW = asset.canvas.width > 0 ? cropped.width / asset.canvas.width : 1;
  const ratioH = asset.canvas.height > 0 ? cropped.height / asset.canvas.height : 1;
  return {
    ...asset,
    pixelWidth: cropped.width,
    pixelHeight: cropped.height,
    widthCm: Number(Math.max(0.5, asset.widthCm * ratioW).toFixed(2)),
    heightCm: Number(Math.max(0.5, asset.heightCm * ratioH).toFixed(2)),
    canvas: cropped,
    previewUrl: makeThumbUrl(cropped),
    hasTransparency: detectTransparency(cropped),
  };
}

export function splitDesignAsset(asset: DesignAsset, mergeGapMm = 4): DesignAsset[] {
  const islands = splitCanvasIntoIslands(asset.canvas, asset.widthCm, asset.heightCm, mergeGapMm);
  if (islands.length <= 1) return [asset];
  const baseName = asset.name.replace(/\.[^.]+$/, '');
  return islands.map((isl, idx) => ({
    id: uid(asset.sourceFormat),
    name: `${baseName} · Objek ${idx + 1}`,
    sourceFormat: asset.sourceFormat,
    pixelWidth: isl.canvas.width,
    pixelHeight: isl.canvas.height,
    sourceDpi: asset.sourceDpi,
    widthCm: Math.max(0.5, isl.widthCm),
    heightCm: Math.max(0.5, isl.heightCm),
    lockAspect: true,
    quantity: asset.quantity,
    canvas: isl.canvas,
    previewUrl: makeThumbUrl(isl.canvas),
    hasTransparency: detectTransparency(isl.canvas),
  }));
}

export async function parseDesignFile(
  file: File,
  options?: ParseDesignFileOptions
): Promise<DesignAsset> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'svg') {
    const svgText = await file.text();
    const dims = parseSvgPhysicalDimensionsCm(svgText);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await loadImageElement(url);
      const ratio = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
      const widthCm = dims ? dims.widthCm : 20;
      const heightCm = dims ? dims.heightCm : widthCm / ratio;

      const targetPxW = Math.min(3000, Math.max(800, Math.round((widthCm / 2.54) * 200)));
      const targetPxH = Math.max(1, Math.round(targetPxW / ratio));

      const canvas = document.createElement('canvas');
      canvas.width = targetPxW;
      canvas.height = targetPxH;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, targetPxW, targetPxH);

      return {
        id: uid('svg'),
        name: file.name,
        sourceFormat: 'svg',
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        sourceDpi: 300,
        widthCm: Number(widthCm.toFixed(2)),
        heightCm: Number(heightCm.toFixed(2)),
        lockAspect: true,
        quantity: 1,
        canvas,
        previewUrl: makeThumbUrl(canvas),
        hasTransparency: detectTransparency(canvas),
        fileSizeBytes: file.size,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
    const dpiMode: RasterImportDpiMode = options?.dpiMode || 'auto_300';
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const detectedDpi = extractRasterDpiFromBytes(rawBytes, ext);

    let resolvedDpiX: number;
    let resolvedDpiY: number;
    let hasExplicitDpi = false;

    if (dpiMode === 'force_600') {
      resolvedDpiX = 600;
      resolvedDpiY = 600;
      hasExplicitDpi = true;
    } else if (detectedDpi) {
      resolvedDpiX = detectedDpi.dpiX;
      resolvedDpiY = detectedDpi.dpiY;
      hasExplicitDpi = true;
    } else {
      const fallback = dpiMode === 'auto_600' ? 600 : 300;
      resolvedDpiX = fallback;
      resolvedDpiY = fallback;
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0);

      if ((ext === 'jpg' || ext === 'jpeg') && isCmykJpegBytes(rawBytes)) {
        normalizeCmykDecodedCanvas(canvas);
      }

      let widthCm = (canvas.width / resolvedDpiX) * 2.54;
      let heightCm = (canvas.height / resolvedDpiY) * 2.54;

      // Only apply safety auto-scaling when file has NO embedded DPI metadata
      // and lands at an extreme size (e.g. stripped 72 DPI banner or tiny icon)
      if (!hasExplicitDpi) {
        if (widthCm < 2) {
          const scale = 15 / widthCm;
          widthCm *= scale;
          heightCm *= scale;
        } else if (widthCm > 56) {
          const scale = 28 / widthCm;
          widthCm *= scale;
          heightCm *= scale;
        }
      } else {
        widthCm = Math.max(0.5, widthCm);
        heightCm = Math.max(0.5, heightCm);
      }

      return {
        id: uid('img'),
        name: file.name,
        sourceFormat: ext === 'png' ? 'png' : 'jpg',
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        sourceDpi: Math.round(Math.min(resolvedDpiX, resolvedDpiY)),
        widthCm: Number(widthCm.toFixed(2)),
        heightCm: Number(heightCm.toFixed(2)),
        lockAspect: true,
        quantity: 1,
        canvas,
        previewUrl: makeThumbUrl(canvas),
        hasTransparency: detectTransparency(canvas),
        fileSizeBytes: file.size,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  throw new Error(
    `Format ".${ext}" belum didukung. Gunakan file .ai, .psd, .pdf, .svg, .png, atau .jpg.`
  );
}

/**
 * Built-in vector-drawn sample DTF graphics so operators can test auto-nesting,
 * Spot White choke, and TIFF export immediately.
 */
export function createSampleDesignAssets(): DesignAsset[] {
  const samples: Array<{
    name: string;
    format: SourceFormat;
    widthCm: number;
    heightCm: number;
    quantity: number;
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  }> = [
    {
      name: 'Backprint_Streetwear_Tokyo.ai',
      format: 'ai',
      widthCm: 28,
      heightCm: 34,
      quantity: 2,
      draw: (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.roundRect(w * 0.06, h * 0.05, w * 0.88, h * 0.9, 36);
        ctx.fill();

        ctx.strokeStyle = '#F97316';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.roundRect(w * 0.09, h * 0.08, w * 0.82, h * 0.84, 24);
        ctx.stroke();

        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.42, w * 0.24, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.moveTo(w * 0.16, h * 0.62);
        ctx.lineTo(w * 0.38, h * 0.36);
        ctx.lineTo(w * 0.55, h * 0.54);
        ctx.lineTo(w * 0.72, h * 0.32);
        ctx.lineTo(w * 0.84, h * 0.62);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 74px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TOKYO 26', w * 0.5, h * 0.76);
        ctx.fillStyle = '#38BDF8';
        ctx.font = 'bold 34px sans-serif';
        ctx.fillText('CUSTOM APPAREL DIVISION', w * 0.5, h * 0.84);
      },
    },
    {
      name: 'Logo_Dada_Kiri_Emblem.psd',
      format: 'psd',
      widthCm: 9.5,
      heightCm: 9.5,
      quantity: 4,
      draw: (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const cx = w / 2;
        const cy = h / 2;
        ctx.fillStyle = '#1E293B';
        ctx.beginPath();
        ctx.arc(cx, cy, w * 0.44, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.arc(cx, cy, w * 0.38, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 92px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('NP', cx, cy - 12);
        ctx.fillStyle = '#FACC15';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText('EST. 2026', cx, cy + 70);
      },
    },
    {
      name: 'Lengan_Typography_Stripe.png',
      format: 'png',
      widthCm: 22,
      heightCm: 6.5,
      quantity: 3,
      draw: (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0EA5E9';
        ctx.beginPath();
        ctx.roundRect(16, 16, w - 32, h - 32, 24);
        ctx.fill();

        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.roundRect(30, 30, w - 60, h - 60, 16);
        ctx.fill();

        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 72px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HEAVYWEIGHT 24S', w / 2, h / 2 + 2);
      },
    },
    {
      name: 'Neck_Label_Size_Tag.svg',
      format: 'svg',
      widthCm: 6.5,
      heightCm: 4.5,
      quantity: 6,
      draw: (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 12;
        ctx.strokeRect(18, 18, w - 36, h - 36);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 54px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DTF STUDIO', w / 2, h * 0.44);
        ctx.fillStyle = '#F43F5E';
        ctx.font = 'bold 42px sans-serif';
        ctx.fillText('SIZE L · 100% COTTON', w / 2, h * 0.74);
      },
    },
  ];

  return samples.map((s) => {
    const pxW = Math.round(s.widthCm * 35);
    const pxH = Math.round(s.heightCm * 35);
    const canvas = document.createElement('canvas');
    canvas.width = pxW;
    canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    if (ctx) s.draw(ctx, pxW, pxH);

    return {
      id: uid('sample'),
      name: s.name,
      sourceFormat: s.format,
      pixelWidth: pxW,
      pixelHeight: pxH,
      sourceDpi: 300,
      widthCm: s.widthCm,
      heightCm: s.heightCm,
      lockAspect: true,
      quantity: s.quantity,
      canvas,
      previewUrl: makeThumbUrl(canvas),
      hasTransparency: true,
      layerCount: s.format === 'psd' ? 4 : undefined,
    };
  });
}
