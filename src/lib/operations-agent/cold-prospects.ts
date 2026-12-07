import { Prisma } from "@prisma/client";

import {
  applyColdImportRows,
  coldProspectSummary,
  type ColdProspect,
} from "@/features/legacy-crm/cold-import";
import { prisma } from "@/lib/db";

/**
 * «Холодные звонки → База» lives in the shared CRM workspace (`db.coldProspects`).
 * The gateway reads it and adds companies with the same rule as the browser's
 * CSV upload. A write bumps the workspace revision, so an open browser merges
 * the new companies on its next save instead of overwriting them.
 */

const WORKSPACE_ID = "primary";
const MAX_ROWS = 500;
const MAX_ATTEMPTS = 4;

/** null = every company (owner or the CRM service actor); otherwise the legacy ids of a manager. */
export type ColdScope = string[] | null;

function prospectsOf(payload: unknown): ColdProspect[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const list = (payload as Record<string, unknown>).coldProspects;
  return Array.isArray(list)
    ? (list.filter((p) => p && typeof p === "object" && !Array.isArray(p)) as ColdProspect[])
    : [];
}

function visibleTo(scope: ColdScope) {
  return (p: ColdProspect) =>
    scope === null || !p.assignedTo || scope.includes(String(p.assignedTo));
}

function text(value: unknown, max = 160) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function listColdProspects(args: Record<string, unknown>, scope: ColdScope) {
  const workspace = await prisma.legacyWorkspace.findUnique({
    where: { workspace_id: WORKSPACE_ID },
    select: { payload: true },
  });
  if (!workspace) return { total: 0, items: [] as ReturnType<typeof coldProspectSummary>[] };

  const query = text(args.query).toLowerCase();
  const status = text(args.status, 40);
  const city = text(args.city).toLowerCase();
  const tag = text(args.tag, 80).toLowerCase();
  const since = text(args.added_since, 40);
  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);
  const offset = Math.max(Number(args.offset) || 0, 0);

  let rows = prospectsOf(workspace.payload).filter(visibleTo(scope));
  if (query) {
    rows = rows.filter((p) =>
      [p.companyName, p.contactName, p.phone, p.email, p.website, p.city, p.businessType, p.notes].some((v) =>
        String(v || "").toLowerCase().includes(query),
      ),
    );
  }
  if (status) rows = rows.filter((p) => (p.status || "new") === status);
  if (city) rows = rows.filter((p) => String(p.city || "").toLowerCase().includes(city));
  if (tag) {
    rows = rows.filter(
      (p) => String(p.tagLabel || "").toLowerCase() === tag || String(p.tagId || "").toLowerCase() === tag,
    );
  }
  if (since) rows = rows.filter((p) => String(p.createdAt || "") >= since);

  rows.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  return { total: rows.length, items: rows.slice(offset, offset + limit).map(coldProspectSummary) };
}

export type UpsertColdResult =
  | { ok: true; added: number; updated: number; skipped: number; problems: string[]; added_ids: string[]; updated_ids: string[]; revision: number }
  | { ok: false; code: string; message: string };

export async function upsertColdProspects(
  args: Record<string, unknown>,
  input: { actorUserId: string; scope: ColdScope; source: string },
): Promise<UpsertColdResult> {
  const raw = Array.isArray(args.companies) ? args.companies : null;
  if (!raw || raw.length === 0) return { ok: false, code: "invalid_payload", message: "companies must be a non-empty array." };
  if (raw.length > MAX_ROWS) return { ok: false, code: "invalid_payload", message: `No more than ${MAX_ROWS} companies per call.` };
  const rows = raw.filter((row) => row && typeof row === "object" && !Array.isArray(row)) as Array<Record<string, unknown>>;
  if (rows.length !== raw.length) return { ok: false, code: "invalid_payload", message: "Each company must be an object." };

  // A manager adds companies for everyone (unassigned) or for themselves only.
  const requested = text(args.assigned_to, 80);
  const assignedTo = !requested ? null : input.scope === null || input.scope.includes(requested) ? requested : null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({
      where: { workspace_id: WORKSPACE_ID },
      select: { payload: true, revision: true },
    });
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };

    const payload = structuredClone(workspace.payload) as Record<string, unknown>;
    if (!Array.isArray(payload.coldProspects)) payload.coldProspects = [];
    const prospects = payload.coldProspects as ColdProspect[];
    const result = applyColdImportRows(prospects, rows, { assignedTo, source: input.source });

    if (result.added === 0 && result.updated === 0) {
      return { ok: true, ...result, revision: workspace.revision };
    }

    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: {
        payload: payload as Prisma.InputJsonValue,
        revision: { increment: 1 },
        updated_by: input.actorUserId,
      },
    });
    if (updated.count === 1) return { ok: true, ...result, revision: workspace.revision + 1 };
    // Someone saved in between: read again and re-apply (the rule is idempotent).
  }

  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}
