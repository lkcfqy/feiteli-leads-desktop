import type { LeadTier, ResearchEvidence, ScoreSignal } from "../shared/types";

export interface PageSnapshot {
  url: string;
  title: string;
  text: string;
}

export interface ScoreResult {
  score: number;
  tier: LeadTier;
  companyType: string;
  signals: ScoreSignal[];
  productMatches: string[];
  evidence: ResearchEvidence[];
}

type SignalRule = {
  code: string;
  label: string;
  points: number;
  terms: string[];
  mode?: "any" | "all";
};

const SIGNAL_RULES: SignalRule[] = [
  {
    code: "trade_channel",
    label: "进口商 / 经销渠道",
    points: 25,
    terms: [
      "fitness equipment distributor",
      "gym equipment distributor",
      "fitness distributor",
      "wholesale fitness",
      "wholesaler",
      "importer",
      "dealer network",
      "reseller",
      "distribution partner",
    ],
  },
  {
    code: "core_free_weights",
    label: "主营哑铃与杠铃片",
    points: 30,
    terms: [
      "dumbbell",
      "dumbbells",
      "weight plate",
      "weight plates",
      "barbell plate",
      "bumper plate",
      "urethane dumbbell",
      "rubber dumbbell",
      "olympic plate",
      "free weight",
      "free-weight",
    ],
  },
  {
    code: "commercial_projects",
    label: "商业健身房项目能力",
    points: 20,
    terms: [
      "commercial gym",
      "gym project",
      "fitness facility",
      "turnkey gym",
      "gym design",
      "facility design",
      "equipment installation",
      "hotel gym",
      "school gym",
      "leisure centre",
    ],
  },
  {
    code: "private_label",
    label: "自有品牌 / OEM需求",
    points: 15,
    terms: [
      "private label",
      "own brand",
      "custom logo",
      "custom branding",
      "oem",
      "bespoke branding",
      "white label",
      "branded equipment",
    ],
  },
  {
    code: "adjacent_strength",
    label: "自由力量配套完整",
    points: 10,
    terms: [
      "olympic bar",
      "barbell",
      "kettlebell",
      "dumbbell rack",
      "weight bench",
      "adjustable bench",
      "flat bench",
      "power rack",
      "squat rack",
      "strength equipment",
    ],
  },
  {
    code: "business_scale",
    label: "具备B2B采购规模信号",
    points: 10,
    terms: [
      "b2b",
      "warehouse",
      "showroom",
      "container",
      "international markets",
      "nationwide delivery",
      "dealer portal",
      "trade account",
      "trade sales",
      "commercial sales",
    ],
  },
  {
    code: "direct_manufacturer",
    label: "疑似同行制造商",
    points: -35,
    terms: [
      "fitness equipment manufacturer",
      "gym equipment manufacturer",
      "our manufacturing facility",
      "our factory",
    ],
  },
  {
    code: "single_gym",
    label: "疑似单体健身房",
    points: -20,
    terms: [
      "class timetable",
      "class schedule",
      "gym membership",
      "personal training session",
      "book a class",
      "join our gym",
    ],
  },
  {
    code: "used_equipment",
    label: "主营二手 / 翻新设备",
    points: -30,
    terms: [
      "used gym equipment",
      "pre-owned gym equipment",
      "refurbished gym equipment",
      "second hand fitness equipment",
    ],
  },
];

const PRODUCT_RULES: Array<{ label: string; terms: string[] }> = [
  {
    label: "Dumbbells",
    terms: ["dumbbell", "dumbbells", "hex dumbbell", "urethane dumbbell"],
  },
  {
    label: "Weight Plates",
    terms: ["weight plate", "weight plates", "bumper plate", "barbell plate"],
  },
  {
    label: "Fixed Barbells",
    terms: ["fixed barbell", "fixed barbells", "barbell set", "curl barbell"],
  },
  {
    label: "Kettlebells",
    terms: ["kettlebell", "kettlebells"],
  },
  {
    label: "Benches & Storage",
    terms: ["weight bench", "adjustable bench", "dumbbell rack", "storage rack"],
  },
  {
    label: "Olympic Bars",
    terms: ["olympic bar", "olympic bars", "weightlifting bar", "powerlifting bar"],
  },
];

function includesTerm(text: string, term: string): boolean {
  return text.includes(term);
}

function findFirstTerm(text: string, terms: string[]): string | undefined {
  return terms.find((term) => includesTerm(text, term));
}

function sentenceAround(text: string, term: string): string {
  const index = text.indexOf(term);
  if (index < 0) return term;
  const start = Math.max(0, index - 90);
  const end = Math.min(text.length, index + term.length + 120);
  const raw = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${raw}${end < text.length ? "…" : ""}`;
}

function tierFor(score: number): LeadTier {
  if (score >= 70) return "high";
  if (score >= 50) return "medium";
  return "low";
}

function inferCompanyType(codes: Set<string>): string {
  if (codes.has("direct_manufacturer")) return "competitor-manufacturer";
  if (codes.has("trade_channel")) return "importer-distributor";
  if (codes.has("private_label")) return "private-label-brand";
  if (codes.has("commercial_projects")) return "commercial-project-supplier";
  if (codes.has("single_gym")) return "gym-operator";
  if (codes.has("core_free_weights")) return "fitness-equipment-retailer";
  return "unclassified";
}

export function scorePages(pages: PageSnapshot[]): ScoreResult {
  const normalizedPages = pages.map((page) => ({
    ...page,
    normalizedText: page.text.toLowerCase(),
  }));
  const allText = normalizedPages.map((page) => page.normalizedText).join(" ");
  const signals: ScoreSignal[] = [];
  const evidence: ResearchEvidence[] = [];
  const matchedCodes = new Set<string>();

  let score = 10;

  for (const rule of SIGNAL_RULES) {
    const matchedTerm = findFirstTerm(allText, rule.terms);
    if (!matchedTerm) continue;

    const page = normalizedPages.find((candidate) =>
      candidate.normalizedText.includes(matchedTerm),
    );
    if (!page) continue;

    score += rule.points;
    matchedCodes.add(rule.code);
    const quote = sentenceAround(page.normalizedText, matchedTerm);
    signals.push({
      code: rule.code,
      label: rule.label,
      points: rule.points,
      evidence: quote,
    });
    evidence.push({ url: page.url, title: page.title, quote });
  }

  const hasCardio = /cardio|treadmill|elliptical|exercise bike/.test(allText);
  const hasStrength = /dumbbell|weight plate|barbell|kettlebell|free weight/.test(allText);
  if (hasCardio && !hasStrength) {
    score -= 25;
    matchedCodes.add("cardio_only");
    signals.push({
      code: "cardio_only",
      label: "以有氧设备为主",
      points: -25,
      evidence: "页面出现有氧设备词，但未发现自由力量产品。",
    });
  }

  score = Math.max(0, Math.min(100, score));

  const productMatches = PRODUCT_RULES.filter((rule) =>
    rule.terms.some((term) => includesTerm(allText, term)),
  ).map((rule) => rule.label);

  if (hasStrength && productMatches.length === 0) {
    productMatches.push("Mixed Free-Weight Package");
  }

  return {
    score,
    tier: tierFor(score),
    companyType: inferCompanyType(matchedCodes),
    signals,
    productMatches,
    evidence: evidence.slice(0, 8),
  };
}
