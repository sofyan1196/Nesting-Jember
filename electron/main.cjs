const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { extractProjectFilePathFromArgv } = require('./projectFileArgs.cjs');
const { createDesktopUpdaterController } = require('./updater.cjs');

let mainWindow = null;
let pendingOpenProjectFilePath = null;
let rendererReadyForFileEvents = false;
const authorizedDirs = new Set();
const authorizedProjectFiles = new Set();
const activeWriteStreams = new Map();
let updaterController = null;

function isExistingFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

async function readProjectFilePayload(filePath) {
  const content = await fs.promises.readFile(filePath, 'utf8');
  return {
    name: path.basename(filePath),
    filePath,
    content,
  };
}

function deliverOrQueueProjectFile(filePath) {
  if (!filePath || !isExistingFile(filePath)) return;
  authorizeProjectFilePath(filePath);
  if (mainWindow && !mainWindow.isDestroyed() && rendererReadyForFileEvents) {
    readProjectFilePayload(filePath)
      .then((payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('nestprint:open-project-file', payload);
        }
      })
      .catch(() => {
        // Ignore unreadable file errors
      });
  } else {
    pendingOpenProjectFilePath = filePath;
  }
}

pendingOpenProjectFilePath = extractProjectFilePathFromArgv(process.argv, isExistingFile);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const targetFile = extractProjectFilePathFromArgv(commandLine, isExistingFile);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    if (targetFile) {
      deliverOrQueueProjectFile(targetFile);
    }
  });
}

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  deliverOrQueueProjectFile(filePath);
});

function getAuthStorePath() {
  return path.join(app.getPath('userData'), 'authorized-hotfolders.json');
}

function loadAuthorizedDirs() {
  try {
    const raw = fs.readFileSync(getAuthStorePath(), 'utf8');
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      for (const dir of list) {
        if (typeof dir === 'string' && dir.trim()) {
          authorizedDirs.add(path.resolve(dir));
        }
      }
    }
  } catch {
    // First run or missing store
  }
}

function persistAuthorizedDirs() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(
      getAuthStorePath(),
      JSON.stringify(Array.from(authorizedDirs)),
      'utf8'
    );
  } catch {
    // Ignore store write errors
  }
}

function getAuthFilesStorePath() {
  return path.join(app.getPath('userData'), 'authorized-project-files.json');
}

function isProjectFileExtension(filePath) {
  return /\.(nestprint|json)$/i.test(String(filePath || ''));
}

function loadAuthorizedProjectFiles() {
  try {
    const raw = fs.readFileSync(getAuthFilesStorePath(), 'utf8');
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      for (const filePath of list) {
        if (typeof filePath === 'string' && filePath.trim() && isProjectFileExtension(filePath)) {
          authorizedProjectFiles.add(path.resolve(filePath));
        }
      }
    }
  } catch {
    // First run or missing store
  }
}

function persistAuthorizedProjectFiles() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const recent = Array.from(authorizedProjectFiles).slice(-50);
    fs.writeFileSync(getAuthFilesStorePath(), JSON.stringify(recent), 'utf8');
  } catch {
    // Ignore store write errors
  }
}

function authorizeProjectFilePath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const resolved = path.resolve(filePath);
  if (!isProjectFileExtension(resolved)) return null;
  authorizedProjectFiles.add(resolved);
  persistAuthorizedProjectFiles();
  return resolved;
}

function isExistingDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function resolveSafeTargetPath(dirPath, filename, subDir) {
  const resolvedDir = path.resolve(String(dirPath || ''));
  if (!authorizedDirs.has(resolvedDir) || !isExistingDirectory(resolvedDir)) {
    throw new Error('Folder tujuan belum dipilih atau tidak lagi tersedia.');
  }

  let targetDir = resolvedDir;
  if (typeof subDir === 'string' && subDir.trim()) {
    const safeSub = subDir
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
      .trim();
    if (safeSub && safeSub !== '.' && safeSub !== '..') {
      const candidateSub = path.resolve(resolvedDir, safeSub);
      if (path.dirname(candidateSub) !== resolvedDir) {
        throw new Error('Nama subfolder tanggal tidak valid.');
      }
      targetDir = candidateSub;
    }
  }

  const baseName = path
    .basename(String(filename || 'export.tif'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim();

  if (!baseName || baseName === '.' || baseName === '..') {
    throw new Error('Nama file output tidak valid.');
  }

  const targetPath = path.resolve(targetDir, baseName);
  if (path.dirname(targetPath) !== targetDir) {
    throw new Error('Jalur penulisan file di luar folder yang dipilih.');
  }

  return { targetDir, targetPath };
}

function createWindow() {
  const iconPath = path.join(__dirname, '../public/pwa-512x512.png');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#1A1B1E',
    title: `SofNest Studio — DTF Auto-Nesting & Pre-Press (v${app.getVersion()})`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const menuTemplate = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Buka File Proyek (.nestprint)...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: async () => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            const res = await dialog.showOpenDialog(mainWindow, {
              title: 'Buka File Proyek SofNest Studio (.nestprint)',
              buttonLabel: 'Buka Proyek',
              properties: ['openFile'],
              filters: [
                { name: 'Proyek SofNest Studio', extensions: ['nestprint'] },
                { name: 'JSON', extensions: ['json'] },
              ],
            });
            if (!res.canceled && res.filePaths && res.filePaths[0]) {
              deliverOrQueueProjectFile(res.filePaths[0]);
            }
          },
        },
        { type: 'separator' },
        { role: 'reload', label: 'Muat Ulang' },
        { role: 'quit', label: 'Keluar' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Bantuan',
      submenu: [
        {
          label: 'Daftar Shortcut Keyboard',
          accelerator: 'F1',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('nestprint:open-shortcuts');
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Cek Pembaruan Aplikasi...',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('nestprint:open-about');
            }
            if (updaterController) {
              updaterController.checkForUpdates().catch(() => {});
            }
          },
        },
        {
          label: 'Tentang SofNest Studio',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('nestprint:open-about');
            }
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const startUrl = process.env.ELECTRON_START_URL;
  if (startUrl) {
    mainWindow.loadURL(startUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    rendererReadyForFileEvents = false;
  });
}

ipcMain.handle('nestprint:pick-directory', async (_event, options) => {
  const opts = options && typeof options === 'object' ? options : {};
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title:
      typeof opts.title === 'string' && opts.title.trim()
        ? opts.title
        : 'Pilih Folder Tujuan Cetak (Hot Folder FlexiPRINT)',
    buttonLabel:
      typeof opts.buttonLabel === 'string' && opts.buttonLabel.trim()
        ? opts.buttonLabel
        : 'Pilih Folder Ini',
    properties: ['openDirectory', 'createDirectory'],
  });

  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return { canceled: true, dirPath: null, name: null };
  }

  const chosenPath = path.resolve(result.filePaths[0]);
  authorizedDirs.add(chosenPath);
  persistAuthorizedDirs();

  return {
    canceled: false,
    dirPath: chosenPath,
    name: path.basename(chosenPath) || chosenPath,
  };
});

ipcMain.handle('nestprint:validate-directory', async (_event, dirPath) => {
  if (typeof dirPath !== 'string' || !dirPath.trim()) {
    return { valid: false };
  }
  const resolved = path.resolve(dirPath);
  if (!authorizedDirs.has(resolved) || !isExistingDirectory(resolved)) {
    return { valid: false };
  }
  return {
    valid: true,
    dirPath: resolved,
    name: path.basename(resolved) || resolved,
  };
});

ipcMain.handle('nestprint:write-file', async (_event, payload) => {
  const { dirPath, filename, bytes, subDir } = payload || {};
  const { targetDir, targetPath } = resolveSafeTargetPath(dirPath, filename, subDir);
  await fs.promises.mkdir(targetDir, { recursive: true });
  const buffer = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
  await fs.promises.writeFile(targetPath, buffer);
  return { ok: true, filePath: targetPath };
});

