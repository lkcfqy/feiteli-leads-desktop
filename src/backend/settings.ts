import type { AppSettings, AppSettingsUpdate } from "../shared/types";
import type { SenderProfile } from "./drafts";
import type { SqlDatabase } from "./sqlite";

type SettingKey =
  | "companyName"
  | "website"
  | "senderName"
  | "senderTitle"
  | "senderEmail"
  | "senderWhatsapp"
  | "dailyLimit";

const DEFAULTS: Record<SettingKey, string> = {
  companyName: "Dezhou Feiteli Fitness Equipment Co., Ltd.",
  website: "https://feitelifitness.com",
  senderName: "Lucy FU",
  senderTitle: "General Manager",
  senderEmail: "lucyfu451@gmail.com",
  senderWhatsapp: "+86 198 1974 1283",
  dailyLimit: "8",
};

const TEXT_LIMITS: Record<Exclude<SettingKey, "dailyLimit">, number> = {
  companyName: 180,
  website: 500,
  senderName: 120,
  senderTitle: 120,
  senderEmail: 254,
  senderWhatsapp: 80,
};

export class SettingsRepository {
  constructor(private readonly getDb: () => SqlDatabase) {}

  async get(braveConfigured: boolean): Promise<AppSettings> {
    const values = await this.readAll();
    return {
      companyName: values.companyName,
      website: values.website,
      senderName: values.senderName,
      senderTitle: values.senderTitle,
      senderEmail: values.senderEmail,
      senderWhatsapp: values.senderWhatsapp,
      dailyLimit: normalizeDailyLimit(values.dailyLimit),
      braveConfigured,
      dataStorage: "local",
    };
  }

  async senderProfile(): Promise<SenderProfile> {
    const values = await this.readAll();
    return {
      companyName: values.companyName,
      website: values.website,
      name: values.senderName,
      title: values.senderTitle,
      email: values.senderEmail,
      whatsapp: values.senderWhatsapp,
    };
  }

  async dailyLimit(): Promise<number> {
    const values = await this.readAll();
    return normalizeDailyLimit(values.dailyLimit);
  }

  async update(input: AppSettingsUpdate, braveConfigured: boolean): Promise<AppSettings> {
    const updates: Array<[SettingKey, string]> = [];
    for (const key of Object.keys(TEXT_LIMITS) as Array<Exclude<SettingKey, "dailyLimit">>) {
      if (!(key in input)) continue;
      const raw = input[key];
      if (typeof raw !== "string") throw new Error(`${key} 格式无效。`);
      const value = raw.trim().slice(0, TEXT_LIMITS[key]);
      if (["companyName", "senderName", "senderEmail"].includes(key) && !value) {
        throw new Error(`${key} 不能为空。`);
      }
      if (key === "website" && value && !/^https?:\/\//i.test(value)) {
        throw new Error("网站地址必须以 http:// 或 https:// 开头；它只用于邮件签名。 ");
      }
      updates.push([key, value]);
    }
    if ("dailyLimit" in input) {
      updates.push(["dailyLimit", String(normalizeDailyLimit(input.dailyLimit))]);
    }

    for (const [key, value] of updates) {
      await this.getDb()
        .prepare(
          "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
        )
        .bind(key, value)
        .run();
    }
    return this.get(braveConfigured);
  }

  private async readAll(): Promise<Record<SettingKey, string>> {
    const result = await this.getDb()
      .prepare("SELECT key, value FROM app_settings")
      .all<{ key: SettingKey; value: string }>();
    const values = { ...DEFAULTS };
    for (const row of result.results) {
      if (row.key in values) values[row.key] = row.value;
    }
    return values;
  }
}

function normalizeDailyLimit(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(Math.max(Math.trunc(parsed), 1), 12) : 8;
}
