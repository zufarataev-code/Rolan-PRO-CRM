import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";

import { buildQuickProject, clientHitById, INTAKE_SERVICES, intakeFieldErrors, QUICK_SOURCES } from "@/features/crm-shell/quick-project";
import { contactFieldRules, requiredFieldRules } from "@/features/crm-shell/contact-field-rules";
import { withQuickProject } from "@/features/crm-shell/quick-project-save";
import { prisma } from "@/lib/db";

import { phoneShapeProblem } from "./crm-project-edit";
import { findPerson, plainText, teamOf, type TaskScope } from "./crm-tasks";
import { readWorkspace } from "./legacy-workspace";
import { legacyProjectSummary } from "./legacy-read";

/**
 * A new project in the working CRM from the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-18: «создай проект… ты даёшь ему команду, он создаёт проект в CRM». The project is built by
 * the same code as the shell's short form (`buildQuickProject` + `withQuickProject`), with the same field
 * rules, into the same workspace record — not into a second store. It never changes an existing project,
 * a price or money, and never writes to the client.
 */

type Row = Record<string, unknown>;

const WORKSPACE_ID = "primary";
const MAX_ATTEMPTS = 4;
/** The same client at the same address within a day is the project already made, not a second one. */
const REPEAT_WINDOW_MS = 24 * 3600 * 1000;

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "");
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];

const SERVICE_WORDS: Array<[RegExp, string]> = [
  [/smart|pdlc|смарт|умн/i, "smart_film"],
  [/solar|sun|tint|солнц|тонир/i, "solar_film"],
  [/protect|safety|security|защит|антивандал/i, "protective_film"],
  [/decor|frost|декор|матов/i, "decorative_film"],
  [/privacy|mirror|приват|зеркал/i, "privacy_film"],
  [/general|общ/i, "general_works"],
];

/** A service of the short form by its id or by a word of it («смарт», «solar»). Empty when none is given. */
export function serviceIdFor(value: string) {
  const want = value.trim();
  if (!want) return { id: "", problem: "" };
  const byId = INTAKE_SERVICES.find((item) => item.id === want.toLowerCase());
  if (byId) return { id: byId.id, problem: "" };
  const byWord = SERVICE_WORDS.find(([pattern]) => pattern.test(want));
  if (byWord) return { id: byWord[1], problem: "" };
  return { id: "", problem: `Unknown service «${want}». Use one of: ${INTAKE_SERVICES.map((item) => item.id).join(", ")}.` };
}

export type ProjectPlan =
  | { ok: true; added: true; draft: ReturnType<typeof buildQuickProject>; responsible: { id: string; name: string } }
  | { ok: true; added: false; order: Row; responsible: { id: string; name: string } }
  | { ok: false; code: string; message: string; fields?: Record<string, string> };

