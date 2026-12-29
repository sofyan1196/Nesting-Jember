import type {
  CanvasCutLine,
  CanvasTextLabel,
  DesignAsset,
  ExportSettings,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
  SourceFormat,
  SpotWhiteConfig,
} from '../types/dtf';
import { makeThumbUrl } from './canvasTrimmer';
import { normalizePanelDimensionsMap } from './panelDimensions';
import { normalizePanelRepeatCounts } from './repeatPlanner';
import { generateProjectSheetThumbnail } from './projectThumbnail';

const WORKSPACE_DB_NAME = 'nestprint_workspace_db';
const WORKSPACE_DB_VERSION = 3;
const WORKSPACE_STORE = 'project_state';
const SAVED_PROJECTS_STORE = 'saved_projects';
const ASSET_BLOBS_STORE = 'asset_blobs';
const ACTIVE_PROJECT_KEY = 'active_project_v1';

interface SerializedAssetMeta {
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
  isPriority?: boolean;
  priorityOrder?: number;
  lockRotation?: boolean;
  pngBlob?: Blob; // Optional legacy inline blob (v1/v2 records)
}

interface SerializedAsset extends SerializedAssetMeta {
  pngBlob: Blob;
}

interface PortableSerializedAsset {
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
  isPriority?: boolean;
  priorityOrder?: number;
  lockRotation?: boolean;
  pngDataUrl: string;
}

export interface PersistedWorkspaceData {
  savedAt: number;
  projectId?: string | null;
  projectName?: string;
  projectDate?: string;
  askSaveLocationEachSave?: boolean;
  assets: SerializedAssetMeta[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
}

export interface RestoredWorkspaceState {
  savedAt: number;
  projectId: string | null;
  projectName: string;
  projectDate: string;
  askSaveLocationEachSave: boolean;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels: CanvasTextLabel[];
  manualCutLines: CanvasCutLine[];
}

export interface SavedProjectSummary {
  id: string;
  name: string;
  projectDate: string; // YYYY-MM-DD (local production date)
  savedAt: number;
  assetCount: number;
  placedCount: number;
  sheetCount: number;
  usedLengthCm: number;
  rollLabel: string;
  thumbnailDataUrl?: string;
}

interface SavedProjectRecord extends SavedProjectSummary {
  assets: SerializedAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  roll?: RollConfig;
  spotConfig?: SpotWhiteConfig;
  exportSettings?: ExportSettings;
}

export interface RestoredProjectState {
  id: string;
  name: string;
  projectDate: string;
  savedAt: number;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels: CanvasTextLabel[];
  manualCutLines: CanvasCutLine[];
  roll?: RollConfig;
  spotConfig?: SpotWhiteConfig;
  exportSettings?: ExportSettings;
  thumbnailDataUrl?: string;
}

interface NestPrintProjectFileV1 {
  format: 'nestprint_project_v1';
  id?: string;
  name: string;
  projectDate: string;
  savedAt: number;
  thumbnailDataUrl?: string;
  assets: PortableSerializedAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  roll?: RollConfig;
  spotConfig?: SpotWhiteConfig;
  exportSettings?: ExportSettings;
}

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateKeyFromTimestamp(ts?: number): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
    return getTodayDateKey();
  }
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) {
    return getTodayDateKey();
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveRestoredWorkspaceProjectContext(record: {
  savedAt?: number;
  projectId?: string | null;
  projectName?: string;
  projectDate?: string;
  askSaveLocationEachSave?: boolean;
}): {
  projectId: string | null;
  projectName: string;
  projectDate: string;
  askSaveLocationEachSave: boolean;
} {
  const projectDate =
    typeof record.projectDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(record.projectDate.trim())
      ? record.projectDate.trim()
      : getDateKeyFromTimestamp(record.savedAt);
  const resolvedProjectId =
    typeof record.projectId === 'string' && record.projectId.trim()
      ? record.projectId
      : null;
  return {
    projectId: resolvedProjectId,
    projectName: typeof record.projectName === 'string' ? record.projectName : '',
    projectDate,
    askSaveLocationEachSave: Boolean(record.askSaveLocationEachSave) && !resolvedProjectId,
  };
}

export function normalizeDateKey(input?: string): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  return getTodayDateKey();
}

