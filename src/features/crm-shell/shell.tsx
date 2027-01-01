"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { BanknoteIcon, BarChart3Icon, CalendarDaysIcon, CircleCheckBigIcon, InboxIcon, KanbanSquareIcon, LayoutDashboardIcon, MenuIcon, WalletIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { CrmAiAgent } from "@/features/crm-shell/ai-agent";
import { CrmLink } from "@/features/crm-shell/crm-link";
import { GlobalSearch } from "@/features/crm-shell/global-search";
import { LivingLogo, setHolidayLogoEnabled, useHolidayLogoEnabled, useLivingLogoSeason } from "@/features/crm-shell/living-logo";
import { crmNavActive, crmNavFor, crmNavImage, crmAgentFrame, crmMoneyFrame, crmMoneyTab, crmNavigateTarget, crmProjectFrame, crmSectionSrc, crmTeamFrame, type CrmMoneyTab, type CrmNavItem } from "@/features/crm-shell/nav";
import { allFramesSaved, signedOut } from "@/features/crm-shell/logout";
import { TopBarProvider, useTopBar } from "@/features/crm-shell/top-bar";
import { guardFieldContrast } from "@/features/crm-shell/field-contrast";
import { readWorkingCrm, runInWorkingCrm, saveWorkingFrame, WorkingSections } from "@/features/crm-shell/working-frame";
import { UnreadBell } from "@/features/crm-shell/unread-bell";
import { CallbackReminder } from "@/features/crm-shell/callback-reminder";
import { OfficeBar } from "@/features/crm-shell/office-bar";
import { CrmThemeToggle } from "@/features/crm-shell/theme-toggle";
import { AgreementNotice } from "@/features/manager-pay-agreements/notice";

type Role = "owner" | "manager" | "installer" | "measurer";

/** The label of a role, the same in the menu and the user chip. */
const roleTitle = (role: Role) => (role === "owner" ? "Владелец" : role === "installer" ? "Специалист по установке" : role === "measurer" ? "Замерщик" : "Менеджер");

const RoleContext = createContext<Role>("manager");
/** The signed-in office role, for screens that differ between the owner and a manager. */
export const useCrmRole = () => useContext(RoleContext);

/**
 * /crm is now where the owner and managers land after signing in, so it has its
 * own «Выйти». Edits still waiting in the working CRM frame are confirmed first.
 */
function LogoutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const leave = async () => {
    setBusy(true);
    setProblem(null);
    // An edit the server has not confirmed would be lost with the session: stay signed in.
    if (!(await allFramesSaved(Array.from(document.querySelectorAll("iframe")), saveWorkingFrame))) {
      setProblem("Последние изменения ещё не сохранились. Проверьте связь и нажмите «Выйти» снова.");
      setBusy(false);
      return;
    }
    // Until the server ends the session, going to /login would only look like leaving.
    if (!(await signedOut(() => fetch("/api/v1/auth/logout", { method: "POST" })))) {
      setProblem("Выйти не получилось: сервер не ответил. Нажмите «Выйти» ещё раз.");
      setBusy(false);
      return;
    }
    // The working CRM keeps a copy of the workspace on this device to open at
    // once; after a sign-out it does not stay on a shared phone or computer.
    try {
      window.localStorage.removeItem("rolanpro_crm_view");
      window.localStorage.removeItem("rolanpro_crm");
    } catch {}
    window.location.assign("/login");
  };
  return (
    <>
      <Button variant="ghost" size="sm" className={className} disabled={busy} onClick={leave}>
        {busy ? "Выхожу…" : "Выйти"}
      </Button>
      {problem ? (
        <p role="alert" className="text-destructive px-3 text-xs">
          {problem}
        </p>
      ) : null}
    </>
  );
}

/**
 * «Установить на телефон» in the phone menu: the steps for this phone come from
 * public/pwa-install.js. Hidden once the CRM already runs as an installed app.
 */
function InstallAppButton({ onOpen }: { onOpen: () => void }) {
  const [installed, setInstalled] = useState(true);
  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(Boolean(standalone));
  }, []);
  if (installed) return null;
  return (
    <Button
      variant="outline"
      className="w-full"
      onClick={() => {
        onOpen();
        (window as Window & { RolanProInstall?: { open: () => void } }).RolanProInstall?.open();
      }}
    >
      Установить на телефон
    </Button>
  );
}

