import { recordCrmHistoricalVisits, reconcileCrmTintWizAppointments } from "@/lib/operations-agent/crm-historical-visits";
import {
  findExistingClientByIdentity,
  lockClientIdentity,
  lockClientIdentityUpdate,
} from "@/features/sales/client-identity";
import { Prisma } from "@prisma/client";

import { addMeasurementsBatch, createConsultation } from "@/features/consultations/service";
import { createManualProject, getProjectCardByIdForSession } from "@/features/projects/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import {
  isHighRiskOperationsAction,
  isOperationsAgentAction,
  isOperationsAgentWriteAction,
  type OperationsAgentAction,
  type OperationsAgentReadAction,
  type OperationsAgentWriteAction,
} from "@/lib/operations-agent/policy";
import { buildOperationsRequestFingerprint } from "@/lib/operations-agent/idempotency";
import { listColdProspects, upsertColdProspects, type ColdScope } from "@/lib/operations-agent/cold-prospects";
import { findLegacyClients, findLegacyProjects, getLegacyProject } from "@/lib/operations-agent/legacy-read";
import { listProposalViews } from "@/lib/operations-agent/proposals-read";
import { bankSummary, listCalls, listClientMessages, listServices } from "@/lib/operations-agent/services-read";
import { CallAnalysisError, analyzeZadarmaCall, getStoredCallAnalysis } from "@/features/zadarma/call-analysis";
import { normalizeAnalysisTags } from "@/features/zadarma/call-analysis-core";
import { createCrmProject } from "@/lib/operations-agent/crm-projects";
import { updateCrmProject } from "@/lib/operations-agent/crm-project-edit";
import { replaceCrmProjectWindows } from "@/lib/operations-agent/crm-project-windows";
import { createCrmProposal, editCrmProjectWindow, setCrmProjectFilm, updateCrmProposal } from "@/lib/operations-agent/crm-project-manager";
import { publishCrmProposal } from "@/lib/operations-agent/crm-proposal-publish";
import { addCrmTask, listCrmTasks, listCrmTeam } from "@/lib/operations-agent/crm-tasks";
import { addStockReceipt } from "@/lib/operations-agent/stock-receipts";
import { reconcileCrmHistoricalStripeDeposit } from "@/lib/operations-agent/crm-historical-stripe-deposit";
import { reconcileCrmHistoricalStripeReceipt } from "@/lib/operations-agent/crm-historical-stripe-receipt";
import { recordCrmProjectActualCost, correctCrmProjectActualCost } from "@/lib/operations-agent/crm-project-actual-cost";
import { editCrmProjectFile, listCrmProjectFiles, uploadCrmProjectFile } from "@/lib/operations-agent/crm-project-media";
import { draftCrmMeasurements } from "@/lib/operations-agent/measurement-draft";

const RECEIPT_ACTION_KEY = "operations_agent.request";
const EXPENSE_ACTION_KEY = "finance.expense.recorded";
const MAX_AMOUNT = 1_000_000;

export type OperationsAgentResult = {
  ok: boolean;
  action: string;
  summary: string;
  entity_type?: string;
  entity_id?: string;
  record_id?: string;
  audit_id?: string;
  duplicate?: boolean;
  needs_clarification?: boolean;
  candidates?: Array<Record<string, unknown>>;
  requires_approval?: boolean;
  error?: { code: string; message: string };
  client_id?: string;
  project_id?: string;
  /** get_crm_project: the stored CRM card, pictures left out. */
  card?: Record<string, unknown>;
  expense_id?: string;
  task_id?: string;
  consultation_id?: string;
  measurement_id?: string;
  measurement_ids?: string[];
  items?: unknown[];
  total?: number;
  added?: number;
  updated?: number;
  skipped?: number;
  problems?: string[];
  project?: unknown;
  company_form_path?: string | null;
  receipt?: unknown;
  changes?: Array<{ field: string; from: string; to: string }>;
  windows?: unknown;
};

export type AgentActor = {
  user_id: string;
  email: string;
  full_name: string;
  roles: string[];
  /** CRM workspace visibility: null/undefined = everything; otherwise a manager's legacy ids (own projects, unassigned + own cold companies). */
  cold_scope?: ColdScope;
};

type HandleInput = {
  action: string;
  args: Record<string, unknown>;
  idempotencyKey?: string | null;
  requestId?: string | null;
  initiator: string;
  actor: AgentActor;
};

type ReceiptRow = { activity_id: string; metadata: unknown };

/** Who sent the request, for the audit trail: «owner-via-claude» → «claude». */
export function receiptSource(initiator: string) {
  const match = /via-([a-z_-]+)$/i.exec(initiator);
  return match ? match[1].toLowerCase() : "chatgpt";
}

function asText(value: unknown, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalText(value: unknown, max = 500) {
  const normalized = asText(value, max);
  return normalized || null;
}

function asNumber(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asPositiveMoney(value: unknown) {
  const amount = asNumber(value);
  if (amount === null || amount <= 0 || amount > MAX_AMOUNT) return null;
  return Number(amount.toFixed(2));
}

function asDate(value: unknown) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => safeValue(item, depth + 1));
  if (!value || typeof value !== "object") {
    return typeof value === "string" ? value.slice(0, 300) : value;
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (/(secret|token|password|authorization|cookie|api.?key|file_base64)/i.test(key)) {
      result[key] = "[redacted]";
    } else {
      result[key] = safeValue(item, depth + 1);
    }
  }
  return result;
}

function invalidResult(action: string, message: string, code = "invalid_payload"): OperationsAgentResult {
  return { ok: false, action, summary: message, error: { code, message } };
}

function clarificationResult(
  action: string,
  entityName: string,
  candidates: Array<Record<string, unknown>>,
): OperationsAgentResult {
  return {
    ok: false,
    action,
    summary: "Multiple " + entityName + " records matched. Choose one before writing.",
    needs_clarification: true,
    candidates,
    error: { code: "ambiguous_entity", message: "Multiple " + entityName + " records matched." },
  };
}

function storedResult(metadata: unknown) {
  const meta = asObject(metadata);
  const result = asObject(meta?.result);
  return result as OperationsAgentResult | null;
}

function storedFingerprint(metadata: unknown) {
  const meta = asObject(metadata);
  return typeof meta?.request_fingerprint === "string" ? meta.request_fingerprint : null;
}

async function findReceipt(idempotencyKey: string) {
  const rows = await prisma.$queryRawUnsafe<ReceiptRow[]>(
    "SELECT activity_id, metadata FROM activity_log WHERE action_key = $1 AND metadata ->> 'idempotency_key' = $2 ORDER BY created_at DESC LIMIT 1",
    RECEIPT_ACTION_KEY,
    idempotencyKey,
  );
  return rows[0] ?? null;
}

