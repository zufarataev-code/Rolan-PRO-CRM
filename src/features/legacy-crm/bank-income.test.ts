import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-04: «интегрированы карты бизнес-счет. Это Бима и Chase Bank… сделать приход в CRM.
// Я тебя просил об этом неоднократно».
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");

function fn(name: string) {
  const start = html.search(new RegExp(`\\n(async )?function ${name}\\(`));
  const end = html.indexOf("\n}\n", start + 1);
  assert.ok(start >= 0 && end > start, name);
  return html.slice(start, end + 3);
}

function world(orders: any[], proposals: any[] = [], selected = "") {
  const fetches: any[] = [];
  const ctx: any = {
    db: { orders, proposals, clients: [{ id: "c1", name: "Maria Lopez" }, { id: "c2", name: "John Smith" }], finance: { accounts: [{ id: "facc_chase", name: "Chase", last4: "4321" }] } },
    state: { currentUserId: "owner", view: "accounting" },
    fetches,
    saved: 0,
    rendered: 0,
    bankIncomeRows: [],
    document: { getElementById: () => ({ value: selected }) },
    bank: [],
    fetch: async (url: string, init: any) => {
      if (!init.body) return { ok: ctx.bank !== null, status: 503, json: async () => ({ data: { transactions: ctx.bank } }) };
      fetches.push({ url, body: JSON.parse(init.body) });
      return { ok: true };
    },
    alert: (text: string) => { throw new Error(`alert: ${text}`); },
    confirm: () => true,
    console,
    save: () => { ctx.saved += 1; },
    render: () => { ctx.rendered += 1; },
    uid: () => String(Math.random()).slice(2, 8),
    fmtMoney: (n: number) => `$${Number(n).toFixed(2)}`,
    paymentLocalDate: () => "2026-12-04",
    currentUser: () => ({ role: "owner" }),
    getOrder: (id: string) => orders.find((o) => o.id === id),
    getClient: (id: string) => ctx.db.clients.find((c: any) => c.id === id),
    financialOrders: () => orders,
    orderRevenue: (o: any) => o.total,
    financeData: () => ctx.db.finance,
    orderExpectedDeposit: (o: any) => Math.min(o.total * 0.1, 1000),
    companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
    getPremiumProposalByOrder: (id: string) => proposals.find((p) => p.orderId === id),
    premiumProposalsForOrder: (id: string) => proposals.filter((p) => p.orderId === id),
    syncServerDepositPaid: () => {},
  };
  vm.createContext(ctx);
  for (const name of [
    "orderPayments", "orderPaidTotal", "syncOrderPaid", "addOrderPayment", "orderAmountDue", "markOrderDepositReceived", "paymentCoversDeposit",
    "bankIncomeLinkedIds", "bankIncomeOpenOrders", "bankIncomeSuggestions", "bankIncomeFinanceAccount", "bankIncomeMarkBank", "bankIncomeApply", "bankIncomeKeep", "bankIncomeRecord",
    "bankIncomeLoad", "bankNameWords", "bankPayerWords", "bankIncomePayerIs", "bankIncomeNameMentioned", "orderPaidBeforeCrm", "bankIncomePlan", "bankHintOf", "bankHintRow", "bankHintAccept", "bankHintDismiss",
  ]) vm.runInContext(fn(name), ctx);
  const stages = readFileSync(join(process.cwd(), "private/legacy/production-stages.js"), "utf8");
  for (const name of ["projectEnteredRetroactively", "projectMoneyOpen", "projectMoneyClosedText"]) {
    const at = stages.indexOf(`function ${name}(`);
    vm.runInContext(stages.slice(at, stages.indexOf("\n}\n", at) + 3), ctx);
  }
  vm.runInContext(html.match(/\nconst BANK_NAME_NOISE = .*;/)![0], ctx);
  vm.runInContext(html.match(/\nconst OLD_ORDERS_PAID_BEFORE = .*;/)![0], ctx);
  vm.runInContext(html.match(/\nconst BANK_HINT_DAYS = .*;/)![0], ctx);
  return ctx;
}