// Owner, 2026-12-12: colour 3D icons in the menu; the line glyph stays for an item without a picture.
function NavIcon({ item, Icon, size }: { item: Pick<CrmNavItem, "title" | "image">; Icon: CrmNavItem["icon"]; size: number }) {
  const src = crmNavImage(item);
  if (!src) return <Icon className={size > 22 ? "size-5" : "size-4 shrink-0"} />;
  // A 72px static file: a plain <img>, sized up front so the menu does not jump while it loads.
  return <img src={src} alt="" aria-hidden="true" width={size} height={size} loading="eager" decoding="async" className="shrink-0" style={{ width: size, height: size }} />;
}

function NavLink({ item, pathname, onNavigate }: { item: CrmNavItem; pathname: string; onNavigate?: () => void }) {
  const active = crmNavActive(pathname, item.href);
  const Icon = item.icon;
  // Every section opens the same way — inside this frame, whether it is already redrawn or not.
  return (
    <CrmLink
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn("rp-crm-nav-link flex min-h-10 items-center gap-3 px-3 py-2 text-sm font-medium", active ? "rp-nav-active" : "rp-nav-idle")}
    >
      <NavIcon item={item} Icon={Icon} size={22} />
      <span className="truncate">{item.title}</span>
    </CrmLink>
  );
}

function dockFor(role: Role) {
  return role === "installer" ? [
    { title: "Сегодня", href: "/legacy-crm#/dashboard", icon: LayoutDashboardIcon },
    { title: "Календарь", href: "/crm/calendar", icon: CalendarDaysIcon },
    { title: "Зарплата", href: "/legacy-crm#/payroll", icon: BanknoteIcon },
    { title: "Аналитика", href: "/legacy-crm#/analytics", icon: BarChart3Icon, image: "reports" },
  ] : role === "measurer" ? [
    // The measurer's own dock, the same as in his working screens: only the calendar lives here.
    // Owner, 2026-12-24 «сделай такой же»: every dock button wears the same colour icon as the owner's dock.
    { title: "Сегодня", href: "/legacy-crm#/dashboard", icon: LayoutDashboardIcon },
    { title: "Календарь", href: "/crm/calendar", icon: CalendarDaysIcon },
    { title: "Статистика", href: "/legacy-crm#/analytics", icon: BarChart3Icon, image: "reports" },
    { title: "Зарплата", href: "/legacy-crm#/payroll", icon: WalletIcon },
    { title: "Мои задачи", label: "Задачи", href: "/legacy-crm#/tasks", icon: CircleCheckBigIcon, image: "tasks" },
  ] : [
    { title: "Главная", href: "/crm", icon: LayoutDashboardIcon },
    { title: "Новые лиды", label: "Лиды", href: "/crm/leads", icon: InboxIcon },
    { title: "Проекты", href: "/crm/projects", icon: KanbanSquareIcon },
    { title: "Календарь", href: "/crm/calendar", icon: CalendarDaysIcon },
  ];
}

