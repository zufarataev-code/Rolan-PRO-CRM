import type { NextRequest } from "next/server";

import { activePortalToken, issueCabinetCode, issuePortalAccess, revokePortalAccess } from "@/features/client-cabinet/access";
import { readBuildings } from "@/features/client-cabinet/buildings";
import { bonusView, buildClientCabinetView, clientDisplayName } from "@/features/client-cabinet/model";
import { clientEligibleForCabinet, readCabinetSettings, writeCabinetSettings } from "@/features/client-cabinet/settings";
import type { BonusEntry, CabinetContact, Row } from "@/features/client-cabinet/types";
import { clientsOf, mutateWorkspace, payloadOf, readWorkspace, replaceClient } from "@/features/client-cabinet/workspace";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { getEnv } from "@/lib/env";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

function actorId(session: { user: { legacy_user_ids?: string[] | null; user_id: string } }) {
  return session.user.legacy_user_ids?.[0] || session.user.user_id;
}

function cabinetUrl(token: string) {
  return `${getEnv().appUrl.replace(/\/$/, "")}/cabinet/${encodeURIComponent(token)}`;
}

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const clientId = request.nextUrl.searchParams.get("clientId")?.trim() ?? "";
  const row = await readWorkspace();
  const payload = payloadOf(row?.payload);
  if (!payload) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  if (!clientId) return apiSuccess({ settings: readCabinetSettings(payload), owner: auth.session.roles.includes(ROLE_CODES.OWNER) });
  const client = clientsOf(payload).find((item) => String(item.id) === clientId);
  if (!client) return apiError(404, "not_found", "Клиент не найден.");
  const settings = readCabinetSettings(payload);
  const token = activePortalToken(client, settings);
  return apiSuccess({
    settings,
    eligible: clientEligibleForCabinet(client, settings),
    client: { id: clientId, name: clientDisplayName(client) },
    link: token ? cabinetUrl(token) : "",
    preview: buildClientCabinetView(payload, client, readBuildings(payload)),
    contacts: Array.isArray(client.cabinetContacts) ? client.cabinetContacts : [],
    bonuses: bonusView(client, clientsOf(payload)),
    owner: auth.session.roles.includes(ROLE_CODES.OWNER),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const clientId = String(body?.clientId ?? "").trim();
  const action = String(body?.action ?? "");
  if (!clientId || !action) return apiError(400, "invalid_payload", "Укажите клиента и действие.");
  const owner = auth.session.roles.includes(ROLE_CODES.OWNER);
  let issuedCode = "";
  let issuedUrl = "";
  const result = await mutateWorkspace((payload) => {
    const client = clientsOf(payload).find((item) => String(item.id) === clientId);
    if (!client) return null;
    const settings = readCabinetSettings(payload);
    if (action === "create_link" || action === "rotate_link") {
      if (!clientEligibleForCabinet(client, settings) && settings.eligible !== "all") return null;
      const next = issuePortalAccess(client, actorId(auth.session), action === "rotate_link", new Date(), settings.linkHours);
      const token = activePortalToken(next, settings);
      issuedUrl = token ? cabinetUrl(token) : "";
      return replaceClient(payload, next);
    }
    if (action === "revoke_link") return replaceClient(payload, revokePortalAccess(client, actorId(auth.session)));
    if (action === "create_code") {
      const withAccess = activePortalToken(client, settings) ? client : issuePortalAccess(client, actorId(auth.session), false, new Date(), settings.linkHours);
      const issued = issueCabinetCode(withAccess, actorId(auth.session), settings, getEnv().authSecret);
      issuedCode = issued.code;
      return replaceClient(payload, issued.client);
    }
    if (action === "save_contacts") {
      const contacts = (Array.isArray(body?.contacts) ? body?.contacts : []) as CabinetContact[];
      return replaceClient(payload, {
        ...client,
        cabinetContacts: contacts.map((item, index) => ({
          id: String(item.id || `cab_${index + 1}`),
          name: String(item.name || "").trim(),
          role: String(item.role || "").trim(),
          phone: String(item.phone || "").trim(),
          email: String(item.email || "").trim(),
        })).filter((item) => item.name),
      });
    }
    if (action === "add_bonus") {
      if (!owner) return null;
      const amount = Math.round(Number(body?.amount) * 100) / 100;
      const kind = body?.kind === "paid" ? "paid" : "accrued";
      if (!Number.isFinite(amount) || amount === 0) return null;
      const ledger = Array.isArray(client.bonusLedger) ? [...(client.bonusLedger as BonusEntry[])] : [];
      ledger.push({
        id: `bon_${Date.now().toString(36)}`,
        at: new Date().toISOString(),
        kind,
        amount: Math.abs(amount),
        note: String(body?.note ?? "").trim(),
        by: actorId(auth.session),
      });
      return replaceClient(payload, { ...client, bonusLedger: ledger });
    }
    if (action === "save_settings") {
      if (!owner) return null;
      const patch = (body?.settings ?? {}) as Row;
      return writeCabinetSettings(payload, {
        enabled: patch.enabled === true,
        linkHours: Number(patch.linkHours),
        codeMinutes: Number(patch.codeMinutes),
        codeLength: Number(patch.codeLength),
        eligible: patch.eligible as never,
      });
    }
    return null;
  }, auth.session.user.user_id);
  if (!result.ok) return apiError(result.error === "conflict" ? 409 : 400, result.error, "Не сохранилось. Проверьте поля и попробуйте ещё раз.");
  return apiSuccess({ saved: true, url: issuedUrl, code: issuedCode, sent: false });
}
