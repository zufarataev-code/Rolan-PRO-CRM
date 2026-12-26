import assert from "node:assert/strict";
import test from "node:test";
import { financeCloseReadiness } from "./finance-close";
const now = Date.parse("2026-12-22T16:00:00Z");
const connection = (connectionId: string, institution: string, lastSyncedAt = "2026-12-22T15:00:00Z") => ({ connectionId, institution, status: "active", errorCode: null, lastSyncedAt });
const account = (accountId: string, connectionId: string, institution: string, mask = "1234") => ({ accountId, connectionId, institution, mask, name: "Business", type: "depository", currency: "USD" });
const operation = (transactionId: string, accountId: string, pending = false) => ({ transactionId, accountId, amount: 42, date: "2026-12-22", name: "test", merchant: null, pending, category: null });
test("missing Chase and duplicated BMO block unsafe consolidation", () => {
  const result = financeCloseReadiness({ connections: [connection("x","BMO"),connection("y","BMO")], accounts: [account("a","x","BMO"),account("b","y","BMO")], transactions: [operation("a1","a")], hasMore: false }, now);
  assert.deepEqual(result.sources.map(s => s.issue), ["missing","duplicate"]);
  assert.equal(result.isPartial,true);
  assert.deepEqual(result.review,[]);
});
test("only distinct, posted transactions from healthy known sources enter review", () => {
  const result = financeCloseReadiness({ connections: [connection("c","Chase"),connection("b","BMO","2026-12-20T00:00:00Z"),connection("p","PayPal")], accounts: [account("a","c","Chase"),account("b","b","BMO"),account("p","p","PayPal")], transactions: [operation("1","a",true),operation("2","p"),operation("3","b"),operation("4","a"),operation("4","a")], hasMore: false }, now);
  assert.deepEqual(result.sources.map(s => s.issue), ["ready","stale"]);
  assert.equal(result.review.length,1);
  assert.equal(result.review[0].accountLabel,"Chase · Business · ••1234");
});
test("a stale connection is not healthy even with a recent transaction", () => {
  const result = financeCloseReadiness({ connections: [{...connection("c","Chase"),errorCode:"ITEM_LOGIN_REQUIRED"}], accounts: [account("a","c","Chase")], transactions: [operation("1","a")], hasMore: true }, now);
  assert.equal(result.sources[0].issue,"connection");
  assert.deepEqual(result.review,[]);
});
