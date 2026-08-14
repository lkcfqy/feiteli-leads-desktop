import type { PageSnapshot } from "./scoring";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_PAGE_BYTES = 256 * 1024;
const MAX_ROBOTS_BYTES = 64 * 1024;
const MAX_PAGES = 4;
const USER_AGENT = "FEITELI-ResearchBot/1.0 (+https://feitelifitness.com)";

export interface ResearchResult {
  canonicalWebsite: string;
  domain: string;
  pages: PageSnapshot[];
  publicEmails: string[];
  publicPhones: string[];
  contactPageUrl: string;
  whatsappUrl: string;
  linkedinUrl: string;
}

export interface ExtractedPublicContacts {
  emails: string[];
  phones: string[];
  whatsappUrl: string;
  linkedinUrl: string;
}

export class ResearchError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ResearchError";
  }
}

export function normalizeWebsite(input: string): { website: string; domain: string } {
  const value = input.trim();
  if (!value) throw new ResearchError("INVALID_WEBSITE", "Website is required.");

  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new ResearchError("INVALID_WEBSITE", "Website URL is invalid.");
  }

  if (!isSafePublicUrl(url)) {
    throw new ResearchError(
      "UNSAFE_WEBSITE",
      "Only public HTTP or HTTPS company websites are allowed.",
    );
  }

  url.hash = "";
  url.username = "";
  url.password = "";
  const domain = url.hostname.toLowerCase().replace(/^www\./, "");
  return { website: url.toString(), domain };
}

function isSafePublicUrl(url: URL): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.port && url.port !== "80" && url.port !== "443") return false;

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".test") ||
    hostname.endsWith(".example") ||
    hostname.endsWith(".invalid")
  ) {
    return false;
  }

  // Company research does not need literal IP targets. Disallowing them also
  // closes the common private-network and metadata-service SSRF paths.
  if (/^[\d.]+$/.test(hostname) || hostname.includes(":")) return false;
  return hostname.includes(".");
}

function sameCompanyHost(a: URL, b: URL): boolean {
  const clean = (host: string) => host.toLowerCase().replace(/^www\./, "");
  return clean(a.hostname) === clean(b.hostname);
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (declaredLength > maxBytes) {
    throw new ResearchError("PAGE_TOO_LARGE", "The public page is too large to inspect safely.");
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("response limit reached");
        throw new ResearchError("PAGE_TOO_LARGE", "The public page is too large to inspect safely.");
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
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

async function fetchPublicPage(input: URL, maxBytes: number): Promise<{ url: URL; text: string }> {
  let current = input;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    if (!isSafePublicUrl(current)) {
      throw new ResearchError("UNSAFE_REDIRECT", "The site redirected to an unsafe address.");
    }
    await assertHostnameResolvesPublic(current.hostname);

    const response = await fetch(current, {
      redirect: "manual",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.2",
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new ResearchError("BAD_REDIRECT", "The site returned an invalid redirect.");
      const next = new URL(location, current);
      if (!sameCompanyHost(input, next)) {
        throw new ResearchError("EXTERNAL_REDIRECT", "The site redirected to a different domain.");
      }
      current = next;
      continue;
    }

    if (!response.ok) {
      throw new ResearchError("FETCH_FAILED", `Website returned HTTP ${response.status}.`);
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      throw new ResearchError("UNSUPPORTED_PAGE", "The URL does not return a public HTML page.");
    }

    return { url: current, text: await readLimitedText(response, maxBytes) };
  }

  throw new ResearchError("TOO_MANY_REDIRECTS", "The site redirected too many times.");
}

async function assertHostnameResolvesPublic(hostname: string): Promise<void> {
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ResearchError("DNS_FAILED", "The company website domain could not be resolved.");
  }
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicIpAddress(address))) {
    throw new ResearchError(
      "UNSAFE_DESTINATION",
      "The company website resolves to a private or reserved network address.",
    );
  }
}

