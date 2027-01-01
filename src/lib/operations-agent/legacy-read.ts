import { redactHistoricalExternalDeposit } from "@/features/legacy-crm/historical-external-deposit";
import { legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";
import { prisma } from "@/lib/db";

/**
 * Projects and clients the team works with live in the shared CRM workspace
 * (`db.orders`, `db.archivedOrders`, `db.clients`), not in the Prisma project
 * tables. These reads give the gateway the same picture the CRM screen shows.
 * Read-only: nothing here writes.
 */

type Row = Record<string, unknown>;

/** null = everything (owner or the CRM service actor); otherwise the legacy ids of a manager. */
export type LegacyScope = string[] | null;

function records(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

function str(value: unknown, max = 160) {
  return typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "";
}

function digits(value: unknown) {
  return String(value ?? "").replace(/\D/g, "");
}

function bounds(args: Row, fallback = 20, max = 100) {
  return {
    limit: Math.min(Math.max(Number(args.limit) || fallback, 1), max),
    offset: Math.max(Number(args.offset) || 0, 0),
  };
}

async function workspacePayload(): Promise<Row | null> {
  const workspace = await prisma.legacyWorkspace.findUnique({
    where: { workspace_id: "primary" },
    select: { payload: true },
  });
  const payload = workspace?.payload;
  return payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Row) : null;
}

function isB2b(client: Row) {
  const raw = str(client.accountType || client.segment || client.type, 40).toLowerCase();
  return ["b2b", "business", "commercial", "company", "enterprise", "коммерческий", "бизнес"].includes(raw);
}

/** The person: for B2B the representative the CRM stores in firstName/lastName. */
function personName(client: Row | undefined) {
  return client ? [client.firstName, client.lastName].map((v) => str(v)).filter(Boolean).join(" ") : "";
}

/** Same as the CRM's clientDisplayName: company for B2B, person otherwise. */
export function legacyClientName(client: Row | undefined) {
  if (!client) return "";
  const person = [client.firstName, client.lastName].map((v) => str(v)).filter(Boolean).join(" ");
  if (isB2b(client)) return str(client.companyName) || str(client.name) || person || str(client.contactName);
  return person || str(client.name);
}

function paidTotal(order: Row) {
  const payments = records(order.payments);
  if (payments.length) return payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  return Number(order.paid) || 0;
}

function projectRevenue(order: Row) {
  const snapshot = order.projectEstimateSnapshot as Row | null | undefined;
  const revenue = Number(snapshot?.revenue);
  return Number.isFinite(revenue) && revenue > 0 ? revenue : null;
}

function lastEvent(order: Row) {
  const timeline = records(order.timeline);
  const last = timeline[timeline.length - 1];
  return last ? { key: str(last.key, 60), at: str(last.at, 40) } : null;
}

export function legacyProjectSummary(order: Row, client: Row | undefined, archived: boolean) {
  return {
    id: str(order.id, 80),
    number: str(order.number, 40),
    status: str(order.status, 60) || "new",
    archived,
    client_id: str(order.clientId, 80),
    client_name: legacyClientName(client),
    client_phone: str(client?.phone, 40),
    client_email: str(client?.email, 120),
    address: str(order.address, 240) || str(client?.address, 240),
    manager_id: str(order.managerId, 80),
    measurer_id: str(order.measurerId, 80),
    installer_ids: Array.isArray(order.installerIds) ? order.installerIds.map((id) => str(id, 80)).filter(Boolean) : [],
    // Coordinator, 2026-12-09: the booked visits, so an assistant can say when someone is coming.
    consultation_at: str(order.consultationAt, 40) || null,
    measurement_at: str(order.measurementAt, 40) || null,
    installation_at: str(order.installationAt, 40) || null,
    client_sms_consent: client?.smsConsent === true,
    created_at: str(order.createdAt, 40),
    approved_total: projectRevenue(order),
    paid: paidTotal(order),
    last_event: lastEvent(order),
  };
}

function visibleProject(scope: LegacyScope) {
  return (order: Row) => scope === null || scope.includes(str(order.managerId, 80));
}

export async function findLegacyProjects(args: Row, scope: LegacyScope) {
  const payload = await workspacePayload();
  if (!payload) return { total: 0, items: [] as ReturnType<typeof legacyProjectSummary>[] };

  const clients = new Map(records(payload.clients).map((client) => [str(client.id, 80), client]));
  const archivedIds = new Set(records(payload.archivedOrders).map((order) => str(order.id, 80)));
  const includeArchived = args.include_archived === true;
  const query = str(args.query).toLowerCase();
  const queryDigits = digits(args.query);
  const status = str(args.status, 60);
  const { limit, offset } = bounds(args);

  let rows = legacyProjectsIncludingArchive(payload)
    .filter((order) => includeArchived || !archivedIds.has(str(order.id, 80)))
    .filter(visibleProject(scope));

  if (query) {
    rows = rows.filter((order) => {
      const client = clients.get(str(order.clientId, 80));
      const texts = [order.number, order.id, order.address, legacyClientName(client), personName(client), client?.contactName, client?.email, client?.companyName, client?.address]
        .map((v) => String(v ?? "").toLowerCase());
      if (texts.some((v) => v.includes(query))) return true;
      return queryDigits.length >= 7 && digits(client?.phone).endsWith(queryDigits.slice(-10));
    });
  }
  if (status) rows = rows.filter((order) => (str(order.status, 60) || "new") === status);

  rows.sort((a, b) => str(b.createdAt, 40).localeCompare(str(a.createdAt, 40)));
  return {
    total: rows.length,
    items: rows
      .slice(offset, offset + limit)
      .map((order) => legacyProjectSummary(order, clients.get(str(order.clientId, 80)), archivedIds.has(str(order.id, 80)))),
  };
}

const CARD_TEXT_LIMIT = 2000;
const CARD_LIST_LIMIT = 300;

/** A copy of the stored card that fits in a connector answer: pictures and long blobs become a short note. */
function compactCard(value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    if (value.startsWith("data:")) return `[file omitted, ${value.length} chars]`;
    return value.length > CARD_TEXT_LIMIT ? `${value.slice(0, CARD_TEXT_LIMIT)}… [${value.length - CARD_TEXT_LIMIT} more chars]` : value;
  }
  if (value === null || typeof value !== "object") return value;
  if (depth > 12) return "[nested too deep]";
  if (Array.isArray(value)) {
    const items = value.slice(0, CARD_LIST_LIMIT).map((item) => compactCard(item, depth + 1));
    if (value.length > CARD_LIST_LIMIT) items.push(`[${value.length - CARD_LIST_LIMIT} more items]`);
    return items;
  }
  return Object.fromEntries(Object.entries(value as Row).map(([key, item]) => [key, compactCard(item, depth + 1)]));
}

