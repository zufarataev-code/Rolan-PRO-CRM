/**
 * Dry run by default. Prints how existing leads would be tagged.
 * Pass --write to update the database this process is connected to.
 * Do not point it at production.
 */
import { PrismaClient } from "@prisma/client";

import { detectLeadSource } from "../src/features/leads/source-tag";
import { sourceColumns } from "../src/features/leads/stamp-source";

const write = process.argv.includes("--write");
const prisma = new PrismaClient();

async function main() {
  const leads = await prisma.lead.findMany({
    select: {
      lead_id: true,
      source: true,
      external_source: true,
      notes: true,
      acquisition_touchpoints: { orderBy: { captured_at: "asc" }, take: 1 },
    },
  });
  let changed = 0;
  for (const lead of leads) {
    const touch = lead.acquisition_touchpoints[0];
    const tag = detectLeadSource({
      channel: lead.external_source || lead.source,
      utmSource: touch?.utm_source,
      utmMedium: touch?.utm_medium,
      utmCampaign: touch?.utm_campaign,
      gclid: touch?.gclid,
      gbraid: touch?.gbraid,
      wbraid: touch?.wbraid,
      fbclid: touch?.meta_fbclid,
      referrer: touch?.landing_page,
      message: lead.notes,
    });
    if (tag.code === "unknown" && !touch) continue;
    changed += 1;
    console.log(`${write ? "write" : "dry-run"} ${lead.lead_id} ${tag.code}${tag.detail ? ":" + tag.detail : ""}`);
    if (write) {
      await prisma.lead.update({ where: { lead_id: lead.lead_id }, data: sourceColumns(tag, {
        channel: lead.external_source || lead.source,
        utmSource: touch?.utm_source,
        utmMedium: touch?.utm_medium,
        gclid: touch?.gclid,
        fbclid: touch?.meta_fbclid,
      }) });
    }
  }
  console.log(`${write ? "updated" : "would tag"} ${changed} of ${leads.length}`);
}

main().finally(() => prisma.$disconnect());
