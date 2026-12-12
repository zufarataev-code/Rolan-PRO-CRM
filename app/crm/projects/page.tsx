"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CheckIcon, LayoutGridIcon, ListIcon, SearchIcon, TagIcon, Trash2Icon } from "lucide-react";
import { Popover } from "radix-ui";

import { Button } from "@/components/ui/button";
import { moneyShort } from "@/features/crm-shell/format";
import { ProjectCard } from "@/features/crm-shell/project-card";
import { projectIntakeDraftPresent } from "@/features/crm-shell/project-intake-draft";
import type { CrmProjectCard, CrmProjectsBoard, CrmProjectTag } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { cn } from "@/lib/utils";

type Column = CrmProjectsBoard["columns"][number];

function ColumnHead({ column }: { column: Column }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pb-2">
      <i className="size-2.5 shrink-0 rounded-full" style={{ background: column.color }} />
      <b className="min-w-0 text-sm">{column.title}</b>
      <span className="bg-muted text-muted-foreground rounded-full px-1.5 text-xs font-semibold tabular-nums">{column.count}</span>
      {column.sum > 0 ? <span className="text-muted-foreground ml-auto text-xs font-semibold tabular-nums">{moneyShort(column.sum)}</span> : null}
    </div>
  );
}

function ColumnCards({ column }: { column: Column }) {
  if (!column.cards.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">Пусто</p>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      {column.cards.map((card) => (
        <ProjectCard key={card.id} card={card} />
      ))}
      {column.hidden > 0 ? (
        <Button asChild variant="ghost" size="sm">
          <Link href="/crm/section/orders">Ещё {column.hidden} — все проекты</Link>
        </Button>
      ) : null}
    </div>
  );
}

type WorkingWindow = Window & {
  openArchiveProjectModal?: (id: string) => void;
  getOrder?: (id: string) => unknown;
};

/** What the working CRM answers after it has set a client's tags (private/legacy/production-stages.js). */
type TagsSaved = { tagIds: string[]; tags: CrmProjectTag[]; tagList: CrmProjectTag[] };
type TagsWindow = { projectTagsSet?: (id: string, ids: string[], newLabel?: string) => TagsSaved | null; getOrder?: (id: string) => unknown; cloudWorkspaceReady?: () => boolean };

type TagsApi = {
  list: CrmProjectTag[];
  root: HTMLElement | null;
  /** The whole new set of the project's tags, plus an own tag typed by hand. False when it was not saved. */
  save: (card: CrmProjectCard, ids: string[], newLabel?: string) => Promise<boolean>;
};

/**
 * The client's tags on a project (Owner, 2026-11-28: «напротив каждого проекта тег — не дозвонился…»).
 * Owner, 2026-12-06: «нажал на тег — у меня открывается страница старой версии» — the tags are chosen right
 * here, in a small window beside the project; no screen of the working CRM opens.
 */
function TagChips({ card, api }: { card: CrmProjectCard; api?: TagsApi }) {
  const tags = card.tags ?? [];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [own, setOwn] = useState("");
  const active = new Set(card.tagIds ?? []);

  const apply = async (ids: string[], newLabel?: string) => {
    if (!api || busy) return;
    setBusy(true);
    setFailed(false);
    const saved = await api.save(card, ids, newLabel);
    setBusy(false);
    setFailed(!saved);
    if (saved && newLabel) setOwn("");
  };
  const toggle = (id: string) => void apply(active.has(id) ? [...active].filter((item) => item !== id) : [...active, id]);
  const addOwn = () => {
    const label = own.trim();
    if (label) void apply([...active], label);
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-project-tags>
      {tags.map((tag, index) => (
        <span key={index} className="rp-kanban-project-tag rounded-full border px-2 text-[11px] leading-5 font-bold whitespace-nowrap" style={{ "--rp-project-tag": tag.color } as CSSProperties}>
          {tag.label}
        </span>
      ))}
      {api ? (
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={`Теги клиента: проект ${card.number}`}
              className="text-muted-foreground hover:text-primary hover:border-primary inline-flex min-h-6 items-center gap-1 rounded-full border border-dashed px-2 text-[11px]"
            >
              <TagIcon className="size-3" />
              {tags.length ? "изменить" : "тег"}
            </button>
          </Popover.Trigger>
          <Popover.Portal container={api.root}>
            <Popover.Content align="start" sideOffset={6} collisionPadding={12} className="bg-card text-foreground z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border p-3 shadow-lg" data-project-tags-editor>
              <div className="mb-2 text-sm font-semibold">
                Теги клиента <span className="text-muted-foreground font-normal">· {card.number}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {api.list.map((tag) => {
                  const on = active.has(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={busy}
                      aria-pressed={on}
                      onClick={() => toggle(tag.id)}
                      className="rp-kanban-project-tag inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-bold whitespace-nowrap disabled:opacity-60"
                      data-rp-project-tag-selected={on}
                      style={{ "--rp-project-tag": tag.color } as CSSProperties}
                    >
                      {on ? <CheckIcon className="size-3" /> : null}
                      {tag.label}
                    </button>
                  );
                })}
              </div>
              <form
                className="mt-3 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  addOwn();
                }}
              >
                <input
                  value={own}
                  onChange={(event) => setOwn(event.target.value)}
                  maxLength={40}
                  placeholder="Свой тег, например «Ремонт до весны»"
                  aria-label="Свой тег"
                  className="bg-background placeholder:text-muted-foreground h-9 min-w-0 flex-1 rounded-lg border px-2.5 text-sm outline-none"
                />
                <Button type="submit" variant="outline" size="sm" disabled={busy || !own.trim()}>
                  Добавить
                </Button>
              </form>
              <div className="mt-2 flex min-h-8 items-center justify-between gap-2">
                <span className={cn("text-xs", failed ? "text-destructive" : "text-muted-foreground")} role="status">
                  {busy ? "Сохраняю…" : failed ? "Не сохранилось — нажмите ещё раз" : "Сохраняется сразу"}
                </span>
                <Button type="button" size="sm" onClick={() => setOpen(false)}>
                  Готово
                </Button>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : null}
    </span>
  );
}

