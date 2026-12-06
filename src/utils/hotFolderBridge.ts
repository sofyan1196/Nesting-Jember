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
  createWritable: () => Promise<HotFolderWritable>;
}

export interface HotFolderDirectoryHandle {
  name: string;
  desktopPath?: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<HotFolderFileHandle>;
}

interface NestPrintDesktopBridge {
  isElectron: boolean;
  platform: string;
  pickHotFolder: () => Promise<{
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
    bytes: Uint8Array
  ) => Promise<{ ok: boolean; filePath: string }>;
  saveProjectFile?: (
    defaultFilename: string,
    content: string
  ) => Promise<{ canceled: boolean; filePath: string | null; name: string | null }>;
  onOpenAbout?: (callback: () => void) => () => void;
  onOpenShortcuts?: (callback: () => void) => () => void;
}

interface PickerWindow {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads';
  }) => Promise<HotFolderDirectoryHandle>;
  nestprintDesktop?: NestPrintDesktopBridge;
}

const DB_NAME = 'nestprint_hotfolder_db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'flexiprint_titan';
const DESKTOP_HOTFOLDER_KEY = 'nestprint_desktop_hotfolder_v1';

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
): Promise<{ handled: boolean; canceled?: boolean; savedName?: string }> {
  const desktop = getDesktopBridge();
  if (!desktop || typeof desktop.saveProjectFile !== 'function') {
    return { handled: false };
  }
  const res = await desktop.saveProjectFile(defaultFilename, content);
  return {
    handled: true,
    canceled: res.canceled,
    savedName: res.name || defaultFilename,
  };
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

export async function writeBlobToHotFolder(
  handle: HotFolderDirectoryHandle,
  filename: string,
  blob: Blob
): Promise<void> {
  const desktop = getDesktopBridge();
  if (desktop && handle.desktopPath) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await desktop.writeHotFolderFile(handle.desktopPath, filename, bytes);
    return;
  }

  const fileHandle = await handle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}
