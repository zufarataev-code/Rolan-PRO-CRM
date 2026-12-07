import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { pgNotificationEvents, PG_PUSH_TYPES } from "@/features/push/events";
import { proposalListWhere } from "@/lib/operations-agent/proposals-read";
import { MCP_TOOLS } from "@/lib/mcp/tools";

import { addProposalViewedToWorkspace, PROPOSAL_VIEWED_TYPE, proposalViewedMessage, proposalViewedNotifications, type ViewedProposal } from "./viewed-notice";

const proposal: ViewedProposal = {
  proposal_id: "p1",
  deal_id: "d1",
  proposal_code: "PRC-1042",
  title: "Smart film, office",
  created_by: "maker",
  client: { name: "Jane Doe" },
  deal: { assigned_manager_id: "manager" },
};

test("first view tells the deal's manager and every owner, once each", () => {
  const rows = proposalViewedNotifications(proposal, ["owner-1", "owner-2", "manager"]);
  assert.deepEqual(rows.map((row) => row.recipient_user_id), ["manager", "owner-1", "owner-2"]);
  for (const row of rows) {
    assert.equal(row.type_key, "proposal.viewed");
    assert.equal(row.title, "Клиент открыл КП");
    assert.equal(row.message, "Jane Doe · PRC-1042 · Smart film, office");
    assert.equal(row.entity_type, "proposal");
    assert.equal(row.entity_id, "p1");
    assert.equal(row.actor_user_id, null);
  }
});

test("with no manager on the deal, whoever made the КП is told", () => {
  const rows = proposalViewedNotifications({ ...proposal, deal: { assigned_manager_id: null } }, ["owner-1"]);
  assert.deepEqual(rows.map((row) => row.recipient_user_id), ["maker", "owner-1"]);
});

test("the message never comes out empty", () => {
  assert.equal(proposalViewedMessage({ ...proposal, proposal_code: null, title: "", client: null }), "Клиент открыл ссылку на КП");
});

test("each viewed row becomes one push to its own person", () => {
  assert.ok(PG_PUSH_TYPES.includes(PROPOSAL_VIEWED_TYPE));
  const rows = proposalViewedNotifications(proposal, ["owner-1"]).map((row, index) => ({
    notification_id: `n${index}`,
    recipient_user_id: row.recipient_user_id,
    actor_user_id: row.actor_user_id,
    type_key: row.type_key,
    title: row.title,
    message: row.message,
    entity_type: row.entity_type,
  }));
  const events = pgNotificationEvents(rows, ["owner-1"]);
  assert.equal(events.length, 2);
  assert.deepEqual(events.map((event) => event.recipients), [["manager"], ["owner-1"]]);
  assert.ok(events.every((event) => event.kind === "proposal_viewed" && event.title === "Клиент открыл КП"));
});

test("the public page marks a view only once, only for a client, and never fails on the notice", () => {
  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  const fn = service.match(/export async function getPublicProposal[\s\S]*?\n}\n/)?.[0] ?? "";
  assert.match(fn, /countAsClientView !== false/);
  assert.match(fn, /updateMany\([\s\S]*client_viewed_at: null/);
  assert.match(fn, /marked\.count !== 1/);
  assert.match(fn, /if \(firstView\)[\s\S]*notifyProposalViewed\(proposal\)\.catch/);
  // The notice is sent after the transaction, not inside it.
  assert.ok(fn.indexOf("notifyProposalViewed") > fn.lastIndexOf("return true;"));

  for (const file of ["app/proposal/[accessToken]/page.tsx", "app/api/public/proposals/[accessToken]/route.ts"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /isCrmEmployeeViewing\(\)/, file);
    assert.match(source, /countAsClientView: !/, file);
  }
});

test("the AI gateway can read which КП the client opened, read-only", () => {
  const tool = MCP_TOOLS.find((item) => item.name === "list_proposals");
  assert.ok(tool);
  assert.equal(tool.write, false);
  assert.deepEqual(proposalListWhere({ viewed: "yes" }, null), {
    AND: [{ OR: [{ sent_at: { not: null } }, { status: { not: "draft" } }] }, { client_viewed_at: { not: null } }],
  });
  assert.deepEqual(proposalListWhere({ viewed: "no", include_drafts: true }, "m1"), {
    AND: [{ client_viewed_at: null }, { OR: [{ deal: { assigned_manager_id: "m1" } }, { created_by: "m1" }] }],
  });
});

test("the working CRM's bell gets the notice for the project's manager and the owners, once", () => {
  const payload: Record<string, any> = {
    orders: [{ id: "o1", number: "R-261207-1", managerId: "u_mgr" }],
    users: [
      { id: "u_mgr", role: "manager" },
      { id: "u_own", role: "owner" },
      { id: "u_old", role: "owner", active: false },
      { id: "u_inst", role: "installer" },
    ],
    notifications: [{ id: "keep", userId: "u_inst" }],
  };
  const input = { proposalId: "p1", legacyOrderId: "o1", managerLegacyIds: ["u_gone"], message: "Jane Doe · PRC-1042", now: new Date("2026-12-07T19:00:00Z") };
  assert.equal(addProposalViewedToWorkspace(payload, input), 2);
  assert.deepEqual(payload.notifications.slice(1).map((n: any) => [n.userId, n.title, n.body, n.link, n.readAt]), [
    ["u_mgr", "Клиент открыл КП", "R-261207-1 · Jane Doe · PRC-1042", "#/order/o1", null],
    ["u_own", "Клиент открыл КП", "R-261207-1 · Jane Doe · PRC-1042", "#/order/o1", null],
  ]);
  // Seen again: nothing new, so nothing to save.
  assert.equal(addProposalViewedToWorkspace(payload, input), 0);
  assert.equal(payload.notifications.length, 3);
});

test("without a project in the working CRM, the КП's manager (by legacy id) and owners still get it", () => {
  const payload: Record<string, any> = { orders: [], users: [{ id: "u_mgr", role: "manager" }, { id: "u_own", role: "owner" }] };
  const added = addProposalViewedToWorkspace(payload, { proposalId: "p2", legacyOrderId: null, managerLegacyIds: ["u_mgr"], message: "Jane", now: new Date() });
  assert.equal(added, 2);
  assert.ok(payload.notifications.every((n: any) => n.link === ""));
});
