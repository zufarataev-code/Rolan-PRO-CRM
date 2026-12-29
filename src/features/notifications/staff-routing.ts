/**
 * Who on the staff gets a CRM notice, by role, cabinet and the owner's checkboxes.
 * Defaults live here; saved rules and the per-user «Получать уведомления о новых лидах»
 * checkbox override them. Pure, so every role is covered by tests.
 */

export const STAFF_CABINETS = ["owner", "manager", "measurer", "installer"] as const;
export type StaffCabinet = (typeof STAFF_CABINETS)[number];

export type LeadNoticeRules = {
  owner: boolean;
  manager: boolean;
  measurer: boolean;
  installer: boolean;
};

export const DEFAULT_LEAD_NOTICE_RULES: LeadNoticeRules = {
  owner: true,
  manager: true,
  measurer: false,
  installer: false,
};

export type StaffNoticePerson = {
  userId: string;
  roles: readonly string[];
  /** Null = use the role default / settings rule. */
  notifyNewLeads?: boolean | null;
  activeCabinet?: string | null;
};

export type StaffNoticeKind = "lead" | "measure" | "install" | "office";

const LEAD_TYPE = /^(lead\.|messenger\.client_message$)/;
const LEAD_TITLE =
  /новый лид|новых лид|ответ клиента|клиент написал|консультация .+:|перезвонить:|пора перезвонить|whatsapp:|новое sms|новое сообщение (whatsapp|messenger)|sms новому лиду/i;
const MEASURE_TITLE = /замер|консультац|выезд|на объекте|не прибыл|не выехал/i;
const INSTALL_TITLE = /монтаж|наряд|смен|бригад|работа назнач|назначена работа/i;

export function isStaffCabinet(value: unknown): value is StaffCabinet {
  return typeof value === "string" && (STAFF_CABINETS as readonly string[]).includes(value);
}

export function normalizeLeadNoticeRules(value: unknown): LeadNoticeRules {
  const row = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const flag = (key: keyof LeadNoticeRules) => (typeof row[key] === "boolean" ? (row[key] as boolean) : DEFAULT_LEAD_NOTICE_RULES[key]);
  return { owner: flag("owner"), manager: flag("manager"), measurer: flag("measurer"), installer: flag("installer") };
}

export function officeRoles(roles: readonly string[]) {
  return roles.includes("OWNER") || roles.includes("MANAGER");
}

export function fieldOnlyRoles(roles: readonly string[]) {
  return !officeRoles(roles) && (roles.includes("CONSULTANT") || roles.includes("INSTALLER"));
}

/** Cabinet used for routing: the one last opened, else the field role when the person has no office role. */
export function cabinetForRouting(person: Pick<StaffNoticePerson, "roles" | "activeCabinet">): StaffCabinet | null {
  if (isStaffCabinet(person.activeCabinet)) return person.activeCabinet;
  if (person.roles.includes("OWNER")) return "owner";
  if (person.roles.includes("MANAGER")) return "manager";
  if (person.roles.includes("CONSULTANT")) return "measurer";
  if (person.roles.includes("INSTALLER")) return "installer";
  return null;
}

export function fieldCabinetOpen(person: Pick<StaffNoticePerson, "roles" | "activeCabinet">) {
  const cabinet = cabinetForRouting(person);
  return cabinet === "measurer" || cabinet === "installer";
}

export function roleLeadNoticeDefault(roles: readonly string[], rules: LeadNoticeRules = DEFAULT_LEAD_NOTICE_RULES) {
  if (roles.includes("OWNER")) return rules.owner;
  if (roles.includes("MANAGER")) return rules.manager;
  if (roles.includes("CONSULTANT")) return rules.measurer;
  if (roles.includes("INSTALLER")) return rules.installer;
  return false;
}

/** The checkbox value shown in Settings: saved choice, else the role rule. */
export function notifyNewLeadsChecked(person: StaffNoticePerson, rules: LeadNoticeRules = DEFAULT_LEAD_NOTICE_RULES) {
  if (typeof person.notifyNewLeads === "boolean") return person.notifyNewLeads;
  return roleLeadNoticeDefault(person.roles, rules);
}

/**
 * New leads, lead replies and cadence events.
 * Field roles stay off unless the owner turned the checkbox on.
 * A person with an office role who opened a field cabinet does not get lead
 * notices unless that checkbox is on.
 */
export function canReceiveLeadNotice(person: StaffNoticePerson, rules: LeadNoticeRules = DEFAULT_LEAD_NOTICE_RULES) {
  const checked = notifyNewLeadsChecked(person, rules);
  if (!checked) return false;
  // Field-only staff stay off unless the owner turned the checkbox on.
  if (fieldOnlyRoles(person.roles)) return person.notifyNewLeads === true;
  // Office staff in a field cabinet: the cabinet wins unless the checkbox is on
  // AND they are not currently in that field cabinet. The open cabinet is the
  // context that must not ring for new leads.
  if (fieldCabinetOpen(person) && officeRoles(person.roles)) return false;
  return true;
}

export function leadNoticeUserIds(people: readonly StaffNoticePerson[], rules?: LeadNoticeRules) {
  return people.filter((person) => canReceiveLeadNotice(person, rules)).map((person) => person.userId);
}

export function noticeKindOf(input: { typeKey?: string | null; title?: string | null; kind?: string | null }): StaffNoticeKind {
  const typeKey = String(input.typeKey ?? "");
  const title = String(input.title ?? "");
  const kind = String(input.kind ?? "");
  if (kind === "new_lead" || kind === "client_message" || kind === "callback_due" || LEAD_TYPE.test(typeKey) || LEAD_TITLE.test(title)) {
    return "lead";
  }
  if (kind === "assigned_measure" || kind === "measure_reminder" || kind === "measure_missed" || kind === "measurement_done" || MEASURE_TITLE.test(title)) {
    return "measure";
  }
  if (kind === "assigned_install" || INSTALL_TITLE.test(title)) return "install";
  return "office";
}

/** Whether this person may see or be sent this notice, given their current cabinet. */
export function canReceiveNotice(
  person: StaffNoticePerson,
  notice: { typeKey?: string | null; title?: string | null; kind?: string | null },
  rules?: LeadNoticeRules,
) {
  const kind = noticeKindOf(notice);
  if (kind === "lead") return canReceiveLeadNotice(person, rules);
  const cabinet = cabinetForRouting(person);
  if (cabinet === "measurer") return kind !== "install";
  if (cabinet === "installer") return kind !== "measure";
  return true;
}

export function filterNoticeRecipients(
  people: readonly StaffNoticePerson[],
  notice: { typeKey?: string | null; title?: string | null; kind?: string | null },
  rules?: LeadNoticeRules,
) {
  return people.filter((person) => canReceiveNotice(person, notice, rules)).map((person) => person.userId);
}

/** Bell / payload filter: a field cabinet never lists new-lead or unrelated lead events. */
export function noticeVisibleInCabinet(
  notice: { title?: string | null; body?: string | null; kind?: string | null; typeKey?: string | null; type_key?: string | null },
  cabinet: StaffCabinet | null,
  notifyNewLeads: boolean,
) {
  const kind = noticeKindOf({ title: `${notice.title ?? ""} ${notice.body ?? ""}`, kind: notice.kind, typeKey: notice.typeKey ?? notice.type_key });
  if (kind !== "lead") return true;
  if (cabinet === "measurer" || cabinet === "installer") return notifyNewLeads;
  return notifyNewLeads;
}
