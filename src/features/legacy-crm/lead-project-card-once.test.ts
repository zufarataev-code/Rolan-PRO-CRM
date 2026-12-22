import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// 2026-12-19, Danil on «Новые лиды»: a phone lead (CallRail, no email) — «Создать проект» kept throwing him back to
// the lead card. The card (Owner, 2026-12-17) is needed before the MEASUREMENT, not before the project
// (Owner, 2026-11-21: a manager can always create a project). The project is created at once; the measurement
// dialog asks for the email right there and saves it in the client's card.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const claim = readFileSync("app/api/v1/leads/[leadId]/claim/route.ts", "utf8");
const leads = readFileSync("app/crm/leads/page.tsx", "utf8");
const css = readFileSync("app/crm/release-ocean.css", "utf8");
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

test("«Создать проект» from a lead is not stopped by the unfilled card", () => {
  assert.doesNotMatch(claim, /lead_card_incomplete/);
  assert.doesNotMatch(claim, /leadMeasureGaps/);
  const card = leads.slice(leads.indexOf("function LeadCard("), leads.indexOf("type WorkingWindow"));
  assert.match(card, /const convert = \(\) => onConvert\(row\);/);
});

test("an existing client takes the lead's email, so the filled card is not asked again", () => {
  const convert = html.slice(html.indexOf("const createdClient = !client;"), html.indexOf("const num = 'R-'"));
  assert.match(convert, /!createdClient && !String\(client\.email \|\| ''\)\.trim\(\) && String\(l\.email \|\| ''\)\.trim\(\)\) client\.email = String\(l\.email\)\.trim\(\)/);
});

function dialog(client: Record<string, unknown>, typed: string | null) {
  const alerts: string[] = [];
  const prompts: string[][] = [];
  let saved = 0;
  const ctx: Record<string, unknown> = {
    getClient: (id: string) => (id === "c1" ? client : null),
    clientAccountType: (c: Record<string, unknown>) => (c.accountType === "b2b" ? "b2b" : "b2c"),
    splitClientName: (full: string) => { const parts = String(full || "").trim().split(/\s+/).filter(Boolean); return { firstName: parts[0] || "", lastName: parts.slice(1).join(" ") }; },
    orderAddress: (o: Record<string, unknown>) => String(o.address || ""),
    document: { getElementById: (id: string) => (id === "msch-email" && typed !== null ? { value: typed, focus() {} } : null) },
    alert: (text: string) => alerts.push(text),
    save: () => { saved += 1; },
    closeModal: () => {},
    openClientCardGapsPrompt: (_o: unknown, gaps: string[]) => prompts.push(gaps),
  };
  vm.createContext(ctx);
  vm.runInContext(fn(stages, "orderClientCardGaps"), ctx);
  vm.runInContext(fn(html, "measurementEmailMissing"), ctx);
  vm.runInContext(fn(html, "measurementCardReady"), ctx);
  const order = { id: "o1", clientId: "c1", address: "22540 Jameson Dr, Calabasas, CA 91302" };
  ctx.order = order;
  const missing = vm.runInContext("measurementEmailMissing(order)", ctx) as boolean;
  const ready = vm.runInContext("measurementCardReady(order)", ctx) as boolean;
  return { missing, ready, alerts, prompts, saved };
}

test("the measurement dialog asks for the email in one pass and keeps it in the client's card", () => {
  const client: Record<string, unknown> = { name: "Jessica Hersch", phone: "+19706187009" };
  assert.deepEqual(dialog(client, "").alerts, ["Добавьте email клиента — без него замер не назначить."]);
  assert.equal(dialog(client, "jessica@").ready, false);
  const done = dialog(client, "jessica@example.com");
  assert.equal(done.missing, true);
  assert.equal(done.ready, true);
  assert.equal(client.email, "jessica@example.com");
  assert.equal(dialog(client, null).missing, false, "with the email saved the field is not shown again");
});

test("whatever else the card lacks opens the client's card, keeping what was typed", () => {
  const company = { accountType: "b2b", contactName: "Hunter Lee", email: "h@acme.com" };
  const result = dialog(company, null);
  assert.equal(result.ready, false);
  assert.equal(JSON.stringify(result.prompts), JSON.stringify([["название компании", "юридический адрес"]]));
  assert.equal(result.saved, 1);
  assert.match(fn(stages, "openClientCardGapsPrompt"), /purpose === 'measure' \? 'Чтобы назначить замер'/);
});

test("the dialog shows the email field and checks the card before the visit is booked", () => {
  const prompt = fn(html, "scheduleMeasurementPrompt");
  assert.match(prompt, /measurementEmailMissing\(o\) \? `<div [^>]*data-measure-email-required>/);
  assert.match(prompt, /id="msch-email" type="email"/);
  const confirm = fn(html, "confirmScheduleMeasurement");
  assert.ok(confirm.indexOf("measurementCardReady(o)") > confirm.indexOf("measurementAddressReady(o)"));
  assert.ok(confirm.indexOf("measurementCardReady(o)") < confirm.indexOf("o.measurementAt = at"));
});

test("the address card on «Лиды» lays out its own fields: caption above a full-width box", () => {
  assert.match(css, /:where\(\.rp-addr-grid\) label \{ display: grid;/);
  assert.match(css, /:where\(\.rp-addr-card\) input \{[\s\S]*?width: 100%;/);
  assert.match(css, /\.rp-addr-title \{[^}]*color: inherit;/);
});
