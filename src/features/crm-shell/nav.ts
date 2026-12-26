import type { LucideIcon } from "lucide-react";
import {
  BanknoteIcon,
  BarChart3Icon,
  BoxesIcon,
  CalendarDaysIcon,
  CheckSquareIcon,
  CircleDollarSignIcon,
  FileTextIcon,
  GiftIcon,
  GraduationCapIcon,
  HardHatIcon,
  HeadphonesIcon,
  HandCoinsIcon,
  InboxIcon,
  KanbanSquareIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  MailIcon,
  MapPinIcon,
  PhoneCallIcon,
  RadarIcon,
  ReceiptTextIcon,
  SettingsIcon,
  StarIcon,
  TagsIcon,
  UsersIcon,
  UsersRoundIcon,
  ZapIcon,
} from "lucide-react";

export type CrmNavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  /**
   * Owner, 2026-12-12: «сделай иконки меню реалистичными, цветными». The file in /brand/menu (3D colour icons,
   * Microsoft Fluent Emoji, MIT — see fluent-emoji-LICENSE.txt there). `icon` stays as the fallback glyph.
   */
  image?: string;
  /** A section of the working CRM shown inside the new frame until it is redrawn. */
  section?: string;
  ownerOnly?: boolean;
};

export type CrmNavGroup = { title: string; items: CrmNavItem[] };

/** A working section inside the new frame: /crm/section/<key>. */
const section = (title: string, key: string, icon: LucideIcon, ownerOnly = false): CrmNavItem => ({ title, href: `/crm/section/${key}`, icon, section: key, ownerOnly });

/** Menu title → colour icon file in /brand/menu. */
const NAV_IMAGES: Record<string, string> = {
  "Рекламации": "claims",
  "Главная": "home", "Проекты": "projects", "Центр управления": "control", "Звонки команды": "calls", "Новые лиды": "leads", "Холодные звонки": "coldcalls",
  "КП": "proposals", "Клиенты": "clients", "Почта": "mail", "Выполненные проекты": "done", "Календарь": "calendar", "Задачи": "tasks",
  "Монтажники сейчас": "installers", "Склад": "inventory", "Подрядчики": "contractors", "Услуги и цены": "pricing", "Ставки и расходы": "rates",
  "Ожидают оплаты": "due", "Деньги": "money", "Счета и карты": "bank", "Зарплата": "payroll", "Отчёты": "reports", "Команда": "team",
  "Академия": "academy", "Рефералы": "referrals", "Отзывы": "reviews", "Настройки": "settings",
};

/** The colour icon of a menu item, or null when it has none (the line glyph is drawn then). */
const INSTALLER_DOCK_IMAGES: Record<string, string> = { "Сегодня": "home", "Работы": "installers", "Зарплата": "payroll", "Календарь": "calendar", "Аналитика": "reports" };

export function crmNavImage(item: Pick<CrmNavItem, "title" | "image">) {
  const installer = INSTALLER_DOCK_IMAGES[item.title];
  if (installer) return `/brand/menu/${installer}.webp`;
  const name = item.image ?? NAV_IMAGES[item.title];
  return name ? `/brand/menu/${name}.webp` : null;
}

/** Sections the working CRM opens by an address of their own rather than #/section/<key>. */
const OWN_ADDRESS: Record<string, string> = { servicePricing: "#/service-pricing", installerOps: "#/installer-operations", newProject: "#/new-project", notifications: "#/notifications", inbox: "#/inbox" };

