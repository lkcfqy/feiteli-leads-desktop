import type {
  DiscoveryProductFocus,
  DiscoverySegment,
} from "../shared/types";
import { normalizeWebsite } from "./research";

const BRAVE_SEARCH_ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
const MAX_SEARCH_RESPONSE_BYTES = 512 * 1024;
const SEARCH_TIMEOUT_MS = 12_000;

const BLOCKED_HOSTS = [
  "alibaba.com",
  "amazon.com",
  "crunchbase.com",
  "dnb.com",
  "ebay.com",
  "facebook.com",
  "globalsources.com",
  "google.com",
  "indiamart.com",
  "instagram.com",
  "linkedin.com",
  "made-in-china.com",
  "pinterest.com",
  "reddit.com",
  "tiktok.com",
  "tradeindia.com",
  "wikipedia.org",
  "youtube.com",
  "zoominfo.com",
];

const SEGMENT_QUERY: Record<DiscoverySegment, string> = {
  "importer-distributor":
    '("fitness equipment distributor" OR "gym equipment importer" OR "fitness equipment wholesaler")',
  "private-label-brand":
    '("fitness equipment brand" OR "own brand gym equipment" OR "private label fitness")',
  "commercial-project-supplier":
    '("commercial gym project" OR "gym design and installation" OR "fitness facility supplier")',
  "multi-site-gym":
    '("gym group" OR "fitness club chain" OR "multi-site gym")',
};

const PRODUCT_QUERY: Record<DiscoveryProductFocus, string> = {
  "dumbbells-plates":
    '("commercial dumbbells" OR "weight plates" OR "bumper plates")',
  "free-weight-package":
    '("free weights" OR "Olympic bars" OR "adjustable benches")',
  "oem-branding":
    '("private label dumbbells" OR "custom logo weights" OR "own brand fitness equipment")',
  "full-range":
    '("commercial dumbbells" OR "weight plates" OR barbells OR kettlebells)',
};

const MARKET_COUNTRY_CODES: Record<string, string> = {
  Australia: "AU",
  Canada: "CA",
  France: "FR",
  Germany: "DE",
  Italy: "IT",
  Netherlands: "NL",
  Poland: "PL",
  "Saudi Arabia": "SA",
  "South Africa": "ZA",
  Spain: "ES",
  "United Arab Emirates": "AE",
  "United Kingdom": "GB",
  "United States": "US",
};

export const DISCOVERY_MARKETS = Object.keys(MARKET_COUNTRY_CODES);

export const DISCOVERY_SEGMENTS: Array<{
  value: DiscoverySegment;
  label: string;
}> = [
  { value: "importer-distributor", label: "进口商 / 经销商" },
  { value: "private-label-brand", label: "自有品牌 / OEM客户" },
  { value: "commercial-project-supplier", label: "商业健身房项目供应商" },
  { value: "multi-site-gym", label: "多门店健身房集团" },
];

export const DISCOVERY_PRODUCT_FOCUSES: Array<{
  value: DiscoveryProductFocus;
  label: string;
}> = [
  { value: "dumbbells-plates", label: "商用哑铃＋杠铃片" },
  { value: "free-weight-package", label: "自由重量区整套方案" },
  { value: "oem-branding", label: "OEM / 自有品牌定制" },
  { value: "full-range", label: "哑铃、片、杆、壶铃全系列" },
];

export interface DiscoveryCandidate {
  companyName: string;
  website: string;
  domain: string;
  country: string;
  title: string;
  snippet: string;
  sourceUrl: string;
}

interface BraveSearchResult {
  title?: unknown;
  url?: unknown;
  description?: unknown;
}

interface BraveSearchPayload {
  web?: { results?: BraveSearchResult[] };
}

export class DiscoveryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DiscoveryError";
  }
}

export function buildDiscoveryQuery(
  market: string,
  segment: DiscoverySegment,
  productFocus: DiscoveryProductFocus,
): string {
  const marketName = market.trim();
  if (!marketName) throw new DiscoveryError("INVALID_MARKET", "请选择目标市场。");
  return [
    SEGMENT_QUERY[segment],
    PRODUCT_QUERY[productFocus],
    `"${marketName.replace(/["\\]/g, "")}"`,
    "-manufacturer -factory",
    "-site:alibaba.com -site:made-in-china.com -site:amazon.com",
  ].join(" ");
}

function isBlockedDomain(domain: string): boolean {
  return BLOCKED_HOSTS.some((host) => domain === host || domain.endsWith(`.${host}`));
}

