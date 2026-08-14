import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApiRequest, DesktopBridge } from "../shared/desktop";

const bridge: DesktopBridge = {
  request: <T>(request: DesktopApiRequest) => ipcRenderer.invoke("feiteli:api", request),
  exportCsv: () => ipcRenderer.invoke("feiteli:export-csv"),
  backupDatabase: () => ipcRenderer.invoke("feiteli:backup-database"),
  restoreDatabase: () => ipcRenderer.invoke("feiteli:restore-database"),
  openExternal: (url: string) => ipcRenderer.invoke("feiteli:open-external", url),
  getInfo: () => ipcRenderer.invoke("feiteli:get-info"),
};

contextBridge.exposeInMainWorld("feiteliDesktop", bridge);
