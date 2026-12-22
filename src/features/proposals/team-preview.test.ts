import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-20: «как увидит клиент… в админ-режиме отключить подтверждение и оплату, он ведь просто
// смотрит КП» and «менеджер не должен видеть зарплату монтажников».
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const page = readFileSync("app/proposal/[accessToken]/page.tsx", "utf8");
const pkg = readFileSync("src/components/public-proposal-package.tsx", "utf8");
const view = readFileSync("src/components/client-proposal-view.tsx", "utf8");
const payments = readFileSync("src/components/public-payment-options.tsx", "utf8");
const visit = readFileSync("src/components/public-visit-card.tsx", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return source.slice(start + 1, source.indexOf("\n}", start) + 2);
}

test("the CRM preview frame opens the client page in its team preview", () => {
  const ctx = vm.createContext({});
  vm.runInContext(fn(stages, "proposalWizardTeamPreviewUrl"), ctx);
  assert.equal(ctx.proposalWizardTeamPreviewUrl("https://crm.example/proposal/abc"), "https://crm.example/proposal/abc?preview=team");
  assert.equal(ctx.proposalWizardTeamPreviewUrl("https://crm.example/proposal/abc?lang=ru"), "https://crm.example/proposal/abc?lang=ru&preview=team");
  assert.equal(ctx.proposalWizardTeamPreviewUrl("https://crm.example/proposal/abc#top"), "https://crm.example/proposal/abc?preview=team#top");
  assert.match(fn(stages, "proposalWizardPreviewHtml"), /url = proposalWizardTeamPreviewUrl\(url\)/);
});

test("a signed-in team member or the preview frame sees the КП with approve, selection, visit and payment off", () => {
  assert.match(page, /const staffPreview = employee \|\| preview === "team";/);
  assert.match(page, /reportView=\{!staffPreview\}/, "the team's look is never counted as the client's visit");
  assert.match(page, /staffPreview=\{staffPreview\}/);
  assert.equal((pkg.match(/staffPreview=\{staffPreview\}/g) || []).length, 2, "view and payment get it");
  assert.equal((pkg.match(/viewOnly=\{staffPreview\}/g) || []).length, 2, "both visit cards get it");
  assert.match(view, /async function saveSelection\(\) \{\s*\/\/[^\n]*\n\s*if \(staffPreview\) return null;/);
  assert.match(view, /async function signAgreement\(\) \{\s*if \(staffPreview\) return;/);
  assert.match(view, /disabled=\{isLocked \|\| saving \|\| staffPreview\}>\s*\{staffPreview && !clientLocked \? \(ru \? "Согласует клиент"/);
  assert.match(view, /if \(!selectionDirty \|\| saving \|\| isLocked \|\| staffPreview\) return;/);
  assert.match(view, /только клиент по своей ссылке/);
  assert.match(payments, /if \(paid \|\| !option\.available \|\| staffPreview\) return;/);
  assert.match(payments, /option\.payment_link && !staffPreview \?/, "no card checkout link in the preview");
  assert.match(payments, /disabled=\{staffPreview \|\| saving !== null/);
  assert.match(visit, /\) : viewOnly \? \(/);
});

test("a payout line in the project history stays with the owner, also on the manager's own project", () => {
  const ctx: any = vm.createContext({
    orderUserOwns: (order: any, user: any) => user.role === "owner" || order.managerId === user.id,
    currentUser: () => null,
  });
  const keys = cloud.slice(cloud.indexOf("const ORDER_FINANCIAL_TIMELINE_KEYS"), cloud.indexOf("]);", cloud.indexOf("const ORDER_FINANCIAL_TIMELINE_KEYS")) + 3);
  vm.runInContext(keys.replace("const ORDER_FINANCIAL_TIMELINE_KEYS", "var ORDER_FINANCIAL_TIMELINE_KEYS") + fn(cloud, "orderTimelineForUser"), ctx);
  const order = { managerId: "m1", timeline: [
    { key: "deposit_received", note: "Аванс $500" },
    { key: "payout_paid", note: "Выплачено Ренат: $300 (монтаж)" },
    { key: "status_changed", note: "Монтаж" },
  ] };
  const keysFor = (user: any) => ctx.orderTimelineForUser(order, user).map((ev: any) => ev.key);
  assert.deepEqual(keysFor({ id: "o", role: "owner" }), ["deposit_received", "payout_paid", "status_changed"]);
  assert.deepEqual(keysFor({ id: "m1", role: "manager" }), ["deposit_received", "status_changed"]);
  assert.deepEqual(keysFor({ id: "i1", role: "installer" }), ["status_changed"]);
});
