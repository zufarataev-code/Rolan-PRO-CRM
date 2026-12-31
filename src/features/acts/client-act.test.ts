import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { protectClientActSignature } from "./act-guard";
import { actToken, orderIdFromActToken } from "./act-token";
import { applyClientActSignature, publicActFromPayload, validSignatureImage } from "./client-act-core";
import { orderIdFromVisitToken, visitToken } from "../visits/visit-token";
import { getRolesForPath } from "@/lib/auth/rbac";

// Owner, 2026-12-20: «никто не может подписать акт, кроме клиента… после выполнения работ клиенту
// приходит ссылка на подпись акта… и после этого мы получаем оплату. Это ответственность».

type Row = Record<string, any>;
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 88, 0, 0, 0, 220]).toString("base64")}`;

function workspace(status = "installation_done"): Row {
  return {
    users: [
      { id: "owner", role: "owner", name: "Zufar Ataev", phone: "+1 (424) 325-0512" },
      { id: "mgr", role: "manager", name: "Karina Smith", phone: "(818) 555-0199" },
      { id: "inst", role: "installer", name: "Rinat" },
    ],
    clients: [{ id: "c", name: "Michael Brown", address: "14500 Ventura Blvd" }],
    orders: [{
      id: "o1", number: "R-101", clientId: "c", managerId: "mgr", installerIds: ["inst"], status,
      installationDoneAt: "2026-12-19T20:00:00.000Z", paid: 500, payments: [{ amount: 500 }],
      actRequest: { work: ["Solar Window Film — 42 sq ft"], windows: 2, total: 1500 },
      timeline: [{ at: "2026-12-19T20:00:00.000Z", key: "installation_done", by: "inst" }],
    }],
    notifications: [],
  };
}

test("an act link opens only its own project and is not a visit link", () => {
  const token = actToken("o1abc");
  assert.equal(orderIdFromActToken(token), "o1abc");
  assert.equal(orderIdFromActToken(token.replace("o1abc", "o2abc")), null);
  assert.equal(orderIdFromActToken("o1abc"), null);
  assert.equal(orderIdFromActToken(`${token}x`), null);
  assert.equal(orderIdFromActToken(visitToken("o1abc")), null, "a visit link does not open the act");
  assert.equal(orderIdFromVisitToken(token), null, "an act link does not open the visit page");
});

test("the client sees the work, the price and the balance; signing moves the project to «Акт подписан»", () => {
  const payload = workspace();
  const before = publicActFromPayload(payload, "o1")!;
  assert.equal(before.state, "ready");
  assert.equal(before.client_name, "Michael Brown");
  assert.deepEqual(before.work, ["Solar Window Film — 42 sq ft"]);
  assert.equal(before.total, 1500);
  assert.equal(before.paid, 500);
  assert.equal(before.due, 1000);
  assert.equal(publicActFromPayload(payload, "missing"), null);
  // Owner, 2026-12-21: «не нужно личные номера отправлять клиентам» — only the company number.
  assert.equal(before.contact?.name, "RolanPRO");
  assert.equal(before.contact?.phone, "(424) 325-0512");
  assert.ok(!JSON.stringify(before).includes("555-0199"), "the manager's personal phone never reaches the act page");

  const now = new Date("2026-12-20T18:00:00.000Z");
  const act = applyClientActSignature(payload, "o1", { name: "  Michael   Brown ", image: PNG, accept: true, ip: "1.2.3.4", userAgent: "iPhone" }, now);
  assert.equal(typeof act, "object");
  const order = payload.orders[0];
  assert.equal(order.status, "act_signed");
  assert.equal(order.actSignedAt, now.toISOString());
  assert.deepEqual(
    { name: order.actSignature.name, signedBy: order.actSignature.signedBy, via: order.actSignature.via, total: order.actSignature.total, ip: order.actSignature.ip },
    { name: "Michael Brown", signedBy: "client", via: "client_link", total: 1500, ip: "1.2.3.4" },
  );
  assert.deepEqual(order.actSignature.work, ["Solar Window Film — 42 sq ft"]);
  assert.deepEqual(order.timeline.slice(-2).map((event: Row) => [event.key, event.by]), [["act_signature", "client"], ["act_signed", "client"]]);
  assert.deepEqual(payload.notifications.map((note: Row) => note.userId).sort(), ["mgr", "owner"]);
  assert.match(payload.notifications[0].body, /можно получать оплату/);
  const signed = publicActFromPayload(payload, "o1")!;
  assert.equal(signed.state, "signed");
  assert.equal(signed.signed?.name, "Michael Brown");

  // Once: a second signature is refused and the first one stays.
  assert.equal(applyClientActSignature(payload, "o1", { name: "Someone Else", image: PNG, accept: true }), "already_signed");
  assert.equal(order.actSignature.name, "Michael Brown");
});

test("the act is signed only after the installation, with a name, a drawn signature and the acceptance", () => {
  assert.equal(applyClientActSignature(workspace("installation_in_progress"), "o1", { name: "Michael Brown", image: PNG, accept: true }), "not_ready");
  assert.equal(applyClientActSignature(workspace(), "nope", { name: "Michael Brown", image: PNG, accept: true }), "not_found");
  assert.equal(applyClientActSignature(workspace(), "o1", { name: "Michael Brown", image: PNG, accept: "yes" }), "not_accepted");
  assert.equal(applyClientActSignature(workspace(), "o1", { name: "M", image: PNG, accept: true }), "invalid_name");
  assert.equal(applyClientActSignature(workspace(), "o1", { name: "x".repeat(121), image: PNG, accept: true }), "invalid_name");
  for (const image of ["", "data:image/jpeg;base64,/9j/4AAQ", "data:image/png;base64,not base64!",
    `data:image/png;base64,${Buffer.from("GIF89a-not-a-png-file").toString("base64")}`, `data:image/png;base64,${"A".repeat(400_000)}`]) {
    assert.equal(validSignatureImage(image), null, image.slice(0, 40));
    const payload = workspace();
    assert.equal(applyClientActSignature(payload, "o1", { name: "Michael Brown", image, accept: true }), "invalid_signature");
    assert.equal(payload.orders[0].status, "installation_done");
    assert.equal(payload.orders[0].actSignature, undefined);
  }
});

test("an act the CRM has not saved yet cannot be signed: no empty act, no act without a price", () => {
  for (const actRequest of [undefined, {}, { work: [], total: 1500 }, { work: ["Solar Window Film — 42 sq ft"] }]) {
    const payload = workspace();
    payload.orders[0].actRequest = actRequest;
    assert.equal(publicActFromPayload(payload, "o1")!.state, "not_ready", JSON.stringify(actRequest));
    assert.equal(applyClientActSignature(payload, "o1", { name: "Michael Brown", image: PNG, accept: true }), "not_ready");
    assert.equal(payload.orders[0].actSignature, undefined);
    assert.equal(payload.orders[0].status, "installation_done");
  }
});

test("no CRM save signs the act or moves a project to «Акт подписан» — owner, manager or «Режим наладки»", () => {
  for (const status of ["act_signed", "payment_received", "completed", "review_received"]) {
    const current = workspace();
    const next = structuredClone(current);
    const order = next.orders[0];
    order.status = status;
    order.actSignedAt = "2026-12-20T00:00:00.000Z";
    order.actSignature = { name: "Manager typed it", image: PNG, signedAt: "2026-12-20T00:00:00.000Z" };
    order.actSignatureAttempt = { attemptId: "act_attempt_1", name: "x" };
    order.timeline.push({ at: "2026-12-20T00:00:00.000Z", key: status, by: "mgr" }, { at: "2026-12-20T00:00:00.000Z", key: "act_signature", by: "mgr" });
    order.notes = "kept";
    const refusals = protectClientActSignature(current, next);
    assert.deepEqual(refusals, [{ id: "o1", number: "R-101", status }]);
    assert.equal(order.status, "installation_done", status);
    assert.equal(order.actSignature, undefined);
    assert.equal(order.actSignedAt, undefined);
    assert.equal("actSignatureAttempt" in order, false);
    assert.deepEqual(order.timeline, current.orders[0].timeline, "the browser's own records of the move are dropped");
    assert.equal(order.notes, "kept", "the rest of the save goes through");
  }
});

test("the client's act stays as the server has it; after it the team moves on to payment", () => {
  const current = workspace();
  applyClientActSignature(current, "o1", { name: "Michael Brown", image: PNG, accept: true });
  const signature = structuredClone(current.orders[0].actSignature);
  const stale = structuredClone(workspace());
  assert.deepEqual(protectClientActSignature(current, stale), []);
  assert.deepEqual(stale.orders[0].actSignature, signature, "a browser that has not seen the act does not erase it");
  assert.equal(stale.orders[0].actSignedAt, current.orders[0].actSignedAt);

  const paid = structuredClone(current);
  paid.orders[0].status = "payment_received";
  paid.orders[0].actSignature = { name: "Changed" };
  assert.deepEqual(protectClientActSignature(current, paid), []);
  assert.equal(paid.orders[0].status, "payment_received");
  assert.equal(paid.orders[0].actSignature.name, "Michael Brown");
});

test("a project entered after the fact keeps its own close; a new project never brings a signature", () => {
  const current = workspace();
  current.orders[0].quickProjectImportedCompleted = true;
  const next = structuredClone(current);
  next.orders[0].status = "completed";
  assert.deepEqual(protectClientActSignature(current, next), []);
  assert.equal(next.orders[0].status, "completed");

  const fresh = structuredClone(workspace());
  fresh.orders.push({ id: "new", status: "new", actSignature: { name: "Forged" } });
  protectClientActSignature(workspace(), fresh);
  assert.equal(fresh.orders[1].actSignature, undefined);
});

test("every save goes through the guard; the act page and its API need no staff sign-in", () => {
  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  assert.match(route, /const act_guard_refusals = protectClientActSignature\(/);
  const linkRoute = readFileSync("app/api/v1/legacy-crm/act-link/route.ts", "utf8");
  assert.match(linkRoute, /ROLE_CODES\.OWNER \|\| role === ROLE_CODES\.MANAGER/);
  const page = readFileSync("app/act/[token]/page.tsx", "utf8");
  assert.match(page, /\/brand\/rolan-pro-logo-dark\.svg/);
  assert.doesNotMatch(page, /rolanpro-logo-on-dark/);
  assert.equal(getRolesForPath("/act/o1.token"), null);
  assert.equal(getRolesForPath("/api/public/acts/o1.token"), null);
});
