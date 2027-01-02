import { OFFICE_ROUTES } from "./section-routes";
import type { LucideIcon } from "lucide-react";
import { FIELD_GROUPS, FIELD_SECTIONS, fieldFrame, isFieldRole, type FieldRole } from "./field-sections";
import {
  BanknoteIcon,
  MegaphoneIcon,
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
  LayoutDashboardIcon,
  MailIcon,
  MapPinIcon,
  PhoneCallIcon,
  PlugZapIcon,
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
  /** The owner has a fuller screen for it, so this item is only the manager's. */
  managerOnly?: boolean;
};

export type CrmNavGroup = { title: string; items: CrmNavItem[] };

/** A working section inside the new frame: /crm/section/<key>. */
const section = (title: string, key: string, icon: LucideIcon, ownerOnly = false): CrmNavItem => ({ title, href: `/crm/section/${key}`, icon, section: key, ownerOnly });

/** Menu title → colour icon file in /brand/menu. */
const NAV_IMAGES: Record<string, string> = {
  "Рекламации": "claims",
  "Главная": "home", "Проекты": "projects", "Звонки команды": "calls", "Новые лиды": "leads", "Холодные звонки": "coldcalls",
  "КП": "proposals", "Клиенты": "clients", "Почта": "mail", "Выполненные проекты": "done", "Календарь": "calendar", "Задачи": "tasks",
  "Монтажники сейчас": "installers", "Склад": "inventory", "Подрядчики": "contractors", "Услуги и цены": "pricing", "Ставки и расходы": "rates",
  "Ожидают оплаты": "due", "Деньги": "money", "Зарплата": "payroll", "Отчёты": "reports", "Аналитика": "reports", "Реклама и лиды": "dynamics", "Команда": "team",
  "Академия": "academy", "Рефералы": "referrals", "Отзывы": "reviews", "Настройки": "settings", "Центр управления": "control",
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
const OWN_ADDRESS: Record<string, string> = { reportsFull: "#/section/reports", servicePricing: "#/service-pricing", installerOps: "#/installer-operations", newProject: "#/new-project", notifications: "#/notifications", inbox: "#/inbox" };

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
      // Owner, 2026-12-25: five sections about the same money became three. «Счета и карты» and the working CRM's
      // operations are tabs of «Деньги»; the profit, the managers and the lead sources are «Аналитика».
      { title: "Деньги", href: "/crm/money", icon: CircleDollarSignIcon, ownerOnly: true },
      { title: "Аналитика", href: "/crm/analytics", icon: BarChart3Icon, ownerOnly: true },
      { title: "Реклама и лиды", href: "/crm/advertising", icon: MegaphoneIcon, ownerOnly: true },
      { ...section("Отчёты", "reports", BarChart3Icon), managerOnly: true },
      section("Зарплата", "payroll", BanknoteIcon),
      section("Ожидают оплаты", "paymentsdue", HandCoinsIcon, true),
      section("Услуги и цены", "servicePricing", TagsIcon),
      section("Ставки и расходы", "ratesCosts", ReceiptTextIcon, true),
    ],
  },
  {
    title: "Компания",
    items: [
      { title: "Команда", href: "/crm/team", icon: UsersRoundIcon, ownerOnly: true },
      section("Академия", "academy", GraduationCapIcon),
      section("Рефералы", "referrals", GiftIcon),
      section("Отзывы", "reviews", StarIcon),
      // Owner, 2026-12-28: a section of its own, not the settings: only the outside services and their keys.
      { title: "Центр управления", href: "/crm/control-center", icon: PlugZapIcon, ownerOnly: true },
      section("Настройки", "settings", SettingsIcon, true),
    ],
  },
];

const FIELD_ICONS: Record<string, LucideIcon> = { today: LayoutDashboardIcon, calendar: CalendarDaysIcon, jobs: HardHatIcon, tasks: CheckSquareIcon, payroll: BanknoteIcon, analytics: BarChart3Icon, documents: FileTextIcon, academy: GraduationCapIcon, gena: UsersIcon, agent: UsersIcon, profile: UsersRoundIcon };
const fieldNav = (role: FieldRole): CrmNavGroup[] => FIELD_GROUPS.map(title => ({ title, items: FIELD_SECTIONS[role].filter(entry => entry.group === title && !entry.offMenu).map(entry => ({title: entry.title, href: entry.href, icon: FIELD_ICONS[entry.key] ?? CheckSquareIcon, image: entry.image})) }));
const FIELD_NAV: Readonly<Record<FieldRole, CrmNavGroup[]>> = { installer: fieldNav("installer"), measurer: fieldNav("measurer") };

