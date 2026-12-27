"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  ClipboardListIcon,
  MailIcon,
  PhoneIcon,
  RulerIcon,
  ShieldAlertIcon,
  TruckIcon,
  WrenchIcon,
} from "lucide-react";

import type { CrmTaskRow } from "@/features/crm-shell/types";
import { money } from "@/features/crm-shell/format";
import type { LeadCallMode } from "@/features/crm-shell/lead-call";
import { leadHref, projectHref } from "@/features/crm-shell/task-links";
import { TaskCallButton, useOpenClient } from "@/features/crm-shell/task-call";
import { TASK_KIND, directionTone, taskKindOf, type TaskKind, type TasksVariant } from "@/features/crm-shell/task-kind";

export type TaskBucket = "overdue" | "today" | "later" | "nodate" | "done";

const KIND_ICON: Record<TaskKind, typeof PhoneIcon> = {
  call: PhoneIcon,
  email: MailIcon,
  film: TruckIcon,
  measure: RulerIcon,
  install: WrenchIcon,
  claim: ShieldAlertIcon,
  other: ClipboardListIcon,
};

const STATUS_WORD: Record<TaskBucket, string> = {
  overdue: "Просрочено",
  today: "Сегодня",
  later: "Позже",
  nodate: "Без даты",
  done: "Готово",
};