const chaseTx = { transactionId: "tx1", date: "2026-12-02", amount: 1000, name: "Zelle from MARIA LOPEZ", institution: "Chase", mask: "4321", category: "OTHER_INCOME" };

test("a bank payment finds its project: the client's own report first, then the exact balance or the deposit", () => {
  const orders = [
    { id: "o1", number: "R-1", clientId: "c1", total: 10_000, payments: [] },
    { id: "o2", number: "R-2", clientId: "c2", total: 1_000, payments: [], depositReceived: true },
    { id: "o3", number: "R-3", clientId: "c2", total: 5_000, payments: [{ amount: 5_000 }] },
  ];
  const ctx = world(orders, [{ orderId: "o1", paymentClaim: { status: "pending_review", amount: 1000 } }]);
  const found = ctx.bankIncomeSuggestions(chaseTx);
  assert.equal(found.map((x: any) => x.o.id).join(), "o1,o2", "the paid-off project is not offered");
  assert.ok(found[0].reasons.includes("клиент сообщил об этой оплате"));
  assert.ok(found[0].reasons.includes("аванс"));
  assert.ok(found[0].reasons.includes("имя клиента в платеже"));
  assert.equal(found[1].reasons.join(), "ровно остаток");
});

test("«Записать оплату» records a confirmed project payment once, on the matching account, and tells the bank", async () => {
  const orders = [{ id: "o1", number: "R-1", clientId: "c1", status: "proposal_accepted", total: 10_000, payments: [], timeline: [] }];
  const proposals = [{ orderId: "o1", paymentClaim: { status: "pending_review", amount: 1000 } }];
  const ctx = world(orders, proposals, "o1");
  ctx.bankIncomeRows = [chaseTx];
  await ctx.bankIncomeRecord("tx1");
  const payment = orders[0].payments[0] as any;
  assert.equal(payment.amount, 1000);
  assert.equal(payment.date, "2026-12-02", "the bank's date, not today");
  assert.equal(payment.method, "zelle");
  assert.equal(payment.accountId, "facc_chase", "Chase ••4321 is the CRM's own Chase account");
  assert.equal(payment.bankTransactionId, "tx1");
  assert.equal(payment.confirmed, true);
  assert.equal((orders[0] as any).paid, 1000);
  assert.equal(proposals[0].paymentClaim.status, "confirmed", "the client's report is settled");
  assert.equal((orders[0] as any).depositReceived, true, "$1 000 of a $10 000 project is the deposit");
  assert.deepEqual(ctx.fetches.map((f: any) => [f.url, f.body.category_code]), [["/api/v1/finance/bank/transactions/tx1", "CLIENT_PAYMENT"]]);
  await assert.rejects(ctx.bankIncomeRecord("tx1"), /уже записан/, "the same bank payment never goes in twice");
  assert.equal(orders[0].payments.length, 1);
});

