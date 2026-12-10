"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { CalendarDaysIcon, KanbanSquareIcon, LayoutDashboardIcon, MenuIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { CrmAiAgent } from "@/features/crm-shell/ai-agent";
import { LivingLogo, useLivingLogoSeason } from "@/features/crm-shell/living-logo";
import { crmNavActive, crmNavFor, crmAgentFrame, crmNavigateTarget, crmProjectFrame, crmSectionSrc, type CrmNavItem } from "@/features/crm-shell/nav";
import { allFramesSaved, signedOut } from "@/features/crm-shell/logout";
import { saveWorkingFrame, WorkingSections } from "@/features/crm-shell/working-frame";
import { UnreadBell } from "@/features/crm-shell/unread-bell";
import { EmployeeAvatar } from "@/features/crm-shell/employee-avatar";
import { CrmColorIcon } from "@/features/crm-shell/color-icon";
import { CrmThemeToggle } from "@/features/crm-shell/theme-toggle";

type Role = "owner" | "manager";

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

function NavLink({ item, pathname, onNavigate }: { item: CrmNavItem; pathname: string; onNavigate?: () => void }) {
  const active = crmNavActive(pathname, item.href);
  // Every section opens the same way — inside this frame, whether it is already redrawn or not.
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "rp-crm-nav-link flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        !active && "text-foreground/80 hover:bg-accent hover:text-accent-foreground",
      )}
    >
      <CrmColorIcon href={item.href} fallback={item.icon} />
      <span className="truncate">{item.title}</span>
    </Link>
  );
}

function NavGroups({ role, pathname, onNavigate }: { role: Role; pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-5" aria-label="Разделы CRM">
      {crmNavFor(role).map((group) => (
        <div key={group.title} className="flex flex-col gap-1">
          <div className="text-muted-foreground px-3 text-[11px] font-semibold tracking-[0.12em] uppercase">{group.title}</div>
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
    </nav>
  );
}

/**
 * One frame for every screen of the new interface: the menu on the left on a
 * computer, a top bar with a bottom dock and a slide-out menu on a phone.
 */
export function CrmShell({ role, userName, userPhoto, children }: { role: Role; userName: string; userPhoto?: string | null; children: ReactNode }) {
  const pathname = usePathname() ?? "/crm";
  const logoSeason = useLivingLogoSeason();
  const [menuOpen, setMenuOpen] = useState(false);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => setMenuOpen(false), [pathname]);

  // The working CRM asks to move to another screen of this frame (it opened a project, or left the card):
  // the address follows, so a project always lives at /crm/projects/<id> and never as a card in a card.
  const router = useRouter();
  useEffect(() => {
    const follow = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const href = crmNavigateTarget(event.data);
      if (href && href !== window.location.pathname) router.push(href);
    };
    window.addEventListener("message", follow);
    return () => window.removeEventListener("message", follow);
  }, [router]);

  const sectionKey = pathname.match(/^\/crm\/section\/(\w+)\/?$/)?.[1] ?? "";
  // A project's card is the working CRM's own card, shown in the same frame as a section (Owner, 2026-12-08).
  const section = sectionKey ? crmSectionSrc(sectionKey, role) : (crmProjectFrame(pathname) ?? crmAgentFrame(pathname));
  const currentItem = crmNavFor(role).flatMap(({ items }) => items).find(({ href }) => crmNavActive(pathname, href));
  const sectionTitle = section?.title ?? currentItem?.title;

  const dock = [
    { title: "Главная", href: "/crm", icon: LayoutDashboardIcon },
    { title: "Проекты", href: "/crm/projects", icon: KanbanSquareIcon },
    { title: "Календарь", href: "/crm/calendar", icon: CalendarDaysIcon },
  ];

  return (
    <RoleContext.Provider value={role}>
    <div ref={setRoot} className="rp-crm min-h-dvh font-sans text-sm antialiased" data-rp-panoramic-home={pathname === "/crm" ? "" : undefined}>
      <aside className="rp-side-brand fixed inset-y-0 left-0 z-30 hidden flex-col border-r lg:flex">
        <div className="rp-home-brand flex shrink-0 items-center border-b px-5">
          <Link href="/crm" aria-label="На главную">
            <LivingLogo season={logoSeason} />
          </Link>
          <span className="rp-home-brand-label" aria-hidden="true">CRM</span>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <NavGroups role={role} pathname={pathname} />
          {pathname === "/crm" && <Link href="/crm/section/servicePricing" className="rp-home-promo"><b>Smart Film<br/>PDLC</b><span>Control Privacy &amp; Light</span></Link>}
        </div>
        <div className="flex flex-col gap-2 border-t p-3">
          <LogoutButton />
        </div>
      </aside>

      <header className="rp-crm-topbar z-20 flex items-center border-b">
        <div className="rp-crm-topbar-inner flex min-w-0 items-center gap-2 sm:gap-3">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Открыть меню" onClick={() => setMenuOpen(true)}>
            <MenuIcon className="size-5" />
          </Button>
          <Link href="/crm" className="inline-flex min-w-0 items-center lg:hidden" aria-label="На главную">
            <LivingLogo season={logoSeason} />
          </Link>
          <span className="text-muted-foreground hidden truncate text-xs font-semibold lg:block">{sectionTitle}</span>
          <CrmThemeToggle className="ml-auto shrink-0" />
          <UnreadBell className="shrink-0" />
          <div className="rp-topbar-account" data-crm-account title={userName || "Сотрудник"}><EmployeeAvatar name={userName} photo={userPhoto} size={28} /><span className="truncate">{userName || "Сотрудник"}</span></div>
        </div>
      </header>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" container={root} className="w-[86%] max-w-xs gap-0 p-0">
          <SheetHeader className="border-b">
            <SheetTitle>
              <LivingLogo season={logoSeason} />
            </SheetTitle>
            <SheetDescription className="sr-only">Разделы CRM</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-3 py-4">
            <NavGroups role={role} pathname={pathname} onNavigate={() => setMenuOpen(false)} />
          </div>
          <div className="flex flex-col gap-2 border-t p-3">
            <InstallAppButton onOpen={() => setMenuOpen(false)} />
            <LogoutButton className="w-full" />
          </div>
        </SheetContent>
      </Sheet>

      <WorkingSections src={section?.src ?? null} title={section?.title ?? "Раздел CRM"} visible={Boolean(section)} />
      <CrmAiAgent hidden={Boolean(section)} />

      <div className="rp-main-brand">
        {section ? children : <main className="rp-crm-content">{children}</main>}
      </div>

      <nav
        className="rp-crm-dock fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Быстрый переход"
      >
        {dock.map((item) => {
          const active = crmNavActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn("flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}
            >
              <CrmColorIcon href={item.href} fallback={item.icon} size={22} />
              {item.title}
            </Link>
          );
        })}
        <button type="button" className="text-muted-foreground flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium" onClick={() => setMenuOpen(true)}>
          <MenuIcon className="size-5" />
          Меню
        </button>
      </nav>
    </div>
    </RoleContext.Provider>
  );
}