function stripMarkup(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function domainLabel(domain: string): string {
  const label = domain.split(".")[0]?.replace(/[-_]+/g, " ") ?? domain;
  return label.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function companyNameFromResult(title: string, domain: string): string {
  const clean = stripMarkup(title).slice(0, 180);
  const parts = clean
    .split(/\s(?:\||–|—|·|::)\s/)
    .map((part) => part.trim())
    .filter(Boolean);
  const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const domainStem = compact(domain.split(".")[0] ?? "");
  const domainMatch = parts.find((part) => {
    const partKey = compact(part);
    return partKey.length >= 4 && (partKey.includes(domainStem) || domainStem.includes(partKey));
  });
  if (domainMatch) return domainMatch.slice(0, 180);

  const nonGeneric = parts
    .filter(
    (part) =>
      part.length >= 2 &&
      part.length <= 90 &&
      !/^(home|products?|commercial dumbbells?|dumbbells?|weight plates?|free weights?|gym equipment|fitness equipment)$/i.test(part),
    )
    .sort((a, b) => a.length - b.length)[0];
  return (nonGeneric || domainLabel(domain)).slice(0, 180);
}

async function readLimitedJson(response: Response): Promise<unknown> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > MAX_SEARCH_RESPONSE_BYTES) {
    throw new DiscoveryError("SEARCH_RESPONSE_TOO_LARGE", "搜索服务返回的数据过大。");
  }
  if (!response.body) return {};

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_SEARCH_RESPONSE_BYTES) {
        await reader.cancel("search response limit reached");
        throw new DiscoveryError("SEARCH_RESPONSE_TOO_LARGE", "搜索服务返回的数据过大。");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(merged)) as unknown;
  } catch {
    throw new DiscoveryError("SEARCH_BAD_RESPONSE", "搜索服务返回了无效数据。");
  }
}

function parseBraveResults(payload: unknown, market: string): DiscoveryCandidate[] {
  if (!payload || typeof payload !== "object") return [];
  const web = (payload as BraveSearchPayload).web;
  if (!web || !Array.isArray(web.results)) return [];

  const byDomain = new Map<string, DiscoveryCandidate>();
  for (const item of web.results) {
    if (typeof item.url !== "string" || typeof item.title !== "string") continue;
    let normalized: { website: string; domain: string };
    try {
      normalized = normalizeWebsite(item.url);
    } catch {
      continue;
    }
    if (isBlockedDomain(normalized.domain) || normalized.domain === "feitelifitness.com") continue;
    if (byDomain.has(normalized.domain)) continue;

    const snippet = typeof item.description === "string" ? stripMarkup(item.description) : "";
    byDomain.set(normalized.domain, {
      companyName: companyNameFromResult(item.title, normalized.domain),
      website: normalized.website,
      domain: normalized.domain,
      country: market,
      title: stripMarkup(item.title),
      snippet: snippet.slice(0, 600),
      sourceUrl: normalized.website,
    });
  }
  return [...byDomain.values()];
}

export async function searchDiscoveryCandidates(
  apiKey: string,
  input: {
    market: string;
    segment: DiscoverySegment;
    productFocus: DiscoveryProductFocus;
    count: number;
  },
): Promise<{ query: string; candidates: DiscoveryCandidate[] }> {
  if (!apiKey.trim()) {
    throw new DiscoveryError(
      "SEARCH_NOT_CONFIGURED",
      "尚未配置 Brave Search API 密钥，无法自动发现公司官网。",
    );
  }

  const query = buildDiscoveryQuery(input.market, input.segment, input.productFocus);
  const url = new URL(BRAVE_SEARCH_ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(Math.min(Math.max(input.count, 1), 20)));
  url.searchParams.set("search_lang", "en");
  url.searchParams.set("safesearch", "moderate");
  const country = MARKET_COUNTRY_CODES[input.market];
  if (country) url.searchParams.set("country", country);

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip",
      "X-Subscription-Token": apiKey,
    },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (response.status === 401 || response.status === 403) {
    throw new DiscoveryError("SEARCH_AUTH_FAILED", "Brave Search API 密钥无效或没有权限。");
  }
  if (response.status === 429) {
    throw new DiscoveryError("SEARCH_RATE_LIMITED", "今日搜索额度已用完，请稍后再试。");
  }
  if (!response.ok) {
    throw new DiscoveryError("SEARCH_FAILED", `搜索服务返回 HTTP ${response.status}。`);
  }

  const payload = await readLimitedJson(response);
  return { query, candidates: parseBraveResults(payload, input.market) };
}

export function parseDiscoveryCandidatesForTest(
  payload: unknown,
  market: string,
): DiscoveryCandidate[] {
  return parseBraveResults(payload, market);
}
