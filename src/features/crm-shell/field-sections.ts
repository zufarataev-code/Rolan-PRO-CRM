/**
 * The cabinet of a field employee: every section the installer and the measurer have, one list for each.
 *
 * Owner, 2026-12-28: «опять у монтажников два каких-то кабинета… удали старую, не делай задвоения, у нас есть
 * ядро, мы меняем в нём»; and of the measurer: «я жму календарь, у меня открывается наш старый кабинет… это
 * нормальный вид». The menu of /crm, the addresses the frame opens, the old addresses that lead here and the rights
 * to open a page are all read from these lists. A section added anywhere else is not a section.
 *
 * No imports: the middleware, the server and the page of the working CRM read this file too.
 */
export type FieldRole = "installer" | "measurer";

export type FieldSection = {
  key: string;
  title: string;
  group: "Работа" | "Деньги" | "Моё";
  /** Its address. */
  href: string;
  /** The screen of the working CRM drawn in the one frame of /crm; null when /crm draws it itself. */
  hash: string | null;
  /** state.view of that screen, so a button inside the frame moves the address of the page too. */
  view: string | null;
  /** The colour icon in /brand/menu. */
  image: string;
  /** Its short name under the icon of the phone's bottom row; a section without one is only in «Меню». */
  dock?: string;
  /** Reached from another screen (the bell, the mascot), so it is not an item of the menu. */
  offMenu?: boolean;
};

const inFrame = (key: string, title: string, group: FieldSection["group"], image: string, more: Partial<FieldSection> = {}): FieldSection => {
  const view = more.view ?? key;
  return { key, title, group, image, href: `/crm/section/${key}`, hash: `#/${view}`, ...more, view };
};

const today: FieldSection = { key: "today", title: "Сегодня", group: "Работа", href: "/crm", hash: "#/dashboard", view: "dashboard", image: "home", dock: "Сегодня" };
const calendar: FieldSection = { key: "calendar", title: "Календарь", group: "Работа", href: "/crm/calendar", hash: null, view: "calendar", image: "calendar", dock: "Календарь" };
const notifications = inFrame("notifications", "Уведомления", "Моё", "mail", { offMenu: true });

export const FIELD_SECTIONS: Readonly<Record<FieldRole, readonly FieldSection[]>> = {
  installer: [
    today,
    calendar,
    inFrame("jobs", "Мои работы", "Работа", "installers", { view: "installations", dock: "Работы" }),
    inFrame("tasks", "Мои задачи", "Работа", "tasks"),
    inFrame("payroll", "Зарплата", "Деньги", "payroll", { dock: "Зарплата" }),
    inFrame("analytics", "Аналитика", "Деньги", "reports"),
    inFrame("documents", "Документы и налоги", "Деньги", "proposals"),
    inFrame("academy", "Академия", "Моё", "academy"),
    inFrame("gena", "Гена", "Моё", "clients"),
    inFrame("profile", "Профиль", "Моё", "team", { view: "installerProfile", hash: "#/profile" }),
    notifications,
  ],
  // Owner, 2026-12-20: «Календарь, Статистика, Зарплата, Задачи», all under the thumb. His measures are «Сегодня».
  measurer: [
    today,
    calendar,
    inFrame("tasks", "Мои задачи", "Работа", "tasks", { dock: "Задачи" }),
    inFrame("analytics", "Статистика", "Деньги", "reports", { dock: "Статистика" }),
    inFrame("payroll", "Зарплата", "Деньги", "payroll", { dock: "Зарплата" }),
    inFrame("academy", "Академия", "Моё", "academy"),
    { key: "agent", title: "Агент", group: "Моё", href: "/crm/agent", hash: "#/ai", view: null, image: "clients" },
    notifications,
  ],
};

export const FIELD_GROUPS = ["Работа", "Деньги", "Моё"] as const;

