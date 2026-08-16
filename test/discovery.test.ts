import { describe, expect, it } from "vitest";
import {
  buildDiscoveryQuery,
  buildFreeSearchPlan,
  parseManualDiscoveryCandidates,
  parseDiscoveryCandidatesForTest,
} from "../src/backend/discovery";
import { extractPublicContactsFromHtml } from "../src/backend/research";

describe("daily buyer discovery", () => {
  it("builds a FEITELI-specific buyer query", () => {
    const query = buildDiscoveryQuery(
      "United Kingdom",
      "importer-distributor",
      "dumbbells-plates",
    );

    expect(query).toContain("fitness equipment distributor");
    expect(query).toContain("commercial dumbbells");
    expect(query).toContain("weight plates");
    expect(query).toContain('"United Kingdom"');
    expect(query).toContain("-manufacturer");
  });

  it("keeps one company website per domain and excludes directories", () => {
    const candidates = parseDiscoveryCandidatesForTest(
      {
        web: {
          results: [
            {
              title: "Atlas Fitness Distribution | Commercial Free Weights",
              url: "https://www.atlasfitness.co.uk/dumbbells",
              description: "Distributor of commercial dumbbells and plates.",
            },
            {
              title: "Atlas duplicate",
              url: "https://atlasfitness.co.uk/contact",
              description: "Contact Atlas.",
            },
            {
              title: "Marketplace result",
              url: "https://www.alibaba.com/showroom/dumbbell.html",
              description: "Suppliers.",
            },
          ],
        },
      },
      "United Kingdom",
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      domain: "atlasfitness.co.uk",
      country: "United Kingdom",
    });
  });

  it("builds three zero-cost browser searches for the selected market", () => {
    const plan = buildFreeSearchPlan({
      market: "United Kingdom",
      segment: "importer-distributor",
      productFocus: "dumbbells-plates",
      engine: "google",
    });

    expect(plan.queries).toHaveLength(3);
    expect(plan.queries.every((item) => item.url.startsWith("https://www.google.com/search?"))).toBe(true);
    expect(new URL(plan.queries[0].url).searchParams.get("q")).toContain("fitness equipment distributor");
    expect(new URL(plan.queries[0].url).searchParams.get("q")).toContain("United Kingdom");
  });

  it("parses pasted company websites, keeps names, and removes unsafe search pages", () => {
    const parsed = parseManualDiscoveryCandidates(
      [
        "Atlas Fitness | https://www.atlasfitness.co.uk/products",
        "https://atlasfitness.co.uk/contact",
        "https://www.linkedin.com/company/atlas-fitness",
        "not a website",
      ].join("\n"),
      "United Kingdom",
    );

    expect(parsed.candidates).toHaveLength(1);
    expect(parsed.candidates[0]).toMatchObject({
      companyName: "Atlas Fitness",
      domain: "atlasfitness.co.uk",
      country: "United Kingdom",
    });
    expect(parsed.rejectedCount).toBe(3);
  });
});

describe("public contact extraction", () => {
  it("extracts only explicitly published contact channels", () => {
    const contacts = extractPublicContactsFromHtml(
      `
        <a href="mailto:sales@buyer.example">Email sales</a>
        <a href="tel:+44 20 7123 4567">Call</a>
        <a href="https://wa.me/442071234567">WhatsApp</a>
        <a href="https://www.linkedin.com/company/buyer-fitness/">LinkedIn</a>
      `,
      "https://buyer.example/contact",
    );

    expect(contacts.emails).toContain("sales@buyer.example");
    expect(contacts.phones).toContain("+442071234567");
    expect(contacts.whatsappUrl).toBe("https://wa.me/442071234567");
    expect(contacts.linkedinUrl).toContain("linkedin.com/company/buyer-fitness");
  });
});