test("client money from the bank is never also written as a finance operation (it would count twice)", () => {
  const start = html.indexOf("async function bankIncomeRecord(");
  const body = html.slice(start, html.indexOf("\n}\n", start));
  assert.doesNotMatch(body, /finance\w*\.transactions|financeSaveTransaction/);
  assert.match(html, /\$\{renderBankIncomeCard\(\)\}/, "the list stands on «Деньги → Обзор»");
  assert.match(html, /fetch\('\/api\/v1\/finance\/bank\/income'/);
  assert.match(html, /\.\.\.\(data\.bankTransactionId \? \{ bankTransactionId: data\.bankTransactionId, confirmed: true \} : \{\}\)/);
});

// Owner, 2026-12-26: «когда клиент оплачивает Zelle, нужно как-то это переплетать и менять статус».
const zelle = (over: Record<string, unknown> = {}) => ({ transactionId: "z1", date: "2026-12-03", amount: 1000, name: "Zelle payment from MARIA J LOPEZ BACabc123", institution: "Chase", mask: "4321", category: "OTHER_INCOME", ...over });
const signedKp = (over: Record<string, unknown> = {}) => ({ orderId: "o1", proposalId: "p1", depositId: "d1", amount: 1000, signedOn: "2026-12-02", signer: "Maria Lopez", ...over });
const crmKp = { orderId: "o1", canonicalProposalId: "p1" };
const project = (over: Record<string, unknown> = {}) => ({ id: "o1", number: "R-1", clientId: "c1", status: "proposal_accepted", total: 10_000, payments: [], timeline: [], ...over });
const planOf = (orders: any[], rows: any[], kps: any[] = [signedKp()], crm: any[] = [crmKp]) => {
  const plan = world(orders, crm).bankIncomePlan(rows, kps, "2026-12-04");
  return { sure: Array.from(plan.sure as any[]).map((x: any) => `${x.tx.transactionId}:${x.orderId}`), maybe: Array.from(plan.maybe as any[]).map((x: any) => `${x.tx.transactionId}:${x.orderId}:${x.reason}`) };
};

test("a Zelle is certain only when the signed КП, the exact deposit, the day and the payer's full name all agree", () => {
  assert.deepEqual(planOf([project()], [zelle()]), { sure: ["z1:o1"], maybe: [] });
  assert.deepEqual(planOf([project()], [zelle({ pending: true })]), { sure: [], maybe: [] }, "money the bank has not posted has not come");
  assert.deepEqual(planOf([project()], [zelle({ name: "Zelle payment from PETER WONG" })]), { sure: [], maybe: ["z1:o1:сумма аванса"] }, "somebody else's name");
  assert.deepEqual(planOf([project()], [zelle({ name: "Zelle payment from MARIA GARCIA" })]).sure, [], "a first name alone is not the client");
  assert.deepEqual(planOf([project()], [zelle({ amount: 900 })]).sure, [], "another sum");
  assert.deepEqual(planOf([project()], [zelle({ date: "2026-12-01" })]).sure, [], "money from before the signature");
  assert.deepEqual(planOf([project()], [zelle()], [signedKp({ signedOn: "" })]).sure, [], "the client has not signed: his Zelle never accepts the КП for him");
  assert.deepEqual(planOf([project()], [zelle()], [signedKp()], [{ orderId: "o1", canonicalProposalId: "p2" }]).sure, [], "a КП replaced by a newer one");
  assert.deepEqual(planOf([project({ payments: [{ amount: 1000, method: "zelle" }] })], [zelle()]), { sure: [], maybe: [] }, "already written by hand: neither recorded nor asked");
  assert.deepEqual(planOf([project({ bankHintDismissed: ["z1"] })], [zelle()]), { sure: [], maybe: [] }, "the owner said «не этот проект»");
  assert.deepEqual(planOf([project()], [zelle({ name: "CHECK 1022 MARIA LOPEZ" })]), { sure: [], maybe: [] }, "only Zelle");
  assert.deepEqual(planOf([project()], [zelle({ name: "Zelle payment from PETER WONG", date: "2026-11-01" })]).maybe, [], "an old unknown payment is not asked about");
});

// Owner, 2026-12-28: «пока клиент не апрувнул предложение, мы аванс не можем взять на руки. Это жёсткое правило».
test("a Zelle that came before the client accepted the КП is not lost and not an advance: asked, recorded only after his yes", async () => {
  const early = project({ status: "proposal_sent" });
  const unsigned = planOf([early], [zelle()], [signedKp({ signedOn: "" })]);
  assert.deepEqual([unsigned.sure, unsigned.maybe.length], [[], 1]);
  const long = zelle({ date: "2026-11-05" });
  assert.deepEqual(planOf([project()], [long], [signedKp({ signedOn: "2026-12-03" })]).maybe.length, 1, "he signed a month later: still asked");
  assert.deepEqual(planOf([project()], [long], [signedKp({ signedOn: "2026-11-10" })]).maybe.length, 0, "both are long ago");
  const hint = { transactionId: "z1", amount: 1000, date: "2026-12-03", name: "Zelle payment from MARIA LOPEZ", institution: "Chase", mask: "4321", reason: "имя клиента" };
  const o: any = project({ status: "proposal_sent", bankHint: hint });
  const ctx = world([o], [crmKp], "o1");
  ctx.bank = [zelle()];
  const said: string[] = [];
  ctx.alert = (text: string) => { said.push(text); };
  await ctx.bankHintAccept("o1");
  ctx.bankIncomeRows = [zelle()];
  await ctx.bankIncomeRecord("z1");
  assert.deepEqual([o.payments.length, o.depositReceived, o.status, o.bankHint?.transactionId], [0, undefined, "proposal_sent", "z1"]);
  assert.equal(said.length, 2);
  assert.match(said[1], /^Клиент ещё не принял КП.*Платёж останется в этом списке\.$/);
  o.kpOnline = { signedAt: "2026-12-04T10:00:00Z" };
  await ctx.bankHintAccept("o1");
  assert.deepEqual([o.payments.length, o.depositReceived], [1, true]);
});

test("the sender decides, not the memo: another person's Zelle that mentions the client is only a question", () => {
  const plan = (name: string) => planOf([project()], [zelle({ name })]);
  for (const name of ["ZELLE FROM MARIA LOPEZ", "Zelle payment from MARIA LOPEZ . QA0KC45Y98T", "Zelle payment from LOPEZ MARIA", "Zelle from: María López for window film", "Zelle payment from MARIA LOPEZ memo JOHN SMITH"]) {
    assert.deepEqual(plan(name).sure, ["z1:o1"], name);
  }
  for (const name of [
    "Zelle payment from JOHN LOPEZ memo MARIA birthday", "Zelle payment from JOHN LOPEZ MARIA birthday", "Zelle payment from JOHN LOPEZ; MARIA", "Zelle payment from JOHN SMITH for MARIA LOPEZ",
    "Zelle payment JOHN SMITH memo from MARIA LOPEZ", "Zelle MARIA LOPEZ", "Zelle payment from MARIA QA1 LOPEZ",
  ]) {
    const { sure, maybe } = plan(name);
    assert.deepEqual([sure, maybe.length], [[], 1], name);
  }
  assert.deepEqual(plan("Zelle payment from JOHN LOPEZ memo MARIA birthday").maybe, ["z1:o1:имя клиента в тексте платежа и сумма аванса"]);
});

test("two payments or two projects that fit equally are left to the owner", () => {
  const second = project({ id: "o2", number: "R-2" });
  const both = planOf([project(), second], [zelle()], [signedKp(), signedKp({ orderId: "o2", proposalId: "p2", depositId: "d2" })], [crmKp, { orderId: "o2", canonicalProposalId: "p2" }]);
  assert.deepEqual(both.sure, []);
  assert.deepEqual(both.maybe.map((x: string) => x.slice(0, 5)).sort(), ["z1:o1", "z1:o2"]);
  assert.deepEqual(planOf([project()], [zelle(), zelle({ transactionId: "z2" })]).sure, [], "the same sum twice from the same person");
  const debt = project({ id: "o2", number: "R-2", status: "completed", total: 1000, depositReceived: true });
  assert.deepEqual(planOf([project(), debt], [zelle()]).sure, [], "the same client owes the same sum on another project");
});

test("an old TintWiz order paid before the CRM is never recorded or asked about; one that still owes is", () => {
  const old = (over: Record<string, unknown> = {}) => project({ _importSource: "wiz", status: "installation_done", installationDoneAt: "2026-11-20", ...over });
  assert.deepEqual(planOf([old()], [zelle()]), { sure: [], maybe: [] });
  assert.deepEqual(planOf([old()], [zelle({ amount: 10_000 })], []), { sure: [], maybe: [] }, "the exact balance is not a debt either");
  assert.equal(planOf([old({ oldOrderStillOwed: { at: "2026-12-26" } })], [zelle({ amount: 10_000 })], []).maybe.length, 1);
});

test("a matched Zelle is a payment of the project with the bank's date, marked as found by the CRM, and moves the deposit once", () => {
  const o: any = project({ statusTags: ["deposit_wait", "vip"] });
  const ctx = world([o], [crmKp]);
  ctx.bankIncomeApply(o, zelle(), { auto: true, depositId: "d1" });
  const [pay] = o.payments;
  assert.deepEqual([pay.amount, pay.date, pay.method, pay.bankTransactionId, pay.autoMatched, pay.recordedBy, pay.kpDepositId, pay.confirmed], [1000, "2026-12-03", "zelle", "z1", true, null, "d1", true]);
  assert.equal(o.depositReceived, true);
  assert.deepEqual([...o.statusTags], ["vip"], "«Ждёт аванс» goes, the rest stays");
  assert.deepEqual(world([o], [crmKp]).bankIncomePlan([zelle()], [signedKp()], "2026-12-04").sure.length, 0, "never twice");
});

test("the question on the card: «да» records it through the same path, «не этот проект» never asks again", async () => {
  const hint = { transactionId: "z1", amount: 1000, date: "2026-12-03", name: "Zelle payment from PETER WONG", institution: "Chase", mask: "4321", reason: "сумма аванса" };
  const yes: any = project({ bankHint: hint });
  const ctx = world([yes], [crmKp]);
  assert.equal(ctx.orderPaidTotal(yes), 0, "a question is not money");
  ctx.bank = [{ ...hint, pending: false }];
  await ctx.bankHintAccept("o1");
  assert.equal(yes.payments[0].bankTransactionId, "z1");
  assert.equal(yes.payments[0].autoMatched, undefined);
  assert.equal(yes.depositReceived, true);
  assert.equal(yes.bankHint, null);
  assert.equal(ctx.fetches[0].body.category_code, "CLIENT_PAYMENT");
  const no: any = project({ bankHint: hint });
  const other = world([no], [crmKp]);
  other.bankHintDismiss("o1");
  assert.equal(no.payments.length, 0);
  assert.equal(other.bankHintOf(no), null);
  assert.deepEqual([...no.bankHintDismissed], ["z1"]);
  const asManager: any = project({ bankHint: hint });
  const manager = world([asManager], [crmKp]);
  manager.currentUser = () => ({ role: "manager" });
  await manager.bankHintAccept("o1");
  assert.equal(asManager.payments.length, 0, "only the owner answers about the bank");
});

test("«да» asks the bank again: money it removed or corrected is not recorded, a copy of the same operation is", async () => {
  const hint = { transactionId: "z1", amount: 1000, date: "2026-12-03", name: "Zelle payment from PETER WONG", institution: "Chase", mask: "4321", reason: "сумма аванса" };
  const press = async (bank: any[] | null) => {
    const o: any = project({ bankHint: hint });
    const ctx = world([o], [crmKp]);
    const said: string[] = [];
    Object.assign(ctx, { bank, alert: (text: string) => said.push(text), console: { warn() {} } });
    await Promise.all([ctx.bankHintAccept("o1"), ctx.bankHintAccept("o1")]);
    return { paid: o.payments.map((pay: any) => pay.bankTransactionId).join(), asked: Boolean(o.bankHint), said: said.length > 0 };
  };
  assert.deepEqual(await press([hint]), { paid: "z1", asked: false, said: false }, "pressed twice, recorded once");
  assert.deepEqual(await press([]), { paid: "", asked: false, said: true }, "removed");
  assert.deepEqual(await press([{ ...hint, amount: 900 }]), { paid: "", asked: false, said: true }, "corrected");
  assert.deepEqual(await press([{ ...hint, pending: true }]), { paid: "", asked: false, said: true }, "not posted any more");
  assert.deepEqual(await press([{ ...hint, transactionId: "z9" }]), { paid: "z9", asked: false, said: false }, "the bank's other connection");
  assert.deepEqual(await press(null), { paid: "", asked: true, said: true }, "no answer from the bank: the question stays");
});
