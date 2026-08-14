import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  session,
  shell,
  type MessageBoxOptions,
  type OpenDialogOptions,
  type SaveDialogOptions,
  type IpcMainInvokeEvent,
} from "electron";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DesktopApiRequest, FileActionResult } from "../shared/desktop";
import { DesktopRouter } from "../backend/router";
import { SettingsRepository } from "../backend/settings";
import { SqlDatabase } from "../backend/sqlite";
import { SecretStore } from "./secret-store";

let mainWindow: BrowserWindow | null = null;
let database: SqlDatabase | null = null;
let router: DesktopRouter | null = null;
let dataDirectory = "";
let followUpTimer: NodeJS.Timeout | null = null;

app.setName("FEITELI Lead Desk");
app.setPath("userData", path.join(app.getPath("appData"), "FEITELI Lead Desk"));

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  nativeTheme.themeSource = "light";
  dataDirectory = path.join(app.getPath("userData"), "local-data");
  await mkdir(dataDirectory, { recursive: true });
  database = new SqlDatabase(path.join(dataDirectory, "feiteli-leads.sqlite"));
  const settings = new SettingsRepository(() => requireDatabase());
  const secrets = new SecretStore(path.join(dataDirectory, "search-key.bin"));
  router = new DesktopRouter(() => requireDatabase(), settings, secrets);

  registerIpcHandlers();
  installApplicationMenu();
  createWindow();
  scheduleFollowUps();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error: unknown) => {
  const message = error instanceof Error ? `${error.message}\n\n${error.stack ?? ""}` : String(error);
  console.error("FEITELI Lead Desk failed to start", error);
  dialog.showErrorBox("FEITELI Lead Desk 启动失败", message);
  app.quit();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  if (followUpTimer) clearInterval(followUpTimer);
  database?.close();
  database = null;
});

