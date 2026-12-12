"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { type LucideIcon, CalendarDaysIcon, KanbanSquareIcon, LayoutDashboardIcon, MenuIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { CrmAiAgent } from "@/features/crm-shell/ai-agent";
import { LivingLogo, useLivingLogoSeason } from "@/features/crm-shell/living-logo";
import { crmNavActive, crmNavFor, crmAgentFrame, crmClientFrame, crmNavigateTarget, crmProjectFrame, crmSectionSrc, type CrmNavItem } from "@/features/crm-shell/nav";
import { clearProjectIntakeDrafts } from "@/features/crm-shell/project-intake-draft";
import { allFramesSaved, signedOut } from "@/features/crm-shell/logout";
import { saveWorkingFrame, WorkingSections } from "@/features/crm-shell/working-frame";
import { UnreadBell } from "@/features/crm-shell/unread-bell";
import { CrmThemeToggle } from "@/features/crm-shell/theme-toggle";
import { StaffIdentity } from "@/features/crm-shell/staff-identity";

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
      for (const frame of document.querySelectorAll("iframe")) {
        try { frame.contentWindow?.dispatchEvent(new Event("rolanpro-project-intake-signout")); } catch {}
      }
      clearProjectIntakeDrafts(window.localStorage);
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

/** Filled pictograms of familiar objects, shared by the sidebar and mobile dock. */
function NavigationGlyph({ href, fallback: Icon }: { href: string; fallback: LucideIcon }) {
  const motifs: Record<string, ReactNode> = {
    "/crm": <><path d="M2.5 11 12 3l9.5 8-2 2-1.5-1.3V21H6v-9.3L4.5 13Z" fill="currentColor"/><path d="M10.2 21v-6h3.6v6" fill="var(--crm-icon-bg)"/></>,
    "/crm/projects": <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3Z" fill="currentColor"/><path d="M3 11h18v8H3z" fill="var(--crm-glyph-shade)"/><path d="M7 15h7" stroke="var(--crm-icon-bg)" strokeWidth="1.7" strokeLinecap="round"/></>,
    "/crm/leads": <><path d="M6 4h9l5 5v11H4V6a2 2 0 0 1 2-2Z" fill="currentColor"/><path d="M15 4v5h5" fill="var(--crm-glyph-shade)"/><path d="M8 12h8m-8 4h5" stroke="var(--crm-icon-bg)" strokeWidth="1.7" strokeLinecap="round"/></>,
    "/crm/calendar": <><rect x="3" y="5" width="18" height="16" rx="2.5" fill="currentColor"/><path d="M8 3v4m8-4v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/><path d="M3 10h18M7 14h2m2 0h2m2 0h2M7 17h2m2 0h2" stroke="var(--crm-icon-bg)" strokeWidth="1.6" strokeLinecap="round"/></>,
    "/mail": <><rect x="3" y="5.5" width="18" height="13" rx="2.3" fill="currentColor"/><path d="m4 7 8 6 8-6" fill="var(--crm-glyph-shade)" stroke="var(--crm-icon-bg)" strokeWidth="1.4" strokeLinejoin="round"/></>,
    "/crm/clients": <><rect x="3" y="5" width="18" height="14" rx="2.5" fill="currentColor"/><circle cx="8" cy="10" r="2" fill="var(--crm-icon-bg)"/><path d="M5.4 15.6a2.6 2.6 0 0 1 5.2 0m2.8-5h4m-4 3.5h4" stroke="var(--crm-icon-bg)" strokeWidth="1.5" strokeLinecap="round"/></>,
    "/legacy-crm/control-center": <><rect x="3" y="5" width="18" height="13" rx="2" fill="currentColor"/><path d="M8 21h8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/><path d="m6 13 3-3 3 2 5-4" stroke="var(--crm-icon-bg)" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></>,
  };
  const glyph = motifs[href];
  return <span className="rp-crm-nav-icon" aria-hidden="true">{glyph
    ? <svg className="size-[19px]" viewBox="0 0 24 24">{glyph}</svg>
    : <Icon className="size-4" strokeWidth={2.2} />}</span>;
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
      <NavigationGlyph href={item.href} fallback={item.icon} />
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
  const section = sectionKey ? crmSectionSrc(sectionKey, role) : (crmProjectFrame(pathname) ?? crmClientFrame(pathname) ?? crmAgentFrame(pathname));
  const currentItem = crmNavFor(role).flatMap(({ items }) => items).find(({ href }) => crmNavActive(pathname, href));
  const sectionTitle = section?.title ?? currentItem?.title;

  const dock = [
    { title: "Главная", href: "/crm", icon: LayoutDashboardIcon },
    { title: "Проекты", href: "/crm/projects", icon: KanbanSquareIcon },
    { title: "Календарь", href: "/crm/calendar", icon: CalendarDaysIcon },
  ];

  return (
    <RoleContext.Provider value={role}>
    <div ref={setRoot} className="rp-crm min-h-dvh font-sans text-sm antialiased">
      <aside className="rp-side-brand fixed inset-y-0 left-0 z-30 hidden flex-col border-r lg:flex">
        <div className="flex h-15 shrink-0 items-center border-b px-5">
          <Link href="/crm" aria-label="На главную">
            <LivingLogo season={logoSeason} />
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <NavGroups role={role} pathname={pathname} />
        </div>
        <div className="flex flex-col gap-2 border-t p-3">
          {/* Owner, 2026-12-07: «зачем „Прежний интерфейс“, „Проверить пуш“ — они не имеют отношения к CRM как к
              функционалу». The menu keeps only the person and «Выйти»; phone pushes are switched on under the bell. */}
          <LogoutButton />
        </div>
      </aside>

      <header className="rp-crm-topbar sticky top-0 z-20 flex items-center border-b">
        <div className="rp-crm-topbar-inner flex min-w-0 items-center gap-1.5 sm:gap-3">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Открыть меню" onClick={() => setMenuOpen(true)}>
            <MenuIcon className="size-5" />
          </Button>
          <Link href="/crm" className="inline-flex min-w-0 items-center lg:hidden" aria-label="На главную">
            <LivingLogo season={logoSeason} />
          </Link>
          <span className="text-muted-foreground hidden truncate text-xs font-semibold lg:block">{sectionTitle}</span>
          <CrmThemeToggle className="ml-auto shrink-0" />
          <UnreadBell className="shrink-0" />
          <StaffIdentity name={userName} role={role} photo={userPhoto} />
        </div>
      </header>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" container={root} className="w-[86%] max-w-xs gap-0 p-0">
          <SheetHeader className="border-b">
            <SheetTitle>
              <LivingLogo season={logoSeason} />
            </SheetTitle>
            <SheetDescription>Разделы CRM</SheetDescription>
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
              <NavigationGlyph href={item.href} fallback={item.icon} />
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