export function isPublicIpAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && [0, 168].includes(b)) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
    if (a === 203 && b === 0) return false;
    return true;
  }
  if (family === 6) {
    const value = address.toLowerCase();
    if (value === "::" || value === "::1") return false;
    if (value.startsWith("fc") || value.startsWith("fd")) return false;
    if (/^fe[89ab]/.test(value) || value.startsWith("ff")) return false;
    if (value.startsWith("2001:db8:")) return false;
    const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
    return mapped ? isPublicIpAddress(mapped) : true;
  }
  return false;
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return named[lower] ?? match;
  });
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|svg|noscript|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|p|div|li|h[1-6]|section|article|tr|footer|header)[^>]*>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120_000);
}

function extractTitle(html: string, fallback: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return decodeEntities(match?.[1]?.replace(/<[^>]+>/g, " ").trim() || fallback).slice(0, 160);
}

function extractCandidateLinks(html: string, base: URL): URL[] {
  const links: Array<{ url: URL; priority: number }> = [];
  const linkPattern = /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(html)) !== null) {
    const rawHref = decodeEntities(match[1]).trim();
    if (!rawHref || rawHref.startsWith("#") || /^(mailto|tel|javascript):/i.test(rawHref)) continue;
    let url: URL;
    try {
      url = new URL(rawHref, base);
    } catch {
      continue;
    }
    if (!sameCompanyHost(base, url) || !isSafePublicUrl(url)) continue;
    url.hash = "";
    const descriptor = `${url.pathname} ${match[2].replace(/<[^>]+>/g, " ")}`.toLowerCase();
    let priority = 0;
    if (/contact|about|company|who-we-are/.test(descriptor)) priority += 5;
    if (/product|strength|free-weight|dumbbell|plate|barbell/.test(descriptor)) priority += 4;
    if (/oem|private-label|custom|brand/.test(descriptor)) priority += 3;
    if (priority > 0) links.push({ url, priority });
  }

  return links
    .sort((a, b) => b.priority - a.priority)
    .filter((item, index, items) => items.findIndex((other) => other.url.href === item.url.href) === index)
    .slice(0, MAX_PAGES - 1)
    .map((item) => item.url);
}

function extractEmails(html: string): string[] {
  const decoded = decodeEntities(html).replace(/\s+\[at\]\s+|\s+\(at\)\s+/gi, "@");
  const found = decoded.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi) ?? [];

  return [...new Set(found.map((email) => email.toLowerCase().replace(/[.,;:]+$/, "")))].filter(
    (email) =>
      !/\.(png|jpe?g|gif|webp|svg|css|js)$/.test(email) &&
      !/^(noreply|no-reply|privacy|legal|abuse|webmaster)@/.test(email) &&
      !/@example\.(com|org|net)$/.test(email),
  );
}

function normalizePhone(value: string): string | null {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Keep the original text when a website contains malformed percent escapes.
  }
  const withoutExtension = decoded
    .replace(/^tel:/i, "")
    .split(/[?;]/, 1)[0]
    .trim();
  const digits = withoutExtension.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 16) return null;
  if (/^0+$/.test(digits)) return null;
  if (/^00/.test(withoutExtension)) return `+${digits.slice(2)}`;
  return withoutExtension.startsWith("+") ? `+${digits}` : digits;
}

function extractPhones(html: string): string[] {
  const decoded = decodeEntities(html);
  const candidates: string[] = [];
  const telPattern = /href\s*=\s*["']tel:([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = telPattern.exec(decoded)) !== null) candidates.push(match[1]);

  const visibleInternational = decoded.match(/(?:\+|00)[1-9][\d\s().-]{6,24}\d/g) ?? [];
  candidates.push(...visibleInternational);

  return [...new Set(candidates.flatMap((value) => {
    const normalized = normalizePhone(value);
    return normalized ? [normalized] : [];
  }))].slice(0, 12);
}

function normalizeExternalContactUrl(raw: string, base: URL): string | null {
  let decoded = decodeEntities(raw.trim());
  try {
    if (/^whatsapp:/i.test(decoded)) return decoded.slice(0, 500);
    if (/^wa\.me\//i.test(decoded) || /^(?:api\.)?whatsapp\.com\//i.test(decoded)) {
      decoded = `https://${decoded}`;
    }
    return new URL(decoded, base).href.slice(0, 500);
  } catch {
    return null;
  }
}

function extractExternalContactUrl(
  html: string,
  base: URL,
  matcher: RegExp,
): string {
  const linkPattern = /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkPattern.exec(html)) !== null) {
    const href = decodeEntities(match[1]);
    if (!matcher.test(href)) continue;
    matcher.lastIndex = 0;
    const normalized = normalizeExternalContactUrl(href, base);
    if (normalized) return normalized;
  }
  return "";
}

