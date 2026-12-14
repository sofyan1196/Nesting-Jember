/**
 * Bridge for sending exported TIFF/PDF print jobs directly into a local
 * SAi FlexiPRINT Titan Production Manager Hot Folder using either:
 * 1) Electron Desktop native OS folder picker + IPC file writer (.exe mode), or
 * 2) Browser File System Access API + IndexedDB handle persistence (Web/PWA mode).
 */

export interface HotFolderWritable {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

export interface HotFolderFileHandle {
  name?: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable: () => Promise<HotFolderWritable>;
}

export interface HotFolderDirectoryHandle {
  name: string;
  desktopPath?: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getDirectoryHandle?: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<HotFolderDirectoryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<HotFolderFileHandle>;
}

interface NestPrintDesktopBridge {
  isElectron: boolean;
  platform: string;
  pickHotFolder: (options?: {
    title?: string;
    buttonLabel?: string;
  }) => Promise<{
    canceled: boolean;
    dirPath: string | null;
    name: string | null;
  }>;
  validateHotFolder: (dirPath: string) => Promise<{
    valid: boolean;
    dirPath?: string;
    name?: string;
  }>;
  writeHotFolderFile: (
    dirPath: string,
    filename: string,
    bytes: Uint8Array,
    subDir?: string
  ) => Promise<{ ok: boolean; filePath: string }>;
  openHotFolderWriteStream?: (
    dirPath: string,
    filename: string,
    subDir?: string
  ) => Promise<{ streamId: string; filePath: string }>;
  openSaveExportStream?: (defaultFilename: string) => Promise<{
    canceled: boolean;
    streamId: string | null;
    filePath: string | null;
    name: string | null;
  }>;
  writeHotFolderStreamChunk?: (
    streamId: string,
    chunk: Uint8Array
  ) => Promise<{ ok: boolean }>;
  closeHotFolderWriteStream?: (streamId: string) => Promise<{ ok: boolean }>;
  abortHotFolderWriteStream?: (streamId: string) => Promise<{ ok: boolean }>;
  ensureSubdir?: (
    dirPath: string,
    subDir: string
  ) => Promise<{ ok: boolean; subPath?: string }>;
  writeSubdirFile?: (
    dirPath: string,
    subDir: string,
    filename: string,
    content: string
  ) => Promise<{ ok: boolean; filePath: string }>;
  saveProjectFile?: (
    defaultFilename: string,
    content: string
  ) => Promise<{ canceled: boolean; filePath: string | null; name: string | null }>;
  validateProjectFile?: (filePath: string) => Promise<{
    valid: boolean;
    filePath?: string;
    name?: string;
  }>;
  writeProjectFileByPath?: (
    filePath: string,
    content: string
  ) => Promise<{ ok: boolean; filePath: string; name: string }>;
  consumePendingProjectFile?: () => Promise<DesktopProjectFilePayload | null>;
  openProjectFileDialog?: () => Promise<{
    canceled: boolean;
    file: DesktopProjectFilePayload | null;
  }>;
  openProjectFileByPath?: (filePath: string) => Promise<DesktopProjectFilePayload | null>;
  scanProjectFolder?: () => Promise<{
    canceled: boolean;
    dirPath: string | null;
    items: DesktopScannedNestprintItem[];
  }>;
  onOpenProjectFile?: (
    callback: (payload: DesktopProjectFilePayload) => void
  ) => () => void;
  onOpenAbout?: (callback: () => void) => () => void;
  onOpenShortcuts?: (callback: () => void) => () => void;
}

export interface DesktopScannedNestprintItem {
  name: string;
  filePath: string;
  sizeBytes: number;
  mtimeMs: number;
  projectName?: string;
  projectDate?: string;
  thumbnailDataUrl?: string;
  assetCount?: number;
  placedCount?: number;
}

export interface DesktopProjectFilePayload {
  name: string;
  filePath: string;
  content: string;
}

interface PickerWindow {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads';
  }) => Promise<HotFolderDirectoryHandle>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<HotFolderFileHandle & { name?: string }>;
  nestprintDesktop?: NestPrintDesktopBridge;
}

