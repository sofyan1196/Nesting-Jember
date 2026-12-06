const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nestprintDesktop', {
  isElectron: true,
  platform: process.platform,
  pickHotFolder: (options) => ipcRenderer.invoke('nestprint:pick-directory', options),
  validateHotFolder: (dirPath) =>
    ipcRenderer.invoke('nestprint:validate-directory', dirPath),
  writeHotFolderFile: (dirPath, filename, bytes) =>
    ipcRenderer.invoke('nestprint:write-file', { dirPath, filename, bytes }),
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
});
