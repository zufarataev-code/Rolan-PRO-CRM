import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { protectFilmOrigin } from "./film-origin";
import { serviceSolutionsForViewer } from "./service-solutions";

/** Owner, 2026-12-28: «Менеджер не должен видеть, откуда приходит плёнка». */
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const tracker = () => ({ stage: "transit", eta: "2027-01-05", readyDate: "2027-01-05", supplier: "Far Film Co", po: "PO-77", cost: "1200", tracking: "1Z999AA10123456784", stages: {} });
const workspace = (): any => ({ orders: [{ id: "o1", number: "R-1", managerId: "m1", materialReadiness: tracker() }], settings: { filmDelivery: { clientLetter: true } } });

test("the server sends a manager the day and the stage without the supplier, the order, the sum and the number", () => {
  const seen = serviceSolutionsForViewer(workspace(), false);
  assert.equal(seen.orders[0].materialReadiness.eta, "2027-01-05");
  assert.doesNotMatch(JSON.stringify(seen), /Far Film|PO-77|1200|1Z999/);
  assert.match(JSON.stringify(serviceSolutionsForViewer(workspace(), true)), /Far Film/);
});

test("a manager's save keeps what he does not see and cannot turn the client's letter on", () => {
  const next = serviceSolutionsForViewer(workspace(), false);
  next.orders[0].materialReadiness.eta = "2027-01-06";
  next.settings.filmDelivery = { clientLetter: false };
  protectFilmOrigin(workspace(), next, false);
  assert.deepEqual(next.orders[0].materialReadiness, { ...tracker(), eta: "2027-01-06" });
  assert.deepEqual(next.settings.filmDelivery, { clientLetter: true });
  const typed: any = { orders: [{ id: "o2", materialReadiness: { stage: "order", supplier: "typed" } }], settings: { filmDelivery: { clientLetter: true } } };
  protectFilmOrigin({ orders: [{ id: "o2" }], settings: {} }, typed, false);
  assert.equal(typed.orders[0].materialReadiness.supplier, undefined);
  assert.equal(typed.settings.filmDelivery, undefined);
});

function page(role: "owner" | "manager", order: any) {
  const users = [{ id: "own", name: "Owner", role: "owner", active: true }, { id: "m1", name: "Manager", role: "manager", active: true }];
  const ctx: any = {
    db: { users, settings: {}, purchaseRequests: [], tasks: [], notifications: [], orders: [order], vendors: [] },
    state: { currentUserId: role === "owner" ? "own" : "m1", _materialTrackerOpen: order.id }, CLOSED_PROJECT_STATUSES: ["completed", "cancelled"],
    currentUser: () => users.find((user) => user.role === role), activeUsers: () => users, getUser: (id: string) => users.find((user) => user.id === id),
    getOrder: () => order, getClient: () => ({ name: "Client" }), academyEsc: (value: unknown) => String(value ?? ""),
    localDateKey: (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
  };
  vm.createContext(ctx);
  vm.runInContext(stages, ctx);
  return ctx;
}
const day = (shift: number) => { const date = new Date(); date.setDate(date.getDate() + shift); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };

test("the tracker's window has those four fields for the owner only", () => {
  const order = { id: "o1", number: "R-1", status: "installation_scheduled", materialReadiness: tracker() };
  const own = page("owner", order).materialReadinessTrackerHtml(order);
  const his = page("manager", order).materialReadinessTrackerHtml(order);
  for (const id of ["mr-supplier", "mr-po", "mr-cost", "mr-tracking"]) { assert.ok(own.includes(id), id); assert.ok(!his.includes(id), id); }
  assert.ok(his.includes("mr-eta"));
});

test("the project card says when the film comes and warns when it misses the installation", () => {
  const order = (delivery: Record<string, unknown>, install = day(9)): any => ({ id: "o1", number: "R-1", status: "installation_scheduled", installationAt: `${install}T09:00:00`, filmDelivery: { status: "transit", eta: day(3), time: "до 21:00", total: 1, arrived: 0, movedFrom: "", movedAt: "", ...delivery } });
  const html = (one: any, role: "owner" | "manager" = "manager") => page(role, one).projectFilmDeliveryHtml(one) as string;
  assert.match(html(order({})), /Плёнка в пути/);
  assert.match(html(order({}, day(3))), /data-film-delivery-tone="bad"[\s\S]*монтаж стоит на/);
  assert.match(html(order({ eta: day(4), movedFrom: day(3) })), /раньше обещали/);
  assert.match(html(order({ eta: day(-1), status: "late" })), /Плёнка задерживается/);
  assert.match(html(order({ status: "delivered", eta: day(0) })), /Плёнка приехала/);
  assert.match(html(order({ status: "waiting", eta: "" })), /даты пока нет/);
  assert.equal(html({ id: "o1", status: "new" } as any), "");
  const staged = { ...order({}, day(-5)), productionStages: [{ id: "a", serviceId: "s1", startsAt: `${day(-5)}T09:00:00`, status: "done" }, { id: "b", serviceId: "s1", startsAt: `${day(3)}T09:00:00`, status: "planned" }], serviceSchedules: [{ id: "s1", installationAt: `${day(-5)}T09:00:00` }] };
  assert.match(html(staged), /data-film-delivery-tone="bad"/, "the next stage is the installation, not the finished one");
  assert.doesNotMatch(html(order({})), /crm\/materials/, "the manager gets no way to the owner's parcels");
  assert.match(html(order({}), "owner"), /crm\/materials/);
});
