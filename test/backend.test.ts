import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DesktopRouter, type SecretProvider } from "../src/backend/router";
import { SettingsRepository } from "../src/backend/settings";
import { SqlDatabase } from "../src/backend/sqlite";
import type { AppSettings, DiscoveryConfig, DiscoveryRunResult, Lead } from "../src/shared/types";

class MemorySecrets implements SecretProvider {
  private value = "";
  async hasBraveApiKey() { return Boolean(this.value); }
  async getBraveApiKey() { return this.value; }
  async setBraveApiKey(value: string) { this.value = value.trim(); }
  async removeBraveApiKey() { this.value = ""; }
}

describe("local desktop backend", () => {
  let directory: string;
  let database: SqlDatabase;
  let router: DesktopRouter;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "feiteli-desktop-test-"));
    database = new SqlDatabase(path.join(directory, "leads.sqlite"));
    const settings = new SettingsRepository(() => database);
    router = new DesktopRouter(() => database, settings, new MemorySecrets());
  });

  afterEach(async () => {
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("stores leads in SQLite, rejects duplicate domains, and exports CSV", async () => {
    const created = await router.handle<Lead>({
      path: "/api/leads",
      method: "POST",
      body: {
        companyName: "Atlas Fitness Distribution",
        website: "https://www.atlas-fitness-demo.com/products",
        country: "United Kingdom",
      },
    });
    expect(created.ok).toBe(true);

    const duplicate = await router.handle<Lead>({
      path: "/api/leads",
      method: "POST",
      body: { companyName: "Atlas Duplicate", website: "https://atlas-fitness-demo.com/contact" },
    });
    expect(duplicate).toMatchObject({ ok: false, error: { code: "DUPLICATE_DOMAIN" } });

    const listed = await router.handle<Lead[]>({ path: "/api/leads" });
    expect(listed.ok && listed.data).toHaveLength(1);
    expect(await router.exportCsv()).toContain("Atlas Fitness Distribution");
  });

  it("saves non-secret settings while reporting only whether the API key exists", async () => {
    const updated = await router.handle<AppSettings>({
      path: "/api/settings",
      method: "PATCH",
      body: {
        senderName: "Kevin",
        senderEmail: "kevin@example.com",
        dailyLimit: 30,
        braveApiKey: "secret-key-never-returned",
      },
    });

    expect(updated.ok && updated.data).toMatchObject({
      senderName: "Kevin",
      senderEmail: "kevin@example.com",
      dailyLimit: 12,
      braveConfigured: true,
      dataStorage: "local",
    });
    expect(JSON.stringify(updated)).not.toContain("secret-key-never-returned");
  });

  it("keeps free browser discovery available without an API key", async () => {
    const response = await router.handle<DiscoveryConfig>({ path: "/api/discovery/config" });

    expect(response.ok && response.data).toMatchObject({
      configured: false,
      freeModeAvailable: true,
    });
  });

  it("accepts pasted websites in free mode and skips domains already in the local library", async () => {
    await router.handle<Lead>({
      path: "/api/leads",
      method: "POST",
      body: { companyName: "Existing Buyer", website: "https://existing-buyer-demo.com" },
    });

    const response = await router.handle<DiscoveryRunResult>({
      path: "/api/discovery/manual-import",
      method: "POST",
      body: {
        market: "United Kingdom",
        segment: "importer-distributor",
        productFocus: "dumbbells-plates",
        websites: "Existing Buyer | https://existing-buyer-demo.com/contact",
      },
    });

    expect(response.ok && response.data.run).toMatchObject({
      provider: "free-browser",
      status: "complete",
      importedCount: 0,
      skippedCount: 1,
    });
  });

  it("creates a portable backup and restores the earlier customer set", async () => {
    await router.handle({
      path: "/api/leads",
      method: "POST",
      body: { companyName: "First Buyer", website: "https://first-buyer-demo.com" },
    });
    const backupPath = path.join(directory, "portable.feiteli-backup");
    await database.createBackup(backupPath);

    await router.handle({
      path: "/api/leads",
      method: "POST",
      body: { companyName: "Second Buyer", website: "https://second-buyer-demo.com" },
    });
    await database.replaceFromBackup(backupPath, path.join(directory, "before-restore.feiteli-backup"));

    const listed = await router.handle<Lead[]>({ path: "/api/leads" });
    expect(listed.ok && listed.data.map((lead) => lead.companyName)).toEqual(["First Buyer"]);
  });
});