ipcMain.handle('nestprint:open-write-stream', async (_event, payload) => {
  const { dirPath, filename, subDir } = payload || {};
  const { targetDir, targetPath } = resolveSafeTargetPath(dirPath, filename, subDir);
  await fs.promises.mkdir(targetDir, { recursive: true });
  const streamId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random()}`;
  const stream = fs.createWriteStream(targetPath);
  await new Promise((resolve, reject) => {
    stream.once('open', resolve);
    stream.once('error', reject);
  });
  activeWriteStreams.set(streamId, { stream, targetPath });
  return { streamId, filePath: targetPath };
});

ipcMain.handle('nestprint:open-save-export-stream', async (_event, payload) => {
  const { defaultFilename } = payload || {};
  const rawName = path
    .basename(String(defaultFilename || 'DTF1.prt'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim();
  const safeName = rawName && rawName !== '.' && rawName !== '..' ? rawName : 'DTF1.prt';
  const ext = path.extname(safeName).replace(/^\./, '').toLowerCase();
  const filters =
    ext === 'prt'
      ? [{ name: 'File Cetak Mesin .PRT', extensions: ['prt'] }]
      : ext === 'tiff' || ext === 'tif'
        ? [{ name: 'TIFF Siap RIP', extensions: ['tiff', 'tif'] }]
        : [{ name: 'Semua File', extensions: ['*'] }];

  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: 'Simpan Langsung ke Disk (Mode Hemat Memori)',
    buttonLabel: 'Simpan & Stream',
    defaultPath: safeName,
    filters,
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true, streamId: null, filePath: null, name: null };
  }

  const streamId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random()}`;
  const stream = fs.createWriteStream(result.filePath);
  await new Promise((resolve, reject) => {
    stream.once('open', resolve);
    stream.once('error', reject);
  });
  activeWriteStreams.set(streamId, { stream, targetPath: result.filePath });
  return {
    canceled: false,
    streamId,
    filePath: result.filePath,
    name: path.basename(result.filePath),
  };
});

ipcMain.handle('nestprint:write-stream-chunk', async (_event, payload) => {
  const { streamId, chunk } = payload || {};
  const entry = activeWriteStreams.get(streamId);
  if (!entry) {
    throw new Error('Stream penulisan Hot Folder tidak ditemukan.');
  }
  const buffer = Buffer.isBuffer(chunk)
    ? chunk
    : Buffer.from(chunk instanceof ArrayBuffer ? new Uint8Array(chunk) : chunk);
  if (!entry.stream.write(buffer)) {
    await new Promise((resolve, reject) => {
      entry.stream.once('drain', resolve);
      entry.stream.once('error', reject);
    });
  }
  return { ok: true };
});

ipcMain.handle('nestprint:close-write-stream', async (_event, streamId) => {
  const entry = activeWriteStreams.get(streamId);
  if (!entry) return { ok: true };
  activeWriteStreams.delete(streamId);
  await new Promise((resolve, reject) => {
    entry.stream.once('error', reject);
    entry.stream.end(resolve);
  });
  return { ok: true };
});

ipcMain.handle('nestprint:abort-write-stream', async (_event, streamId) => {
  const entry = activeWriteStreams.get(streamId);
  if (!entry) return { ok: true };
  activeWriteStreams.delete(streamId);
  entry.stream.destroy();
  fs.unlink(entry.targetPath, () => {});
  return { ok: true };
});

