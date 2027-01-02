import { randomBytes } from "node:crypto";

import type { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";

import { contactFieldRules, requiredFieldRules } from "@/features/crm-shell/contact-field-rules";
import { projectCreationCheck, withQuickProject } from "@/features/crm-shell/quick-project-save";
import { buildQuickProject, fastOrderPriceError, intakeFieldErrors, staffCardId, type FastOrderLine } from "@/features/crm-shell/quick-project";
import { KANBAN_PERIOD_TIME_ZONE, parseKanbanPeriod } from "@/features/crm-shell/kanban-period";
import { applyProjectBoardFilter, EMPTY_PROJECT_FILTER, parseProjectFilter } from "@/features/crm-shell/project-filter";
import { CRM_SHELL_ROLES, crmShellResponse } from "@/features/crm-shell/server";
import type { CrmProjectsBoard } from "@/features/crm-shell/types";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { resolveTimeZone } from "@/features/crm-shell/engine";

export const dynamic = "force-dynamic";

function withViewerZone<T>(timeZone: string, run: () => T): T {
  const previous = process.env.TZ;
  process.env.TZ = timeZone;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

export async function GET(request: NextRequest) {
  const response = await crmShellResponse(request, { model: "projects" });
  if (!response.ok) return response;
  const body = (await response.json()) as { data?: CrmProjectsBoard };
  if (!body.data) return apiError(500, "calculation_failed", "Не удалось посчитать данные.");
  const params = request.nextUrl.searchParams;
  const kanban = params.get("view") === "kanban";
  const timeZone = kanban ? KANBAN_PERIOD_TIME_ZONE : resolveTimeZone(params.get("tz"));
  const filter = kanban ? { ...EMPTY_PROJECT_FILTER, ...parseKanbanPeriod(params) } : parseProjectFilter(params);
  const filtered = withViewerZone(timeZone, () => applyProjectBoardFilter(body.data!, filter));
  return apiSuccess(kanban ? { ...filtered, kanbanPeriod: true } : filtered);
}

/** The short form in the shell. One new project is added; the rest of the workspace is left as it is. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const role = auth.session.roles.includes(ROLE_CODES.OWNER) ? "owner" : "manager";
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return apiError(400, "invalid_payload", "Нужны имя, телефон и адрес.");

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
    if (!workspace) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
    const payload = workspace.payload as { users?: Array<Record<string, unknown>>; clients?: Array<Record<string, unknown>>; orders?: Array<Record<string, unknown>>; settings?: { pricePerM2?: number; contactFieldRules?: unknown } };
    const legacyUserId = staffCardId(payload.users, auth.session.user.legacy_user_ids, role);
    if (!legacyUserId) return apiError(409, "no_card", "К вашему входу не привязана карточка сотрудника.");
    const fieldErrors = intakeFieldErrors({
      clientId: String(body.clientId ?? ""),
      firstName: String(body.firstName ?? body.name ?? ""),
      lastName: String(body.lastName ?? ""),
      phone: String(body.phone ?? ""),
      email: String(body.email ?? ""),
      address: String(body.address ?? ""),
      accountType: String(body.accountType ?? ""),
      relationship: String(body.relationship ?? ""),
      source: String(body.source ?? ""),
      serviceId: String(body.serviceId ?? ""),
      companyName: String(body.companyName ?? ""),
      contactRules: contactFieldRules(payload.settings?.contactFieldRules),
      stageRules: requiredFieldRules(payload.settings).projectCreate,
      emailOptional: body.fromTintwiz === true || body.retroactive === true,
    });
    if (Object.keys(fieldErrors).length) return apiError(400, "invalid_payload", "Проверьте отмеченные поля", { fields: fieldErrors });
    const lines = (Array.isArray(body.lines) ? body.lines as Array<Record<string, unknown>> : []).map((item): FastOrderLine => ({
      offeringId: String(item?.offeringId ?? ""),
      offeringName: String(item?.offeringName ?? ""),
      serviceId: String(item?.serviceId ?? body.serviceId ?? ""),
      label: String(item?.label ?? ""),
      unit: String(item?.unit ?? "sqft"),
      qty: Number(item?.qty) || 0,
      unitPrice: Number(item?.unitPrice) || 0,
      catalogId: String(item?.catalogId ?? ""),
      widthIn: Number(item?.widthIn) || 0,
      heightIn: Number(item?.heightIn) || 0,
      count: Number(item?.count) || 0,
      noFilm: item?.noFilm === true,
    }));
    const offerings = (payload.settings as { serviceOfferings?: Array<Record<string, unknown>> } | undefined)?.serviceOfferings;
    const priceError = fastOrderPriceError(lines, offerings, role === "owner");
    if (priceError) return apiError(400, "price_out_of_range", priceError);
    let draft;
    try {
      const contacts = Array.isArray(body.contacts) ? body.contacts as Array<{ name?: string; role?: string; decisionMaker?: boolean }> : [];
      const objectAddresses = Array.isArray(body.objectAddresses) ? body.objectAddresses.map((item) => String(item ?? "")) : [];
      draft = buildQuickProject(payload, {
        clientId: String(body.clientId ?? ""),
        firstName: String(body.firstName ?? body.name ?? ""),
        lastName: String(body.lastName ?? ""),
        phone: String(body.phone ?? ""),
        address: String(body.address ?? ""),
        addressParts: body.addressParts && typeof body.addressParts === "object" ? {
          street: String((body.addressParts as Record<string, unknown>).street ?? ""),
          unit: String((body.addressParts as Record<string, unknown>).unit ?? ""),
          city: String((body.addressParts as Record<string, unknown>).city ?? ""),
          state: String((body.addressParts as Record<string, unknown>).state ?? ""),
          zip: String((body.addressParts as Record<string, unknown>).zip ?? ""),
        } : undefined,
        email: String(body.email ?? ""),
        source: String(body.source ?? "direct"),
        serviceId: String(body.serviceId ?? ""),
        accountType: body.accountType === "b2b" ? "b2b" : "b2c",
        relationship: body.relationship === "regular" ? "regular" : "one_time",
        companyName: String(body.companyName ?? ""),
        companyType: String(body.companyType ?? ""),
        legalAddress: String(body.legalAddress ?? ""),
        mailingAddress: String(body.mailingAddress ?? ""),
        whatsapp: String(body.whatsapp ?? ""),
        telegram: String(body.telegram ?? ""),
        instagram: String(body.instagram ?? ""),
        facebook: String(body.facebook ?? ""),
        preferredChannel: String(body.preferredChannel ?? "phone"),
        language: String(body.language ?? "en"),
        smsConsent: Boolean(body.smsConsent),
        emailOptOut: Boolean(body.emailOptOut),
        whatsappConsent: Boolean(body.whatsappConsent),
        birthday: String(body.birthday ?? ""),
        notes: String(body.notes ?? ""),
        siteType: body.siteType === "COMMERCIAL" ? "COMMERCIAL" : "RESIDENTIAL",
        contacts: contacts.map((item) => ({ name: String(item?.name ?? ""), role: String(item?.role ?? ""), decisionMaker: Boolean(item?.decisionMaker) })),
        objectAddresses,
        lines,
        retroactive: body.retroactive === true,
        fromTintwiz: body.fromTintwiz === true,
      }, { legacyUserId });
    } catch (error) {
      return apiError(400, "invalid_payload", error instanceof Error ? error.message : "Проверьте поля");
    }
    const formId = typeof body.formId === "string" && /^[a-f0-9-]{36}$/i.test(body.formId) ? body.formId : "";
    const { replay, other } = projectCreationCheck(payload.orders ?? [], draft.order, formId, role === "owner");
    if (replay) return apiSuccess({ id: replay.id, number: replay.number, companyFormPath: null, replay: true });
    if (other && body.separateFrom !== other.id) {
      return apiError(409, "existing_site", "У клиента уже есть открытый проект по этому адресу.", {
        existing: { id: other.id, number: other.number },
      });
    }
    if (formId) draft.order.creationFormId = formId;
    const token = randomBytes(24).toString("hex");
    const { next, companyFormPath } = withQuickProject(payload, draft, token, new Date().toISOString());
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: "primary", revision: workspace.revision },
      data: {
        payload: next as Prisma.InputJsonValue,
        revision: { increment: 1 },
        updated_by: auth.session.user.user_id,
      },
    });
    if (updated.count === 1) return apiSuccess({ id: draft.order.id, number: draft.order.number, companyFormPath });
  }
  return apiError(409, "revision_conflict", "Данные CRM только что изменились. Нажмите «Создать» ещё раз.");
}
