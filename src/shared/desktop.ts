import type { ApiResponse } from "./types";

export interface DesktopApiRequest {
  path: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
}

export interface FileActionResult {
  completed: boolean;
  path?: string;
  message?: string;
  restartRequired?: boolean;
}

export interface DesktopInfo {
  platform: "win32" | "darwin" | "linux";
  version: string;
}

export interface DesktopBridge {
  request<T>(request: DesktopApiRequest): Promise<ApiResponse<T>>;
  exportCsv(): Promise<FileActionResult>;
  backupDatabase(): Promise<FileActionResult>;
  restoreDatabase(): Promise<FileActionResult>;
  openExternal(url: string): Promise<boolean>;
  getInfo(): Promise<DesktopInfo>;
}

declare global {
  interface Window {
    feiteliDesktop?: DesktopBridge;
  }
}
