import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";
import {
  buildContacts, clientNumbers, coldDoNotCall, directoryPage, distinctPeople, matchNumbers, PAGE, searchContacts, type PwiCallInput,
} from "@/features/pwi-phone/core";
import { prisma } from "@/lib/db";

/** The workspace, or an error: a missing record must never read as "no clients" or "nobody asked not to be called". */
async function workspacePayload() {
  const workspace = await readWorkspaceShared();
  if (!workspace) throw new Error("CRM workspace is not initialized.");
  return workspace.payload;
}

/** Every number that must not be called: marked on a card here, or on a cold-call company in the working CRM. */
async function doNotCallNumbers(payload: unknown) {
  const listed = await prisma.doNotCallNumber.findMany({ select: { phone: true } });
  return { listed: new Set(listed.map((row) => row.phone)), cold: coldDoNotCall(payload) };
}

async function contacts() {
  const payload = await workspacePayload();
  const [leads, { listed, cold }] = await Promise.all([
    prisma.lead.findMany({ where: { phone: { not: null } }, select: { lead_id: true, name: true, company_name: true, phone: true, email: true, updated_at: true } }),
    doNotCallNumbers(payload),
  ]);
  return buildContacts(payload, leads, new Set([...listed, ...cold]));
}

/** The page cursor is not ours, or its contact is gone: the phone starts the list again. */
export class BadCursor extends Error {}

/** Answers one PWI Phone operation; null when the contact is not here. */
export async function answerPwiPhone(operation: string, input: Record<string, unknown>) {
  const fetchedAt = new Date().toISOString();
  if (operation === "policy/check") {
    const number = String(input.number);
    const { listed, cold } = await doNotCallNumbers(await workspacePayload());
    if (listed.has(number) || cold.has(number)) return { doNotCall: true, complete: true };
    // A second number added to a marked card later belongs to the same person.
    return { doNotCall: (await contacts()).some((item) => item.doNotCall && item.phones.some((phone) => phone.number === number)), complete: true };
  }
  if (operation === "calls/upsert") return { id: await saveCall(input as unknown as PwiCallInput) };

  const all = await contacts();
  const people = distinctPeople(all);
  if (operation === "contacts/search") return { contacts: searchContacts(people, String(input.query)).slice(0, PAGE), fetchedAt };
  if (operation === "contacts/directory") {
    const page = directoryPage(searchContacts(people, String(input.query ?? "")), (input.cursor as string | null | undefined) ?? null);
    if (!page) throw new BadCursor();
    return { ...page, fetchedAt };
  }
  if (operation === "contacts/batch") return { ...matchNumbers(people, input.numbers as string[]), fetchedAt };

  const contact = all.find((item) => item.id === input.contactID);
  if (!contact) return null;
  if (operation === "contacts/link") return { id: contact.id, name: contact.name, phone: contact.phone };
  const chosen = contact.projects.find((item) => item.id === input.projectID);
  return { contact: chosen ? { ...contact, selectedProjectID: chosen.id } : contact, fetchedAt };
}

async function saveCall(call: PwiCallInput) {
  const inbound = call.direction === "INBOUND";
  const data = {
    direction: call.direction,
    phone_number: inbound ? call.fromPhone : call.toPhone,
    our_number: inbound ? call.toPhone : call.fromPhone,
    status: call.status,
    duration_seconds: call.durationSeconds,
    started_at: call.startedAt && new Date(call.startedAt),
    ended_at: call.endedAt && new Date(call.endedAt),
  };
  const row = await prisma.pwiPhoneCall.upsert({
    where: { provider_call_id: call.providerCallId },
    create: { provider_call_id: call.providerCallId, contact_id: call.contactId, ...data },
    // A repeat without a contact does not forget the one already saved.
    update: { ...data, ...(call.contactId ? { contact_id: call.contactId } : {}) },
    select: { call_id: true },
  });
  return row.call_id;
}

export type DoNotCallMark = "list" | "cold";

/** Which of these cards carry «Не звонить», and whether it was set there or on a cold-call company. */
export async function doNotCallMarks(cards: { id: string; phones: string[] }[]) {
  const { listed, cold } = await doNotCallNumbers(await workspacePayload());
  const marks: Record<string, DoNotCallMark> = {};
  for (const { id, phones } of cards) {
    if (phones.some((phone) => listed.has(phone))) marks[id] = "list";
    else if (phones.some((phone) => cold.has(phone))) marks[id] = "cold";
  }
  return marks;
}

/** The numbers of every client card, by client id. */
export async function clientPhones() {
  const { clients } = (await workspacePayload()) as { clients?: Record<string, unknown>[] };
  return new Map((clients ?? []).filter(Boolean).map((client) => [String(client.id), clientNumbers(client)]));
}

/** Marks numbers «Не звонить» or takes the mark off, and writes who did it to the activity log. */
export async function setDoNotCall(input: { phones: string[]; on: boolean; reason: string; actorId: string; entity: "client" | "lead"; entityId: string }) {
  await prisma.$transaction([
    input.on
      ? prisma.doNotCallNumber.createMany({ data: input.phones.map((phone) => ({ phone, reason: input.reason, created_by: input.actorId })), skipDuplicates: true })
      : prisma.doNotCallNumber.deleteMany({ where: { phone: { in: input.phones } } }),
    prisma.activityLog.create({
      data: {
        actor_user_id: input.actorId,
        entity_type: input.entity,
        // Clients of the working CRM have their own ids, not a UUID; those stay in the metadata.
        entity_id: input.entity === "lead" ? input.entityId : null,
        action_key: input.on ? "do_not_call.on" : "do_not_call.off",
        message: input.on ? "Отмечено «Не звонить»." : "Отметка «Не звонить» снята.",
        metadata: { card_id: input.entityId, phones: input.phones, ...(input.reason ? { reason: input.reason } : {}) },
      },
    }),
  ]);
}

/** Finished PWI Phone calls of one card: with its numbers, or put on this contact in PWI Phone. Newest first. */
export function pwiPhoneCalls(contactId: string, phones: string[]) {
  return prisma.pwiPhoneCall.findMany({ where: { OR: [{ contact_id: contactId }, { phone_number: { in: phones } }] }, orderBy: { created_at: "desc" }, take: 50 });
}
