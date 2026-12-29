import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync(
  join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"),
  "utf8",
);

function visibilityContext() {
  const start = html.indexOf("function orderUserCanManage");
  const end = html.indexOf("const ORDER_FINANCIAL_TIMELINE_KEYS", start);

  assert.notEqual(start, -1, "visibility helpers must exist in legacy CRM");
  assert.notEqual(end, -1, "visibility helper boundary must exist");

  const context = vm.createContext({
    db: {
      orders: [
        { id: "owner-order", clientId: "client-a", managerId: "manager-a" },
        { id: "other-order", clientId: "client-b", managerId: "manager-b" },
        {
          id: "field-order",
          clientId: "client-c",
          managerId: "manager-b",
          measurerId: "measurer-a",
          installerIds: ["installer-a"],
        },
        { id: "unassigned", clientId: "client-d", managerId: null },
      ],
      clients: [
        { id: "client-a" },
        { id: "client-b" },
        { id: "client-c" },
        { id: "client-d" },
      ],
    },
    currentUser: () => null,
  });

  vm.runInContext(`${html.slice(start, end)}\nthis.visibility = { orderUserCanAccess, orderUserCanSeeSchedule, orderUserCanSeeMoney, orderUserCanViewProposal, visibleOrdersForUser, visibleClientsForUser };`, context);
  return context.visibility as {
    orderUserCanAccess: (order: unknown, user: unknown) => boolean;
    orderUserCanSeeSchedule: (order: unknown, user: unknown) => boolean;
    orderUserCanSeeMoney: (order: unknown, user: unknown) => boolean;
    orderUserCanViewProposal: (order: unknown, user: unknown) => boolean;
    visibleOrdersForUser: (user: unknown) => Array<{ id: string }>;
    visibleClientsForUser: (user: unknown) => Array<{ id: string }>;
  };
}

test("owner sees every order, including unassigned work", () => {
  const visibility = visibilityContext();
  const orders = visibility.visibleOrdersForUser({ id: "owner", role: "owner" });

  assert.deepEqual(orders.map((order) => order.id), [
    "owner-order",
    "other-order",
    "field-order",
    "unassigned",
  ]);
});

test("manager sees only orders assigned to that manager and their clients", () => {
  const visibility = visibilityContext();
  const manager = { id: "manager-a", role: "manager" };

  assert.deepEqual(
    visibility.visibleOrdersForUser(manager).map((order) => order.id),
    ["owner-order"],
  );
  assert.deepEqual(
    visibility.visibleClientsForUser(manager).map((client) => client.id),
    ["client-a"],
  );
});

test("every manager sees the schedule of every project, and still opens only his own", () => {
  const visibility = visibilityContext();
  const order = { managerId: "manager-b", measurerId: "measurer-a", installerIds: ["installer-a"] };
  const manager = { id: "manager-a", role: "manager" };

  assert.equal(visibility.orderUserCanSeeSchedule(order, manager), true);
  assert.equal(visibility.orderUserCanAccess(order, manager), false);
  assert.equal(visibility.orderUserCanSeeMoney(order, manager), false);
  assert.equal(visibility.orderUserCanSeeSchedule(order, { id: "measurer-b", role: "measurer" }), false);
  assert.equal(visibility.orderUserCanSeeSchedule(order, { id: "installer-b", role: "installer" }), false);
});

test("field roles see only explicitly assigned work", () => {
  const visibility = visibilityContext();
  const fieldOrder = { managerId: "manager-b", measurerId: "measurer-a", installerIds: ["installer-a"] };

  assert.equal(visibility.orderUserCanAccess(fieldOrder, { id: "measurer-a", role: "measurer" }), true);
  assert.equal(visibility.orderUserCanAccess(fieldOrder, { id: "measurer-b", role: "measurer" }), false);
  assert.equal(visibility.orderUserCanAccess(fieldOrder, { id: "installer-a", role: "installer" }), true);
  assert.equal(visibility.orderUserCanAccess(fieldOrder, { id: "installer-b", role: "installer" }), false);
});

