import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MCP_TOOLS } from "@/lib/mcp/tools";
import { isOperationsAgentAction, isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

// Owner, 2026-12-07 (call): «ко всем сервисам, которые мы привлекаем в работе проекта, у тебя должен быть доступ».
const SERVICE_TOOLS = ["list_services", "list_calls", "list_client_messages", "bank_summary"];

test("the gateway reads services, calls, client messages and bank accounts — and only reads", () => {
  for (const name of SERVICE_TOOLS) {
    const tool = MCP_TOOLS.find((item) => item.name === name);
    assert.ok(tool, name);
    assert.equal(tool.write, false, name);
    assert.equal(isOperationsAgentAction(tool.action), true, name);
    assert.equal(isOperationsAgentWriteAction(tool.action), false, name);
  }
});

test("company services are closed to a key narrowed to one manager, and no key or password leaves the server", () => {
  const index = readFileSync("src/lib/operations-agent/index.ts", "utf8");
  assert.match(index, /if \(actor\.cold_scope\) return invalidResult\(action, "This key sees one manager's records only; company services need the owner's key\.", "forbidden"\);/);
  const source = readFileSync("src/lib/operations-agent/services-read.ts", "utf8");
  assert.doesNotMatch(source, /process\.env|access_token|decryptBankSecret|plaidClientFromSettings/);
  assert.doesNotMatch(source, /\.update\(|\.updateMany\(|\.create\(|\.createMany\(|\.upsert\(|\.delete\(|\.deleteMany\(|\$executeRaw|sendSms|sendWhatsApp/);
});

// Owner, 2026-12-07: «подключи Zadarma, чтобы агент мог слушать записи».
test("the gateway reads a call's text and review; making them is a write the owner switches on", () => {
  const read = MCP_TOOLS.find((item) => item.name === "get_call_review");
  const make = MCP_TOOLS.find((item) => item.name === "transcribe_call");
  assert.ok(read && make);
  assert.equal(read.write, false);
  assert.equal(make.write, true);
  assert.equal(isOperationsAgentWriteAction(make.action), true);
  assert.equal(isOperationsAgentWriteAction(read.action), false);
  const index = readFileSync("src/lib/operations-agent/index.ts", "utf8");
  assert.match(index, /await analyzeZadarmaCall\(callId, \{ tags: normalizeAnalysisTags\(args\.tags\), force: args\.again === true \}\)/);
  assert.equal(index.match(/only the owner's key (reads|reviews) them\./g)?.length, 2);
});

test("paging, dates and phone matching of the service reads", async () => {
  // The module pulls the database client in; only its pure helpers are used here.
  const source = readFileSync("src/lib/operations-agent/services-read.ts", "utf8");
  const pick = (name: string) => {
    const start = source.indexOf(`export function ${name}(`);
    return source.slice(start, source.indexOf("\n}\n", start) + 3).replace("export ", "");
  };
  const ts = await import("typescript");
  const js = ts.transpileModule(
    `const text = (value: unknown, max = 160) => (typeof value === "string" ? value.trim().slice(0, max) : "");\nconst digits = (value: unknown) => String(value ?? "").replace(/\\D/g, "");\n${pick("pageOf")}\n${pick("sinceOf")}\n${pick("callsWhere")}\n${pick("messagesWhere")}\nexports.api = { pageOf, sinceOf, callsWhere, messagesWhere };`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const box: { api?: any } = {};
  new Function("exports", js)(box);
  const { pageOf, sinceOf, callsWhere, messagesWhere } = box.api;
  assert.deepEqual(pageOf({}, 30, 100), { limit: 30, offset: 0 });
  assert.deepEqual(pageOf({ limit: 5000, offset: -3 }, 30, 100), { limit: 100, offset: 0 });
  assert.equal(sinceOf("not a date"), undefined);
  assert.equal(sinceOf("2026-12-01")?.toISOString().slice(0, 10), "2026-12-01");
  // Review of PR 687: the filters reach the database, so an old call or message of a client is still found.
  assert.deepEqual(callsWhere({ phone: "+1 (805) 555-0100" }), { phone_number: { endsWith: "8055550100" } });
  assert.deepEqual(callsWhere({ phone: "100", direction: "IN" }), { internal_number: "100", direction: { startsWith: "in", mode: "insensitive" } });
  assert.deepEqual(callsWhere({}), {});
  const byPhone = messagesWhere({ query: "(805) 555-0100" });
  assert.deepEqual(byPhone.OR.slice(0, 2), [{ from_number: { endsWith: "8055550100" } }, { to_number: { endsWith: "8055550100" } }]);
  assert.deepEqual(messagesWhere({ query: "счёт 2 окна" }).OR[0], { body: { contains: "счёт 2 окна", mode: "insensitive" } });
  assert.match(source, /prisma\.zadarmaCall\.count\(\{ where \}\)/);
  assert.match(source, /prisma\.twilioMessage\.count\(\{ where \}\)/);
});
