import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_CLIENT_HOURS } from "./core";
import { clientMessageDedupeKey, queueRowHeldByCallback, runClientQueueCycle, type QueueRow, type QueueStore } from "./worker";

// Stand-in queue and senders: no database, Twilio or Gmail, so nothing can reach a real client.
const la = (iso: string) => new Date(`${iso}-08:00`);

function memoryStore(rows: Array<QueueRow & { status?: string; claimedAt?: Date }>) {
  const log: string[] = [];
  const store: QueueStore = {
    async failStale(cutoff) {
      let count = 0;
      for (const row of rows) if (row.status === "sending" && row.claimedAt && row.claimedAt < cutoff) { row.status = "failed"; count += 1; }
      return count;
    },
    async due(now, limit, filter) {
      return rows
        .filter((row) => (row.status ?? "queued") === "queued" && row.sendAfter <= now && (!filter?.onlyWeekendAgreed || row.weekendAgreed))
        .slice(0, limit);
    },
    async claim(id, now) {
      const row = rows.find((item) => item.id === id)!;
      if ((row.status ?? "queued") !== "queued") return false;
      row.status = "sending"; row.claimedAt = now;
      return true;
    },
    async markSent(id, result) { const row = rows.find((item) => item.id === id)!; row.status = "sent"; log.push(`sent ${id} ${result.channel}`); },
    async markRetry(id, result) { const row = rows.find((item) => item.id === id)!; row.status = "queued"; row.attempts += 1; row.sendAfter = result.retryAt; log.push(`retry ${id}`); },
    async markFailed(id) { const row = rows.find((item) => item.id === id)!; row.status = "failed"; log.push(`failed ${id}`); },
    async markCancelled(id) { const row = rows.find((item) => item.id === id)!; row.status = "cancelled"; log.push(`cancelled ${id}`); },
  };
  return { store, log, rows };
}

const row = (id: string, extra: Partial<QueueRow> = {}): QueueRow => ({
  id, channel: "sms", to: "+18185550100", body: `text ${id}`, kind: "manual_sms", attempts: 0, sendAfter: la("2026-12-18T08:00:00"), ...extra,
});

