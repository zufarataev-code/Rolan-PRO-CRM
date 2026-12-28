import { buildLeadAccessWhere, getRecordManagerScope } from "@/features/sales/access";
import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import {
  buildLeadCallHistory, chooseLeadCallMode, DIAL_REASON, dialReason, extensionForUser, extensionNames, phoneKey, usPhoneDigits,
  type LeadCallClick, type LeadCallStart,
} from "@/features/zadarma/lead-calls-core";
import { pwiCallRows, toE164 } from "@/features/pwi-phone/core";
import { pwiPhoneCalls } from "@/features/pwi-phone/service";
import { getZadarmaConfig, requestZadarmaCallback } from "@/features/zadarma/service";
import { prisma } from "@/lib/db";

type Session = { user: { user_id: string; full_name?: string | null; legacy_user_ids?: string[] | null }; roles: string[] };

const CALL_ACTION = "lead.call_started";

/**
 * California asks every side's consent to record a call. Inbound calls hear Zadarma's greeting; on a call from the
 * CRM the manager says it in the first words.
 */
export const RECORDING_NOTICE = "Звонок записывается — в начале скажите клиенту: «This call may be recorded».";

async function workspacePayload() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  return workspace?.payload ?? null;
}

/** The lead as this user may see it (Режим наладки lifts the manager scope, as in every lead action). */
async function visibleLead(session: Session, leadId: string) {
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(session);
  return prisma.lead.findFirst({ where: buildLeadAccessWhere(leadId, scope), select: { lead_id: true, phone: true, name: true } });
}

/**
 * «Позвонить» in the lead card. Zadarma rings the manager's Zadarma app first and then the client, and the
 * webhook writes the call (duration, recording) to zadarma_calls; without Zadarma the device dials the number.
 * Every tap is written to the lead's history, so the card shows who called and when either way.
 */
export async function startLeadCall(session: Session, leadId: string, options: { dialOnly?: boolean } = {}): Promise<LeadCallStart | null> {
  const lead = await visibleLead(session, leadId);
  if (!lead) return null;
  const phone = (lead.phone ?? "").trim();
  if (!phone) throw new Error("У лида нет телефона.");

  const config = getZadarmaConfig();
  const extension = config.ready ? extensionForUser(await workspacePayload(), session.user.legacy_user_ids ?? []) : "";
  let start: LeadCallStart;
  // dialOnly: the phone is already dialling (tel:) — only write the tap, never start a second call through Zadarma.
  if (!options.dialOnly && chooseLeadCallMode({ zadarmaReady: config.ready, extension, phone }) === "callback") {
    try {
      await requestZadarmaCallback({ to: `+1${usPhoneDigits(phone)}`, extension });
      start = { mode: "callback", extension, message: `Zadarma звонит вам в приложение — возьмите трубку, потом она соединит с клиентом. ${RECORDING_NOTICE}` };
    } catch (error) {
      console.warn("[Zadarma] lead callback failed", error instanceof Error ? error.message : error);
      start = { mode: "dial", phone, message: DIAL_REASON.failed };
    }
  } else {
    start = { mode: "dial", phone, message: options.dialOnly ? "Звонок с телефона." : dialReason({ zadarmaReady: config.ready, extension, phone }) };
  }

  await prisma.activityLog.create({
    data: {
      actor_user_id: session.user.user_id,
      entity_type: "lead",
      entity_id: lead.lead_id,
      action_key: CALL_ACTION,
      message: start.mode === "callback" ? `Звонок через Zadarma (вн. ${start.extension}).` : "Звонок с телефона менеджера.",
      metadata: { mode: start.mode, ...(start.mode === "callback" ? { extension: start.extension } : {}), phone_key: phoneKey(phone) },
    },
  });
  return start;
}

function zadarmaCalls(phones: string[]) {
  const keys = phones.map(phoneKey).filter((key) => key.length === 10);
  if (!keys.length) return Promise.resolve([]);
  return prisma.zadarmaCall.findMany({
    where: { OR: keys.map((key) => ({ phone_number: { endsWith: key } })) },
    orderBy: { started_at: "desc" },
    take: 50,
    select: { pbx_call_id: true, direction: true, phone_number: true, internal_number: true, disposition: true, duration_seconds: true, is_recorded: true, started_at: true },
  });
}

/** Calls of one client for its card: Zadarma and PWI Phone calls with any of the client's numbers. */
export async function listClientCalls(clientId: string, phones: string[]) {
  const [calls, pwi, payload] = await Promise.all([zadarmaCalls(phones), pwiPhoneCalls(`client:${clientId}`, phones), workspacePayload()]);
  return { items: [...buildLeadCallHistory(calls, [], extensionNames(payload)), ...pwiCallRows(pwi)].sort((a, b) => b.at.localeCompare(a.at)) };
}

/** Calls of one lead for its card: Zadarma and PWI Phone calls with its number, and taps that went through the phone. */
export async function listLeadCalls(session: Session, leadId: string) {
  const lead = await visibleLead(session, leadId);
  if (!lead) return null;
  const phone = toE164(lead.phone);
  const [calls, pwi, taps, payload] = await Promise.all([
    zadarmaCalls([lead.phone ?? ""]),
    pwiPhoneCalls(`lead:${lead.lead_id}`, phone ? [phone] : []),
    prisma.activityLog.findMany({
      where: { entity_type: "lead", entity_id: lead.lead_id, action_key: CALL_ACTION },
      orderBy: { created_at: "desc" },
      take: 50,
      select: { created_at: true, metadata: true, actor_user_id: true },
    }),
    workspacePayload(),
  ]);
  const actorIds = [...new Set(taps.map((tap) => tap.actor_user_id).filter((id): id is string => Boolean(id)))];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { user_id: { in: actorIds } }, select: { user_id: true, full_name: true } })
    : [];
  const actorName = new Map(actors.map((actor) => [actor.user_id, actor.full_name ?? ""]));
  const clicks: LeadCallClick[] = taps.map((tap) => {
    const metadata = tap.metadata && typeof tap.metadata === "object" && !Array.isArray(tap.metadata) ? (tap.metadata as Record<string, unknown>) : {};
    return { at: tap.created_at, actor: actorName.get(tap.actor_user_id ?? "") || "", mode: String(metadata.mode ?? "") };
  });
  return { zadarma: getZadarmaConfig().ready, items: [...buildLeadCallHistory(calls, clicks, extensionNames(payload)), ...pwiCallRows(pwi)].sort((a, b) => b.at.localeCompare(a.at)) };
}

/**
 * Whether «Позвонить» goes through Zadarma for this user, read without calling Zadarma: the keys are on the
 * server and the owner pinned an internal number to this user. The button decides from it before the tap,
 * because a phone only opens tel: straight from a tap.
 */
export async function leadCallMode(session: Session) {
  const config = getZadarmaConfig();
  const extension = config.ready ? extensionForUser(await workspacePayload(), session.user.legacy_user_ids ?? []) : "";
  return { callback: Boolean(config.ready && extension), extension, reason: config.ready ? (extension ? "" : DIAL_REASON.no_extension) : DIAL_REASON.no_keys };
}
