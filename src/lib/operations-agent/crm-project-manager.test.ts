import assert from "node:assert/strict";
import test from "node:test";

import { mcpToolListing, MCP_TOOLS } from "@/lib/mcp/tools";
import { isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

import { findFilm, planEditWindow, planProposal, planSetFilm } from "./crm-project-manager";

type Row = Record<string, any>;

const inch = 25.4;
const win = (id: string, w: number, h: number, qty: number, extra: Row = {}) => ({ id, name: id, width: w * inch, height: h * inch, qty, winType: "picture", ...extra });

const workspace = (order: Row = {}, extra: Row = {}): Row => ({
  users: [
    { id: "u_o1", name: "Zufar", role: "owner" },
    { id: "u_m1", name: "Danil", role: "manager" },
  ],
  settings: {
    catalog: [
      { id: "f_sp05", brand: "Rolan PRO", model: "Magnitronic SP-05", category: "protective", retailPerSqft: 12 },
      { id: "f_sp08", brand: "Rolan PRO", model: "Magnitronic SP-08", category: "protective", retailPerSqft: 14 },
      { id: "f_old", brand: "Rolan PRO", model: "Old SP-01", category: "protective", archived: true },
    ],
  },
  clients: [{ id: "c1", firstName: "Chang", name: "Chang", phone: "(626) 555-0101" }],
  orders: [
    {
      id: "o1",
      number: "R-261218-477",
      clientId: "c1",
      status: "measurement_done",
      managerId: "u_m1",
      serviceType: "protective_film",
      measurements: {
        rooms: [
          { id: "r1", name: "Гостиная", windows: [win("w1", 30, 50, 1), win("w2", 30, 20, 1)] },
          { id: "r2", name: "Спальня", windows: [win("w3", 11, 16, 16)] },
        ],
      },
      timeline: [],
      ...order,
    },
  ],
  archivedOrders: [],
  proposals: [],
  ...extra,
});

const input = { scope: null, source: "claude" };
const NOW = new Date("2026-12-18T22:00:00.000Z");
const orderOf = (payload: Row) => payload.orders[0];
const windowsOf = (payload: Row) => orderOf(payload).measurements.rooms.flatMap((room: Row) => room.windows);

test("edit_crm_project_window adds a window to a new room and notes it", () => {
  const plan = planEditWindow(workspace(), { project: "R-261218-477", op: "add", room: "Кухня", width_in: 42, height_in: 48, qty: 2, film: "SP-05" }, input, NOW);
  assert.ok(plan.ok && plan.changed && plan.payload);
  if (!plan.ok || !plan.payload) return;
  const kitchen = orderOf(plan.payload).measurements.rooms.find((room: Row) => room.name === "Кухня");
  assert.equal(kitchen.windows.length, 1);
  assert.equal(kitchen.windows[0].qty, 2);
  assert.equal(kitchen.windows[0].catalogId, "f_sp05");
  assert.equal(kitchen.windows[0].verificationStatus, "VERIFIED");
  assert.match(orderOf(plan.payload).timeline.at(-1).note, /Добавлено окно/);
});

test("edit_crm_project_window changes size and moves a window, and keeps its id", () => {
  const plan = planEditWindow(workspace(), { project: "R-261218-477", op: "change", window: "w2", width_in: 9, height_in: 19, qty: 32, room: "Спальня" }, input, NOW);
  assert.ok(plan.ok && plan.payload);
  if (!plan.ok || !plan.payload) return;
  const rooms = orderOf(plan.payload).measurements.rooms;
  assert.equal(rooms[0].windows.length, 1);
  const moved = rooms[1].windows.find((item: Row) => item.id === "w2");
  assert.equal(moved.qty, 32);
  assert.equal(Math.round(moved.width / inch), 9);
});

test("edit_crm_project_window removes a window and keeps it saved; dry_run writes nothing", () => {
  const dry = planEditWindow(workspace(), { project: "R-261218-477", op: "remove", window: "w1", dry_run: true }, input, NOW);
  assert.ok(dry.ok && !dry.changed && !dry.payload);
  const plan = planEditWindow(workspace(), { project: "R-261218-477", op: "remove", window: "w1" }, input, NOW);
  assert.ok(plan.ok && plan.payload);
  if (!plan.ok || !plan.payload) return;
  assert.deepEqual(windowsOf(plan.payload).map((item: Row) => item.id), ["w2", "w3"]);
  assert.equal(orderOf(plan.payload).windowsRemoved[0].window.id, "w1");
});

test("windows are locked once the proposal is accepted", () => {
  const plan = planEditWindow(workspace({ status: "proposal_accepted" }), { project: "R-261218-477", op: "remove", window: "w1" }, input, NOW);
  assert.ok(!plan.ok && plan.code === "forbidden");
});

test("set_crm_project_film on the whole project, a room, or windows", () => {
  const whole = planSetFilm(workspace(), { project: "R-261218-477", film: "Rolan PRO Magnitronic SP-08" }, input, NOW);
  assert.ok(whole.ok && whole.payload);
  if (!whole.ok || !whole.payload) return;
  assert.ok(windowsOf(whole.payload).every((item: Row) => item.catalogId === "f_sp08" && item.filmFrom === "project"));
  assert.equal(orderOf(whole.payload).projectFilmByScope.protective_film, "f_sp08");
  const room = planSetFilm(workspace(), { project: "R-261218-477", film: "f_sp05", room: "Спальня" }, input, NOW);
  assert.ok(room.ok && room.payload);
  if (!room.ok || !room.payload) return;
  assert.deepEqual(windowsOf(room.payload).map((item: Row) => item.catalogId ?? null), [null, null, "f_sp05"]);
});

test("findFilm never guesses between two films and skips archived ones", () => {
  assert.match(findFilm(workspace(), "Magnitronic").problem || "", /Several/);
  assert.match(findFilm(workspace(), "SP-01").problem || "", /No film/);
  assert.equal(findFilm(workspace(), "sp 05").film?.id, "f_sp05");
});

test("create_crm_proposal makes a Draft version with rooms left out, payment and hidden sizes", () => {
  const plan = planProposal(
    workspace(),
    { project: "R-261218-477", exclude_windows: ["w2"], film: "SP-05", payment: "deposit_10", hide_sizes: true, expires_days: 7 },
    input,
    "create",
    NOW,
  );
  assert.ok(plan.ok && plan.payload);
  if (!plan.ok || !plan.payload) return;
  const prop = (plan.payload as Row).proposals[0];
  assert.equal(prop.status, "Draft");
  assert.equal(prop.version, 1);
  assert.equal(prop.orderId, "o1");
  assert.equal(prop.selections.windows.w2, false);
  assert.equal(prop.selections.products.w1, "f_sp05");
  assert.equal(prop.selections.paymentMode, "pct10");
  assert.equal(prop.expiresAt, "2026-12-25T22:00:00.000Z");
  assert.equal(orderOf(plan.payload).kpHideSizes, true);
  assert.equal((plan.detail as Row).included.panes, 17);
});

test("update_crm_proposal changes a draft, refuses one the client has; create then makes v2", () => {
  const draft = { id: "pp_1", token: "pp_x", orderId: "o1", version: 1, status: "Draft", selections: { rooms: {}, windows: {}, products: {}, services: {}, paymentMode: "pct50" } };
  const plan = planProposal(workspace({}, { proposals: [draft] }), { project: "R-261218-477", payment: "custom", custom_deposit: 500 }, input, "update", NOW);
  assert.ok(plan.ok && plan.payload);
  if (!plan.ok || !plan.payload) return;
  assert.equal((plan.payload as Row).proposals.length, 1);
  assert.equal((plan.payload as Row).proposals[0].selections.paymentMode, "custom");
  assert.equal((plan.payload as Row).proposals[0].selections.customDeposit, 500);

  const sent = { ...draft, status: "Viewed" };
  const refused = planProposal(workspace({}, { proposals: [sent] }), { project: "R-261218-477", hide_sizes: true }, input, "update", NOW);
  assert.ok(!refused.ok && refused.code === "forbidden");
  const next = planProposal(workspace({}, { proposals: [sent] }), { project: "R-261218-477" }, input, "create", NOW);
  assert.ok(next.ok && next.payload);
  if (!next.ok || !next.payload) return;
  assert.equal((next.payload as Row).proposals[1].version, 2);
  assert.equal((next.payload as Row).proposals[1].previousProposalId, "pp_1");

  const signed = { ...draft, status: "Accepted" };
  const locked = planProposal(workspace({}, { proposals: [signed] }), { project: "R-261218-477" }, input, "create", NOW);
  assert.ok(!locked.ok && locked.code === "forbidden");
});

test("the new actions are write actions with flat, short schemas", () => {
  const depth = (value: unknown): number => (value && typeof value === "object" ? 1 + Math.max(0, ...Object.values(value).map(depth)) : 0);
  for (const name of ["edit_crm_project_window", "set_crm_project_film", "create_crm_proposal", "update_crm_proposal", "publish_crm_proposal"]) {
    assert.ok(isOperationsAgentWriteAction(name), name);
    const tool = MCP_TOOLS.find((item) => item.name === name);
    assert.ok(tool, name);
    assert.ok(depth(tool!.inputSchema) <= 7, `${name} depth`);
    assert.ok(tool!.description.length < 843, `${name} description`);
    assert.ok(mcpToolListing(true).some((item: Row) => item.name === name));
    assert.ok(!mcpToolListing(false).some((item: Row) => item.name === name));
  }
});

test("a new size clears the empty-size marks and reopens an approved calculation", () => {
  const payload = workspace({
    projectEstimateApprovedAt: "2026-12-18T19:00:00.000Z",
    projectEstimateSnapshot: { lines: [{ id: "l1" }] },
    projectEstimateFingerprint: "fp",
    productionReadyAt: "2026-12-18T19:10:00.000Z",
  });
  payload.orders[0].measurements.rooms[0].windows[0].sizePlaceholder = { width: true, height: true };
  const plan = planEditWindow(payload, { project: "R-261218-477", op: "change", window: "w1", width_in: 31, height_in: 51 }, input, NOW);
  assert.ok(plan.ok && plan.payload);
  if (!plan.ok || !plan.payload) return;
  const order = orderOf(plan.payload);
  assert.equal(order.measurements.rooms[0].windows[0].sizePlaceholder, undefined);
  assert.equal(order.projectEstimateApprovedAt, null);
  assert.equal(order.projectEstimateFingerprint, null);
  assert.deepEqual(order.projectEstimateLastSnapshot, { lines: [{ id: "l1" }] });
  assert.equal(order.productionReadyAt, null);
  assert.equal(order.timeline.at(-1).key, "project_estimate_reopened");
});

test("a new count alone keeps the measured panels", () => {
  const panels = [{ id: "p1", label: "Top", width: 300, height: 400 }, { id: "p2", label: "Bottom", width: 300, height: 500 }];
  const payload = workspace();
  payload.orders[0].measurements.rooms[0].windows[0] = win("w1", 30, 50, 1, { winType: "double_hung", panels, panelsAuto: false });
  const plan = planEditWindow(payload, { project: "R-261218-477", op: "change", window: "w1", qty: 4 }, input, NOW);
  assert.ok(plan.ok && plan.payload);
  if (!plan.ok || !plan.payload) return;
  const changed = windowsOf(plan.payload)[0];
  assert.equal(changed.qty, 4);
  assert.deepEqual(changed.panels, panels);
  assert.equal(changed.panelsAuto, false);
});
