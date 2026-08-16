import type {
  ApiResponse,
  AppSettingsUpdate,
  DiscoveryProductFocus,
  DiscoveryRequest,
  DiscoveryRunResult,
  DiscoverySegment,
  DraftKind,
  FreeSearchEngine,
  ManualDiscoveryRequest,
  Lead,
  LeadInput,
  LeadStatus,
  Suppression,
} from "../shared/types";
import { createHash } from "node:crypto";
import type { DesktopApiRequest } from "../shared/desktop";
import {
  addSuppression,
  approveDraft,
  attachLeadToDiscoveryRun,
  completeDiscoveryRun,
  createDiscoveryRun,
  createLead,
  dashboard,
  dueFollowUpLeads,
  exportLeadsCsv,
  failDiscoveryRun,
  getLead,
  getLeadByDomain,
  getLeadDetail,
  importLeads,
  isSuppressed,
  listDiscoveryRuns,
  listLeads,
  listLeadsForDiscoveryRun,
  listSuppressions,
  markDraftSent,
  markResearchFailed,
  markResearchStarted,
  nextFollowUpKind,
  recordReply,
  removeSuppression,
  restartDiscoveryRun,
  saveDraft,
  saveResearchResult,
  seedDemo,
  updateDraftCopy,
  updateLeadFields,
} from "./db";
import {
  buildDiscoveryQuery,
  buildFreeSearchPlan,
  DISCOVERY_MARKETS,
  DISCOVERY_PRODUCT_FOCUSES,
  DISCOVERY_SEGMENTS,
  DiscoveryError,
  parseManualDiscoveryCandidates,
  searchDiscoveryCandidates,
} from "./discovery";
import { buildDraft } from "./drafts";
import { ResearchError, researchWebsite } from "./research";
import { scorePages } from "./scoring";
import type { SettingsRepository } from "./settings";
import type { SqlDatabase } from "./sqlite";

const MAX_REQUEST_BYTES = 512 * 1024;
const VALID_STATUSES = new Set<LeadStatus>([
  "new",
  "researched",
  "qualified",
  "draft_ready",
  "approved",
  "contacted",
  "replied",
  "positive",
  "nurture",
  "disqualified",
  "suppressed",
]);
const VALID_DRAFT_KINDS = new Set<DraftKind>(["initial", "followup_1", "followup_2"]);
const VALID_DISCOVERY_SEGMENTS = new Set<DiscoverySegment>(
  DISCOVERY_SEGMENTS.map((item) => item.value),
);
const VALID_PRODUCT_FOCUSES = new Set<DiscoveryProductFocus>(
  DISCOVERY_PRODUCT_FOCUSES.map((item) => item.value),
);
const VALID_FREE_SEARCH_ENGINES = new Set<FreeSearchEngine>(["google", "bing", "duckduckgo"]);

export interface SecretProvider {
  hasBraveApiKey(): Promise<boolean>;
  getBraveApiKey(): Promise<string>;
  setBraveApiKey(value: string): Promise<void>;
  removeBraveApiKey(): Promise<void>;
}

class RouterError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RouterError";
  }
}

export class DesktopRouter {
  constructor(
    private readonly getDb: () => SqlDatabase,
    private readonly settings: SettingsRepository,
    private readonly secrets: SecretProvider,
  ) {}

  async handle<T>(request: DesktopApiRequest): Promise<ApiResponse<T>> {
    const startedAt = Date.now();
    try {
      validateRequest(request);
      const data = await this.dispatch(request);
      console.info(JSON.stringify({
        event: "desktop_api_request",
        method: request.method ?? "GET",
        path: request.path.split("?")[0],
        durationMs: Date.now() - startedAt,
      }));
      return { ok: true, data: data as T };
    } catch (error) {
      const failure = mapError(error);
      console.error(JSON.stringify({
        event: "desktop_api_error",
        method: request.method ?? "GET",
        path: request.path?.split("?")[0] ?? "invalid",
        code: failure.code,
        durationMs: Date.now() - startedAt,
      }));
      return { ok: false, error: failure };
    }
  }

  async exportCsv(): Promise<string> {
    return `\uFEFF${await exportLeadsCsv(this.getDb())}`;
  }

