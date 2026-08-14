import { safeStorage } from "electron";
import { readFile, rm, writeFile } from "node:fs/promises";

interface SecretPayload {
  braveApiKey: string;
}

export class SecretStore {
  constructor(private readonly filePath: string) {}

  async hasBraveApiKey(): Promise<boolean> {
    return Boolean(await this.getBraveApiKey());
  }

  async getBraveApiKey(): Promise<string> {
    try {
      if (!safeStorage.isEncryptionAvailable()) return "";
      const encoded = await readFile(this.filePath, "utf8");
      const decrypted = await safeStorage.decryptStringAsync(Buffer.from(encoded, "base64"));
      if (decrypted.shouldReEncrypt) {
        const refreshed = await safeStorage.encryptStringAsync(decrypted.result);
        await writeFile(this.filePath, refreshed.toString("base64"), { encoding: "utf8", mode: 0o600 });
      }
      const payload = JSON.parse(decrypted.result) as Partial<SecretPayload>;
      return typeof payload.braveApiKey === "string" ? payload.braveApiKey.trim() : "";
    } catch {
      return "";
    }
  }

  async setBraveApiKey(value: string): Promise<void> {
    const apiKey = value.trim();
    if (!apiKey) throw new Error("Brave Search API 密钥不能为空。");
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("当前系统暂时无法安全保存 API 密钥，请重新登录电脑后再试。");
    }
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({ braveApiKey: apiKey }));
    await writeFile(this.filePath, encrypted.toString("base64"), { encoding: "utf8", mode: 0o600 });
  }

  async removeBraveApiKey(): Promise<void> {
    await rm(this.filePath, { force: true });
  }
}
