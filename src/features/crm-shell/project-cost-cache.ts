import { createHash } from "node:crypto";

import { prisma } from "@/lib/db";
import { runCrmEngine } from "@/features/crm-shell/engine";

type Order = Record<string, unknown> & { id?: unknown };
type Payload = { orders?: Order[]; settings?: unknown; inventory?: unknown };

export type CachedProjectCost = {
  filmCost: number;
  marginPct: number | null;
};

const refreshState = globalThis as typeof globalThis & {
  __rolanproCostRefresh?: Promise<void> | null;
  __rolanproCostHashes?: { revision: number; hashes: Map<string, string> } | null;
};

function settingsKey(payload: Payload) {
  const settings = payload.settings && typeof payload.settings === "object" ? payload.settings as Record<string, unknown> : {};
  const catalog = Array.isArray(settings.catalog) ? settings.catalog as Record<string, unknown>[] : [];
  const inventory = Array.isArray(payload.inventory) ? payload.inventory as Record<string, unknown>[] : [];
  return {
    filmRolls: settings.filmRolls ?? null,
    pricingDefaults: settings.pricingDefaults ?? null,
    catalog: catalog.map((item) => [item.id, item.costPerSqft, item.rollWidthsIn, item.rollWidths]),
    inventory: inventory.map((roll) => [roll.catalogId, roll.widthMm, roll.remainingLengthM, roll.cost]),
  };
}

/** Hash of the inputs that change a project's film cost or margin. */
export function projectCostHash(order: Order, payload: Payload, shared = settingsKey(payload)) {
  return createHash("sha256").update(JSON.stringify({
    id: order.id ?? null,
    measurements: order.measurements ?? null,
    excludedProjectDirections: order.excludedProjectDirections ?? null,
    extraServices: order.extraServices ?? null,
    extraExpenses: order.extraExpenses ?? null,
    payments: order.payments ?? null,
    managerId: order.managerId ?? null,
    installerIds: order.installerIds ?? null,
    price: order.price ?? order.total ?? null,
    discount: order.discount ?? null,
    shared,
  })).digest("hex");
}

export async function readProjectCostCache(payload: Payload, revision?: number) {
  const orders = Array.isArray(payload.orders) ? payload.orders.filter((order) => order && order.id) : [];
  const ids = orders.map((order) => String(order.id));
  const rows = ids.length
    ? await prisma.projectCostCache.findMany({ where: { project_id: { in: ids } } })
    : [];
  const cache: Record<string, CachedProjectCost> = {};
  for (const row of [...rows].sort((a, b) => a.project_id.localeCompare(b.project_id))) {
    cache[row.project_id] = {
      filmCost: Number(row.film_cost),
      marginPct: row.margin_pct == null ? null : Number(row.margin_pct),
    };
  }
  // A missing row is filled after the response. A changed hash is refreshed on save.
  void revision;
  return { cache, missing: Math.max(0, ids.length - rows.length) };
}

async function refreshProjectCostCache(payload: Payload) {
  const orders = Array.isArray(payload.orders) ? payload.orders.filter((order) => order && order.id) : [];
  const shared = settingsKey(payload);
  const { missing } = await readProjectCostCache(payload);
  if (!missing) return;
  const stale = [];
  const stored = await prisma.projectCostCache.findMany({ select: { project_id: true, input_hash: true } });
  const byId = new Map(stored.map((row) => [row.project_id, row.input_hash]));
  for (const order of orders) {
    const id = String(order.id);
    const hash = projectCostHash(order, payload, shared);
    if (byId.get(id) !== hash) stale.push({ id, hash });
  }
  const owner = Array.isArray((payload as { users?: { id?: string; role?: string }[] }).users)
    ? (payload as { users: { id?: string; role?: string }[] }).users.find((user) => user.role === "owner")
    : undefined;
  if (!owner?.id) return;
  for (let index = 0; index < stale.length; index += 40) {
    const batch = stale.slice(index, index + 40);
    const result = runCrmEngine<{ rows?: { id: string; filmCost: number; price: number; directCosts: number; marginPct: number | null; cutting: unknown }[] }>(
      payload,
      { legacyUserIds: [owner.id], role: "owner", timeZone: "America/Los_Angeles" },
      { model: "projectMargins", projectIds: batch.map((item) => item.id) },
    );
    for (const row of result.rows ?? []) {
      const hash = batch.find((item) => item.id === row.id)?.hash;
      if (!hash) continue;
      await prisma.projectCostCache.upsert({
        where: { project_id: row.id },
        create: {
          project_id: row.id,
          input_hash: hash,
          film_cost: row.filmCost,
          price: row.price,
          direct_costs: row.directCosts,
          margin_pct: row.marginPct,
          cutting: row.cutting ?? undefined,
        },
        update: {
          input_hash: hash,
          film_cost: row.filmCost,
          price: row.price,
          direct_costs: row.directCosts,
          margin_pct: row.marginPct,
          cutting: row.cutting ?? undefined,
        },
      });
    }
  }
}

/** Recalculate stale project costs after the response, not while the list is opening. */
export function scheduleProjectCostRefresh(payload?: unknown) {
  if (refreshState.__rolanproCostRefresh) return;
  refreshState.__rolanproCostRefresh = (async () => {
    const source = payload && typeof payload === "object"
      ? payload as Payload
      : ((await (await import("@/features/legacy-crm/workspace-read")).readWorkspaceShared())?.payload as Payload | undefined);
    if (!source) return;
    await refreshProjectCostCache(source);
    const costs = await readProjectCostCache(source);
    const owner = Array.isArray((source as { users?: { id?: string; role?: string }[] }).users)
      ? (source as { users: { id?: string; role?: string }[] }).users.find((user) => user.role === "owner")
      : undefined;
    if (!owner?.id) return;
    runCrmEngine(source, { legacyUserIds: [owner.id], role: "owner", timeZone: "America/Los_Angeles" }, { model: "projects" }, undefined, { costCache: costs.cache });
    runCrmEngine(source, { legacyUserIds: [owner.id], role: "owner", timeZone: "America/Los_Angeles" }, { model: "overview", period: "week", shift: 0 }, undefined, { costCache: costs.cache });
  })()
    .catch((error) => console.error("[crm-shell] project cost refresh failed", error))
    .finally(() => {
      refreshState.__rolanproCostRefresh = null;
    });
}