  async prepareDueFollowUps(): Promise<number> {
    const db = this.getDb();
    const leads = await dueFollowUpLeads(db);
    const sender = await this.settings.senderProfile();
    let prepared = 0;
    for (const lead of leads) {
      if (await isSuppressed(db, lead)) continue;
      const kind = await nextFollowUpKind(db, lead.id);
      if (!kind) {
        await db
          .prepare(
            "UPDATE leads SET status = 'nurture', next_follow_up_at = NULL, updated_at = datetime('now') WHERE id = ?",
          )
          .bind(lead.id)
          .run();
        continue;
      }
      const copy = buildDraft(lead, kind, sender);
      await saveDraft(db, lead.id, kind, copy.subject, copy.body);
      prepared += 1;
    }
    return prepared;
  }

  private async dispatch(request: DesktopApiRequest): Promise<unknown> {
    const url = new URL(request.path, "https://desktop.local");
    const path = url.pathname;
    const method = request.method ?? "GET";
    const body = asRecord(request.body);
    const db = this.getDb();

    if (method === "GET" && path === "/api/session") {
      return {
        authenticated: true,
        sender: await this.settings.senderProfile(),
        productPositioning: {
          primary: "Commercial free weights",
          categories: [
            "Dumbbells",
            "Weight Plates",
            "Fixed Barbells",
            "Kettlebells",
            "Benches & Storage",
            "Olympic Bars",
            "Complete Free-Weight Zones",
          ],
          targetSegments: [
            "Importers & distributors",
            "Private-label fitness brands",
            "Commercial gym project suppliers",
            "Multi-site gym operators",
          ],
        },
      };
    }

    if (method === "GET" && path === "/api/dashboard") return dashboard(db);

    if (method === "GET" && path === "/api/settings") {
      return this.settings.get(await this.secrets.hasBraveApiKey());
    }

    if (method === "PATCH" && path === "/api/settings") {
      const input = body as AppSettingsUpdate;
      if (input.removeBraveApiKey === true) await this.secrets.removeBraveApiKey();
      if (typeof input.braveApiKey === "string" && input.braveApiKey.trim()) {
        await this.secrets.setBraveApiKey(input.braveApiKey);
      }
      return this.settings.update(input, await this.secrets.hasBraveApiKey());
    }

    if (method === "GET" && path === "/api/discovery/config") {
      return {
        configured: await this.secrets.hasBraveApiKey(),
        freeModeAvailable: true,
        provider: "免费浏览器搜索 + Brave Search API（可选）",
        dailyLimit: await this.settings.dailyLimit(),
        markets: DISCOVERY_MARKETS,
        segments: DISCOVERY_SEGMENTS,
        productFocuses: DISCOVERY_PRODUCT_FOCUSES,
        policy: [
          "只搜索公开网页和企业官网",
          "只保存官网公开的业务邮箱、电话和 WhatsApp",
          "不猜测邮箱，不绕过登录、验证码或 robots.txt",
          "按公司域名去重，并执行退订名单拦截",
        ],
      };
    }

    if (method === "POST" && path === "/api/discovery/free-plan") {
      const selection = validatedDiscoverySelection(body);
      const engine = optionalString(body.engine, 20) as FreeSearchEngine;
      if (!VALID_FREE_SEARCH_ENGINES.has(engine)) {
        throw new RouterError(400, "VALIDATION", "免费搜索引擎无效。");
      }
      return buildFreeSearchPlan({ ...selection, engine });
    }

    if (method === "POST" && path === "/api/discovery/manual-import") {
      return this.runManualDiscovery(body as unknown as ManualDiscoveryRequest);
    }

    if (method === "GET" && path === "/api/discovery/runs") {
      return listDiscoveryRuns(db, 12);
    }

    if (method === "POST" && path === "/api/discovery/run") {
      return this.runDailyDiscovery(body as unknown as DiscoveryRequest);
    }

    if (method === "GET" && path === "/api/leads") {
      return listLeads(db, {
        query: url.searchParams.get("query") ?? "",
        status: url.searchParams.get("status") ?? "all",
        tier: url.searchParams.get("tier") ?? "all",
      });
    }

    if (method === "POST" && path === "/api/leads") {
      return createLead(db, leadInputFromBody(body));
    }

    if (method === "POST" && path === "/api/leads/import") {
      if (!Array.isArray(body.leads)) {
        throw new RouterError(400, "VALIDATION", "leads 必须是数组。");
      }
      const leads: LeadInput[] = body.leads.map((item) => {
        const row = asRecord(item);
        return {
          companyName: optionalString(row.companyName, 180),
          website: optionalString(row.website, 500),
          country: optionalString(row.country, 120),
          market: optionalString(row.market, 120),
          contactName: optionalString(row.contactName, 120),
          contactRole: optionalString(row.contactRole, 120),
          contactEmail: optionalString(row.contactEmail, 254),
          notes: optionalString(row.notes, 3000),
          source: optionalString(row.source, 120) || "csv",
        };
      });
      return importLeads(db, leads);
    }

    const leadMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)$/i);
    if (leadMatch && method === "GET") {
      const lead = await getLeadDetail(db, leadMatch[1]);
      if (!lead) throw new RouterError(404, "NOT_FOUND", "未找到该客户。");
      return lead;
    }

    if (leadMatch && method === "PATCH") {
      const status = optionalString(body.status, 40);
      if (status && !VALID_STATUSES.has(status as LeadStatus)) {
        throw new RouterError(400, "VALIDATION", "客户状态无效。");
      }
      const updates: Partial<
        Pick<
          Lead,
          | "contactName"
          | "contactRole"
          | "contactEmail"
          | "contactPhone"
          | "contactWhatsapp"
          | "linkedinUrl"
          | "notes"
          | "status"
          | "country"
          | "market"
        >
      > = {};
      if ("contactName" in body) updates.contactName = optionalString(body.contactName, 120);
      if ("contactRole" in body) updates.contactRole = optionalString(body.contactRole, 120);
      if ("contactEmail" in body) updates.contactEmail = optionalString(body.contactEmail, 254);
      if ("contactPhone" in body) updates.contactPhone = optionalString(body.contactPhone, 60);
      if ("contactWhatsapp" in body) updates.contactWhatsapp = optionalString(body.contactWhatsapp, 500);
      if ("linkedinUrl" in body) updates.linkedinUrl = optionalString(body.linkedinUrl, 500);
      if ("notes" in body) updates.notes = optionalString(body.notes, 3000);
      if ("country" in body) updates.country = optionalString(body.country, 120);
      if ("market" in body) updates.market = optionalString(body.market, 120);
      if (status) updates.status = status as LeadStatus;
      const lead = await updateLeadFields(db, leadMatch[1], updates);
      if (!lead) throw new RouterError(404, "NOT_FOUND", "未找到该客户。");
      return lead;
    }

    const researchMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/research$/i);
    if (researchMatch && method === "POST") return this.researchLead(researchMatch[1], true);

    const draftCreateMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/drafts$/i);
    if (draftCreateMatch && method === "POST") {
      const kind = optionalString(body.kind, 30) || "initial";
      if (!VALID_DRAFT_KINDS.has(kind as DraftKind)) {
        throw new RouterError(400, "VALIDATION", "邮件草稿类型无效。");
      }
      return this.generateAndSaveDraft(draftCreateMatch[1], kind as DraftKind);
    }

    const replyMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/reply$/i);
    if (replyMatch && method === "POST") {
      const outcome = optionalString(body.outcome, 30);
      if (!["positive", "neutral", "not_now", "not_interested"].includes(outcome)) {
        throw new RouterError(400, "VALIDATION", "客户回复类型无效。");
      }
      return recordReply(
        db,
        replyMatch[1],
        outcome as "positive" | "neutral" | "not_now" | "not_interested",
        optionalString(body.detail, 1000),
      );
    }

    const suppressLeadMatch = path.match(/^\/api\/leads\/([a-f0-9-]+)\/suppress$/i);
    if (suppressLeadMatch && method === "POST") {
      const lead = await getLead(db, suppressLeadMatch[1]);
      if (!lead) throw new RouterError(404, "NOT_FOUND", "未找到该客户。");
      const kind = optionalString(body.kind, 20) === "email" ? "email" : "domain";
      const key = kind === "email" ? lead.contactEmail : lead.domain;
      if (!key) throw new RouterError(400, "VALIDATION", `该客户没有可加入退订名单的 ${kind}。`);
      return addSuppression(
        db,
        kind,
        key,
        optionalString(body.reason, 500) || "Manual suppression",
        lead.id,
      );
    }

    const draftMatch = path.match(/^\/api\/drafts\/([a-f0-9-]+)$/i);
    if (draftMatch && method === "PATCH") {
      const draft = await updateDraftCopy(
        db,
        draftMatch[1],
        requiredString(body.subject, "subject", 300),
        requiredString(body.body, "body", 10_000),
      );
      if (!draft) throw new RouterError(404, "NOT_FOUND", "未找到该邮件草稿。");
      return draft;
    }

    const approveMatch = path.match(/^\/api\/drafts\/([a-f0-9-]+)\/approve$/i);
    if (approveMatch && method === "POST") {
      const draft = await approveDraft(db, approveMatch[1]);
      if (!draft) throw new RouterError(404, "NOT_FOUND", "未找到该邮件草稿。");
      return draft;
    }

    const sentMatch = path.match(/^\/api\/drafts\/([a-f0-9-]+)\/mark-sent$/i);
    if (sentMatch && method === "POST") {
      const draft = await markDraftSent(db, sentMatch[1]);
      if (!draft) throw new RouterError(404, "NOT_FOUND", "未找到该邮件草稿。");
      return draft;
    }

    if (method === "GET" && path === "/api/suppressions") return listSuppressions(db);

    if (method === "POST" && path === "/api/suppressions") {
      const kind = optionalString(body.kind, 20);
      if (kind !== "email" && kind !== "domain") {
        throw new RouterError(400, "VALIDATION", "退订类型必须为 email 或 domain。");
      }
      return addSuppression(
        db,
        kind as Suppression["kind"],
        requiredString(body.key, "key", 254),
        optionalString(body.reason, 500),
        null,
      );
    }

    const suppressionMatch = path.match(/^\/api\/suppressions\/([a-f0-9-]+)$/i);
    if (suppressionMatch && method === "DELETE") {
      return { removed: await removeSuppression(db, suppressionMatch[1]) };
    }

    if (method === "POST" && path === "/api/demo/seed") {
      return { inserted: await seedDemo(db) };
    }

    throw new RouterError(404, "NOT_FOUND", "未找到该软件功能。");
  }

  private async runDailyDiscovery(input: DiscoveryRequest): Promise<DiscoveryRunResult> {
    const market = requiredString(input.market, "market", 80);
    if (!VALID_DISCOVERY_SEGMENTS.has(input.segment)) {
      throw new RouterError(400, "VALIDATION", "客户类型无效。");
    }
    if (!VALID_PRODUCT_FOCUSES.has(input.productFocus)) {
      throw new RouterError(400, "VALIDATION", "产品方向无效。");
    }
    const maxPerRun = await this.settings.dailyLimit();
    const requestedLimit = Number(input.limit ?? maxPerRun);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.trunc(requestedLimit), 1), maxPerRun)
      : maxPerRun;
    const date = shanghaiDate();
    const query = buildDiscoveryQuery(market, input.segment, input.productFocus);
    const runKey = discoveryRunKey(date, market, input.segment, input.productFocus);
    const db = this.getDb();
    const created = await createDiscoveryRun(db, {
      runKey,
      runDate: date,
      market,
      segment: input.segment,
      productFocus: input.productFocus,
      provider: "brave",
      query,
    });

    if (!created.created && ["complete", "running"].includes(created.run.status)) {
      return {
        run: created.run,
        leads: await listLeadsForDiscoveryRun(db, created.run.id),
        reused: true,
      };
    }
    if (!created.created && created.run.status === "failed") {
      await restartDiscoveryRun(db, created.run.id, query);
    }

    const runId = created.run.id;
    try {
      const search = await searchDiscoveryCandidates(await this.secrets.getBraveApiKey(), {
        market,
        segment: input.segment,
        productFocus: input.productFocus,
        count: Math.min(Math.max(limit * 3, 10), 20),
      });
      let imported = 0;
      let skipped = 0;
      const newLeads: Lead[] = [];
      for (const candidate of search.candidates) {
        if (newLeads.length >= limit) break;
        if (await getLeadByDomain(db, candidate.domain)) {
          skipped += 1;
          continue;
        }
        try {
          const lead = await createLead(db, {
            companyName: candidate.companyName,
            website: candidate.website,
            country: candidate.country,
            market: candidate.country,
            notes: [
              `搜索标题：${candidate.title}`,
              candidate.snippet ? `搜索摘要：${candidate.snippet}` : "",
              "来源：Brave Search API（公开网页）",
            ]
              .filter(Boolean)
              .join("\n"),
            source: "daily-discovery",
          });
          await attachLeadToDiscoveryRun(db, lead.id, runId);
          if (lead.status === "suppressed") {
            skipped += 1;
            continue;
          }
          newLeads.push({ ...lead, discoveryRunId: runId });
          imported += 1;
        } catch (error) {
          if (isDuplicateError(error)) {
            skipped += 1;
            continue;
          }
          throw error;
        }
      }

      let researched = 0;
      let contacts = 0;
      let failed = 0;
      for (let offset = 0; offset < newLeads.length; offset += 3) {
        const batch = newLeads.slice(offset, offset + 3);
        const results = await Promise.all(batch.map((lead) => this.researchDiscoveredLead(lead)));
        for (const result of results) {
          if (result.researched) researched += 1;
          if (result.hasContact) contacts += 1;
          if (result.failed) failed += 1;
        }
      }

      const completed = await completeDiscoveryRun(db, runId, {
        searched: search.candidates.length,
        imported,
        researched,
        contacts,
        skipped,
        failed,
      });
      return {
        run: completed,
        leads: await listLeadsForDiscoveryRun(db, runId),
        reused: false,
      };
    } catch (error) {
      await failDiscoveryRun(db, runId, error instanceof Error ? error.message : "搜索客户失败。");
      throw error;
    }
  }

  private async runManualDiscovery(input: ManualDiscoveryRequest): Promise<DiscoveryRunResult> {
    const selection = validatedDiscoverySelection(input as unknown as Record<string, unknown>);
    const rawWebsites = requiredString(input.websites, "官网列表", 30_000);
    const parsed = parseManualDiscoveryCandidates(rawWebsites, selection.market);
    if (!parsed.candidates.length) {
      throw new RouterError(
        400,
        "NO_COMPANY_WEBSITES",
        "没有识别到有效企业官网。请每行粘贴一个官网地址，例如 https://company.com。",
      );
    }

    const maxPerRun = await this.settings.dailyLimit();
    const requestedLimit = Number(input.limit ?? maxPerRun);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.trunc(requestedLimit), 1), maxPerRun)
      : maxPerRun;
    const candidates = parsed.candidates.slice(0, limit);
    const overflowCount = Math.max(parsed.candidates.length - candidates.length, 0);
    const date = shanghaiDate();
    const plan = buildFreeSearchPlan({ ...selection, engine: "google" });
    const query = plan.queries.map((item) => item.query).join("\n");
    const runKey = manualDiscoveryRunKey(
      date,
      selection.market,
      selection.segment,
      selection.productFocus,
      candidates.map((candidate) => candidate.domain),
    );
    const db = this.getDb();
    const created = await createDiscoveryRun(db, {
      runKey,
      runDate: date,
      market: selection.market,
      segment: selection.segment,
      productFocus: selection.productFocus,
      provider: "free-browser",
      query,
    });

    if (!created.created && ["complete", "running"].includes(created.run.status)) {
      return {
        run: created.run,
        leads: await listLeadsForDiscoveryRun(db, created.run.id),
        reused: true,
      };
    }
    if (!created.created && created.run.status === "failed") {
      await restartDiscoveryRun(db, created.run.id, query);
    }

    const runId = created.run.id;
    try {
      let imported = 0;
      let skipped = parsed.rejectedCount + overflowCount;
      const newLeads: Lead[] = [];
      for (const candidate of candidates) {
        if (await getLeadByDomain(db, candidate.domain)) {
          skipped += 1;
          continue;
        }
        try {
          const lead = await createLead(db, {
            companyName: candidate.companyName,
            website: candidate.website,
            country: candidate.country,
            market: candidate.country,
            notes: "来源：免费浏览器搜索后人工确认的企业官网",
            source: "free-browser",
          });
          await attachLeadToDiscoveryRun(db, lead.id, runId);
          if (lead.status === "suppressed") {
            skipped += 1;
            continue;
          }
          newLeads.push({ ...lead, discoveryRunId: runId });
          imported += 1;
        } catch (error) {
          if (isDuplicateError(error)) {
            skipped += 1;
            continue;
          }
          throw error;
        }
      }

      let researched = 0;
      let contacts = 0;
      let failed = 0;
      for (let offset = 0; offset < newLeads.length; offset += 3) {
        const batch = newLeads.slice(offset, offset + 3);
        const results = await Promise.all(batch.map((lead) => this.researchDiscoveredLead(lead)));
        for (const result of results) {
          if (result.researched) researched += 1;
          if (result.hasContact) contacts += 1;
          if (result.failed) failed += 1;
        }
      }

      const completed = await completeDiscoveryRun(db, runId, {
        searched: parsed.candidates.length,
        imported,
        researched,
        contacts,
        skipped,
        failed,
      });
      return {
        run: completed,
        leads: await listLeadsForDiscoveryRun(db, runId),
        reused: false,
      };
    } catch (error) {
      await failDiscoveryRun(db, runId, error instanceof Error ? error.message : "官网导入失败。");
      throw error;
    }
  }

  private async researchDiscoveredLead(
    lead: Lead,
  ): Promise<{ researched: boolean; hasContact: boolean; failed: boolean }> {
    try {
      const saved = await this.researchLead(lead.id, false);
      return {
        researched: Boolean(saved),
        hasContact: Boolean(saved?.contactEmail || saved?.contactPhone || saved?.contactWhatsapp),
        failed: false,
      };
    } catch {
      return { researched: false, hasContact: false, failed: true };
    }
  }

  private async researchLead(leadId: string, createDraft: boolean): Promise<Lead> {
    const db = this.getDb();
    const lead = await getLead(db, leadId);
    if (!lead) throw new RouterError(404, "NOT_FOUND", "未找到该客户。");
    await markResearchStarted(db, lead.id);
    try {
      const research = await researchWebsite(lead.website);
      const score = scorePages(research.pages);
      const saved = await saveResearchResult(db, lead.id, {
        ...score,
        website: research.canonicalWebsite,
        domain: research.domain,
        publicEmails: research.publicEmails,
        publicPhones: research.publicPhones,
        contactPageUrl: research.contactPageUrl,
        whatsappUrl: research.whatsappUrl,
        linkedinUrl: research.linkedinUrl,
      });
      if (!saved) throw new RouterError(404, "NOT_FOUND", "调研后未找到该客户。");
      if (createDraft && ["high", "medium"].includes(saved.tier) && !(await isSuppressed(db, saved))) {
        const copy = buildDraft(saved, "initial", await this.settings.senderProfile());
        await saveDraft(db, saved.id, "initial", copy.subject, copy.body);
      }
      return (await getLeadDetail(db, saved.id)) ?? saved;
    } catch (error) {
      await markResearchFailed(db, lead.id, error instanceof Error ? error.message : "官网调研失败。");
      throw error;
    }
  }

  private async generateAndSaveDraft(leadId: string, kind: DraftKind) {
    const db = this.getDb();
    const lead = await getLead(db, leadId);
    if (!lead) throw new RouterError(404, "NOT_FOUND", "未找到该客户。");
    if (await isSuppressed(db, lead)) {
      throw new RouterError(409, "SUPPRESSED", "该邮箱或公司域名已在退订名单中。");
    }
    if (!lead.contactEmail && kind !== "initial") {
      throw new RouterError(409, "NO_EMAIL", "请先补充公开业务邮箱，再准备跟进邮件。");
    }
    const copy = buildDraft(lead, kind, await this.settings.senderProfile());
    return saveDraft(db, leadId, kind, copy.subject, copy.body);
  }
}