const ALL_ITEMS = CRM_NAV.flatMap((group) => group.items);

/** Working screens that stay reachable by address after their section was redrawn. */
const KEPT: Record<string, string> = { orders: "Проекты", leads: "Новые лиды", calendar: "Календарь", clients: "Клиенты", tasks: "Задачи", inventory: "Склад", newProject: "Новый проект", notifications: "Уведомления", inbox: "Сообщения клиентов" };

/** The same, for the owner only. `reportsFull`: low margin, discounts, costs not entered and the manager's pay rules, opened from «Аналитика». */
const KEPT_OWNER: Record<string, string> = { accounting: "Деньги", reportsFull: "Маржа и скидки" };

/** Sections the new interface asks the working CRM to open by #/section/<key>, and who may open them. */
export const CRM_LEGACY_SECTIONS = [...ALL_ITEMS.filter((item) => item.section), ...Object.keys(KEPT).map((key) => ({ section: key, ownerOnly: false })), ...Object.keys(KEPT_OWNER).map((key) => ({ section: key, ownerOnly: true }))]
  .filter((item) => !OWN_ADDRESS[item.section ?? ""])
  .map((item) => ({ key: item.section ?? "", ownerOnly: Boolean(item.ownerOnly) }));

/** The working CRM address for a section; null when there is no such section or this role may not open it. */
export function crmSectionSrc(key: string, role: "owner" | "manager" | "installer" | "measurer") {
  if (isFieldRole(role)) return fieldFrame(role, `/crm/section/${key}`);
  if (Object.hasOwn(OFFICE_ROUTES, key) || key === "newProject" || key in Object.prototype) return null;
  const kept = KEPT[key] ?? KEPT_OWNER[key];
  const item = kept ? { title: kept, ownerOnly: Boolean(KEPT_OWNER[key]) } : ALL_ITEMS.find((entry) => entry.section === key);
  if (!item || (item.ownerOnly && role !== "owner")) return null;
  return { title: item.title, src: `/legacy-crm${OWN_ADDRESS[key] ?? `#/section/${key}`}` };
}

export function crmNavFor(role: "owner" | "manager" | "installer" | "measurer" | undefined): CrmNavGroup[] {
  if (isFieldRole(role)) return FIELD_NAV[role];
  return CRM_NAV.map((group) => ({ ...group, items: group.items.filter((item) => (role === "owner" ? !item.managerOnly : !item.ownerOnly)) })).filter(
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

/** Tabs of «Деньги». «Операции» is the working CRM's own screen, shown in the one frame of the visit. */
export type CrmMoneyTab = "overview" | "accounts" | "operations";
const MONEY_TABS: readonly CrmMoneyTab[] = ["overview", "accounts", "operations"];

export function crmMoneyTab(value: string | null | undefined): CrmMoneyTab {
  return MONEY_TABS.find((tab) => tab === value) ?? "overview";
}

export function crmMoneyFrame(pathname: string, role: "owner" | "manager" | "installer" | "measurer", tab: CrmMoneyTab) {
  if (role !== "owner" || tab !== "operations" || !/^\/crm\/money\/?$/.test(pathname)) return null;
  return { title: "Деньги", src: "/legacy-crm#/section/accounting" };
}

/** Sections with a screen of their own in /crm: an old address or bookmark opens the new one. */
export function crmSectionMoved(key: string, role: "owner" | "manager" | "installer" | "measurer"): { title: string; href: string } | null {
  if (isFieldRole(role)) return null;
  if (Object.hasOwn(OFFICE_ROUTES, key)) return { title: KEPT[key] ?? "Почта", href: OFFICE_ROUTES[key] };
  if (key === "team") return { title: "Команда", href: "/crm/team" };
  if (role !== "owner") return null;
  if (key === "accounting") return { title: "Деньги", href: "/crm/money?tab=operations" };
  if (key === "reports") return { title: "Аналитика", href: "/crm/analytics" };
  return null;
}
