// Preload isolado: expõe apenas as operações controladas do desktop para a UI React.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sonarDesktop', {
  getEngineInfo: () => ipcRenderer.invoke('sonar:engine-info'),
  getCollectorStatus: () => ipcRenderer.invoke('sonar:collector-status'),
  pauseCollector: () => ipcRenderer.invoke('sonar:collector-pause'),
  resumeCollector: () => ipcRenderer.invoke('sonar:collector-resume'),
  triggerBackgroundSweep: () => ipcRenderer.invoke('sonar:collector-sweep'),
  getDesktopConfig: () => ipcRenderer.invoke('sonar:config-get'),
  saveDesktopConfig: (patch) => ipcRenderer.invoke('sonar:config-save', patch),
  exportObservations: () => ipcRenderer.invoke('sonar:export-observations'),
  getUpdateState: () => ipcRenderer.invoke('sonar:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('sonar:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('sonar:update-download'),
  dismissUpdate: () => ipcRenderer.invoke('sonar:update-dismiss'),
  onCollectorStatus: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('sonar:collector-status-update', listener);
    return () => ipcRenderer.removeListener('sonar:collector-status-update', listener);
  },
  onUpdateState: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('sonar:update-state-change', listener);
    return () => ipcRenderer.removeListener('sonar:update-state-change', listener);
  }
});
