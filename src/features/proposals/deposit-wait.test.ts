import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DEPOSIT_PERCENT_MODES,
  DEFAULT_DEPOSIT_PERCENT,
  depositPercentFromMode,
  depositReminderDays,
  legacyNoDepositUpfront,
  proposalSignatureRequired,
  proposalValidityDays,
} from "./approval-policy";
import { visibleCloseSteps } from "./close-steps";
import {
  addBankStaleNotice,
  applyDepositWaitTags,
  bankFeedIsStale,
  depositReminderMessage,
  expiredProposalTask,
  isWaitingForDeposit,
  depositWaitSince,
  latestProposalPerProject,
  planDepositWait,
  projectsWithBankHint,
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
test("deposit 10% or 50%: 50% by default, exact for every project until the license switches the home ceiling on", () => {
  assert.equal(DEFAULT_DEPOSIT_PERCENT, 50);
  assert.equal(depositPercentFromMode(DEPOSIT_PERCENT_MODES[10]), 10);
  assert.equal(depositPercentFromMode("custom"), null);
  assert.equal(calculatePercentDeposit(8000, 50, "commercial"), 4000);
  assert.equal(calculatePercentDeposit(8000, 10, "commercial"), 800);
  // Owner, 2026-12-18: «как лицензию получим, сделаем это жесткое правило. Пока ... 10 и 50 на выбор менеджера».
  const off = {};
  assert.equal(calculatePercentDeposit(8000, 50, "residential", off), 4000);
  assert.equal(calculatePercentDeposit(8000, 10, "residential", off), 800);
  const on = { RESIDENTIAL_DEPOSIT_LEGAL_CAP: "on" };
  assert.equal(calculatePercentDeposit(8000, 50, "residential", on), 800);
  assert.equal(calculatePercentDeposit(20000, 50, "residential", on), 1000);
  assert.equal(calculatePercentDeposit(8000, 50, "commercial", on), 4000, "a commercial job is never capped");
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

// Codex review of #801: a КП that owes nothing up front must not wait for a deposit.
test("pay after completion, financing, a received or waived deposit: no reminders, no annulment, no tag", () => {
  const payload = {
    orders: [
      { id: "o_after", paymentTerms: "after_completion" },
      { id: "o_received", paymentTerms: "deposit_before_work", depositReceived: true },
      { id: "o_waived", depositWaivedAt: "2026-12-18T10:00:00.000Z" },
      { id: "o_mode" },
      { id: "o_deposit", paymentTerms: "deposit_before_work" },
    ],
    proposals: [
      { token: "t_fin", orderId: "o_mode", selections: { paymentMode: "financing" } },
      { token: "t_after", orderId: "o_mode", selections: { paymentMode: "after_completion" } },
      { token: "t_pct", orderId: "o_deposit", selections: { paymentMode: "pct50" } },
    ],
  };
  assert.equal(legacyNoDepositUpfront(payload, "o_after", "x"), true);
  assert.equal(legacyNoDepositUpfront(payload, "o_received", "x"), true);
  assert.equal(legacyNoDepositUpfront(payload, "o_waived", "x"), true);
  assert.equal(legacyNoDepositUpfront(payload, "o_mode", "t_fin"), true);
  assert.equal(legacyNoDepositUpfront(payload, "o_mode", "t_after"), true);
  assert.equal(legacyNoDepositUpfront(payload, "o_deposit", "t_pct"), false);
  assert.equal(legacyNoDepositUpfront(payload, "o_missing", "t_none"), false);
  assert.equal(legacyNoDepositUpfront(null, "o_after", "x"), false);
  assert.equal(legacyNoDepositUpfront(payload, null, "t_fin"), false);

  const free = row({ depositStatus: null, depositAmount: 0, noDepositUpfront: true });
  assert.equal(isWaitingForDeposit(free), false);
  assert.deepEqual(planDepositWait([free], new Date(approvedAt.getTime() + 6 * DAY), env), [], "never annulled");
  assert.deepEqual(planDepositWait([free], new Date(approvedAt.getTime() + 1 * DAY + 60_000), env), [], "never reminded");

  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  assert.match(service, /const depositOwed = legacyNoDepositUpfront\(/, "approval sets no deposit date either");
});

// Codex review of #801: a new КП version gets its own deal, so the newest is counted per project.
test("only the newest КП of a project waits; an older version is never reminded or annulled", () => {
  const at = (h: number) => new Date(approvedAt.getTime() + h * 60 * 60 * 1000);
  const latest = latestProposalPerProject([
    { proposalId: "v1", legacyOrderId: "o1", createdAt: at(0) },
    { proposalId: "v2", legacyOrderId: "o1", createdAt: at(5) },
    { proposalId: "other", legacyOrderId: "o2", createdAt: at(1) },
    { proposalId: "loose", legacyOrderId: null, createdAt: at(9) },
  ]);
  assert.equal(latest.get("o1"), "v2");
  assert.equal(latest.get("o2"), "other");
  assert.equal(latest.size, 2);
  const runner = readFileSync("src/features/proposals/deposit-wait.ts", "utf8");
  assert.match(runner, /where: \{ deal: \{ legacy_order_id: \{ in: orderIds \} \}, status: \{ not: PROPOSAL_STATUSES\.SUPERSEDED \} \}/);
  assert.match(runner, /latestByOrder\.get\(orderId\) !== proposal\.proposal_id\) continue;/);
});

// Owner, 2026-12-26: a client who paid by Zelle must not be reminded or lose his КП because the bank data is late.
test("while his Zelle may already be here the client is neither reminded nor annulled", () => {
  const late = new Date(approvedAt.getTime() + 6 * DAY);
  assert.equal(planDepositWait([row()], late, env).length, 1);
  assert.equal(planDepositWait([row({ moneyMayBeHere: true })], late, env).length, 0);
  assert.equal(planDepositWait([row({ moneyMayBeHere: true })], new Date(approvedAt.getTime() + DAY + 60_000), env).length, 0);
});

test("the bank data is late when a bank has not been loaded for a day; one of two copies loaded is enough; PayPal and no bank do not count", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const at = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000);
  assert.equal(bankFeedIsStale([], now), false, "without a bank the old rule stays");
  assert.equal(bankFeedIsStale([{ institution: "Chase", lastSyncedAt: at(2) }], now), false);
  assert.equal(bankFeedIsStale([{ institution: "Chase", lastSyncedAt: at(2) }, { institution: "BMO", lastSyncedAt: at(30) }], now), true);
  assert.equal(bankFeedIsStale([{ institution: "BMO", lastSyncedAt: at(300) }, { institution: "BMO", lastSyncedAt: at(1) }], now), false);
  assert.equal(bankFeedIsStale([{ institution: "PayPal", lastSyncedAt: null }], now), false);
  assert.equal(bankFeedIsStale([{ institution: "Chase", lastSyncedAt: null }], now), true);
});

test("an unanswered question about a Zelle holds the КП; answered either way it does not", () => {
  const hint = { transactionId: "z1", amount: 500 };
  const payload = { orders: [
    { id: "open", bankHint: hint },
    { id: "refused", bankHint: hint, bankHintDismissed: ["z1"] },
    { id: "none" },
  ] };
  assert.deepEqual([...projectsWithBankHint(payload)], ["open"]);
  assert.deepEqual([...projectsWithBankHint({ orders: [...payload.orders, { id: "paid", payments: [{ bankTransactionId: "z1" }] }] })], [], "recorded on a project");
  assert.deepEqual([...projectsWithBankHint(undefined)], []);
});

test("the owner is told once that the bank does not load and the client's Zelle cannot be checked", () => {
  const payload: Record<string, unknown> = { users: [{ id: "o", role: "owner" }, { id: "m", role: "manager" }], orders: [{ id: "o1", number: "R-1" }] };
  const now = new Date("2026-12-20T12:00:00.000Z");
  assert.equal(addBankStaleNotice(payload, [{ proposalId: "p1", orderId: "o1" }], now), true);
  assert.equal(addBankStaleNotice(payload, [{ proposalId: "p1", orderId: "o1" }], now), false);
  const rows = payload.notifications as Array<{ userId: string; title: string }>;
  assert.deepEqual(rows.map((item) => item.userId), ["o"]);
});
