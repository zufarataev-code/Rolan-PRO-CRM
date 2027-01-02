import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";
import type { Proposal, ProposalItem } from "@prisma/client";
import { proposalRecipientName, proposalJobAddress } from "./recipient";
import { choiceLabelOfFields } from "./choice-groups";
import { proposalSizesHidden, textWithoutSizes, lineSqft } from "./hide-sizes";
import { warrantyLine, proposalWarranty } from "./warranty";
import { publicValidThrough, type ClientPromoOffer } from "./promo-offer";

type Snapshot = Proposal & {
  proposal_items: ProposalItem[];
  client: { name: string | null; service_address: string | null };
  deposit: { amount: unknown } | null;
};
const date = (value: Date | string) => new Date(value).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium" });

// The archive is the original offer. Changing a selection or the project later never rebuilds it.
export function sentOfferLines(p: Snapshot, offer: ClientPromoOffer | null) {
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: p.currency || "USD" });
  const money = (n: unknown) => usd.format(Number(n || 0));
  const lines: { text: string; heading: boolean }[] = [];
  const hide = proposalSizesHidden(p);
  const add = (text?: string | null, heading = false) => {
    if (text?.trim()) lines.push({ text: hide ? textWithoutSizes(text) : text, heading });
  };
  add([p.title, p.variant_label].filter(Boolean).join("  /  "), true);
  add(proposalRecipientName(p));
  add(proposalJobAddress(p));
  const valid = publicValidThrough(p);
  add([p.sent_at && "Issued " + date(p.sent_at), valid && "Valid through " + date(valid)].filter(Boolean).join("   •   "));
  add(offer?.film);
  add(offer?.includes);
  const items = p.proposal_items || [];
  if (items.some(item => !item.client_selected)) add("Only selected items are included in the total. Alternatives are shown for comparison.");
  for (const [index, item] of items.entries()) {
    const title = [choiceLabelOfFields(item.dynamic_fields) || item.room_name, item.zone_name, item.title_en || item.title_ru].filter(Boolean).join(" / ");
    add(`${index+1}. ${title}    ${money(item.line_price)}${item.client_selected ? "" : "   (not selected)"}`, true);
    const area = lineSqft(item);
    add([item.tier, !hide && Number(item.quantity) > 0 && `${Number(item.quantity)} ${item.unit_label || "pcs"}`,
      area > 0 && `${area.toFixed(2)} sq ft`].filter(Boolean).join("   •   "));
    add(item.description_en || item.description_ru);
  }
  const total = offer?.total ?? Number(p.selected_total_amount || 0);
  if (offer?.active) {
    add(`Regular price  ${money(offer.base_total)}    /    ${offer.discount_label || "Discount"}  −${money(offer.discount)}`);
    if (offer.area_discount) add(`Volume discount up to ${offer.area_discount.percent}% for ${offer.area_discount.full_sqft} sq ft. Reducing the selected area reduces the discount.`);
    if (offer.ends_at) add("Offer ends " + date(offer.ends_at));
  }
  add("Selected total    " + money(total), true);
  if (Number(p.tax_amount) && Math.abs(Number(p.total_with_tax) - total - Number(p.tax_amount)) < 0.01)
    add("Tax  " + money(p.tax_amount) + "     Total with tax  " + money(p.total_with_tax));
  if (p.deposit && Number(p.deposit.amount) > 0) add("Deposit    " + money(p.deposit.amount));
  add(warrantyLine(proposalWarranty(p))?.en);
  return lines;
}

export async function renderSentProposalPdf(p: Snapshot, offer: ClientPromoOffer | null) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = async (style: string) => pdf.embedFont(await readFile(join(process.cwd(), "public/fonts/brand", "WixMadeforDisplay-" + style + ".ttf")), { subset: true });
  const [regular, bold] = await Promise.all([font("Regular"),font("Bold")]);
  const green = rgb(0.01, 0.32, 0.30), ink = rgb(0.07, 0.18, 0.2);
  const sheet = () => {
    const page = pdf.addPage([612,792]);
    page.drawText("Rolan PRO    /    Proposal", { x:40, y:740, size:18, font:bold, color:green });
    page.drawText(String(p.proposal_code || ""), { x:40, y:26, size:10, font:bold, color:green });
    page.drawText(String(pdf.getPageCount()), { x:548, y:26, size:10, font:regular, color:ink });
    page.drawLine({start:{x:40,y:723},end:{x:572,y:723},color:green,thickness:1});
    return page;
  };
  let page = sheet(), y = 696;
  for (const line of sentOfferLines(p, offer)) {
    const face = line.heading ? bold : regular, size = line.heading ? 12 : 10.5;
    if (line.heading) y -= 7;
    if (line.heading && y < 92) { page = sheet(); y = 696; }
    const put = (text: string) => {
      if (y < 54) { page = sheet(); y = 696; }
      page.drawText(text, { x:40, y, size, font:face, color:line.heading ? green : ink });
      y -= 16;
    };
    let buffer = "";
    for (const word of line.text.trim().split(/\s+/)) {
      const next = buffer ? buffer + " " + word : word;
      if (face.widthOfTextAtSize(next, size) <= 530) { buffer = next; continue; }
      if (buffer) put(buffer);
      buffer = "";
      for (const char of word) {
        if (face.widthOfTextAtSize(buffer + char, size) > 530) { put(buffer); buffer = ""; }
        buffer += char;
      }
    }
    if (buffer) put(buffer);
    y -= 3;
  }
  return pdf.save();
}
