import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmProjectCard, CrmProjectPage, CrmProjectsBoard } from "./types";

// Owner, 2026-12-22: «это надо сделать, чтобы это было максимально удобно. А то он отпускает такие моменты,
// как почта, услуга». A skipped field is a mark on the card and in the list, never a block.
const source = composeEngineSource();
const script = new vm.Script(source);
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };

type Rec = Record<string, unknown>;
const clone = () => JSON.parse(JSON.stringify(payload)) as { orders: Rec[]; clients: Rec[] };
const cards = (data: unknown) => runCrmEngine<CrmProjectsBoard>(data, owner, { model: "projects" }, script).columns.flatMap((column) => column.cards);
const open = (data: { orders: Rec[] }) => data.orders.find((order) => !["completed", "review_received", "payment_received", "act_signed"].includes(String(order.status)) && order.quickEntry !== true)!;

test("a project with no email, no service, a bare state and no phone carries all four marks", () => {
  const data = clone();
  const order = open(data);
  const client = data.clients.find((item) => item.id === order.clientId)!;
  client.email = "";
  client.phone = "";
  client.address = "CA";
  client.addresses = [];
  Object.assign(order, { address: "CA", addressId: "", serviceType: "", serviceTypes: [], extraServices: [], offeringIds: [], measurements: { rooms: [] }, orderBuilder: {} });
  const card = cards(data).find((item) => item.id === order.id) as CrmProjectCard;
  assert.deepEqual(card.missing, ["услуга", "почта", "адрес", "телефон"]);
  const page = runCrmEngine<CrmProjectPage>(data, owner, { model: "project", projectId: String(order.id) }, script);
  assert.deepEqual((page.project as unknown as { missing: string[] }).missing, ["услуга", "почта", "адрес", "телефон"]);
});

test("a placeholder email such as no@no.com counts as skipped", () => {
  const data = clone();
  const order = open(data);
  const client = data.clients.find((item) => item.id === order.clientId)!;
  for (const fake of ["no@no.com", "none@gmail.com", "meta-form-test@example.com"]) {
    client.email = fake;
    assert.ok(cards(data).find((item) => item.id === order.id)?.missing?.includes("почта"), fake);
  }
  client.email = "anna.lee@gmail.com";
  assert.ok(!cards(data).find((item) => item.id === order.id)?.missing?.includes("почта"));
});

test("a direction chosen before the measurement is enough: «клиент выберет плёнку на замере»", () => {
  const data = clone();
  const order = open(data);
  Object.assign(order, { serviceType: "solar_film", serviceTypes: ["solar_film"], extraServices: [], offeringIds: [], measurements: { rooms: [] } });
  assert.ok(!cards(data).find((item) => item.id === order.id)?.missing?.includes("услуга"));
});

test("finished and imported history carries no mark", () => {
  const data = clone();
  const order = open(data);
  const client = data.clients.find((item) => item.id === order.clientId)!;
  client.email = "";
  order.status = "completed";
  assert.deepEqual(cards(data).find((item) => item.id === order.id)?.missing ?? [], []);
  order.status = "new";
  order.quickEntry = true;
  assert.deepEqual(cards(data).find((item) => item.id === order.id)?.missing ?? [], []);
});

test("the mark is shown on the project card, the list row and the short form; nothing blocks saving", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /orderIntakeGapsHtml\(o\)/);
  assert.match(readFileSync("src/features/crm-shell/project-card.tsx", "utf8"), /Не заполнено: \{card\.missing\.join/);
  assert.match(readFileSync("app/crm/projects/page.tsx", "utf8"), /Не заполнено: \{card\.missing\.join/);
  // Owner's board, 2026-12-26: «Не заполнено: почта, адрес» ran past the edge of a narrow card. It wraps there.
  assert.match(readFileSync("src/features/crm-shell/project-card.tsx", "utf8"), /<Pill tone="warn" wrap>Не заполнено/);
  assert.match(readFileSync("src/features/crm-shell/ui.tsx", "utf8"), /wrap \? "max-w-full [^"]*whitespace-normal"/);
  const form = readFileSync("src/features/crm-shell/quick-project-button.tsx", "utf8");
  assert.match(form, /data-intake-soft-gaps/);
  // Where the owner made the email required (PR #882), the form must not promise that it saves without one.
  assert.match(form, /!stageRules\.email\) \? <p[^>]*data-intake-soft-gaps/);
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  const body = stages.slice(stages.indexOf("function orderIntakeGaps("), stages.indexOf("function orderIntakeGapsHtml("));
  assert.doesNotMatch(body, /alert\(|confirm\(|throw /);
});

test("review of the PR 809 screenshots: readable date filter, whole «← Проекты», email caveat only when email is required", () => {
  const embed = readFileSync("src/features/legacy-crm/embed-frame.ts", "utf8");
  assert.match(embed, /\.order-clean-topbar > \.btn-ghost \{ width: auto !important; max-width: none; white-space: nowrap; \}/);
  assert.doesNotMatch(embed, /\.order-clean-topbar > \.btn-ghost \{[^}]*max-width: 42%/);
  const ocean = readFileSync("app/crm/release-ocean.css", "utf8");
  assert.match(ocean, /\.rp-crm \.crm-lead-period,\s*\.rp-crm \.crm-lead-days \{[^}]*background: rgb\(214 236 226 \/ \.92\)/);
  // The real logo is never recoloured; on the dark phone bar it sits in its own light cell.
  assert.match(ocean, /\.rp-crm header\.rp-crm-topbar \.rp-logo-link \{[^}]*background: #f4f8f6/);
  assert.doesNotMatch(ocean, /\.rp-logo-link \{[^}]*background: transparent/);
  const form = readFileSync("src/features/crm-shell/quick-project-button.tsx", "utf8");
  assert.match(form, /Перенос из TintWiz — проект уже идёт[^<]*\{stageRules\.email \? " Email клиента можно не вписывать\." : ""\}/);
});