/** The project to add, or why not. Pure: reads the workspace and returns the new records. */
export function planCrmProject(payload: Row, args: Row, input: { scope: TaskScope; source: string }, now = new Date()): ProjectPlan {
  const team = teamOf(payload);
  const wanted = text(args.responsible, 120);
  let responsible: { id: string; name: string } | null = null;
  if (wanted) {
    const found = findPerson(team, wanted);
    if (!found.person) return { ok: false, code: "invalid_payload", message: found.problem };
    responsible = { id: found.person.id, name: found.person.name };
  } else {
    const fallback = input.scope ? team.find((user) => input.scope?.includes(user.id)) : team.find((user) => user.role === "owner");
    if (fallback) responsible = { id: fallback.id, name: fallback.name };
  }
  if (!responsible) return { ok: false, code: "invalid_payload", message: "responsible is required: a CRM user id or name (see list_crm_team)." };
  if (input.scope && !input.scope.includes(responsible.id)) {
    return { ok: false, code: "forbidden", message: "This key creates projects only for its own manager." };
  }

  // An existing client keeps what its card already says unless the command names something else, the way
  // the shell form opens filled in for «Новый проект для этого клиента».
  // The card is found as the form finds it: by id, otherwise by the same phone, otherwise by the same email.
  const clientId = text(args.client_id, 80);
  const clients = rows(payload.clients);
  const digits = (value: unknown) => text(value, 40).replace(/\D/g, "");
  const phoneKey = digits(args.phone);
  const emailKey = text(args.email, 160).toLowerCase();
  const card = clientId
    ? clients.find((item) => text(item.id, 80) === clientId)
    : (phoneKey ? clients.find((item) => digits(item.phone) === phoneKey) : undefined) ?? (emailKey ? clients.find((item) => text(item.email, 160).toLowerCase() === emailKey) : undefined);
  if (clientId && !card) return { ok: false, code: "not_found", message: `No CRM client with id ${clientId} (see find_crm_clients).` };
  const known = card ? clientHitById([card], text(card.id, 80))[0] ?? null : null;
  const knownCompany = card ? text(card.companyName, 160) : "";
  const name = plainText(text(args.name, 160));
  const firstName = plainText(text(args.first_name, 80)) || name.split(/\s+/)[0] || known?.firstName || "";
  const lastName = plainText(text(args.last_name, 80)) || name.split(/\s+/).slice(1).join(" ") || known?.lastName || "";
  const companyName = plainText(text(args.company_name, 160)) || knownCompany;
  const askedType = text(args.account_type, 10).toLowerCase();
  const accountType = askedType === "b2b" || askedType === "b2c" ? askedType : companyName || known?.accountType === "b2b" ? "b2b" : "b2c";
  const askedRelationship = text(args.relationship, 20).toLowerCase();
  const relationship = askedRelationship === "regular" || askedRelationship === "one_time" ? askedRelationship : known?.relationship === "regular" ? "regular" : "one_time";
  const rawSource = text(args.source, 40).toLowerCase() || known?.source || "direct";
  const source = QUICK_SOURCES.some((item) => item.id === rawSource) ? rawSource : "";
  const typedPhone = text(args.phone, 40);
  const phoneShape = typedPhone ? phoneShapeProblem(typedPhone) : "";
  if (phoneShape) return { ok: false, code: "invalid_payload", message: phoneShape };
  const service = serviceIdFor(text(args.service, 60));
  if (service.problem) return { ok: false, code: "invalid_payload", message: service.problem };
  const fields = {
    clientId,
    firstName,
    lastName,
    phone: text(args.phone, 40) || known?.phone || "",
    email: text(args.email, 160) || known?.email || "",
    address: plainText(text(args.address, 300)),
    accountType,
    relationship,
    source,
    serviceId: service.id,
    companyName,
  };
  const fromTintwiz = args.from_tintwiz === true;
  const settings = payload.settings as Row | undefined;
  const errors = intakeFieldErrors({ ...fields, clientId: known?.id ?? fields.clientId, emailOptional: fromTintwiz, contactRules: contactFieldRules(settings?.contactFieldRules), stageRules: requiredFieldRules(settings).projectCreate });
  if (Object.keys(errors).length) {
    return { ok: false, code: "invalid_payload", message: `Check the fields: ${Object.entries(errors).map(([key, value]) => `${key}: ${value}`).join("; ")}.`, fields: errors };
  }

  const who = input.source === "claude" ? "Claude" : input.source === "chatgpt" ? "ChatGPT" : "ИИ-ассистент";
  let draft: ReturnType<typeof buildQuickProject>;
  try {
    draft = buildQuickProject(
      payload as Parameters<typeof buildQuickProject>[0],
      {
        clientId: fields.clientId,
        firstName,
        lastName,
        phone: fields.phone,
        email: fields.email,
        address: fields.address,
        source,
        serviceId: service.id,
        accountType,
        relationship,
        companyName,
        notes: plainText(text(args.notes, 2000)),
        siteType: accountType === "b2b" ? "COMMERCIAL" : "RESIDENTIAL",
        createdNote: fromTintwiz ? `Перенесён из TintWiz через шлюз CRM (${who})` : `Создан через шлюз CRM (${who})`,
        fromTintwiz,
      },
      { legacyUserId: responsible.id },
      now,
    );
  } catch (error) {
    return { ok: false, code: "invalid_payload", message: error instanceof Error ? error.message : "Check the fields." };
  }

  // Asked twice (a retry, a repeated command): the open project of the same client at the same address.
  const orderClientId = text(draft.order.clientId, 80);
  const address = text(draft.order.address, 300).toLowerCase();
  const same = rows(payload.orders).find(
    (order) =>
      text(order.clientId, 80) === orderClientId &&
      text(order.address, 300).toLowerCase() === address &&
      text(order.status, 40) === "new" &&
      now.getTime() - new Date(text(order.createdAt, 40)).getTime() < REPEAT_WINDOW_MS,
  );
  if (same) return { ok: true, added: false, order: same, responsible };

  draft.order = { ...draft.order, createdVia: `ai_gateway_${input.source}` };
  return { ok: true, added: true, draft, responsible };
}

export type CreateProjectResult =
  | { ok: true; added: boolean; project: ReturnType<typeof legacyProjectSummary>; responsible: string; company_form_path: string | null }
  | { ok: false; code: string; message: string };

export async function createCrmProject(args: Row, input: { actorUserId: string; scope: TaskScope; source: string }): Promise<CreateProjectResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await readWorkspace();
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };
    const payload = workspace.payload;
    const plan = planCrmProject(payload, args, input);
    if (!plan.ok) return { ok: false, code: plan.code, message: plan.message };
    const clientOf = (order: Row, extra: Row | null) =>
      extra && extra.id === order.clientId ? extra : rows(payload.clients).find((client) => client.id === order.clientId);
    if (!plan.added) {
      return { ok: true, added: false, project: legacyProjectSummary(plan.order, clientOf(plan.order, null), false), responsible: plan.responsible.name, company_form_path: null };
    }
    const { next, companyFormPath } = withQuickProject(payload as { clients?: Row[]; orders?: Row[] }, plan.draft, randomBytes(24).toString("hex"), new Date().toISOString());
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: next as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) {
      const client = plan.draft.updatedClient ?? plan.draft.client;
      return {
        ok: true,
        added: true,
        project: legacyProjectSummary(plan.draft.order, clientOf(plan.draft.order, client), false),
        responsible: plan.responsible.name,
        company_form_path: companyFormPath,
      };
    }
    // Someone saved in between: read again and plan again.
  }
  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}
