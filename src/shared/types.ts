export type LeadStatus =
  | "new"
  | "researched"
  | "qualified"
  | "draft_ready"
  | "approved"
  | "contacted"
  | "replied"
  | "positive"
  | "nurture"
  | "disqualified"
  | "suppressed";

export type LeadTier = "unscored" | "high" | "medium" | "low";

export type DraftKind = "initial" | "followup_1" | "followup_2";
export type DraftStatus = "draft" | "approved" | "sent" | "cancelled";

export interface ScoreSignal {
  code: string;
  label: string;
  points: number;
  evidence: string;
}

export interface ResearchEvidence {
  url: string;
  title: string;
  quote: string;
}

export interface Draft {
  id: string;
  leadId: string;
  kind: DraftKind;
  subject: string;
  body: string;
  status: DraftStatus;
  dueAt: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Activity {
  id: string;
  leadId: string;
  type: string;
  detail: string;
  createdAt: string;
}

export interface Lead {
  id: string;
  companyName: string;
  website: string;
  domain: string;
  country: string;
  market: string;
  companyType: string;
  contactName: string;
  contactRole: string;
  contactEmail: string;
  contactPhone: string;
  contactWhatsapp: string;
  contactPageUrl: string;
  linkedinUrl: string;
  publicEmails: string[];
  publicPhones: string[];
  status: LeadStatus;
  score: number;
  tier: LeadTier;
  signals: ScoreSignal[];
  productMatches: string[];
  evidence: ResearchEvidence[];
  notes: string;
  source: string;
  discoveryRunId: string | null;
  researchStatus: "not_started" | "in_progress" | "complete" | "failed";
  researchError: string;
  lastResearchedAt: string | null;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  createdAt: string;
  updatedAt: string;
  drafts?: Draft[];
  activities?: Activity[];
}

export type DiscoverySegment =
  | "importer-distributor"
  | "private-label-brand"
  | "commercial-project-supplier"
  | "multi-site-gym";

export type DiscoveryProductFocus =
  | "dumbbells-plates"
  | "free-weight-package"
  | "oem-branding"
  | "full-range";

export type DiscoveryMode = "free-browser" | "brave";
export type FreeSearchEngine = "google" | "bing" | "duckduckgo";

export type DiscoveryRunStatus = "running" | "complete" | "failed";

export interface DiscoveryRun {
  id: string;
  runKey: string;
  runDate: string;
  market: string;
  segment: DiscoverySegment;
  productFocus: DiscoveryProductFocus;
  provider: string;
  query: string;
  status: DiscoveryRunStatus;
  searchedCount: number;
  importedCount: number;
  researchedCount: number;
  contactCount: number;
  skippedCount: number;
  failedCount: number;
  error: string;
  createdAt: string;
  completedAt: string | null;
}

export interface DiscoveryRequest {
  market: string;
  segment: DiscoverySegment;
  productFocus: DiscoveryProductFocus;
  limit?: number;
}

export interface FreeSearchPlanRequest extends DiscoveryRequest {
  engine: FreeSearchEngine;
}

export interface FreeSearchQuery {
  id: string;
  label: string;
  query: string;
  url: string;
}

export interface FreeSearchPlan {
  engine: FreeSearchEngine;
  market: string;
  segment: DiscoverySegment;
  productFocus: DiscoveryProductFocus;
  queries: FreeSearchQuery[];
}

export interface ManualDiscoveryRequest extends DiscoveryRequest {
  websites: string;
}

export interface DiscoveryRunResult {
  run: DiscoveryRun;
  leads: Lead[];
  reused: boolean;
}

export interface DiscoveryConfig {
  configured: boolean;
  freeModeAvailable: boolean;
  provider: string;
  dailyLimit: number;
  markets: string[];
  segments: Array<{ value: DiscoverySegment; label: string }>;
  productFocuses: Array<{ value: DiscoveryProductFocus; label: string }>;
  policy: string[];
}

export interface AppSettings {
  companyName: string;
  website: string;
  senderName: string;
  senderTitle: string;
  senderEmail: string;
  senderWhatsapp: string;
  dailyLimit: number;
  braveConfigured: boolean;
  dataStorage: "local";
}

export interface AppSettingsUpdate {
  companyName?: string;
  website?: string;
  senderName?: string;
  senderTitle?: string;
  senderEmail?: string;
  senderWhatsapp?: string;
  dailyLimit?: number;
  braveApiKey?: string;
  removeBraveApiKey?: boolean;
}

export interface DashboardData {
  totals: {
    all: number;
    highFit: number;
    draftReady: number;
    contacted: number;
    positive: number;
    dueFollowUps: number;
    suppressed: number;
  };
  pipeline: Array<{ status: LeadStatus; count: number }>;
  priorityLeads: Lead[];
  recentActivities: Array<Activity & { companyName: string }>;
}

export interface Suppression {
  id: string;
  kind: "email" | "domain";
  normalizedKey: string;
  reason: string;
  sourceLeadId: string | null;
  createdAt: string;
}

export interface LeadInput {
  companyName: string;
  website: string;
  country?: string;
  market?: string;
  contactName?: string;
  contactRole?: string;
  contactEmail?: string;
  notes?: string;
  source?: string;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiFailure {
  ok: false;
  error: { code: string; message: string };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