function NavGroups({ role, pathname, onNavigate }: { role: Role; pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-5" aria-label="Разделы CRM">
      {/* Owner, 2026-12-24 «сделай такой же»: on a computer installers and measurers get the same side menu as the
          office, with their own sections (the ones in their phone dock), not an empty dark strip. */}
      {(role === "installer" || role === "measurer" ? [{ title: "Работа", items: dockFor(role) as CrmNavItem[] }] : crmNavFor(role)).map((group) => (
        <div key={group.title} className="flex flex-col gap-1">
          <div className="rp-nav-group px-3 text-[11px] font-semibold tracking-[0.14em] uppercase">{group.title}</div>
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
      {role === "owner" || role === "manager" ? <Link href="/crm/pay-agreements" className="rp-nav-group px-3 py-2 text-sm font-semibold" onClick={onNavigate}>Условия оплаты</Link> : null}
    </nav>
  );
}

type StaffWindow = {
  currentUser?: () => { photo?: string; name?: string } | null;
  openOrderModal?: () => void;
  openRoleTesting?: () => void;
  toggleNotifySound?: () => void;
  notifySoundEnabled?: () => boolean;
  crmUiLanguage?: () => string;
  crmToggleUiLanguage?: () => string;
  crmSaveOwnPhoto?: (dataUrl: string) => boolean;
  compressTeamPhoto?: (file: File) => Promise<string>;
};

const PHOTO_CAMERA = (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="#8FD0B4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.2" />
  </svg>
);

async function compressOwnPhoto(file: File) {
  const body = new FormData();
  body.append("photo", file, file.name || "photo.jpg");
  const response = await fetch("/api/v1/legacy-crm/staff-photo", { method: "POST", body, credentials: "same-origin" });
  const payload = await response.json().catch(() => null) as { data?: { photo?: string }; errors?: { message?: string }[] } | null;
  const photo = payload?.data?.photo;
  if (!response.ok || typeof photo !== "string" || !photo.startsWith("data:image/jpeg")) {
    throw new Error(payload?.errors?.[0]?.message || "Не удалось загрузить фотографию");
  }
  return photo;
}

async function pickOwnPhoto(onSaved: (photo: string) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,.heic,.heif";
  input.setAttribute("aria-hidden", "true");
  input.style.cssText = "position:fixed;left:-1000px;width:1px;height:1px;opacity:0;";
  document.body.appendChild(input);
  input.onchange = () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    void compressOwnPhoto(file).then(async (dataUrl) => {
      const saved = await runInWorkingCrm<StaffWindow, boolean>(
        (win) => typeof win.crmSaveOwnPhoto === "function",
        (win) => win.crmSaveOwnPhoto!(dataUrl) === true,
      );
      if (saved) onSaved(dataUrl);
      else window.alert("Не удалось сохранить фотографию");
    }).catch((error: unknown) => {
      window.alert(error instanceof Error ? error.message : "Не удалось загрузить фотографию");
    });
  };
  input.click();
}

/** Photo from the working CRM card when it has one; otherwise a camera slot. */
function UserChip({ name, role }: { name: string; role: Role }) {
  const [photo, setPhoto] = useState("");
  const [soundOn, setSoundOn] = useState(true);
  const [lang, setLang] = useState("ru");
  const holidayOn = useHolidayLogoEnabled();
  const roleLabel = roleTitle(role);
  useEffect(() => {
    const read = () => {
      const next = readWorkingCrm<StaffWindow, { photo: string; sound: boolean; lang: string } | null>((win) => {
        const user = win.currentUser?.();
        return {
          photo: typeof user?.photo === "string" && /^(data:image\/|https?:\/\/|\/)/.test(user.photo) ? user.photo : "",
          sound: win.notifySoundEnabled?.() !== false,
          lang: win.crmUiLanguage?.() === "en" ? "en" : "ru",
        };
      });
      if (!next) return;
      setPhoto((current) => (current === next.photo ? current : next.photo));
      setSoundOn(next.sound);
      setLang(next.lang);
    };
    read();
    const timer = window.setInterval(read, 5000);
    return () => window.clearInterval(timer);
  }, []);
  const call = (run: (win: StaffWindow) => void) => readWorkingCrm<StaffWindow, void>(run);
  return (
    <details className="rp-user">
      <summary
        className="rp-user-summary"
        onClick={(event) => {
          if (photo) return;
          if (!window.matchMedia("(max-width: 767px)").matches) return;
          event.preventDefault();
          pickOwnPhoto(setPhoto);
        }}
      >
        {photo ? (
          // The card stores the person's own photo. It is not a remote URL.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className="rp-user-photo" />
        ) : (
          <button
            type="button"
            className="rp-user-photo rp-user-photo-empty"
            aria-label="Добавить фото"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              pickOwnPhoto(setPhoto);
            }}
          >
            {PHOTO_CAMERA}
            <span className="rp-user-photo-add">Добавить фото</span>
          </button>
        )}
        <span className="rp-user-text">
          <b>{name || "Сотрудник"}</b>
          <small>{roleLabel}</small>
        </span>
      </summary>
      <div className="rp-user-menu">
        <button type="button" className="rp-user-menu-phone" onClick={() => window.dispatchEvent(new Event("rp-crm-open-menu"))}>Открыть меню</button>
        <button type="button" onClick={() => pickOwnPhoto(setPhoto)}>{photo ? "Заменить фото" : "Добавить фото"}</button>
        <button type="button" onClick={() => call((win) => win.toggleNotifySound?.())}>{soundOn ? "Выключить звук уведомлений" : "Включить звук уведомлений"}</button>
        <button
          type="button"
          onClick={() => {
            void runInWorkingCrm<StaffWindow, string | null>(
              (win) => typeof win.crmToggleUiLanguage === "function",
              (win) => win.crmToggleUiLanguage?.() ?? null,
            ).then((next) => {
              if (next === "en" || next === "ru") setLang(next);
            });
          }}
        >
          Язык: {lang === "en" ? "EN" : "RU"}
        </button>
        <button type="button" onClick={() => setHolidayLogoEnabled(!holidayOn)}>{holidayOn ? "Выключить праздничный логотип" : "Включить праздничный логотип"}</button>
        {role === "owner" ? <button type="button" onClick={() => call((win) => win.openRoleTesting?.())}>Проверка ролей</button> : null}
        <LogoutButton className="w-full" />
      </div>
    </details>
  );
}

