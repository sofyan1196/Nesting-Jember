import type { DesignAsset, PlacedItem, SourceFormat } from '../types/dtf';
import { makeThumbUrl } from './canvasTrimmer';

const WORKSPACE_DB_NAME = 'nestprint_workspace_db';
const WORKSPACE_STORE = 'project_state';
const ACTIVE_PROJECT_KEY = 'active_project_v1';

interface SerializedAsset {
  id: string;
  name: string;
  sourceFormat: SourceFormat;
  pixelWidth: number;
  pixelHeight: number;
  sourceDpi: number;
  widthCm: number;
  heightCm: number;
  lockAspect: boolean;
  quantity: number;
  hasTransparency: boolean;
  layerCount?: number;
  fileSizeBytes?: number;
  pngBlob: Blob;
}

export interface PersistedWorkspaceData {
  savedAt: number;
  assets: SerializedAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
}

export interface RestoredWorkspaceState {
  savedAt: number;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(WORKSPACE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
        db.createObjectStore(WORKSPACE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB.'));
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal mengonversi kanvas ke PNG.'));
    }, 'image/png');
  });
}

function blobToCanvas(
  blob: Blob,
  fallbackW: number,
  fallbackH: number
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, img.naturalWidth || fallbackW);
        canvas.height = Math.max(1, img.naturalHeight || fallbackH);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        URL.revokeObjectURL(url);
        resolve(canvas);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gagal memuat gambar tersimpan dari IndexedDB.'));
    };
    img.src = url;
  });
}

// Keep a weak cache of PNG blobs per canvas reference so auto-saving position/lock changes is instant
const canvasBlobCache = new WeakMap<HTMLCanvasElement, Promise<Blob>>();

function getCachedCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const existing = canvasBlobCache.get(canvas);
  if (existing) return existing;
  const p = canvasToPngBlob(canvas).catch((err) => {
    canvasBlobCache.delete(canvas);
    throw err;
  });
  canvasBlobCache.set(canvas, p);
  return p;
}

export async function saveWorkspaceState(params: {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
}): Promise<void> {
  if (typeof indexedDB === 'undefined') return;

  if (params.assets.length === 0 && params.placedItems.length === 0) {
    await clearSavedWorkspace();
    return;
  }

  const serializedAssets: SerializedAsset[] = await Promise.all(
    params.assets.map(async (a) => {
      const pngBlob = await getCachedCanvasBlob(a.canvas);
      return {
        id: a.id,
        name: a.name,
        sourceFormat: a.sourceFormat,
        pixelWidth: a.pixelWidth,
        pixelHeight: a.pixelHeight,
        sourceDpi: a.sourceDpi,
        widthCm: a.widthCm,
        heightCm: a.heightCm,
        lockAspect: a.lockAspect,
        quantity: a.quantity,
        hasTransparency: a.hasTransparency,
        layerCount: a.layerCount,
        fileSizeBytes: a.fileSizeBytes,
        pngBlob,
      };
    })
  );

  const payload: PersistedWorkspaceData = {
    savedAt: Date.now(),
    assets: serializedAssets,
    placedItems: params.placedItems,
    lockedSheetIndices: params.lockedSheetIndices,
    effectiveSheetLengthCm: params.effectiveSheetLengthCm,
    activeSheetIndex: params.activeSheetIndex,
  };

  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      tx.objectStore(WORKSPACE_STORE).put(payload, ACTIVE_PROJECT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadSavedWorkspace(): Promise<RestoredWorkspaceState | null> {
  if (typeof indexedDB === 'undefined') return null;

  let record: PersistedWorkspaceData | undefined;
  const db = await openWorkspaceDb();
  try {
    record = await new Promise<PersistedWorkspaceData | undefined>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE, 'readonly');
      const req = tx.objectStore(WORKSPACE_STORE).get(ACTIVE_PROJECT_KEY);
      req.onsuccess = () => resolve(req.result as PersistedWorkspaceData | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }

  if (!record || !Array.isArray(record.assets) || record.assets.length === 0) {
    return null;
  }

  const restoredAssets: DesignAsset[] = await Promise.all(
    record.assets.map(async (sa) => {
      const canvas = await blobToCanvas(sa.pngBlob, sa.pixelWidth, sa.pixelHeight);
      const previewUrl = makeThumbUrl(canvas);
      return {
        id: sa.id,
        name: sa.name,
        sourceFormat: sa.sourceFormat,
        pixelWidth: sa.pixelWidth,
        pixelHeight: sa.pixelHeight,
        sourceDpi: sa.sourceDpi,
        widthCm: sa.widthCm,
        heightCm: sa.heightCm,
        lockAspect: sa.lockAspect,
        quantity: sa.quantity,
        canvas,
        previewUrl,
        hasTransparency: sa.hasTransparency,
        layerCount: sa.layerCount,
        fileSizeBytes: sa.fileSizeBytes,
      };
    })
  );

  return {
    savedAt: record.savedAt,
    assets: restoredAssets,
    placedItems: Array.isArray(record.placedItems) ? record.placedItems : [],
    lockedSheetIndices: Array.isArray(record.lockedSheetIndices)
      ? record.lockedSheetIndices
      : [],
    effectiveSheetLengthCm: record.effectiveSheetLengthCm || 100,
    activeSheetIndex: record.activeSheetIndex || 0,
  };
}

export async function clearSavedWorkspace(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      tx.objectStore(WORKSPACE_STORE).delete(ACTIVE_PROJECT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