export function extractPublicContactsFromHtml(html: string, pageUrl: string): ExtractedPublicContacts {
  const base = new URL(pageUrl);
  return {
    emails: extractEmails(html),
    phones: extractPhones(html),
    whatsappUrl: extractExternalContactUrl(
      html,
      base,
      /(?:wa\.me\/|(?:api\.)?whatsapp\.com\/|whatsapp:)/i,
    ),
    linkedinUrl: extractExternalContactUrl(
      html,
      base,
      /linkedin\.com\/(?:company|in)\//i,
    ),
  };
}

function rankEmail(email: string, domain: string): number {
  const [local, emailDomain = ""] = email.split("@");
  let score = emailDomain.replace(/^www\./, "") === domain ? 20 : 0;
  if (/^(sales|export|international|wholesale|trade|business|info|contact|enquiries)/.test(local)) score += 20;
  if (/support|service/.test(local)) score += 4;
  if (/gmail|outlook|hotmail|yahoo/.test(emailDomain)) score -= 3;
  return score;
}

function parseRobots(text: string): string[] {
  const disallowed: string[] = [];
  let applies = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === "user-agent") applies = value === "*" || value.toLowerCase().includes("feiteli-researchbot");
    if (applies && key === "disallow" && value) disallowed.push(value);
  }
  return disallowed;
}

function isAllowedByRobots(url: URL, disallowed: string[]): boolean {
  return !disallowed.some((path) => path !== "/" && url.pathname.startsWith(path));
}

async function loadRobots(origin: string): Promise<string[]> {
  try {
    const robotsUrl = new URL("/robots.txt", origin);
    const result = await fetchPublicPage(robotsUrl, MAX_ROBOTS_BYTES);
    return parseRobots(result.text);
  } catch {
    return [];
  }
}

export async function researchWebsite(input: string): Promise<ResearchResult> {
  const normalized = normalizeWebsite(input);
  const startUrl = new URL(normalized.website);
  const disallowed = await loadRobots(startUrl.origin);
  if (disallowed.includes("/")) {
    throw new ResearchError("ROBOTS_BLOCKED", "The website does not allow automated public-page research.");
  }

  const home = await fetchPublicPage(startUrl, MAX_PAGE_BYTES);
  const urls = extractCandidateLinks(home.text, home.url).filter((url) =>
    isAllowedByRobots(url, disallowed),
  );
  const extraResults = await Promise.allSettled(urls.map((url) => fetchPublicPage(url, MAX_PAGE_BYTES)));
  const fetched = [
    home,
    ...extraResults.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])),
  ].slice(0, MAX_PAGES);

  const pages: PageSnapshot[] = fetched.map(({ url, text }) => ({
    url: url.href,
    title: extractTitle(text, url.hostname),
    text: htmlToText(text),
  }));
  const contacts = fetched.map((page) =>
    extractPublicContactsFromHtml(page.text, page.url.href),
  );
  const allEmails = contacts.flatMap((contact) => contact.emails);
  const publicEmails = [...new Set(allEmails)].sort(
    (a, b) => rankEmail(b, normalized.domain) - rankEmail(a, normalized.domain),
  );
  const publicPhones = [...new Set(contacts.flatMap((contact) => contact.phones))];
  const contactPage = fetched.find((page) => /contact|get-in-touch|enquir/i.test(page.url.pathname));

  return {
    canonicalWebsite: home.url.href,
    domain: normalized.domain,
    pages,
    publicEmails: publicEmails.slice(0, 12),
    publicPhones: publicPhones.slice(0, 12),
    contactPageUrl: contactPage?.url.href ?? "",
    whatsappUrl: contacts.find((contact) => contact.whatsappUrl)?.whatsappUrl ?? "",
    linkedinUrl: contacts.find((contact) => contact.linkedinUrl)?.linkedinUrl ?? "",
  };
}
