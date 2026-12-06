const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nestprintDesktop', {
  isElectron: true,
  platform: process.platform,
  pickHotFolder: () => ipcRenderer.invoke('nestprint:pick-directory'),
  validateHotFolder: (dirPath) =>
    ipcRenderer.invoke('nestprint:validate-directory', dirPath),
  writeHotFolderFile: (dirPath, filename, bytes) =>
    ipcRenderer.invoke('nestprint:write-file', { dirPath, filename, bytes }),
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