/** Each screen puts its own «+» in the top bar. A working section already has its action in the page, so the shell does not add a second «+ Создать проект». */

function ToolsSlot() {
  const bar = useTopBar();
  const setTools = bar?.setTools;
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    setTools?.(node);
  }, [setTools, node]);
  return <div ref={setNode} className="rp-topbar-tools" />;
}

function MenuToolsSlot() {
  const bar = useTopBar();
  const setMenuTools = bar?.setMenuTools;
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    setMenuTools?.(node);
  }, [setMenuTools, node]);
  return <div ref={setNode} className="rp-menu-reload" />;
}

function SideSnow() {
  return (
    <span className="rp-side-snow" aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <i key={index} style={{ insetInlineStart: `${4 + index * 8}%`, animationDelay: `${-index * 0.45}s` }} />
      ))}
      <i className="is-still" style={{ insetInlineStart: "22%", top: "18%" }} />
      <i className="is-still" style={{ insetInlineStart: "48%", top: "6%" }} />
      <i className="is-still" style={{ insetInlineStart: "74%", top: "28%" }} />
    </span>
  );
}

/**
 * One frame for every screen of the new interface: the menu on the left on a
 * computer, a top bar with a bottom dock and a slide-out menu on a phone.
 */
export function CrmShell({ role, userName, children, preview = false }: { role: Role; userName: string; children: ReactNode; preview?: boolean }) {
  const pathname = usePathname() ?? "/crm";
  const logoSeason = useLivingLogoSeason();
  const holidayOn = useHolidayLogoEnabled();
  const [menuOpen, setMenuOpen] = useState(false);
  const [leavingPreview, setLeavingPreview] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  async function leavePreview() {
    setLeavingPreview(true); setPreviewError(false);
    try {
      const response = await fetch('/api/v1/team/preview', { method: 'DELETE' });
      if (!response.ok) throw new Error('preview exit failed');
      window.location.assign('/crm/team');
    } catch { setPreviewError(true); setLeavingPreview(false); }
  }
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [teamOffstaff, setTeamOffstaff] = useState(false);
  const [moneyTab, setMoneyTab] = useState<CrmMoneyTab>("overview");

  // The phone bar wraps the search onto a second row. The embedded workspace is
  // fixed, so it follows the bar's real height rather than the one-row fallback.
  useEffect(() => {
    const header = root?.querySelector("header.rp-crm-topbar");
    if (!header || !root) return;
    const apply = () => {
      const height = Math.ceil(header.getBoundingClientRect().height);
      if (height > 0) root.style.setProperty("--crm-header-offset", `${height}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(header);
    return () => observer.disconnect();
  }, [root, pathname]);

  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    const open = () => setMenuOpen(true);
    window.addEventListener("rp-crm-open-menu", open);
    return () => window.removeEventListener("rp-crm-open-menu", open);
  }, []);

  useEffect(() => {
    const sync = () => setTeamOffstaff(document.documentElement.dataset.rpTeamTab === "offstaff");
    sync();
    window.addEventListener("rp-crm-team-tab", sync);
    return () => window.removeEventListener("rp-crm-team-tab", sync);
  }, [pathname]);

  useEffect(() => {
    const sync = () => setMoneyTab(crmMoneyTab(document.documentElement.dataset.rpMoneyTab));
    sync();
    window.addEventListener("rp-crm-money-tab", sync);
    return () => window.removeEventListener("rp-crm-money-tab", sync);
  }, [pathname]);

  useEffect(() => {
    if ((role === "installer" || role === "measurer") && !pathname.startsWith("/crm/calendar")) window.location.replace("/legacy-crm");
  }, [role, pathname]);

  // Owner, 2026-12-18: no light text on a light field anywhere in the CRM, frames included.
  useEffect(() => guardFieldContrast(document), []);

  // A tap on a number field selects the value, so the next digit replaces it.
  useEffect(() => {
    const select = (event: FocusEvent) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement)) return;
      if (field.type !== "number" && field.inputMode !== "decimal" && field.inputMode !== "numeric") return;
      requestAnimationFrame(() => field.select());
    };
    document.addEventListener("focusin", select);
    return () => document.removeEventListener("focusin", select);
  }, []);

  // The working CRM asks to move to another screen of this frame (it opened a project, or left the card):
  // the address follows, so a project always lives at /crm/projects/<id> and never as a card in a card.
  const router = useRouter();
  useEffect(() => {
    const follow = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const href = crmNavigateTarget(event.data);
      // Calendar is a native screen. On browser Back the parked working
      // frame may still emit its old project hash after the top-level URL
      // has already returned to the calendar. It must not reopen that card.
      if (/^\/crm\/calendar\/?$/.test(window.location.pathname)) return;
      if (href && href !== window.location.pathname) router.push(href);
    };
    window.addEventListener("message", follow);
    return () => window.removeEventListener("message", follow);
  }, [router]);

  const sectionKey = pathname.match(/^\/crm\/section\/(\w+)\/?$/)?.[1] ?? "";
  // The short form lives on this address. The old intake window is not opened here.
  const embedKey = sectionKey === "newProject" ? "" : sectionKey;
  const section = embedKey ? crmSectionSrc(embedKey, role) : (crmProjectFrame(pathname) ?? crmAgentFrame(pathname) ?? crmTeamFrame(pathname, role, teamOffstaff) ?? crmMoneyFrame(pathname, role, moneyTab));

  const dock = dockFor(role);

  return (
    <RoleContext.Provider value={role}>
    <TopBarProvider>
    <div
      ref={setRoot}
      className="rp-crm min-h-dvh font-sans text-sm antialiased"
      data-rp-crm-role={role}
      // Owner, 2026-12-26: the installer's calendar is the owner's calendar «один в один», so on /crm/calendar
      // his screen takes the office look; everywhere else he keeps the installer look of #977.
      data-rp-crm-look={role === "installer" && pathname.startsWith("/crm/calendar") ? "office" : role}
      data-holiday={holidayOn ? logoSeason : "off"}
    >
      <aside className="rp-side-brand fixed inset-y-0 left-0 z-30 hidden flex-col lg:flex">
        <div className="rp-side-brand-head relative flex h-16 shrink-0 items-center px-4">
          {holidayOn && logoSeason === "newyear" ? <SideSnow /> : null}
          <Link href="/crm" aria-label="На главную">
            <LivingLogo season={logoSeason} variant="on-dark" enabled={holidayOn} />
          </Link>
        </div>
        <div className="rp-side-scroll flex-1 overflow-y-auto px-3 py-4">
          <NavGroups role={role} pathname={pathname} />
        </div>
      </aside>

      <header className="rp-crm-topbar sticky top-0 z-30 border-b">
        {preview ? <div data-crm-preview-banner role="status" className="bg-card flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-sm font-semibold">
          <span className="min-w-0 wrap-anywhere">Вы смотрите глазами: {userName}. Только просмотр — изменения не сохраняются.</span>
          <Button variant="outline" size="sm" disabled={leavingPreview} onClick={() => void leavePreview()}>{leavingPreview ? 'Выхожу…' : 'Выйти из просмотра'}</Button>
          {previewError ? <span role="alert" className="text-destructive text-xs">Не удалось выйти. Повторите попытку.</span> : null}
        </div> : null}
        <div className="rp-crm-topbar-inner min-w-0 items-center gap-2 sm:gap-3">
          <Button variant="ghost" size="icon" className="rp-menu-btn max-md:hidden lg:hidden" aria-label="Открыть меню" onClick={() => setMenuOpen(true)}>
            <MenuIcon className="size-5" />
          </Button>
          <Link href="/crm" className="rp-logo-link inline-flex min-w-0 items-center lg:hidden" aria-label="На главную">
            {/* The phone bar puts the logo in an off-white cell, so it is the real dark logo, never the white recolour. */}
            <LivingLogo season={logoSeason} variant="on-light" enabled={holidayOn} />
          </Link>
          <ToolsSlot />
          {role === "owner" && /^\/crm\/projects\/[^/]+\/?$/.test(pathname) && (
            <Link href={"/crm/clients/history/project?project="+encodeURIComponent(pathname.split("/")[3])}
              className="hidden md:inline-flex shrink-0 text-xs underline">История проекта</Link>
          )}
          <GlobalSearch />
          <div className="rp-theme-desk ml-auto hidden lg:block">
            <CrmThemeToggle />
          </div>
          <div className="rp-bar-end">
            <OfficeBar />
            {role === "owner" || role === "manager" ? <AgreementNotice role={role} /> : null}
            <UnreadBell className="shrink-0" />
            <UserChip name={userName} role={role} />
          </div>
        </div>
      </header>

      {role === "owner" || role === "manager" ? <CallbackReminder /> : null}

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" container={root} className="w-[86%] max-w-xs gap-0 p-0">
          <SheetHeader className="border-b">
            <SheetTitle>
              <LivingLogo season={logoSeason} variant="on-dark" enabled={holidayOn} />
            </SheetTitle>
            <SheetDescription>{userName ? `${userName} · ` : ""}{roleTitle(role)}</SheetDescription>
          </SheetHeader>
          <div className="rp-side-scroll flex-1 overflow-y-auto px-3 py-4">
            <NavGroups role={role} pathname={pathname} onNavigate={() => setMenuOpen(false)} />
          </div>
          <div className="flex flex-col gap-2 border-t p-3">
            <div className="flex min-h-11 items-center justify-between gap-3">
              <span className="text-sm font-semibold">Тема</span>
              <CrmThemeToggle />
            </div>
            <Button variant="outline" className="w-full" onClick={() => {
              setMenuOpen(false);
              if (pathname === "/crm/section/inbox") {
                readWorkingCrm<{ location: { hash: string }; parseHash?: () => void; render?: () => void }, void>((win) => {
                  if (win.location.hash !== "#/inbox") {
                    win.location.hash = "#/inbox";
                    return;
                  }
                  win.parseHash?.();
                  win.render?.();
                });
                return;
              }
              router.push("/crm/section/inbox");
            }}>
              Сообщения
            </Button>
            <Button variant="outline" className="w-full" onClick={() => { setMenuOpen(false); router.push("/crm/agent"); }}>
              Агент
            </Button>
            <MenuToolsSlot />
            <InstallAppButton onOpen={() => setMenuOpen(false)} />
            <LogoutButton className="w-full" />
          </div>
        </SheetContent>
      </Sheet>

      <WorkingSections src={section?.src ?? null} title={section?.title ?? "Раздел CRM"} visible={Boolean(section)} />
      <CrmAiAgent hidden={Boolean(section)} />

      <div className="rp-main-brand">
        {/* /crm/team keeps its tabs mounted while the staff frame opens and closes. */}
        {section && !/^\/crm\/team\/?$/.test(pathname) ? children : <main className="rp-crm-content">{children}</main>}
      </div>

      <nav
        className={cn("rp-crm-dock fixed inset-x-0 bottom-0 z-20 grid border-t pb-[env(safe-area-inset-bottom)] lg:hidden", role === "measurer" ? "grid-cols-6" : "grid-cols-5")}
        aria-label="Быстрый переход"
      >
        {dock.map((item) => {
          const active = crmNavActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <CrmLink
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={item.title}
              className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-0.5 text-center font-medium leading-tight whitespace-nowrap", role === "measurer" ? "text-[10px]" : "text-[11px]", active ? "text-primary" : "text-muted-foreground")}
            >
              <NavIcon item={item} Icon={Icon} size={26} />
              {"label" in item ? item.label : item.title}
            </CrmLink>
          );
        })}
        <button type="button" className="text-muted-foreground flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium" onClick={() => role === "installer" ? window.location.assign("/legacy-crm#/more") : role === "measurer" ? window.location.assign("/legacy-crm#/menu") : setMenuOpen(true)}>
          {role === "installer" ? <img src="/brand/menu/team.webp" alt="" aria-hidden="true" width={26} height={26} className="shrink-0" style={{ width: 26, height: 26 }} /> : <MenuIcon className="size-5" />}
          {role === "installer" || role === "measurer" ? "Ещё" : "Меню"}
        </button>
      </nav>
    </div>
    </TopBarProvider>
    </RoleContext.Provider>
  );
}