async function reserveReceipt(
  input: HandleInput & { idempotencyKey: string },
  requestFingerprint: string,
) {
  try {
    const receipt = await prisma.activityLog.create({
      data: {
        actor_user_id: input.actor.user_id,
        entity_type: "agent_request",
        entity_id: null,
        project_id: null,
        action_key: RECEIPT_ACTION_KEY,
        message: "CRM Operations Agent request: " + input.action,
        metadata: {
          idempotency_key: input.idempotencyKey,
          request_fingerprint: requestFingerprint,
          request_id: input.requestId ?? null,
          action: input.action,
          status: "processing",
          source: receiptSource(input.initiator),
          initiator: input.initiator,
          input_summary: safeValue(input.args),
        } as Prisma.InputJsonValue,
      },
      select: { activity_id: true },
    });
    return { kind: "new" as const, auditId: receipt.activity_id };
  } catch (cause) {
    const existing = await findReceipt(input.idempotencyKey);
    if (existing) {
      return {
        kind: "existing" as const,
        auditId: existing.activity_id,
        result: storedResult(existing.metadata),
        storedFingerprint: storedFingerprint(existing.metadata),
      };
    }
    throw cause;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A receipt's id column takes only a database id; anything else is kept in the receipt's metadata. */
export function receiptUuid(value: string | null | undefined): string | null {
  return typeof value === "string" && UUID_PATTERN.test(value) ? value : null;
}

async function finishReceipt(
  auditId: string,
  input: HandleInput & { idempotencyKey: string },
  requestFingerprint: string,
  result: OperationsAgentResult,
) {
  const status = result.ok
    ? "succeeded"
    : result.needs_clarification
      ? "needs_clarification"
      : result.requires_approval
        ? "requires_approval"
        : "failed";

  await prisma.activityLog.update({
    where: { activity_id: auditId },
    data: {
      entity_type: result.entity_type ?? "agent_request",
      // These two columns hold database ids (UUID). A CRM project, task, invoice or call has its
      // own kind of id (for example a project «o…»); it stays in `result` in the metadata below.
      // Writing it here failed the whole receipt (Owner, 2026-12-18, server log).
      entity_id: receiptUuid(result.entity_id),
      project_id: receiptUuid(result.project_id),
      message: "CRM Operations Agent " + input.action + ": " + status,
      metadata: {
        idempotency_key: input.idempotencyKey,
        request_fingerprint: requestFingerprint,
        request_id: input.requestId ?? null,
        action: input.action,
        status,
        source: receiptSource(input.initiator),
        initiator: input.initiator,
        input_summary: safeValue(input.args),
        result,
      } as Prisma.InputJsonValue,
    },
  });
}

export async function runIdempotentOperation(
  input: HandleInput & { idempotencyKey: string },
  execute: () => Promise<OperationsAgentResult>,
) {
  const requestFingerprint = buildOperationsRequestFingerprint(input.action, input.args);
  const reservation = await reserveReceipt(input, requestFingerprint);

  if (reservation.kind === "existing") {
    if (
      !reservation.storedFingerprint ||
      reservation.storedFingerprint !== requestFingerprint
    ) {
      return {
        ok: false,
        action: input.action,
        summary: "The idempotency key was already used for a different CRM request.",
        audit_id: reservation.auditId,
        duplicate: true,
        error: {
          code: "idempotency_conflict",
          message: "Reuse the original payload or send a new idempotency key.",
        },
      } satisfies OperationsAgentResult;
    }
    if (reservation.result) {
      return { ...reservation.result, audit_id: reservation.auditId, duplicate: true };
    }

    return {
      ok: false,
      action: input.action,
      summary: "The same CRM request is already processing or needs manual inspection.",
      audit_id: reservation.auditId,
      duplicate: true,
      error: {
        code: "request_in_progress",
        message: "The same idempotency key is already reserved. The business action was not re-run.",
      },
    } satisfies OperationsAgentResult;
  }

  let result: OperationsAgentResult;
  try {
    result = await execute();
  } catch (cause) {
    console.error("operations_agent_action_failed", {
      action: input.action,
      requestId: input.requestId,
      error: cause instanceof Error ? cause.message : String(cause),
    });

    const failed = {
      ok: false,
      action: input.action,
      summary: "CRM rejected or failed the requested action.",
      audit_id: reservation.auditId,
      error: { code: "action_failed", message: "CRM action failed. No success was reported." },
    } satisfies OperationsAgentResult;

    await finishReceipt(reservation.auditId, input, requestFingerprint, failed).catch(() => undefined);
    return failed;
  }

  const completed = { ...result, audit_id: reservation.auditId };
  try {
    await finishReceipt(reservation.auditId, input, requestFingerprint, completed);
  } catch (cause) {
    console.error("operations_agent_receipt_finalize_failed_after_success", {
      action: input.action,
      requestId: input.requestId,
      auditId: reservation.auditId,
      error: cause instanceof Error ? cause.message : String(cause),
    });
    // The business mutation already succeeded. Keep the reserved receipt in place so
    // the same idempotency key cannot re-run the write, and do not misreport the
    // committed business action as a failure.
  }
  return completed;
}

export async function resolveOperationsAgentActor(): Promise<AgentActor | null> {
  const userId = process.env.CRM_OPERATIONS_AGENT_ACTOR_USER_ID?.trim();
  const email = (process.env.CRM_OPERATIONS_AGENT_ACTOR_EMAIL?.trim() || "crm-operations-agent@rolanpro.internal").toLowerCase();

  const user = await prisma.user.findFirst({
    where: {
      is_active: true,
      ...(userId ? { user_id: userId } : { email }),
      user_accesses: {
        some: {
          is_active: true,
          role: {
            is_active: true,
            code: ROLE_CODES.AI_SERVICE,
          },
        },
      },
    },
    select: {
      user_id: true,
      email: true,
      full_name: true,
      user_accesses: {
        where: { is_active: true, role: { is_active: true } },
        select: { role: { select: { code: true } } },
      },
    },
  });

  if (!user) return null;

  return {
    user_id: user.user_id,
    email: user.email,
    full_name: user.full_name,
    roles: user.user_accesses.map((entry) => entry.role.code),
  };
}

function actorSession(actor: AgentActor) {
  return { user: { user_id: actor.user_id }, roles: actor.roles };
}

async function resolveBusinessManager(args: Record<string, unknown>) {
  const explicitId = asText(args.manager_id ?? args.assigned_manager_id, 80);

  if (explicitId) {
    const manager = await prisma.user.findFirst({
      where: {
        user_id: explicitId,
        is_active: true,
        user_accesses: {
          some: {
            is_active: true,
            role: {
              is_active: true,
              code: { in: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] },
            },
          },
        },
      },
      select: {
        user_id: true,
        full_name: true,
        email: true,
      },
    });

    return manager ? { manager } : { error: "Manager was not found or is inactive." };
  }

  const owners = await prisma.user.findMany({
    where: {
      is_active: true,
      user_accesses: {
        some: {
          is_active: true,
          role: {
            is_active: true,
            code: ROLE_CODES.OWNER,
          },
        },
      },
    },
    orderBy: {
      full_name: "asc",
    },
    take: 3,
    select: {
      user_id: true,
      full_name: true,
      email: true,
    },
  });

  if (owners.length === 1) return { manager: owners[0] };
  if (owners.length === 0) return { error: "No active Owner is configured as the default business manager." };

  return {
    clarification: owners.map((owner) => ({
      user_id: owner.user_id,
      full_name: owner.full_name,
      email: owner.email,
    })),
  };
}


async function findClientCandidates(query: string) {
  return prisma.client.findMany({
    where: {
      OR: [
        { client_code: { contains: query, mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
        { phone: { contains: query } },
        { email: { contains: query, mode: "insensitive" } },
        { service_address: { contains: query, mode: "insensitive" } },
      ],
    },
    orderBy: { updated_at: "desc" },
    take: 6,
    select: {
      client_id: true,
      client_code: true,
      name: true,
      phone: true,
      email: true,
      service_address: true,
    },
  });
}

async function matchingClientIds(query: string) {
  const clients = await findClientCandidates(query);
  return clients.map((client) => client.client_id);
}

async function findProjectCandidates(query: string) {
  const clientIds = await matchingClientIds(query);
  return prisma.project.findMany({
    where: {
      OR: [
        { project_code: { contains: query, mode: "insensitive" } },
        { title: { contains: query, mode: "insensitive" } },
        { address: { contains: query, mode: "insensitive" } },
        ...(clientIds.length ? [{ client_id: { in: clientIds } }] : []),
      ],
    },
    orderBy: { updated_at: "desc" },
    take: 6,
    select: {
      project_id: true,
      project_code: true,
      title: true,
      address: true,
      manager_id: true,
      client_id: true,
      client: { select: { name: true } },
    },
  });
}

async function resolveProject(args: Record<string, unknown>) {
  const projectId = asText(args.project_id, 80);
  if (projectId) {
    const project = await prisma.project.findUnique({
      where: { project_id: projectId },
      select: {
        project_id: true,
        project_code: true,
        title: true,
        address: true,
        manager_id: true,
        client_id: true,
        client: { select: { name: true } },
      },
    });
    return project ? { project } : { error: "Project was not found." };
  }

  const query = asText(args.project_query ?? args.project, 160);
  if (!query) return { error: "project_id or project_query is required." };

  const candidates = await findProjectCandidates(query);
  if (candidates.length === 1) return { project: candidates[0] };
  if (candidates.length === 0) return { error: "Project was not found." };

  return {
    clarification: candidates.map((project) => ({
      project_id: project.project_id,
      project_code: project.project_code,
      title: project.title,
      client_name: project.client.name,
      address: project.address,
    })),
  };
}

async function resolveClient(args: Record<string, unknown>) {
  const clientId = asText(args.client_id, 80);
  if (clientId) {
    const client = await prisma.client.findUnique({
      where: { client_id: clientId },
      select: {
        client_id: true,
        client_code: true,
        name: true,
        phone: true,
        email: true,
        service_address: true,
      },
    });
    return client ? { client } : { error: "Client was not found." };
  }

  const query = asText(args.client_query ?? args.client, 160);
  if (!query) return { error: "client_id or client_query is required." };

  const candidates = await findClientCandidates(query);
  if (candidates.length === 1) return { client: candidates[0] };
  if (candidates.length === 0) return { error: "Client was not found." };
  return { clarification: candidates };
}

async function executeRead(
  action: OperationsAgentReadAction,
  args: Record<string, unknown>,
  actor: AgentActor,
): Promise<OperationsAgentResult> {
  if (action === "find_client") {
    const query = asText(args.query, 160);
    if (!query) return invalidResult(action, "query is required.");
    const items = await findClientCandidates(query);
    return { ok: true, action, summary: "Found " + items.length + " client(s).", items };
  }

  if (action === "find_project") {
    const query = asText(args.query, 160);
    if (!query) return invalidResult(action, "query is required.");
    const items = await findProjectCandidates(query);
    return { ok: true, action, summary: "Found " + items.length + " project(s).", items };
  }

  if (action === "get_project") {
    const projectId = asText(args.project_id, 80);
    if (!projectId) return invalidResult(action, "project_id is required.");
    // project_id is a uuid column; any other text made the database throw instead of answering.
    if (!UUID_PATTERN.test(projectId)) return invalidResult(action, "Project was not found.", "not_found");
    const project = await getProjectCardByIdForSession(actorSession(actor), projectId);
    if (!project) return invalidResult(action, "Project was not found.", "not_found");
    return {
      ok: true,
      action,
      summary: "Loaded project " + project.title + ".",
      entity_type: "project",
      entity_id: projectId,
      project_id: projectId,
      project,
    };
  }

  if (action === "list_cold_prospects") {
    const { total, items } = await listColdProspects(args, actor.cold_scope ?? null);
    return {
      ok: true,
      action,
      summary: "Found " + total + " cold-call compan" + (total === 1 ? "y" : "ies") + "; showing " + items.length + ".",
      total,
      items,
    };
  }

  if (action === "find_crm_projects") {
    const { total, items } = await findLegacyProjects(args, actor.cold_scope ?? null);
    return { ok: true, action, summary: "Found " + total + " CRM project(s); showing " + items.length + ".", total, items };
  }

  if (action === "list_crm_project_files") {
    const result = await listCrmProjectFiles(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: "crm-agent", roles: actor.roles });
    if (!result.ok) return invalidResult(action, result.message, result.code);
    return { ok: true, action, summary: "Verified project file records: " + result.count, entity_type: "crm_project", entity_id: result.projectId, total: result.count, items: result.items };
  }

  if (action === "get_crm_project") {
    const found = await getLegacyProject(args, actor.cold_scope ?? null);
    if (!found.ok) return invalidResult(action, found.message, found.code);
    return {
      ok: true,
      action,
      summary: "Loaded project " + (found.project.number || found.project.id) + ".",
      entity_type: "crm_project",
      entity_id: found.project.id,
      project: found.project,
      card: found.card,
    };
  }

  if (action === "find_crm_clients") {
    const found = await findLegacyClients(args, actor.cold_scope ?? null);
    if (!found.ok) return invalidResult(action, found.message);
    return { ok: true, action, summary: "Found " + found.total + " CRM client(s); showing " + found.items.length + ".", total: found.total, items: found.items };
  }

  if (action === "list_proposals") {
    // A manager's key sees only their own КП; the owner and the service actor see all.
    const { total, items } = await listProposalViews(args, actor.cold_scope ? actor.user_id : null);
    const viewed = items.filter((item) => item.viewed).length;
    return {
      ok: true,
      action,
      summary: "Found " + total + " proposal(s); showing " + items.length + ", " + viewed + " opened by the client.",
      total,
      items,
    };
  }

  // Owner, 2026-12-07: «подключи Zadarma, чтобы агент мог слушать записи». The assistant cannot hear audio:
  // it reads the text of the call and its review, once they have been made (transcribe_call makes them).
  // Owner, 2026-12-07: «чтобы ты и GPT могли ими управлять» — who is in the team and what is assigned.
  if (action === "list_crm_team") {
    const found = await listCrmTeam();
    return { ok: true, action, summary: "The CRM team: " + found.total + " active user(s).", total: found.total, items: found.items };
  }
  if (action === "list_crm_tasks") {
    const found = await listCrmTasks(args, actor.cold_scope ?? null);
    return { ok: true, action, summary: "Found " + found.total + " task(s); showing " + found.items.length + ".", total: found.total, items: found.items };
  }

  if (action === "get_call_review") {
    if (actor.cold_scope) return invalidResult(action, "Call recordings show how a manager talks: only the owner's key reads them.", "forbidden");
    const callId = asText(args.call_id, 100);
    if (!callId) return invalidResult(action, "call_id is required (from list_calls).");
    const stored = await getStoredCallAnalysis(callId);
    if (!stored) return invalidResult(action, "This call is not in the CRM.", "not_found");
    const ready = Boolean(stored.transcript);
    return {
      ok: true,
      action,
      summary: ready ? "Loaded the text of the call and its review." : "This call has no text yet: run transcribe_call first.",
      entity_type: "zadarma_call",
      entity_id: stored.pbxCallId,
      items: [{ call_id: stored.pbxCallId, transcribed: ready, reviewed_at: stored.analyzedAt, transcript: stored.transcript, review: stored.analysis }],
    };
  }

  // The services the company works with (Owner, 2026-12-07). They cover the whole company, so a key
  // narrowed to one manager's records does not get them.
  if (action === "list_services" || action === "list_calls" || action === "list_client_messages" || action === "bank_summary") {
    if (actor.cold_scope) return invalidResult(action, "This key sees one manager's records only; company services need the owner's key.", "forbidden");
    if (action === "list_services") {
      const found = await listServices();
      return { ok: true, action, summary: "Listed " + found.total + " service(s) with their live status.", ...found };
    }
    if (action === "list_calls") {
      const found = await listCalls(args);
      return { ok: true, action, summary: "Found " + found.total + " call(s); showing " + found.items.length + ".", ...found };
    }
    if (action === "list_client_messages") {
      const found = await listClientMessages(args);
      return { ok: true, action, summary: "Found " + found.total + " client message(s); showing " + found.items.length + ".", ...found };
    }
    const found = await bankSummary(args);
    return { ok: true, action, summary: "Loaded " + found.accounts.length + " bank account(s) and " + found.items.length + " operation(s).", ...found };
  }

  if (action === "find_lead_or_deal") {
    const query = asText(args.query, 160);
    if (!query) return invalidResult(action, "query is required.");

    const [leads, deals] = await Promise.all([
      prisma.lead.findMany({
        where: {
          OR: [
            { lead_code: { contains: query, mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
            { phone: { contains: query } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        },
        take: 6,
        orderBy: { updated_at: "desc" },
        select: {
          lead_id: true,
          lead_code: true,
          name: true,
          phone: true,
          email: true,
          source: true,
        },
      }),
      prisma.deal.findMany({
        where: {
          OR: [
            { deal_code: { contains: query, mode: "insensitive" } },
            { title: { contains: query, mode: "insensitive" } },
          ],
        },
        take: 6,
        orderBy: { updated_at: "desc" },
        select: {
          deal_id: true,
          deal_code: true,
          title: true,
          client_id: true,
          lead_id: true,
        },
      }),
    ]);

    return {
      ok: true,
      action,
      summary: "Found " + (leads.length + deals.length) + " lead/deal record(s).",
      items: [...leads, ...deals],
    };
  }

  const hasStart = Object.prototype.hasOwnProperty.call(args, "start_at");
  const hasEnd = Object.prototype.hasOwnProperty.call(args, "end_at");
  const parsedStart = hasStart ? asDate(args.start_at) : null;
  const parsedEnd = hasEnd ? asDate(args.end_at) : null;

  if (hasStart && !parsedStart) return invalidResult(action, "start_at is invalid.");
  if (hasEnd && !parsedEnd) return invalidResult(action, "end_at is invalid.");

  const start = parsedStart ?? new Date();
  const end = parsedEnd ?? new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  if (end <= start) return invalidResult(action, "end_at must be after start_at.");

  const consultantId = asText(args.assigned_consultant_id, 80);
  const items = await prisma.consultation.findMany({
    where: {
      scheduled_start_at: { gte: start, lt: end },
      ...(consultantId ? { assigned_consultant_id: consultantId } : {}),
    },
    orderBy: { scheduled_start_at: "asc" },
    take: 100,
    select: {
      consultation_id: true,
      title: true,
      scheduled_start_at: true,
      scheduled_end_at: true,
      status: true,
      location_address: true,
      assigned_consultant: { select: { user_id: true, full_name: true } },
      client: { select: { client_id: true, name: true } },
      project: { select: { project_id: true, title: true } },
    },
  });

  return {
    ok: true,
    action,
    summary: "Found " + items.length + " consultation(s) in schedule.",
    items,
  };
}

async function executeWrite(
  action: OperationsAgentWriteAction,
  args: Record<string, unknown>,
  actor: AgentActor,
  initiator = "owner-via-chatgpt",
): Promise<OperationsAgentResult> {
  if (action === "edit_crm_project_file") {
    const result = await editCrmProjectFile(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator), roles: actor.roles });
    if (!result.ok) return invalidResult(action, result.message, result.code);
    return { ok: true, action, summary: result.changed ? "File change saved and read back." : "Preview only; owner confirmation required.", entity_type: "crm_project", entity_id: result.projectId, updated: result.changed ? 1 : 0, total: result.count, receipt: { file: result.file, after: result.after, review_token: result.token } };
  }
  if (action === "upload_crm_project_file") {
    const result = await uploadCrmProjectFile(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator), roles: actor.roles });
    if (!result.ok) return invalidResult(action, result.message, result.code);
    return { ok: true, action, summary: result.complete ? "Original stored and verified in the existing project." : "Chunk received; the original is not attached until all chunks are verified.", entity_type: "crm_project", entity_id: result.projectId, total: result.count, updated: result.changed ? 1 : 0, receipt: result };
  }

  if (action === "upsert_cold_prospects") {
    const outcome = await upsertColdProspects(args, {
      actorUserId: actor.user_id,
      scope: actor.cold_scope ?? null,
      source: receiptSource(initiator),
    });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    return {
      ok: true,
      action,
      summary:
        "Cold-call base: added " + outcome.added + ", filled " + outcome.updated + ", unchanged " + outcome.skipped + ".",
      entity_type: "cold_prospect",
      added: outcome.added,
      updated: outcome.updated,
      skipped: outcome.skipped,
      problems: outcome.problems.slice(0, 50),
      items: [...outcome.added_ids, ...outcome.updated_ids],
    };
  }

  // Turns the Zadarma recording into text and a Russian review, stored on the call (same as «Разобрать звонок»
  // in the CRM). It spends the server's speech-recognition and AI balance, so it is a write: off until the owner
  // allows writes for the key. A call already reviewed is returned as is, at no cost.
  // A task for a person of the team, the same record «Задачи» shows. Never closes, edits or deletes one.
  if (action === "add_crm_task") {
    const outcome = await addCrmTask(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator) });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    return {
      ok: true,
      action,
      summary: outcome.added ? "Task set for " + (outcome.task.responsible || "the person") + "." : "The same open task already exists; nothing added.",
      entity_type: "crm_task",
      entity_id: outcome.task.id,
      task_id: outcome.task.id,
      added: outcome.added ? 1 : 0,
      items: [outcome.task],
    };
  }

  // A new project, built by the same code as the shell's short form into the working CRM. Never changes an
  // existing project and never writes to the client.
  if (action === "create_crm_project") {
    const outcome = await createCrmProject(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator) });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    return {
      ok: true,
      action,
      summary: outcome.added
        ? "Project " + outcome.project.number + " created for " + outcome.responsible + "."
        : "This client already has the open project " + outcome.project.number + " at this address from today; nothing added.",
      entity_type: "crm_project",
      entity_id: outcome.project.id,
      added: outcome.added ? 1 : 0,
      company_form_path: outcome.company_form_path,
      items: [outcome.project],
    };
  }

  // A change to an existing project: client details, address, dates, people, an early status, notes. The
  // same rules as the CRM card; every change is written to the project's history. Never deletes, never
  // touches prices, payments or payroll, never writes to the client.
  if (action === "update_crm_project") {
    const outcome = await updateCrmProject(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator) });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    const number = outcome.project.number || outcome.project.id;
    return {
      ok: true,
      action,
      summary: outcome.changed
        ? "Project " + number + " changed: " + outcome.changes.map((item) => item.field).join(", ") + "."
        : "Project " + number + " already had these values; nothing changed.",
      entity_type: "crm_project",
      entity_id: outcome.project.id,
      updated: outcome.changed ? 1 : 0,
      changes: outcome.changes,
      items: [outcome.project],
    };
  }

  // A project's measured windows, replaced from a list (room, W×H inches × count). Refused once the proposal is
  // accepted; the windows that were there stay in the project. Never touches prices, money or the client.
  if (action === "draft_crm_measurements") {
    const outcome = await draftCrmMeasurements(args, actor.user_id);
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    return {
      ok: true,
      action,
      summary: "Draft measurement rows are on the project for review. Confirmed sizes were not changed.",
      entity_type: "crm_project",
      entity_id: outcome.projectId,
      updated: 1,
      items: outcome.draft.rows,
    };
  }

  if (action === "replace_crm_project_windows") {
    const outcome = await replaceCrmProjectWindows(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator) });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    const number = outcome.project.number || outcome.project.id;
    const totals = (t: { panes: number; sqft: number; rooms: number }) => t.panes + " pane(s), " + t.sqft + " sq ft in " + t.rooms + " room(s)";
    return {
      ok: true,
      action,
      summary: outcome.dry_run
        ? "Dry run, nothing written. Project " + number + " has " + totals(outcome.before) + "; with these windows it would have " + totals(outcome.after) + "."
        : outcome.changed
          ? "Project " + number + " windows replaced: was " + totals(outcome.before) + ", now " + totals(outcome.after) + "."
          : "Project " + number + " already has these windows; nothing changed.",
      entity_type: "crm_project",
      entity_id: outcome.project.id,
      updated: outcome.changed ? 1 : 0,
      windows: {
        dry_run: outcome.dry_run,
        before: outcome.before,
        after: outcome.after,
        removed_rooms: outcome.removed_rooms,
        rooms: outcome.windows,
        rooms_before: outcome.windows_before,
      },
      items: [outcome.project],
    };
  }

  // A manager's changes on a project card: one window, the film, the КП draft and its publishing. Same locks as the windows; never
  // prices by hand, money, payroll or a message to the client.
  if (action === "edit_crm_project_window" || action === "set_crm_project_film" || action === "create_crm_proposal" || action === "update_crm_proposal" || action === "publish_crm_proposal") {
    const run = { edit_crm_project_window: editCrmProjectWindow, set_crm_project_film: setCrmProjectFilm, create_crm_proposal: createCrmProposal, update_crm_proposal: updateCrmProposal, publish_crm_proposal: publishCrmProposal }[action];
    const outcome = await run(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator), roles: actor.roles });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    const number = outcome.project.number || outcome.project.id;
    return {
      ok: true,
      action,
      summary: "Project " + number + ": " + outcome.summary,
      entity_type: "crm_project",
      entity_id: outcome.project.id,
      updated: outcome.changed ? 1 : 0,
      windows: outcome.detail,
      items: [outcome.project],
    };
  }

  // A supplier invoice into the warehouse: rolls, movements and purchase receipts, as «Принять рулон» does.
  // Owner's key only; the same invoice is never received twice. Pays nothing.
  if (action === "add_stock_receipt") {
    const outcome = await addStockReceipt(args, { actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator) });
    if (!outcome.ok) return invalidResult(action, outcome.message, outcome.code);
    const { ok: _ok, added, rolls, ...rest } = outcome;
    return {
      ok: true,
      action,
      summary: added
        ? "Invoice " + outcome.invoice_number + " received: " + rolls.length + " roll(s), " + outcome.total.toFixed(2) + " in total."
        : "Invoice " + outcome.invoice_number + " was already received; nothing added.",
      entity_type: "stock_receipt",
      entity_id: outcome.invoice_number,
      added: added ? rolls.length : 0,
      receipt: rest,
      items: rolls,
    };
  }

  if (action === "transcribe_call") {
    if (actor.cold_scope) return invalidResult(action, "Call recordings show how a manager talks: only the owner's key reviews them.", "forbidden");
    const callId = asText(args.call_id, 100);
    if (!callId) return invalidResult(action, "call_id is required (from list_calls).");
    try {
      // The same client-temperature tags as «Разобрать звонок», or the saved review loses «AI считает клиента».
      const stored = await analyzeZadarmaCall(callId, { tags: normalizeAnalysisTags(args.tags), force: args.again === true });
      if (stored.status === "queued") {
        // The self-hosted transcriber turns the recording into text in the background; the agent asks again later.
        const when = stored.waitsForNight
          ? "It is a long call, so it is transcribed tonight (22:00–07:00)."
          : stored.workerInstalled
            ? "About " + Math.max(1, Math.round(stored.etaSeconds / 60)) + " min."
            : "The transcriber on the server is not installed yet.";
        return {
          ok: true,
          action,
          summary: "The recording is queued for transcription. " + when + " Run transcribe_call again for the text and review.",
          entity_type: "zadarma_call",
          entity_id: stored.pbxCallId,
          items: [{ call_id: stored.pbxCallId, status: stored.stage, waits_for_night: stored.waitsForNight, eta_seconds: stored.etaSeconds }],
        };
      }
      return {
        ok: true,
        action,
        summary: "The call is in text with a review.",
        entity_type: "zadarma_call",
        entity_id: stored.pbxCallId,
        items: [{ call_id: stored.pbxCallId, reviewed_at: stored.analyzedAt, transcript: stored.transcript, review: stored.analysis }],
      };
    } catch (error) {
      if (error instanceof CallAnalysisError) return invalidResult(action, error.message, error.code);
      return invalidResult(action, "The call could not be turned into text. Try again later.", "analysis_failed");
    }
  }

  if (action === "create_client") {
    const name = asText(args.name, 160);
    if (!name) return invalidResult(action, "name is required.");

    const email = optionalText(args.email, 191)?.toLowerCase() ?? null;
    const phone = optionalText(args.phone, 40);
    const contact = { email, phone };

    // Same identity rule as every other client write: normalized phone/email,
    // serialized by an advisory lock, reuse is never silent for the agent.
    const outcome = await prisma.$transaction(async (tx) => {
      await lockClientIdentity(tx, contact);
      const existing = await findExistingClientByIdentity(tx, contact);
      if (existing) {
        return {
          // Every matching card, so the right historical one can be chosen.
          duplicates: existing.matches,
        } as const;
      }
      const created = await tx.client.create({
        data: {
          name,
          phone,
          email,
          billing_address: optionalText(args.billing_address, 1000),
          service_address: optionalText(args.service_address, 1000),
          city_id: optionalText(args.city_id, 80),
          zip_code: optionalText(args.zip_code, 20),
          notes: optionalText(args.notes, 4000),
        },
        select: { client_id: true, name: true },
      });
      return { created } as const;
    });

    if (outcome.duplicates) {
      return clarificationResult(
        action,
        "client",
        outcome.duplicates.map((client) => ({
          client_id: client.client_id,
          client_code: client.client_code,
          name: client.name,
          phone: client.phone,
          email: client.email,
          service_address: client.service_address,
        })),
      );
    }
    const client = outcome.created!;

    return {
      ok: true,
      action,
      summary: "Created client " + client.name + ".",
      entity_type: "client",
      entity_id: client.client_id,
      record_id: client.client_id,
      client_id: client.client_id,
    };
  }

  if (action === "update_client_contact_address") {
    const resolution = await resolveClient(args);
    if ("clarification" in resolution) {
      return clarificationResult(action, "client", resolution.clarification ?? []);
    }
    if (!resolution.client) {
      return invalidResult(action, resolution.error ?? "Client was not found.", "not_found");
    }

    const nextPhone = args.phone !== undefined ? optionalText(args.phone, 40) : undefined;
    const nextEmail =
      args.email !== undefined ? optionalText(args.email, 191)?.toLowerCase() ?? null : undefined;
    const targetId = resolution.client.client_id;

    const client = await prisma.$transaction(async (tx) => {
      const changed = await lockClientIdentityUpdate(tx, targetId, { phone: nextPhone, email: nextEmail });
      // A contact that already belongs to another client is refused, not copied.
      const collision = await findExistingClientByIdentity(tx, changed, targetId);
      if (collision) return null;
      return tx.client.update({
      where: { client_id: targetId },
      data: {
        phone: nextPhone,
        email: nextEmail,
        billing_address:
          args.billing_address !== undefined ? optionalText(args.billing_address, 1000) : undefined,
        service_address:
          args.service_address !== undefined ? optionalText(args.service_address, 1000) : undefined,
        city_id: args.city_id !== undefined ? optionalText(args.city_id, 80) : undefined,
        zip_code: args.zip_code !== undefined ? optionalText(args.zip_code, 20) : undefined,
      },
      select: { client_id: true, name: true },
    });
    });
    if (!client) {
      return invalidResult(action, "This phone or email already belongs to another client.", "conflict");
    }

    return {
      ok: true,
      action,
      summary: "Updated contact/address for " + client.name + ".",
      entity_type: "client",
      entity_id: client.client_id,
      record_id: client.client_id,
      client_id: client.client_id,
    };
  }

  if (action === "create_manual_project") {
    const clientId = asText(args.client_id, 80);
    let clientName = asText(args.client_name, 160);
    let phone = optionalText(args.phone, 40);
    let email = optionalText(args.email, 191)?.toLowerCase() ?? null;
    let address = optionalText(args.service_address, 1000);
    let cityId = optionalText(args.city_id, 80);
    let zipCode = optionalText(args.zip_code, 20);

    if (clientId) {
      const client = await prisma.client.findUnique({
        where: { client_id: clientId },
        select: {
          name: true,
          phone: true,
          email: true,
          service_address: true,
          city_id: true,
          zip_code: true,
        },
      });
      if (!client) return invalidResult(action, "Client was not found.", "not_found");

      clientName = client.name;
      phone = phone ?? client.phone;
      email = email ?? client.email;
      address = address ?? client.service_address;
      cityId = cityId ?? client.city_id;
      zipCode = zipCode ?? client.zip_code;

    }

    const managerResolution = await resolveBusinessManager(args);
    if ("clarification" in managerResolution) {
      return clarificationResult(action, "manager", managerResolution.clarification ?? []);
    }
    if (!managerResolution.manager) {
      return invalidResult(action, managerResolution.error ?? "Business manager is required.", "missing_manager");
    }

    const projectTitle = asText(args.project_title, 160);
    const serviceTypeId = asText(args.service_type_id, 80);
    const filmId = asText(args.film_id, 80);
    const billableSqft = asNumber(args.billable_sqft);

    if (!clientName || !projectTitle || !serviceTypeId || !filmId || !billableSqft || billableSqft <= 0) {
      return invalidResult(
        action,
        "client_name/client_id, project_title, service_type_id, film_id and positive billable_sqft are required.",
      );
    }

    const created = await createManualProject(actorSession(actor), {
      client_id: clientId || null,
      manager_id: managerResolution.manager.user_id,
      client_name: clientName,
      phone,
      email,
      city_id: cityId,
      service_address: address,
      zip_code: zipCode,
      project_title: projectTitle,
      service_type_id: serviceTypeId,
      film_id: filmId,
      billable_sqft: billableSqft,
      actual_film_sqft: asNumber(args.actual_film_sqft),
      client_unit_price: asNumber(args.client_unit_price),
      installation_cost_per_sqft: null,
      extra_costs: asNumber(args.extra_costs),
      installer_id: optionalText(args.installer_id, 80),
      project_notes: optionalText(args.project_notes, 4000),
      position_notes: optionalText(args.position_notes, 4000),
    });

    if (typeof created === "string") {
      return invalidResult(action, "Project creation failed: " + created + ".", created);
    }

    const project = await prisma.project.findUnique({
      where: { project_id: created.project_id },
      select: { project_id: true, client_id: true, title: true },
    });
    if (!project) throw new Error("Created project could not be reloaded.");

    return {
      ok: true,
      action,
      summary: "Created project " + project.title + ".",
      entity_type: "project",
      entity_id: project.project_id,
      record_id: project.project_id,
      project_id: project.project_id,
      client_id: project.client_id,
    };
  }

  if (action === "update_project_notes" || action === "add_project_note") {
    const resolution = await resolveProject(args);
    if ("clarification" in resolution) {
      return clarificationResult(action, "project", resolution.clarification ?? []);
    }
    if (!resolution.project) {
      return invalidResult(action, resolution.error ?? "Project was not found.", "not_found");
    }

    const note = asText(args.notes ?? args.note, 4000);
    if (!note) return invalidResult(action, "notes is required.");

    const current = await prisma.project.findUnique({
      where: { project_id: resolution.project.project_id },
      select: { manager_notes: true },
    });
    const nextNotes =
      action === "add_project_note"
        ? [current?.manager_notes ?? "", note].filter(Boolean).join("\n")
        : note;

    await prisma.project.update({
      where: { project_id: resolution.project.project_id },
      data: { manager_notes: nextNotes },
    });

    return {
      ok: true,
      action,
      summary: action === "add_project_note" ? "Added project note." : "Updated project notes.",
      entity_type: "project",
      entity_id: resolution.project.project_id,
      record_id: resolution.project.project_id,
      project_id: resolution.project.project_id,
    };
  }

  if (action === "reconcile_crm_tintwiz_appointments") {
    const result=await reconcileCrmTintWizAppointments(args,{actorUserId:actor.user_id,scope:actor.cold_scope??null,source:receiptSource(initiator),roles:actor.roles});
    if(!result.ok)return invalidResult(action,result.message,result.code);
    return {ok:true,action,summary:result.changed?"Existing TintWiz appointment history updated.":"Reviewed existing TintWiz appointment history; no writes.",updated:result.changed,receipt:{changes:result.changes,review_token:result.review_token}};
  }
  if (action === "record_crm_historical_visits") {
    const result=await recordCrmHistoricalVisits(args,{actorUserId:actor.user_id,scope:actor.cold_scope??null,source:receiptSource(initiator),roles:actor.roles});
    if(!result.ok)return invalidResult(action,result.message,result.code);
    return {ok:true,action,summary:result.duplicate?"Historical visits already recorded.":result.changed?"Historical visits recorded, no new payroll or client notice.":"Exact historical visit preview; owner confirmation required.",entity_type:"crm_project",entity_id:result.project_id,updated:result.changed?1:0,duplicate:result.duplicate,receipt:{visits:result.visits,review_token:result.review_token}};
  }

  if (action === "reconcile_crm_historical_stripe_deposit") {
    const result = await reconcileCrmHistoricalStripeDeposit(args,{actorUserId:actor.user_id,scope:actor.cold_scope ?? null,source:receiptSource(initiator),roles:actor.roles});
    if (!result.ok) return invalidResult(action,result.message,result.code);
    return {ok:true,action,summary:result.duplicate ? "The same verified deposit is already recorded." : result.changed ? "External historical deposit recorded; canonical contract and operational status unchanged." : "Verified deposit preview; owner confirmation required. External contract still requires reconciliation.",entity_type:"crm_project",entity_id:result.project_id,updated:result.changed?1:0,duplicate:result.duplicate,receipt:{payment:result.payment,payments:result.payments,external_evidence:result.external_evidence,review_token:result.review_token,warnings:result.warnings}};
  }

  if (action === "reconcile_crm_historical_stripe_receipt") {
    const result = await reconcileCrmHistoricalStripeReceipt(args, {actorUserId:actor.user_id,scope:actor.cold_scope ?? null,source:receiptSource(initiator)});
    if(!result.ok) return invalidResult(action,result.message,result.code);
    return {ok:true,action,summary:result.duplicate ? "The same verified receipt is already recorded." : result.changed ? "Historical receipt recorded on the existing project. No charge, bank movement, deposit or completion." : "Verified historical receipt preview; owner confirmation is required.",entity_type:"crm_project",entity_id:result.project_id,updated:result.changed?1:0,duplicate:result.duplicate,receipt:{payment:result.payment,review_token:result.review_token,warnings:result.warnings}};
  }

  if (action === "record_crm_project_actual_cost" || action === "correct_crm_project_actual_cost") {
    const result = await (action === "correct_crm_project_actual_cost" ? correctCrmProjectActualCost : recordCrmProjectActualCost)(args, {actorUserId: actor.user_id, scope: actor.cold_scope ?? null, source: receiptSource(initiator)});
    if (!result.ok) return invalidResult(action, result.message, result.code);
    return {ok:true,action,summary:result.duplicate ? "The same actual cost is already recorded." : result.changed ? "Recorded actual project cost, no payment or stock movement." : "Preview only; owner confirmation is required.",entity_type:"crm_project",entity_id:result.project_id,expense_id:result.changed || result.duplicate ? String(result.expense.id) : undefined,updated:result.changed ? 1 : 0,duplicate:result.duplicate,receipt:{expense:result.expense,review_token:result.review_token}};
  }

  if (action === "record_project_expense") {
    const resolution = await resolveProject(args);
    if ("clarification" in resolution) {
      return clarificationResult(action, "project", resolution.clarification ?? []);
    }
    if (!resolution.project) {
      return invalidResult(action, resolution.error ?? "Project was not found.", "not_found");
    }

    const category = asText(args.category, 80);
    const amount = asPositiveMoney(args.amount);
    const paidAt = args.paid_at ? asDate(args.paid_at) : new Date();
    if (!category || amount === null || !paidAt) {
      return invalidResult(action, "category, positive amount and valid paid_at are required.");
    }

    const expense = await prisma.activityLog.create({
      data: {
        actor_user_id: actor.user_id,
        entity_type: "project",
        entity_id: resolution.project.project_id,
        project_id: resolution.project.project_id,
        action_key: EXPENSE_ACTION_KEY,
        message: "Фактический расход: " + category + " — $" + amount.toFixed(2) + ".",
        metadata: {
          category,
          description: asText(args.description, 220),
          amount,
          payment_method: optionalText(args.payment_method, 40),
          paid_at: paidAt.toISOString(),
          source: "chatgpt_ops_agent",
        },
      },
      select: { activity_id: true },
    });

    return {
      ok: true,
      action,
      summary: "Recorded $" + amount.toFixed(2) + " expense for " + resolution.project.title + ".",
      entity_type: "project",
      entity_id: resolution.project.project_id,
      record_id: expense.activity_id,
      project_id: resolution.project.project_id,
      expense_id: expense.activity_id,
    };
  }

  if (action === "create_task") {
    const title = asText(args.title, 180);
    if (!title) return invalidResult(action, "title is required.");

    let entityType = optionalText(args.entity_type, 60);
    let entityId = optionalText(args.entity_id, 80);
    let assignedTo = optionalText(args.assigned_to, 80);

    if (args.project_id || args.project_query || args.project) {
      const resolution = await resolveProject(args);
      if ("clarification" in resolution) {
        return clarificationResult(action, "project", resolution.clarification ?? []);
      }
      if (!resolution.project) {
        return invalidResult(action, resolution.error ?? "Project was not found.", "not_found");
      }
      entityType = "project";
      entityId = resolution.project.project_id;
      assignedTo = assignedTo ?? resolution.project.manager_id;
    }

    if (!assignedTo) {
      const managerResolution = await resolveBusinessManager(args);
      if ("clarification" in managerResolution) {
        return clarificationResult(action, "manager", managerResolution.clarification ?? []);
      }
      if (!managerResolution.manager) {
        return invalidResult(action, managerResolution.error ?? "Task assignee is required.", "missing_manager");
      }
      assignedTo = managerResolution.manager.user_id;
    }

    const dueAt = args.due_at ? asDate(args.due_at) : null;
    if (args.due_at && !dueAt) return invalidResult(action, "due_at is invalid.");

    const task = await prisma.task.create({
      data: {
        lead_id: optionalText(args.lead_id, 80),
        deal_id: optionalText(args.deal_id, 80),
        entity_type: entityType,
        entity_id: entityId,
        title,
        description: optionalText(args.description, 4000),
        status: optionalText(args.status, 40) ?? "open",
        priority: optionalText(args.priority, 30) ?? "normal",
        due_at: dueAt,
        assigned_to: assignedTo,
        created_by: actor.user_id,
      },
      select: { task_id: true, title: true },
    });

    return {
      ok: true,
      action,
      summary: "Created task " + task.title + ".",
      entity_type: "task",
      entity_id: task.task_id,
      record_id: task.task_id,
      task_id: task.task_id,
    };
  }

  if (action === "update_task") {
    const taskId = asText(args.task_id, 80);
    if (!taskId) return invalidResult(action, "task_id is required.");

    const existing = await prisma.task.findUnique({
      where: { task_id: taskId },
      select: { task_id: true },
    });
    if (!existing) return invalidResult(action, "Task was not found.", "not_found");

    const dueAt = args.due_at !== undefined ? asDate(args.due_at) : undefined;
    if (args.due_at && !dueAt) return invalidResult(action, "due_at is invalid.");
    const status = args.status !== undefined ? asText(args.status, 40) || undefined : undefined;

    await prisma.task.update({
      where: { task_id: taskId },
      data: {
        title: args.title !== undefined ? asText(args.title, 180) || undefined : undefined,
        description:
          args.description !== undefined ? optionalText(args.description, 4000) : undefined,
        status,
        priority: args.priority !== undefined ? optionalText(args.priority, 30) ?? undefined : undefined,
        due_at: dueAt,
        assigned_to:
          args.assigned_to !== undefined ? optionalText(args.assigned_to, 80) : undefined,
        completed_at: status === "done" ? new Date() : status ? null : undefined,
      },
    });

    return {
      ok: true,
      action,
      summary: "Updated task.",
      entity_type: "task",
      entity_id: taskId,
      record_id: taskId,
      task_id: taskId,
    };
  }

  if (action === "create_consultation") {
    const title = asText(args.title, 180);
    const consultantId = asText(args.assigned_consultant_id, 80);
    const startsAt = asDate(args.scheduled_start_at);
    const endsAt = asDate(args.scheduled_end_at);

    if (!title || !consultantId || !startsAt || !endsAt || endsAt <= startsAt) {
      return invalidResult(
        action,
        "title, assigned_consultant_id and a valid start/end window are required.",
      );
    }

    let projectId = optionalText(args.project_id, 80);
    let clientId = optionalText(args.client_id, 80);
    let managerId = optionalText(args.assigned_manager_id, 80);
    let address = optionalText(args.location_address, 1000);

    if (args.project_id || args.project_query || args.project) {
      const resolution = await resolveProject(args);
      if ("clarification" in resolution) {
        return clarificationResult(action, "project", resolution.clarification ?? []);
      }
      if (!resolution.project) {
        return invalidResult(action, resolution.error ?? "Project was not found.", "not_found");
      }
      projectId = resolution.project.project_id;
      clientId = clientId ?? resolution.project.client_id;
      managerId = managerId ?? resolution.project.manager_id;
      address = address ?? resolution.project.address;
    }

    const managerResolution = await resolveBusinessManager(
      managerId ? { assigned_manager_id: managerId } : args,
    );
    if ("clarification" in managerResolution) {
      return clarificationResult(action, "manager", managerResolution.clarification ?? []);
    }
    if (!managerResolution.manager) {
      return invalidResult(
        action,
        managerResolution.error ?? "Consultation manager is required.",
        "missing_manager",
      );
    }
    managerId = managerResolution.manager.user_id;

    const consultation = await createConsultation(actor.user_id, {
      title,
      assigned_consultant_id: consultantId,
      assigned_manager_id: managerId,
      lead_id: optionalText(args.lead_id, 80),
      deal_id: optionalText(args.deal_id, 80),
      client_id: clientId,
      project_id: projectId,
      location_address: address,
      manager_notes: optionalText(args.manager_notes, 4000),
      scheduled_start_at: startsAt.toISOString(),
      scheduled_end_at: endsAt.toISOString(),
    });

    return {
      ok: true,
      action,
      summary: "Created consultation " + title + ".",
      entity_type: "consultation",
      entity_id: consultation.consultation_id,
      record_id: consultation.consultation_id,
      consultation_id: consultation.consultation_id,
      ...(projectId ? { project_id: projectId } : {}),
      ...(clientId ? { client_id: clientId } : {}),
    };
  }

  const consultationId = asText(args.consultation_id, 80);
  if (!consultationId) return invalidResult(action, "consultation_id is required.");

  const rows = Array.isArray(args.measurements)
    ? args.measurements
    : args.measurement
      ? [args.measurement]
      : [args];

  if (rows.length < 1 || rows.length > 100) {
    return invalidResult(action, "measurements must contain 1 to 100 rows.");
  }

  const normalizedRows: Array<Record<string, unknown>> = [];
  for (const raw of rows) {
    const measurement = asObject(raw);
    if (!measurement || !asText(measurement.room_name, 160)) {
      return invalidResult(action, "Each measurement requires room_name.");
    }
    normalizedRows.push(measurement);
  }

  const created = await addMeasurementsBatch(
    actorSession(actor),
    consultationId,
    normalizedRows.map((measurement) => ({
      room_name: asText(measurement.room_name, 160),
      office_name: optionalText(measurement.office_name, 160),
      zone_name: optionalText(measurement.zone_name, 160),
      floor: optionalText(measurement.floor, 80),
      window_id: optionalText(measurement.window_id, 80),
      width: asNumber(measurement.width),
      height: asNumber(measurement.height),
      sqft: asNumber(measurement.sqft),
      quantity: asNumber(measurement.quantity),
      glass_type: optionalText(measurement.glass_type, 120),
      orientation: optionalText(measurement.orientation, 80),
      access_type: optionalText(measurement.access_type, 80),
      complexity_level_id: optionalText(measurement.complexity_level_id, 80),
      notes: optionalText(measurement.notes, 4000),
      sort_order: asNumber(measurement.sort_order) ?? 0,
    })),
  );

  if (!created) {
    return invalidResult(action, "Consultation or survey was not found.", "not_found");
  }
  if (typeof created === "string") {
    return invalidResult(action, "Measurements payload is invalid.", created);
  }

  const measurementIds = created.map((measurement) => measurement.measurement_id);

  return {
    ok: true,
    action,
    summary: "Recorded " + measurementIds.length + " measurement(s).",
    entity_type: "measurement",
    entity_id: measurementIds[0],
    record_id: measurementIds[0],
    measurement_id: measurementIds[0],
    measurement_ids: measurementIds,
    consultation_id: consultationId,
  };
}

