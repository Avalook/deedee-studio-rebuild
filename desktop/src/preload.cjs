// Only the app's own opening page gets these; the main process checks again who is asking.
const { contextBridge, ipcRenderer } = require('electron')

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('deedee', {
    screen: () => ipcRenderer.invoke('screen'),
    onScreen: (show) => ipcRenderer.on('screen', (_event, screen) => show(screen)),
    activate: (code) => ipcRenderer.invoke('activate', code),
    cancel: () => ipcRenderer.invoke('cancel'),
    newCode: () => ipcRenderer.invoke('newcode'),
    retry: () => ipcRenderer.invoke('retry'),
    logs: () => ipcRenderer.invoke('logs'),
  })
}