test("nothing goes out at night; at 8:00 the queue goes out in order", async () => {
  const world = memoryStore([row("a"), row("b"), row("c", { channel: "email", to: "client@example.com", subject: "Order" })]);
  const sentOrder: string[] = [];
  const senders = {
    sms: async (item: QueueRow) => { sentOrder.push(item.id); return `SM-${item.id}`; },
    whatsapp: async () => "WA",
    email: async (item: QueueRow) => { sentOrder.push(item.id); return `gm-${item.id}`; },
  };
  const night = await runClientQueueCycle({ now: la("2026-12-17T23:00:00"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.equal(night.skipped, "outside_hours");
  assert.deepEqual(sentOrder, []);
  const morning = await runClientQueueCycle({ now: la("2026-12-18T08:00:30"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.equal(morning.sent, 3);
  assert.deepEqual(sentOrder, ["a", "b", "c"]);
  // A second pass sends nothing again.
  await runClientQueueCycle({ now: la("2026-12-18T08:01:30"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.deepEqual(sentOrder, ["a", "b", "c"]);
});

test("WhatsApp refused at 8:00 → the same text by SMS", async () => {
  const world = memoryStore([row("w", { channel: "whatsapp", fallbackChannel: "sms" })]);
  await runClientQueueCycle({
    now: la("2026-12-18T09:00:00"), settings: DEFAULT_CLIENT_HOURS, store: world.store,
    senders: { sms: async () => "SM-1", whatsapp: async () => { throw new Error("outside 24h window"); }, email: async () => null },
  });
  assert.deepEqual(world.log, ["sent w sms"]);
});

test("a failure is retried, then marked failed; a message stuck mid-send is never resent", async () => {
  const world = memoryStore([row("f"), { ...row("s"), status: "sending", claimedAt: la("2026-12-18T07:00:00") }]);
  let calls = 0;
  const senders = { sms: async () => { calls += 1; throw new Error("Twilio down"); }, whatsapp: async () => null, email: async () => null };
  let now = la("2026-12-18T08:00:00");
  for (let pass = 0; pass < 4; pass++) {
    await runClientQueueCycle({ now, settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
    now = new Date(now.getTime() + 11 * 60_000);
  }
  assert.equal(calls, 3);
  assert.deepEqual(world.log, ["retry f", "retry f", "failed f"]);
  assert.equal(world.rows.find((item) => item.id === "s")!.status, "failed");
});

test("the same message queued twice has one key", () => {
  const at = la("2026-12-18T08:00:00");
  const a = clientMessageDedupeKey({ channel: "sms", to: "+1 (818) 555-0100", body: "Hi " }, at);
  const b = clientMessageDedupeKey({ channel: "sms", to: "+18185550100", body: "Hi" }, at);
  const c = clientMessageDedupeKey({ channel: "sms", to: "+18185550100", body: "Hi again" }, at);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(a.length, 64);
});

test("with client hours turned off the queue goes at any hour", async () => {
  const world = memoryStore([row("n", { sendAfter: la("2026-12-17T22:00:00") })]);
  const done = await runClientQueueCycle({
    now: la("2026-12-17T23:00:00"), settings: { ...DEFAULT_CLIENT_HOURS, enabled: false }, store: world.store,
    senders: { sms: async () => "SM", whatsapp: async () => null, email: async () => null },
  });
  assert.equal(done.sent, 1);
});

test("Saturday: only projects with the weekend agreed go out; the rest wait for Monday 8:00", async () => {
  const saturday = la("2026-12-19T09:00:00");
  const world = memoryStore([
    row("plain", { sendAfter: la("2026-12-19T08:00:00") }),
    row("agreed", { sendAfter: la("2026-12-19T08:00:00"), weekendAgreed: true }),
  ]);
  const sent: string[] = [];
  const senders = { sms: async (item: QueueRow) => { sent.push(item.id); return "SM"; }, whatsapp: async () => "WA", email: async () => "gm" };
  const result = await runClientQueueCycle({ now: saturday, settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.equal(result.sent, 1);
  assert.deepEqual(sent, ["agreed"]);
  // Saturday night: nothing, even for the agreed project.
  world.rows.push(row("late", { sendAfter: la("2026-12-19T19:00:00"), weekendAgreed: true }));
  const night = await runClientQueueCycle({ now: la("2026-12-19T19:30:00"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.equal(night.skipped, "outside_hours");
  // Monday 8:00: the rest, in order.
  await runClientQueueCycle({ now: la("2026-12-21T08:00:30"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.deepEqual(sent, ["agreed", "plain", "late"]);
});

test("sent but not marked sent (database error): never sent a second time", async () => {
  const world = memoryStore([row("x")]);
  world.store.markSent = async () => { throw new Error("db down"); };
  const failures: string[] = [];
  const markFailed = world.store.markFailed;
  world.store.markFailed = async (id, result) => { failures.push(result.error); return markFailed(id, result); };
  let sends = 0;
  const senders = { sms: async () => { sends += 1; return "SM"; }, whatsapp: async () => "WA", email: async () => "gm" };
  const first = await runClientQueueCycle({ now: la("2026-12-18T09:00:00"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.equal(first.unrecorded, 1);
  assert.equal(first.retried, 0);
  assert.equal(world.rows[0].status, "failed");
  assert.match(failures[0], /Повторно не отправляется/);
  await runClientQueueCycle({ now: la("2026-12-18T09:20:00"), settings: DEFAULT_CLIENT_HOURS, store: world.store, senders });
  assert.equal(sends, 1);
});

test("a batch that runs past 18:00 stops; the rest waits for the morning", async () => {
  const world = memoryStore([row("a"), row("b"), row("c")]);
  const times = [la("2026-12-18T17:59:50"), la("2026-12-18T17:59:58"), la("2026-12-18T18:00:02")];
  let tick = 0;
  const sent: string[] = [];
  const senders = { sms: async (item: QueueRow) => { sent.push(item.id); return "SM"; }, whatsapp: async () => "WA", email: async () => "gm" };
  await runClientQueueCycle({ now: times[0], settings: DEFAULT_CLIENT_HOURS, store: world.store, senders, clock: () => times[Math.min(tick++, 2)] });
  assert.deepEqual(sent, ["a", "b"]);
  assert.equal(world.rows[2].status ?? "queued", "queued");
});

test("two different photos with the same caption are two messages, not a double click", () => {
  const at = la("2026-12-18T08:00:00");
  const photo = (url: string) => ({ channel: "whatsapp" as const, to: "+18185550100", body: "", meta: { media: [{ url }] } });
  assert.notEqual(clientMessageDedupeKey(photo("https://x/1.jpg"), at), clientMessageDedupeKey(photo("https://x/2.jpg"), at));
  assert.equal(clientMessageDedupeKey(photo("https://x/1.jpg"), at), clientMessageDedupeKey(photo("https://x/1.jpg"), at));
});

test("«Перезвонить»: a deposit reminder queued before the pause is cancelled, manual messages still go", async () => {
  const payload = { orders: [{ id: "o1", clientId: "c1", callbackPause: { until: "2027-01-02T17:00:00.000Z" } }], clients: [{ id: "c1" }] };
  const world = memoryStore([
    row("dep", { kind: "deposit_reminder", legacyOrderId: "o1" }),
    row("man", { kind: "manual_sms", legacyOrderId: "o1" }),
    row("other", { kind: "deposit_reminder", legacyOrderId: "o2" }),
  ]);
  const sent: string[] = [];
  const senders = { sms: async (item: QueueRow) => { sent.push(item.id); return "SM"; }, whatsapp: async () => "WA", email: async () => "gm" };
  const now = la("2026-12-28T09:00:00");
  const result = await runClientQueueCycle({ now, settings: DEFAULT_CLIENT_HOURS, store: world.store, senders, holdBack: async (item) => queueRowHeldByCallback(item, payload, now) });
  assert.deepEqual(sent, ["man", "other"]);
  assert.equal(result.cancelled, 1);
  assert.equal(world.rows.find((item) => item.id === "dep")!.status, "cancelled");
});

test("«Перезвонить»: a finished or past pause holds nothing", () => {
  const now = la("2026-12-28T09:00:00");
  const done = { orders: [{ id: "o1", clientId: "c1", callbackPause: { until: "2027-01-02T17:00:00.000Z", doneAt: "2026-12-27T18:00:00.000Z" } }], clients: [{ id: "c1" }] };
  const past = { orders: [{ id: "o1", clientId: "c1", callbackPause: { until: "2026-12-27T17:00:00.000Z" } }], clients: [{ id: "c1" }] };
  const client = { orders: [{ id: "o1", clientId: "c1" }], clients: [{ id: "c1", callbackPause: { until: "2027-01-02T17:00:00.000Z" } }] };
  assert.equal(queueRowHeldByCallback({ kind: "deposit_reminder", legacyOrderId: "o1" }, done, now), null);
  assert.equal(queueRowHeldByCallback({ kind: "deposit_reminder", legacyOrderId: "o1" }, past, now), null);
  assert.match(queueRowHeldByCallback({ kind: "deposit_reminder", legacyOrderId: "o1" }, client, now) ?? "", /2 января/);
  assert.equal(queueRowHeldByCallback({ kind: "proposal", legacyOrderId: "o1" }, client, now), null);
});