function dueLabel(task: CrmTaskRow) {
  if (!task.dueKey) return "Без даты";
  const day = new Date(`${task.dueKey}T00:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}${task.time ? `, ${task.time}` : ""}`;
}

function KindChip({ kind }: { kind: TaskKind }) {
  const Icon = KIND_ICON[kind];
  return (
    <span className="crm-tasks-kind" data-kind={kind}>
      <Icon className="size-3.5" aria-hidden="true" />
      {TASK_KIND[kind].label}
    </span>
  );
}

function DirectionChips({ directions }: { directions: string[] }) {
  return (
    <>
      {directions.map((value) => {
        const tone = directionTone(value);
        if (!tone) return null;
        return (
          <span key={tone.key} className="crm-tasks-dir" data-dir={tone.key}>
            {tone.short}
          </span>
        );
      })}
    </>
  );
}

function TaskFacts({
  task,
  bucket,
  openClient,
}: {
  task: CrmTaskRow;
  bucket: TaskBucket;
  openClient: (clientId: string) => void;
}) {
  const kind = taskKindOf(task);
  return (
    <div className="crm-tasks-meta">
      <span className="crm-tasks-status" data-bucket={bucket === "done" ? "nodate" : bucket}>
        <i className="crm-tasks-dot" aria-hidden="true" />
        {STATUS_WORD[bucket]}
      </span>
      <KindChip kind={kind} />
      {task.client && task.clientId ? (
        <button type="button" className="crm-tasks-link" onClick={() => openClient(task.clientId)} title="Открыть клиента">
          {task.client}
        </button>
      ) : task.client ? (
        <span>{task.client}</span>
      ) : null}
      {task.leadId ? (
        <Link href={leadHref(task.leadId)} title="Открыть лида">
          Лид
        </Link>
      ) : null}
      {task.project ? (
        task.project.open ? (
          <Link href={projectHref(task.project.id)} title="Открыть проект">
            {task.project.label}
          </Link>
        ) : (
          <span>{task.project.label}</span>
        )
      ) : null}
      <DirectionChips directions={task.directions || []} />
      {task.amount != null && task.amount > 0 ? <span className="crm-tasks-amount">{money(task.amount)}</span> : null}
      <span>{task.responsible || "не назначен"}</span>
      {task.prospect ? <span>{task.prospect.name}</span> : null}
      {task.agent ? <span>Агент Rolan PRO</span> : null}
      {task.mine ? <span>Моя</span> : null}
    </div>
  );
}

function TaskNotes({ task, open, onToggle }: { task: CrmTaskRow; open: boolean; onToggle: () => void }) {
  if (!task.notes) return null;
  return (
    <>
      <p className={open ? "crm-tasks-notes" : "crm-tasks-notes is-clip"}>{task.notes}</p>
      <button type="button" className="crm-tasks-more" onClick={onToggle} aria-expanded={open}>
        {open ? "Свернуть" : "Подробнее"}
      </button>
    </>
  );
}

function PrimaryAction({
  task,
  callMode,
  openClient,
}: {
  task: CrmTaskRow;
  callMode: LeadCallMode | null;
  openClient: (clientId: string) => void;
}) {
  if (!task.done && task.phone && (task.call || taskKindOf(task) === "call")) {
    return <TaskCallButton leadId={task.leadId} phone={task.phone} mode={callMode} strong />;
  }
  if (task.project?.open) {
    return (
      <Link className="crm-tasks-primary" href={projectHref(task.project.id)}>
        Проект
      </Link>
    );
  }
  if (task.leadId) {
    return (
      <Link className="crm-tasks-primary" href={leadHref(task.leadId)}>
        Лид
      </Link>
    );
  }
  if (task.clientId) {
    return (
      <button type="button" className="crm-tasks-primary" onClick={() => openClient(task.clientId)}>
        Клиент
      </button>
    );
  }
  if (!task.done && task.phone) {
    return <TaskCallButton leadId={task.leadId} phone={task.phone} mode={callMode} strong={false} />;
  }
  return null;
}

function TaskInner({
  task,
  bucket,
  callMode,
  openClient,
  notesOpen,
  onToggleNotes,
}: {
  task: CrmTaskRow;
  bucket: TaskBucket;
  callMode: LeadCallMode | null;
  openClient: (clientId: string) => void;
  notesOpen: boolean;
  onToggleNotes: () => void;
}) {
  return (
    <div className="crm-tasks-body">
      <div className="crm-tasks-top">
        <b className={task.done ? "crm-tasks-title is-done" : "crm-tasks-title"}>{task.title}</b>
        <span className={bucket === "overdue" ? "crm-tasks-due is-overdue" : "crm-tasks-due"}>{dueLabel(task)}</span>
      </div>
      <TaskFacts task={task} bucket={bucket} openClient={openClient} />
      <div className="crm-tasks-actions">
        <PrimaryAction task={task} callMode={callMode} openClient={openClient} />
        <TaskNotes task={task} open={notesOpen} onToggle={onToggleNotes} />
      </div>
    </div>
  );
}

function Column({
  bucket,
  title,
  count,
  children,
}: {
  bucket: TaskBucket;
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="crm-tasks-col" data-bucket={bucket}>
      <h2 className="crm-tasks-col-head">
        <span className="crm-tasks-col-copy">
          <span className="crm-tasks-kicker">
            <i className="crm-tasks-dot" aria-hidden="true" />
            {title}
          </span>
          <b className="crm-tasks-col-title">
            {title} {count}
          </b>
        </span>
        <span className="crm-tasks-count">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export function TasksReviewBar({ variant }: { variant: TasksVariant }) {
  return (
    <nav className="crm-tasks-review" aria-label="Вариант экрана задач">
      <span>Вариант для сравнения:</span>
      {([
        ["a", "A · таблица"],
        ["b", "B · карточки"],
        ["c", "C · лента"],
      ] as const).map(([id, label]) => (
        <a key={id} href={`/crm/tasks?tasksVariant=${id}`} aria-current={variant === id ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}

export function TasksBoard({
  variant,
  groups,
  callMode,
}: {
  variant: TasksVariant;
  groups: Array<{ id: TaskBucket; title: string; rows: CrmTaskRow[] }>;
  callMode: LeadCallMode | null;
}) {
  const openClient = useOpenClient();
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
  const toggle = (id: string) => setOpenNotes((current) => ({ ...current, [id]: !current[id] }));

  return (
    <div className="crm-tasks-board" data-tasks-variant={variant}>
      {groups.filter((group) => group.rows.length).map((group) => (
        <Column key={group.id} bucket={group.id} title={group.title} count={group.rows.length}>
          {variant === "a" ? (
            <>
            <table className="crm-tasks-table">
              <thead>
                <tr>
                  <th>Задача</th>
                  <th>Клиент</th>
                  <th>Проект</th>
                  <th>Сумма</th>
                  <th>Срок</th>
                  <th>Кто</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((task) => {
                  const kind = taskKindOf(task);
                  return (
                    <tr key={task.id}>
                      <td>
                        <div className="crm-tasks-body">
                          <div className="crm-tasks-top">
                            <b className={task.done ? "crm-tasks-title is-done" : "crm-tasks-title"}>{task.title}</b>
                          </div>
                          <div className="crm-tasks-meta">
                            <KindChip kind={kind} />
                            {task.leadId ? (
                              <Link href={leadHref(task.leadId)} title="Открыть лида">
                                Лид
                              </Link>
                            ) : null}
                            <DirectionChips directions={task.directions || []} />
                          </div>
                          <TaskNotes task={task} open={Boolean(openNotes[task.id])} onToggle={() => toggle(task.id)} />
                        </div>
                      </td>
                      <td>
                        {task.client && task.clientId ? (
                          <button type="button" className="crm-tasks-link" onClick={() => openClient(task.clientId)}>
                            {task.client}
                          </button>
                        ) : (
                          task.client || "—"
                        )}
                      </td>
                      <td>
                        {task.project?.open ? <Link href={projectHref(task.project.id)}>{task.project.label}</Link> : task.project?.label || "—"}
                      </td>
                      <td className="crm-tasks-amount">{task.amount != null && task.amount > 0 ? money(task.amount) : "—"}</td>
                      <td className={group.id === "overdue" ? "crm-tasks-due is-overdue" : "crm-tasks-due"}>{dueLabel(task)}</td>
                      <td>{task.responsible || "не назначен"}</td>
                      <td>
                        <PrimaryAction task={task} callMode={callMode} openClient={openClient} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="crm-tasks-cards crm-tasks-phone-cards">
              {group.rows.map((task) => (
                <article key={task.id} className="crm-tasks-card" data-bucket={group.id}>
                  <TaskInner
                    task={task}
                    bucket={group.id}
                    callMode={callMode}
                    openClient={openClient}
                    notesOpen={Boolean(openNotes[task.id])}
                    onToggleNotes={() => toggle(task.id)}
                  />
                </article>
              ))}
            </div>
            </>
          ) : null}
          {variant === "b" ? (
            <div className="crm-tasks-cards">
              {group.rows.map((task) => (
                <article key={task.id} className="crm-tasks-card" data-bucket={group.id}>
                  <TaskInner
                    task={task}
                    bucket={group.id}
                    callMode={callMode}
                    openClient={openClient}
                    notesOpen={Boolean(openNotes[task.id])}
                    onToggleNotes={() => toggle(task.id)}
                  />
                </article>
              ))}
            </div>
          ) : null}
          {variant === "c" ? (
            <div className="crm-tasks-inbox">
              {group.rows.map((task) => (
                <article key={task.id} className="crm-tasks-inbox-row" data-bucket={group.id}>
                  <i className="crm-tasks-rail" aria-hidden="true" />
                  <TaskInner
                    task={task}
                    bucket={group.id}
                    callMode={callMode}
                    openClient={openClient}
                    notesOpen={Boolean(openNotes[task.id])}
                    onToggleNotes={() => toggle(task.id)}
                  />
                </article>
              ))}
            </div>
          ) : null}
        </Column>
      ))}
    </div>
  );
}