test("surveyors and installers never see project financial totals", () => {
  const visibility = visibilityContext();
  const fieldOrder = { managerId: "manager-a", measurerId: "measurer-a", installerIds: ["installer-a"] };

  assert.equal(visibility.orderUserCanSeeMoney(fieldOrder, { id: "owner", role: "owner" }), true);
  assert.equal(visibility.orderUserCanSeeMoney(fieldOrder, { id: "manager-a", role: "manager" }), true);
  assert.equal(visibility.orderUserCanSeeMoney(fieldOrder, { id: "manager-b", role: "manager" }), false);
  assert.equal(visibility.orderUserCanSeeMoney(fieldOrder, { id: "measurer-a", role: "measurer" }), false);
  assert.equal(visibility.orderUserCanSeeMoney(fieldOrder, { id: "installer-a", role: "installer" }), false);
  assert.equal(visibility.orderUserCanViewProposal(fieldOrder, { id: "owner", role: "owner" }), true);
  assert.equal(visibility.orderUserCanViewProposal(fieldOrder, { id: "manager-a", role: "manager" }), true);
  assert.equal(visibility.orderUserCanViewProposal(fieldOrder, { id: "installer-a", role: "installer" }), false);
});

test("field-role calendar and proposal actions keep project totals hidden", () => {
  assert.doesNotMatch(html, /function renderCalendarSummary/);
  assert.match(html, /class="calendar-period-count">\$\{periodEvents\.length\}/);
  assert.match(html, /function openProfessionalKP\(oid\)[\s\S]*?if \(!orderUserCanViewProposal\(o\)\)/);
  assert.match(html, /function printProposal\(oid\)[\s\S]*?if \(!orderUserCanViewProposal\(o\)\)/);
  assert.match(html, /async function generatePremiumProposal\(orderId\)[\s\S]*?if \(!orderUserCanViewProposal\(order\)\)/);
  assert.match(html, /function openPremiumProposalManagerModal\(token\)[\s\S]*?if \(!orderUserCanViewProposal\(order\)\)/);
});

test("installer order workspace exposes only the technical sheet", () => {
  assert.match(html, /function installerOrderPrimaryAction\(o\)/);
  assert.match(html, /function renderInstallerTechnicalWorkspace\(o, c, u\)/);
  // Owner, 2026-10-24: the installer sees his own pay, not a note about access.
  // The installer's own share, from the same count as «Зарплата»; an unclosed project shows «ожидает закрытия», not a sum.
  assert.match(html, /Ваша выплата: <b>&nbsp;\$\{\(\(\) => \{ const s = typeof installerPayStatus === 'function' \? installerPayStatus\(o, u\?\.id\) : \{ amount: orderInstallerPayoutPerPerson\(o, u\?\.id\) \}; return s\.pending \? academyEsc\(s\.label\) : fmtMoney\(s\.amount\); \}\)\(\)\}<\/b>/);
  assert.match(html, /installerPayBreakdownHtml\(o, u\?\.id\)/);
  assert.match(html, /function renderOrderDetails\(id\)[\s\S]*?if \(u\.role === 'installer'\) \{[\s\S]*?return renderInstallerTechnicalWorkspace\(o, c, u\);/);
  // The task card has one next step (the same as inside the project), the sheet and a call.
  assert.match(html, /const next = installerOrderPrimaryAction\(o\);/);
  assert.match(html, /<button class="btn-ghost" onclick="openOrder\('\$\{o\.id\}'\)">ТЗ-лист<\/button>/);
  assert.match(html, /viewer && !orderUserCanViewProposal\(proposalOrder, viewer\)/);
  assert.match(html, /Мои расценки/);
  assert.match(html, /Стоимость заказа для клиента и маржа компании скрыты/);
});

test("manager-facing surfaces use the shared visibility helpers", () => {
  assert.match(html, /function renderManagerDashboard\(\)[\s\S]*?const orders = visibleOrdersForUser\(u\);/);
  assert.match(html, /function renderOrders\(\)[\s\S]*?const filtered = visibleOrdersForUser\(u\)/);
  assert.match(html, /function crmGlobalSearchHits\(q\)[\s\S]*?const orders = visibleOrdersForUser\(\)\.filter/);
  assert.match(html, /function renderGlobalSearch\(\)[\s\S]*?crmGlobalSearchHits\(q\)/);
  assert.match(html, /function orderMatchesCalendarRole[\s\S]*?if \(!orderUserCanSeeSchedule\(o, u\)\) return false;/);
  assert.match(html, /function orderUserCanSeeSchedule[\s\S]*?user\.role === 'owner' \|\| user\.role === 'manager'/);
});
