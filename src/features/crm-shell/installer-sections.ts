/**
 * The installer's cabinet: every section he has, one list.
 *
 * Owner, 2026-12-28: «опять у монтажников два каких-то кабинета… удали старую, не делай задвоения, у нас есть
 * ядро, мы меняем в нём». The menu of /crm, the addresses the frame opens, the old addresses that lead here and
 * the rights to open a page are all read from this list. A section added anywhere else is not a section.
 *
 * No imports: the middleware, the server and the page of the working CRM read this file too.
 */
export type InstallerSection = {
  key: string;
  title: string;
  group: "Работа" | "Деньги" | "Моё";
  /** His address. */
  href: string;
  /** The screen of the working CRM drawn in the one frame of /crm; null when /crm draws it itself. */
  hash: string | null;
  /** state.view of that screen, so a button inside the frame moves the address of the page too. */
  view: string | null;
  /** The colour icon in /brand/menu. */
  image: string;
  /** Reached from another screen (the bell), so it is not an item of the menu. */
  offMenu?: boolean;
};

const inFrame = (key: string, title: string, group: InstallerSection["group"], image: string, view = key): InstallerSection => ({
  key, title, group, image, view, href: `/crm/section/${key}`, hash: `#/${view}`,
});

export const INSTALLER_SECTIONS: readonly InstallerSection[] = [
  { key: "today", title: "Сегодня", group: "Работа", href: "/crm", hash: "#/dashboard", view: "dashboard", image: "home" },
  { key: "calendar", title: "Календарь", group: "Работа", href: "/crm/calendar", hash: null, view: "calendar", image: "calendar" },
  inFrame("jobs", "Мои работы", "Работа", "installers", "installations"),
  inFrame("tasks", "Мои задачи", "Работа", "tasks"),
  inFrame("payroll", "Зарплата", "Деньги", "payroll"),
  inFrame("analytics", "Аналитика", "Деньги", "reports"),
  inFrame("documents", "Документы", "Деньги", "proposals"),
  inFrame("taxes", "Налоги", "Деньги", "rates"),
  inFrame("academy", "Академия", "Моё", "academy"),
  inFrame("gena", "Гена", "Моё", "clients"),
  inFrame("profile", "Профиль", "Моё", "team"),
  { ...inFrame("notifications", "Уведомления", "Моё", "mail"), offMenu: true },
];

export const INSTALLER_GROUPS = ["Работа", "Деньги", "Моё"] as const;

/** A project's own card, and a visit he is booked for: they have an address, not a menu item. */
const PROJECT_PATH = /^\/crm\/projects\/([^/]+)\/?$/;
const VISIT_PATH = /^\/crm\/visits\/([^/]+)\/?$/;

const cleanPath = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname);

export function installerSectionAt(pathname: string): InstallerSection | null {
  const path = cleanPath(pathname);
  return INSTALLER_SECTIONS.find((section) => section.href === path) ?? null;
}

/** True for every page the installer may open in /crm. Anything else goes to «Сегодня». */
export function installerMayOpen(pathname: string) {
  return Boolean(installerSectionAt(pathname)) || PROJECT_PATH.test(pathname) || VISIT_PATH.test(pathname);
}

const decoded = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
};

/** What the one frame shows for his page; null for the calendar, which /crm draws itself. */
export function installerFrame(pathname: string): { title: string; src: string } | null {
  const section = installerSectionAt(pathname);
  if (section) return section.hash ? { title: section.title, src: `/legacy-crm${section.hash}` } : null;
  const project = decoded(PROJECT_PATH.exec(pathname)?.[1] ?? "");
  if (project) return { title: "Мои работы", src: `/legacy-crm#/order/${encodeURIComponent(project)}/card` };
  const visit = decoded(VISIT_PATH.exec(pathname)?.[1] ?? "");
  if (visit) return { title: "Выезд", src: `/legacy-crm#/consultation/${encodeURIComponent(visit)}` };
  return null;
}

/** Addresses of the removed cabinet that had another name. */
const RENAMED: Record<string, string> = { "#/more": "/crm/section/profile", "#/overview": "/crm", "#/ai": "/crm/section/gena", "#/workday": "/crm" };

/** The page of /crm for an address of the removed cabinet: links in old messages and bookmarks keep working. */
export function installerPathFor(hash: string): string {
  const value = String(hash || "").replace(/\/+$/, "");
  if (RENAMED[value]) return RENAMED[value];
  const section = INSTALLER_SECTIONS.find((entry) => entry.hash === value);
  if (section) return section.href;
  const order = /^#\/order\/([^/?#]+)/.exec(value);
  if (order) return `/crm/projects/${order[1]}`;
  const visit = /^#\/consultation\/([^/?#]+)$/.exec(value);
  if (visit) return `/crm/visits/${visit[1]}`;
  return "/crm";
}

/** What the page of the working CRM needs to know about these sections (it cannot import this file). */
export const INSTALLER_VIEW_PATHS: Record<string, string> = Object.fromEntries(
  INSTALLER_SECTIONS.filter((section) => section.view).map((section) => [section.view as string, section.href]),
);
export const INSTALLER_HASH_PATHS: Record<string, string> = {
  ...Object.fromEntries(INSTALLER_SECTIONS.filter((section) => section.hash).map((section) => [section.hash as string, section.href])),
  ...RENAMED,
};