function resolveSafeSubdirPath(dirPath, subDir) {
  const resolvedDir = path.resolve(String(dirPath || ''));
  if (!authorizedDirs.has(resolvedDir) || !isExistingDirectory(resolvedDir)) {
    throw new Error('Folder proyek lokal belum dipilih atau tidak lagi tersedia.');
  }
  const safeSub = String(subDir || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .trim();
  if (!safeSub || safeSub === '.' || safeSub === '..') {
    return resolvedDir;
  }
  const targetSub = path.resolve(resolvedDir, safeSub);
  if (path.dirname(targetSub) !== resolvedDir) {
    throw new Error('Nama subfolder tanggal tidak valid.');
  }
  return targetSub;
}

ipcMain.handle('nestprint:ensure-subdir', async (_event, payload) => {
  const { dirPath, subDir } = payload || {};
  const targetSub = resolveSafeSubdirPath(dirPath, subDir);
  await fs.promises.mkdir(targetSub, { recursive: true });
  return { ok: true, subPath: targetSub };
});

ipcMain.handle('nestprint:write-subdir-file', async (_event, payload) => {
  const { dirPath, subDir, filename, content } = payload || {};
  const targetSub = resolveSafeSubdirPath(dirPath, subDir);
  await fs.promises.mkdir(targetSub, { recursive: true });

  const baseName = path
    .basename(String(filename || 'proyek.nestprint'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim();
  if (!baseName || baseName === '.' || baseName === '..') {
    throw new Error('Nama file proyek tidak valid.');
  }
  const targetPath = path.resolve(targetSub, baseName);
  if (path.dirname(targetPath) !== targetSub) {
    throw new Error('Jalur penulisan proyek di luar folder yang dipilih.');
  }
  await fs.promises.writeFile(targetPath, String(content || ''), 'utf8');
  return { ok: true, filePath: targetPath };
});

ipcMain.handle('nestprint:save-project-file', async (_event, payload) => {
  const { defaultFilename, content } = payload || {};
  const rawName = path
    .basename(String(defaultFilename || 'proyek.nestprint'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim();
  const safeName = rawName && rawName !== '.' && rawName !== '..' ? rawName : 'proyek.nestprint';

  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: 'Simpan File Proyek SofNest Studio (.nestprint)',
    buttonLabel: 'Simpan Proyek',
    defaultPath: safeName,
    filters: [
      { name: 'Proyek SofNest Studio', extensions: ['nestprint'] },
      { name: 'JSON', extensions: ['json'] },
    ],
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true, filePath: null, name: null };
  }

  const resolvedSaved = authorizeProjectFilePath(result.filePath) || path.resolve(result.filePath);
  await fs.promises.writeFile(resolvedSaved, String(content || ''), 'utf8');
  return {
    canceled: false,
    filePath: resolvedSaved,
    name: path.basename(resolvedSaved),
  };
});

ipcMain.handle('nestprint:validate-project-file', async (_event, filePath) => {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    return { valid: false };
  }
  const resolved = path.resolve(filePath);
  if (
    !authorizedProjectFiles.has(resolved) ||
    !isProjectFileExtension(resolved) ||
    !isExistingFile(resolved)
  ) {
    return { valid: false };
  }
  return {
    valid: true,
    filePath: resolved,
    name: path.basename(resolved),
  };
});

ipcMain.handle('nestprint:write-project-file-by-path', async (_event, payload) => {
  const { filePath, content } = payload || {};
  const resolved = path.resolve(String(filePath || ''));
  if (
    !authorizedProjectFiles.has(resolved) ||
    !isProjectFileExtension(resolved) ||
    !isExistingDirectory(path.dirname(resolved))
  ) {
    throw new Error('Lokasi file proyek .nestprint belum diotorisasi atau foldernya tidak tersedia.');
  }
  await fs.promises.writeFile(resolved, String(content || ''), 'utf8');
  return {
    ok: true,
    filePath: resolved,
    name: path.basename(resolved),
  };
});

ipcMain.handle('nestprint:consume-pending-project-file', async () => {
  rendererReadyForFileEvents = true;
  if (!pendingOpenProjectFilePath) return null;
  const targetPath = pendingOpenProjectFilePath;
  pendingOpenProjectFilePath = null;
  if (!isExistingFile(targetPath)) return null;
  try {
    authorizeProjectFilePath(targetPath);
    return await readProjectFilePayload(targetPath);
  } catch {
    return null;
  }
});

ipcMain.handle('nestprint:open-project-dialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Buka File Proyek SofNest Studio (.nestprint)',
    buttonLabel: 'Buka Proyek',
    properties: ['openFile'],
    filters: [
      { name: 'Proyek SofNest Studio', extensions: ['nestprint'] },
      { name: 'JSON', extensions: ['json'] },
    ],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return { canceled: true, file: null };
  }
  const targetPath = result.filePaths[0];
  authorizeProjectFilePath(targetPath);
  const file = await readProjectFilePayload(targetPath);
  return { canceled: false, file };
});

function extractThumbnailSummaryFromFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.format !== 'nestprint_project_v1') return null;
    const thumb =
      typeof parsed.thumbnailDataUrl === 'string' &&
      parsed.thumbnailDataUrl.startsWith('data:image/')
        ? parsed.thumbnailDataUrl
        : parsed.assets &&
            parsed.assets[0] &&
            typeof parsed.assets[0].pngDataUrl === 'string' &&
            parsed.assets[0].pngDataUrl.startsWith('data:image/')
          ? parsed.assets[0].pngDataUrl
          : undefined;
    return {
      projectName: typeof parsed.name === 'string' ? parsed.name : undefined,
      projectDate: typeof parsed.projectDate === 'string' ? parsed.projectDate : undefined,
      thumbnailDataUrl: thumb,
      assetCount: Array.isArray(parsed.assets) ? parsed.assets.length : 0,
      placedCount: Array.isArray(parsed.placedItems) ? parsed.placedItems.length : 0,
    };
  } catch {
    return null;
  }
}

const authorizedProjectScanFiles = new Set();

ipcMain.handle('nestprint:scan-project-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Pilih Folder untuk Pratinjau Thumbnail File .nestprint',
    buttonLabel: 'Pindai Folder Ini',
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return { canceled: true, dirPath: null, items: [] };
  }
  const dirPath = path.resolve(result.filePaths[0]);
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/\.nestprint$/i.test(entry.name)) continue;
    const fullPath = path.resolve(dirPath, entry.name);
    let stat;
    try {
      stat = await fs.promises.stat(fullPath);
    } catch {
      continue;
    }
    authorizedProjectScanFiles.add(fullPath);
    const meta = extractThumbnailSummaryFromFile(fullPath) || {};
    items.push({
      name: entry.name,
      filePath: fullPath,
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      projectName: meta.projectName,
      projectDate: meta.projectDate,
      thumbnailDataUrl: meta.thumbnailDataUrl,
      assetCount: meta.assetCount,
      placedCount: meta.placedCount,
    });
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { canceled: false, dirPath, items };
});

ipcMain.handle('nestprint:open-project-file-by-path', async (_event, filePath) => {
  const resolved = path.resolve(String(filePath || ''));
  if (!authorizedProjectScanFiles.has(resolved) || !isExistingFile(resolved)) {
    throw new Error('File .nestprint tidak ditemukan atau belum diotorisasi.');
  }
  authorizeProjectFilePath(resolved);
  return readProjectFilePayload(resolved);
});

ipcMain.handle('nestprint:updater-get-status', async () => {
  return updaterController ? updaterController.getStatus() : null;
});

ipcMain.handle('nestprint:updater-check', async (_event, feedUrlOverride) => {
  if (!updaterController) return null;
  return updaterController.checkForUpdates(feedUrlOverride);
});

ipcMain.handle('nestprint:updater-download', async () => {
  if (!updaterController) return null;
  return updaterController.downloadUpdate();
});

ipcMain.handle('nestprint:updater-install', async () => {
  if (!updaterController) return { ok: false, reason: 'Updater belum siap.' };
  return updaterController.quitAndInstall();
});

ipcMain.handle('nestprint:updater-set-prefs', async (_event, prefsPatch) => {
  if (!updaterController) return null;
  return updaterController.setPreferences(prefsPatch);
});

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  loadAuthorizedDirs();
  loadAuthorizedProjectFiles();
  updaterController = createDesktopUpdaterController({
    app,
    shell,
    getMainWindow: () => mainWindow,
  });
  createWindow();
  updaterController.scheduleStartupCheck();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  for (const [, entry] of activeWriteStreams) {
    try {
      entry.stream.destroy();
    } catch {
      // Ignore cleanup errors
    }
  }
  activeWriteStreams.clear();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
