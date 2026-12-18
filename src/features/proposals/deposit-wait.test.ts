import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DEPOSIT_PERCENT_MODES,
  DEFAULT_DEPOSIT_PERCENT,
  depositPercentFromMode,
  depositReminderDays,
  proposalSignatureRequired,
  proposalValidityDays,
} from "./approval-policy";
import { visibleCloseSteps } from "./close-steps";
import {
  applyDepositWaitTags,
  depositReminderMessage,
  expiredProposalTask,
  isWaitingForDeposit,
  depositWaitSince,
  planDepositWait,
  type DepositWaitRow,
} from "./deposit-wait";
import { proposalSendMode } from "./send-outcome";
import { calculatePercentDeposit } from "../payments/policy";

const DAY = 24 * 60 * 60 * 1000;
const approvedAt = new Date("2026-12-18T18:00:00.000Z");
const row = (over: Partial<DepositWaitRow> = {}): DepositWaitRow => ({
  proposalId: "p1",
  approvedAt,
  expiresAt: new Date(approvedAt.getTime() + 5 * DAY),
  depositStatus: "pending",
  depositAmount: 500,
  selectedTotal: 1000,
  remindedDays: [],
  lastCheckoutAt: null,
  ...over,
});
const env = {} as unknown as NodeJS.ProcessEnv;

// Owner, 2026-12-18: «пока КП переделываем, подписи нет — «Одобрить» и сразу аванс».
test("the signature is off by default and comes back with one setting", () => {
  assert.equal(proposalSignatureRequired(env), false);
  assert.equal(proposalSignatureRequired({ PROPOSAL_SIGNATURE_REQUIRED: "true" } as unknown as NodeJS.ProcessEnv), true);
  const step = (en: string, ru: string) => ({ title: { en, ru }, text: { en: "", ru: "" } });
  const steps = [step("1. Approve", "1. Одобрить"), step("2. Sign the agreement", "2. Подписать"), step("3. Pay the deposit", "3. Аванс")];
  assert.deepEqual(visibleCloseSteps(steps, false).map((item) => item.title.en), ["1. Approve", "2. Pay the deposit"]);
  assert.equal(visibleCloseSteps(steps, true).length, 3);
});

// Owner: «менеджер должен ставить в зависимости от договоренности с клиентом» — 10% or 50%, 50% for now.
test("deposit 10% or 50%: 50% by default, commercial exact, a home held at the legal ceiling", () => {
  assert.equal(DEFAULT_DEPOSIT_PERCENT, 50);
  assert.equal(depositPercentFromMode(DEPOSIT_PERCENT_MODES[10]), 10);
  assert.equal(depositPercentFromMode("custom"), null);
  assert.equal(calculatePercentDeposit(8000, 50, "commercial"), 4000);
  assert.equal(calculatePercentDeposit(8000, 10, "commercial"), 800);
  assert.equal(calculatePercentDeposit(8000, 50, "residential"), 800);
  assert.equal(calculatePercentDeposit(20000, 50, "residential"), 1000);
});

test("the КП is valid 5 days; reminders on days 1, 3 and 4 by default, set by one setting", () => {
  assert.equal(proposalValidityDays(env), 5);
  assert.deepEqual(depositReminderDays(env), [1, 3, 4]);
  assert.deepEqual(depositReminderDays({ PROPOSAL_DEPOSIT_REMINDER_DAYS: "2, 9" } as unknown as NodeJS.ProcessEnv), [2]);
  assert.deepEqual(depositReminderDays({ PROPOSAL_DEPOSIT_REMINDER_DAYS: "" } as unknown as NodeJS.ProcessEnv), []);
  assert.equal(proposalValidityDays({ PROPOSAL_VALIDITY_DAYS: "7" } as unknown as NodeJS.ProcessEnv), 7);
});

test("approved and unpaid waits for the deposit; paid or zero does not", () => {
  assert.equal(isWaitingForDeposit(row()), true);
  assert.equal(isWaitingForDeposit(row({ depositStatus: "paid" })), false);
  assert.equal(isWaitingForDeposit(row({ depositAmount: 0 })), false);
  assert.equal(isWaitingForDeposit(row({ depositStatus: null, depositAmount: 0 })), true, "no deposit row yet: still owed");
});

test("one reminder per due day, the latest only, never twice", () => {
  assert.deepEqual(planDepositWait([row()], new Date(approvedAt.getTime() + 2 * 3600 * 1000), env), []);
  const day1 = planDepositWait([row()], new Date(approvedAt.getTime() + DAY + 60_000), env);
  assert.equal(day1.length, 1);
  assert.equal(day1[0].kind, "remind");
  assert.equal(day1[0].kind === "remind" && day1[0].day, 1);
  assert.deepEqual(planDepositWait([row({ remindedDays: [1] })], new Date(approvedAt.getTime() + 2 * DAY), env), []);
  // A server that was off for days sends one reminder (day 4), not three.
  const late = planDepositWait([row()], new Date(approvedAt.getTime() + 4 * DAY + 60_000), env);
  assert.equal(late.length, 1);
  assert.equal(late[0].kind === "remind" && late[0].day, 4);
  assert.equal(late[0].kind === "remind" && late[0].daysLeft, 1);
});

