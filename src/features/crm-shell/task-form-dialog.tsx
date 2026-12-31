"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import type { TaskVisibility } from "./task-visibility";
import { cn } from "@/lib/utils";

export type TaskFormProject = { id: string; number: string; client: string; address: string; color: string };
export type TaskFormPerson = { id: string; name: string; role: string };
export type TaskFormPalette = { id: string; title: string; color: string };
export type TaskFormDraft = {
  id?: string;
  title: string;
  date: string;
  time: string;
  projectId: string;
  outsideProject: boolean;
  responsibleId: string;
  color: string;
  notes: string;
  visibility?: TaskVisibility | "legacy";
  visibleToIds?: string[];
};

type FormModel = {
  me: { id: string; name: string; role: string };
  team: TaskFormPerson[];
  palette: TaskFormPalette[];
  taskColor: string;
  projects: TaskFormProject[];
  readOnly?: boolean;
  task?: TaskFormDraft & { id: string };
};

const FIELD = "crm-task-field h-11 w-full rounded-lg border px-3 text-base font-semibold";
const LABEL = "grid gap-1 text-sm font-bold";

export function TaskFormDialog({
  open,
  day,
  time,
  taskId,
  dateOptional = false,
  calendar = false,
  onClose,
  onSaved,
}: {
  open: boolean;
  day: string;
  time?: string;
  taskId?: string;
  /** The Tasks page could already save a task with no day. The calendar still asks for the day. */
  dateOptional?: boolean;
  /** A save from the calendar is stamped so the calendar can show it. The Tasks page does not stamp. */
  calendar?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [model, setModel] = useState<FormModel | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<TaskFormDraft | null>(null);
  const [colorTouched, setColorTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let gone = false;
    setError("");
    setQuery("");
    setColorTouched(false);
    setModel(null);
    setDraft(null);
    const params = new URLSearchParams({ form: "1" });
    if (taskId) params.set("id", taskId);
    void fetch(`/api/v1/crm-ui/tasks?${params}`, { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: FormModel; errors?: { message?: string }[] } | null;
        if (!response.ok || !body?.data) throw new Error(body?.errors?.[0]?.message || "Форма не открылась.");
        if (gone) return;
        const model = body.data;
        setModel(model);
        const existing = model.task;
        setDraft(existing ?? {
          title: "",
          date: day,
          time: time || "",
          projectId: "",
          outsideProject: false,
          responsibleId: model.team.some((person) => person.id === model.me.id) ? model.me.id : (model.team[0]?.id ?? model.me.id),
          color: model.taskColor,
          notes: "",
          visibility: calendar && model.me.role === "owner" ? "owner" : undefined,
          visibleToIds: [],
        });
      })
      .catch((reason: unknown) => {
        if (!gone) setError(reason instanceof Error ? reason.message : "Форма не открылась.");
      });
    return () => {
      gone = true;
    };
  }, [open, day, time, taskId, calendar]);

  useEffect(() => {
    if (!open) return;
    const needle = query.trim();
    if (!needle) return;
    let gone = false;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ form: "1", q: needle });
      if (taskId) params.set("id", taskId);
      void fetch(`/api/v1/crm-ui/tasks?${params}`, { cache: "no-store", credentials: "same-origin" })
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as { data?: FormModel } | null;
          if (gone || !response.ok || !body?.data) return;
          setModel((current) => current ? { ...current, projects: body.data!.projects } : body.data!);
        })
        .catch(() => undefined);
    }, 200);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [open, query, taskId]);

  const projects = useMemo(() => {
    const rows = model?.projects ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return rows.slice(0, 12);
    return rows.filter((row) => `${row.number} ${row.client} ${row.address}`.toLowerCase().includes(needle)).slice(0, 12);
  }, [model, query]);

  if (!open) return null;

  const chooseProject = (project: TaskFormProject | null) => {
    if (!draft || !model) return;
    setDraft({
      ...draft,
      projectId: project?.id ?? "",
      outsideProject: !project,
      color: colorTouched ? draft.color : project?.color || model.taskColor,
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !model || model.readOnly) return;
    if (!draft.outsideProject && !draft.projectId) {
      setError("Выберите проект или «Вне проекта».");
      return;
    }
    if (!draft.title.trim()) {
      setError("Напишите, что нужно сделать.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/crm-ui/tasks", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(calendar ? { ...draft, from: "calendar" } : draft),
      });
      const body = (await response.json().catch(() => null)) as { data?: { id?: string }; errors?: { message?: string }[] } | null;
      if (!response.ok || !body?.data?.id) {
        setError(body?.errors?.[0]?.message || "Задача не сохранилась. Попробуйте ещё раз.");
        setBusy(false);
        return;
      }
      setBusy(false);
      onSaved();
      onClose();
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
      setBusy(false);
    }
  };

  const dark = typeof document !== "undefined" && document.documentElement.getAttribute("data-rp-crm-theme") === "emerald";
  const host = typeof document !== "undefined" ? document.querySelector(".rp-crm") ?? document.body : null;
  if (!host) return null;
  return createPortal(
    <div
      className="crm-task-dialog fixed inset-0 z-[80] grid place-items-end p-0 sm:place-items-center sm:p-4"
      style={{
        paddingTop: "calc(var(--crm-header-offset, var(--crm-header-height, 3.5rem)) + 0.5rem)",
        paddingBottom: "calc(var(--crm-dock-height, 3.5rem) + 0.5rem)",
        background: "rgb(0 46 50 / .45)",
      }}
      onClick={() => { if (!busy) onClose(); }}
    >
      <form
        className="crm-task-dialog-panel flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-t-[10px] border shadow-xl sm:rounded-[10px]"
        style={{
          background: dark ? "#0f3d30" : "#ffffff",
          color: dark ? "#f7fffb" : "#002e32",
          borderColor: dark ? "#8fd0b4" : "#d2e3da",
        }}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void submit(event)}
        aria-labelledby="crm-task-form-title"
      >
        <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
          <div>
            <div className="text-muted-foreground text-xs font-bold">Календарь</div>
            <h2 id="crm-task-form-title" className="text-lg font-bold">{draft?.id ? "Задача" : "Создать задачу"}</h2>
          </div>
          <button type="button" className="min-h-11 px-2 text-sm font-semibold" onClick={onClose} aria-label="Закрыть">Закрыть</button>
        </div>
        <div className="grid gap-3 overflow-y-auto px-4 py-3">
          {error ? <p className="text-sm font-semibold text-[#8f2027]" role="alert">{error}</p> : null}
          {!draft || !model ? <p className="text-sm">Открываю форму…</p> : (
            <fieldset disabled={model.readOnly} className="grid gap-3">
              {model.readOnly ? <p className="text-muted-foreground text-xs">Эту задачу редактирует владелец.</p> : null}
              <fieldset className="grid gap-2">
                <legend className="text-sm font-bold">Проект</legend>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Найти проект: номер, клиент, адрес"
                  className={FIELD}
                  aria-label="Найти проект"
                />
                <button
                  type="button"
                  aria-pressed={draft.outsideProject}
                  onClick={() => chooseProject(null)}
                  className={cn("min-h-11 rounded-lg border px-3 text-left text-sm font-semibold", draft.outsideProject ? "border-[#004d4f] bg-[#d2e3da]" : "bg-card")}
                >
                  Вне проекта
                </button>
                <div className="grid max-h-40 gap-1 overflow-y-auto">
                  {projects.map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      aria-pressed={draft.projectId === project.id}
                      onClick={() => chooseProject(project)}
                      className={cn("flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-sm", draft.projectId === project.id ? "border-[#004d4f] bg-[#d2e3da]" : "bg-card")}
                    >
                      <i className="size-3 shrink-0 rounded-full" style={{ background: project.color }} />
                      <span className="min-w-0">
                        <b className="block truncate">{project.number}</b>
                        <span className="text-muted-foreground block truncate text-xs">{project.client}{project.address ? ` · ${project.address}` : ""}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className={LABEL}>
                Что сделать
                <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={FIELD} required />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className={LABEL}>
                  Дата
                  <input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} className={FIELD} required={!dateOptional} />
                </label>
                <label className={LABEL}>
                  Время
                  <input type="time" value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value })} className={FIELD} />
                </label>
              </div>
              <label className={LABEL}>
                Ответственный
                <select value={draft.responsibleId} onChange={(event) => setDraft({ ...draft, responsibleId: event.target.value })} className={FIELD}>
                  {model.team.map((person) => (
                    <option key={person.id} value={person.id}>{person.name}</option>
                  ))}
                </select>
              </label>
              {(model.me.role === "owner" && (calendar || draft.visibility)) ? (
                <fieldset className="grid gap-2">
                  <legend className="text-sm font-bold">Кому видна задача</legend>
                  <select aria-label="Кому видна задача" className={FIELD} value={draft.visibility ?? "legacy"} onChange={(event) => setDraft({ ...draft, visibility: event.target.value as TaskVisibility | "legacy" })}>
                    {draft.id && !model.task?.visibility ? <option value="legacy">Как раньше</option> : null}
                    <option value="owner">Только владелец</option>
                    <option value="selected">Выбранные сотрудники</option>
                    <option value="team">Вся команда</option>
                  </select>
                  {draft.visibility === "selected" ? (
                    <div className="grid gap-1" aria-label="Сотрудники, которым видна задача">
                      {model.team.filter(person => person.role !== "owner").map(person => (
                        <label key={person.id} className="flex min-h-11 items-center gap-2 text-sm">
                          <input type="checkbox" checked={(draft.visibleToIds ?? []).includes(person.id)} onChange={event => setDraft({ ...draft, visibleToIds: event.target.checked ? [...(draft.visibleToIds ?? []), person.id] : (draft.visibleToIds ?? []).filter(id => id !== person.id) })} />
                          {person.name}
                        </label>
                      ))}
                    </div>
                  ) : null}
                  <p className="text-muted-foreground text-xs">Владелец видит все задачи. Ответственный должен входить в выбранную группу. Доступ к проекту не меняется.</p>
                </fieldset>
              ) : null}
              <fieldset className="grid gap-2">
                <legend className="text-sm font-bold">Цвет</legend>
                <div className="flex flex-wrap gap-2">
                  {model.palette.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={draft.color.toLowerCase() === item.color.toLowerCase()}
                      onClick={() => { setColorTouched(true); setDraft({ ...draft, color: item.color }); }}
                      className={cn("inline-flex min-h-11 items-center gap-2 rounded-lg border px-2.5 text-xs font-bold", draft.color.toLowerCase() === item.color.toLowerCase() ? "border-[#004d4f] bg-[#d2e3da]" : "bg-card")}
                    >
                      <i className="size-3.5 rounded-full" style={{ background: item.color }} />
                      {item.title}
                    </button>
                  ))}
                </div>
              </fieldset>
            </fieldset>
          )}
        </div>
        <div className="border-t px-4 py-3">
          <button
            type="submit"
            className="min-h-11 w-full rounded-lg px-4 text-sm font-bold"
            style={{ background: dark ? "#0b6b4e" : "#004d4f", color: dark ? "#f7fffb" : "#f7f8f9" }}
            disabled={busy || !draft || model?.readOnly}
          >
            {busy ? "Сохраняю…" : "Сохранить задачу"}
          </button>
        </div>
      </form>
    </div>,
    host,
  );
}
