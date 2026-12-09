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
    fetch: async (url: string, init: any) => { fetches.push({ url, body: JSON.parse(init.body) }); return { ok: true }; },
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
    companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
    getPremiumProposalByOrder: (id: string) => proposals.find((p) => p.orderId === id),
    premiumProposalsForOrder: (id: string) => proposals.filter((p) => p.orderId === id),
    syncServerDepositPaid: () => {},
  };
  vm.createContext(ctx);
  for (const name of [
    "orderPayments", "orderPaidTotal", "syncOrderPaid", "addOrderPayment", "orderAmountDue", "markOrderDepositReceived", "paymentCoversDeposit",
    "bankIncomeLinkedIds", "bankIncomeOpenOrders", "bankIncomeChaseMatch", "bankIncomeSuggestions", "bankIncomeFinanceAccount", "bankIncomeMarkBank", "bankIncomeRecord",
  ]) vm.runInContext(fn(name), ctx);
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
  const orders = [{ id: "o1", number: "R-1", clientId: "c1", total: 10_000, payments: [], timeline: [] }];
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

// Owner, 2026-12-08: «Давай подключим чейз для приема платежей».
test("a Chase link payment is found net of the Chase fee and credits the project with the deposit itself", async () => {
  const kpOnline = { proposalId: "p1", depositId: "d1", depositStatus: "pending", amount: 500, chaseLink: "https://pay.chase.com/x", chaseAmount: 515 };
  const orders = [{ id: "o1", number: "R-1", clientId: "c1", total: 5_000, payments: [], timeline: [], kpOnline }];
  const ctx = world(orders, [{ orderId: "o1", canonicalProposalId: "p1" }], "o1");
  const net = +(515 - (515 * 0.035 + 0.10)).toFixed(2); // what Chase deposits after its fee
  const tx = { transactionId: "tx9", date: "2026-12-09", amount: net, name: "CHASE QUICKACCEPT DEPOSIT", institution: "Chase", mask: "4321" };
  const found = ctx.bankIncomeSuggestions(tx);
  assert.equal(found[0]?.o.id, "o1");
  assert.ok(found[0].reasons.includes("аванс по ссылке Chase"));
  assert.ok(found[0].score >= 70, "a sure match comes chosen; the owner still presses");
  assert.equal(ctx.bankIncomeChaseMatch(orders[0], 515)?.base, 500, "Chase may also deposit the full sum");
  assert.equal(ctx.bankIncomeChaseMatch(orders[0], net - 1), null, "less than the fee allows is not this payment");
  assert.equal(ctx.bankIncomeChaseMatch(orders[0], 515.5), null);

  ctx.bankIncomeRows = [tx];
  await ctx.bankIncomeRecord("tx9");
  const payment = orders[0].payments[0] as any;
  assert.equal(payment.amount, 500, "the project gets the deposit, not the card fee");
  assert.equal(payment.method, "card");
  assert.equal(payment.bankTransactionId, "tx9");
  assert.match(payment.note, /Chase QuickAccept/);
  assert.equal((orders[0] as any).depositReceived, true);
});

test("a Chase match never fires without a saved link, for another KP version or after the deposit came", () => {
  const base = { proposalId: "p1", depositId: "d1", amount: 500, chaseLink: "https://pay.chase.com/x", chaseAmount: 515 };
  const ctx = world([], [{ orderId: "o1", canonicalProposalId: "p2" }]);
  assert.equal(ctx.bankIncomeChaseMatch({ id: "o1", kpOnline: { ...base } }, 515), null, "the link belongs to an older KP");
  assert.equal(ctx.bankIncomeChaseMatch({ id: "o9", kpOnline: { ...base, chaseLink: "" } }, 515), null);
  assert.equal(ctx.bankIncomeChaseMatch({ id: "o9", depositReceived: true, kpOnline: { ...base } }, 515), null);
});
