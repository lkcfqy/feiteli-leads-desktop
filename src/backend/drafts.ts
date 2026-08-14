import type { DraftKind, Lead } from "../shared/types";

export interface SenderProfile {
  companyName: string;
  website: string;
  name: string;
  title: string;
  email: string;
  whatsapp: string;
}

export interface DraftCopy {
  subject: string;
  body: string;
}

const TYPE_LABELS: Record<string, string> = {
  "importer-distributor": "distribution range",
  "private-label-brand": "private-label range",
  "commercial-project-supplier": "commercial gym projects",
  "fitness-equipment-retailer": "strength equipment range",
  "gym-operator": "free-weight floor",
  unclassified: "fitness equipment range",
};

function contactGreeting(lead: Lead): string {
  if (lead.contactName.trim()) {
    return `Hi ${lead.contactName.trim().split(/\s+/)[0]},`;
  }
  return `Hi ${lead.companyName} team,`;
}

function productPhrase(lead: Lead): string {
  const items = lead.productMatches.slice(0, 3);
  if (items.length === 0) return "commercial dumbbells, plates and free-weight packages";
  if (items.length === 1) return items[0].toLowerCase();
  return `${items.slice(0, -1).join(", ").toLowerCase()} and ${items.at(-1)?.toLowerCase()}`;
}

function relevanceLine(lead: Lead): string {
  const type = TYPE_LABELS[lead.companyType] ?? TYPE_LABELS.unclassified;
  const product = productPhrase(lead);
  return `I reviewed ${lead.companyName}'s ${type} and noticed a strong fit around ${product}.`;
}

function signature(sender: SenderProfile): string {
  return [
    "Best regards,",
    sender.name,
    sender.title,
    sender.companyName,
    `WhatsApp: ${sender.whatsapp}`,
    `Email: ${sender.email}`,
    sender.website.replace(/^https?:\/\//, ""),
  ].join("\n");
}

function initialDraft(lead: Lead, sender: SenderProfile): DraftCopy {
  const product = productPhrase(lead);
  const privateLabelLine =
    lead.companyType === "private-label-brand" ||
    lead.signals.some((signal) => signal.code === "private_label")
      ? "We can configure logo, finish, weight markings and export packing to an agreed specification."
      : "We support focused product selection, finish options, weight markings and export packing for the target market.";

  return {
    subject:
      lead.companyType === "private-label-brand"
        ? `Private-label free weights for ${lead.companyName}`
        : `${lead.companyName} × FEITELI — focused free-weight range`,
    body: [
      contactGreeting(lead),
      "",
      relevanceLine(lead),
      "",
      `FEITELI supplies ${product} for distributors, commercial projects and brand programmes. ${privateLabelLine}`,
      "",
      "Would it be useful if I send a concise catalogue and an indicative quotation based on your target weight range and quantity?",
      "",
      signature(sender),
    ].join("\n"),
  };
}

function followUpOne(lead: Lead, sender: SenderProfile): DraftCopy {
  return {
    subject: `Re: ${lead.companyName} × FEITELI — focused free-weight range`,
    body: [
      contactGreeting(lead),
      "",
      `Just following up on the ${productPhrase(lead)} range I mentioned.` ,
      "",
      "If this category is relevant, reply with either your preferred weight range or an estimated quantity. I can then send only the closest options and a useful quotation.",
      "",
      signature(sender),
    ].join("\n"),
  };
}

function followUpTwo(lead: Lead, sender: SenderProfile): DraftCopy {
  return {
    subject: `Should I close this for now, ${lead.companyName}?`,
    body: [
      contactGreeting(lead),
      "",
      "I do not want to crowd your inbox, so this will be my last note for now.",
      "",
      `If ${productPhrase(lead)} is on your buying plan, reply with “catalogue” and I will send a focused selection. If timing is later, a target month is enough and I will follow up then.`,
      "",
      signature(sender),
    ].join("\n"),
  };
}

export function buildDraft(
  lead: Lead,
  kind: DraftKind,
  sender: SenderProfile,
): DraftCopy {
  if (kind === "followup_1") return followUpOne(lead, sender);
  if (kind === "followup_2") return followUpTwo(lead, sender);
  return initialDraft(lead, sender);
}
