const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('coach', {
  call: (name, arg) => ipcRenderer.invoke('api', name, arg),
  onEvent: (fn) => {
    const h = (_e, x) => fn(x);
    ipcRenderer.on('event', h);
    return () => ipcRenderer.removeListener('event', h);
  },
});
