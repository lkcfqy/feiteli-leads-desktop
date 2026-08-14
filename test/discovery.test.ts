import { describe, expect, it } from "vitest";
import {
  buildDiscoveryQuery,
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
