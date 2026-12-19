import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { filmFootageBackedByMeasurements } from "@/features/legacy-crm/publish-proposal";
import { proposalSendMode } from "@/features/proposals/send-outcome";

// Owner, 2026-12-18 (call): the manager accepted the КП for the client and could not send it again;
// «задним числом» behaviour must stay in the completed-projects card; film footage only from measured windows;
// newest first in the КП, clients and projects lists.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

function footageWorld(lines: Array<Record<string, unknown>>) {
  const ctx: any = {
    projectActiveQuickLines: () => lines,
    projectLineUsesFilm: (line: any) => line?.unit === "sqft" && line?.noFilm !== true,
  };
  vm.createContext(ctx);
  vm.runInContext(["projectEnteredRetroactively", "projectFootageNeedsMeasurements", "projectFootageWithoutMeasureIssues", "projectFootageWithoutMeasureText"].map((name) => fn(stages, name)).join(""), ctx);
  return ctx;
}

test("film footage typed by hand blocks a funnel КП; a past job from the completed-projects card is not touched", () => {
  const typed = footageWorld([{ label: "Солнцезащитная", unit: "sqft", qty: 120 }]);
  assert.deepEqual([...typed.projectFootageWithoutMeasureIssues({ id: "o" })], ["Солнцезащитная"]);
  assert.match(typed.projectFootageWithoutMeasureText({ id: "o" }), /метраж без размеров окон \(Солнцезащитная\)/);
  assert.equal(typed.projectFootageWithoutMeasureIssues({ id: "o", quickEntry: true }).length, 0, "a backfilled job keeps its own rules");
  assert.equal(typed.projectFootageWithoutMeasureIssues({ id: "o", _imported: true }).length, 0);
  const noFilm = footageWorld([{ label: "Электрика", unit: "sqft", qty: 10, noFilm: true }, { label: "Выезд", unit: "pcs", qty: 1 }]);
  assert.equal(noFilm.projectFootageWithoutMeasureIssues({ id: "o" }).length, 0, "only film services count");
  const empty = footageWorld([{ label: "Солнцезащитная", unit: "sqft", qty: 0 }]);
  assert.equal(empty.projectFootageWithoutMeasureText({ id: "o" }), "");
});

test("the footage taboo holds at publish, send, readiness and the quick-line editor, in every mode", () => {
  assert.match(fn(html, "premiumSendCanonicalProposal"), /projectFootageWithoutMeasureText\(order\)[\s\S]*?КП не отправлено: \$\{footageText\}\./);
  assert.match(html, /КП не опубликовано: \$\{footageText\}\./);
  assert.match(fn(html, "projectEstimateReadiness"), /crmImportMode\(\)\) return footage \? \[footage\] : \[\];/);
  assert.match(fn(html, "projectEstimateUpdateQuickLine"), /Метраж плёнки вручную не меняется\./);
  assert.match(fn(stages, "projectDimensionGaps"), /размеры окон/);
});

test("server: a film line in sq ft is published only with measured windows that add up to it", () => {
  const film = { itemKind: "film", unitLabel: "sq ft", quantity: 100 };
  assert.equal(filmFootageBackedByMeasurements({ ...film }), false, "no windows");
  assert.equal(filmFootageBackedByMeasurements({ ...film, measurementSnapshot: { windows: [{ width: 60, height: 0 }] } }), false, "a window without a height");
  assert.equal(filmFootageBackedByMeasurements({ ...film, measurementSnapshot: { windows: [{ width: 60, height: 48, sqft: 20 }] } }), false, "100 typed over 20 measured");
  assert.equal(filmFootageBackedByMeasurements({ ...film, measurementSnapshot: { windows: [{ width: 60, height: 48, sqft: 50 }, { width: 60, height: 48, sqft: 49.5 }] } }), true);
  assert.equal(filmFootageBackedByMeasurements({ ...film, measurementSnapshot: { windows: [{ width: 60, height: 48 }] } }), false, "sizes without a measured area are refused");
  assert.equal(filmFootageBackedByMeasurements({ ...film, quantity: 10000, measurementSnapshot: { windows: [{ width: 60, height: 48, sqft: 20 }, { width: 60, height: 48 }] } }), false, "one window without an area does not switch the check off");
  assert.equal(filmFootageBackedByMeasurements({ itemKind: "service", unitLabel: "sq ft", quantity: 5 }), true, "not a film line");
  assert.equal(filmFootageBackedByMeasurements({ itemKind: "film", unitLabel: "pcs", quantity: 2 }), true, "film counted in pieces");
});

test("server: an approved or signed КП gets its link again; an annulled or superseded one stays locked", () => {
  assert.equal(proposalSendMode("approved"), "resend_link");
  assert.equal(proposalSendMode("agreement_signed"), "resend_link");
  assert.equal(proposalSendMode("expired"), "locked");
  assert.equal(proposalSendMode("superseded"), "locked");
  assert.equal(proposalSendMode("sent"), "send");
});

