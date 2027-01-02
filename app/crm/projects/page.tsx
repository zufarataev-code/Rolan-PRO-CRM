"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CheckIcon, LayoutGridIcon, ListIcon, TagIcon, Trash2Icon } from "lucide-react";
import { Popover } from "radix-ui";

import { Button } from "@/components/ui/button";
import { money, moneyShort } from "@/features/crm-shell/format";
import { DEFAULT_KANBAN_PERIOD, KANBAN_PERIOD_STORAGE, KANBAN_PERIOD_UNITS, kanbanPeriodQuery, normalizeKanbanPeriod, storedKanbanPeriod, type KanbanPeriod } from "@/features/crm-shell/kanban-period";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { periodChoiceKey, type PeriodChoice } from "@/features/crm-shell/project-period";
import { ProjectFilterBar } from "@/features/crm-shell/project-filter-bar";
import { useProjectFilter } from "@/features/crm-shell/use-project-filter";
import { QuickProjectButton } from "@/features/crm-shell/quick-project-button";
import { ProjectCard } from "@/features/crm-shell/project-card";
import type { CrmProjectCard, CrmProjectsBoard, CrmProjectTag } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmSearchQuery } from "@/features/crm-shell/top-bar";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { stageNeon } from "@/features/crm-shell/stage-neon";
import { tagChipStyle } from "@/features/crm-shell/tag-colour";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";
import { cn } from "@/lib/utils";

type Column = CrmProjectsBoard["columns"][number];

/** /crm/projects#bez-zamera opens the list with only the orders closed without a measurement. */
const WITHOUT_MEASURE_HASH = "bez-zamera";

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
        <ProjectCard key={card.id} card={card} stageColor={stageNeon(column.id, column.color)} />
      ))}
      {column.hidden > 0 ? (
        <p className="text-muted-foreground px-1 text-center text-xs">Ещё {column.hidden}</p>
      ) : null}
    </div>
  );
}

