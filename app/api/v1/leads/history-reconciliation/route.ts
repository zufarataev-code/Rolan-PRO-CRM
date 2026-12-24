import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { requireRequestSession } from "@/lib/auth/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { LEAD_RECONCILIATION_ACTION, normalizeHistoryInput, normalizeSnapshot, type HistoryInput, type LeadHistorySnapshot } from "@/features/sales/lead-reconciliation-core";
import { historyActivityId, planHistoryImport } from "@/features/sales/lead-reconciliation-plan";

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Импорт истории доступен владельцу.");
  // Next can normalize a local/behind-proxy request URL to localhost. The
  // configured application origin is also an explicit trusted origin; never
  // accept arbitrary cross-origin requests or a missing browser Origin.
  const origin = request.headers.get("origin");
  const trusted = new Set([request.nextUrl.origin, new URL(getEnv().appUrl).origin]);
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey) ||
      !origin || !trusted.has(origin)) {
    return apiError(403, "forbidden", "Откройте импорт из рабочего окна CRM владельца.");
  }
  // Bound request bytes even when Content-Length isn't supplied.
  if (Number(request.headers.get("content-length") ?? 0) > 1_500_000) return apiError(413, "too_large", "Файл превышает 1,5 МБ.");
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > 1_500_000) return apiError(413, "too_large", "Файл превышает 1,5 МБ.");
  let payload: { action?: string; rows?: unknown[]; token?: string };
  try { payload = JSON.parse(raw); } catch { return apiError(400, "invalid_payload", "Неверный JSON."); }
  if (!payload || !["preview", "apply"].includes(payload.action ?? "") ||
      !Array.isArray(payload.rows) || !payload.rows.length || payload.rows.length > 200) {
    return apiError(400, "invalid_payload", "Нужен список до 200 строк исторической сверки.");
  }
  const rows: HistoryInput[] = [];
  for (const row of payload.rows) {
    const valid = normalizeHistoryInput(row);
    if (!valid) return apiError(400, "invalid_row", `Строка ${rows.length + 1} содержит неверные или неподтверждённые поля.`);
    rows.push(valid);
  }
  try {
    const result = await prisma.$transaction(async tx => {
      const earliest = new Date(Math.min(...rows.map(row => Date.parse(row.identity.created_minute))));
      const latestTime = new Date(Math.max(...rows.map(row => Date.parse(row.identity.created_minute))) + 60_000);
      const leads = await tx.lead.findMany({
        where: { created_at: { gte: earliest, lt: latestTime } },
        select: { lead_id: true, name: true, phone: true, email: true, created_at: true, updated_at: true },
        orderBy: { lead_id: "asc" },
      });
      const ids = leads.map(lead => lead.lead_id);
      // On apply freeze exact lead identity/revision until commit. This only locks records;
      // the sole write below is an immutable ActivityLog note.
      if (payload.action === "apply" && ids.length) {
        await tx.$queryRaw`SELECT lead_id FROM "leads" WHERE lead_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY lead_id FOR SHARE`;
      }
      const entries = await tx.activityLog.findMany({
        where: { entity_type: "lead", entity_id: { in: ids }, action_key: LEAD_RECONCILIATION_ACTION },
        orderBy: [{ created_at: "desc" }, { activity_id: "desc" }],
        select: { entity_id: true, metadata: true },
      });
      const latest = new Map<string, LeadHistorySnapshot>();
      for (const entry of entries) {
        if (!entry.entity_id || latest.has(entry.entity_id)) continue;
        const snapshot = normalizeSnapshot(entry.metadata);
        if (snapshot) latest.set(entry.entity_id, snapshot);
      }
      const plan = planHistoryImport(rows, leads, latest);
      if (payload.action === "preview") {
        return apiSuccess({ token: plan.token, counts: plan.counts, rows: plan.plan.map(({ row, state, lead_id }) => ({ row, state, lead_id })) });
      }
      if (payload.token !== plan.token) return apiError(409, "revision_conflict", "CRM или история изменилась. Повторите предпросмотр.");
      const ready = plan.plan.filter(row => row.state === "ready");
      if (!ready.length) return apiSuccess({ created: 0, counts: plan.counts });
      const saved = await tx.activityLog.createMany({
        data: ready.map(row => ({
          activity_id: historyActivityId(row.lead_id!, row.snapshot!),
          actor_user_id: auth.session.user.user_id,
          entity_type: "lead",
          entity_id: row.lead_id!,
          action_key: LEAD_RECONCILIATION_ACTION,
          message: "Историческая сверка касаний; этап, платежи и отправки не изменены.",
          metadata: row.snapshot! as Prisma.InputJsonValue,
        })),
        skipDuplicates: true,
      });
      return apiSuccess({ created: saved.count, counts: plan.counts });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20_000 });
    result.headers.set("Cache-Control", "private, no-store");
    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
      return apiError(409, "revision_conflict", "CRM изменилась; выполните предпросмотр заново.");
    }
    throw error;
  }
}