const DB_NAME = 'nestprint_hotfolder_db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'flexiprint_titan';
const DESKTOP_HOTFOLDER_KEY = 'nestprint_desktop_hotfolder_v1';
const PROJECT_HANDLE_KEY = 'project_local_folder';
const DESKTOP_PROJECT_FOLDER_KEY = 'nestprint_desktop_project_folder_v1';
const SESSION_TARGET_KEY = 'session_save_target_v1';
const DESKTOP_SESSION_TARGET_KEY = 'nestprint_desktop_session_target_v1';

export type SessionSaveTarget =
  | {
      kind: 'folder';
      handle: HotFolderDirectoryHandle;
      useDateSubdir: boolean;
    }
  | {
      kind: 'web_file';
      handle: HotFolderFileHandle;
      name: string;
    }
  | {
      kind: 'desktop_file';
      filePath: string;
      name: string;
    };

function getDesktopBridge(): NestPrintDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as PickerWindow).nestprintDesktop;
  return bridge && bridge.isElectron ? bridge : null;
}

export function isElectronDesktop(): boolean {
  return getDesktopBridge() !== null;
}

export function subscribeDesktopOpenAbout(callback: () => void): () => void {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.onOpenAbout !== 'function') {
    return () => {};
  }
  return desktop.onOpenAbout(callback);
}

export function subscribeDesktopOpenShortcuts(callback: () => void): () => void {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.onOpenShortcuts !== 'function') {
    return () => {};
  }
  return desktop.onOpenShortcuts(callback);
}

export async function saveProjectFileViaDesktop(
  defaultFilename: string,
  content: string
): Promise<{
  handled: boolean;
  canceled?: boolean;
  savedName?: string;
  filePath?: string;
}> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.saveProjectFile !== 'function') {
    return { handled: false };
  }
  const res = await desktop.saveProjectFile(defaultFilename, content);
  return {
    handled: true,
    canceled: res.canceled,
    savedName: res.name || defaultFilename,
    filePath: res.filePath || undefined,
  };
}

export async function consumePendingDesktopProjectFile(): Promise<DesktopProjectFilePayload | null> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.consumePendingProjectFile !== 'function') {
    return null;
  }
  try {
    return await desktop.consumePendingProjectFile();
  } catch {
    return null;
  }
}

export async function openProjectFileViaDesktop(): Promise<{
  handled: boolean;
  canceled?: boolean;
  file?: DesktopProjectFilePayload | null;
}> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.openProjectFileDialog !== 'function') {
    return { handled: false };
  }
  const res = await desktop.openProjectFileDialog();
  return {
    handled: true,
    canceled: res.canceled,
    file: res.file || null,
  };
}

export function subscribeDesktopOpenProjectFile(
  callback: (payload: DesktopProjectFilePayload) => void
): () => void {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.onOpenProjectFile !== 'function') {
    return () => {};
  }
  return desktop.onOpenProjectFile(callback);
}

export async function scanDesktopProjectFolder(): Promise<{
  handled: boolean;
  canceled?: boolean;
  dirPath?: string | null;
  items?: DesktopScannedNestprintItem[];
}> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.scanProjectFolder !== 'function') {
    return { handled: false };
  }
  const res = await desktop.scanProjectFolder();
  return {
    handled: true,
    canceled: res.canceled,
    dirPath: res.dirPath,
    items: res.items || [],
  };
}

export async function openDesktopProjectFileByPath(
  filePath: string
): Promise<DesktopProjectFilePayload | null> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.openProjectFileByPath !== 'function') {
    return null;
  }
  return desktop.openProjectFileByPath(filePath);
}

function createDesktopFolderHandle(dirPath: string, name: string): HotFolderDirectoryHandle {
  return {
    name,
    desktopPath: dirPath,
    getFileHandle: async () => {
      throw new Error('Mode desktop menggunakan IPC native untuk menulis file.');
    },
  };
}

