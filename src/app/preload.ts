import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type TallyApi } from '../shared/api'

const api: TallyApi = {
  platform: process.platform,
  settings: () => ipcRenderer.invoke(IPC.settings),
  connect: (ip) => ipcRenderer.invoke(IPC.connect, ip),
  demo: () => ipcRenderer.invoke(IPC.demo),
  end: () => ipcRenderer.invoke(IPC.end),
  approve: (id) => ipcRenderer.invoke(IPC.approve, id),
  reject: (id) => ipcRenderer.invoke(IPC.reject, id),
  retryTunnel: () => ipcRenderer.invoke(IPC.retryTunnel),
  copy: (text) => ipcRenderer.invoke(IPC.copy, text),
  openNetworkSettings: () => ipcRenderer.invoke(IPC.openNetworkSettings),
  onStatus: (cb) => {
    ipcRenderer.on(IPC.status, (_e, s) => cb(s))
  },
  getUpdate: () => ipcRenderer.invoke(IPC.getUpdate),
  installUpdate: () => ipcRenderer.invoke(IPC.installUpdate),
  openDownload: () => ipcRenderer.invoke(IPC.openDownload),
  onUpdate: (cb) => {
    ipcRenderer.on(IPC.update, (_e, s) => cb(s))
  },
}

contextBridge.exposeInMainWorld('tally', api)