export function classifyOperationsAgentAction(action: string) {
  if (isOperationsAgentAction(action)) return isOperationsAgentWriteAction(action) ? "write" : "read";
  if (isHighRiskOperationsAction(action)) return "approval";
  return "unsupported";
}

export async function handleOperationsAgentAction(input: HandleInput): Promise<OperationsAgentResult> {
  const action = input.action.trim();
  if (!action) return invalidResult("unknown", "action is required.");

  const classification = classifyOperationsAgentAction(action);

  if (classification === "approval") {
    const blocked: OperationsAgentResult = {
      ok: false,
      action,
      summary: "This action is high-risk and requires a separate approved workflow.",
      requires_approval: true,
      error: {
        code: "approval_required",
        message: "High-risk action is not enabled for CRM Operations Agent phase 1.",
      },
    };

    const key = asText(input.idempotencyKey, 191);
    if (!key || key.length < 8) return blocked;

    return runIdempotentOperation(
      { ...input, action, idempotencyKey: key },
      async () => blocked,
    );
  }

  if (classification === "unsupported") {
    return invalidResult(action, "Action is not allowlisted.", "unsupported_action");
  }

  const typedAction = action as OperationsAgentAction;

  if (!isOperationsAgentWriteAction(typedAction)) {
    return executeRead(typedAction, input.args, input.actor);
  }

  const idempotencyKey = asText(input.idempotencyKey, 191);
  if (!idempotencyKey || idempotencyKey.length < 8) {
    return invalidResult(action, "A stable idempotency_key of at least 8 characters is required.");
  }

  return runIdempotentOperation(
    { ...input, action, idempotencyKey },
    () => executeWrite(typedAction, input.args, input.actor, input.initiator),
  );
}