export function isHotFolderApiSupported(): boolean {
  if (isElectronDesktop()) return true;
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as PickerWindow).showDirectoryPicker === 'function'
  );
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB Hot Folder.'));
  });
}

export async function loadSavedHotFolderHandle(): Promise<HotFolderDirectoryHandle | null> {
  const desktop = getDesktopBridge();
  if (desktop) {
    try {
      const raw = localStorage.getItem(DESKTOP_HOTFOLDER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { dirPath?: string; name?: string };
      if (!parsed.dirPath) return null;
      const check = await desktop.validateHotFolder(parsed.dirPath);
      if (!check.valid) {
        localStorage.removeItem(DESKTOP_HOTFOLDER_KEY);
        return null;
      }
      return createDesktopFolderHandle(
        check.dirPath || parsed.dirPath,
        check.name || parsed.name || parsed.dirPath
      );
    } catch {
      return null;
    }
  }

  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as HotFolderDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveHotFolderHandle(handle: HotFolderDirectoryHandle): Promise<void> {
  if (handle.desktopPath) {
    try {
      localStorage.setItem(
        DESKTOP_HOTFOLDER_KEY,
        JSON.stringify({ dirPath: handle.desktopPath, name: handle.name })
      );
    } catch {
      // Ignore storage errors
    }
    return;
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage errors
  }
}

export async function clearSavedHotFolderHandle(): Promise<void> {
  try {
    localStorage.removeItem(DESKTOP_HOTFOLDER_KEY);
  } catch {
    // Ignore storage errors
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage errors
  }
}

export async function pickAndSaveHotFolder(): Promise<{
  handle: HotFolderDirectoryHandle | null;
  error?: string;
}> {
  const desktop = getDesktopBridge();
  if (desktop) {
    try {
      const picked = await desktop.pickHotFolder();
      if (picked.canceled || !picked.dirPath) {
        return { handle: null };
      }
      const handle = createDesktopFolderHandle(
        picked.dirPath,
        picked.name || picked.dirPath
      );
      await saveHotFolderHandle(handle);
      return { handle };
    } catch (err) {
      return {
        handle: null,
        error: err instanceof Error ? err.message : 'Gagal memilih folder tujuan di Windows.',
      };
    }
  }

  if (!isHotFolderApiSupported()) {
    return {
      handle: null,
      error:
        'Browser ini belum mendukung akses folder langsung. Gunakan Chrome/Edge, pasang aplikasi Desktop PWA, atau gunakan versi aplikasi .exe Windows.',
    };
  }

  try {
    const picker = (window as unknown as PickerWindow).showDirectoryPicker!;
    const handle = await picker({
      id: 'flexiprint_titan_hotfolder',
      mode: 'readwrite',
      startIn: 'documents',
    });
    await saveHotFolderHandle(handle);
    return { handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null };
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      return {
        handle: null,
        error:
          'Akses folder langsung diblokir oleh mode pratinjau tersemat. Pasang sebagai Desktop App (Install PWA), buka di tab browser penuh, atau jalankan aplikasi versi .exe Windows.',
      };
    }
    return {
      handle: null,
      error: err instanceof Error ? err.message : 'Gagal memilih Hot Folder.',
    };
  }
}

export async function ensureHotFolderPermission(
  handle: HotFolderDirectoryHandle
): Promise<boolean> {
  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    try {
      const check = await desktop.validateHotFolder(handle.desktopPath);
      return check.valid;
    } catch {
      return false;
    }
  }

  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (typeof handle.requestPermission === 'function') {
      const next = await handle.requestPermission({ mode: 'readwrite' });
      return next === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeHotFolderSubdir(subDir?: string): string | undefined {
  if (typeof subDir !== 'string' || !subDir.trim()) return undefined;
  const cleaned = subDir
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return undefined;
  return cleaned;
}

export async function writeBlobToHotFolder(
  handle: HotFolderDirectoryHandle,
  filename: string,
  blob: Blob,
  subDir?: string
): Promise<void> {
  const safeSubdir = sanitizeHotFolderSubdir(subDir);
  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    // Use 8 MB chunked streaming over IPC when available so giant >1 GB TIFF/PRT files
    // never duplicate the whole buffer in Electron renderer RAM.
    if (
      blob.size > 8 * 1024 * 1024 &&
      typeof desktop.openHotFolderWriteStream === 'function' &&
      typeof desktop.writeHotFolderStreamChunk === 'function' &&
      typeof desktop.closeHotFolderWriteStream === 'function'
    ) {
      const CHUNK_SIZE = 8 * 1024 * 1024;
      const { streamId } = await desktop.openHotFolderWriteStream(
        handle.desktopPath,
        filename,
        safeSubdir
      );
      try {
        for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
          const slice = blob.slice(offset, Math.min(blob.size, offset + CHUNK_SIZE));
          const bytes = new Uint8Array(await slice.arrayBuffer());
          await desktop.writeHotFolderStreamChunk(streamId, bytes);
        }
        await desktop.closeHotFolderWriteStream(streamId);
        return;
      } catch (err) {
        await desktop.abortHotFolderWriteStream?.(streamId).catch(() => {});
        throw err;
      }
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    await desktop.writeHotFolderFile(handle.desktopPath, filename, bytes, safeSubdir);
    return;
  }

  const targetDirHandle =
    safeSubdir && typeof handle.getDirectoryHandle === 'function'
      ? await handle.getDirectoryHandle(safeSubdir, { create: true })
      : handle;
  const fileHandle = await targetDirHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}

export interface ExportDiskStreamSink {
  targetName: string;
  writeChunk: (chunk: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
}

export function canUseDesktopSaveStream(): boolean {
  const desktop = getDesktopBridge();
  return Boolean(
    desktop &&
      typeof desktop.openSaveExportStream === 'function' &&
      typeof desktop.writeHotFolderStreamChunk === 'function' &&
      typeof desktop.closeHotFolderWriteStream === 'function'
  );
}

function wrapElectronStreamSink(
  desktop: NestPrintDesktopBridge,
  streamId: string,
  targetName: string
): ExportDiskStreamSink {
  return {
    targetName,
    writeChunk: async (chunk: Uint8Array) => {
      await desktop.writeHotFolderStreamChunk!(streamId, chunk);
    },
    close: async () => {
      await desktop.closeHotFolderWriteStream!(streamId);
    },
    abort: async () => {
      await desktop.abortHotFolderWriteStream?.(streamId).catch(() => {});
    },
  };
}

export async function openHotFolderDiskStreamSink(
  handle: HotFolderDirectoryHandle,
  filename: string,
  subDir?: string
): Promise<ExportDiskStreamSink | null> {
  const safeSubdir = sanitizeHotFolderSubdir(subDir);
  const targetLabel = safeSubdir ? `${handle.name}/${safeSubdir}` : handle.name;
  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    if (
      typeof desktop.openHotFolderWriteStream === 'function' &&
      typeof desktop.writeHotFolderStreamChunk === 'function' &&
      typeof desktop.closeHotFolderWriteStream === 'function'
    ) {
      const { streamId } = await desktop.openHotFolderWriteStream(
        handle.desktopPath,
        filename,
        safeSubdir
      );
      return wrapElectronStreamSink(desktop, streamId, targetLabel);
    }
    return null;
  }

  try {
    const targetDirHandle =
      safeSubdir && typeof handle.getDirectoryHandle === 'function'
        ? await handle.getDirectoryHandle(safeSubdir, { create: true })
        : handle;
    const fileHandle = await targetDirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    return {
      targetName: targetLabel,
      writeChunk: async (chunk: Uint8Array) => {
        await writable.write(new Blob([chunk as unknown as BlobPart]));
      },
      close: async () => {
        await writable.close();
      },
      abort: async () => {
        await writable.close().catch(() => {});
      },
    };
  } catch {
    return null;
  }
}

export async function openDesktopSaveAsStreamSink(
  defaultFilename: string
): Promise<{ canceled: boolean; sink: ExportDiskStreamSink | null }> {
  const desktop = getDesktopBridge();
  if (
    !desktop ||
    typeof desktop.openSaveExportStream !== 'function' ||
    typeof desktop.writeHotFolderStreamChunk !== 'function' ||
    typeof desktop.closeHotFolderWriteStream !== 'function'
  ) {
    return { canceled: false, sink: null };
  }

  const res = await desktop.openSaveExportStream(defaultFilename);
  if (res.canceled || !res.streamId) {
    return { canceled: true, sink: null };
  }
  return {
    canceled: false,
    sink: wrapElectronStreamSink(desktop, res.streamId, res.name || defaultFilename),
  };
}

function sanitizeSubdirName(subDir: string): string {
  const cleaned = String(subDir || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return cleaned;
}

async function saveProjectFolderHandle(handle: HotFolderDirectoryHandle): Promise<void> {
  if (handle.desktopPath) {
    try {
      localStorage.setItem(
        DESKTOP_PROJECT_FOLDER_KEY,
        JSON.stringify({ dirPath: handle.desktopPath, name: handle.name })
      );
    } catch {
      // Ignore storage errors
    }
    return;
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, PROJECT_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage errors
  }
}

export async function loadSavedProjectFolderHandle(): Promise<HotFolderDirectoryHandle | null> {
  const desktop = getDesktopBridge();
  if (desktop) {
    try {
      const raw = localStorage.getItem(DESKTOP_PROJECT_FOLDER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { dirPath?: string; name?: string };
      if (!parsed.dirPath) return null;
      const check = await desktop.validateHotFolder(parsed.dirPath);
      if (!check.valid) {
        localStorage.removeItem(DESKTOP_PROJECT_FOLDER_KEY);
        return null;
      }
      return createDesktopFolderHandle(
        check.dirPath || parsed.dirPath,
        check.name || parsed.name || parsed.dirPath
      );
    } catch {
      return null;
    }
  }

  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PROJECT_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as HotFolderDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearSavedProjectFolderHandle(): Promise<void> {
  try {
    localStorage.removeItem(DESKTOP_PROJECT_FOLDER_KEY);
  } catch {
    // Ignore storage errors
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(PROJECT_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage errors
  }
}

export async function ensureProjectDateSubdir(
  handle: HotFolderDirectoryHandle,
  dateSubdir: string
): Promise<boolean> {
  const safeSubdir = sanitizeSubdirName(dateSubdir);
  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    if (typeof desktop.ensureSubdir !== 'function') return false;
    try {
      const res = await desktop.ensureSubdir(handle.desktopPath, safeSubdir);
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }

  try {
    const allowed = await ensureHotFolderPermission(handle);
    if (!allowed || typeof handle.getDirectoryHandle !== 'function') return false;
    await handle.getDirectoryHandle(safeSubdir, { create: true });
    return true;
  } catch {
    return false;
  }
}

export async function pickAndSaveProjectFolder(initialDateSubdir?: string): Promise<{
  handle: HotFolderDirectoryHandle | null;
  error?: string;
  createdSubdir?: boolean;
}> {
  const desktop = getDesktopBridge();
  if (desktop) {
    try {
      const picked = await desktop.pickHotFolder({
        title: 'Pilih Folder Proyek Lokal (Otomatis Buat Folder Tanggal)',
        buttonLabel: 'Pilih Folder Proyek',
      });
      if (picked.canceled || !picked.dirPath) {
        return { handle: null };
      }
      const handle = createDesktopFolderHandle(
        picked.dirPath,
        picked.name || picked.dirPath
      );
      await saveProjectFolderHandle(handle);
      let createdSubdir = false;
      if (initialDateSubdir) {
        createdSubdir = await ensureProjectDateSubdir(handle, initialDateSubdir);
      }
      return { handle, createdSubdir };
    } catch (err) {
      return {
        handle: null,
        error: err instanceof Error ? err.message : 'Gagal memilih folder proyek lokal di Windows.',
      };
    }
  }

  if (!isHotFolderApiSupported()) {
    return {
      handle: null,
      error:
        'Browser ini belum mendukung akses folder langsung. Gunakan Chrome/Edge, pasang Desktop PWA, atau gunakan aplikasi versi .exe Windows.',
    };
  }

  try {
    const picker = (window as unknown as PickerWindow).showDirectoryPicker!;
    const handle = await picker({
      id: 'sofnest_project_local_folder',
      mode: 'readwrite',
      startIn: 'documents',
    });
    await saveProjectFolderHandle(handle);
    let createdSubdir = false;
    if (initialDateSubdir) {
      createdSubdir = await ensureProjectDateSubdir(handle, initialDateSubdir);
    }
    return { handle, createdSubdir };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null };
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      return {
        handle: null,
        error:
          'Akses folder lokal langsung diblokir oleh mode pratinjau tersemat. Pasang sebagai Desktop App (Install PWA), buka di tab browser penuh, atau gunakan versi .exe Windows.',
      };
    }
    return {
      handle: null,
      error: err instanceof Error ? err.message : 'Gagal memilih Folder Proyek Lokal.',
    };
  }
}

export async function writeProjectToLocalFolder(
  handle: HotFolderDirectoryHandle,
  dateSubdir: string,
  filename: string,
  content: string
): Promise<void> {
  const safeSubdir = sanitizeSubdirName(dateSubdir);
  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    if (typeof desktop.writeSubdirFile !== 'function') {
      throw new Error('Bridge desktop belum mendukung penulisan subfolder proyek.');
    }
    await desktop.writeSubdirFile(handle.desktopPath, safeSubdir, filename, content);
    return;
  }

  const allowed = await ensureHotFolderPermission(handle);
  if (!allowed) {
    throw new Error(
      'Izin tulis ke Folder Proyek Lokal belum aktif. Buka menu Simpan/Proyek lalu pilih ulang folder lokal.'
    );
  }
  if (typeof handle.getDirectoryHandle !== 'function') {
    throw new Error('Browser ini tidak mendukung pembuatan subfolder tanggal otomatis.');
  }
  const subHandle = await handle.getDirectoryHandle(safeSubdir, { create: true });
  const fileHandle = await subHandle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(new Blob([content], { type: 'application/json' }));
  await writable.close();
}

export async function pickOneOffProjectFolder(options?: {
  title?: string;
  buttonLabel?: string;
}): Promise<{
  handle: HotFolderDirectoryHandle | null;
  canceled?: boolean;
  error?: string;
  unsupported?: boolean;
}> {
  const desktop = getDesktopBridge();
  if (desktop) {
    try {
      const picked = await desktop.pickHotFolder({
        title: options?.title || 'Pilih Folder Tujuan Simpan Proyek (.nestprint)',
        buttonLabel: options?.buttonLabel || 'Pilih Folder Ini',
      });
      if (picked.canceled || !picked.dirPath) {
        return { handle: null, canceled: true };
      }
      const handle = createDesktopFolderHandle(
        picked.dirPath,
        picked.name || picked.dirPath
      );
      return { handle, canceled: false };
    } catch (err) {
      return {
        handle: null,
        error: err instanceof Error ? err.message : 'Gagal memilih folder tujuan di Windows.',
      };
    }
  }

  if (!isHotFolderApiSupported()) {
    return {
      handle: null,
      unsupported: true,
      error:
        'Browser ini belum mendukung akses folder langsung. Gunakan tombol Simpan Sebagai (.nestprint) untuk memilih lokasi atau mengunduh file.',
    };
  }

  try {
    const picker = (window as unknown as PickerWindow).showDirectoryPicker!;
    const handle = await picker({
      id: 'sofnest_oneoff_project_folder',
      mode: 'readwrite',
      startIn: 'documents',
    });
    return { handle, canceled: false };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { handle: null, canceled: true };
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      return {
        handle: null,
        unsupported: true,
        error:
          'Akses folder langsung diblokir di mode pratinjau tersemat. Gunakan tombol Simpan Sebagai (.nestprint) untuk menyimpan file.',
      };
    }
    return {
      handle: null,
      error: err instanceof Error ? err.message : 'Gagal memilih folder tujuan.',
    };
  }
}

export async function writeProjectFileToFolder(params: {
  handle: HotFolderDirectoryHandle;
  filename: string;
  content: string;
  dateSubdir?: string;
}): Promise<{ targetPathLabel: string }> {
  const { handle, filename, content, dateSubdir } = params;
  const trimmedSubdir = typeof dateSubdir === 'string' ? dateSubdir.trim() : '';

  if (trimmedSubdir) {
    const safeSubdir = sanitizeSubdirName(trimmedSubdir);
    await writeProjectToLocalFolder(handle, safeSubdir, filename, content);
    return { targetPathLabel: `${handle.name}/${safeSubdir}` };
  }

  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    if (typeof desktop.writeSubdirFile !== 'function') {
      throw new Error('Bridge desktop belum mendukung penulisan file proyek.');
    }
    await desktop.writeSubdirFile(handle.desktopPath, '', filename, content);
    return { targetPathLabel: handle.name };
  }

  const allowed = await ensureHotFolderPermission(handle);
  if (!allowed) {
    throw new Error('Izin tulis ke folder tujuan belum diberikan.');
  }
  const fileHandle = await handle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(new Blob([content], { type: 'application/json' }));
  await writable.close();
  return { targetPathLabel: handle.name };
}

