"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BriefcaseIcon, MailIcon, SparklesIcon, UserIcon, UserRoundIcon, UsersIcon, ZapIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CrmTaskRow, CrmTasks } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { CrmPeriodFilter, useCrmPeriod } from "@/features/crm-shell/period-filter";
import { rowsInProjectPeriod } from "@/features/crm-shell/project-period";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import type { LeadCallMode } from "@/features/crm-shell/lead-call";
import { leadHref, mailHref, projectHref } from "@/features/crm-shell/task-links";
import { TaskCallButton, useOpenClient } from "@/features/crm-shell/task-call";
import { cn } from "@/lib/utils";

/** The working «Задачи» section: adding, ticking off, assigning and reminders still live there. */
const LEGACY_TASKS = "/crm/section/tasks";

type Bucket = "overdue" | "today" | "later" | "nodate";
const BUCKETS: Array<{ id: Bucket; title: string }> = [
  { id: "overdue", title: "Просрочено" },
  { id: "today", title: "Сегодня" },
  { id: "later", title: "Позже" },
  { id: "nodate", title: "Без даты" },
];

function bucketOf(task: CrmTaskRow, today: string): Bucket {
  if (!task.dueKey) return "nodate";
  if (task.dueKey < today) return "overdue";
  if (task.dueKey === today) return "today";
  return "later";
}

function dueLabel(task: CrmTaskRow) {
  if (!task.dueKey) return "";
  const day = new Date(`${task.dueKey}T00:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}${task.time ? `, ${task.time}` : ""}`;
}

/** A chip that opens what the task is about. */
const LINK_CHIP = "bg-card hover:bg-muted inline-flex min-h-11 max-w-full md:min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold";

/**
 * Owner, 2026-12-19: «в задачах пишется, что нужно сделать, но нет ссылки на клиента. В задаче, если написано
 * позвонить клиенту, то тут уже логично нужно нажать и перейти». The client, lead and project open from the row,
 * and a task with a phone has «Позвонить».
 */
function TaskRow({ task, overdue, callMode, openClient }: { task: CrmTaskRow; overdue?: boolean; callMode: LeadCallMode | null; openClient: (clientId: string) => void }) {
  const callable = !task.done && Boolean(task.phone);
  return (
    <article className={cn("bg-card min-w-0 rounded-lg border p-3 shadow-xs", overdue && "border-destructive/40")}>
      <div className="flex items-start justify-between gap-2">
        <b className={cn("min-w-0 text-sm break-words", task.done && "text-muted-foreground line-through")}>{task.title}</b>
        {task.dueKey ? <span className={cn("shrink-0 text-xs font-semibold tabular-nums", overdue ? "text-destructive" : "text-muted-foreground")}>{dueLabel(task)}</span> : null}
      </div>
      <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="flex items-center gap-1">
          <UserIcon className="size-3.5" />
          {task.responsible || "не назначен"}
        </span>
        {task.team.length ? (
          <span className="flex min-w-0 items-center gap-1">
            <UsersIcon className="size-3.5 shrink-0" />
            <span className="truncate">{task.team.join(", ")}</span>
          </span>
        ) : null}
      </div>
      {task.client || task.leadId || task.mailMessageId || task.project || task.prospect || task.agent || task.mine ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {task.mine ? <Pill tone="ok">Моя</Pill> : null}
          {task.mailMessageId ? (
            <Link className={LINK_CHIP} href={mailHref(task.mailMessageId)} title="Открыть письмо в «Почте»" data-testid="task-mail">
              <MailIcon className="size-3.5 shrink-0" />
              <span className="truncate">Открыть письмо</span>
            </Link>
          ) : null}
          {task.client && task.clientId ? (
            <button type="button" className={LINK_CHIP} onClick={() => openClient(task.clientId)} title="Открыть клиента">
              <UserRoundIcon className="size-3.5 shrink-0" />
              <span className="truncate">{task.client}</span>
            </button>
          ) : null}
          {task.leadId ? (
            <Link className={LINK_CHIP} href={leadHref(task.leadId)} title="Открыть лида">
              <ZapIcon className="size-3.5 shrink-0" />
              <span className="truncate">{task.client ? "Лид" : "Открыть лида"}</span>
            </Link>
          ) : null}
          {task.project ? (
            task.project.open ? (
              <Link className={LINK_CHIP} href={projectHref(task.project.id)} title="Открыть проект">
                <BriefcaseIcon className="size-3.5 shrink-0" />
                <span className="truncate">{task.project.label}</span>
              </Link>
            ) : (
              <Pill tone="info">{task.project.label}</Pill>
            )
          ) : null}
          {task.prospect ? <Pill tone="warn">{task.prospect.name}</Pill> : null}
          {task.agent ? (
            <Pill tone="info">
              <SparklesIcon className="mr-1 size-3" />
              Агент Rolan PRO
            </Pill>
          ) : null}
        </div>
      ) : null}
      {task.notes ? <p className="text-muted-foreground mt-2 text-xs break-words">{task.notes}</p> : null}
      {callable ? (
        <div className="mt-2 flex">
          <TaskCallButton leadId={task.leadId} phone={task.phone} mode={callMode} strong={task.call} />
        </div>
      ) : null}
    </article>
  );
}

