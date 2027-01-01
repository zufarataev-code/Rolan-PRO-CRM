import assert from "node:assert/strict";
import test from "node:test";

import { handleMcpBody, type McpContext } from "./server";
import { MCP_TOOLS } from "./tools";
import { allowMcpCall } from "./rate-limit";
import { isOperationsAgentAction, isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

function context(allowWrites: boolean, calls: Array<Record<string, unknown>> = []): McpContext {
  return {
    integration: "claude",
    allowWrites,
    today: () => "2026-12-07",
    run: async (input) => {
      calls.push(input);
      return { ok: true, action: input.action, summary: "done", total: 0, items: [] };
    },
  };
}

const rpc = (method: string, params: Record<string, unknown> = {}, id: number | null = 1) =>
  JSON.stringify({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, params });

test("every MCP tool is an allowlisted Operations Agent action with the right write flag", () => {
  for (const tool of MCP_TOOLS) {
    assert.equal(isOperationsAgentAction(tool.action), true, tool.name);
    assert.equal(isOperationsAgentWriteAction(tool.action), tool.write, tool.name);
  }
});

test("initialize answers with a supported protocol version and the tools capability", async () => {
  const answer = (await handleMcpBody(rpc("initialize", { protocolVersion: "2025-03-26" }), context(false))) as any;
  assert.equal(answer.result.protocolVersion, "2025-03-26");
  assert.deepEqual(answer.result.capabilities, { tools: { listChanged: false } });
  const unknown = (await handleMcpBody(rpc("initialize", { protocolVersion: "1999-01-01" }), context(false))) as any;
  assert.equal(unknown.result.protocolVersion, "2025-06-18");
});

test("notifications get no answer", async () => {
  assert.equal(await handleMcpBody(rpc("notifications/initialized", {}, null), context(false)), null);
});

test("write tools are hidden and refused until the owner allows writes for the key", async () => {
  const listed = (await handleMcpBody(rpc("tools/list"), context(false))) as any;
  const names = listed.result.tools.map((tool: { name: string }) => tool.name);
  assert.ok(names.includes("find_crm_projects"));
  assert.ok(!names.includes("add_cold_prospects"));
  assert.ok(!names.includes("record_crm_project_actual_cost"));
  assert.ok(!names.includes("correct_crm_project_actual_cost"));
  assert.ok(!names.includes("reconcile_crm_historical_stripe_receipt"));
  assert.ok(!names.includes("reconcile_crm_historical_stripe_deposit"));
  for (const tool of listed.result.tools) assert.equal(tool.annotations.readOnlyHint, true);

  const calls: Array<Record<string, unknown>> = [];
  const refused = (await handleMcpBody(rpc("tools/call", { name: "add_cold_prospects", arguments: { companies: [{ companyName: "A" }] } }), context(false, calls))) as any;
  assert.equal(refused.error.code, -32602);
  assert.equal(calls.length, 0);

  const withWrites = (await handleMcpBody(rpc("tools/list"), context(true))) as any;
  assert.ok(withWrites.result.tools.some((tool: { name: string }) => tool.name === "add_cold_prospects"));
  assert.ok(withWrites.result.tools.some((tool: { name: string }) => tool.name === "record_crm_project_actual_cost"));
  assert.ok(withWrites.result.tools.some((tool: { name: string }) => tool.name === "correct_crm_project_actual_cost"));
  assert.ok(withWrites.result.tools.some((tool: { name: string }) => tool.name === "reconcile_crm_historical_stripe_receipt"));
  assert.ok(withWrites.result.tools.some((tool: { name: string }) => tool.name === "reconcile_crm_historical_stripe_deposit"));
});

test("a write gets a stable idempotency key per day; reads get none", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const args = { companies: [{ companyName: "Acme", phone: "8185551234" }] };
  await handleMcpBody(rpc("tools/call", { name: "add_cold_prospects", arguments: args }), context(true, calls));
  await handleMcpBody(rpc("tools/call", { name: "add_cold_prospects", arguments: args }), context(true, calls));
  await handleMcpBody(rpc("tools/call", { name: "add_cold_prospects", arguments: { ...args, idempotency_key: "batch-2026-12-07" } }), context(true, calls));
  await handleMcpBody(rpc("tools/call", { name: "find_crm_projects", arguments: { query: "R-26" } }), context(true, calls));

  assert.equal(calls[0].action, "upsert_cold_prospects");
  assert.match(String(calls[0].idempotencyKey), /^claude:2026-12-07:[0-9a-f]{64}$/);
  assert.equal(calls[0].idempotencyKey, calls[1].idempotencyKey);
  assert.equal(calls[2].idempotencyKey, "claude:batch-2026-12-07");
  assert.equal("idempotency_key" in (calls[2].args as object), false);
  assert.equal(calls[3].idempotencyKey, null);
});

test("publishing a КП looks at the CRM anew each time: a dry run after an edit is not the morning's answer", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const args = { project: "R-1", dry_run: true };
  await handleMcpBody(rpc("tools/call", { name: "publish_crm_proposal", arguments: args }), context(true, calls));
  await handleMcpBody(rpc("tools/call", { name: "publish_crm_proposal", arguments: args }), context(true, calls));
  assert.match(String(calls[0].idempotencyKey), /^claude:2026-12-07:/);
  assert.notEqual(calls[0].idempotencyKey, calls[1].idempotencyKey);
});

test("tool results come back as text and structured content", async () => {
  const answer = (await handleMcpBody(rpc("tools/call", { name: "list_cold_prospects", arguments: {} }), context(false))) as any;
  assert.equal(answer.result.isError, false);
  assert.equal(JSON.parse(answer.result.content[0].text).ok, true);
  assert.equal(answer.result.structuredContent.action, "list_cold_prospects");
});

test("bad JSON, unknown methods and unknown tools are JSON-RPC errors", async () => {
  assert.equal(((await handleMcpBody("{", context(false))) as any).error.code, -32700);
  assert.equal(((await handleMcpBody(rpc("sampling/createMessage"), context(false))) as any).error.code, -32601);
  assert.equal(((await handleMcpBody(rpc("tools/call", { name: "delete_everything" }), context(true))) as any).error.code, -32602);
});

test("the per-connector rate limit stops a runaway loop", () => {
  const now = 1_000_000;
  let allowed = 0;
  for (let i = 0; i < 200; i++) if (allowMcpCall("test-bucket", now)) allowed++;
  assert.equal(allowed, 120);
  assert.equal(allowMcpCall("test-bucket", now + 61_000), true);
});
