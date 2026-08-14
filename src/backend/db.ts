import type {
  Activity,
  DashboardData,
  DiscoveryProductFocus,
  DiscoveryRun,
  DiscoveryRunStatus,
  DiscoverySegment,
  Draft,
  DraftKind,
  Lead,
  LeadInput,
  LeadStatus,
  Suppression,
} from "../shared/types";
import { normalizeWebsite } from "./research";
import type { ScoreResult } from "./scoring";
import type { SqlDatabase, SqlStatement } from "./sqlite";

type D1Database = SqlDatabase;
type D1PreparedStatement = SqlStatement;

interface LeadRow {
  id: string;
  company_name: string;
  website: string;
  domain: string;
  country: string;
  market: string;
  company_type: string;
  contact_name: string;
  contact_role: string;
  contact_email: string;
  contact_phone: string;
  contact_whatsapp: string;
  contact_page_url: string;
  linkedin_url: string;
  public_emails_json: string;
  public_phones_json: string;
  status: Lead["status"];
  score: number;
  tier: Lead["tier"];
  signals_json: string;
  product_matches_json: string;
  evidence_json: string;
  notes: string;
  source: string;
  discovery_run_id: string | null;
  research_status: Lead["researchStatus"];
  research_error: string;
  last_researched_at: string | null;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  created_at: string;
  updated_at: string;
}

interface DiscoveryRunRow {
  id: string;
  run_key: string;
  run_date: string;
  market: string;
  segment: DiscoverySegment;
  product_focus: DiscoveryProductFocus;
  provider: string;
  query: string;
  status: DiscoveryRunStatus;
  searched_count: number;
  imported_count: number;
  researched_count: number;
  contact_count: number;
  skipped_count: number;
  failed_count: number;
  error: string;
  created_at: string;
  completed_at: string | null;
}

