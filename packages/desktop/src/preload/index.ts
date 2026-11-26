// Ponte tra il renderer (sandbox, senza Node) e il processo principale: solo le funzioni di BlueprintApi.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import { CHANNELS, type BlueprintApi, type FileEvent } from '../shared/api'

const api: BlueprintApi = {
  openDialog: () => ipcRenderer.invoke(CHANNELS.openDialog),
  openInitial: () => ipcRenderer.invoke(CHANNELS.openInitial),
  save: (text, expectedHash) => ipcRenderer.invoke(CHANNELS.save, text, expectedHash),
  confirmDiscard: () => ipcRenderer.invoke(CHANNELS.confirmDiscard),
  setDirty: dirty => ipcRenderer.send(CHANNELS.setDirty, dirty),
  onOpenRequest: listener => {
    const handler = () => listener()
    ipcRenderer.on(CHANNELS.openRequest, handler)
    return () => {
      ipcRenderer.removeListener(CHANNELS.openRequest, handler)
    }
  },
  openPending: () => ipcRenderer.invoke(CHANNELS.openPending),
  listPlans: () => ipcRenderer.invoke(CHANNELS.listPlans),
  readPlan: path => ipcRenderer.invoke(CHANNELS.readPlan, path),
  choosePlan: () => ipcRenderer.invoke(CHANNELS.choosePlan),
  askClaude: request => ipcRenderer.invoke(CHANNELS.askClaude, request),
  cancelClaude: () => ipcRenderer.send(CHANNELS.cancelClaude),
  copyText: text => ipcRenderer.send(CHANNELS.copyText, text),
  onFileEvent: listener => {
    // L'evento IPC non arriva al renderer: passa solo il dato.
    const handler = (_event: IpcRendererEvent, event: FileEvent) => listener(event)
    ipcRenderer.on(CHANNELS.fileEvent, handler)
    return () => {
      ipcRenderer.removeListener(CHANNELS.fileEvent, handler)
    }
  },
}

contextBridge.exposeInMainWorld('blueprint', api)
