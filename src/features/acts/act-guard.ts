// Owner, 2026-12-20: «никто не может подписать акт, кроме клиента». Every CRM save
// (owner, manager or field, and in «Режим наладки» too) goes through this guard:
//  - the act signature, its date and the move to «Акт подписан» or later are written
//    only by the client's own link (client-act-core.ts), never by a browser save;
//  - an act signed earlier stays exactly as the server has it;
//  - a historical project (one card for completed / imported work, Owner 2026-11-05)
//    keeps its own close: it was signed and paid before the CRM.

import { legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";

import { POST_ACT_STATUSES } from "./client-act-core";

type Row = Record<string, any>;

const HISTORY_MARKERS = ["quickEntry", "quickEntryDraft", "quickProjectImportedCompleted", "historyMode", "_imported"];

/** A project entered after the fact: the server copy already says so. */
function historicalProject(order: Row) {
  return HISTORY_MARKERS.some(key => order?.[key] === true);
}

function records(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

export type ActGuardRefusal = { id: string; number: string; status: string };

/**
 * Applied to the payload about to be stored. Returns the projects whose move to
 * «Акт подписан» or later was refused (their status is put back).
 */
export function protectClientActSignature(current: Row, next: Row): ActGuardRefusal[] {
  const previous = new Map(legacyProjectsIncludingArchive(current).map(order => [String(order.id ?? ""), order as Row]));
  const refused: ActGuardRefusal[] = [];
  for (const list of [records(next.orders), records(next.archivedOrders)]) {
    for (const order of list) {
      delete order.actSignatureAttempt;
      const prev = previous.get(String(order.id ?? ""));
      if (!prev) {
        // A new project (an import of completed work keeps its own dates); a signature
        // never arrives with a browser-made project.
        delete order.actSignature;
        continue;
      }
      if (prev.actSignature) order.actSignature = structuredClone(prev.actSignature);
      else delete order.actSignature;
      if (historicalProject(prev)) continue;
      if (prev.actSignedAt) order.actSignedAt = prev.actSignedAt;
      else delete order.actSignedAt;
      const status = String(order.status || "");
      if (POST_ACT_STATUSES.has(status) && !POST_ACT_STATUSES.has(String(prev.status || "")) && !prev.actSignature) {
        order.status = prev.status;
        // The browser's own history records of that move go too (the server keeps its own).
        const known = new Set(records(prev.timeline).map(event => `${event.key}|${event.at}`));
        if (Array.isArray(order.timeline)) {
          order.timeline = order.timeline.filter((event: unknown) => !(event && typeof event === "object"
            && [status, "act_signature", "act_signed"].includes(String((event as Row).key || ""))
            && !known.has(`${(event as Row).key}|${(event as Row).at}`)));
        }
        refused.push({ id: String(order.id ?? ""), number: String(order.number ?? ""), status });
      }
    }
  }
  return refused;
}
