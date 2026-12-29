"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { LoadError, LoadingBlock, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import type { OwnerParcels } from "./service";

const API = "/api/v1/film-parcels";
type Parcel = OwnerParcels["parcels"][number];
type Project = OwnerParcels["projects"][number];

async function send(path: string, method: string, body: unknown): Promise<{ data: OwnerParcels } | { error: string }> {
  try {
    const response = await fetch(path, { method, credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await response.json().catch(() => null)) as { data?: OwnerParcels; errors?: { message?: string }[] } | null;
    if (!response.ok || !json?.data) return { error: json?.errors?.[0]?.message || "Не сохранилось. Попробуйте ещё раз." };
    return { data: json.data };
  } catch {
    return { error: "Нет связи. Проверьте интернет и повторите." };
  }
}

const dayText = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long" });

function state(parcel: Parcel, today: string): { tone: "ok" | "info" | "warn" | "danger" | "muted"; text: string } {
  if (parcel.status === "delivered") return { tone: "ok", text: `Доставлена${parcel.deliveredOn ? ` ${dayText(parcel.deliveredOn)}` : ""}` };
  if (parcel.status === "returned") return { tone: "danger", text: "Возвращается отправителю" };
  if (parcel.status === "attempt") return { tone: "danger", text: "Не смогли вручить" };
  if (parcel.status === "pickup") return { tone: "warn", text: "Ждёт в пункте UPS" };
  if (parcel.eta && parcel.eta < today) return { tone: "danger", text: `Ждали ${dayText(parcel.eta)}` };
  const day = parcel.eta === today ? `сегодня${parcel.etaTime ? `, ${parcel.etaTime}` : ""}` : parcel.eta ? `${dayText(parcel.eta)}${parcel.etaTime ? `, ${parcel.etaTime}` : ""}` : "";
  if (!parcel.hasNews) return { tone: "muted", text: "Даты пока нет" };
  if (parcel.status === "customs") return { tone: "info", text: `На таможне${day ? ` · ${day}` : ""}` };
  if (parcel.status === "delayed") return { tone: "warn", text: day ? `Перенесли на ${day}` : "Задерживается" };
  return { tone: "info", text: day ? `Приедет ${day}` : "В пути" };
}

function Projects({ projects, chosen, onChange, label }: { projects: Project[]; chosen: string[]; onChange: (ids: string[]) => void; label: string }) {
  const free = projects.filter((project) => !chosen.includes(project.id));
  return (
    <label>
      {label}
      <select value="" onChange={(event) => event.target.value && onChange([...chosen, event.target.value])}>
        <option value="">{chosen.length ? "Добавить ещё проект" : "Выберите проект"}</option>
        {free.map((project) => <option key={project.id} value={project.id}>{project.number} · {project.client}</option>)}
      </select>
    </label>
  );
}

function Chosen({ projects, chosen, onChange }: { projects: Project[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  if (!chosen.length) return null;
  return (
    <div className="fp-row">
      {chosen.map((id) => {
        const project = projects.find((item) => item.id === id);
        return <button key={id} type="button" className="fp-chosen" aria-label={`Убрать ${project?.number ?? "проект"}`} onClick={() => onChange(chosen.filter((item) => item !== id))}>{project ? `${project.number} · ${project.client}` : "Проект"} <span aria-hidden>✕</span></button>;
      })}
    </div>
  );
}

function ParcelCard({ parcel, view, onChange }: { parcel: Parcel; view: OwnerParcels; onChange: (data: OwnerParcels) => void }) {
  const ask = parcel.place === "unsorted";
  const [open, setOpen] = useState(ask);
  const [chosen, setChosen] = useState<string[]>(ask ? parcel.suggested : parcel.projects.map((project) => project.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = state(parcel, view.today);
  const place = async (value: "project" | "stock" | "hidden") => {
    setBusy(true);
    setError("");
    const answer = await send(`${API}/${parcel.id}`, "PATCH", { place: value, projects: chosen });
    setBusy(false);
    if ("error" in answer) return setError(answer.error);
    setOpen(false);
    onChange(answer.data);
  };
  return (
    <article className={`fp-card${ask ? " is-ask" : ""}`} data-parcel={parcel.tracking}>
      <div className="fp-head">
        <a className="fp-number" href={`https://www.ups.com/track?tracknum=${encodeURIComponent(parcel.tracking)}`} target="_blank" rel="noreferrer">{parcel.tracking}</a>
        <Pill tone={now.tone}>{now.text}</Pill>
      </div>
      {parcel.shipper || parcel.references.length ? <p>{[parcel.shipper, ...parcel.references].filter(Boolean).join(" · ")}</p> : null}
      {parcel.movedFrom && parcel.movedFrom !== parcel.eta && parcel.status !== "delivered" ? <p>Раньше обещали {dayText(parcel.movedFrom)}.</p> : null}
      {!parcel.hasNews && !view.follows ? <p>UPS ещё не писал об этой посылке. Чтобы CRM сама узнавала дату по номеру, поставьте ключ UPS в <Link href="/crm/control-center">Центре управления</Link>.</p> : null}
      {parcel.projects.map((project) => (
        <p key={project.id}><b>{project.number} · {project.client}</b>{project.install ? ` · монтаж ${dayText(project.install)}` : ""}{project.risk ? <> <Pill tone="danger">не успевает к монтажу</Pill></> : null}</p>
      ))}
      {parcel.place === "stock" ? <p><b>На склад</b></p> : null}
      {open ? (
        <>
          <Projects projects={view.projects} chosen={chosen} onChange={setChosen} label={ask ? "К какому проекту эта посылка?" : "Проекты этой посылки"} />
          <Chosen projects={view.projects} chosen={chosen} onChange={setChosen} />
          {error ? <p className="fp-error" role="alert">{error}</p> : null}
          <div className="fp-row">
            <button type="button" className="fp-btn is-main" disabled={busy || !chosen.length} onClick={() => void place("project")}>Привязать</button>
            <button type="button" className="fp-btn" disabled={busy} onClick={() => void place("stock")}>На склад</button>
            <button type="button" className="fp-btn" disabled={busy} onClick={() => void place("hidden")}>Не плёнка</button>
          </div>
        </>
      ) : <div className="fp-row"><button type="button" className="fp-btn" onClick={() => setOpen(true)}>Изменить</button></div>}
    </article>
  );
}

/** The owner's parcels: the CRM asks him, and only him, which project a parcel is for. */
export function OwnerParcelsPanel({ onChange }: { onChange: () => void }) {
  const { data, error, loading } = useCrmData<OwnerParcels>(API);
  const [fresh, setFresh] = useState<OwnerParcels | null>(null);
  const [tracking, setTracking] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const view = fresh ?? data;
  const update = (next: OwnerParcels) => { setFresh(next); onChange(); };
  if (!view) return <>{error ? <LoadError message={error} /> : loading ? <LoadingBlock /> : null}</>;

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const answer = await send(API, "POST", { tracking, projects: chosen });
    setBusy(false);
    if ("error" in answer) return setProblem(answer.error);
    setTracking("");
    setChosen([]);
    update(answer.data);
  };
  const letter = async () => {
    setBusy(true);
    setProblem("");
    const answer = await send(API, "PATCH", { client_letter: !view.clientLetter });
    setBusy(false);
    if ("error" in answer) return setProblem(answer.error);
    update(answer.data);
  };
  const parcels = [...view.parcels].sort((a, b) => Number(b.place === "unsorted") - Number(a.place === "unsorted") || Number(a.status === "delivered") - Number(b.status === "delivered") || (a.eta ?? "9").localeCompare(b.eta ?? "9"));
  return (
    <section className="fp" data-owner-parcels>
      <form className="fp-card" onSubmit={(event) => void add(event)}>
        <h2 className="fp-title">Посылки UPS</h2>
        <div className="fp-form">
          <label>Трек-номер<input type="text" value={tracking} onChange={(event) => setTracking(event.target.value)} placeholder="1Z…" autoComplete="off" autoCapitalize="characters" spellCheck={false} /></label>
          <Projects projects={view.projects} chosen={chosen} onChange={setChosen} label="Проект" />
          <button type="submit" className="fp-btn is-main" disabled={busy || !tracking.trim()}>Добавить</button>
        </div>
        <Chosen projects={view.projects} chosen={chosen} onChange={setChosen} />
        {problem ? <p className="fp-error" role="alert">{problem}</p> : null}
        <p>Треки из писем на info@ CRM находит сама. Этот блок видите только вы: менеджер видит статус и день.</p>
      </form>
      {parcels.length ? <div className="fp-list">{parcels.map((parcel) => <ParcelCard key={`${parcel.id}:${parcel.place}`} parcel={parcel} view={view} onChange={update} />)}</div> : <p className="text-muted-foreground text-sm">Посылок пока нет.</p>}
      <details className="fp-card" data-client-letter={view.clientLetter ? "on" : "off"}>
        <summary>Письмо клиенту, если плёнка опаздывает: {view.clientLetter ? "включено" : "выключено"}</summary>
        <p>Уходит само, когда UPS перенёс дату и плёнка не успевает к монтажу. Одно письмо на один день монтажа, в часы для клиентов. Менеджеру в это же время ставится задача.</p>
        <pre className="fp-letter">{`${view.letterSample.subject}\n\n${view.letterSample.body}`}</pre>
        <div className="fp-row"><button type="button" className={`fp-btn${view.clientLetter ? "" : " is-main"}`} disabled={busy} onClick={() => void letter()}>{view.clientLetter ? "Выключить" : "Включить"}</button></div>
      </details>
    </section>
  );
}