/** Owner, 2026-12-17: how many orders were closed without a measurement, for how much, and how often the client agrees. */
function WithoutMeasure({ stats, open, onOpen }: { stats: NonNullable<CrmProjectsBoard["withoutMeasure"]>; open: boolean; onOpen: () => void }) {
  return (
    <div className="rp-crm-surface mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-sm">
      <div className="min-w-0">
        <span className="font-semibold">Закрыто без замера: {stats.count} на {money(stats.sum)}</span>
        <span className="text-muted-foreground block text-xs">
          Согласовали {stats.agreed} на {money(stats.agreedSum)}
          {stats.conversionPct == null ? "" : `, это ${stats.conversionPct}%`}
          {stats.measuredConversionPct == null ? "" : `. С замером согласуют ${stats.measuredConversionPct}%`}
        </span>
      </div>
      {open ? null : <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={onOpen}>Открыть список</button>}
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
        <span key={index} className="border px-2 text-[11px] leading-5 font-bold whitespace-nowrap" style={tagChipStyle(tag.color)}>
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
                      className="inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-bold whitespace-nowrap disabled:opacity-60"
                      style={on ? { background: tag.color, borderColor: tag.color, color: "#fff" } : { color: tag.color, borderColor: tag.color }}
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
/**
 * Owner, 2026-12-17 (iPad): «выбрал режим список, и у меня не прогружаются проекты». Since 2026-12-14 the list
 * holds every closed project too, and each row carries its own tag editor, so the whole history was drawn at
 * once. The list now draws the first rows at once and the next ones as the person scrolls to them (or presses
 * «Показать ещё»); the search box still looks through every project.
 */
const LIST_PAGE = 60;

/** When a project was added (its card's createdAt); a card without one goes to the bottom. */
function projectAddedMs(card: CrmProjectCard): number {
  const at = card.createdAt ? Date.parse(card.createdAt) : NaN;
  return Number.isFinite(at) ? at : 0;
}

function ProjectList({ columns, canArchive, onArchive, tags }: { columns: Column[]; canArchive: boolean; onArchive: (card: CrmProjectCard) => void; tags: TagsApi }) {
  // Owner, 2026-12-18: «которых мы добавили недавно, они должны быть сверху» — the list is one line of projects,
  // the one added last on top, whatever its stage (a project made from a lead too).
  const allRows = useMemo(
    () => columns.flatMap((column) => column.cards.map((card) => ({ card, column }))).sort((a, b) => projectAddedMs(b.card) - projectAddedMs(a.card)),
    [columns],
  );
  const [limit, setLimit] = useState(LIST_PAGE);
  const [more, setMore] = useState<HTMLElement | null>(null);
  const rows = allRows.slice(0, limit);
  const left = allRows.length - rows.length;
  useEffect(() => {
    if (!more || left <= 0 || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setLimit((current) => current + LIST_PAGE);
    }, { rootMargin: "600px 0px" });
    observer.observe(more);
    return () => observer.disconnect();
  }, [more, left]);
  if (!allRows.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">Проектов нет.</p>;
  return (
    <>
    {/* Phone (Owner, 2026-11-28: «на телефоне заезжает за экран»): one card per project instead of a wide table. */}
    <ul className="flex flex-col gap-2 md:hidden">
      {rows.map(({ card, column }) => (
        <li key={card.id} className="bg-card flex items-start gap-2 rounded-xl border p-3">
          <div className="min-w-0 flex-1">
          <Link href={crmProjectOpenHref(card.id, "/crm/projects")} className="block">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b>{card.number}</b>
              {card.sla ? <span className="text-muted-foreground text-xs font-semibold">{card.sla}</span> : null}
              {card.sourceTag ? <span className="rounded-md border px-1.5 text-[11px] font-bold" style={{ color: card.sourceTag.color, borderColor: card.sourceTag.color }}>{card.sourceTag.label}{card.sourceTag.detail ? ` · ${card.sourceTag.detail}` : ""}</span> : null}
              <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs"><i className="size-2 rounded-full" style={{ background: column.color }} />{column.title}</span>
              {card.accent ? <Pill tone="muted">{card.accent.label}</Pill> : null}
              {card.notesCount ? <Pill>Заметки · {card.notesCount}</Pill> : null}
            </div>
            <div className="mt-1 font-medium break-words">{card.client}</div>
            {card.address ? <div className="text-muted-foreground text-xs break-words">{card.address}</div> : null}
            {card.sum > 0 || card.debt > 0 ? (
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs tabular-nums">
                {card.sum > 0 ? <span>{moneyShort(card.sum)}</span> : null}
                {card.debt > 0 ? <span className="text-destructive">{card.workDone ? "Долг" : "Остаток"} {moneyShort(card.debt)}</span> : null}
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
    {/* Owner, 2026-12-17 (iPad, «искривления»): the CRM lets long words break anywhere (overflow-wrap: anywhere),
        so the table squeezed «Следующий шаг» to one letter and every row grew a letter per line. The table keeps
        normal word breaks, headings on one line and a fixed least width per text column; a narrow screen scrolls
        the table sideways instead. */}
    <div className="bg-card overflow-x-auto rounded-xl border max-md:hidden" data-project-list>
      <table className="w-full min-w-[960px] text-sm [overflow-wrap:normal]">
        <thead className="text-muted-foreground text-xs">
          <tr className="text-left whitespace-nowrap">
            <th className="px-3 py-2 font-medium">Проект</th>
            <th className="min-w-[12rem] px-3 py-2 font-medium">Клиент · адрес</th>
            <th className="min-w-[11rem] px-3 py-2 font-medium">Тег</th>
            <th className="px-3 py-2 font-medium">Стадия</th>
            <th className="px-3 py-2 text-right font-medium">Сумма</th>
            <th className="px-3 py-2 text-right font-medium">Остаток</th>
            <th className="min-w-[14rem] px-3 py-2 font-medium">Следующий шаг</th>
            {canArchive ? <th className="px-3 py-2" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ card, column }) => (
            <tr key={card.id} className="border-t align-middle">
              <td className="px-3 py-2 whitespace-nowrap">
                <Link href={crmProjectOpenHref(card.id, "/crm/projects")} className="font-semibold">{card.number}</Link>
              </td>
              <td className="px-3 py-2">
                <div className="line-clamp-2 font-medium break-words">{card.client}</div>
                {card.address ? <div className="text-muted-foreground truncate text-xs" style={{ maxWidth: 320 }}>{card.address}</div> : null}
              </td>
              <td className="px-3 py-2">
                <TagChips card={card} api={tags} />
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full" style={{ background: column.color }} />{column.title}</span>
                {card.accent ? <div className="mt-0.5"><Pill tone="muted">{card.accent.label}</Pill></div> : null}
                {card.withoutMeasure ? <div className="mt-0.5"><Pill tone="info">Без замера</Pill></div> : null}
                {card.missing?.length ? <div className="mt-0.5" data-intake-gaps><Pill tone="warn">Не заполнено: {card.missing.join(", ")}</Pill></div> : null}
              </td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{card.sum > 0 ? moneyShort(card.sum) : ""}</td>
              <td className={cn("px-3 py-2 text-right tabular-nums whitespace-nowrap", card.debt > 0 && "text-destructive")}>{card.debt > 0 ? moneyShort(card.debt) : ""}</td>
              <td className="text-muted-foreground px-3 py-2 text-xs"><span className="line-clamp-2 break-words">{card.next}</span></td>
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
    {left > 0 ? (
      <div ref={setMore} className="flex justify-center py-3">
        <Button type="button" variant="outline" size="sm" onClick={() => setLimit((current) => current + LIST_PAGE)}>
          Показать ещё · {left}
        </Button>
      </div>
    ) : null}
    </>
  );
}

export default function CrmProjectsPage() {
  const { filter, setFilter, query: filterQuery, ready } = useProjectFilter();
  const [query] = useCrmSearchQuery();
  const [stage, setStage] = useState("");
  // Owner, 2026-11-27: a list beside the board, with «удалить проект» on each row.
  const [view, setView] = useState<"board" | "list">("board");
  const [kanbanPeriod, setKanbanPeriod] = useState<KanbanPeriod>(DEFAULT_KANBAN_PERIOD);
  const [viewReady, setViewReady] = useState(false);
  const listFilter = view === "list";
  const apiQuery = listFilter ? filterQuery : kanbanPeriodQuery(kanbanPeriod);
  const { data: result, error, loading, reload } = useCrmData<CrmProjectsBoard & { kanbanPeriod?: true }>(
    `/api/v1/crm-ui/projects${apiQuery ? `?${apiQuery}` : ""}`,
    { enabled: viewReady && (!listFilter || ready) },
  );
  // Never put the old range's totals under a newly selected range or reuse the
  // List's stage/tag-filtered response when switching back to the board.
  const data = listFilter
    ? result?.kanbanPeriod ? null : result
    : result?.kanbanPeriod && result.filter?.unit === kanbanPeriod.unit && result.filter?.offset === kanbanPeriod.offset ? result : null;
  const chooseKanbanPeriod = (next: PeriodChoice) => {
    const choice = normalizeKanbanPeriod(next);
    setKanbanPeriod(choice);
    try {
      window.localStorage.setItem(KANBAN_PERIOD_STORAGE, periodChoiceKey(choice));
    } catch {
      /* private mode */
    }
  };
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const router = useRouter();
  // Tags just set here, shown at once; the next answer of the server carries the same.
  const [tagEdits, setTagEdits] = useState<Record<string, TagsSaved>>({});
  const [tagList, setTagList] = useState<CrmProjectTag[] | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("crm.projects.view");
      if (saved === "list" || saved === "board") setView(saved);
      setKanbanPeriod(storedKanbanPeriod(window.localStorage.getItem(KANBAN_PERIOD_STORAGE)));
    } catch {
      /* private mode */
    }
    setViewReady(true);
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
    router.push(crmProjectOpenHref(card.id, "/crm/projects"));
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

  // A link may open one stage of the funnel: /crm/projects#install, or #bez-zamera.
  useEffect(() => {
    const fromHash = window.location.hash.replace("#", "");
    if (!fromHash) return;
    if (fromHash === WITHOUT_MEASURE_HASH) {
      setView("list");
      if (ready) setFilter({ withoutMeasure: true });
      return;
    }
    if (view === "list") {
      if (!ready) return;
      if (fromHash === "measure" || fromHash === "proposal" || fromHash === "install") setFilter({ stages: [fromHash] });
      else if (fromHash === "payment" || fromHash === "done") setFilter({ stages: ["complete"] });
      else setStage(fromHash);
      return;
    }
    // On the board the hash only chooses the phone column. It does not hide the other stages.
    setStage(fromHash === "complete" ? "done" : fromHash);
  }, [ready, setFilter, view]);

  // Period, stage and tags are applied on the server. Search stays on this screen.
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
  const activeCount = columns.flatMap(c=>c.cards).filter(card => !card.workDone &&
    (card.paid > 0 || ["proposal_accepted","production","installation_scheduled","installation_in_progress"].includes(card.stageCode ?? ""))).length;

  const canArchive = data?.user.role === "owner";

  return (
    <div className="crm-projects-skin" ref={(node) => setRoot(node?.closest<HTMLElement>(".rp-crm") ?? null)}>
      <PageHeader title="Проекты" sub={data ? `С авансом или в производстве · ${activeCount}` : "Воронка проектов"} loading={loading} onReload={() => void reload()}>
        <div className="rp-view-desk hidden bg-muted rounded-lg p-0.5 lg:inline-flex" role="tablist" aria-label="Вид">
          <button type="button" role="tab" aria-selected={view === "board"} onClick={() => chooseView("board")} className={cn("inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap", view === "board" ? "bg-card shadow-sm" : "text-muted-foreground")}>
            <LayoutGridIcon className="size-4" /> Доска
          </button>
          <button type="button" role="tab" aria-selected={view === "list"} onClick={() => chooseView("list")} className={cn("inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap", view === "list" ? "bg-card shadow-sm" : "text-muted-foreground")}>
            <ListIcon className="size-4" /> Список
          </button>
        </div>
        {/* The short form opens at once. The old window lived in the heavy working CRM and hung the phone. */}
        <Link href="/crm/materials" className="hidden text-sm font-semibold lg:inline">Ожидают материал</Link>
        <QuickProjectButton className="rp-create">Новый проект</QuickProjectButton>
      </PageHeader>
      <LoadError message={error} />
      <div className="rp-phone-view mb-3 rounded-lg p-0.5" role="tablist" aria-label="Вид списка">
        <button type="button" role="tab" aria-selected={view === "board"} onClick={() => chooseView("board")} className={cn("min-h-11 flex-1 rounded-md px-3 text-sm font-semibold", view === "board" ? "bg-card" : "text-muted-foreground")}>Доска</button>
        <button type="button" role="tab" aria-selected={view === "list"} onClick={() => chooseView("list")} className={cn("min-h-11 flex-1 rounded-md px-3 text-sm font-semibold", view === "list" ? "bg-card" : "text-muted-foreground")}>Список</button>
      </div>
      {view === "board" && viewReady ? (
        <div className="mb-3">
          <PeriodBar
            value={kanbanPeriod}
            onChange={chooseKanbanPeriod}
            units={KANBAN_PERIOD_UNITS}
            label="Создание, замер или монтаж • Лос-Анджелес"
            caption="Проекты · LA"
            range={data?.filter?.label ?? (kanbanPeriod.unit === "all" ? "Всё время" : "Загрузка…")}
            count={data?.filter?.periodCounts[kanbanPeriod.unit]}
          />
        </div>
      ) : null}
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <>
          {data.withoutMeasure?.count ? (
            <WithoutMeasure
              stats={data.withoutMeasure}
              open={view === "list" && filter.withoutMeasure}
              onOpen={() => { chooseView("list"); setFilter({ withoutMeasure: true }); }}
            />
          ) : null}
          {view === "list" ? <ProjectFilterBar filter={filter} onChange={setFilter} counts={data.filter} tags={tagList ?? data.tagList ?? []} /> : null}
          <Link href="/crm/materials" className="mb-3 inline-flex text-sm font-semibold lg:hidden">Ожидают материал</Link>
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
              <section className="rp-crm-surface rp-kanban-col rounded-xl border p-3" style={{ "--col": selected.color } as CSSProperties}>
                <ColumnHead column={selected} />
                <ColumnCards column={selected} />
              </section>
            ) : null}
          </div>

          {/* On narrower desktop windows only the board scrolls horizontally. */}
          <div className={cn("flex gap-2 overflow-x-auto pb-3 [scrollbar-width:thin] max-lg:hidden", view === "list" && "lg:hidden")}>
            {columns.map((column) => (
              <section key={column.id} id={column.id} className="rp-crm-surface rp-kanban-col min-w-[164px] flex-1 basis-0 rounded-xl border p-2" style={{ "--col": column.color } as CSSProperties}>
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