/** One menu for every screen — the same sections the working CRM has, in the same order. */
export const CRM_NAV: CrmNavGroup[] = [
  {
    title: "Главное",
    items: [
      { title: "Главная", href: "/crm", icon: LayoutDashboardIcon },
      // Owner, 2026-12-15: on a phone the dock was Главная / Проекты / Календарь, and «Новые лиды»
      // sat under «Продажи», so it was off the first screen. It stays in the first group for owner and manager.
      { title: "Новые лиды", href: "/crm/leads", icon: InboxIcon },
      { title: "Проекты", href: "/crm/projects", icon: KanbanSquareIcon },
      // Owner, 2026-12-03 (call): «ты убрал панель контроля, она исчезла». The control center
      // (/legacy-crm/control-center: all projects by stage, week installs, who owes, services, agents)
      // was linked only from the old sidebar, which the single entrance (#663) no longer shows.
      { title: "Центр управления", href: "/crm/control-center", icon: RadarIcon, ownerOnly: true },
      // Owner, 2026-12-19: «мне нужно контролировать сотрудников, о чём они говорят» — every call on 424, its
      // recording, transcript and review. Owner only.
      { title: "Звонки команды", href: "/crm/calls", icon: HeadphonesIcon, ownerOnly: true },
    ],
  },
  {
    title: "Продажи",
    items: [
      section("Холодные звонки", "coldcalls", PhoneCallIcon),
      section("КП", "proposals", FileTextIcon),
      { title: "Клиенты", href: "/crm/clients", icon: UsersIcon },
      // Рабочая почта info@rolan-pro.com (Gmail), подключённая к CRM: свой полноэкранный экран /mail.
      { title: "Почта", href: "/crm/mail", icon: MailIcon },
      section("Выполненные проекты", "quickEntry", ZapIcon),
    ],
  },
  {
    title: "Работа",
    items: [
      { title: "Календарь", href: "/crm/calendar", icon: CalendarDaysIcon },
      section("Рекламации", "claims", CheckSquareIcon),
      { title: "Задачи", href: "/crm/tasks", icon: CheckSquareIcon },
      section("Монтажники сейчас", "installerOps", MapPinIcon),
      { title: "Склад", href: "/crm/inventory", icon: BoxesIcon },
      { title: "Подрядчики", href: "/crm/contractors", icon: HardHatIcon },
    ],
  },
  {
    title: "Деньги",
    items: [
      section("Услуги и цены", "servicePricing", TagsIcon),
      section("Ставки и расходы", "ratesCosts", ReceiptTextIcon, true),
      section("Ожидают оплаты", "paymentsdue", HandCoinsIcon, true),
      section("Деньги", "accounting", CircleDollarSignIcon, true),
      // Owner, 2026-12-04: «хронологию платежей по этим двум счетам» (BMO, Chase) — the Plaid page, owner only.
      { title: "Счета и карты", href: "/crm/bank", icon: LandmarkIcon, ownerOnly: true },
      section("Зарплата", "payroll", BanknoteIcon),
      section("Отчёты", "reports", BarChart3Icon),
      { title: "Аналитика компании", href: "/crm/analytics/company", icon: BarChart3Icon, image: "company", ownerOnly: true },
      { title: "Аналитика · Динамика", href: "/crm/analytics/dynamics", icon: BarChart3Icon, image: "dynamics", ownerOnly: true },
    ],
  },
  {
    title: "Компания",
    items: [
      { title: "Команда", href: "/crm/team", icon: UsersRoundIcon, ownerOnly: true },
      section("Академия", "academy", GraduationCapIcon),
      section("Рефералы", "referrals", GiftIcon),
      section("Отзывы", "reviews", StarIcon),
      section("Настройки", "settings", SettingsIcon, true),
    ],
  },
];

const ALL_ITEMS = CRM_NAV.flatMap((group) => group.items);

/** Working screens that stay reachable by address after their section was redrawn. */
const KEPT: Record<string, string> = { orders: "Проекты", leads: "Новые лиды", calendar: "Календарь", clients: "Клиенты", tasks: "Задачи", inventory: "Склад", newProject: "Новый проект", notifications: "Уведомления", inbox: "Сообщения клиентов" };

