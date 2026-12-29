"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { XIcon } from "lucide-react";

import { CREATE_EVENT_TYPES, findEventProjects, type EventProject } from "@/features/crm-shell/create-event-rules";
import { OWN_EVENT_COLORS, OWN_EVENT_NOTE_MAX, OWN_EVENT_TITLE_MAX, ownEventErrors, ownEventInput, type OwnEventErrors, type OwnEventInput } from "@/features/crm-shell/own-events";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";
import type { CrmCalendarEvent, CrmProjectsBoard } from "@/features/crm-shell/types";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";

type ProjectWindow = { projectEventPick?: (id: string, type: string, day?: string) => boolean; getOrder?: (id: string) => unknown };

const EVENTS_API = "/api/v1/crm-ui/calendar/events";

async function sendOwnEvent(method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>): Promise<{ error: string; fields?: OwnEventErrors }> {
  try {
    const response = await fetch(EVENTS_API, { method, headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
    if (response.ok) return { error: "" };
    const answer = (await response.json().catch(() => null)) as { errors?: { message?: string }[]; meta?: { fields?: OwnEventErrors } } | null;
    return { error: answer?.errors?.[0]?.message || "Не удалось сохранить событие.", fields: answer?.meta?.fields };
  } catch {
    return { error: "Нет связи. Проверьте интернет и повторите." };
  }
}

/**
 * «Создать событие» of the calendar (Owner, 2026-12-28: «Если по проекту, то нужно выбрать какой проект… Если
 * не имеет отношения к проекту, то можно… выбрать цвет этого события»). A project visit is never saved here:
 * the project's own window of that visit opens with its own rules. Only an own event is kept by this window.
 */
export function CreateEventWindow({ day, event, onClose, onSaved }: { day: string; event?: CrmCalendarEvent; onClose: () => void; onSaved: (day: string) => void }) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<"project" | "own">(event ? "own" : "project");

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape") onClose();
      if (key.key !== "Tab" || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>("button, input, textarea")].filter((item) => !item.hasAttribute("disabled"));
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (key.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { key.preventDefault(); last?.focus(); }
      else if (!key.shiftKey && document.activeElement === last) { key.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <div className="rp-event" onMouseDown={(down) => { if (down.target === down.currentTarget) onClose(); }}>
      <div ref={panel} className="rp-event-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-create-event-window>
        <header className="rp-event-head">
          <div>
            <p className="rp-event-kicker">Календарь</p>
            <h2 id={titleId}>{event ? "Своё событие" : "Создать событие"}</h2>
          </div>
          <button type="button" className="rp-event-close" aria-label="Закрыть" onClick={onClose}><XIcon className="size-5" /></button>
        </header>
        {event ? null : (
          <div className="rp-event-switch" role="group" aria-label="Какое событие">
            <button type="button" aria-pressed={kind === "project"} onClick={() => setKind("project")}>По проекту</button>
            <button type="button" aria-pressed={kind === "own"} onClick={() => setKind("own")}>Без проекта</button>
          </div>
        )}
        {kind === "project" ? <ProjectEventForm day={day} /> : <OwnEventForm day={day} event={event} onSaved={onSaved} />}
      </div>
    </div>,
    document.body,
  );
}

function ProjectEventForm({ day }: { day: string }) {
  const router = useRouter();
  const fieldId = useId();
  const { data, error, loading } = useCrmData<CrmProjectsBoard>("/api/v1/crm-ui/projects");
  const [query, setQuery] = useState("");
  const [project, setProject] = useState<EventProject | null>(null);
  const [type, setType] = useState("");
  const [tried, setTried] = useState(false);
  const found = useMemo(() => findEventProjects(data, query), [data, query]);

  const open = (submit: FormEvent) => {
    submit.preventDefault();
    setTried(true);
    if (!project || !type) return;
    const { id } = project;
    router.push(crmProjectOpenHref(id, "/crm/calendar"));
    void runInWorkingCrm<ProjectWindow, boolean>(
      (win) => {
        let shown = "";
        try { shown = decodeURIComponent(win.location.hash); } catch { return false; }
        return shown === `#/order/${id}` && win.document.querySelector(".app-shell")?.getAttribute("data-view") === "orderDetails"
          && typeof win.projectEventPick === "function" && Boolean(win.getOrder?.(id));
      },
      (win) => win.projectEventPick?.(id, type, day) ?? false,
      60000,
    ).then((done) => {
      // The calendar has already given way to the project's card, so the person is told there.
      if (!done) window.alert("Окно события не открылось. Нажмите «Создать событие» в этом проекте.");
    });
  };

  return (
    <form className="rp-event-form" onSubmit={open} noValidate>
      <div className="rp-event-body">
        <div className="rp-event-field">
          <label htmlFor={fieldId}>Проект</label>
          {project ? (
            <div className="rp-event-picked" data-event-project={project.id}>
              <span><b>{project.client}</b><small>{[project.number, project.address].filter(Boolean).join(" · ")}</small></span>
              <button type="button" onClick={() => setProject(null)}>Сменить</button>
            </div>
          ) : (
            <>
              <input id={fieldId} type="search" autoComplete="off" value={query} onChange={(change) => setQuery(change.target.value)} placeholder="Клиент, номер или адрес" aria-invalid={tried ? true : undefined} />
              {tried ? <p className="rp-event-error" role="alert">Выберите проект. Без проекта такое событие не создать.</p> : null}
              {error ? <p className="rp-event-error" role="alert">{error}</p> : null}
              {!data && loading ? <p className="rp-event-hint">Загружаю проекты…</p> : null}
              {data && !found.length ? <p className="rp-event-hint">Проект не найден.</p> : null}
              {found.length ? (
                <ul className="rp-event-hits" aria-label="Проекты">
                  {found.map((item) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => setProject(item)}><b>{item.client}</b><small>{[item.number, item.address].filter(Boolean).join(" · ")}</small></button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </div>
        <div className="rp-event-field">
          <span className="rp-event-label">Что за событие</span>
          <div className="rp-event-types" role="group" aria-label="Что за событие">
            {CREATE_EVENT_TYPES.map((item) => (
              <button key={item.id} type="button" data-event-type={item.id} aria-pressed={type === item.id} onClick={() => setType(item.id)} style={{ "--rp-event-color": item.color } as CSSProperties}>
                {item.title}
              </button>
            ))}
          </div>
          {tried && !type ? <p className="rp-event-error" role="alert">Выберите, что за событие.</p> : null}
        </div>
      </div>
      <footer className="rp-event-foot"><button type="submit" className="rp-event-main">Дальше: дата и время</button></footer>
    </form>
  );
}

function OwnEventForm({ day, event, onSaved }: { day: string; event?: CrmCalendarEvent; onSaved: (day: string) => void }) {
  const id = useId();
  const [form, setForm] = useState<OwnEventInput>(() => ({
    title: event?.title ?? "",
    note: event?.note ?? "",
    color: event?.color ?? OWN_EVENT_COLORS[0].color,
    date: event?.day ?? day,
    time: event?.time ?? "",
  }));
  const [errors, setErrors] = useState<OwnEventErrors>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (key: keyof OwnEventInput, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const send = async (method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => {
    setBusy(true);
    setFailure("");
    const answer = await sendOwnEvent(method, body);
    setBusy(false);
    if (!answer.error) return onSaved(form.date);
    if (answer.fields) setErrors(answer.fields);
    setFailure(answer.error);
  };
  const save = (submit: FormEvent) => {
    submit.preventDefault();
    if (busy) return;
    const input = ownEventInput(form);
    const wrong = ownEventErrors(input);
    setErrors(wrong);
    if (Object.values(wrong).some(Boolean)) return;
    void send(event ? "PATCH" : "POST", event ? { ...input, id: event.ownId } : input);
  };
  const problem = (key: keyof OwnEventInput) => (errors[key] ? <p className="rp-event-error" role="alert">{errors[key]}</p> : null);

  return (
    <form className="rp-event-form" onSubmit={save} noValidate>
      <div className="rp-event-body">
        <div className="rp-event-field">
          <label htmlFor={`${id}-title`}>Название</label>
          <input id={`${id}-title`} value={form.title} maxLength={OWN_EVENT_TITLE_MAX} onChange={(change) => set("title", change.target.value)} placeholder="Например: встреча с поставщиком" aria-invalid={errors.title ? true : undefined} />
          {problem("title")}
        </div>
        <div className="rp-event-row">
          <div className="rp-event-field">
            <label htmlFor={`${id}-date`}>Дата</label>
            <input id={`${id}-date`} type="date" value={form.date} onChange={(change) => set("date", change.target.value)} aria-invalid={errors.date ? true : undefined} />
            {problem("date")}
          </div>
          <div className="rp-event-field">
            <label htmlFor={`${id}-time`}>Время</label>
            <input id={`${id}-time`} type="time" value={form.time} onChange={(change) => set("time", change.target.value)} aria-invalid={errors.time ? true : undefined} />
            {problem("time")}
          </div>
        </div>
        <div className="rp-event-field">
          <span className="rp-event-label">Цвет</span>
          <div className="rp-event-colors" role="group" aria-label="Цвет события">
            {OWN_EVENT_COLORS.map((item) => (
              <button key={item.id} type="button" aria-label={item.title} title={item.title} aria-pressed={form.color === item.color} onClick={() => set("color", item.color)} style={{ "--rp-event-color": item.color } as CSSProperties}><i /></button>
            ))}
          </div>
          {problem("color")}
        </div>
        <div className="rp-event-field">
          <label htmlFor={`${id}-note`}>Заметка, если нужна</label>
          <textarea id={`${id}-note`} rows={2} value={form.note} maxLength={OWN_EVENT_NOTE_MAX} onChange={(change) => set("note", change.target.value)} />
          {problem("note")}
        </div>
        <p className="rp-event-hint">Это событие видно только в вашем календаре.</p>
        {failure ? <p className="rp-event-error" role="alert">{failure}</p> : null}
      </div>
      <footer className="rp-event-foot">
        {event ? (
          <button type="button" className="rp-event-danger" disabled={busy} onClick={() => (deleting ? void send("DELETE", { id: event.ownId }) : setDeleting(true))}>
            {deleting ? "Точно удалить?" : "Удалить"}
          </button>
        ) : null}
        <button type="submit" className="rp-event-main" disabled={busy}>{busy ? "Сохраняю…" : event ? "Сохранить" : "Создать"}</button>
      </footer>
    </form>
  );
}