export default function CrmTasksPage() {
  const { data, error, loading, reload } = useCrmData<CrmTasks>("/api/v1/crm-ui/tasks");
  // How «Позвонить» goes for this user: through Zadarma or from the device.
  const callMode = useCrmData<LeadCallMode>("/api/v1/leads/call-mode", { pollMs: 300000 });
  const openClient = useOpenClient();
  // «Сегодня» is the viewer's own day, known only in the browser.
  const today = useViewerToday();
  const [mineOnly, setMineOnly] = useState(false);
  const [showDone, setShowDone] = useState(false);

  // Owner, 2026-12-17: «везде должны быть фильтра. День, неделя, месяц» — open tasks by their due day,
  // done ones by the day they were done.
  const openRows = useMemo(() => data?.open ?? [], [data]);
  const periodState = useCrmPeriod("tasks", openRows, (task) => task.dueKey);
  // The server sends up to 400 recent completions so a past week or month is not cut short; with no
  // period picked only the 20 newest are listed, as before.
  const doneRows = useMemo(() => {
    if (!data) return [];
    const rows = rowsInProjectPeriod(data.done, (task) => task.doneAt, periodState.choice.unit, periodState.choice.offset);
    return periodState.filtered ? rows : rows.slice(0, 20);
  }, [data, periodState.choice.unit, periodState.choice.offset, periodState.filtered]);

  const groups = useMemo(() => {
    const result: Record<Bucket, CrmTaskRow[]> = { overdue: [], today: [], later: [], nodate: [] };
    if (!data || !today) return result;
    for (const task of periodState.rows) {
      if (mineOnly && !task.mine) continue;
      result[bucketOf(task, today)].push(task);
    }
    return result;
  }, [data, today, mineOnly, periodState.rows]);

  const mineCount = periodState.rows.filter((task) => task.mine).length;
  const openCount = mineOnly ? mineCount : periodState.rows.length;

  return (
    <>
      <PageHeader title="Задачи" sub={data ? `Открыто: ${data.open.length}` : "Звонки, закупки, напоминания"} loading={loading || !today} onReload={() => void reload()}>
        <Button asChild className="rp-create">
          <Link href={LEGACY_TASKS}>+ Задача</Link>
        </Button>
      </PageHeader>
      <LoadError message={error} />
      {(!data && loading) || !today ? <LoadingBlock /> : null}
      {data && today ? (
        <>
          <CrmPeriodFilter state={periodState} label="Срок" />
          <div className="no-scrollbar -mx-3 mb-3 flex gap-2 overflow-x-auto px-3 pb-1 lg:mx-0 lg:px-0" role="tablist" aria-label="Чьи задачи">
            {[
              { id: false, title: "Все", count: periodState.rows.length },
              { id: true, title: "Мои", count: mineCount },
            ].map((chip) => {
              const active = chip.id === mineOnly;
              return (
                <button
                  key={chip.title}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMineOnly(chip.id)}
                  className={cn(
                    "flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold",
                    active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground",
                  )}
                >
                  {chip.title}
                  <span className={cn("tabular-nums", active ? "opacity-90" : "text-muted-foreground")}>{chip.count}</span>
                </button>
              );
            })}
          </div>

          {openCount ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {BUCKETS.filter((bucket) => groups[bucket.id].length).map((bucket) => (
                <section key={bucket.id} className="min-w-0">
                  <h2 className={cn("mb-2 flex items-center gap-2 px-1 text-sm font-bold", bucket.id === "overdue" && "text-destructive")}>
                    {bucket.title}
                    <span className="bg-muted text-muted-foreground rounded-full px-1.5 text-xs tabular-nums">{groups[bucket.id].length}</span>
                  </h2>
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                    {groups[bucket.id].map((task) => (
                      <TaskRow key={task.id} task={task} overdue={bucket.id === "overdue"} callMode={callMode.data} openClient={openClient} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">{periodState.filtered ? `За период «${periodState.title}» открытых задач нет` : mineOnly ? "У вас открытых задач нет" : "Открытых задач нет"}</p>
          )}

          {data.doneTotal && (!periodState.filtered || doneRows.length) ? (
            <section className="mt-5">
              <Button variant="ghost" size="sm" onClick={() => setShowDone((value) => !value)} aria-expanded={showDone}>
                {showDone ? "Скрыть выполненные" : `Выполненные: ${periodState.filtered ? doneRows.length : data.doneTotal}`}
              </Button>
              {showDone ? (
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 lg:grid-cols-2">
                  {doneRows.map((task) => (
                    <TaskRow key={task.id} task={task} callMode={callMode.data} openClient={openClient} />
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

        </>
      ) : null}
    </>
  );
}
