import assert from "node:assert/strict";
import test from "node:test";

import { activePortalToken, findClientByCabinetCode, findClientByPortalToken, hashCabinetCode, issueCabinetCode, issuePortalAccess, readCabinetSession, signCabinetSession } from "./access";
import { applyBuildingToOrder, buildingCards, normalizeBuilding } from "./buildings";
import { buildClientCabinetView, orderAmount, orderSqft } from "./model";
import { clientEligibleForCabinet, DEFAULT_CABINET_SETTINGS, readCabinetSettings, writeCabinetSettings } from "./settings";

const secret = "test-secret-for-cabinet-codes";

const client = {
  id: "c-reg",
  name: "Harbor Management",
  companyName: "Harbor Management",
  accountType: "b2b",
  relationshipType: "regular",
  phone: "+13105550100",
  email: "office@example.test",
  referralCode: "HAR-1001",
  contacts: [{ name: "Alex Rivera", role: "Property manager", phone: "+13105550101", email: "alex@example.test" }],
  addresses: [{ id: "a1", label: "Tower", address: "100 Test Plaza, Los Angeles, CA 90017" }],
  bonusLedger: [
    { id: "b1", at: "2026-12-01T12:00:00Z", kind: "accrued", amount: 150, note: "Referral", by: "owner" },
    { id: "b2", at: "2026-12-10T12:00:00Z", kind: "paid", amount: 50, note: "Paid by owner", by: "owner" },
  ],
};

const order = {
  id: "o1",
  number: "R-TEST-101",
  clientId: "c-reg",
  status: "completed",
  createdAt: "2026-11-02T12:00:00Z",
  installationDoneAt: "2026-11-20T18:00:00Z",
  actSignedAt: "2026-11-21T18:00:00Z",
  address: "100 Test Plaza, Los Angeles, CA 90017",
  addressUnit: "Suite 400",
  buildingId: "bld-1",
  serviceTypes: ["solar_film"],
  extraServices: [{ label: "Solar film" }],
  paid: 2880,
  payments: [{ amount: 1440, date: "2026-11-10", method: "zelle" }, { amount: 1440, date: "2026-11-22", method: "check" }],
  photos: [{ url: "/demo/after.jpg", category: "after" }],
  materialCost: 900,
  installerCost: 400,
  measurements: { rooms: [{ windows: [{ width: 1219, height: 1524, qty: 12, pricePerSqft: 12 }] }] },
};

const payload = {
  settings: {},
  clients: [client, { id: "c-ref", name: "Invited", referredBy: "c-reg" }],
  orders: [order, { id: "draft", clientId: "c-reg", quickEntryDraft: true, status: "completed" }],
  servicedBuildings: [{ id: "bld-1", name: "Test Plaza", type: "business_center", address: "100 Test Plaza, Los Angeles, CA 90017", managerClientId: "c-reg", exclusive: true, units: ["Suite 400"], contractFrom: "2026-01-01", contractTo: "2027-01-01" }],
};

test("cabinet settings ship off and stay configurable", () => {
  assert.equal(DEFAULT_CABINET_SETTINGS.enabled, false);
  assert.equal(readCabinetSettings({ settings: {} }).enabled, false);
  assert.equal(readCabinetSettings({ settings: { clientCabinet: { enabled: true, linkHours: 24 } } }).enabled, true);
  assert.equal(readCabinetSettings({ settings: { clientCabinet: { enabled: true, linkHours: 24 } } }).linkHours, 24);
  const next = writeCabinetSettings({ settings: {} }, { enabled: false, codeMinutes: 15 });
  assert.equal(readCabinetSettings(next).codeMinutes, 15);
  assert.equal(readCabinetSettings(next).enabled, false);
});

test("only regular or B2B clients are eligible by default", () => {
  const settings = readCabinetSettings({ settings: {} });
  assert.equal(clientEligibleForCabinet(client, settings), true);
  assert.equal(clientEligibleForCabinet({ accountType: "b2c", relationshipType: "one_time" }, settings), false);
});

test("magic link and code open only the matching client card", () => {
  const settings = { ...DEFAULT_CABINET_SETTINGS, enabled: true };
  const issued = issuePortalAccess(client, "owner", false, new Date("2026-12-29T12:00:00Z"));
  const token = activePortalToken(issued, settings, new Date("2026-12-29T13:00:00Z"));
  assert.ok(token);
  assert.equal(findClientByPortalToken([issued], token!, settings)?.id, "c-reg");
  const coded = issueCabinetCode(issued, "owner", settings, secret, new Date("2026-12-29T12:00:00Z"));
  assert.equal(coded.code.length, 6);
  assert.equal(findClientByCabinetCode([coded.client], coded.code, secret, new Date("2026-12-29T12:10:00Z"))?.id, "c-reg");
  assert.equal(findClientByCabinetCode([coded.client], coded.code, secret, new Date("2026-12-30T12:00:00Z")), null);
  assert.equal(hashCabinetCode(coded.code, secret), (coded.client.cabinetLogin as { codeHash: string }).codeHash);
});

test("cabinet session is signed and expires", () => {
  const token = signCabinetSession("c-reg", secret, 2, new Date("2026-12-29T12:00:00Z"));
  assert.equal(readCabinetSession(token, secret, new Date("2026-12-29T13:00:00Z"))?.clientId, "c-reg");
  assert.equal(readCabinetSession(token, secret, new Date("2026-12-29T15:00:00Z")), null);
});

test("client cabinet shows work, orders and bonuses without internal costs", () => {
  const view = buildClientCabinetView(payload, client, [normalizeBuilding(payload.servicedBuildings[0])]);
  assert.equal(view.timeline.length, 1);
  assert.equal(view.timeline[0].sqft > 0, true);
  assert.equal(view.timeline[0].actSigned, true);
  assert.equal(view.timeline[0].photos[0].url, "/demo/after.jpg");
  assert.ok(Math.abs(view.orders[0].amount - 2880) < 2, `amount ${view.orders[0].amount}`);
  assert.equal(view.orders[0].paid, 2880);
  assert.equal(view.bonuses.accrued, 150);
  assert.equal(view.bonuses.paid, 50);
  assert.equal(view.bonuses.balance, 100);
  assert.equal(view.bonuses.invited, 1);
  assert.equal(view.contacts.some((item) => item.role === "Property manager"), true);
  const dumped = JSON.stringify(view);
  assert.doesNotMatch(dumped, /materialCost|installerCost|profit|margin|payroll/i);
});

test("serviced building totals count linked projects only", () => {
  const cards = buildingCards(payload, true);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].projects, 1);
  assert.equal(cards[0].sqft, orderSqft(order));
  assert.equal(cards[0].revenue, orderAmount(order));
  const linked = applyBuildingToOrder({ id: "o2" }, cards[0], "Suite 12");
  assert.equal(linked.buildingId, "bld-1");
  assert.equal(linked.unit, "Suite 12");
});
