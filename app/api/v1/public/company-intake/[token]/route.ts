import type { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";

import { applyCompanyIntake, companyIntakeOf, findClientByIntakeToken, type CompanyIntakeInput } from "@/features/crm-shell/company-intake";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

type Payload = { clients?: Array<Record<string, unknown>> };

async function workspace() {
  return prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
}

export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const row = await workspace();
  const client = findClientByIntakeToken((row?.payload as Payload | null)?.clients, token);
  if (!client) return apiError(404, "not_found", "Ссылка не найдена или уже не действует.");
  const intake = companyIntakeOf(client);
  return apiSuccess({
    companyName: String(client.companyName ?? ""),
    submitted: Boolean(intake?.submittedAt),
  });
}

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const body = (await request.json().catch(() => null)) as CompanyIntakeInput | null;
  if (!body) return apiError(400, "invalid_payload", "Заполните форму.");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await workspace();
    if (!row) return apiError(404, "not_found", "Ссылка не найдена или уже не действует.");
    const payload = row.payload as Payload;
    const clients = Array.isArray(payload.clients) ? payload.clients : [];
    const index = clients.findIndex((client) => companyIntakeOf(client)?.token === token);
    if (index < 0) return apiError(404, "not_found", "Ссылка не найдена или уже не действует.");
    const applied = applyCompanyIntake(clients[index], body, new Date().toISOString());
    if (applied.error || !applied.client) return apiError(400, "invalid_payload", applied.error ?? "Проверьте поля");
    const next = { ...payload, clients: clients.map((client, i) => (i === index ? applied.client : client)) };
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: "primary", revision: row.revision },
      data: { payload: next as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return apiSuccess({ saved: true });
  }
  return apiError(409, "revision_conflict", "Не сохранилось. Отправьте ещё раз.");
}
