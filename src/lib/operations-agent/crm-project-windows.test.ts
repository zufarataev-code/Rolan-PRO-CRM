import assert from "node:assert/strict";
import test from "node:test";

import { mcpToolListing, MCP_TOOLS } from "@/lib/mcp/tools";
import { isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

import { planCrmProjectWindows, windowsTotals } from "./crm-project-windows";

type Row = Record<string, any>;

const inch = 25.4;
const win = (id: string, w: number, h: number, qty: number, extra: Row = {}) => ({ id, name: id, width: w * inch, height: h * inch, qty, winType: "single_hung", ...extra });

const workspace = (order: Row = {}): Row => ({
  users: [
    { id: "u_o1", name: "Zufar", role: "owner" },
    { id: "u_m1", name: "Danil", role: "manager" },
  ],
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
          { id: "r1", name: "1. Гостиная", note: "keep", windows: [win("w1", 30, 50, 1, { filmType: "SR PS 8", glassType: "double" }), win("w2", 60, 80, 3)] },
          { id: "r2", name: "2. Спальня", windows: [win("w3", 11, 16, 16)] },
          { id: "r3", name: "3. Гараж", windows: [win("w4", 100, 100, 2)] },
        ],
      },
      timeline: [],
      ...order,
    },
  ],
  archivedOrders: [{ id: "o9", number: "R-261001-001", clientId: "c1", status: "completed" }],
});

// The owner's list for R-261218-477, 2026-12-18: W×H inches × count.
const CHANG: Array<[number, number, number]> = [
  [30, 50, 1], [30, 20, 1], [11, 16, 16], [9, 19, 32], [8, 30, 4], [8, 20, 12], [14, 16, 12], [11, 15, 48], [8, 15, 24], [42, 48, 1],
];
const rowsOf = (list: Array<[number, number, number]>) => list.map(([width_in, height_in, qty]) => ({ width_in, height_in, qty }));
const input = { scope: null, source: "claude" };
const NOW = new Date("2026-12-18T20:00:00.000Z");

test("the owner's list for Chang comes to 151 panes and 199.81 sq ft, and the extra windows are gone", () => {
  const plan = planCrmProjectWindows(workspace(), {
    project: "R-261218-477",
    rooms: [
      { name: "Гостиная", windows: rowsOf(CHANG.slice(0, 2)) },
      { name: "Спальня", windows: rowsOf(CHANG.slice(2)) },
    ],
  }, input, NOW);
  assert.ok(plan.ok && plan.changed);
  if (!plan.ok || !plan.changed) return;
  const order = plan.order as Row;
  const rooms = order.measurements.rooms;
  assert.deepEqual(windowsTotals(rooms), { rooms: 2, rows: 10, panes: 151, sqft: 199.81 });
  // Rooms keep their id and name; the garage, not given, is gone.
  assert.deepEqual(rooms.map((room: Row) => [room.id, room.name, room.note]), [["r1", "1. Гостиная", "keep"], ["r2", "2. Спальня", undefined]]);
  assert.deepEqual(plan.removedRooms, ["3. Гараж"]);
  // The same glass keeps its id and film; a new size is one pane of its own.
  const [first, second] = rooms[0].windows;
  assert.equal(first.id, "w1");
  assert.equal(first.filmType, "SR PS 8");
  assert.equal(first.glassType, "double");
  assert.equal(first.width, 762);
  assert.equal(first.height, 1270);
  assert.notEqual(second.id, "w2");
  assert.equal(second.winType, "picture");
  assert.equal(second.panels.length, 1);
  assert.equal(second.measureScope, "protective_film");
  assert.equal(rooms[1].windows[0].id, "w3");
  assert.equal(second.verificationStatus, "VERIFIED");
  // The old windows are kept, and the history says what changed without writing to the client.
  assert.equal(order.windowsReplaced.length, 1);
  assert.equal(order.windowsReplaced[0].rooms.length, 3);
  const last = order.timeline.at(-1);
  assert.equal(last.key, "ai_gateway_edit");
  assert.match(last.note, /стало 151 стёкол, 199\.81 кв\. фт/);
  assert.match(last.note, /клиенту ничего не отправлено/);
});

test("dry run shows the windows and the totals and writes nothing", () => {
  const ws = workspace();
  const look = planCrmProjectWindows(ws, { project: "R-261218-477", dry_run: true }, input, NOW);
  assert.ok(look.ok && !look.changed);
  if (!look.ok) return;
  assert.deepEqual(windowsTotals(look.before), windowsTotals(look.after));
  const plan = planCrmProjectWindows(ws, { project: "R-261218-477", dry_run: true, rooms: [{ name: "Гостиная", windows: rowsOf(CHANG) }] }, input, NOW);
  assert.ok(plan.ok && !plan.changed);
  if (!plan.ok) return;
  assert.equal(windowsTotals(plan.after).panes, 151);
  assert.equal(ws.orders[0].measurements.rooms.length, 3);
});

