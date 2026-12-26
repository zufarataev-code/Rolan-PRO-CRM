// «Перезвонить» on a project or a client in the working CRM (Owner, 2026-12-26) keeps `callbackPause: { until }`
// on the order or the client. Until then automatic messages to that client wait; service ones (visit times) go.
type Row = Record<string, unknown>;

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];
}

function untilOf(record: Row | undefined, now: Date) {
  const pause = record?.callbackPause;
  if (!pause || typeof pause !== "object") return null;
  // «Позвонил» or «Снять» leaves the record with doneAt: the promise is kept, the pause is over.
  if ((pause as Row).doneAt) return null;
  const raw = (pause as Row).until;
  const at = typeof raw === "string" ? new Date(raw) : null;
  return at && Number.isFinite(at.getTime()) && at.getTime() > now.getTime() ? at : null;
}

/** Until when the project's client asked not to be written to automatically, or null. */
export function legacyCallbackPausedUntil(payload: unknown, orderId: string | null | undefined, now = new Date()) {
  if (!orderId || !payload || typeof payload !== "object") return null;
  const data = payload as Row;
  const order = rows(data.orders).find((item) => item.id === orderId);
  if (!order) return null;
  const client = rows(data.clients).find((item) => item.id === order.clientId);
  const dates = [untilOf(order, now), untilOf(client, now)].filter((at): at is Date => Boolean(at));
  return dates.length ? new Date(Math.max(...dates.map((at) => at.getTime()))) : null;
}