export async function saveProjectFileAs(params: {
  filename: string;
  content: string;
}): Promise<{
  canceled: boolean;
  savedName?: string;
  targetLabel?: string;
  fileHandle?: HotFolderFileHandle;
  filePath?: string;
  method: 'desktop' | 'web_picker' | 'download';
}> {
  const { filename, content } = params;
  const desktopRes = await saveProjectFileViaDesktop(filename, content);
  if (desktopRes.handled) {
    if (desktopRes.canceled) {
      return { canceled: true, method: 'desktop' };
    }
    return {
      canceled: false,
      savedName: desktopRes.savedName || filename,
      targetLabel: desktopRes.savedName || filename,
      filePath: desktopRes.filePath,
      method: 'desktop',
    };
  }

  const pickerWindow =
    typeof window !== 'undefined' ? (window as unknown as PickerWindow) : undefined;
  if (pickerWindow && typeof pickerWindow.showSaveFilePicker === 'function') {
    try {
      const fileHandle = await pickerWindow.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'File Proyek SofNest Studio (.nestprint)',
            accept: { 'application/json': ['.nestprint'] },
          },
        ],
      });
      const writable = await fileHandle.createWritable();
      await writable.write(new Blob([content], { type: 'application/json' }));
      await writable.close();
      const chosenName = fileHandle.name || filename;
      return {
        canceled: false,
        savedName: chosenName,
        targetLabel: chosenName,
        fileHandle,
        method: 'web_picker',
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { canceled: true, method: 'web_picker' };
      }
      if (!(err instanceof DOMException && err.name === 'SecurityError')) {
        throw err;
      }
      // Fall back to direct browser download if preview iframe blocks showSaveFilePicker
    }
  }

  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  return {
    canceled: false,
    savedName: filename,
    targetLabel: 'Folder Unduhan Browser',
    method: 'download',
  };
}