test("after 5 days unpaid the КП is annulled, unless a card checkout is still open or the deposit is paid", () => {
  const after = new Date(approvedAt.getTime() + 5 * DAY + 60_000);
  assert.deepEqual(planDepositWait([row()], after, env), [{ kind: "expire", proposalId: "p1" }]);
  assert.deepEqual(planDepositWait([row({ depositStatus: "paid" })], after, env), []);
  assert.deepEqual(planDepositWait([row({ lastCheckoutAt: new Date(after.getTime() - 3600 * 1000) })], after, env), []);
  // No stored date: approval + validity.
  assert.deepEqual(planDepositWait([row({ expiresAt: null })], after, env), [{ kind: "expire", proposalId: "p1" }]);
});

test("the reminder is in English, names the deadline and links the payment step", () => {
  const message = depositReminderMessage({ clientName: "Anna Lee", proposalCode: "PRC-12", publicUrl: "https://crm.example/proposal/tok", daysLeft: 2, expiresAt: new Date("2026-12-23T18:00:00Z") });
  assert.match(message.subject, /PRC-12/);
  assert.match(message.body, /^Hi Anna,/);
  assert.match(message.body, /valid through December 23 \(2 days left\)/);
  assert.match(message.body, /https:\/\/crm\.example\/proposal\/tok#proposal-payment/);
  assert.doesNotMatch(message.body + message.sms, /[А-Яа-я]/);
  assert.ok(message.sms.length <= 320);
});

test("the annulled КП gives the project's manager a task to make a new one", () => {
  const now = new Date("2026-12-23T19:00:00Z");
  const task = expiredProposalTask({ order: { id: "o1", number: "R-261218-001", managerId: "u_m", clientId: "c1" }, team: [{ id: "u_o", role: "owner" }], proposalCode: "PRC-12", validityDays: 5, now });
  assert.ok(task);
  assert.equal(task.responsibleId, "u_m");
  assert.equal(task.clientId, "c1");
  assert.match(task.title, /Создать новое КП · R-261218-001/);
  assert.match(task.notes, /не внёс аванс за 5 дн/);
  assert.doesNotMatch(task.dueAt, /Z$/, "stored as the CRM's wall clock");
  const noManager = expiredProposalTask({ order: { id: "o2" }, team: [{ id: "u_o", role: "owner" }], proposalCode: null, validityDays: 5, now });
  assert.equal(noManager?.responsibleId, "u_o");
});

test("the project tag follows the server: «ждёт аванс» on, then off; «аннулировано» after expiry", () => {
  const payload: Record<string, unknown> = { orders: [{ id: "o1", statusTags: ["vip"] }, { id: "o2", statusTags: ["deposit_wait"] }, { id: "o3" }] };
  const now = new Date();
  assert.equal(applyDepositWaitTags(payload, { waiting: new Set(["o1"]), expired: new Set(["o2"]) }, now), true);
  const orders = payload.orders as Array<{ statusTags?: string[] }>;
  assert.deepEqual(orders[0].statusTags, ["vip", "deposit_wait"]);
  assert.deepEqual(orders[1].statusTags, ["kp_expired"]);
  assert.equal(orders[2].statusTags, undefined);
  assert.equal(applyDepositWaitTags(payload, { waiting: new Set(["o1"]), expired: new Set() }, now), false, "nothing to change");
});

test("an annulled КП is not sent again, and the client page cannot pay or re-approve it", () => {
  assert.equal(proposalSendMode("expired"), "locked");
  const options = readFileSync("src/features/payments/public-options.ts", "utf8");
  assert.match(options, /if \(proposal\.status === "expired"\) return "proposal_expired"/);
  assert.match(options, /available: !expired && cardReady/);
  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  assert.match(service, /if \(isProposalExpired\(proposal\.status\)\) \{\n    return "expired" as const;/);
  assert.match(service, /expires_at: depositDueBy/);
  const boot = readFileSync("instrumentation.ts", "utf8");
  assert.match(boot, /startDepositWaitScheduler\(\)/);
});

test("the working CRM knows both system tags and the КП registry filter «Ждут аванс»", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /id: 'deposit_wait', label: 'Одобрено, ждёт аванс'/);
  assert.match(stages, /id: 'kp_expired', label: 'КП аннулировано'/);
  assert.match(stages, /function proposalWizardDepositPercentHtml/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /\['deposit_wait', 'Ждут аванс'/);
  assert.match(html, /function proposalDefaultDepositPercent\(\) \{\s*return 50;/);
});

test("a КП approved before the release is never reminded or annulled on the first run", () => {
  const old = row({ approvedAt: new Date("2026-11-20T18:00:00.000Z"), expiresAt: null });
  const now = new Date("2026-12-18T20:00:00.000Z");
  assert.deepEqual(planDepositWait([old], now, env), []);
  assert.equal(depositWaitSince(env).toISOString(), "2026-12-18T08:00:00.000Z");
  const moved = { PROPOSAL_DEPOSIT_WAIT_SINCE: "2026-11-01" } as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(planDepositWait([old], now, moved), [{ kind: "expire", proposalId: "p1" }]);
  assert.equal(depositWaitSince({ PROPOSAL_DEPOSIT_WAIT_SINCE: "nonsense" } as unknown as NodeJS.ProcessEnv).toISOString(), "2026-12-18T08:00:00.000Z");
});
