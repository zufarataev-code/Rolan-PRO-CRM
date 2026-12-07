type Row = Record<string, any>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);

/**
 * P0 review #8 (2026-12-06): one waiting «edit a closed project» request per project and
 * manager. Two tabs that asked at the same moment merged into two requests and two owner
 * notices. The saved request (already on the server) wins; otherwise the earliest one.
 * The notices of the dropped requests (tagged with editRequestId) are dropped too.
 * Round 3: a second tab that has not seen the saved request (its copy no longer carries it)
 * and sends a new id does not replace it: the saved request, its history record and its
 * owner notice stay, and the new request with its notice is dropped.
 */
export function dedupePendingEditRequests(current: Row, next: Row): void {
  const currentOrders = rows(current.orders);
  const dropped = new Set<string>();
  const restored = new Set<string>();
  for (const order of rows(next.orders)) {
    const savedOrder = currentOrders.find((item) => item.id === order.id);
    const savedRequests = rows(savedOrder?.editRequests);
    const savedIds = new Set(savedRequests.map((request) => String(request.id)));
    let requests = rows(order.editRequests);
    for (const saved of savedRequests.filter((request) => request.status === "pending")) {
      if (requests.some((request) => String(request.id) === String(saved.id))) continue;
      const competing = requests.some((request) => request.status === "pending"
        && String(request.by ?? "") === String(saved.by ?? "") && !savedIds.has(String(request.id)));
      if (!competing) continue;
      requests = [...requests, structuredClone(saved)];
      restored.add(String(saved.id));
      const event = rows(savedOrder?.timeline).find((item) => item.key === "edit_requested" && item.at === saved.at && item.by === saved.by);
      const timeline = Array.isArray(order.timeline) ? order.timeline : [];
      if (event && !timeline.some((item: Row) => item?.key === "edit_requested" && item.at === saved.at && item.by === saved.by)) {
        order.timeline = [...timeline, structuredClone(event)];
      }
    }
    if (requests.length !== rows(order.editRequests).length) order.editRequests = requests;
    const pending = requests.filter((request) => request.status === "pending");
    if (pending.length < 2) continue;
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
  // The owner keeps the notice of the restored (saved) request.
  if (restored.size) {
    const notices: Row[] = Array.isArray(next.notifications) ? next.notifications : [];
    const missing = rows(current.notifications).filter((notice) => restored.has(String(notice.editRequestId ?? ""))
      && !notices.some((item) => item && String(item.editRequestId ?? "") === String(notice.editRequestId)));
    if (missing.length) next.notifications = [...notices, ...structuredClone(missing)];
  }
}

/**
 * P0 review #8 (round 5): the edit requests the server actually stored, returned with the
 * save answer. The browser confirms «Запрос ушёл владельцу» from this list, not from the
 * copy it sent (the dedupe above may have dropped the sent request and kept another one).
 * Every project whose sent or stored copy has edit requests is listed, so a dropped request
 * shows up as missing from the stored list.
 */
export function editRequestUpdates(submitted: Row, saved: Row): { id: unknown; editRequests: Row[] }[] {
  const sentOrders = rows(submitted.orders);
  return rows(saved.orders)
    .filter((order) => rows(order.editRequests).length > 0
      || rows(sentOrders.find((sent) => sent.id === order.id)?.editRequests).length > 0)
    .map((order) => ({ id: order.id, editRequests: structuredClone(rows(order.editRequests)) }));
}
