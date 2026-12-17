import type { Prisma, PrismaClient } from "@prisma/client";

import { splitAddress, type AddressParts } from "../crm-shell/address-suggest";

type Row = Record<string, unknown>;

const FIELDS: Array<[keyof AddressParts, string]> = [
  ["street", "Street"],
  ["unit", "Unit"],
  ["city", "City"],
  ["state", "State"],
  ["zip", "Zip"],
];

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * One record (a project, a client or a client's address) gets its empty Street / Apt / City / State / ZIP
 * from its one-line address. A field someone already filled is never changed, and the line itself stays as it was
 * (Owner, 2026-12-17: «старые проекты разложить по полям, ничего не потеряв»). Returns true when a field was filled.
 */
export function fillAddressParts(record: Row, prefix: "address" | "" = "address"): boolean {
  const line = text(record.address);
  if (!line) return false;
  const parts = splitAddress(line);
  // A line we cannot read beyond its street (no city, state or ZIP) is left for a person.
  if (!parts.city && !parts.state && !parts.zip) return false;
  let changed = false;
  for (const [part, suffix] of FIELDS) {
    const key = prefix ? `${prefix}${suffix}` : part;
    if (text(record[key]) || !parts[part]) continue;
    record[key] = parts[part];
    changed = true;
  }
  return changed;
}

/** Fills the fields across the CRM's projects, archived projects, clients and the clients' saved addresses. */
export function fillWorkspaceAddressParts(payload: Row) {
  const counts = { orders: 0, clients: 0, clientAddresses: 0 };
  const list = (value: unknown) => (Array.isArray(value) ? (value.filter((item) => item && typeof item === "object") as Row[]) : []);
  for (const order of [...list(payload.orders), ...list(payload.archivedOrders)]) {
    if (fillAddressParts(order)) counts.orders += 1;
  }
  for (const client of list(payload.clients)) {
    if (fillAddressParts(client)) counts.clients += 1;
    for (const address of list(client.addresses)) {
      if (fillAddressParts(address, "")) counts.clientAddresses += 1;
    }
  }
  return { ...counts, changed: counts.orders + counts.clients + counts.clientAddresses };
}

export type AddressBackfillClient = { legacyWorkspace: Pick<PrismaClient["legacyWorkspace"], "findUnique" | "updateMany"> };

/**
 * Runs on deploy, after the backup. Safe to run again: the second run finds nothing to fill.
 * Written with the workspace revision check, so a save made meanwhile is never overwritten.
 */
export async function backfillAddressParts(db: AddressBackfillClient, options: { write: boolean; workspaceId?: string }) {
  const workspaceId = options.workspaceId ?? "primary";
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await db.legacyWorkspace.findUnique({ where: { workspace_id: workspaceId }, select: { payload: true, revision: true } });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return { orders: 0, clients: 0, clientAddresses: 0, changed: 0 };
    const payload = structuredClone(raw) as Row;
    const result = fillWorkspaceAddressParts(payload);
    if (!result.changed || !options.write) return result;
    const updated = await db.legacyWorkspace.updateMany({
      where: { workspace_id: workspaceId, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return result;
  }
  throw new Error("the CRM was being saved; the address fields will be filled on the next deploy");
}
