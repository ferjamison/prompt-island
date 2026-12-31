import { contextBridge, ipcRenderer } from 'electron';
import type { IslandApi } from '../src/contracts';

const api: IslandApi = {
  setHitRegions: (regions) => ipcRenderer.send('island:hit-regions', regions),
  list: () => ipcRenderer.invoke('island:list'),
  save: (draft, id) => ipcRenderer.invoke('island:save', draft, id),
  remove: (id) => ipcRenderer.invoke('island:remove', id),
  importFile: () => ipcRenderer.invoke('island:import'),
  exportFile: () => ipcRenderer.invoke('island:export'),
  insert: (id) => ipcRenderer.invoke('island:insert', id),
  beginDrag: () => ipcRenderer.invoke('island:drag-start'),
  endDrag: () => ipcRenderer.invoke('island:drag-end'),
  peek: () => ipcRenderer.invoke('island:peek'),
  expand: () => ipcRenderer.invoke('island:expand'),
  dismiss: () => ipcRenderer.invoke('island:dismiss'),
  subscribe: (update) => ipcRenderer.on('island:update', (_event, value) => update(value)),
};

contextBridge.exposeInMainWorld('island', api);
