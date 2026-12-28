'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = (c) => (...a) => ipcRenderer.invoke(c, ...a);
contextBridge.exposeInMainWorld('huri', {
  pathOf: (f) => webUtils.getPathForFile(f),
  ...Object.fromEntries(['init', 'pickFiles', 'pickFolder', 'pickSubtitle', 'expand', 'probe', 'thumbs', 'frame', 'start', 'cancel', 'reveal', 'open', 'save', 'overall', 'done'].map((c) => [c, call(c)])),
  onProgress: (f) => ipcRenderer.on('progress', (_, d) => f(d)),
  onAdd: (f) => ipcRenderer.on('add', (_, d) => f(d)),
});
