import type { FileActionResult } from "../shared/desktop";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getToken(): string {
  return window.feiteliDesktop ? "desktop-local" : "";
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  if (!window.feiteliDesktop) {
    throw new ApiError("请从 FEITELI Lead Desk 桌面软件打开。", 503, "DESKTOP_BRIDGE_MISSING");
  }
  const payload = await window.feiteliDesktop.request<T>({
    path,
    method: (options.method ?? "GET") as "GET" | "POST" | "PATCH" | "DELETE",
    body: options.body,
  });
  if (!payload.ok) throw new ApiError(payload.error.message, 400, payload.error.code);
  return payload.data;
}

export async function downloadExport(): Promise<void> {
  if (!window.feiteliDesktop) throw new ApiError("请从桌面软件导出。", 503, "DESKTOP_BRIDGE_MISSING");
  await window.feiteliDesktop.exportCsv();
}

export async function backupDatabase(): Promise<FileActionResult> {
  if (!window.feiteliDesktop) throw new ApiError("此功能仅适用于桌面版。", 400, "DESKTOP_ONLY");
  return window.feiteliDesktop.backupDatabase();
}

export async function restoreDatabase(): Promise<FileActionResult> {
  if (!window.feiteliDesktop) throw new ApiError("此功能仅适用于桌面版。", 400, "DESKTOP_ONLY");
  return window.feiteliDesktop.restoreDatabase();
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!window.feiteliDesktop) {
    throw new ApiError("请从桌面软件打开搜索页面。", 503, "DESKTOP_BRIDGE_MISSING");
  }
  const opened = await window.feiteliDesktop.openExternal(url);
  if (!opened) throw new ApiError("无法打开该搜索页面。", 400, "INVALID_EXTERNAL_URL");
}

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) return [];

  const headers = rows[0].map((header) =>
    header
      .replace(/^\uFEFF/, "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );
  return rows.slice(1).map((values) =>
    Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])),
  );
}
