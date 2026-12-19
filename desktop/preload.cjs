const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('suprasutaDesktop', { openExternal: (url) => ipcRenderer.invoke('open-external', url) });
