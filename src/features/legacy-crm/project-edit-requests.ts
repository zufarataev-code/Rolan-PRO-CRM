type Row = Record<string, any>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);

/**
 * P0 review #8 (2026-12-06): one waiting «edit a closed project» request per project and
 * manager. Two tabs that asked at the same moment merged into two requests and two owner
 * notices. The saved request (already on the server) wins; otherwise the earliest one.
 * The notices of the dropped requests (tagged with editRequestId) are dropped too.
 */
export function dedupePendingEditRequests(current: Row, next: Row): void {
  const currentOrders = rows(current.orders);
  const dropped = new Set<string>();
  for (const order of rows(next.orders)) {
    const requests = rows(order.editRequests);
    const pending = requests.filter((request) => request.status === "pending");
    if (pending.length < 2) continue;
    const savedIds = new Set(rows(currentOrders.find((item) => item.id === order.id)?.editRequests).map((request) => String(request.id)));
    const keep = new Map<string, Row>();
    for (const request of [...pending].sort((a, b) =>
      Number(savedIds.has(String(b.id))) - Number(savedIds.has(String(a.id))) || String(a.at || "").localeCompare(String(b.at || "")))) {
      const by = String(request.by ?? "");
      if (!keep.has(by)) keep.set(by, request);
    }
    const kept = new Set(keep.values());
    const extra = pending.filter((request) => !kept.has(request));
    if (!extra.length) continue;
    extra.forEach((request) => dropped.add(String(request.id)));
    order.editRequests = requests.filter((request) => !extra.includes(request));
    if (Array.isArray(order.timeline)) {
      // The history keeps one «edit_requested» per kept request: drop the extra ones by time and author.
      const extraKeys = new Set(extra.map((request) => `${request.at}|${request.by}`));
      order.timeline = order.timeline.filter((event: Row) => !(event?.key === "edit_requested" && extraKeys.has(`${event.at}|${event.by}`)));
    }
  }
  if (dropped.size && Array.isArray(next.notifications)) {
    next.notifications = next.notifications.filter((notice: Row) => !(notice && dropped.has(String(notice.editRequestId ?? ""))));
  }
}
