const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
const authorizedDirs = new Set();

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

function isExistingDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function resolveSafeTargetPath(dirPath, filename) {
  const resolvedDir = path.resolve(String(dirPath || ''));
  if (!authorizedDirs.has(resolvedDir) || !isExistingDirectory(resolvedDir)) {
    throw new Error('Folder tujuan belum dipilih atau tidak lagi tersedia.');
  }

  const baseName = path
    .basename(String(filename || 'export.tif'))
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .trim();

  if (!baseName || baseName === '.' || baseName === '..') {
    throw new Error('Nama file output tidak valid.');
  }

  const targetPath = path.resolve(resolvedDir, baseName);
  if (path.dirname(targetPath) !== resolvedDir) {
    throw new Error('Jalur penulisan file di luar folder yang dipilih.');
  }

  return targetPath;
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
      submenu: [{ role: 'reload', label: 'Muat Ulang' }, { role: 'quit', label: 'Keluar' }],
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
  const { dirPath, filename, bytes } = payload || {};
  const targetPath = resolveSafeTargetPath(dirPath, filename);
  const buffer = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes);
  await fs.promises.writeFile(targetPath, buffer);
  return { ok: true, filePath: targetPath };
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

  await fs.promises.writeFile(result.filePath, String(content || ''), 'utf8');
  return {
    canceled: false,
    filePath: result.filePath,
    name: path.basename(result.filePath),
  };
});

app.whenReady().then(() => {
  loadAuthorizedDirs();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
