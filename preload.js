const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  getConfig: () => ipcRenderer.invoke('getConfig'),
  setConfig: (c) => ipcRenderer.invoke('setConfig', c),
  refresh: (coin) => ipcRenderer.invoke('refresh', coin),
  bet: (dir, count, coin) => ipcRenderer.invoke('bet', { dir, count, coin }),
  gl: (what, coin, opt) => ipcRenderer.invoke('gl', what, coin, opt),
  closeAll: (coin, opts) => ipcRenderer.invoke('closeAll', coin, opts),
  feedState: () => ipcRenderer.invoke('feedState'),
  history: (since) => ipcRenderer.invoke('history', since),
  day: () => ipcRenderer.invoke('day'),
  interval: (coin, start, want) => ipcRenderer.invoke('interval', coin, start, want),
  setLimit: (l) => ipcRenderer.invoke('setLimit', l),
  on: (ch, fn) => { if (['quote', 'feed', 'account', 'day'].includes(ch)) ipcRenderer.on(ch, (e, v) => fn(v)); }
});
