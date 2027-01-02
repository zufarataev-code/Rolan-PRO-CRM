import { randomUUID } from "node:crypto";

import { buildOperationsRequestFingerprint } from "@/lib/operations-agent/idempotency";
import type { OperationsAgentResult } from "@/lib/operations-agent";
import { MCP_TOOLS, mcpToolListing } from "@/lib/mcp/tools";

/**
 * Minimal MCP server (Streamable HTTP, stateless, JSON responses only).
 * Claude and ChatGPT custom connectors call it with a per-key URL. Every tool
 * call goes through the Operations Agent, so it is allowlisted, receipted in
 * the activity log and idempotent.
 */

export const MCP_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
const SERVER_INFO = { name: "rolanpro-crm", title: "RolanPRO CRM", version: "1.0.0" };

const INSTRUCTIONS =
  "RolanPRO CRM (window film company, Los Angeles). Search projects, clients, website leads and the cold-call base. " +
  "Write tools appear only when the owner allowed writes for this key: add_cold_prospects adds companies to the cold-call base without duplicates, " +
  "add_crm_task sets a task for a person of the team, create_crm_project creates a new project the same way the CRM's form does, " +
  "update_crm_project changes an existing project (client details, address, consultation, measurement and installation dates, people, notes) with the same rules and history as the CRM card, " +
  "replace_crm_project_windows replaces a project's measured windows from a list of glass sizes in inches, each with its room (dry_run shows them first), " +
  "edit_crm_project_window adds, changes or removes one window, set_crm_project_film puts a catalog film on the project, a room or windows, " +
  "create_crm_proposal and update_crm_proposal prepare the КП draft (rooms and windows in it, film, payment, hidden sizes; prices from the catalog), publish_crm_proposal publishes that КП the way the CRM's own button does and gives the client link (dry_run shows the total first; it sends nothing), " +
  "reconcile_crm_historical_stripe_deposit verifies a previously captured first external deposit and accepted source proposal, or reconciles an existing paid aggregate into dated receipts with reconcile_existing=true. Preview and confirm exact source evidence. Never increases an existing payment total or changes the internal contract, status, wages or stock. " +
  "reconcile_crm_historical_stripe_receipt verifies an already captured source payment, previews and records once after owner confirmation; it never creates a charge or advance. " +
  "record_crm_project_actual_cost previews and then records an owner-confirmed direct project cost, without another payment or inventory movement. correct_crm_project_actual_cost corrects one exact existing expense after review; no new row, cash, wages or stock. " +
  "record_crm_historical_visits records exact past consultation, measurement and work visits in one batch; no new appointment, expense, payroll or notification. " +
  "upload_crm_project_file stores original file bytes in CRM private storage and attaches them to the exact project and room; list_crm_project_files verifies persisted records. " +
  "Always find and read an existing project by exact ID, verify source references and check for duplicate projects/payments. Historical work and final receipts are not new leads, deposits or current warehouse issues. Distinguish a source note, confirmed cost, actual cash receipt, payroll, and stock; never report a note as a posted financial record. " +
  "Use existing CRM links or tools for routine actions, rather than editing the application for each project. Preserve historical acceptance and the same project identity. No client-facing sends without separate owner approval. " +
  "and add_stock_receipt receives a supplier's invoice into the warehouse (the same invoice only once). " +
  "The connector cannot delete projects, pay, message clients, or change prices or payroll.";

export type McpContext = {
  integration: string;
  allowWrites: boolean;
  /** Runs one Operations Agent action as the CRM service actor. */
  run: (input: { action: string; args: Record<string, unknown>; idempotencyKey: string | null }) => Promise<OperationsAgentResult>;
  /** UTC day, used so a repeated identical write on another day is a fresh request. */
  today?: () => string;
};

type JsonRpcRequest = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
type JsonRpcResponse = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

function failure(id: JsonRpcResponse["id"], code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function validId(value: unknown): value is string | number {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
}

function objectOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function negotiate(requested: unknown) {
  return MCP_PROTOCOL_VERSIONS.includes(requested as (typeof MCP_PROTOCOL_VERSIONS)[number])
    ? (requested as string)
    : MCP_PROTOCOL_VERSIONS[0];
}

async function callTool(params: Record<string, unknown>, ctx: McpContext) {
  const name = typeof params.name === "string" ? params.name : "";
  const tool = MCP_TOOLS.find((item) => item.name === name);
  if (!tool || (tool.write && !ctx.allowWrites)) return null;

  const args = { ...objectOf(params.arguments) };
  let idempotencyKey: string | null = null;
  if (tool.write) {
    const given = typeof args.idempotency_key === "string" ? args.idempotency_key.trim() : "";
    delete args.idempotency_key;
    const day = (ctx.today ?? (() => new Date().toISOString().slice(0, 10)))();
    idempotencyKey =
      given.length >= 8
        ? `${ctx.integration}:${given}`.slice(0, 191)
        : `${ctx.integration}:${day}:${tool.repeatable ? randomUUID() : buildOperationsRequestFingerprint(tool.action, args)}`;
  }

  const result = await ctx.run({ action: tool.action, args, idempotencyKey });
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: result as unknown as Record<string, unknown>,
    isError: !result.ok && !result.duplicate,
  };
}

async function handleOne(message: unknown, ctx: McpContext): Promise<JsonRpcResponse | null> {
  const request = objectOf(message) as JsonRpcRequest;
  const hasId = "id" in request && request.id !== undefined;
  const id = validId(request.id) ? request.id : null;

  if (request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return failure(id, INVALID_REQUEST, "Invalid JSON-RPC request.");
  }
  // Notifications (no id) get no answer.
  if (!hasId) return null;
  if (!validId(request.id)) return failure(null, INVALID_REQUEST, "Invalid id.");

  const params = objectOf(request.params);
  switch (request.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiate(params.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        },
      };
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: mcpToolListing(ctx.allowWrites) } };
    case "tools/call": {
      const result = await callTool(params, ctx);
      return result ? { jsonrpc: "2.0", id, result } : failure(id, INVALID_PARAMS, "Unknown tool.");
    }
    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };
    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };
    default:
      return failure(id, METHOD_NOT_FOUND, "Method not found.");
  }
}

/** Returns the JSON body to send, or null for "202 Accepted, no body" (only notifications). */
export async function handleMcpBody(rawBody: string, ctx: McpContext): Promise<unknown | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return failure(null, PARSE_ERROR, "Body must be JSON.");
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0 || parsed.length > 20) return failure(null, INVALID_REQUEST, "Batch must have 1–20 messages.");
    const answers: JsonRpcResponse[] = [];
    for (const message of parsed) {
      const answer = await handleOne(message, ctx);
      if (answer) answers.push(answer);
    }
    return answers.length ? answers : null;
  }
  return handleOne(parsed, ctx);
}
