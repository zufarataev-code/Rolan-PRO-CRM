"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { CrmTaskRow, CrmTasks } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { CrmPeriodFilter, useCrmPeriod } from "@/features/crm-shell/period-filter";
import { rowsInProjectPeriod } from "@/features/crm-shell/project-period";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import type { LeadCallMode } from "@/features/crm-shell/lead-call";
import { tasksVariantOf } from "@/features/crm-shell/task-kind";
import { TasksBoard, TasksReviewBar, type TaskBucket } from "@/features/crm-shell/tasks-board";
import { cn } from "@/lib/utils";

/** The working «Задачи» section: adding, ticking off, assigning and reminders still live there. */
const LEGACY_TASKS = "/crm/section/tasks";

const BUCKETS: Array<{ id: Exclude<TaskBucket, "done">; title: string }> = [
  { id: "overdue", title: "Просрочено" },
  { id: "today", title: "Сегодня" },
  { id: "later", title: "Позже" },
  { id: "nodate", title: "Без даты" },
];

function bucketOf(task: CrmTaskRow, today: string): Exclude<TaskBucket, "done"> {
  if (!task.dueKey) return "nodate";
  if (task.dueKey < today) return "overdue";
  if (task.dueKey === today) return "today";
  return "later";
}

function CrmTasksScreen() {
  const { data, error, loading, reload } = useCrmData<CrmTasks>("/api/v1/crm-ui/tasks");
  const callMode = useCrmData<LeadCallMode>("/api/v1/leads/call-mode", { pollMs: 300000 });
  const today = useViewerToday();
  const [mineOnly, setMineOnly] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const params = useSearchParams();
  const variantParam = params.get("tasksVariant");
  const variant = tasksVariantOf(variantParam);

  const openRows = useMemo(() => data?.open ?? [], [data]);
  const periodState = useCrmPeriod("tasks", openRows, (task) => task.dueKey);
  const doneRows = useMemo(() => {
    if (!data) return [];
    const rows = rowsInProjectPeriod(data.done, (task) => task.doneAt, periodState.choice.unit, periodState.choice.offset);
    return periodState.filtered ? rows : rows.slice(0, 20);
  }, [data, periodState.choice.unit, periodState.choice.offset, periodState.filtered]);

  const groups = useMemo(() => {
    const result: Record<Exclude<TaskBucket, "done">, CrmTaskRow[]> = { overdue: [], today: [], later: [], nodate: [] };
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
    <div className="crm-tasks">
      <PageHeader title="Задачи" sub={data ? `Открыто: ${data.open.length}` : "Звонки, закупки, напоминания"} loading={loading || !today} onReload={() => void reload()}>
        <Button asChild className="rp-create">
          <Link href={LEGACY_TASKS}>+ Задача</Link>
        </Button>
      </PageHeader>
      <LoadError message={error} />
      {(!data && loading) || !today ? <LoadingBlock /> : null}
      {data && today ? (
        <>
          {variantParam ? <TasksReviewBar variant={variant} /> : null}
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
            <TasksBoard
              variant={variant}
              callMode={callMode.data}
              groups={BUCKETS.map((bucket) => ({ id: bucket.id, title: bucket.title, rows: groups[bucket.id] }))}
            />
          ) : (
            <p className="crm-tasks-empty">{periodState.filtered ? `За период «${periodState.title}» открытых задач нет` : mineOnly ? "У вас открытых задач нет" : "Открытых задач нет"}</p>
          )}

          {data.doneTotal && (!periodState.filtered || doneRows.length) ? (
            <section className="crm-tasks-done">
              <Button variant="ghost" size="sm" onClick={() => setShowDone((value) => !value)} aria-expanded={showDone}>
                {showDone ? "Скрыть выполненные" : `Выполненные: ${periodState.filtered ? doneRows.length : data.doneTotal}`}
              </Button>
              {showDone ? (
                <div className="mt-2">
                  <TasksBoard variant={variant} callMode={callMode.data} groups={[{ id: "done", title: "Выполненные", rows: doneRows }]} />
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export default function CrmTasksPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <CrmTasksScreen />
    </Suspense>
  );
}