interface DraftRow {
  id: string;
  lead_id: string;
  kind: Draft["kind"];
  subject: string;
  body: string;
  status: Draft["status"];
  due_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ActivityRow {
  id: string;
  lead_id: string;
  type: string;
  detail: string;
  created_at: string;
  company_name?: string;
}

interface SuppressionRow {
  id: string;
  kind: Suppression["kind"];
  normalized_key: string;
  reason: string;
  source_lead_id: string | null;
  created_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function mapLead(row: LeadRow): Lead {
  return {
    id: row.id,
    companyName: row.company_name,
    website: row.website,
    domain: row.domain,
    country: row.country,
    market: row.market,
    companyType: row.company_type,
    contactName: row.contact_name,
    contactRole: row.contact_role,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    contactWhatsapp: row.contact_whatsapp,
    contactPageUrl: row.contact_page_url,
    linkedinUrl: row.linkedin_url,
    publicEmails: parseJson<string[]>(row.public_emails_json, []),
    publicPhones: parseJson<string[]>(row.public_phones_json, []),
    status: row.status,
    score: row.score,
    tier: row.tier,
    signals: parseJson(row.signals_json, []),
    productMatches: parseJson<string[]>(row.product_matches_json, []),
    evidence: parseJson(row.evidence_json, []),
    notes: row.notes,
    source: row.source,
    discoveryRunId: row.discovery_run_id,
    researchStatus: row.research_status,
    researchError: row.research_error,
    lastResearchedAt: row.last_researched_at,
    lastContactedAt: row.last_contacted_at,
    nextFollowUpAt: row.next_follow_up_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDiscoveryRun(row: DiscoveryRunRow): DiscoveryRun {
  return {
    id: row.id,
    runKey: row.run_key,
    runDate: row.run_date,
    market: row.market,
    segment: row.segment,
    productFocus: row.product_focus,
    provider: row.provider,
    query: row.query,
    status: row.status,
    searchedCount: Number(row.searched_count),
    importedCount: Number(row.imported_count),
    researchedCount: Number(row.researched_count),
    contactCount: Number(row.contact_count),
    skippedCount: Number(row.skipped_count),
    failedCount: Number(row.failed_count),
    error: row.error,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

function mapDraft(row: DraftRow): Draft {
  return {
    id: row.id,
    leadId: row.lead_id,
    kind: row.kind,
    subject: row.subject,
    body: row.body,
    status: row.status,
    dueAt: row.due_at,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapActivity(row: ActivityRow): Activity {
  return {
    id: row.id,
    leadId: row.lead_id,
    type: row.type,
    detail: row.detail,
    createdAt: row.created_at,
  };
}

function mapSuppression(row: SuppressionRow): Suppression {
  return {
    id: row.id,
    kind: row.kind,
    normalizedKey: row.normalized_key,
    reason: row.reason,
    sourceLeadId: row.source_lead_id,
    createdAt: row.created_at,
  };
}

export async function addActivity(
  db: D1Database,
  leadId: string,
  type: string,
  detail: string,
): Promise<void> {
  await db
    .prepare("INSERT INTO activities (id, lead_id, type, detail) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), leadId, type, detail.slice(0, 1000))
    .run();
}

async function applySuppressionStatus(db: D1Database, leadId?: string): Promise<void> {
  const idClause = leadId ? "AND leads.id = ?" : "";
  const statement = db.prepare(
    `UPDATE leads SET status = 'suppressed', next_follow_up_at = NULL, updated_at = datetime('now')
     WHERE EXISTS (
       SELECT 1 FROM suppressions
       WHERE suppressions.normalized_key = leads.domain
          OR (leads.contact_email <> '' AND suppressions.normalized_key = lower(leads.contact_email))
     ) ${idClause}`,
  );
  await (leadId ? statement.bind(leadId) : statement).run();
}

function cleanInput(input: LeadInput): Required<LeadInput> {
  return {
    companyName: input.companyName?.trim() ?? "",
    website: input.website?.trim() ?? "",
    country: input.country?.trim() ?? "",
    market: input.market?.trim() ?? "",
    contactName: input.contactName?.trim() ?? "",
    contactRole: input.contactRole?.trim() ?? "",
    contactEmail: input.contactEmail?.trim().toLowerCase() ?? "",
    notes: input.notes?.trim() ?? "",
    source: input.source?.trim() || "manual",
  };
}

export async function createLead(db: D1Database, rawInput: LeadInput): Promise<Lead> {
  const input = cleanInput(rawInput);
  if (!input.companyName) throw new Error("Company name is required.");
  const { website, domain } = normalizeWebsite(input.website);
  const id = crypto.randomUUID();

  await db
    .prepare(
      `INSERT INTO leads (
        id, company_name, website, domain, country, market,
        contact_name, contact_role, contact_email, notes, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.companyName,
      website,
      domain,
      input.country,
      input.market,
      input.contactName,
      input.contactRole,
      input.contactEmail,
      input.notes,
      input.source,
    )
    .run();
  await applySuppressionStatus(db, id);
  await addActivity(db, id, "lead_created", `来源：${input.source}`);

  const lead = await getLead(db, id);
  if (!lead) throw new Error("Lead could not be created.");
  return lead;
}

export async function importLeads(
  db: D1Database,
  rawInputs: LeadInput[],
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  if (rawInputs.length > 250) throw new Error("Each import is limited to 250 companies.");

  const statements: D1PreparedStatement[] = [];
  const errors: string[] = [];
  let skipped = 0;

  rawInputs.forEach((raw, index) => {
    try {
      const input = cleanInput(raw);
      if (!input.companyName) throw new Error("missing company_name");
      const { website, domain } = normalizeWebsite(input.website);
      statements.push(
        db
          .prepare(
            `INSERT INTO leads (
              id, company_name, website, domain, country, market,
              contact_name, contact_role, contact_email, notes, source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(domain) DO UPDATE SET
              company_name = excluded.company_name,
              website = excluded.website,
              country = CASE WHEN excluded.country <> '' THEN excluded.country ELSE leads.country END,
              market = CASE WHEN excluded.market <> '' THEN excluded.market ELSE leads.market END,
              contact_name = CASE WHEN excluded.contact_name <> '' THEN excluded.contact_name ELSE leads.contact_name END,
              contact_role = CASE WHEN excluded.contact_role <> '' THEN excluded.contact_role ELSE leads.contact_role END,
              contact_email = CASE WHEN excluded.contact_email <> '' THEN excluded.contact_email ELSE leads.contact_email END,
              notes = CASE WHEN excluded.notes <> '' THEN excluded.notes ELSE leads.notes END,
              updated_at = datetime('now')`,
          )
          .bind(
            crypto.randomUUID(),
            input.companyName,
            website,
            domain,
            input.country,
            input.market,
            input.contactName,
            input.contactRole,
            input.contactEmail,
            input.notes,
            input.source || "csv",
          ),
      );
    } catch (error) {
      skipped += 1;
      errors.push(`第 ${index + 2} 行：${error instanceof Error ? error.message : "invalid row"}`);
    }
  });

  if (statements.length > 0) {
    await db.batch(statements);
    await applySuppressionStatus(db);
  }
  return { imported: statements.length, skipped, errors: errors.slice(0, 20) };
}

export async function getLead(db: D1Database, id: string): Promise<Lead | null> {
  const row = await db.prepare("SELECT * FROM leads WHERE id = ?").bind(id).first<LeadRow>();
  return row ? mapLead(row) : null;
}

export async function getLeadByDomain(db: D1Database, domain: string): Promise<Lead | null> {
  const normalized = domain.trim().toLowerCase().replace(/^www\./, "");
  const row = await db
    .prepare("SELECT * FROM leads WHERE domain = ?")
    .bind(normalized)
    .first<LeadRow>();
  return row ? mapLead(row) : null;
}

export async function attachLeadToDiscoveryRun(
  db: D1Database,
  leadId: string,
  discoveryRunId: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE leads SET discovery_run_id = ?, updated_at = datetime('now') WHERE id = ?",
    )
    .bind(discoveryRunId, leadId)
    .run();
}

export async function getLeadDetail(db: D1Database, id: string): Promise<Lead | null> {
  const lead = await getLead(db, id);
  if (!lead) return null;

  const [draftResult, activityResult] = await Promise.all([
    db.prepare("SELECT * FROM drafts WHERE lead_id = ? ORDER BY created_at DESC").bind(id).all<DraftRow>(),
    db
      .prepare("SELECT * FROM activities WHERE lead_id = ? ORDER BY created_at DESC LIMIT 30")
      .bind(id)
      .all<ActivityRow>(),
  ]);

  return {
    ...lead,
    drafts: draftResult.results.map(mapDraft),
    activities: activityResult.results.map(mapActivity),
  };
}

export async function listLeads(
  db: D1Database,
  filters: { query?: string; status?: string; tier?: string; limit?: number },
): Promise<Lead[]> {
  const conditions: string[] = [];
  const bindings: Array<string | number> = [];

  if (filters.query?.trim()) {
    conditions.push("(company_name LIKE ? OR domain LIKE ? OR country LIKE ? OR contact_email LIKE ?)");
    const query = `%${filters.query.trim()}%`;
    bindings.push(query, query, query, query);
  }
  if (filters.status && filters.status !== "all") {
    conditions.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.tier && filters.tier !== "all") {
    conditions.push("tier = ?");
    bindings.push(filters.tier);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  const result = await db
    .prepare(`SELECT * FROM leads ${where} ORDER BY score DESC, updated_at DESC LIMIT ?`)
    .bind(...bindings, limit)
    .all<LeadRow>();
  return result.results.map(mapLead);
}

export async function updateLeadFields(
  db: D1Database,
  id: string,
  input: Partial<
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
  >,
): Promise<Lead | null> {
  const allowed: Array<[keyof typeof input, string]> = [
    ["contactName", "contact_name"],
    ["contactRole", "contact_role"],
    ["contactEmail", "contact_email"],
    ["contactPhone", "contact_phone"],
    ["contactWhatsapp", "contact_whatsapp"],
    ["linkedinUrl", "linkedin_url"],
    ["notes", "notes"],
    ["status", "status"],
    ["country", "country"],
    ["market", "market"],
  ];
  const sets: string[] = [];
  const values: string[] = [];
  for (const [key, column] of allowed) {
    const value = input[key];
    if (typeof value !== "string") continue;
    sets.push(`${column} = ?`);
    values.push(key === "contactEmail" ? value.trim().toLowerCase() : value.trim());
  }
  if (!sets.length) return getLead(db, id);

  await db
    .prepare(`UPDATE leads SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`)
    .bind(...values, id)
    .run();
  await addActivity(db, id, "lead_updated", "联系人或线索信息已更新");
  return getLead(db, id);
}

export async function markResearchStarted(db: D1Database, id: string): Promise<void> {
  await db
    .prepare(
      "UPDATE leads SET research_status = 'in_progress', research_error = '', updated_at = datetime('now') WHERE id = ?",
    )
    .bind(id)
    .run();
}

export async function saveResearchResult(
  db: D1Database,
  id: string,
  result: ScoreResult & {
    website: string;
    domain: string;
    publicEmails: string[];
    publicPhones: string[];
    contactPageUrl: string;
    whatsappUrl: string;
    linkedinUrl: string;
  },
): Promise<Lead | null> {
  const preferredEmail = result.publicEmails[0] ?? "";
  const preferredPhone = result.publicPhones[0] ?? "";
  const nextStatus: LeadStatus = result.tier === "low" ? "researched" : "qualified";
  await db
    .prepare(
      `UPDATE leads SET
        website = ?, domain = ?, company_type = ?,
        contact_email = CASE WHEN contact_email = '' THEN ? ELSE contact_email END,
        contact_phone = CASE WHEN contact_phone = '' THEN ? ELSE contact_phone END,
        contact_whatsapp = CASE WHEN contact_whatsapp = '' THEN ? ELSE contact_whatsapp END,
        contact_page_url = ?, linkedin_url = ?,
        public_emails_json = ?, public_phones_json = ?, status = ?, score = ?, tier = ?,
        signals_json = ?, product_matches_json = ?, evidence_json = ?,
        research_status = 'complete', research_error = '',
        last_researched_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?`,
    )
    .bind(
      result.website,
      result.domain,
      result.companyType,
      preferredEmail,
      preferredPhone,
      result.whatsappUrl,
      result.contactPageUrl,
      result.linkedinUrl,
      JSON.stringify(result.publicEmails),
      JSON.stringify(result.publicPhones),
      nextStatus,
      result.score,
      result.tier,
      JSON.stringify(result.signals),
      JSON.stringify(result.productMatches),
      JSON.stringify(result.evidence),
      id,
    )
    .run();
  await addActivity(
    db,
    id,
    "research_completed",
    `匹配度 ${result.score}/100；发现 ${result.publicEmails.length} 个公开业务邮箱、${result.publicPhones.length} 个公开电话`,
  );
  return getLead(db, id);
}

export async function markResearchFailed(db: D1Database, id: string, message: string): Promise<void> {
  await db
    .prepare(
      `UPDATE leads SET research_status = 'failed', research_error = ?, updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(message.slice(0, 500), id)
    .run();
  await addActivity(db, id, "research_failed", message);
}

export async function isSuppressed(db: D1Database, lead: Lead): Promise<boolean> {
  const keys = [lead.domain];
  if (lead.contactEmail) keys.push(lead.contactEmail.toLowerCase());
  const placeholders = keys.map(() => "?").join(", ");
  const row = await db
    .prepare(`SELECT id FROM suppressions WHERE normalized_key IN (${placeholders}) LIMIT 1`)
    .bind(...keys)
    .first<{ id: string }>();
  return Boolean(row);
}

export async function saveDraft(
  db: D1Database,
  leadId: string,
  kind: DraftKind,
  subject: string,
  body: string,
): Promise<Draft> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO drafts (id, lead_id, kind, subject, body, status)
       VALUES (?, ?, ?, ?, ?, 'draft')
       ON CONFLICT(lead_id, kind) DO UPDATE SET
         subject = CASE WHEN drafts.status = 'sent' THEN drafts.subject ELSE excluded.subject END,
         body = CASE WHEN drafts.status = 'sent' THEN drafts.body ELSE excluded.body END,
         status = CASE WHEN drafts.status = 'sent' THEN drafts.status ELSE 'draft' END,
         updated_at = datetime('now')`,
    )
    .bind(id, leadId, kind, subject, body)
    .run();
  await db
    .prepare(
      `UPDATE leads SET status = CASE WHEN status IN ('contacted', 'replied', 'positive', 'suppressed') THEN status ELSE 'draft_ready' END,
       updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(leadId)
    .run();
  await addActivity(db, leadId, "draft_created", `已生成 ${kind} 邮件草稿`);

  const row = await db
    .prepare("SELECT * FROM drafts WHERE lead_id = ? AND kind = ?")
    .bind(leadId, kind)
    .first<DraftRow>();
  if (!row) throw new Error("Draft could not be saved.");
  return mapDraft(row);
}

export async function updateDraftCopy(
  db: D1Database,
  draftId: string,
  subject: string,
  body: string,
): Promise<Draft | null> {
  await db
    .prepare(
      `UPDATE drafts SET subject = ?, body = ?, updated_at = datetime('now')
       WHERE id = ? AND status <> 'sent'`,
    )
    .bind(subject.trim(), body.trim(), draftId)
    .run();
  const row = await db.prepare("SELECT * FROM drafts WHERE id = ?").bind(draftId).first<DraftRow>();
  return row ? mapDraft(row) : null;
}

export async function approveDraft(db: D1Database, draftId: string): Promise<Draft | null> {
  const row = await db
    .prepare("SELECT lead_id FROM drafts WHERE id = ?")
    .bind(draftId)
    .first<{ lead_id: string }>();
  if (!row) return null;
  await db
    .prepare("UPDATE drafts SET status = 'approved', updated_at = datetime('now') WHERE id = ? AND status = 'draft'")
    .bind(draftId)
    .run();
  await db
    .prepare("UPDATE leads SET status = 'approved', updated_at = datetime('now') WHERE id = ?")
    .bind(row.lead_id)
    .run();
  await addActivity(db, row.lead_id, "draft_approved", "邮件草稿已人工审核");
  const draft = await db.prepare("SELECT * FROM drafts WHERE id = ?").bind(draftId).first<DraftRow>();
  return draft ? mapDraft(draft) : null;
}

export async function markDraftSent(db: D1Database, draftId: string): Promise<Draft | null> {
  const row = await db
    .prepare("SELECT lead_id, kind, status FROM drafts WHERE id = ?")
    .bind(draftId)
    .first<{ lead_id: string; kind: DraftKind; status: Draft["status"] }>();
  if (!row) return null;
  if (row.status !== "approved") throw new Error("Approve the draft before marking it as sent.");

  const followUpModifier = row.kind === "initial" ? "+4 days" : row.kind === "followup_1" ? "+6 days" : null;
  await db
    .prepare("UPDATE drafts SET status = 'sent', sent_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
    .bind(draftId)
    .run();
  if (followUpModifier) {
    await db
      .prepare(
        `UPDATE leads SET status = 'contacted', last_contacted_at = datetime('now'),
         next_follow_up_at = datetime('now', ?), updated_at = datetime('now') WHERE id = ?`,
      )
      .bind(followUpModifier, row.lead_id)
      .run();
  } else {
    await db
      .prepare(
        `UPDATE leads SET status = 'nurture', last_contacted_at = datetime('now'),
         next_follow_up_at = NULL, updated_at = datetime('now') WHERE id = ?`,
      )
      .bind(row.lead_id)
      .run();
  }
  await addActivity(db, row.lead_id, "email_sent", `已发送 ${row.kind} 邮件`);
  const draft = await db.prepare("SELECT * FROM drafts WHERE id = ?").bind(draftId).first<DraftRow>();
  return draft ? mapDraft(draft) : null;
}

export async function recordReply(
  db: D1Database,
  leadId: string,
  outcome: "positive" | "neutral" | "not_now" | "not_interested",
  detail: string,
): Promise<Lead | null> {
  const status: LeadStatus =
    outcome === "positive"
      ? "positive"
      : outcome === "not_now"
        ? "nurture"
        : outcome === "not_interested"
          ? "suppressed"
          : "replied";
  const nextFollowUp = outcome === "not_now" ? "datetime('now', '+30 days')" : "NULL";
  await db
    .prepare(
      `UPDATE leads SET status = ?, next_follow_up_at = ${nextFollowUp}, updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(status, leadId)
    .run();
  await addActivity(db, leadId, "reply_received", `${outcome}${detail ? `：${detail}` : ""}`);

  if (outcome === "not_interested") {
    const lead = await getLead(db, leadId);
    if (lead) await addSuppression(db, "domain", lead.domain, "明确表示不感兴趣", lead.id);
  }
  return getLead(db, leadId);
}

export async function addSuppression(
  db: D1Database,
  kind: Suppression["kind"],
  key: string,
  reason: string,
  sourceLeadId: string | null,
): Promise<Suppression> {
  const normalizedKey = key.trim().toLowerCase().replace(/^www\./, "");
  if (!normalizedKey) throw new Error("Suppression email or domain is required.");
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO suppressions (id, kind, normalized_key, reason, source_lead_id)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(normalized_key) DO UPDATE SET reason = excluded.reason`,
    )
    .bind(id, kind, normalizedKey, reason.trim(), sourceLeadId)
    .run();
  const matchingLeads = await db
    .prepare(
      kind === "domain"
        ? "SELECT id FROM leads WHERE domain = ?"
        : "SELECT id FROM leads WHERE lower(contact_email) = ?",
    )
    .bind(normalizedKey)
    .all<{ id: string }>();
  for (const lead of matchingLeads.results) {
    await db
      .prepare(
        `UPDATE leads SET status = 'suppressed', next_follow_up_at = NULL, updated_at = datetime('now') WHERE id = ?`,
      )
      .bind(lead.id)
      .run();
    await db
      .prepare("UPDATE drafts SET status = 'cancelled', updated_at = datetime('now') WHERE lead_id = ? AND status <> 'sent'")
      .bind(lead.id)
      .run();
    await addActivity(db, lead.id, "suppressed", `${kind}: ${normalizedKey}`);
  }
  const row = await db
    .prepare("SELECT * FROM suppressions WHERE normalized_key = ?")
    .bind(normalizedKey)
    .first<SuppressionRow>();
  if (!row) throw new Error("Suppression could not be saved.");
  return mapSuppression(row);
}

export async function listSuppressions(db: D1Database): Promise<Suppression[]> {
  const result = await db
    .prepare("SELECT * FROM suppressions ORDER BY created_at DESC LIMIT 500")
    .all<SuppressionRow>();
  return result.results.map(mapSuppression);
}

export async function removeSuppression(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM suppressions WHERE id = ?").bind(id).run();
  return (result.meta.changes ?? 0) > 0;
}

export async function getDiscoveryRunByKey(
  db: D1Database,
  runKey: string,
): Promise<DiscoveryRun | null> {
  const row = await db
    .prepare("SELECT * FROM discovery_runs WHERE run_key = ?")
    .bind(runKey)
    .first<DiscoveryRunRow>();
  return row ? mapDiscoveryRun(row) : null;
}

export async function createDiscoveryRun(
  db: D1Database,
  input: {
    runKey: string;
    runDate: string;
    market: string;
    segment: DiscoverySegment;
    productFocus: DiscoveryProductFocus;
    provider: string;
    query: string;
  },
): Promise<{ run: DiscoveryRun; created: boolean }> {
  const existing = await getDiscoveryRunByKey(db, input.runKey);
  if (existing) return { run: existing, created: false };

  const id = crypto.randomUUID();
  const result = await db
    .prepare(
      `INSERT INTO discovery_runs (
        id, run_key, run_date, market, segment, product_focus, provider, query
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(run_key) DO NOTHING`,
    )
    .bind(
      id,
      input.runKey,
      input.runDate,
      input.market,
      input.segment,
      input.productFocus,
      input.provider,
      input.query,
    )
    .run();

  const run = await getDiscoveryRunByKey(db, input.runKey);
  if (!run) throw new Error("Discovery run could not be created.");
  return { run, created: (result.meta.changes ?? 0) > 0 };
}

export async function completeDiscoveryRun(
  db: D1Database,
  id: string,
  counts: {
    searched: number;
    imported: number;
    researched: number;
    contacts: number;
    skipped: number;
    failed: number;
  },
): Promise<DiscoveryRun> {
  await db
    .prepare(
      `UPDATE discovery_runs SET
        status = 'complete', searched_count = ?, imported_count = ?,
        researched_count = ?, contact_count = ?, skipped_count = ?, failed_count = ?,
        error = '', completed_at = datetime('now')
      WHERE id = ?`,
    )
    .bind(
      counts.searched,
      counts.imported,
      counts.researched,
      counts.contacts,
      counts.skipped,
      counts.failed,
      id,
    )
    .run();
  const row = await db
    .prepare("SELECT * FROM discovery_runs WHERE id = ?")
    .bind(id)
    .first<DiscoveryRunRow>();
  if (!row) throw new Error("Discovery run was not found after completion.");
  return mapDiscoveryRun(row);
}

export async function failDiscoveryRun(
  db: D1Database,
  id: string,
  message: string,
): Promise<DiscoveryRun> {
  await db
    .prepare(
      `UPDATE discovery_runs SET status = 'failed', error = ?, completed_at = datetime('now')
       WHERE id = ?`,
    )
    .bind(message.slice(0, 500), id)
    .run();
  const row = await db
    .prepare("SELECT * FROM discovery_runs WHERE id = ?")
    .bind(id)
    .first<DiscoveryRunRow>();
  if (!row) throw new Error("Discovery run was not found after failure.");
  return mapDiscoveryRun(row);
}

export async function restartDiscoveryRun(
  db: D1Database,
  id: string,
  query: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE discovery_runs SET status = 'running', query = ?, error = '',
       searched_count = 0, imported_count = 0, researched_count = 0,
       contact_count = 0, skipped_count = 0, failed_count = 0, completed_at = NULL
       WHERE id = ?`,
    )
    .bind(query, id)
    .run();
}

export async function listDiscoveryRuns(
  db: D1Database,
  limit = 12,
): Promise<DiscoveryRun[]> {
  const result = await db
    .prepare("SELECT * FROM discovery_runs ORDER BY created_at DESC LIMIT ?")
    .bind(Math.min(Math.max(limit, 1), 50))
    .all<DiscoveryRunRow>();
  return result.results.map(mapDiscoveryRun);
}

export async function listLeadsForDiscoveryRun(
  db: D1Database,
  runId: string,
): Promise<Lead[]> {
  const result = await db
    .prepare(
      `SELECT * FROM leads WHERE discovery_run_id = ?
       ORDER BY CASE tier WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
         score DESC, updated_at DESC`,
    )
    .bind(runId)
    .all<LeadRow>();
  return result.results.map(mapLead);
}

export async function dashboard(db: D1Database): Promise<DashboardData> {
  const [totals, pipelineResult, priorityResult, recentResult] = await Promise.all([
    db
      .prepare(
        `SELECT
          COUNT(*) AS all_count,
          COALESCE(SUM(CASE WHEN tier = 'high' THEN 1 ELSE 0 END), 0) AS high_fit,
          COALESCE(SUM(CASE WHEN status = 'draft_ready' THEN 1 ELSE 0 END), 0) AS draft_ready,
          COALESCE(SUM(CASE WHEN last_contacted_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS contacted,
          COALESCE(SUM(CASE WHEN status = 'positive' THEN 1 ELSE 0 END), 0) AS positive,
          COALESCE(SUM(CASE WHEN next_follow_up_at IS NOT NULL AND next_follow_up_at <= datetime('now') THEN 1 ELSE 0 END), 0) AS due_follow_ups,
          COALESCE(SUM(CASE WHEN status = 'suppressed' THEN 1 ELSE 0 END), 0) AS suppressed
        FROM leads`,
      )
      .first<{
        all_count: number;
        high_fit: number;
        draft_ready: number;
        contacted: number;
        positive: number;
        due_follow_ups: number;
        suppressed: number;
      }>(),
    db.prepare("SELECT status, COUNT(*) AS count FROM leads GROUP BY status").all<{ status: LeadStatus; count: number }>(),
    db
      .prepare(
        `SELECT * FROM leads
         WHERE status NOT IN ('suppressed', 'disqualified')
         ORDER BY CASE tier WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, score DESC, updated_at DESC
         LIMIT 8`,
      )
      .all<LeadRow>(),
    db
      .prepare(
        `SELECT activities.*, leads.company_name
         FROM activities JOIN leads ON leads.id = activities.lead_id
         ORDER BY activities.created_at DESC LIMIT 10`,
      )
      .all<ActivityRow>(),
  ]);

  return {
    totals: {
      all: Number(totals?.all_count ?? 0),
      highFit: Number(totals?.high_fit ?? 0),
      draftReady: Number(totals?.draft_ready ?? 0),
      contacted: Number(totals?.contacted ?? 0),
      positive: Number(totals?.positive ?? 0),
      dueFollowUps: Number(totals?.due_follow_ups ?? 0),
      suppressed: Number(totals?.suppressed ?? 0),
    },
    pipeline: pipelineResult.results,
    priorityLeads: priorityResult.results.map(mapLead),
    recentActivities: recentResult.results.map((row) => ({
      ...mapActivity(row),
      companyName: row.company_name ?? "",
    })),
  };
}

export async function dueFollowUpLeads(db: D1Database): Promise<Lead[]> {
  const result = await db
    .prepare(
      `SELECT * FROM leads
       WHERE status IN ('contacted', 'nurture') AND next_follow_up_at IS NOT NULL
         AND next_follow_up_at <= datetime('now')
       ORDER BY next_follow_up_at ASC LIMIT 50`,
    )
    .all<LeadRow>();
  return result.results.map(mapLead);
}

export async function nextFollowUpKind(db: D1Database, leadId: string): Promise<DraftKind | null> {
  const result = await db
    .prepare("SELECT kind, status FROM drafts WHERE lead_id = ? ORDER BY created_at ASC")
    .bind(leadId)
    .all<{ kind: DraftKind; status: Draft["status"] }>();
  const sent = new Set(result.results.filter((row) => row.status === "sent").map((row) => row.kind));
  if (sent.has("initial") && !sent.has("followup_1")) return "followup_1";
  if (sent.has("followup_1") && !sent.has("followup_2")) return "followup_2";
  return null;
}

export async function seedDemo(db: D1Database): Promise<number> {
  const existing = await db.prepare("SELECT COUNT(*) AS count FROM leads").first<{ count: number }>();
  if (Number(existing?.count ?? 0) > 0) return 0;

  const demos = [
    {
      name: "Northstar Fitness Distribution (Demo)",
      domain: "northstar-fitness.example",
      country: "United Kingdom",
      type: "importer-distributor",
      score: 90,
      tier: "high",
      products: ["Dumbbells", "Weight Plates", "Olympic Bars"],
      signals: [
        { code: "trade_channel", label: "进口商 / 经销渠道", points: 25, evidence: "Demo evidence" },
        { code: "core_free_weights", label: "主营哑铃与杠铃片", points: 30, evidence: "Demo evidence" },
        { code: "business_scale", label: "具备B2B采购规模信号", points: 10, evidence: "Demo evidence" },
      ],
    },
    {
      name: "Apex Gym Projects (Demo)",
      domain: "apex-gym-projects.example",
      country: "United Arab Emirates",
      type: "commercial-project-supplier",
      score: 75,
      tier: "high",
      products: ["Dumbbells", "Benches & Storage", "Weight Plates"],
      signals: [
        { code: "commercial_projects", label: "商业健身房项目能力", points: 20, evidence: "Demo evidence" },
        { code: "core_free_weights", label: "主营哑铃与杠铃片", points: 30, evidence: "Demo evidence" },
        { code: "adjacent_strength", label: "自由力量配套完整", points: 10, evidence: "Demo evidence" },
      ],
    },
    {
      name: "Forma Strength Brand (Demo)",
      domain: "forma-strength.example",
      country: "Germany",
      type: "private-label-brand",
      score: 65,
      tier: "medium",
      products: ["Dumbbells", "Kettlebells"],
      signals: [
        { code: "private_label", label: "自有品牌 / OEM需求", points: 15, evidence: "Demo evidence" },
        { code: "core_free_weights", label: "主营哑铃与杠铃片", points: 30, evidence: "Demo evidence" },
      ],
    },
  ] as const;

  const statements = demos.map((demo) =>
    db
      .prepare(
        `INSERT INTO leads (
          id, company_name, website, domain, country, company_type, status,
          score, tier, signals_json, product_matches_json, source,
          research_status, last_researched_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'qualified', ?, ?, ?, ?, 'demo', 'complete', datetime('now'))`,
      )
      .bind(
        crypto.randomUUID(),
        demo.name,
        `https://${demo.domain}/`,
        demo.domain,
        demo.country,
        demo.type,
        demo.score,
        demo.tier,
        JSON.stringify(demo.signals),
        JSON.stringify(demo.products),
      ),
  );
  await db.batch(statements);
  return demos.length;
}

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export async function exportLeadsCsv(db: D1Database): Promise<string> {
  const leads = await listLeads(db, { limit: 500 });
  const headers = [
    "company_name",
    "website",
    "country",
    "company_type",
    "contact_name",
    "contact_role",
    "contact_email",
    "contact_phone",
    "whatsapp",
    "linkedin_url",
    "contact_page_url",
    "score",
    "tier",
    "status",
    "product_matches",
    "next_follow_up_at",
    "source",
    "notes",
  ];
  const rows = leads.map((lead) =>
    [
      lead.companyName,
      lead.website,
      lead.country,
      lead.companyType,
      lead.contactName,
      lead.contactRole,
      lead.contactEmail,
      lead.contactPhone,
      lead.contactWhatsapp,
      lead.linkedinUrl,
      lead.contactPageUrl,
      lead.score,
      lead.tier,
      lead.status,
      lead.productMatches.join(" | "),
      lead.nextFollowUpAt,
      lead.source,
      lead.notes,
    ]
      .map(csvCell)
      .join(","),
  );
  return [headers.join(","), ...rows].join("\r\n");
}
