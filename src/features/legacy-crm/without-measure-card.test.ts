import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-17: closing remotely, the manager «должен внести все равно информацию клиента, внести
// замеры, и на основании замеров у него должно сформироваться коммерческое предложение» — with the same
// required card as before a measurement: имя, фамилия, email, адрес объекта; компания — название и юр. адрес.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

function gaps(client: Record<string, unknown>, order: Record<string, unknown> = { id: "o1", clientId: "c1", address: "1 Main St, Agoura Hills, CA 91301" }) {
  const ctx: Record<string, unknown> = {
    getClient: (id: string) => (id === "c1" ? client : null),
    clientAccountType: (c: Record<string, unknown>) => (c.accountType === "b2b" ? "b2b" : "b2c"),
    splitClientName: (full: string) => { const parts = String(full || "").trim().split(/\s+/).filter(Boolean); return { firstName: parts[0] || "", lastName: parts.slice(1).join(" ") }; },
    orderAddress: (o: Record<string, unknown>) => String(o.address || ""),
  };
  vm.createContext(ctx);
  vm.runInContext(fn(stages, "orderClientCardGaps"), ctx);
  return JSON.parse(vm.runInContext(`JSON.stringify(orderClientCardGaps(${JSON.stringify(order)}))`, ctx) as string) as string[];
}

test("a private client needs first and last name, email and the job site", () => {
  assert.deepEqual(gaps({ name: "Anna" }, { id: "o1", clientId: "c1" }), ["email", "адрес объекта"]);
  assert.deepEqual(gaps({ firstName: "Anna", lastName: "Card", email: "anna@" }), ["правильный email"]);
  assert.deepEqual(gaps({ name: "Anna Card", email: "anna@example.com" }), []);
});

test("a company also needs its name and legal address", () => {
  assert.deepEqual(gaps({ accountType: "b2b", contactName: "Hunter Lee", email: "h@acme.com" }), ["название компании", "юридический адрес"]);
  assert.deepEqual(gaps({ accountType: "b2b", companyName: "Acme LLC", firstName: "Hunter", lastName: "Lee", email: "h@acme.com", legalAddress: "2 Office Rd, Westlake Village, CA" }), []);
});

test("the manager's sizes are not counted into a proposal until the card is full, and nothing reaches the client", () => {
  const doneStart = html.indexOf("async function completeManagerMeasurement(oid, backdateDay)");
  const done = html.slice(doneStart, html.indexOf("function projectSyncServicesFromWindows", doneStart));
  const check = done.indexOf("orderClientCardGaps(o)");
  assert.ok(check > 0 && check < done.indexOf("measureMarkClientSizes(o)"), "the card is checked before the sizes are accepted");
  assert.match(done, /if \(cardGaps\.length\) \{ state\._mmSubmit = null; refreshManagerMeasureModal\(oid\); if \(typeof openClientCardGapsPrompt === 'function'\) openClientCardGapsPrompt\(o, cardGaps\); return; \}/);
  // The mark is internal: it is in the project card, not in the proposal.
  assert.match(html, /\$\{typeof orderClosedWithoutMeasureHtml === 'function' \? orderClosedWithoutMeasureHtml\(o\) : ''\}/);
  assert.match(fn(stages, "orderClosedWithoutMeasureHtml"), /Закрыт без замера\./);
  assert.doesNotMatch(stages.slice(stages.indexOf("// ---------- ЗАКРЫТ БЕЗ ЗАМЕРА"), stages.indexOf("function measureFieldPrefsKey(")), /crmTestingModeOn/);
});

test("working CRM sends a lead with an unfilled card to its form on «Лиды»", () => {
  const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");
  assert.match(html, /claim\.code === 'lead_card_incomplete'[\s\S]{0,200}openLeadCardToFill\(leadId\)/);
  assert.match(html, /'\/crm\/leads#lead=' \+ encodeURIComponent\(leadId\)/);
  assert.match(html, /code: result\?\.errors\?\.\[0\]\?\.code/);
});

test("client sizes that the measurer then confirmed on site count as measured, not dropped from both groups", () => {
  const ctx: Record<string, unknown> = {
    measureVisit: () => ({}),
    measureAllWindows: (o: { windows?: unknown[] }) => (o.windows || []).map((win) => ({ win })),
    windowMeasurementIsVerified: (win: { verified?: boolean }) => Boolean(win.verified),
    orderKanbanRevenue: (o: { total?: number }) => o.total || 0,
  };
  vm.createContext(ctx);
  vm.runInContext(fn(stages, "orderClosedWithoutMeasure") + fn(stages, "closedWithoutMeasureStats"), ctx);
  const orders = [
    { id: "remote", measurementBy: "client", measurerId: "m1", status: "proposal_sent", total: 100, windows: [{}] },
    { id: "confirmed", measurementBy: "client", measurerId: "m1", status: "proposal_accepted", total: 200, windows: [{ verified: true, measurementVerifiedBy: "m1" }] },
    { id: "survey", measurementBy: "survey", status: "completed", total: 300 },
  ];
  const stats = JSON.parse(vm.runInContext(`JSON.stringify(closedWithoutMeasureStats(${JSON.stringify(orders)}))`, ctx) as string) as Record<string, number>;
  assert.equal(stats.count, 1);
  assert.equal(stats.measuredCount, 2);
  assert.equal(stats.measuredConversionPct, 100);
});

test("«Позвонить» through Zadarma keeps one callback in flight: a second tap does not ask Zadarma again", () => {
  const call = readFileSync("src/features/crm-shell/lead-call.tsx", "utf8");
  const via = call.slice(call.indexOf("const viaZadarma"), call.indexOf("const viaPhone"));
  assert.ok(via.indexOf("if (calling.current) return;") > 0 && via.indexOf("if (calling.current) return;") < via.indexOf("api<"));
  assert.match(via, /\.finally\(\(\) => \{\s*calling\.current = false;/);
});
