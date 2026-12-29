import { Prisma } from "@prisma/client";

import { joinAddress } from "@/features/crm-shell/address-suggest";
import { addressPartsFor } from "@/features/crm-shell/quick-project";
import { workOrdersAfterSave } from "@/features/work-orders/service";
import { prisma } from "@/lib/db";

import { findPerson, instantOf, plainText, teamOf, wallClock, type TaskScope } from "./crm-tasks";
import { readWorkspace } from "./legacy-workspace";
import { legacyProjectSummary } from "./legacy-read";

/**
 * Changes to an existing project from the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-18 (voice): «допиши правку проектов… дашь ключ GPT, чтобы он тоже мог вносить правки, вы должны
 * работать в единой связке». The same fields a manager changes in the project card — client details, address,
 * the consultation, measurement and installation times, the measurer, manager and installers, the notes — with
 * the card's own rules. It never deletes, never touches prices, money or payroll, never moves a project past the
 * measurement, and never writes to the client: the CRM's own windows send the client messages, this does not.
 * Every change is written to the project's history.
 */

type Row = Record<string, unknown>;

const WORKSPACE_ID = "primary";
const MAX_ATTEMPTS = 4;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PRE_PROPOSAL = ["new", "consultation_scheduled", "measurement_scheduled"];
const PLANNING = ["proposal_accepted", "installation_scheduled", "installation_accepted", "installation_en_route", "installation_in_progress"];
const SCHEDULED = ["installation_scheduled", "installation_accepted", "installation_en_route", "installation_in_progress"];
const CLOSED = ["installation_done", "act_signed", "payment_received", "completed", "review_received"];
/** The only statuses this tool moves a project to: the steps before the measurement and the measurement booked. */
const STATUS_TARGETS = ["new", "consultation_scheduled", "measurement_scheduled"];

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "");
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
const digits = (value: unknown) => text(value, 40).replace(/\D/g, "");
/**
 * A phone is digits and the usual marks (+ ( ) - . spaces) with an optional extension. Anything else is refused,
 * not cleaned: the legacy CRM prints the phone into its pages, so markup in it would run there.
 */
export const PHONE_SHAPE = /^\+?[\d\s().-]+(?:\s*(?:ext\.?|x)\s*\d{1,6})?$/i;
export const phoneShapeProblem = (value: string) =>
  PHONE_SHAPE.test(value) ? "" : "phone: use digits and + ( ) - . only, e.g. (626) 555-0101.";
const firstDate = (plans: Row[]) => plans.map((plan) => text(plan.installationAt, 40)).filter(Boolean).sort()[0] || "";
/** Fields a client may not have: an empty value or «none» clears them (owner, 2026-12-18: «no» is not her last name). */
const CLEARABLE = ["last_name", "company_name", "email", "notes"];
const CLEAR_WORDS = ["", "none", "-", "—", "нет"];
const clears = (args: Row, key: string) => CLEARABLE.includes(key) && typeof args[key] === "string" && CLEAR_WORDS.includes(String(args[key]).trim().toLowerCase());
const has = (args: Row, key: string) =>
  args[key] !== undefined && args[key] !== null && (clears(args, key) || !(typeof args[key] === "string" && !String(args[key]).trim()));

/** `2026-12-18 09:00` in Los Angeles, or an ISO time with its offset. */
function readTime(value: unknown, field: string): { at: string; problem: string } {
  const raw = text(value, 40).replace(" ", "T");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) return { at: "", problem: `${field}: give a date and time, e.g. 2026-12-18 09:00 (Los Angeles time).` };
  const ms = instantOf(raw);
  if (Number.isNaN(ms)) return { at: "", problem: `${field}: «${text(value, 40)}» is not a date and time.` };
  return { at: new Date(ms).toISOString(), problem: "" };
}

const laText = (iso: string) => (iso ? wallClock(new Date(iso)).slice(0, 16).replace("T", " ") : "—");
const sameDayLa = (a: string, b: string) => wallClock(new Date(a)).slice(0, 10) === wallClock(new Date(b)).slice(0, 10);

function listOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item, 120)).filter(Boolean);
  return text(value, 600).split(/[,;]/).map((item) => item.trim()).filter(Boolean);
}

export type ProjectChange = { field: string; from: string; to: string };

export type EditPlan =
  | { ok: true; changed: false; order: Row; client: Row | undefined; changes: [] }
  | { ok: true; changed: true; payload: Row; order: Row; client: Row | undefined; changes: ProjectChange[] }
  | { ok: false; code: string; message: string };

const FIELD_LABELS: Record<string, string> = {
  first_name: "имя", last_name: "фамилия", company_name: "компания", phone: "телефон", email: "email", notes: "заметки", note_append: "заметка",
};

const EDIT_FIELDS = [
  "first_name", "last_name", "company_name", "phone", "email", "address",
  "consultation_at", "measurement_at", "measurement_until", "installation_at",
  "measurer", "manager", "installers", "status", "notes", "note_append",
];

/** The project with these changes, or why not. Pure: reads the workspace and returns the new one. */
export function planCrmProjectEdit(payload: Row, args: Row, input: { scope: TaskScope; source: string }, now = new Date()): EditPlan {
  const wanted = text(args.project, 80);
  if (!wanted) return { ok: false, code: "invalid_payload", message: "project is required: the project id or its number R-… (see find_crm_projects)." };
  const same = (order: Row) => text(order.id, 80) === wanted || text(order.number, 40).toLowerCase() === wanted.toLowerCase();
  const orders = rows(payload.orders);
  const found = orders.find(same);
  if (!found) {
    if (rows(payload.archivedOrders).some(same)) return { ok: false, code: "forbidden", message: `Project ${wanted} is in the archive; it is changed only in the CRM.` };
    return { ok: false, code: "not_found", message: `No CRM project ${wanted} (see find_crm_projects).` };
  }
  const asked = EDIT_FIELDS.filter((key) => has(args, key));
  if (!asked.length) return { ok: false, code: "invalid_payload", message: `Nothing to change. Give at least one of: ${EDIT_FIELDS.join(", ")}.` };

  const status = text(found.status, 40);
  if (input.scope && !input.scope.includes(text(found.managerId, 80))) {
    return { ok: false, code: "forbidden", message: "This key changes only its own manager's projects." };
  }
  if (found.quickEntryDraft === true && found.quickProjectImportedCompleted !== true) {
    return { ok: false, code: "forbidden", message: "This is a draft of an old project being entered after the fact; finish it in the CRM." };
  }
  const closed = CLOSED.includes(status);
  const cardOnly = ["first_name", "last_name", "company_name", "phone", "email", "notes", "note_append"];
  if (closed && (input.scope || asked.some((key) => !cardOnly.includes(key)))) {
    return { ok: false, code: "forbidden", message: `Project ${text(found.number, 40)} is closed (${status}); its dates and people are changed only in the CRM, with the owner's approval.` };
  }

  const team = teamOf(payload);
  const byRole = (roles: string[]) => team.filter((user) => roles.includes(user.role));
  const order: Row = structuredClone(found);
  const clients = rows(payload.clients);
  const clientIndex = clients.findIndex((item) => text(item.id, 80) === text(order.clientId, 80));
  const client: Row | undefined = clientIndex >= 0 ? structuredClone(clients[clientIndex]) : undefined;
  const changes: ProjectChange[] = [];
  const note = (field: string, from: unknown, to: unknown) => changes.push({ field, from: text(from, 300) || "—", to: text(to, 300) || "—" });
  const nameOf = (id: unknown) => team.find((user) => user.id === text(id, 80))?.name || text(id, 80) || "—";
  const nowIso = now.toISOString();
  const by = input.scope?.[0] || team.find((user) => user.role === "owner")?.id || "";
  const timeline = rows(order.timeline);
  const who = input.source === "claude" ? "Claude" : input.source === "chatgpt" ? "ChatGPT" : "ИИ-ассистент";
  const via = `через шлюз CRM (${who}), клиенту ничего не отправлено`;
  const history = (key: string, line: string) => timeline.push({ at: nowIso, key, by, note: `${line} — ${via}` });

  // ---- The client's card ----
  const cardFields = ["first_name", "last_name", "company_name", "phone", "email"].filter((key) => has(args, key));
  if (cardFields.length) {
    if (!client) return { ok: false, code: "not_found", message: "The project has no client card to change." };
    if (has(args, "phone")) {
      const phone = text(args.phone, 40);
      const shape = phoneShapeProblem(phone);
      if (shape) return { ok: false, code: "invalid_payload", message: shape };
      if (digits(phone).length < 10) return { ok: false, code: "invalid_payload", message: "phone: give at least 10 digits." };
      const other = clients.find((item) => text(item.id, 80) !== text(client.id, 80) && digits(item.phone) === digits(phone));
      if (other) return { ok: false, code: "conflict", message: `phone ${phone} already belongs to another client (${text(other.name, 120)}); change it in the CRM.` };
      if (digits(client.phone) !== digits(phone)) {
        if (digits(client.whatsappPhone) === digits(client.phone)) client.whatsappPhone = phone;
        note("phone", client.phone, phone);
        client.phone = phone;
      }
    }
    if (clears(args, "email")) {
      if (text(client.email, 160)) {
        note("email", client.email, "");
        client.email = "";
      }
    } else if (has(args, "email")) {
      const email = text(args.email, 160).toLowerCase();
      if (!EMAIL.test(email)) return { ok: false, code: "invalid_payload", message: "email: check the address." };
      const other = clients.find((item) => text(item.id, 80) !== text(client.id, 80) && text(item.email, 160).toLowerCase() === email);
      if (other) return { ok: false, code: "conflict", message: `email ${email} already belongs to another client (${text(other.name, 120)}); change it in the CRM.` };
      if (text(client.email, 160).toLowerCase() !== email) {
        note("email", client.email, email);
        client.email = email;
      }
    }
    const firstName = has(args, "first_name") ? plainText(text(args.first_name, 80)) : text(client.firstName, 80);
    const lastName = clears(args, "last_name") ? "" : has(args, "last_name") ? plainText(text(args.last_name, 80)) : text(client.lastName, 80);
    const companyName = clears(args, "company_name") ? "" : has(args, "company_name") ? plainText(text(args.company_name, 160)) : text(client.companyName, 160);
    if (firstName !== text(client.firstName, 80)) { note("first_name", client.firstName, firstName); client.firstName = firstName; }
    if (lastName !== text(client.lastName, 80)) { note("last_name", client.lastName, lastName); client.lastName = lastName; }
    if (companyName !== text(client.companyName, 160)) { note("company_name", client.companyName, companyName); client.companyName = companyName; }
    const person = [firstName, lastName].filter(Boolean).join(" ");
    const name = text(client.accountType, 10) === "b2b" && companyName ? companyName : person || text(client.name, 160);
    if (name && name !== text(client.name, 160)) client.name = name;
  }

  // ---- The address ----
  if (has(args, "address")) {
    const line = plainText(text(args.address, 300));
    const parts = addressPartsFor(line);
    const address = joinAddress(parts) || line;
    if (address.length < 3) return { ok: false, code: "invalid_payload", message: "address: give the street, city, state and ZIP." };
    if (address.toLowerCase() !== text(order.address, 300).toLowerCase()) {
      const book = client && Array.isArray(client.addresses) ? [...rows(client.addresses)] : [];
      let record = book.find((item) => text(item.address, 300).toLowerCase() === address.toLowerCase());
      if (!record) {
        record = {
          id: `addr_${now.getTime().toString(36)}`, label: "Объект", street: parts.street || address, unit: parts.unit, city: parts.city,
          state: parts.state, zip: parts.zip, address, contactName: "", contactPhone: "", notes: "", isPrimary: book.length === 0, createdAt: nowIso,
        };
        if (client) { book.push(record); client.addresses = book; }
      }
      note("address", order.address, address);
      order.addressId = text(record.id, 80);
      order.addressLabel = text(record.label, 80) || "Объект";
      order.address = address;
      order.addressStreet = text(record.street, 200) || parts.street || address;
      order.addressUnit = text(record.unit, 40);
      order.addressCity = text(record.city, 80);
      order.addressState = text(record.state, 20);
      order.addressZip = text(record.zip, 20);
      history("ai_gateway_edit", `Адрес объекта: ${address}`);
    }
  }

  // ---- People ----
  if (has(args, "manager")) {
    const pick = findPerson(byRole(["manager", "owner"]), text(args.manager, 120));
    if (!pick.person) return { ok: false, code: "invalid_payload", message: `manager: ${pick.problem}` };
    if (input.scope && !input.scope.includes(pick.person.id)) return { ok: false, code: "forbidden", message: "This key cannot hand a project to another manager." };
    if (pick.person.id !== text(order.managerId, 80)) {
      note("manager", nameOf(order.managerId), pick.person.name);
      order.managerId = pick.person.id;
      history("ai_gateway_edit", `Менеджер проекта: ${pick.person.name}`);
    }
  }
  let measurerId = text(order.measurerId, 80);
  if (has(args, "measurer")) {
    const pick = findPerson(byRole(["measurer"]), text(args.measurer, 120));
    if (!pick.person) return { ok: false, code: "invalid_payload", message: `measurer: ${pick.problem}` };
    measurerId = pick.person.id;
  }

  // ---- Consultation ----
  if (has(args, "consultation_at")) {
    if (!PRE_PROPOSAL.includes(status)) return { ok: false, code: "forbidden", message: `consultation_at: project is past the measurement (${status}); the consultation is not moved now.` };
    const time = readTime(args.consultation_at, "consultation_at");
    if (time.problem) return { ok: false, code: "invalid_payload", message: time.problem };
    if (time.at !== text(order.consultationAt, 40)) {
      note("consultation_at", laText(text(order.consultationAt, 40)), laText(time.at));
      order.consultationAt = time.at;
      if (status === "new") { order.status = "consultation_scheduled"; timeline.push({ at: nowIso, key: "consultation_scheduled", by }); }
      else history("ai_gateway_edit", `Консультация: ${laText(time.at)} (Лос-Анджелес)`);
    }
  }

  // ---- Measurement: the card's «Назначить замер» ----
  const measurementAsked = has(args, "measurement_at") || has(args, "measurement_until") || (has(args, "measurer") && Boolean(text(order.measurementAt, 40)));
  if (measurementAsked) {
    if (!PRE_PROPOSAL.includes(text(order.status, 40)) && text(order.status, 40) !== "measurement_done") {
      return { ok: false, code: "forbidden", message: `The measurement of a project at «${status}» is not moved through the gateway.` };
    }
    const before = text(order.measurementAt, 40);
    let at = before;
    if (has(args, "measurement_at")) {
      const time = readTime(args.measurement_at, "measurement_at");
      if (time.problem) return { ok: false, code: "invalid_payload", message: time.problem };
      at = time.at;
    }
    if (!at) return { ok: false, code: "invalid_payload", message: "measurement_at is required to book the measurement." };
    if (status === "measurement_done" && (at !== before || measurerId !== text(order.measurerId, 80) || has(args, "measurement_until"))) {
      return { ok: false, code: "forbidden", message: "The measurement is already done; its time and measurer are history and pay, and are not changed." };
    }
    if (!text(order.address, 300)) return { ok: false, code: "invalid_payload", message: "The project has no address: without it the measurement is not booked. Give address too." };
    // Owner, 2026-12-28: «по умолчанию, если назначаешь замер, он должен приходить ко мне». While the team has one
    // measurer, a visit booked without a name is theirs; with several the caller names the person.
    const measurers = byRole(["measurer"]);
    if (!measurerId && measurers.length === 1) measurerId = measurers[0].id;
    if (!measurerId || !team.some((user) => user.id === measurerId && user.role === "measurer")) {
      return { ok: false, code: "invalid_payload", message: "measurer is required: a CRM user with the role measurer (see list_crm_team)." };
    }
    // The arrival window: kept the same length when only the start moves, as the card does.
    const oldEnd = text(order.measurementWindowEndAt, 40);
    let end = oldEnd && before && at !== before ? new Date(Date.parse(at) + (Date.parse(oldEnd) - Date.parse(before))).toISOString() : oldEnd;
    if (has(args, "measurement_until")) {
      const until = text(args.measurement_until, 40);
      if (/^(none|no|нет|-)$/i.test(until)) end = "";
      else {
        const raw = /^\d{1,2}:\d{2}$/.test(until) ? `${wallClock(new Date(at)).slice(0, 10)} ${until}` : until;
        const time = readTime(raw, "measurement_until");
        if (time.problem) return { ok: false, code: "invalid_payload", message: time.problem };
        end = time.at;
      }
    }
    if (end && (Date.parse(end) <= Date.parse(at) || !sameDayLa(at, end))) {
      return { ok: false, code: "invalid_payload", message: "measurement_until must be later the same day as measurement_at." };
    }
    const measurerChanged = measurerId !== text(order.measurerId, 80);
    const timeChanged = at !== before || end !== oldEnd;
    if (measurerChanged || timeChanged) {
      if (measurerChanged) note("measurer", nameOf(order.measurerId), nameOf(measurerId));
      if (at !== before) note("measurement_at", laText(before), laText(at));
      if (end !== oldEnd) note("measurement_until", laText(oldEnd), laText(end));
      order.measurerId = measurerId;
      delete order.measurementAcceptedAt;
      const visit = order.measureVisit && typeof order.measureVisit === "object" ? { ...(order.measureVisit as Row) } : null;
      if (visit && at !== before) { delete visit.enRouteAt; delete visit.enRouteBy; order.measureVisit = visit; }
      order.measurementAt = at;
      if (end) order.measurementWindowEndAt = end;
      else delete order.measurementWindowEndAt;
      const when = `${laText(at)}${end ? `–${laText(end).slice(11)}` : ""}`;
      if (["new", "consultation_scheduled"].includes(text(order.status, 40))) {
        order.status = "measurement_scheduled";
        timeline.push({ at: nowIso, key: "measurement_scheduled", by });
      }
      history("measurement_booked", `Назначен выезд замерщика: ${nameOf(measurerId)}, ${when} (Лос-Анджелес)`);
    }
  } else if (has(args, "measurer") && measurerId !== text(order.measurerId, 80)) {
    // No measurement yet: the measurer chosen for the visit to come (the consultation window keeps one too).
    if (!PRE_PROPOSAL.includes(status)) return { ok: false, code: "forbidden", message: `measurer: project is past the measurement (${status}).` };
    note("measurer", nameOf(order.measurerId), nameOf(measurerId));
    order.measurerId = measurerId;
    history("ai_gateway_edit", `Замерщик: ${nameOf(measurerId)}`);
  }

  // ---- Installation: every planned service moves together, as on the card ----
  if (has(args, "installation_at") || has(args, "installers")) {
    if (!PLANNING.includes(status)) {
      return { ok: false, code: "forbidden", message: `Installation is planned after the proposal is accepted; project is at «${status}».` };
    }
    const progress = (order.serviceProgress && typeof order.serviceProgress === "object" ? order.serviceProgress : {}) as Record<string, Row>;
    if (Object.values(progress).some((item) => text(item?.status, 20) === "done")) {
      return { ok: false, code: "forbidden", message: "A service of this project is already done; its date and crew are history and pay. Change the installation in the CRM." };
    }
    let crew: string[] | null = null;
    if (has(args, "installers")) {
      crew = [];
      for (const wantedName of listOf(args.installers)) {
        const pick = findPerson(byRole(["installer"]), wantedName);
        if (!pick.person) return { ok: false, code: "invalid_payload", message: `installers: ${pick.problem}` };
        if (!crew.includes(pick.person.id)) crew.push(pick.person.id);
      }
      if (!crew.length) return { ok: false, code: "invalid_payload", message: "installers: name at least one installer." };
    }
    let at = "";
    if (has(args, "installation_at")) {
      const time = readTime(args.installation_at, "installation_at");
      if (time.problem) return { ok: false, code: "invalid_payload", message: time.problem };
      at = time.at;
    }
    const lines = rows(order.extraServices).filter((line) => line.quickProjectLine === true);
    const plans = rows(order.serviceSchedules).map((item) => ({ ...item }));
    // Before and after are read from the service plans when there are any: a draft plan of an accepted proposal
    // does not touch the project's own date until «Подтвердить монтаж», yet a moved draft is still a change.
    const beforeAt = plans.length ? firstDate(plans) || text(order.installationAt, 40) : text(order.installationAt, 40);
    const beforeCrew = Array.isArray(order.installerIds) ? (order.installerIds as unknown[]).map((id) => text(id, 80)).filter(Boolean) : [];
    if (plans.length) {
      const dated = plans.filter((plan) => text(plan.installationAt, 40));
      const first = firstDate(dated);
      const shift = at && first ? Date.parse(at) - Date.parse(first) : 0;
      if (at && !first && plans.length > 1) {
        return { ok: false, code: "invalid_payload", message: "The services of this project have no dates yet; plan each service in the CRM card." };
      }
      for (const plan of plans) {
        const start = text(plan.installationAt, 40);
        // A service with no date yet stays unplanned when the others move: planning it is its own decision
        // (ensureProjectServicesPlanned in the card). Only a project's single undated service takes the date.
        if (at && (start || !first)) {
          const next = start ? new Date(Date.parse(start) + shift).toISOString() : at;
          const endsAt = text(plan.endsAt, 40);
          if (endsAt && start) plan.endsAt = new Date(Date.parse(endsAt) + (Date.parse(next) - Date.parse(start))).toISOString();
          plan.installationAt = next;
        }
        if (crew) plan.installerIds = [...crew];
      }
      order.serviceSchedules = plans;
      if (SCHEDULED.includes(status)) {
        order.installerIds = [...new Set(plans.flatMap((plan) => (Array.isArray(plan.installerIds) ? plan.installerIds.map((id) => text(id, 80)) : [])))];
        const dates = plans.map((plan) => text(plan.installationAt, 40)).filter(Boolean).sort();
        if (dates[0]) order.installationAt = dates[0];
        for (const line of lines) {
          const plan = plans.find((item) => item.id === `line:${text(line.id, 80)}`);
          if (!plan) continue;
          line.installerIds = Array.isArray(plan.installerIds) ? [...plan.installerIds] : [];
          const startDay = text(plan.installationAt, 40) ? wallClock(new Date(text(plan.installationAt, 40))).slice(0, 10) : "";
          line.startDate = startDay;
          line.endDate = text(plan.endsAt, 40) ? wallClock(new Date(text(plan.endsAt, 40))).slice(0, 10) : startDay;
        }
      }
    } else {
      if (lines.some((line) => text(line.startDate, 20) || (Array.isArray(line.installerIds) && line.installerIds.length))) {
        return { ok: false, code: "invalid_payload", message: "The services of this project carry their own dates and crews; change them in the CRM card." };
      }
      if (at) order.installationAt = at;
      if (crew) order.installerIds = [...crew];
    }
    const afterAt = plans.length ? firstDate(plans) || text(order.installationAt, 40) : text(order.installationAt, 40);
    const names = (ids: string[]) => ids.map(nameOf).join(", ") || "—";
    if (at && afterAt !== beforeAt) note("installation_at", laText(beforeAt), laText(afterAt || at));
    if (crew) note("installers", names(beforeCrew), names(crew));
    const parts = [at ? `дата ${laText(afterAt || at)} (Лос-Анджелес)` : "", crew ? `бригада: ${names(crew)}` : ""].filter(Boolean).join(", ");
    history("ai_gateway_edit", `Монтаж: ${parts}${SCHEDULED.includes(status) ? "" : " — черновик плана, клиент и бригада увидят его после «Подтвердить монтаж»"}`);
  }

  // ---- Status: only the steps before the measurement ----
  if (has(args, "status")) {
    const target = text(args.status, 40);
    if (!STATUS_TARGETS.includes(target)) {
      return { ok: false, code: "invalid_payload", message: `status: the gateway moves a project only to ${STATUS_TARGETS.join(", ")}; later steps are made in the CRM.` };
    }
    const current = text(order.status, 40);
    if (!PRE_PROPOSAL.includes(current)) return { ok: false, code: "forbidden", message: `status: project is at «${current}»; it is not moved back through the gateway.` };
    if (target === "consultation_scheduled" && !text(order.consultationAt, 40)) return { ok: false, code: "invalid_payload", message: "status consultation_scheduled needs consultation_at." };
    if (target === "measurement_scheduled" && !text(order.measurementAt, 40)) return { ok: false, code: "invalid_payload", message: "status measurement_scheduled needs measurement_at and measurer." };
    if (target !== current) {
      note("status", current, target);
      order.status = target;
      timeline.push({ at: nowIso, key: target, by });
    }
  }

  // ---- Notes ----
  if (has(args, "notes")) {
    const notes = clears(args, "notes") ? "" : plainText(text(args.notes, 4000));
    if (notes !== text(order.notes, 4000)) { note("notes", order.notes, notes); order.notes = notes; }
  }
  if (has(args, "note_append")) {
    const add = plainText(text(args.note_append, 2000));
    const stamp = `${laText(nowIso)}: ${add}`;
    order.notes = [text(order.notes, 4000), stamp].filter(Boolean).join("\n");
    note("note_append", "", add);
  }

  if (!changes.length) return { ok: true, changed: false, order: found, client: clientIndex >= 0 ? clients[clientIndex] : undefined, changes: [] };

  const quiet = changes.filter((item) => ["first_name", "last_name", "company_name", "phone", "email", "notes", "note_append"].includes(item.field));
  if (quiet.length) history("ai_gateway_edit", `Изменено: ${quiet.map((item) => FIELD_LABELS[item.field] ?? item.field).join(", ")}`);
  order.timeline = timeline;
  order.updatedAt = nowIso;
  // The client's card is stamped only when it really changed (name, phone, email, its address book).
  const clientChanged = Boolean(client) && JSON.stringify(client) !== JSON.stringify(clients[clientIndex]);
  if (client && clientChanged) client.updatedAt = nowIso;

  const nextOrders = orders.map((item) => (item === found ? order : item));
  const nextClients = client && clientChanged ? clients.map((item, index) => (index === clientIndex ? client : item)) : clients;
  return { ok: true, changed: true, payload: { ...payload, orders: nextOrders, clients: nextClients }, order, client, changes };
}

export type EditProjectResult =
  | { ok: true; changed: boolean; changes: ProjectChange[]; project: ReturnType<typeof legacyProjectSummary> }
  | { ok: false; code: string; message: string };

export async function updateCrmProject(args: Row, input: { actorUserId: string; scope: TaskScope; source: string }): Promise<EditProjectResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await readWorkspace();
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };
    const plan = planCrmProjectEdit(workspace.payload, args, input);
    if (!plan.ok) return plan;
    if (!plan.changed) return { ok: true, changed: false, changes: [], project: legacyProjectSummary(plan.order, plan.client, false) };
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: plan.payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) {
      workOrdersAfterSave(workspace.payload, plan.payload);
      return { ok: true, changed: true, changes: plan.changes, project: legacyProjectSummary(plan.order, plan.client, false) };
    }
    // Someone saved in between: read again and plan again.
  }
  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}