function createWindow(): void {
  const preloadPath = path.join(__dirname, "preload.cjs");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1060,
    minHeight: 700,
    show: false,
    backgroundColor: "#07182f",
    title: "FEITELI Lead Desk",
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault();
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());

  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  const devServer = validDevServer(process.env.VITE_DEV_SERVER_URL);
  if (devServer) {
    void mainWindow.loadURL(devServer);
  } else {
    const rendererPath = path.join(app.getAppPath(), "dist", "index.html");
    void mainWindow.loadFile(rendererPath);
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle("feiteli:api", async (event, request: DesktopApiRequest) => {
    assertTrustedSender(event);
    return requireRouter().handle(request);
  });

  ipcMain.handle("feiteli:export-csv", async (event): Promise<FileActionResult> => {
    assertTrustedSender(event);
    const result = await showSaveDialog({
      title: "导出客户联系方式",
      defaultPath: path.join(app.getPath("documents"), `feiteli-leads-${dateStamp()}.csv`),
      filters: [{ name: "CSV 表格", extensions: ["csv"] }],
    });
    if (result.canceled || !result.filePath) return { completed: false };
    await writeFile(result.filePath, await requireRouter().exportCsv(), "utf8");
    return { completed: true, path: result.filePath, message: "客户表格已导出。" };
  });

  ipcMain.handle("feiteli:backup-database", async (event): Promise<FileActionResult> => {
    assertTrustedSender(event);
    const result = await showSaveDialog({
      title: "备份全部本地业务数据",
      defaultPath: path.join(app.getPath("documents"), `feiteli-leads-backup-${dateStamp()}.feiteli-backup`),
      filters: [{ name: "FEITELI 数据备份", extensions: ["feiteli-backup"] }],
    });
    if (result.canceled || !result.filePath) return { completed: false };
    await rm(result.filePath, { force: true });
    await requireDatabase().createBackup(result.filePath);
    return {
      completed: true,
      path: result.filePath,
      message: "全部客户、邮件草稿和跟进记录已备份。API 密钥不会写入备份。",
    };
  });

  ipcMain.handle("feiteli:restore-database", async (event): Promise<FileActionResult> => {
    assertTrustedSender(event);
    const selected = await showOpenDialog({
      title: "选择 FEITELI 数据备份",
      properties: ["openFile"],
      filters: [{ name: "FEITELI 数据备份", extensions: ["feiteli-backup"] }],
    });
    if (selected.canceled || selected.filePaths.length !== 1) return { completed: false };

    const confirmation = await showMessageBox({
      type: "warning",
      buttons: ["取消", "恢复备份"],
      defaultId: 0,
      cancelId: 0,
      title: "确认恢复数据",
      message: "恢复后，当前软件中的客户数据将替换为备份内容。",
      detail: "软件会先自动保存一份恢复前备份；Brave API 密钥不会被替换。",
    });
    if (confirmation.response !== 1) return { completed: false };

    const recoveryPath = path.join(dataDirectory, `before-restore-${dateStamp(true)}.feiteli-backup`);
    await requireDatabase().replaceFromBackup(selected.filePaths[0], recoveryPath);
    return {
      completed: true,
      path: recoveryPath,
      message: "数据已恢复；恢复前副本已保存在软件数据目录。",
    };
  });

  ipcMain.handle("feiteli:open-external", async (event, url: unknown): Promise<boolean> => {
    assertTrustedSender(event);
    if (typeof url !== "string" || !isSafeExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle("feiteli:get-info", (event) => {
    assertTrustedSender(event);
    return { platform: process.platform, version: app.getVersion() };
  });
}

function installApplicationMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [{ role: "appMenu" as const }]
      : []),
    {
      label: "文件",
      submenu: [
        { role: "close", label: "关闭窗口" },
        ...(process.platform === "darwin" ? [] : [{ role: "quit" as const, label: "退出" }]),
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo", label: "撤销" },
        { role: "redo", label: "重做" },
        { type: "separator" },
        { role: "cut", label: "剪切" },
        { role: "copy", label: "复制" },
        { role: "paste", label: "粘贴" },
        { role: "selectAll", label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { role: "reload", label: "刷新" },
        { role: "resetZoom", label: "实际大小" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { role: "togglefullscreen", label: "全屏" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function showSaveDialog(options: SaveDialogOptions) {
  return mainWindow ? dialog.showSaveDialog(mainWindow, options) : dialog.showSaveDialog(options);
}

function showOpenDialog(options: OpenDialogOptions) {
  return mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options);
}

function showMessageBox(options: MessageBoxOptions) {
  return mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options);
}

function scheduleFollowUps(): void {
  const run = () => {
    void requireRouter()
      .prepareDueFollowUps()
      .catch((error: unknown) => console.error("Follow-up preparation failed", error));
  };
  run();
  followUpTimer = setInterval(run, 6 * 60 * 60 * 1_000);
  followUpTimer.unref();
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.sender.id !== mainWindow.webContents.id || !event.senderFrame) {
    throw new Error("Blocked untrusted desktop request.");
  }
  const source = event.senderFrame.url;
  const devServer = validDevServer(process.env.VITE_DEV_SERVER_URL);
  if (devServer && source.startsWith(devServer)) return;
  if (source.startsWith("file://") && source.includes("/dist/index.html")) return;
  throw new Error("Blocked untrusted desktop request origin.");
}

function validDevServer(value: string | undefined): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" && url.hostname === "127.0.0.1") return url.origin;
  } catch {
    // Invalid development URL is ignored.
  }
  return "";
}

function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function requireDatabase(): SqlDatabase {
  if (!database) throw new Error("Local database is not ready.");
  return database;
}

function requireRouter(): DesktopRouter {
  if (!router) throw new Error("Desktop service is not ready.");
  return router;
}

function dateStamp(includeTime = false): string {
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((value, index) => (index === 0 ? String(value) : String(value).padStart(2, "0")))
    .join("-");
  if (!includeTime) return date;
  return `${date}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
}
