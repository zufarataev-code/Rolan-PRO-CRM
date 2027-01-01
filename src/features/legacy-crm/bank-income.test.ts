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
    "bankIncomeLinkedIds", "bankIncomeOpenOrders", "bankIncomeSuggestions", "bankIncomeFinanceAccount", "bankIncomeMarkBank", "bankIncomeRecord", "bankIncomeExistingCandidates", "bankIncomeReconcileExisting",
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

test("already paid historical lump reconciles $2500 + $1 + $2504 without new revenue", async () => {
  const orders:any[]=[{id:"aura",number:"R-1",clientId:"c1",total:5005.000217402054,paid:5005.000217402054,status:"completed",depositReceived:true,payments:[{id:"legacy",amount:5005,date:"2026-12-23",method:"zelle",note:"Оплата из старой CRM"},{id:"round",amount:0.000217402053749538,date:"2026-12-23",method:"zelle",note:"Фактическая оплата при переносе проекта"}]}];
  const ctx=world(orders,[],"aura|legacy");
  ctx.db.clients[0].name="Smart Aura";
  const txs=[{...chaseTx,transactionId:"a",amount:2500,date:"2026-12-01",name:"Zelle AURA SMART FILM"},{...chaseTx,transactionId:"b",amount:1,date:"2026-12-01",name:"Zelle AURA SMART FILM"},{...chaseTx,transactionId:"c",amount:2504,date:"2026-12-21",name:"Zelle AURA SMART FILM"}];
  assert.equal(ctx.bankIncomeOpenOrders().length,0);
  for(const tx of txs){ctx.bankIncomeRows=[tx];assert.equal(ctx.bankIncomeExistingCandidates(tx).length,1);await ctx.bankIncomeReconcileExisting(tx.transactionId);}
  assert.equal(orders[0].paid,5005.000217402054);
  assert.equal(orders[0].status,"completed");
  assert.ok(Math.abs(ctx.orderPaidTotal(orders[0])-5005.000217402054)<1e-8);
  assert.equal(orders[0].payments.filter((p:any)=>p.bankTransactionId).length,3);
  assert.deepEqual(orders[0].payments.filter((p:any)=>p.bankTransactionId).map((p:any)=>p.date).sort(),["2026-12-01","2026-12-01","2026-12-21"]);
  assert.equal(ctx.fetches.length,3);
  await assert.rejects(ctx.bankIncomeReconcileExisting("c"),/Выберите существующую оплату/);
  assert.equal(ctx.fetches.length,3);
});
test("pending or stale/insufficient existing payment cannot be reconciled",async()=>{
  const orders:any[]=[{id:"a",number:"R-1",clientId:"c1",total:500,paid:500,status:"completed",payments:[{id:"old",amount:500,date:"2026-12-23",method:"wire",note:"Оплата из старой CRM"}]}];
  const ctx=world(orders,[],"a|old");ctx.bankIncomeRows=[{...chaseTx,amount:600}];
  await assert.rejects(ctx.bankIncomeReconcileExisting("tx1"),/Выберите существующую оплату/);
  ctx.bankIncomeRows=[{...chaseTx,amount:300,pending:true}];await assert.rejects(ctx.bankIncomeReconcileExisting("tx1"),/Выберите существующую оплату/);
  assert.equal(ctx.fetches.length,0);assert.equal(ctx.orderPaidTotal(orders[0]),500);
});
test("bank not marked until existing-payment reconciliation save acknowledged",async()=>{
  const orders:any[]=[{id:"a",number:"R-1",clientId:"c1",total:500,paid:500,status:"completed",payments:[{id:"old",amount:500,date:"2026-12-23",method:"wire",note:"Оплата из старой CRM"}]}];
  const ctx=world(orders,[],"a|old");ctx.bankIncomeRows=[{...chaseTx,amount:300}];ctx.cloudPersistConfirmed=async()=>false;
  await assert.rejects(ctx.bankIncomeReconcileExisting("tx1"),/Сохранение сверки/);
  assert.equal(ctx.fetches.length,0);assert.equal(ctx.orderPaidTotal(orders[0]),500);
});
