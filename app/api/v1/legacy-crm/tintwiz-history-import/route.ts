import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { buildWizHistoryEntries, planWizHistoryCsv, searchWizHistory, wizHistoryPreviewToken } from "@/features/legacy-crm/wiz-history-import";

type Row = Record<string, unknown>;
const HISTORY_ID = "tintwiz-history";
const ownRows = (value: unknown): Row[] => Array.isArray(value)
  ? value.filter((x): x is Row => x !== null && typeof x === "object" && !Array.isArray(x)) : [];
const allowed = [
  "code", "crm_tintwiz_internal_code", "po_number", "contact_code", "contact_name", "contact_company",
  "contact_phone", "contact_phone2", "contact_email", "contact_address", "address", "type", "status",
  "proposal_status", "invoice_status", "price", "invoice_total", "created_at", "first_install_at",
  "total_area", "first_note",
];

async function getOwner(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return { error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Требуется доступ владельца.") };
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey)) return { error: apiError(403, "forbidden", "История доступна только владельцу через рабочее окно CRM.") };
  return { userId: auth.session.user.user_id };
}

/** Owner, 2026-12-23: «из раздела "Выполненные проекты" через строку поиска найти данный контакт, чтобы он
 *  подгрузился». A manager reads the archive only through this search (25 rows at a time); the whole-file
 *  export and the import stay the owner's. */
async function getReader(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  if (!auth.ok) return { error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Требуется доступ владельца или менеджера.") };
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey)) return { error: apiError(403, "forbidden", "История доступна только через рабочее окно CRM.") };
  return { owner: auth.session.roles.includes(ROLE_CODES.OWNER) };
}

export async function GET(request: NextRequest) {
  const reader = await getReader(request);
  if (reader.error) return reader.error;
  const exportAll = request.nextUrl.searchParams.get("format") === "json";
  if (exportAll && !reader.owner) return apiError(403, "forbidden", "Выгрузка всей истории доступна только владельцу.");
  const history = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: HISTORY_ID } });
  if (exportAll) {
    return new Response(JSON.stringify(history?.payload ?? { entries: [] }), { headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ROLANPRO-TintWiz-History.json"',
      "Cache-Control": "private, no-store",
    } });
  }
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const offset = Math.max(0, Number.parseInt(request.nextUrl.searchParams.get("offset") ?? "0", 10) || 0);
  const response = apiSuccess(searchWizHistory(ownRows((history?.payload as Row | undefined)?.entries), q, offset));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function POST(request: NextRequest) {
  const owner = await getOwner(request);
  if (owner.error) return owner.error;
  if (!historySameOrigin(request)) {
    return apiError(403, "origin_not_allowed", "Откройте импорт из рабочего окна CRM.");
  }
  if (Number(request.headers.get("content-length") ?? 0) > 5_000_000) {
    return apiError(413, "invalid_tintwiz_import", "Размер файла превышает 5 МБ.");
  }
  const input = await request.json().catch(() => null) as Row | null;
  if (!input || (input.action !== "preview" && input.action !== "apply") ||
      !Array.isArray(input.rows) || !input.rows.length || input.rows.length > 1500 ||
      ownRows(input.rows).length !== input.rows.length) {
    return apiError(400, "invalid_tintwiz_import", "Нужен список до 1 500 строк выгрузки TintWiz.");
  }
  const rows = ownRows(input.rows).map(row => Object.fromEntries(allowed.map(k => [
    k, typeof row[k] === "string" ? row[k].slice(0, 1800) : "",
  ])));
  try {
    return await prisma.$transaction(async tx => {
      // Prevent the primary workspace from changing between the approved comparison
      // and the archival commit. This read lock does not alter its payload or revision.
      if (input.action === "apply") {
        await tx.$queryRaw`SELECT 1 FROM "legacy_workspaces" WHERE "workspace_id" = ${"primary"} FOR SHARE`;
      }
      const primary = await tx.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
      if (!primary) return apiError(404, "workspace_not_initialized", "Рабочие данные CRM не найдены.");
      const history = await tx.legacyWorkspace.findUnique({ where: { workspace_id: HISTORY_ID } });
      const payload = primary.payload as Row;
      const active = ownRows(payload.orders);
      const archived = ownRows(payload.archivedOrders);
      const clients = ownRows(payload.clients);
      const oldRaw = (history?.payload as Row | undefined)?.entries;
      const oldEntries = ownRows(oldRaw);
      const historyValid = !history || (Array.isArray(oldRaw) && oldEntries.length === oldRaw.length &&
        oldEntries.every(e => ownRows([e.order, e.client]).length === 2));
      if (!Array.isArray(payload.orders) || !Array.isArray(payload.clients) ||
          active.length !== payload.orders.length || clients.length !== payload.clients.length ||
          (payload.archivedOrders !== undefined && (!Array.isArray(payload.archivedOrders) || archived.length !== payload.archivedOrders.length)) ||
          !historyValid) {
        return apiError(409, "invalid_workspace", "Текущую базу нельзя безопасно проверить.");
      }
      const plan = planWizHistoryCsv(rows, {
        orders: active,
        archivedOrders: [...archived, ...oldEntries.map(e => e.order as Row)],
        clients: [...clients, ...oldEntries.map(e => e.client as Row)],
      });
      const revision = history?.revision ?? 0;
      const token = wizHistoryPreviewToken(rows, revision, plan);
      const counts = Object.fromEntries(Object.entries(plan).map(([key, value]) => [key, value.length]));
      if (input.action === "preview") return apiSuccess({
        ...counts, revision, token,
        readyCodes: plan.ready.map(candidate => candidate.code),
        reviewCodes: plan.hold,
      });
      if (input.revision !== revision || input.token !== token) {
        return apiError(409, "revision_conflict", "CRM изменилась после проверки. Запустите предпросмотр снова.");
      }
      if (!plan.ready.length) return apiSuccess({ created: 0, revision });
      const who = owner.userId!;
      const entries = buildWizHistoryEntries(plan.ready, new Date().toISOString(), who, () => randomUUID());
      // Isolated owner history only. No primary workspace, client, payment, task or notification writes.
      const historyPayload = { entries: [...entries, ...oldEntries] } as Prisma.InputJsonValue;
      if (!history) {
        await tx.legacyWorkspace.create({ data: { workspace_id: HISTORY_ID, payload: historyPayload, revision: 1, updated_by: who } });
      } else {
        const saved = await tx.legacyWorkspace.updateMany({
          where: { workspace_id: HISTORY_ID, revision },
          data: { revision: { increment: 1 }, updated_by: who, payload: historyPayload },
        });
        if (saved.count !== 1) return apiError(409, "revision_conflict", "Архив изменился. Ничего не добавлено; повторите предпросмотр.");
      }
      return apiSuccess({ created: entries.length, revision: revision + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return apiError(409, "revision_conflict", "Архив изменился. Ничего не добавлено; повторите предпросмотр.");
    }
    throw error;
  }
}
