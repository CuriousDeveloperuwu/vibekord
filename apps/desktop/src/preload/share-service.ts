import { contextBridge, ipcRenderer } from 'electron';
import { ShareServiceChannel } from '../shared/share-service-channels';
import type { TShareServiceApi } from '../shared/types';

const api: TShareServiceApi = {
  getState: () => ipcRenderer.invoke(ShareServiceChannel.GET_STATE),
  detect: () => ipcRenderer.invoke(ShareServiceChannel.DETECT),
  share: (request) => ipcRenderer.invoke(ShareServiceChannel.SHARE, request),
  remove: (savedId) => ipcRenderer.invoke(ShareServiceChannel.REMOVE, savedId),
  cancel: () => ipcRenderer.invoke(ShareServiceChannel.CANCEL)
};

contextBridge.exposeInMainWorld('shareService', api);