/** Sections the new interface asks the working CRM to open by #/section/<key>, and who may open them. */
export const CRM_LEGACY_SECTIONS = [...ALL_ITEMS.filter((item) => item.section), ...Object.keys(KEPT).map((key) => ({ section: key, ownerOnly: false }))]
  .filter((item) => !OWN_ADDRESS[item.section ?? ""])
  .map((item) => ({ key: item.section ?? "", ownerOnly: Boolean(item.ownerOnly) }));

/** The working CRM address for a section; null when there is no such section or this role may not open it. */
export function crmSectionSrc(key: string, role: "owner" | "manager" | "installer" | "measurer") {
  if (role === "installer" || role === "measurer") return null;
  const item = KEPT[key] ? { title: KEPT[key], ownerOnly: false } : ALL_ITEMS.find((entry) => entry.section === key);
  if (!item || (item.ownerOnly && role !== "owner")) return null;
  return { title: item.title, src: `/legacy-crm${OWN_ADDRESS[key] ?? `#/section/${key}`}` };
}

export function crmNavFor(role: "owner" | "manager" | "installer" | "measurer" | undefined): CrmNavGroup[] {
  if (role === "installer" || role === "measurer") return [];
  return CRM_NAV.map((group) => ({ ...group, items: group.items.filter((item) => !item.ownerOnly || role === "owner") })).filter(
    (group) => group.items.length,
  );
}

export function crmNavActive(pathname: string, href: string) {
  if (href === "/crm") return pathname === "/crm";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * /crm/projects/<id>: the project's card is the working CRM's own card, shown in the same frame as a section.
 * Owner, 2026-12-08: «карточка в карточке — недопустимо». There is no second copy of the project drawn on top.
 */
export function crmProjectFrame(pathname: string) {
  const match = pathname.match(/^\/crm\/projects\/([^/]+)(\/services)?\/?$/);
  if (!match) return null;
  let id = "";
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!id) return null;
  // Owner, 2026-12-17: «Добавить услуги проекта» — the same card, opened with its service picker.
  return { title: "Проекты", src: `/legacy-crm#/order/${encodeURIComponent(id)}${match[2] ? "/services" : ""}` };
}

/** Where a project's next-step button goes: the card, or the card with its service picker open. */
export function crmProjectHref(card: { id: string; nextKey?: string }) {
  const base = `/crm/projects/${encodeURIComponent(card.id)}`;
  return card.nextKey === "add_services" ? `${base}/services` : base;
}

/** The message the working CRM sends to move this frame to another screen (src/features/legacy-crm/embed-frame.ts). */
export const CRM_NAVIGATE_MESSAGE = "rp-crm-navigate";

/** Only an address inside /crm is followed, whatever else a message says. */
export function crmNavigateTarget(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const { type, href } = data as { type?: unknown; href?: unknown };
  if (type !== CRM_NAVIGATE_MESSAGE || typeof href !== "string") return null;
  const [path, query = ""] = href.split("?");
  if (!/^\/crm(\/[A-Za-z0-9_%-]+)*\/?$/.test(path)) return null;
  if (query && !/^[A-Za-z0-9_.=&%-]*$/.test(query)) return null;
  return href;
}

/** The agent's own address. Owner, 2026-12-08: one CRM — the agent opens in the one working CRM of the visit,
 * not in a second copy of it loaded into a side panel. */
export const CRM_AGENT_PATH = "/crm/agent";
export function crmAgentFrame(pathname: string) {
  return /^\/crm\/agent\/?$/.test(pathname) ? { title: "Агент Rolan PRO", src: "/legacy-crm#/ai" } : null;
}

/** «Штатные» on /crm/team is the working CRM team section, shown in the one frame of the visit. */
export function crmTeamFrame(pathname: string, role: "owner" | "manager" | "installer" | "measurer", offstaff: boolean) {
  if (role !== "owner" || offstaff) return null;
  if (!/^\/crm\/team\/?$/.test(pathname)) return null;
  return { title: "Команда", src: "/legacy-crm#/section/team" };
}
