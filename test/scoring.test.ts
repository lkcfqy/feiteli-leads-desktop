import { describe, expect, it } from "vitest";
import { buildDraft } from "../src/backend/drafts";
import { isPublicIpAddress, normalizeWebsite } from "../src/backend/research";
import { scorePages } from "../src/backend/scoring";
import type { Lead } from "../src/shared/types";

describe("ICP scoring", () => {
  it("prioritises a distributor with a commercial free-weight range", () => {
    const result = scorePages([
      {
        url: "https://buyer.example/about",
        title: "About",
        text: "We are a fitness equipment distributor with a nationwide dealer network and warehouse.",
      },
      {
        url: "https://buyer.example/products",
        title: "Products",
        text: "Commercial gym dumbbells, weight plates, Olympic bars, kettlebells and adjustable benches.",
      },
    ]);

    expect(result.tier).toBe("high");
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(result.companyType).toBe("importer-distributor");
    expect(result.productMatches).toContain("Dumbbells");
    expect(result.productMatches).toContain("Weight Plates");
  });

  it("deprioritises single gyms and cardio-only sites", () => {
    const result = scorePages([
      {
        url: "https://club.example",
        title: "Club",
        text: "Join our gym. View our class timetable, gym membership and cardio treadmill studio.",
      },
    ]);

    expect(result.tier).toBe("low");
    expect(result.score).toBe(0);
    expect(result.signals.map((signal) => signal.code)).toEqual(
      expect.arrayContaining(["single_gym", "cardio_only"]),
    );
  });
});

describe("outreach drafts", () => {
  it("uses verified positioning and a low-friction CTA", () => {
    const lead: Lead = {
      id: "lead-1",
      companyName: "Northstar Distribution",
      website: "https://northstar.example",
      domain: "northstar.example",
      country: "United Kingdom",
      market: "",
      companyType: "importer-distributor",
      contactName: "Maria Santos",
      contactRole: "Purchasing Manager",
      contactEmail: "sales@northstar.example",
      contactPhone: "",
      contactWhatsapp: "",
      contactPageUrl: "",
      linkedinUrl: "",
      publicEmails: ["sales@northstar.example"],
      publicPhones: [],
      status: "qualified",
      score: 85,
      tier: "high",
      productMatches: ["Dumbbells", "Weight Plates", "Olympic Bars"],
      signals: [],
      evidence: [],
      notes: "",
      source: "test",
      discoveryRunId: null,
      researchStatus: "complete",
      researchError: "",
      lastResearchedAt: null,
      lastContactedAt: null,
      nextFollowUpAt: null,
      createdAt: "2026-07-31 00:00:00",
      updatedAt: "2026-07-31 00:00:00",
    };
    const copy = buildDraft(lead, "initial", {
      companyName: "DEZHOU FEITELI FITNESS EQUIPMENT CO., LTD",
      website: "https://feitelifitness.com",
      name: "Lucy FU",
      title: "General Manager",
      email: "lucyfu451@gmail.com",
      whatsapp: "+86 198 1974 1283",
    });

    expect(copy.body).toContain("Hi Maria,");
    expect(copy.body).toContain("indicative quotation");
    expect(copy.body).toContain("Lucy FU");
    expect(copy.body).not.toContain("best price");
  });
});

describe("website safety", () => {
  it("normalises public company domains", () => {
    expect(normalizeWebsite("www.company.com/products")).toEqual({
      website: "https://www.company.com/products",
      domain: "company.com",
    });
  });

  it("rejects local and literal IP targets", () => {
    expect(() => normalizeWebsite("http://localhost:8787")).toThrow();
    expect(() => normalizeWebsite("http://169.254.169.254/latest/meta-data")).toThrow();
  });

  it("blocks private DNS destinations before website fetches", () => {
    expect(isPublicIpAddress("127.0.0.1")).toBe(false);
    expect(isPublicIpAddress("10.20.30.40")).toBe(false);
    expect(isPublicIpAddress("192.168.1.5")).toBe(false);
    expect(isPublicIpAddress("::1")).toBe(false);
    expect(isPublicIpAddress("fd00::1")).toBe(false);
    expect(isPublicIpAddress("8.8.8.8")).toBe(true);
    expect(isPublicIpAddress("2606:4700:4700::1111")).toBe(true);
  });
});