test("an accepted КП that the client has not paid can be edited as a new version", () => {
  const editable = fn(html, "premiumRequireEditable");
  assert.match(editable, /Сделать новую версию, чтобы поменять плёнку, скидку или окна и отправить заново\?/);
  assert.match(editable, /premiumStartEditableVersion\(order\.id\)/);
  assert.match(editable, /Клиент уже оплатил по этому КП/);
  assert.match(fn(html, "premiumProposalSignedOrApproved"), /if \(premiumProposalIsReofferAfterAcceptance\(order, prop\)\) return false;/);
});

test("client messages and stock follow the project, not the mode", () => {
  assert.equal(fn(html, "projectClientAutoNotificationsAllowed").includes("crmImportMode"), false);
  assert.equal(fn(stages, "measureArrivalSweep").includes("crmImportMode()) return"), false);
  assert.match(fn(stages, "crmImportSwitchOn"), /importMode/);
});

test("newest first: the record added last is on top, by its date, history line or project number", () => {
  const ctx: any = {};
  vm.createContext(ctx);
  vm.runInContext(fn(stages, "crmCreatedAtMs") + fn(stages, "crmNewestFirst"), ctx);
  const rows = [
    { id: "old", createdAt: "2026-12-01T10:00:00Z" },
    { id: "lead", createdAt: "2026-12-18T09:00:00.000Z" },
    { id: "history", timeline: [{ key: "orderCreated", at: "2026-12-10T10:00:00Z" }] },
    { id: "number", number: "R-261215-004" },
    { id: "none" },
  ];
  assert.deepEqual([...rows].sort(ctx.crmNewestFirst).map((row) => row.id), ["lead", "number", "history", "old", "none"]);
  const same = [{ id: "a", number: "R-261218-002", createdAt: "2026-12-18T09:00:00Z" }, { id: "b", number: "R-261218-010", createdAt: "2026-12-18T09:00:00Z" }];
  assert.deepEqual([...same].sort(ctx.crmNewestFirst).map((row) => row.id), ["b", "a"], "same moment: the higher number first");
  assert.match(fn(html, "renderOrders"), /\.sort\(crmNewestFirst\);/);
  assert.match(fn(html, "renderClients"), /filtered\.sort\(\(a, b\) => clientAddedMs\(b\) - clientAddedMs\(a\)\);/);
  assert.match(fn(html, "proposalRegistryRecords"), /\.sort\(\(a, b\) => crmCreatedAtMs\(b\) - crmCreatedAtMs\(a\)\);/);
  assert.match(fn(models, "crmShellProjects"), /\[\.\.\.items\]\.sort\(crmNewestFirst\)/);
  assert.match(fn(models, "crmShellClients"), /\.sort\(\(a, b\) => time\(b\.createdAt\) - time\(a\.createdAt\)/);
});

test("a new version after the client chose an option replaces that option as the project's КП", () => {
  const order: any = { id: "o1", status: "proposal_accepted", timeline: [] };
  const main: any = { id: "m", token: "pp_m", orderId: "o1", version: 1, status: "Superseded" };
  const option: any = { id: "v", token: "pp_v", orderId: "o1", version: 1, variantOf: "m", variantChosen: true, status: "Accepted", lockedSnapshot: {} };
  const next: any = { id: "n", token: "pp_n", orderId: "o1", version: 2, status: "Sent" };
  const ctx: any = { db: { proposals: [main, option, next] }, state: { currentUserId: "u1" }, orderPaidTotal: () => 0 };
  vm.createContext(ctx);
  vm.runInContext(["premiumProposalLocked", "premiumIsVariant", "premiumProposalsForOrder", "getPremiumProposalByOrder", "premiumProposalIsReofferAfterAcceptance", "premiumReopenAcceptedOrderForNewVersion"].map((name) => fn(html, name)).join(""), ctx);
  assert.equal(ctx.getPremiumProposalByOrder("o1").id, "v", "before: the chosen option leads");
  assert.equal(ctx.premiumReopenAcceptedOrderForNewVersion(order, next), true);
  assert.equal(order.status, "proposal_sent");
  assert.equal(option.variantChosen, false);
  assert.equal(option.variantReplacedByToken, "pp_n");
  assert.equal(ctx.getPremiumProposalByOrder("o1").id, "n", "after: the new version is the project's КП");

  // Paid: nothing moves, the chosen option keeps its place.
  const paidOption: any = { ...option, variantChosen: true };
  const paidOrder: any = { id: "o1", status: "proposal_accepted", timeline: [] };
  ctx.db.proposals = [main, paidOption, next];
  ctx.orderPaidTotal = () => 500;
  assert.equal(ctx.premiumReopenAcceptedOrderForNewVersion(paidOrder, next), false);
  assert.equal(paidOption.variantChosen, true);
  assert.equal(paidOrder.status, "proposal_accepted");
});