async function ensureFileHandlePermission(handle: HotFolderFileHandle): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (typeof handle.requestPermission === 'function') {
      const next = await handle.requestPermission({ mode: 'readwrite' });
      return next === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export async function clearSavedSessionSaveTarget(): Promise<void> {
  try {
    localStorage.removeItem(DESKTOP_SESSION_TARGET_KEY);
  } catch {
    // Ignore storage errors
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_TARGET_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage errors
  }
}

export async function saveSessionSaveTarget(
  target: SessionSaveTarget | null
): Promise<void> {
  if (!target) {
    await clearSavedSessionSaveTarget();
    return;
  }

  if (target.kind === 'desktop_file') {
    try {
      localStorage.setItem(
        DESKTOP_SESSION_TARGET_KEY,
        JSON.stringify({
          kind: 'desktop_file',
          filePath: target.filePath,
          name: target.name,
        })
      );
    } catch {
      // Ignore storage errors
    }
    return;
  }

  if (target.kind === 'folder' && target.handle.desktopPath) {
    try {
      localStorage.setItem(
        DESKTOP_SESSION_TARGET_KEY,
        JSON.stringify({
          kind: 'folder',
          dirPath: target.handle.desktopPath,
          name: target.handle.name,
          useDateSubdir: Boolean(target.useDateSubdir),
        })
      );
    } catch {
      // Ignore storage errors
    }
    return;
  }

  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(target, SESSION_TARGET_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage errors (e.g. non-cloneable test stub handles)
  }
}

export async function loadSavedSessionSaveTarget(): Promise<SessionSaveTarget | null> {
  const desktop = getDesktopBridge();
  if (desktop) {
    try {
      const raw = localStorage.getItem(DESKTOP_SESSION_TARGET_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        kind?: string;
        dirPath?: string;
        name?: string;
        useDateSubdir?: boolean;
        filePath?: string;
      };
      if (parsed.kind === 'folder' && parsed.dirPath) {
        const check = await desktop.validateHotFolder(parsed.dirPath);
        if (!check.valid) {
          localStorage.removeItem(DESKTOP_SESSION_TARGET_KEY);
          return null;
        }
        return {
          kind: 'folder',
          handle: createDesktopFolderHandle(
            check.dirPath || parsed.dirPath,
            check.name || parsed.name || parsed.dirPath
          ),
          useDateSubdir: Boolean(parsed.useDateSubdir),
        };
      }
      if (
        parsed.kind === 'desktop_file' &&
        parsed.filePath &&
        typeof desktop.validateProjectFile === 'function'
      ) {
        const check = await desktop.validateProjectFile(parsed.filePath);
        if (!check.valid || !check.filePath) {
          localStorage.removeItem(DESKTOP_SESSION_TARGET_KEY);
          return null;
        }
        return {
          kind: 'desktop_file',
          filePath: check.filePath,
          name: check.name || parsed.name || 'proyek.nestprint',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDb();
    return await new Promise<SessionSaveTarget | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(SESSION_TARGET_KEY);
      req.onsuccess = () => {
        const res = req.result as SessionSaveTarget | undefined;
        if (!res || typeof res !== 'object') {
          resolve(null);
          return;
        }
        if (res.kind === 'folder' && res.handle) {
          resolve(res);
          return;
        }
        if (res.kind === 'web_file' && res.handle) {
          resolve(res);
          return;
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function writeProjectToSessionTarget(params: {
  target: SessionSaveTarget;
  filename: string;
  projectDate: string;
  content: string;
}): Promise<{ targetPathLabel: string }> {
  const { target, filename, projectDate, content } = params;

  if (target.kind === 'folder') {
    return writeProjectFileToFolder({
      handle: target.handle,
      filename,
      content,
      dateSubdir: target.useDateSubdir ? projectDate : undefined,
    });
  }

  if (target.kind === 'web_file') {
    const allowed = await ensureFileHandlePermission(target.handle);
    if (!allowed) {
      throw new Error('Izin tulis ke file proyek tujuan belum diberikan.');
    }
    const writable = await target.handle.createWritable();
    await writable.write(new Blob([content], { type: 'application/json' }));
    await writable.close();
    return { targetPathLabel: target.name || target.handle.name || filename };
  }

  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.writeProjectFileByPath !== 'function') {
    throw new Error('Bridge desktop belum mendukung pembaruan file proyek langsung.');
  }
  const written = await desktop.writeProjectFileByPath(target.filePath, content);
  return { targetPathLabel: written.name || target.name || filename };
}