/** Every project in one table: number, client, the client's tag, stage, money, next step — and «В архив» for the owner. */
function ProjectList({ columns, canArchive, onArchive, tags }: { columns: Column[]; canArchive: boolean; onArchive: (card: CrmProjectCard) => void; tags: TagsApi }) {
  const rows = columns.flatMap((column) => column.cards.map((card) => ({ card, column })));
  if (!rows.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">Проектов нет.</p>;
  return (
    <>
    {/* Phone (Owner, 2026-11-28: «на телефоне заезжает за экран»): one card per project instead of a wide table. */}
    <ul className="flex flex-col gap-2 md:hidden">
      {rows.map(({ card, column }) => (
        <li key={card.id} className="bg-card flex items-start gap-2 rounded-xl border p-3">
          <div className="min-w-0 flex-1">
          <Link href={`/crm/projects/${encodeURIComponent(card.id)}`} className="block">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b>{card.number}</b>
              <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs"><i className="size-2 rounded-full" style={{ background: column.color }} />{column.title}</span>
              {card.accent ? <Pill tone="muted">{card.accent.label}</Pill> : null}
            </div>
            <div className="mt-1 font-medium break-words">{card.client}</div>
            {card.address ? <div className="text-muted-foreground text-xs break-words">{card.address}</div> : null}
            {card.sum > 0 || card.debt > 0 ? (
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs tabular-nums">
                {card.sum > 0 ? <span>{moneyShort(card.sum)}</span> : null}
                {card.debt > 0 ? <span className="text-destructive">Долг {moneyShort(card.debt)}</span> : null}
              </div>
            ) : null}
            {card.next ? <div className="text-muted-foreground mt-1 text-xs break-words">{card.next}</div> : null}
          </Link>
          <div className="mt-2"><TagChips card={card} api={tags} /></div>
          </div>
          {canArchive ? (
            <Button variant="ghost" size="sm" className="shrink-0" aria-label={`Удалить проект ${card.number} в архив`} onClick={() => onArchive(card)}>
              <Trash2Icon className="size-4" />
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
    <div className="bg-card overflow-x-auto rounded-xl border max-md:hidden">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr className="text-left">
            <th className="px-3 py-2 font-medium">Проект</th>
            <th className="px-3 py-2 font-medium">Клиент · адрес</th>
            <th className="px-3 py-2 font-medium">Тег</th>
            <th className="px-3 py-2 font-medium">Стадия</th>
            <th className="px-3 py-2 text-right font-medium">Сумма</th>
            <th className="px-3 py-2 text-right font-medium">Долг</th>
            <th className="px-3 py-2 font-medium">Следующий шаг</th>
            {canArchive ? <th className="px-3 py-2" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ card, column }) => (
            <tr key={card.id} className="border-t">
              <td className="px-3 py-2 whitespace-nowrap">
                <Link href={`/crm/projects/${encodeURIComponent(card.id)}`} className="font-semibold">{card.number}</Link>
              </td>
              <td className="px-3 py-2">
                <div className="font-medium">{card.client}</div>
                {card.address ? <div className="text-muted-foreground truncate text-xs" style={{ maxWidth: 320 }}>{card.address}</div> : null}
              </td>
              <td className="px-3 py-2">
                <TagChips card={card} api={tags} />
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: column.color }} />{column.title}</span>
                {card.accent ? <div className="mt-0.5"><Pill tone="muted">{card.accent.label}</Pill></div> : null}
              </td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{card.sum > 0 ? moneyShort(card.sum) : ""}</td>
              <td className={cn("px-3 py-2 text-right tabular-nums whitespace-nowrap", card.debt > 0 && "text-destructive")}>{card.debt > 0 ? moneyShort(card.debt) : ""}</td>
              <td className="text-muted-foreground px-3 py-2 text-xs">{card.next}</td>
              {canArchive ? (
                <td className="px-2 py-2 text-right">
                  <Button variant="ghost" size="sm" aria-label={`Удалить проект ${card.number} в архив`} onClick={() => onArchive(card)}>
                    <Trash2Icon className="size-4" />
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

export default function CrmProjectsPage() {
  const { data, error, loading, reload } = useCrmData<CrmProjectsBoard>("/api/v1/crm-ui/projects");
  const [query, setQuery] = useState("");
  const [hasIntakeDraft, setHasIntakeDraft] = useState(false);
  const employeeId = data?.user.id ?? "";
  useEffect(() => {
    const refresh = () => setHasIntakeDraft(projectIntakeDraftPresent(window.localStorage, employeeId));
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("rolanpro-project-intake-change", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("rolanpro-project-intake-change", refresh);
    };
  }, [employeeId]);
  const [stage, setStage] = useState("");
  // Owner, 2026-11-27: a list beside the board, with «удалить проект» on each row.
  const [view, setView] = useState<"board" | "list">("board");
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const router = useRouter();
  // Tags just set here, shown at once; the next answer of the server carries the same.
  const [tagEdits, setTagEdits] = useState<Record<string, TagsSaved>>({});
  const [tagList, setTagList] = useState<CrmProjectTag[] | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("crm.projects.view");
      if (saved === "list" || saved === "board") setView(saved);
    } catch {
      /* private mode */
    }
  }, []);
  const chooseView = (next: "board" | "list") => {
    setView(next);
    try {
      window.localStorage.setItem("crm.projects.view", next);
    } catch {
      /* private mode */
    }
  };

  // A fresh answer of the server already carries every tag saved here.
  useEffect(() => setTagEdits({}), [data]);

  // The client's tags are set in the working CRM that is already open behind this screen (one place that
  // saves), without showing it: no second copy of the CRM is loaded and no other page opens.
  const saveTags = async (card: CrmProjectCard, ids: string[], newLabel?: string) => {
    const saved = await runInWorkingCrm<TagsWindow, TagsSaved | null>(
      // Not the copy kept on the device: the server's data must be loaded, or the tag would be lost.
      (win) => typeof win.projectTagsSet === "function" && win.cloudWorkspaceReady?.() === true && Boolean(win.getOrder?.(card.id)),
      (win) => win.projectTagsSet?.(card.id, ids, newLabel) ?? null,
    );
    if (!saved) return false;
    setTagEdits((current) => ({ ...current, [card.id]: saved }));
    setTagList(saved.tagList);
    return true;
  };

  // Deleting is the working CRM's own «Удалить проект в архив» (owner only, with a reason, restorable). Owner,
  // 2026-12-08: one CRM — its window opens over the project's own card in the one working CRM of the visit,
  // not in a second copy of the CRM loaded into a side panel. Once archived, the card returns to this list.
  const archive = (card: CrmProjectCard) => {
    router.push(`/crm/projects/${encodeURIComponent(card.id)}`);
    void runInWorkingCrm<WorkingWindow, void>(
      (win) => {
        let shown = "";
        try { shown = decodeURIComponent(win.location.hash); } catch { return false; }
        return shown === `#/order/${card.id}` && win.document.querySelector(".app-shell")?.getAttribute("data-view") === "orderDetails"
          && typeof win.openArchiveProjectModal === "function" && Boolean(win.getOrder?.(card.id));
      },
      (win) => win.openArchiveProjectModal?.(card.id),
      60000,
    ).then((done) => {
      // This screen has already given way to the project's card, so the person is told there.
      if (done === null) window.alert("Рабочая CRM не успела открыться. Нажмите «Удалить в архив» ещё раз.");
    });
  };

  // The main screen links to a stage of the funnel: /crm/projects#install.
  useEffect(() => {
    const fromHash = window.location.hash.replace("#", "");
    if (fromHash) setStage(fromHash);
  }, []);

  const columns = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!data) return [];
    const all = data.columns.map((column) => ({
      ...column,
      cards: column.cards.map((card) => (tagEdits[card.id] ? { ...card, tagIds: tagEdits[card.id].tagIds, tags: tagEdits[card.id].tags } : card)),
    }));
    if (!needle) return all;
    return all.map((column) => {
      const cards = column.cards.filter((card) => `${card.client} ${card.number} ${card.address}`.toLowerCase().includes(needle));
      return { ...column, cards, count: cards.length, sum: cards.reduce((sum, card) => sum + card.sum, 0), hidden: 0 };
    });
  }, [data, query, tagEdits]);

  const selected = columns.find((column) => column.id === stage) ?? columns.find((column) => column.count > 0) ?? columns[0];
  const activeCount = columns.filter((column) => column.id !== "done").reduce((sum, column) => sum + column.count, 0);

  const canArchive = data?.user.role === "owner";

  return (
    <div ref={(node) => setRoot(node?.closest<HTMLElement>(".rp-crm") ?? null)}>
      <PageHeader title="Проекты" sub={data ? `В работе: ${activeCount}` : "Воронка проектов"} loading={loading} onReload={() => void reload()}>
        <div className="bg-muted inline-flex rounded-lg p-0.5" role="tablist" aria-label="Вид">
          <button type="button" role="tab" aria-selected={view === "board"} onClick={() => chooseView("board")} className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium", view === "board" ? "bg-card shadow-sm" : "text-muted-foreground")}>
            <LayoutGridIcon className="size-4" /> Доска
          </button>
          <button type="button" role="tab" aria-selected={view === "list"} onClick={() => chooseView("list")} className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium", view === "list" ? "bg-card shadow-sm" : "text-muted-foreground")}>
            <ListIcon className="size-4" /> Список
          </button>
        </div>
        {/* Owner, 2026-12-06: «жму „Новый проект“ — он меня кидает на канбан, где я снова должен нажать». The
            button opens the new-project window itself. */}
        {!hasIntakeDraft ? <Button asChild><Link href="/crm/section/newProject">Новый проект</Link></Button> : null}
      </PageHeader>
      {hasIntakeDraft ? (
        <section aria-label="Черновик проекта" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-500/60 bg-red-50 px-4 py-3 text-red-950 dark:bg-red-950 dark:text-red-50">
          <p className="text-sm font-semibold">Незавершённый проект · черновик на этом устройстве</p>
          <Link href="/crm/section/newProject" className="inline-flex min-h-10 items-center rounded-md bg-red-700 px-3 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600">
            Продолжить заполнение проекта
          </Link>
        </section>
      ) : null}
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <>
          <label className="rp-crm-surface focus-within:ring-ring/40 mb-4 flex h-11 items-center gap-2 rounded-lg border px-3 focus-within:ring-[3px] lg:max-w-sm">
            <SearchIcon className="text-muted-foreground size-4 shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Клиент, номер или адрес"
              aria-label="Поиск проекта"
              className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>

          {view === "list" ? (
            <ProjectList columns={columns} canArchive={canArchive} onArchive={archive} tags={{ list: tagList ?? data.tagList ?? [], root, save: saveTags }} />
          ) : null}

          {/* Phone: stages as a row of chips, one stage on the screen at a time. */}
          <div className={cn("lg:hidden", view === "list" && "hidden")}>
            <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1" role="tablist" aria-label="Этапы воронки">
              {columns.map((column) => {
                const active = column.id === selected?.id;
                return (
                  <button
                    key={column.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStage(column.id)}
                    className={cn(
                      "flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold",
                      active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground",
                    )}
                  >
                    <i className="size-2 rounded-full" style={{ background: active ? "currentColor" : column.color }} />
                    {column.title}
                    <span className={cn("tabular-nums", active ? "opacity-90" : "text-muted-foreground")}>{column.count}</span>
                  </button>
                );
              })}
            </div>
            {selected ? (
              <section className="rp-crm-surface rounded-xl border p-3">
                <ColumnHead column={selected} />
                <ColumnCards column={selected} />
              </section>
            ) : null}
          </div>

          {/* On narrower desktop windows only the board scrolls horizontally. */}
          <div className={cn("flex gap-2 overflow-x-auto pb-3 [scrollbar-width:thin] max-lg:hidden", view === "list" && "lg:hidden")}>
            {columns.map((column) => (
              <section key={column.id} id={column.id} className="rp-crm-surface min-w-[164px] flex-1 basis-0 rounded-xl border p-2" style={{ borderTop: `3px solid ${column.color}` }}>
                <ColumnHead column={column} />
                <ColumnCards column={column} />
              </section>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
