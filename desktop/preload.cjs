'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ironAtlasUpdater', {
  onStatus(callback) {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
  install() {
    ipcRenderer.send('update-install');
  },
  check() {
    ipcRenderer.send('update-check');
  }
});