export function formatProjectDateLabel(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(dt);
  } catch {
    return dateKey;
  }
}

export function buildProjectFilename(name: string, projectDate: string): string {
  const safeDate = normalizeDateKey(projectDate);
  const safeName =
    (name || 'Proyek_DTF')
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Proyek_DTF';
  return `${safeDate}_${safeName}.nestprint`;
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(WORKSPACE_DB_NAME, WORKSPACE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
        db.createObjectStore(WORKSPACE_STORE);
      }
      if (!db.objectStoreNames.contains(SAVED_PROJECTS_STORE)) {
        const projectStore = db.createObjectStore(SAVED_PROJECTS_STORE, { keyPath: 'id' });
        projectStore.createIndex('projectDate', 'projectDate', { unique: false });
      }
      if (!db.objectStoreNames.contains(ASSET_BLOBS_STORE)) {
        db.createObjectStore(ASSET_BLOBS_STORE);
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

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal mengonversi blob gambar ke teks base64.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca blob gambar.'));
    reader.readAsDataURL(blob);
  });
}

function imageSrcToCanvas(
  src: string,
  fallbackW: number,
  fallbackH: number,
  onRevoke?: () => void
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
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
        onRevoke?.();
        resolve(canvas);
      } catch (err) {
        onRevoke?.();
        reject(err);
      }
    };
    img.onerror = () => {
      onRevoke?.();
      reject(new Error('Gagal memuat gambar proyek tersimpan.'));
    };
    img.src = src;
  });
}

function blobToCanvas(
  blob: Blob,
  fallbackW: number,
  fallbackH: number
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  return imageSrcToCanvas(url, fallbackW, fallbackH, () => URL.revokeObjectURL(url));
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  if (parts.length !== 2) {
    throw new Error('Format gambar di dalam file proyek tidak valid.');
  }
  const header = parts[0];
  const base64 = parts[1];
  const mimeMatch = /data:([^;]+);base64/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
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

async function serializeAssetsToBlobs(assets: DesignAsset[]): Promise<SerializedAsset[]> {
  return Promise.all(
    assets.map(async (a) => {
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
        isPriority: a.isPriority ? true : undefined,
        priorityOrder: typeof a.priorityOrder === 'number' ? a.priorityOrder : undefined,
        lockRotation: a.lockRotation ? true : undefined,
        pngBlob,
      };
    })
  );
}

async function deserializeBlobAssets(serialized: SerializedAsset[]): Promise<DesignAsset[]> {
  return Promise.all(
    serialized.map(async (sa) => {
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
        isPriority: sa.isPriority ? true : undefined,
        priorityOrder: typeof sa.priorityOrder === 'number' ? sa.priorityOrder : undefined,
        lockRotation: sa.lockRotation ? true : undefined,
      };
    })
  );
}

// Track which (asset.id -> canvas) has already been persisted in ASSET_BLOBS_STORE
const persistedAssetCanvasById = new Map<string, HTMLCanvasElement>();

