const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nestprintDesktop', {
  isElectron: true,
  platform: process.platform,
  pickHotFolder: (options) => ipcRenderer.invoke('nestprint:pick-directory', options),
  validateHotFolder: (dirPath) =>
    ipcRenderer.invoke('nestprint:validate-directory', dirPath),
  writeHotFolderFile: (dirPath, filename, bytes, subDir) =>
    ipcRenderer.invoke('nestprint:write-file', { dirPath, filename, bytes, subDir }),
  openHotFolderWriteStream: (dirPath, filename, subDir) =>
    ipcRenderer.invoke('nestprint:open-write-stream', { dirPath, filename, subDir }),
  openSaveExportStream: (defaultFilename) =>
    ipcRenderer.invoke('nestprint:open-save-export-stream', { defaultFilename }),
  writeHotFolderStreamChunk: (streamId, chunk) =>
    ipcRenderer.invoke('nestprint:write-stream-chunk', { streamId, chunk }),
  closeHotFolderWriteStream: (streamId) =>
    ipcRenderer.invoke('nestprint:close-write-stream', streamId),
  abortHotFolderWriteStream: (streamId) =>
    ipcRenderer.invoke('nestprint:abort-write-stream', streamId),
  ensureSubdir: (dirPath, subDir) =>
    ipcRenderer.invoke('nestprint:ensure-subdir', { dirPath, subDir }),
  writeSubdirFile: (dirPath, subDir, filename, content) =>
    ipcRenderer.invoke('nestprint:write-subdir-file', {
      dirPath,
      subDir,
      filename,
      content,
    }),
  saveProjectFile: (defaultFilename, content) =>
    ipcRenderer.invoke('nestprint:save-project-file', { defaultFilename, content }),
  validateProjectFile: (filePath) =>
    ipcRenderer.invoke('nestprint:validate-project-file', filePath),
  writeProjectFileByPath: (filePath, content) =>
    ipcRenderer.invoke('nestprint:write-project-file-by-path', { filePath, content }),
  consumePendingProjectFile: () =>
    ipcRenderer.invoke('nestprint:consume-pending-project-file'),
  openProjectFileDialog: () =>
    ipcRenderer.invoke('nestprint:open-project-dialog'),
  openProjectFileByPath: (filePath) =>
    ipcRenderer.invoke('nestprint:open-project-file-by-path', filePath),
  scanProjectFolder: () =>
    ipcRenderer.invoke('nestprint:scan-project-folder'),
  onOpenProjectFile: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('nestprint:open-project-file', handler);
    return () => ipcRenderer.removeListener('nestprint:open-project-file', handler);
  },
  onOpenAbout: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('nestprint:open-about', handler);
    return () => ipcRenderer.removeListener('nestprint:open-about', handler);
  },
  onOpenShortcuts: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('nestprint:open-shortcuts', handler);
    return () => ipcRenderer.removeListener('nestprint:open-shortcuts', handler);
  },
  updater: {
    getStatus: () => ipcRenderer.invoke('nestprint:updater-get-status'),
    checkForUpdates: (feedUrlOverride) =>
      ipcRenderer.invoke('nestprint:updater-check', feedUrlOverride),
    downloadUpdate: () => ipcRenderer.invoke('nestprint:updater-download'),
    quitAndInstall: () => ipcRenderer.invoke('nestprint:updater-install'),
    setPreferences: (prefs) => ipcRenderer.invoke('nestprint:updater-set-prefs', prefs),
    onStatusChange: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('nestprint:updater-status', handler);
      return () => ipcRenderer.removeListener('nestprint:updater-status', handler);
    },
  },
});
