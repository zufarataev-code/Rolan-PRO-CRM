import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";

type JsonObject = Record<string, unknown>;

export type MeasurerMessageScope = {
  orderIds: Set<string>;
  clientIds: Set<string>;
  phones: Set<string>;
};

export type MessageScopeViewer = {
  roles: readonly string[];
  legacyUserIds: readonly string[];
};

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Last 10 digits, same rule as the CRM phone threads. */
export function messagePhoneKey(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function messagePhoneVariants(value: unknown) {
  const key = messagePhoneKey(value);
  if (key.length < 10) return [] as string[];
  return [...new Set([key, `+1${key}`, `1${key}`, `+${key}`, `whatsapp:+1${key}`, `whatsapp:+${key}`])];
}

export function isOfficeMessageRole(roles: readonly string[]) {
  return roles.includes(ROLE_CODES.OWNER) || roles.includes(ROLE_CODES.MANAGER);
}

/** Measurer without owner/manager: conversations are limited to assigned measurements. */
export function isMeasurerMessageScoped(roles: readonly string[]) {
  return roles.includes(ROLE_CODES.CONSULTANT) && !isOfficeMessageRole(roles);
}

function measurerIdentityIds(payload: JsonObject, legacyUserIds: readonly string[]) {
  const wanted = new Set(legacyUserIds.map(String).filter(Boolean));
  const users = Array.isArray(payload.users) ? payload.users : [];
  const ids = new Set<string>();
  for (const user of users) {
    if (!isObject(user)) continue;
    const id = String(user.id || "");
    if (id && wanted.has(id)) ids.add(id);
  }
  for (const id of wanted) ids.add(id);
  return ids;
}

/**
 * Assigned = `order.measurerId` is this measurer.
 * Past and completed measurements stay assigned: finishing a visit does not
 * clear `measurerId`. Archived projects are outside the field workspace and
 * stay outside this message scope too.
 */
export function buildMeasurerMessageScope(payload: unknown, legacyUserIds: readonly string[]): MeasurerMessageScope {
  const root = isObject(payload) ? payload : {};
  const identityIds = measurerIdentityIds(root, legacyUserIds);
  const orders = (Array.isArray(root.orders) ? root.orders : []).filter(isObject);
  const assigned = orders.filter((order) => identityIds.has(String(order.measurerId || "")));
  const orderIds = new Set(assigned.map((order) => String(order.id || "")).filter(Boolean));
  const clientIds = new Set(assigned.map((order) => String(order.clientId || "")).filter(Boolean));
  const phones = new Set<string>();
  const clients = (Array.isArray(root.clients) ? root.clients : []).filter(isObject);
  for (const client of clients) {
    if (!clientIds.has(String(client.id || ""))) continue;
    for (const phone of [client.phone, client.whatsappPhone]) {
      const key = messagePhoneKey(phone);
      if (key.length >= 10) phones.add(key);
    }
  }
  return { orderIds, clientIds, phones };
}

export function messageVisibleToMeasurer(
  message: {
    legacy_order_id?: string | null;
    legacy_client_id?: string | null;
    from_number?: string | null;
    to_number?: string | null;
    orderId?: string | null;
    clientId?: string | null;
    meta?: { from?: string | null; to?: string | null } | null;
  },
  scope: MeasurerMessageScope,
) {
  const orderId = String(message.legacy_order_id || message.orderId || "");
  const clientId = String(message.legacy_client_id || message.clientId || "");
  if (orderId && scope.orderIds.has(orderId)) return true;
  // A message tied to someone else's project stays hidden even if the client
  // card is shared: the measurer sees conversations of their own projects.
  if (orderId && !scope.orderIds.has(orderId)) return false;
  if (clientId && scope.clientIds.has(clientId)) return true;
  const from = messagePhoneKey(message.from_number || message.meta?.from);
  const to = messagePhoneKey(message.to_number || message.meta?.to);
  return (from.length >= 10 && scope.phones.has(from)) || (to.length >= 10 && scope.phones.has(to));
}

export function measurerMaySendTo(
  input: { orderId?: string | null; clientId?: string | null; to?: string | null },
  scope: MeasurerMessageScope,
) {
  const orderId = String(input.orderId || "");
  const clientId = String(input.clientId || "");
  if (orderId) return scope.orderIds.has(orderId);
  if (clientId) return scope.clientIds.has(clientId);
  const phone = messagePhoneKey(input.to);
  return phone.length >= 10 && scope.phones.has(phone);
}

export function measurerMessageQuery(scope: MeasurerMessageScope): Array<Record<string, unknown>> {
  const phones = [...scope.phones].flatMap((phone) => messagePhoneVariants(phone));
  const clauses: Array<Record<string, unknown>> = [];
  if (scope.orderIds.size) clauses.push({ legacy_order_id: { in: [...scope.orderIds] } });
  if (scope.clientIds.size) {
    clauses.push({
      AND: [
        { legacy_client_id: { in: [...scope.clientIds] } },
        { OR: [{ legacy_order_id: null }, { legacy_order_id: { in: [...scope.orderIds] } }] },
      ],
    });
  }
  if (phones.length) {
    clauses.push({
      AND: [
        { OR: [{ legacy_order_id: null }, { legacy_order_id: { in: [...scope.orderIds] } }] },
        { OR: [{ from_number: { in: phones } }, { to_number: { in: phones } }] },
      ],
    });
  }
  return clauses;
}

export async function loadMeasurerMessageScope(viewer: MessageScopeViewer) {
  if (!isMeasurerMessageScoped(viewer.roles)) return null;
  const workspace = await readWorkspaceShared();
  return buildMeasurerMessageScope(workspace?.payload ?? {}, viewer.legacyUserIds);
}

export async function loadTwilioMessageForScope(sid: string) {
  if (!sid) return null;
  return prisma.twilioMessage.findUnique({
    where: { message_sid: sid },
    select: {
      message_sid: true,
      legacy_order_id: true,
      legacy_client_id: true,
      from_number: true,
      to_number: true,
    },
  });
}