/** The order of the phone's bottom row. */
const DOCK_ORDER: Readonly<Record<FieldRole, readonly string[]>> = {
  installer: ["today", "calendar", "jobs", "payroll"],
  measurer: ["today", "calendar", "analytics", "payroll", "tasks"],
};

export function fieldDock(role: FieldRole): FieldSection[] {
  return DOCK_ORDER[role].flatMap((key) => FIELD_SECTIONS[role].filter((section) => section.key === key && section.dock));
}

export function isFieldRole(role: string | undefined | null): role is FieldRole {
  return role === "installer" || role === "measurer";
}

/** A project's own card, and a visit he is booked for: they have an address, not a menu item. */
const PROJECT_PATH = /^\/crm\/projects\/([^/]+)\/?$/;
const VISIT_PATH = /^\/crm\/visits\/([^/]+)\/?$/;

const cleanPath = (pathname: string) => pathname.split("?")[0].replace(/\/+$/, "") || "/";

export function fieldSectionAt(role: FieldRole, pathname: string): FieldSection | null {
  const path = cleanPath(pathname);
  return FIELD_SECTIONS[role].find((section) => section.href === path) ?? null;
}

/** True for every page he may open in /crm. Anything else goes to «Сегодня». */
export function fieldMayOpen(role: FieldRole, pathname: string) {
  return Boolean(fieldSectionAt(role, pathname)) || PROJECT_PATH.test(pathname) || VISIT_PATH.test(pathname);
}

const decoded = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
};

/** What the one frame shows for his page; null for the calendar, which /crm draws itself. */
export function fieldFrame(role: FieldRole, pathname: string): { title: string; src: string } | null {
  const section = fieldSectionAt(role, pathname);
  if (section) return section.hash ? { title: section.title, src: `/legacy-crm${section.hash}` } : null;
  const project = decoded(PROJECT_PATH.exec(pathname)?.[1] ?? "");
  if (project) return { title: role === "installer" ? "Мои работы" : "Замер", src: `/legacy-crm#/order/${encodeURIComponent(project)}/card` };
  const visit = decoded(VISIT_PATH.exec(pathname)?.[1] ?? "");
  if (visit) return { title: "Выезд", src: `/legacy-crm#/consultation/${encodeURIComponent(visit)}` };
  return null;
}

/** Addresses of the removed cabinets that had another name. */
const RENAMED: Readonly<Record<FieldRole, Record<string, string>>> = {
  installer: { "#/more": "/crm/section/profile", "#/taxes": "/crm/section/documents", "#/overview": "/crm", "#/ai": "/crm/section/gena", "#/workday": "/crm" },
  measurer: { "#/measurements": "/crm", "#/menu": "/crm" },
};

/** The page of /crm for an address of a removed cabinet: links in old messages and bookmarks keep working. */
export function fieldPathFor(role: FieldRole, hash: string): string {
  const value = String(hash || "").replace(/\/+$/, "");
  const known = fieldHashPaths(role)[value];
  if (known) return known;
  const order = /^#\/order\/([^/?#]+)/.exec(value);
  if (order) return `/crm/projects/${order[1]}`;
  const visit = /^#\/consultation\/([^/?#]+)$/.exec(value);
  if (visit) return `/crm/visits/${visit[1]}`;
  return "/crm";
}

/** What the page of the working CRM needs to know about these sections (it cannot import this file). */
export function fieldViewPaths(role: FieldRole): Record<string, string> {
  return Object.fromEntries(FIELD_SECTIONS[role].filter((section) => section.view).map((section) => [section.view as string, section.href]));
}

export function fieldHashPaths(role: FieldRole): Record<string, string> {
  return { ...Object.fromEntries(FIELD_SECTIONS[role].filter(section=>section.href.startsWith("/crm/section/")).map(section=>[`#/section/${section.key}`,section.href])), ...Object.fromEntries(FIELD_SECTIONS[role].filter((section) => section.hash).map((section) => [section.hash as string, section.href])), "#/calendar":"/crm/calendar", ...RENAMED[role] };
}