function validateRequest(request: DesktopApiRequest): void {
  if (!request || typeof request !== "object") {
    throw new RouterError(400, "INVALID_REQUEST", "软件请求格式无效。");
  }
  if (typeof request.path !== "string" || !request.path.startsWith("/api/") || request.path.length > 1_000) {
    throw new RouterError(400, "INVALID_PATH", "软件请求路径无效。");
  }
  const method = request.method ?? "GET";
  if (!["GET", "POST", "PATCH", "DELETE"].includes(method)) {
    throw new RouterError(405, "INVALID_METHOD", "软件请求方式无效。");
  }
  if (request.body !== undefined) {
    const bytes = Buffer.byteLength(JSON.stringify(request.body), "utf8");
    if (bytes > MAX_REQUEST_BYTES) {
      throw new RouterError(413, "BODY_TOO_LARGE", "导入内容过大，请分批处理。");
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function requiredString(value: unknown, field: string, maxLength = 500): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new RouterError(400, "VALIDATION", `${field} 不能为空。`);
  }
  return value.trim().slice(0, maxLength);
}

function optionalString(value: unknown, maxLength = 500): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function leadInputFromBody(body: Record<string, unknown>): LeadInput {
  return {
    companyName: requiredString(body.companyName, "companyName", 180),
    website: requiredString(body.website, "website", 500),
    country: optionalString(body.country, 120),
    market: optionalString(body.market, 120),
    contactName: optionalString(body.contactName, 120),
    contactRole: optionalString(body.contactRole, 120),
    contactEmail: optionalString(body.contactEmail, 254),
    notes: optionalString(body.notes, 3000),
    source: optionalString(body.source, 120) || "manual",
  };
}

function validatedDiscoverySelection(body: Record<string, unknown>): {
  market: string;
  segment: DiscoverySegment;
  productFocus: DiscoveryProductFocus;
} {
  const market = requiredString(body.market, "目标市场", 80);
  const segment = optionalString(body.segment, 80) as DiscoverySegment;
  const productFocus = optionalString(body.productFocus, 80) as DiscoveryProductFocus;
  if (!VALID_DISCOVERY_SEGMENTS.has(segment)) {
    throw new RouterError(400, "VALIDATION", "客户类型无效。");
  }
  if (!VALID_PRODUCT_FOCUSES.has(productFocus)) {
    throw new RouterError(400, "VALIDATION", "产品方向无效。");
  }
  return { market, segment, productFocus };
}

function shanghaiDate(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function discoveryRunKey(
  date: string,
  market: string,
  segment: DiscoverySegment,
  productFocus: DiscoveryProductFocus,
): string {
  const marketKey = market.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${date}:${marketKey}:${segment}:${productFocus}`;
}

function manualDiscoveryRunKey(
  date: string,
  market: string,
  segment: DiscoverySegment,
  productFocus: DiscoveryProductFocus,
  domains: string[],
): string {
  const marketKey = market.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const digest = createHash("sha256").update([...domains].sort().join("\n")).digest("hex").slice(0, 16);
  return `${date}:free-browser:${marketKey}:${segment}:${productFocus}:${digest}`;
}

function isDuplicateError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

function mapError(error: unknown): { code: string; message: string } {
  if (error instanceof RouterError) return { code: error.code, message: error.message };
  if (error instanceof ResearchError) return { code: error.code, message: error.message };
  if (error instanceof DiscoveryError) return { code: error.code, message: error.message };
  if (isDuplicateError(error)) {
    return { code: "DUPLICATE_DOMAIN", message: "该公司域名已经存在于客户库中。" };
  }
  if (error instanceof Error && error.message === "Approve the draft before marking it as sent.") {
    return { code: "DRAFT_NOT_APPROVED", message: "请先批准邮件草稿，再标记为已发送。" };
  }
  return {
    code: "INTERNAL_ERROR",
    message: error instanceof Error && /备份|API 密钥|不能为空|格式无效/.test(error.message)
      ? error.message
      : "操作未完成，请稍后重试。",
  };
}
