import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { losAngelesDay } from "@/features/crm-shell/owner-home";
import { AD_DELIVERY_WORKSPACE, DELIVERY_CONFIRMATION, parseDeliveryExport, planDeliveryImport, readDeliveryEvidence, type VerifiedDeliveryDay } from "@/features/advertising-delivery/evidence";

export const dynamic = "force-dynamic";
const MAX_BODY = 1_000_000;

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Требуется доступ владельца.");
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey) || !historySameOrigin(request))
    return apiError(403, "forbidden", "Откройте импорт из рабочего окна владельца.");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY)
    return apiError(413, "payload_too_large", "Выгрузка превышает 1 МБ.");
  const raw = await request.text().catch(() => "");
  if (raw.length > MAX_BODY) return apiError(413, "payload_too_large", "Выгрузка превышает 1 МБ.");
  let input: Record<string, unknown>;
  try { input = JSON.parse(raw); } catch { return apiError(400, "invalid_export", "Нужна дневная выгрузка JSON."); }
  if (!input || !["preview", "apply"].includes(String(input.action))) return apiError(400, "invalid_action", "Сначала проверьте выгрузку.");
  const now = new Date();
  const parsed = parseDeliveryExport(input.export, losAngelesDay(now));
  if (!parsed.ok) return apiError(400, "invalid_export", parsed.error);

  try {
    return await prisma.$transaction(async tx => {
      const history = await tx.legacyWorkspace.findUnique({ where: { workspace_id: AD_DELIVERY_WORKSPACE } });
      const revision = history?.revision ?? 0;
      const existing = readDeliveryEvidence(history?.payload);
      if (!existing) return apiError(409, "invalid_workspace", "Существующий журнал требует проверки. Ничего не меняем.");
      // Every observed Google account and currency is checked, not just the requested accounts.
      const observed = await tx.googleAdsDailyCost.findMany({
        where: { segments_date: { gte: new Date(parsed.range.start + "T00:00:00Z"), lt: new Date(parsed.range.end + "T00:00:00Z") } },
        select: { customer_id: true, currency: true, segments_date: true, cost_amount: true },
      });
      const plan = planDeliveryImport(existing, parsed.days, observed);
      if (!plan.ok) return apiError(409, "delivery_conflict", plan.error);
      const token = createHash("sha256").update(JSON.stringify({ revision, days: parsed.days })).digest("hex");
      if (input.action === "preview") return apiSuccess({
        revision, token, start: parsed.range.start, end: parsed.range.end,
        additions: plan.additions.length, duplicate: plan.duplicate, totals: plan.totals,
        days: parsed.days,
      });
      if (input.confirmation !== DELIVERY_CONFIRMATION || input.revision !== revision || input.token !== token)
        return apiError(409, "revision_conflict", "Нет подтверждения или журнал изменился. Повторите предпросмотр.");
      if (!plan.additions.length) return apiSuccess({ created: 0, revision });
      const reviewedBy = auth.session.user.user_id;
      const additions: VerifiedDeliveryDay[] = plan.additions.map(day => ({ ...day, reviewedBy, reviewedAt: now.toISOString() }));
      const payload = { version: 1, sourceKind: "official_daily_delivery_export", currency: "USD", timeZone: "America/Los_Angeles", allAccountsIncluded: true, days: [...existing, ...additions].sort((a,b) => a.date.localeCompare(b.date)) } as Prisma.InputJsonValue;
      // The sole write is source evidence. No primary workspace mutation, advertising charge,
      // bank transaction, payment, payroll, campaign update, or outgoing request.
      if (history) {
        const saved = await tx.legacyWorkspace.updateMany({ where: { workspace_id: AD_DELIVERY_WORKSPACE, revision },
          data: { revision: { increment: 1 }, payload, updated_by: reviewedBy } });
        if (saved.count !== 1) return apiError(409, "revision_conflict", "Журнал изменился. Повторите предпросмотр.");
      } else {
        await tx.legacyWorkspace.create({ data: { workspace_id: AD_DELIVERY_WORKSPACE, payload, revision: 1, updated_by: reviewedBy } });
      }
      return apiSuccess({ created: additions.length, revision: revision + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code))
      return apiError(409, "revision_conflict", "Журнал изменился. Повторите предпросмотр.");
    console.error("[advertising-delivery] source review failed");
    return apiError(500, "import_failed", "Не удалось проверить или сохранить выгрузку. Повторите предпросмотр.");
  }
}