export async function saveWorkspaceState(params: {
  projectId?: string | null;
  projectName?: string;
  projectDate?: string;
  askSaveLocationEachSave?: boolean;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
}): Promise<void> {
  if (typeof indexedDB === 'undefined') return;

  if (
    params.assets.length === 0 &&
    params.placedItems.length === 0 &&
    (!params.textLabels || params.textLabels.length === 0) &&
    (!params.manualCutLines || params.manualCutLines.length === 0)
  ) {
    await clearSavedWorkspace();
    return;
  }

  // Only PNG-encode & write assets that are new or whose canvas bitmap changed (e.g. trimmed)
  const blobsToPut: Array<{ id: string; blob: Blob; canvas: HTMLCanvasElement }> = [];
  for (const a of params.assets) {
    if (persistedAssetCanvasById.get(a.id) !== a.canvas) {
      const blob = await getCachedCanvasBlob(a.canvas);
      blobsToPut.push({ id: a.id, blob, canvas: a.canvas });
    }
  }

  const assetsMeta: SerializedAssetMeta[] = params.assets.map((a) => ({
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
    isPriority: a.isPriority ? true : undefined,
    priorityOrder: typeof a.priorityOrder === 'number' ? a.priorityOrder : undefined,
    lockRotation: a.lockRotation ? true : undefined,
  }));

  const payload: PersistedWorkspaceData = {
    savedAt: Date.now(),
    projectId: params.projectId ?? null,
    projectName: params.projectName ?? '',
    projectDate: normalizeDateKey(params.projectDate),
    askSaveLocationEachSave: Boolean(params.askSaveLocationEachSave),
    assets: assetsMeta,
    placedItems: params.placedItems,
    lockedSheetIndices: params.lockedSheetIndices,
    panelRepeatCounts: normalizePanelRepeatCounts(params.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(params.panelDimensionsCm),
    effectiveSheetLengthCm: params.effectiveSheetLengthCm,
    activeSheetIndex: params.activeSheetIndex,
    textLabels: Array.isArray(params.textLabels) ? params.textLabels : [],
    manualCutLines: Array.isArray(params.manualCutLines) ? params.manualCutLines : [],
  };

  const activeIds = new Set(params.assets.map((a) => a.id));
  const removedIds: string[] = [];
  for (const prevId of persistedAssetCanvasById.keys()) {
    if (!activeIds.has(prevId)) removedIds.push(prevId);
  }

  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([WORKSPACE_STORE, ASSET_BLOBS_STORE], 'readwrite');
      const blobStore = tx.objectStore(ASSET_BLOBS_STORE);
      for (const entry of blobsToPut) {
        blobStore.put(entry.blob, entry.id);
      }
      for (const oldId of removedIds) {
        blobStore.delete(oldId);
      }
      tx.objectStore(WORKSPACE_STORE).put(payload, ACTIVE_PROJECT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    for (const entry of blobsToPut) {
      persistedAssetCanvasById.set(entry.id, entry.canvas);
    }
    for (const oldId of removedIds) {
      persistedAssetCanvasById.delete(oldId);
    }
  } finally {
    db.close();
  }
}

export async function loadSavedWorkspace(): Promise<RestoredWorkspaceState | null> {
  if (typeof indexedDB === 'undefined') return null;

  let record: PersistedWorkspaceData | undefined;
  const blobMap = new Map<string, Blob>();
  const db = await openWorkspaceDb();
  try {
    record = await new Promise<PersistedWorkspaceData | undefined>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE, 'readonly');
      const req = tx.objectStore(WORKSPACE_STORE).get(ACTIVE_PROJECT_KEY);
      req.onsuccess = () => resolve(req.result as PersistedWorkspaceData | undefined);
      req.onerror = () => reject(req.error);
    });

    if (record && Array.isArray(record.assets) && record.assets.length > 0) {
      const missingIds = record.assets.filter((sa) => !sa.pngBlob).map((sa) => sa.id);
      if (missingIds.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(ASSET_BLOBS_STORE, 'readonly');
          const store = tx.objectStore(ASSET_BLOBS_STORE);
          for (const id of missingIds) {
            const req = store.get(id);
            req.onsuccess = () => {
              if (req.result instanceof Blob) {
                blobMap.set(id, req.result);
              }
            };
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
    }
  } finally {
    db.close();
  }

  if (!record || !Array.isArray(record.assets) || record.assets.length === 0) {
    return null;
  }

  const withBlobs: SerializedAsset[] = [];
  for (const sa of record.assets) {
    const blob = sa.pngBlob || blobMap.get(sa.id);
    if (!blob) continue;
    withBlobs.push({ ...sa, pngBlob: blob });
  }
  if (withBlobs.length === 0) return null;

  const restoredAssets = await deserializeBlobAssets(withBlobs);
  for (const a of restoredAssets) {
    persistedAssetCanvasById.set(a.id, a.canvas);
  }

  const restoredContext = resolveRestoredWorkspaceProjectContext(record);

  return {
    savedAt: record.savedAt,
    projectId: restoredContext.projectId,
    projectName: restoredContext.projectName,
    projectDate: restoredContext.projectDate,
    askSaveLocationEachSave: restoredContext.askSaveLocationEachSave,
    assets: restoredAssets,
    placedItems: Array.isArray(record.placedItems) ? record.placedItems : [],
    lockedSheetIndices: Array.isArray(record.lockedSheetIndices)
      ? record.lockedSheetIndices
      : [],
    panelRepeatCounts: normalizePanelRepeatCounts(record.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(record.panelDimensionsCm),
    effectiveSheetLengthCm: record.effectiveSheetLengthCm || 100,
    activeSheetIndex: record.activeSheetIndex || 0,
    textLabels: Array.isArray(record.textLabels) ? record.textLabels : [],
    manualCutLines: Array.isArray(record.manualCutLines) ? record.manualCutLines : [],
  };
}

export async function clearSavedWorkspace(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  persistedAssetCanvasById.clear();
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([WORKSPACE_STORE, ASSET_BLOBS_STORE], 'readwrite');
      tx.objectStore(WORKSPACE_STORE).delete(ACTIVE_PROJECT_KEY);
      tx.objectStore(ASSET_BLOBS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function createProjectId(projectDate: string): string {
  const cleanDate = normalizeDateKey(projectDate);
  return `prj_${cleanDate.replace(/-/g, '')}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export async function saveProjectToLibrary(params: {
  id?: string;
  name: string;
  projectDate: string;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  sheetCount: number;
  usedLengthCm: number;
  roll: RollConfig;
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
}): Promise<SavedProjectSummary> {
  if (typeof indexedDB === 'undefined') {
    throw new Error('Penyimpanan proyek browser tidak tersedia.');
  }

  const cleanDate = normalizeDateKey(params.projectDate);
  const cleanName = params.name.trim() || `Order ${cleanDate}`;
  const id = params.id || createProjectId(cleanDate);

  const serializedAssets = await serializeAssetsToBlobs(params.assets);
  const savedAt = Date.now();
  const thumbnailDataUrl = generateProjectSheetThumbnail({
    assets: params.assets,
    placedItems: params.placedItems,
    roll: params.roll,
    sheetHeightCm: params.effectiveSheetLengthCm,
    targetSheetIndex: params.activeSheetIndex,
  });

  const summary: SavedProjectSummary = {
    id,
    name: cleanName,
    projectDate: cleanDate,
    savedAt,
    assetCount: params.assets.length,
    placedCount: params.placedItems.length,
    sheetCount: Math.max(1, params.sheetCount || 1),
    usedLengthCm: Number((params.usedLengthCm || 0).toFixed(1)),
    rollLabel: `${params.roll.widthCm} × ${params.roll.lengthCm} cm`,
    thumbnailDataUrl,
  };

  const record: SavedProjectRecord = {
    ...summary,
    assets: serializedAssets,
    placedItems: params.placedItems,
    lockedSheetIndices: params.lockedSheetIndices,
    panelRepeatCounts: normalizePanelRepeatCounts(params.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(params.panelDimensionsCm),
    effectiveSheetLengthCm: params.effectiveSheetLengthCm,
    activeSheetIndex: params.activeSheetIndex,
    textLabels: Array.isArray(params.textLabels) ? params.textLabels : [],
    manualCutLines: Array.isArray(params.manualCutLines) ? params.manualCutLines : [],
    roll: params.roll,
    spotConfig: params.spotConfig,
    exportSettings: params.exportSettings,
  };

  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAVED_PROJECTS_STORE, 'readwrite');
      tx.objectStore(SAVED_PROJECTS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan proyek.'));
    });
  } finally {
    db.close();
  }

  return summary;
}

export async function listSavedProjects(): Promise<SavedProjectSummary[]> {
  if (typeof indexedDB === 'undefined') return [];

  const db = await openWorkspaceDb();
  let records: SavedProjectRecord[] = [];
  try {
    records = await new Promise<SavedProjectRecord[]>((resolve, reject) => {
      const tx = db.transaction(SAVED_PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(SAVED_PROJECTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as SavedProjectRecord[]) || []);
      req.onerror = () => reject(req.error || new Error('Gagal memuat daftar proyek.'));
    });
  } finally {
    db.close();
  }

  return records
    .map((r) => ({
      id: r.id,
      name: r.name,
      projectDate: normalizeDateKey(r.projectDate),
      savedAt: r.savedAt || Date.now(),
      assetCount: typeof r.assetCount === 'number' ? r.assetCount : r.assets?.length || 0,
      placedCount: typeof r.placedCount === 'number' ? r.placedCount : r.placedItems?.length || 0,
      sheetCount: r.sheetCount || 1,
      usedLengthCm: typeof r.usedLengthCm === 'number' ? r.usedLengthCm : 0,
      rollLabel:
        r.rollLabel ||
        (r.roll ? `${r.roll.widthCm} × ${r.roll.lengthCm} cm` : '57 × 100 cm'),
      thumbnailDataUrl: r.thumbnailDataUrl,
    }))
    .sort((a, b) => {
      if (a.projectDate !== b.projectDate) {
        return b.projectDate.localeCompare(a.projectDate);
      }
      return b.savedAt - a.savedAt;
    });
}

export async function loadProjectFromLibrary(id: string): Promise<RestoredProjectState | null> {
  if (typeof indexedDB === 'undefined') return null;

  const db = await openWorkspaceDb();
  let record: SavedProjectRecord | undefined;
  try {
    record = await new Promise<SavedProjectRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(SAVED_PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(SAVED_PROJECTS_STORE).get(id);
      req.onsuccess = () => resolve(req.result as SavedProjectRecord | undefined);
      req.onerror = () => reject(req.error || new Error('Gagal memuat proyek.'));
    });
  } finally {
    db.close();
  }

  if (!record || !Array.isArray(record.assets)) {
    return null;
  }

  const restoredAssets = await deserializeBlobAssets(record.assets);

  return {
    id: record.id,
    name: record.name,
    projectDate: normalizeDateKey(record.projectDate),
    savedAt: record.savedAt,
    assets: restoredAssets,
    placedItems: Array.isArray(record.placedItems) ? record.placedItems : [],
    lockedSheetIndices: Array.isArray(record.lockedSheetIndices)
      ? record.lockedSheetIndices
      : [],
    panelRepeatCounts: normalizePanelRepeatCounts(record.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(record.panelDimensionsCm),
    effectiveSheetLengthCm: record.effectiveSheetLengthCm || 100,
    activeSheetIndex: record.activeSheetIndex || 0,
    textLabels: Array.isArray(record.textLabels) ? record.textLabels : [],
    manualCutLines: Array.isArray(record.manualCutLines) ? record.manualCutLines : [],
    roll: record.roll,
    spotConfig: record.spotConfig,
    exportSettings: record.exportSettings,
  };
}

export async function deleteProjectFromLibrary(id: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAVED_PROJECTS_STORE, 'readwrite');
      tx.objectStore(SAVED_PROJECTS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menghapus proyek.'));
    });
  } finally {
    db.close();
  }
}

export async function serializeProjectToFileContent(params: {
  id?: string;
  name: string;
  projectDate: string;
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  activeSheetIndex: number;
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  roll: RollConfig;
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
}): Promise<{ filename: string; content: string }> {
  const cleanDate = normalizeDateKey(params.projectDate);
  const cleanName = params.name.trim() || `Order ${cleanDate}`;
  const serializedBlobs = await serializeAssetsToBlobs(params.assets);

  const portableAssets: PortableSerializedAsset[] = await Promise.all(
    serializedBlobs.map(async (sa) => {
      const pngDataUrl = await blobToDataUrl(sa.pngBlob);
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
        hasTransparency: sa.hasTransparency,
        layerCount: sa.layerCount,
        fileSizeBytes: sa.fileSizeBytes,
        isPriority: sa.isPriority ? true : undefined,
        priorityOrder: typeof sa.priorityOrder === 'number' ? sa.priorityOrder : undefined,
        lockRotation: sa.lockRotation ? true : undefined,
        pngDataUrl,
      };
    })
  );

  const thumbnailDataUrl = generateProjectSheetThumbnail({
    assets: params.assets,
    placedItems: params.placedItems,
    roll: params.roll,
    sheetHeightCm: params.effectiveSheetLengthCm,
    targetSheetIndex: params.activeSheetIndex,
  });

  const payload: NestPrintProjectFileV1 = {
    format: 'nestprint_project_v1',
    id: params.id,
    name: cleanName,
    projectDate: cleanDate,
    savedAt: Date.now(),
    thumbnailDataUrl,
    assets: portableAssets,
    placedItems: params.placedItems,
    lockedSheetIndices: params.lockedSheetIndices,
    panelRepeatCounts: normalizePanelRepeatCounts(params.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(params.panelDimensionsCm),
    effectiveSheetLengthCm: params.effectiveSheetLengthCm,
    activeSheetIndex: params.activeSheetIndex,
    textLabels: Array.isArray(params.textLabels) ? params.textLabels : [],
    manualCutLines: Array.isArray(params.manualCutLines) ? params.manualCutLines : [],
    roll: params.roll,
    spotConfig: params.spotConfig,
    exportSettings: params.exportSettings,
  };

  return {
    filename: buildProjectFilename(cleanName, cleanDate),
    content: JSON.stringify(payload),
  };
}

export async function serializeSavedProjectIdToFileContent(
  id: string
): Promise<{ filename: string; content: string } | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openWorkspaceDb();
  let record: SavedProjectRecord | undefined;
  try {
    record = await new Promise<SavedProjectRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(SAVED_PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(SAVED_PROJECTS_STORE).get(id);
      req.onsuccess = () => resolve(req.result as SavedProjectRecord | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }

  if (!record) return null;

  const portableAssets: PortableSerializedAsset[] = await Promise.all(
    record.assets.map(async (sa) => ({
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
      hasTransparency: sa.hasTransparency,
      layerCount: sa.layerCount,
      fileSizeBytes: sa.fileSizeBytes,
      isPriority: sa.isPriority ? true : undefined,
      priorityOrder: typeof sa.priorityOrder === 'number' ? sa.priorityOrder : undefined,
      lockRotation: sa.lockRotation ? true : undefined,
      pngDataUrl: await blobToDataUrl(sa.pngBlob),
    }))
  );

  const payload: NestPrintProjectFileV1 = {
    format: 'nestprint_project_v1',
    id: record.id,
    name: record.name,
    projectDate: normalizeDateKey(record.projectDate),
    savedAt: record.savedAt,
    thumbnailDataUrl: record.thumbnailDataUrl,
    assets: portableAssets,
    placedItems: record.placedItems || [],
    lockedSheetIndices: record.lockedSheetIndices || [],
    panelRepeatCounts: normalizePanelRepeatCounts(record.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(record.panelDimensionsCm),
    effectiveSheetLengthCm: record.effectiveSheetLengthCm || 100,
    activeSheetIndex: record.activeSheetIndex || 0,
    textLabels: Array.isArray(record.textLabels) ? record.textLabels : [],
    manualCutLines: Array.isArray(record.manualCutLines) ? record.manualCutLines : [],
    roll: record.roll,
    spotConfig: record.spotConfig,
    exportSettings: record.exportSettings,
  };

  return {
    filename: buildProjectFilename(record.name, record.projectDate),
    content: JSON.stringify(payload),
  };
}

export function validateProjectPayloadText(
  rawText: string
): Partial<NestPrintProjectFileV1> & {
  format: 'nestprint_project_v1';
  assets: PortableSerializedAsset[];
} {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('File proyek rusak atau bukan format .nestprint yang valid.');
  }

  const data = parsed as Partial<NestPrintProjectFileV1>;
  if (!data || data.format !== 'nestprint_project_v1' || !Array.isArray(data.assets)) {
    throw new Error('Format file proyek tidak dikenali oleh SofNest Studio.');
  }

  return data as Partial<NestPrintProjectFileV1> & {
    format: 'nestprint_project_v1';
    assets: PortableSerializedAsset[];
  };
}

export async function parseProjectContent(
  rawText: string,
  fallbackFilename = 'Proyek_Impor.nestprint'
): Promise<RestoredProjectState> {
  const data = validateProjectPayloadText(rawText);

  const restoredAssets: DesignAsset[] = await Promise.all(
    data.assets.map(async (pa) => {
      if (!pa || typeof pa.pngDataUrl !== 'string' || !pa.pngDataUrl.startsWith('data:image/')) {
        throw new Error(
          `Gambar desain "${pa?.name || 'tanpa nama'}" di dalam file proyek tidak valid.`
        );
      }
      // Decode via Blob URL cleanly, ensuring canvas bitmap matches original pixels
      const blob = dataUrlToBlob(pa.pngDataUrl);
      const canvas = await blobToCanvas(blob, pa.pixelWidth || 100, pa.pixelHeight || 100);
      const previewUrl = makeThumbUrl(canvas);
      return {
        id: pa.id,
        name: pa.name,
        sourceFormat: pa.sourceFormat,
        pixelWidth: pa.pixelWidth || canvas.width,
        pixelHeight: pa.pixelHeight || canvas.height,
        sourceDpi: pa.sourceDpi || 300,
        widthCm: pa.widthCm,
        heightCm: pa.heightCm,
        lockAspect: pa.lockAspect ?? true,
        quantity: pa.quantity || 1,
        canvas,
        previewUrl,
        hasTransparency: pa.hasTransparency ?? true,
        layerCount: pa.layerCount,
        fileSizeBytes: pa.fileSizeBytes,
        isPriority: pa.isPriority ? true : undefined,
        priorityOrder: typeof pa.priorityOrder === 'number' ? pa.priorityOrder : undefined,
        lockRotation: pa.lockRotation ? true : undefined,
      };
    })
  );

  const fallbackName = fallbackFilename.replace(/\.(nestprint|json)$/i, '') || 'Proyek Impor';

  const normalizedPlacedItems: PlacedItem[] = Array.isArray(data.placedItems)
    ? data.placedItems
        .filter((pi): pi is PlacedItem => Boolean(pi && typeof pi === 'object'))
        .map((pi, idx) => {
          const legacyRecord = pi as unknown as { id?: string; instanceId?: string };
          return {
            ...pi,
            id:
              typeof legacyRecord.id === 'string' && legacyRecord.id.trim()
                ? legacyRecord.id
                : typeof legacyRecord.instanceId === 'string' && legacyRecord.instanceId.trim()
                  ? legacyRecord.instanceId
                  : `item_restored_${idx}`,
          };
        })
    : [];

  return {
    id:
      data.id ||
      `prj_imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : fallbackName,
    projectDate: normalizeDateKey(data.projectDate),
    savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
    assets: restoredAssets,
    placedItems: normalizedPlacedItems,
    lockedSheetIndices: Array.isArray(data.lockedSheetIndices)
      ? data.lockedSheetIndices
      : [],
    panelRepeatCounts: normalizePanelRepeatCounts(data.panelRepeatCounts),
    panelDimensionsCm: normalizePanelDimensionsMap(data.panelDimensionsCm),
    effectiveSheetLengthCm: data.effectiveSheetLengthCm || 100,
    activeSheetIndex: data.activeSheetIndex || 0,
    textLabels: Array.isArray(data.textLabels) ? data.textLabels : [],
    manualCutLines: Array.isArray(data.manualCutLines) ? data.manualCutLines : [],
    roll: data.roll,
    spotConfig: data.spotConfig,
    exportSettings: data.exportSettings,
    thumbnailDataUrl:
      typeof data.thumbnailDataUrl === 'string' &&
      data.thumbnailDataUrl.startsWith('data:image/')
        ? data.thumbnailDataUrl
        : undefined,
  };
}

export async function parseProjectFile(file: File): Promise<RestoredProjectState> {
  const rawText = await file.text();
  return parseProjectContent(rawText, file.name);
}