/**
 * One project as the CRM card stores it, found by its CRM id (e.g. o6q5q1u59) or its number (R-…).
 * The ids find_crm_projects returns live here, not in the Prisma project table. Read-only.
 */
export async function getLegacyProject(args: Row, scope: LegacyScope) {
  const key = str(args.project_id ?? args.id ?? args.number, 80);
  if (!key) return { ok: false as const, code: "invalid_payload", message: "project_id is required." };
  const payload = await workspacePayload();
  if (!payload) return { ok: false as const, code: "not_found", message: "Project was not found." };
  const archivedIds = new Set(records(payload.archivedOrders).map((order) => str(order.id, 80)));
  const wanted = key.toLowerCase();
  const order = legacyProjectsIncludingArchive(payload).find(
    (row) => str(row.id, 80) === key || str(row.number, 40).toLowerCase() === wanted,
  );
  if (!order || !visibleProject(scope)(order)) return { ok: false as const, code: "not_found", message: "Project was not found." };
  const client = records(payload.clients).find((row) => str(row.id, 80) === str(order.clientId, 80));
  const card = scope === null ? order : structuredClone(order);
  if (scope !== null) redactHistoricalExternalDeposit({orders:[card]});
  return {
    ok: true as const,
    project: legacyProjectSummary(order, client, archivedIds.has(str(order.id, 80))),
    card: compactCard(card) as Row,
  };
}

export function legacyClientSummary(client: Row, projectCount: number) {
  return {
    id: str(client.id, 80),
    name: legacyClientName(client),
    account_type: isB2b(client) ? "b2b" : "b2c",
    company_name: str(client.companyName),
    contact_name: str(client.contactName),
    phone: str(client.phone, 40),
    email: str(client.email, 120),
    address: str(client.address, 240),
    source: str(client.source, 60),
    tags: Array.isArray(client.tags) ? client.tags.map((t) => str(t, 40)).filter(Boolean) : [],
    created_at: str(client.createdAt, 40),
    projects: projectCount,
  };
}

export async function findLegacyClients(args: Row, scope: LegacyScope) {
  const query = str(args.query).toLowerCase();
  if (!query) return { ok: false as const, message: "query is required." };
  const payload = await workspacePayload();
  if (!payload) return { ok: true as const, total: 0, items: [] as ReturnType<typeof legacyClientSummary>[] };

  const queryDigits = digits(args.query);
  const { limit, offset } = bounds(args);
  const projects = legacyProjectsIncludingArchive(payload);
  const counts = new Map<string, number>();
  for (const order of projects) {
    const id = str(order.clientId, 80);
    if (id) counts.set(id, (counts.get(id) || 0) + 1);
  }
  // A manager sees the clients of their own projects only.
  const allowed = scope === null
    ? null
    : new Set(projects.filter(visibleProject(scope)).map((order) => str(order.clientId, 80)));

  const rows = records(payload.clients)
    .filter((client) => allowed === null || allowed.has(str(client.id, 80)))
    .filter((client) => {
      const texts = [legacyClientName(client), personName(client), client.companyName, client.contactName, client.email, client.address]
        .map((v) => String(v ?? "").toLowerCase());
      if (texts.some((v) => v.includes(query))) return true;
      return queryDigits.length >= 7 && digits(client.phone).endsWith(queryDigits.slice(-10));
    })
    .sort((a, b) => str(b.createdAt, 40).localeCompare(str(a.createdAt, 40)));

  return {
    ok: true as const,
    total: rows.length,
    items: rows.slice(offset, offset + limit).map((client) => legacyClientSummary(client, counts.get(str(client.id, 80)) || 0)),
  };
}
