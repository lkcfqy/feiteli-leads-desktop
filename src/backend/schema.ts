import type { DatabaseSync } from "node:sqlite";

const SCHEMA_VERSION = 1;

const SCHEMA = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    website TEXT NOT NULL,
    domain TEXT NOT NULL UNIQUE,
    country TEXT NOT NULL DEFAULT '',
    market TEXT NOT NULL DEFAULT '',
    company_type TEXT NOT NULL DEFAULT 'unclassified',
    contact_name TEXT NOT NULL DEFAULT '',
    contact_role TEXT NOT NULL DEFAULT '',
    contact_email TEXT NOT NULL DEFAULT '',
    contact_phone TEXT NOT NULL DEFAULT '',
    contact_whatsapp TEXT NOT NULL DEFAULT '',
    contact_page_url TEXT NOT NULL DEFAULT '',
    linkedin_url TEXT NOT NULL DEFAULT '',
    public_emails_json TEXT NOT NULL DEFAULT '[]',
    public_phones_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'new',
    score INTEGER NOT NULL DEFAULT 0,
    tier TEXT NOT NULL DEFAULT 'unscored',
    signals_json TEXT NOT NULL DEFAULT '[]',
    product_matches_json TEXT NOT NULL DEFAULT '[]',
    evidence_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    discovery_run_id TEXT,
    research_status TEXT NOT NULL DEFAULT 'not_started',
    research_error TEXT NOT NULL DEFAULT '',
    last_researched_at TEXT,
    last_contacted_at TEXT,
    next_follow_up_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
  CREATE INDEX IF NOT EXISTS idx_leads_tier_score ON leads(tier, score DESC);
  CREATE INDEX IF NOT EXISTS idx_leads_follow_up ON leads(next_follow_up_at);
  CREATE INDEX IF NOT EXISTS idx_leads_contact_email ON leads(contact_email);
  CREATE INDEX IF NOT EXISTS idx_leads_discovery_run ON leads(discovery_run_id);

  CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    due_at TEXT,
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
    UNIQUE (lead_id, kind)
  );

  CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);
  CREATE INDEX IF NOT EXISTS idx_drafts_lead ON drafts(lead_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL,
    type TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_activities_lead ON activities(lead_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS suppressions (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    normalized_key TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL DEFAULT '',
    source_lead_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (source_lead_id) REFERENCES leads(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_suppressions_kind ON suppressions(kind, normalized_key);

  CREATE TABLE IF NOT EXISTS discovery_runs (
    id TEXT PRIMARY KEY,
    run_key TEXT NOT NULL UNIQUE,
    run_date TEXT NOT NULL,
    market TEXT NOT NULL,
    segment TEXT NOT NULL,
    product_focus TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'brave',
    query TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'running',
    searched_count INTEGER NOT NULL DEFAULT 0,
    imported_count INTEGER NOT NULL DEFAULT 0,
    researched_count INTEGER NOT NULL DEFAULT 0,
    contact_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_discovery_runs_date ON discovery_runs(run_date DESC, created_at DESC);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

export function initializeSchema(database: DatabaseSync): void {
  const versionRow = database.prepare("PRAGMA user_version").get() as { user_version: number };
  if (versionRow.user_version > SCHEMA_VERSION) {
    throw new Error("本地数据来自更新版本的软件，请先升级 FEITELI Lead Desk。");
  }
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(SCHEMA);
    database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