test("the same windows again change nothing", () => {
  const plan = planCrmProjectWindows(workspace(), {
    project: "R-261218-477",
    rooms: [
      { name: "Гостиная", windows: [{ width_in: 30, height_in: 50, qty: 1, type: "single_hung" }, { width_in: 60, height_in: 80, qty: 3, type: "single_hung" }] },
      { name: "Спальня", windows: [{ width_in: 11, height_in: 16, qty: 16, type: "single_hung" }] },
      { name: "Гараж", windows: [{ width_in: 100, height_in: 100, qty: 2, type: "single_hung" }] },
    ],
  }, input, NOW);
  assert.ok(plan.ok && !plan.changed);
});

test("refused once the price stands on the windows, in the archive, for another manager's key, and on bad sizes", () => {
  const rooms = [{ name: "Гостиная", windows: rowsOf(CHANG.slice(0, 1)) }];
  const accepted = planCrmProjectWindows(workspace({ status: "proposal_accepted" }), { project: "R-261218-477", rooms }, input, NOW);
  assert.equal(accepted.ok ? "" : accepted.code, "forbidden");
  const archived = planCrmProjectWindows(workspace(), { project: "R-261001-001", rooms }, input, NOW);
  assert.equal(archived.ok ? "" : archived.code, "forbidden");
  const other = planCrmProjectWindows(workspace(), { project: "R-261218-477", rooms }, { scope: ["u_m2"], source: "chatgpt" }, NOW);
  assert.equal(other.ok ? "" : other.code, "forbidden");
  for (const bad of [{ width_in: 0, height_in: 10 }, { width_in: 10, height_in: 10, qty: 1.5 }, { width_in: 900, height_in: 10 }, { width_in: 10, height_in: 10, type: "<b>" }]) {
    const plan = planCrmProjectWindows(workspace(), { project: "R-261218-477", rooms: [{ name: "Гостиная", windows: [bad] }] }, input, NOW);
    assert.equal(plan.ok ? "" : plan.code, "invalid_payload");
  }
  const empty = planCrmProjectWindows(workspace(), { project: "R-261218-477" }, input, NOW);
  assert.equal(empty.ok ? "" : empty.code, "invalid_payload");
  const twice = planCrmProjectWindows(workspace(), { project: "R-261218-477", rooms: [...rooms, ...rooms] }, input, NOW);
  assert.equal(twice.ok ? "" : twice.code, "invalid_payload");
});

test("the gateway lists replace_crm_project_windows as a write tool", () => {
  assert.ok(isOperationsAgentWriteAction("replace_crm_project_windows"));
  const tool = MCP_TOOLS.find((item) => item.name === "replace_crm_project_windows");
  assert.ok(tool?.write);
  assert.ok(mcpToolListing(true).some((item: { name: string }) => item.name === "replace_crm_project_windows"));
  assert.ok(!mcpToolListing(false).some((item: { name: string }) => item.name === "replace_crm_project_windows"));
});

test("flat rows with a room each give the same result as rooms, and the tool schema stays shallow", () => {
  const flat = [
    ...rowsOf(CHANG.slice(0, 2)).map((row) => ({ room: "Гостиная", ...row })),
    ...rowsOf(CHANG.slice(2)).map((row) => ({ room: "Спальня", ...row })),
  ];
  const plan = planCrmProjectWindows(workspace(), { project: "R-261218-477", windows: flat }, input, NOW);
  assert.ok(plan.ok && plan.changed);
  if (!plan.ok || !plan.changed) return;
  const rooms = ((plan.order as Row).measurements as Row).rooms as Row[];
  assert.deepEqual(windowsTotals(rooms), { rooms: 2, rows: 10, panes: 151, sqft: 199.81 });
  assert.equal(rooms[0].id, "r1");

  const noRoom = planCrmProjectWindows(workspace(), { project: "R-261218-477", windows: rowsOf(CHANG) }, input, NOW);
  assert.ok(noRoom.ok && noRoom.changed);
  if (!noRoom.ok || !noRoom.changed) return;
  assert.deepEqual(((noRoom.order as Row).measurements as Row).rooms.map((room: Row) => room.name), ["Окна"]);

  const depth = (value: unknown): number => (value && typeof value === "object" ? 1 + Math.max(0, ...Object.values(value).map(depth)) : 0);
  const tool = mcpToolListing(true).find((item) => item.name === "replace_crm_project_windows");
  assert.ok(tool);
  assert.ok(depth(tool.inputSchema) <= 7, "the schema is no deeper than the other write tools");
  assert.ok(tool.description.length < 843, "shorter than update_crm_project, the longest tool the app shows");
});
