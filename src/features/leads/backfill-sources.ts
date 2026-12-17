import type { Prisma, PrismaClient } from "@prisma/client";

import { detectLeadSource, evidenceFromStoredLead, type LeadSourceCode } from "./source-tag";
import { sourceColumns } from "./stamp-source";

export type BackfillClient = { lead: Pick<PrismaClient["lead"], "findMany" | "updateMany"> };

/** Only leads no one has tagged: still «не определён» and never picked by a manager. */
const UNTAGGED = { source_tag: "unknown", NOT: { source_tag_method: "manual" } } satisfies Prisma.LeadWhereInput;

/**
 * Tags older leads by the same rules an intake uses (Owner, 2026-12-17). It only ever turns «не определён»
 * into a found source: a tag a rule or a manager already set is never touched, and a lead with no traces
 * stays «не определён» for a manager to pick. Safe to run again: the second run finds nothing to change.
 */
export async function backfillLeadSources(db: BackfillClient, options: { write: boolean }) {
  const leads = await db.lead.findMany({
    where: UNTAGGED,
    select: {
      lead_id: true, source: true, external_source: true, notes: true,
      acquisition_touchpoints: {
        orderBy: { captured_at: "asc" }, take: 1,
        select: { utm_source: true, utm_medium: true, utm_campaign: true, gclid: true, gbraid: true, wbraid: true, meta_fbclid: true, landing_page: true },
      },
    },
  });
  const found: Partial<Record<LeadSourceCode, number>> = {};
  let tagged = 0;
  for (const lead of leads) {
    const evidence = evidenceFromStoredLead({ ...lead, touch: lead.acquisition_touchpoints[0] ?? null });
    const tag = detectLeadSource(evidence);
    if (tag.code === "unknown") continue;
    if (options.write) {
      // The same guard again, so a source a manager picks meanwhile is kept.
      const result = await db.lead.updateMany({ where: { lead_id: lead.lead_id, ...UNTAGGED }, data: sourceColumns(tag, evidence, true) });
      if (!result.count) continue;
    }
    tagged += 1;
    found[tag.code] = (found[tag.code] ?? 0) + 1;
  }
  return { checked: leads.length, tagged, stillUnknown: leads.length - tagged, found };
}
