"use client";

import { useEffect, useState } from "react";

type Visit = {
  type: "consultation" | "measure" | "install";
  at: string;
  until?: string | null;
  address: string;
  crew?: Array<{ name: string; role: string; photo: string | null; phone?: string | null }>;
  locked?: "en_route" | "started" | null;
  contact?: { name: string; phone: string | null } | null;
  pending: { type: "reschedule" | "cancel"; requested_at: string | null; created_at: string } | null;
};

const TITLES = {
  consultation: { ru: "Консультация", en: "Consultation" },
  measure: { ru: "Замер", en: "Measurement" },
  install: { ru: "Монтаж", en: "Installation" },
};

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

function localInputValue(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/** The visit's time has come (the server's «started»), or its start is already past. */
export function visitTimePassed(visit: { at: string; locked?: string | null }, now = Date.now()) {
  if (visit.locked === "started") return true;
  const at = Date.parse(visit.at);
  return Number.isFinite(at) && at <= now;
}

/** Display a project visit in its Los Angeles booking zone, independent of browser time. */
export function publicVisitWindowText(visit: { at: string; until?: string | null }, language: "ru" | "en") {
  const locale = language === "ru" ? "ru-RU" : "en-US";
  const timeZone = "America/Los_Angeles";
  const dateOptions = { timeZone, weekday: "long", month: "long", day: "numeric" } as const;
  const clockOptions = { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  const startDate = new Date(visit.at);
  const day = (date: Date) => date.toLocaleDateString(locale, dateOptions);
  const clock = (date: Date) => date.toLocaleTimeString(locale, clockOptions);
  const start = `${day(startDate)}, ${clock(startDate)}`;
  const end = visit.until ? new Date(visit.until) : null;
  return (end && end > startDate
    ? `${start}–${day(end) !== day(startDate) ? day(end) + ", " : ""}${clock(end)}`
    : start) + " PT";
}

// Owner, 2026-11-01: the client sees the next visit on the proposal page and
// asks to move or cancel it here; the manager confirms in the CRM.
export function PublicVisitCard({ accessToken, language, apiPath, standalone = false }: { accessToken: string; language: "ru" | "en"; apiPath?: string; standalone?: boolean }) {
  const ru = language === "ru";
  const endpoint = apiPath || `/api/public/proposals/${encodeURIComponent(accessToken)}/visit`;
  const [loaded, setLoaded] = useState(false);
  const [visit, setVisit] = useState<Visit | null>(null);
  const [mode, setMode] = useState<"" | "reschedule" | "cancel">("");
  const [when, setWhen] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch(endpoint, { cache: "no-store" })
      .then(response => (response.ok ? response.json() : null))
      .then(payload => { if (alive) setVisit(payload?.data?.visit || null); })
      .catch(() => {})
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [endpoint]);

  if (!visit) {
    if (!standalone || !loaded) return null;
    return <section className="proposal-section"><h2 style={{ margin: 0 }}>{ru ? "Сейчас визитов не запланировано" : "No visit is scheduled right now"}</h2><p style={{ opacity: 0.75 }}>{ru ? "Менеджер RolanPRO свяжется с вами." : "Your RolanPRO manager will contact you."}</p></section>;
  }
  // Coordinator, 2026-12-24 (Jan's КП): the proposal page showed «The visit time has already come» above the
  // offer for the measurement that had already taken place. On a КП a visit whose time has passed is not shown;
  // the visit page itself (standalone) still shows it with the manager's phone.
  if (!standalone && visitTimePassed(visit)) return null;
  const title = TITLES[visit.type][language];
  const at = publicVisitWindowText(visit, language);

  async function send() {
    if (!mode) return;
    setError("");
    if (reason.trim().length < 2) return setError(ru ? "Напишите коротко причину." : "Please write a short reason.");
    if (mode === "reschedule" && !when) return setError(ru ? "Выберите новое удобное время." : "Choose a new time that suits you.");
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, reason, requested_at: mode === "reschedule" ? new Date(when).toISOString() : null }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok && payload?.errors?.[0]?.code === "en_route") {
        // The crew left while the page was open: show the manager's phone instead.
        setVisit(current => (current ? { ...current, locked: "en_route" } : current));
        setMode("");
      } else if (!response.ok) {
        setError(payload?.errors?.[0]?.message || (ru ? "Не получилось отправить. Позвоните нам." : "Could not send. Please call us."));
      } else {
        setVisit(payload?.data?.visit || visit);
        setMode("");
      }
    } finally {
      setBusy(false);
    }
  }

  // Colours come from the page: the visit page sets the brandbook emerald, the
  // proposal page keeps these fallbacks.
  const button = { borderRadius: 10, padding: "10px 16px", fontWeight: 700, border: "1px solid var(--visit-line, #cbd5e1)", background: "white", color: "var(--visit-ink, #0f172a)" } as const;
  return (
    <section id="proposal-visit" className="proposal-section">
      <div className="proposal-section-kicker">{ru ? "Ваш визит" : "Your visit"}</div>
      <h2 style={{ margin: "6px 0 4px" }}>{title}</h2>
      <div style={{ fontSize: 17, fontWeight: 700 }}>{at}</div>
      {visit.address ? <div style={{ opacity: 0.75, marginTop: 4 }}>{visit.address}</div> : null}
      {visit.crew?.length ? (
        <div style={{ display: "grid", gap: 10, marginTop: 14 }} data-visit-crew>
          <div style={{ fontWeight: 700 }}>{visit.locked === "en_route" ? (ru ? "Уже едет к вам" : "On the way to you") : (ru ? "К вам приедет" : "Who is coming")}</div>
          {visit.crew.map((person, index) => (
            <div key={index} style={{ display: "flex", alignItems: "center", gap: 12, padding: 10, borderRadius: 12, border: "1px solid var(--visit-line, #e2e8f0)", background: "white" }}>
              {person.photo
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={person.photo} alt={person.name} style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover" }} />
                : <div style={{ width: 56, height: 56, borderRadius: "50%", background: "var(--visit-soft, #dcfce7)", color: "var(--visit-accent, #166534)", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 22 }}>{(person.name || "R")[0]}</div>}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 17 }}>{person.name}</div>
                <div style={{ opacity: 0.7 }}>{ru ? person.role : ({ "Замерщик": "Measurement specialist", "Специалист по установке": "Installation specialist", "Менеджер": "Manager", "Руководитель": "Owner" } as Record<string, string>)[person.role] || person.role}</div>
                {person.phone ? <a href={telHref(person.phone)} data-crew-phone style={{ display: "inline-block", marginTop: 4, fontWeight: 700, color: "var(--visit-accent, #166534)", textDecoration: "none" }}>📞 {person.phone}</a> : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      {visit.pending ? (
        <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "#fffbeb", color: "#92400e" }}>
          {visit.pending.type === "cancel"
            ? (ru ? "Вы попросили отменить визит. Менеджер свяжется с вами." : "You asked to cancel this visit. Our manager will contact you.")
            : (ru ? "Вы попросили перенести визит. Менеджер подтвердит новое время." : "You asked to reschedule. Our manager will confirm the new time.")}
        </div>
      ) : visit.locked ? (
        <div data-visit-locked={visit.locked} style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "var(--visit-soft, #f1f5f9)", color: "var(--visit-ink, #0f172a)", display: "grid", gap: 10 }}>
          <div>
            {visit.locked === "en_route"
              ? (visit.type === "install"
                ? (ru ? "Бригада уже выехала к вам." : "Your installation team is already on the way.")
                : (ru ? "Специалист уже выехал к вам." : "Your specialist is already on the way."))
              : (ru ? "Время визита уже наступило." : "The visit time has already come.")}
            {" "}{ru ? "Перенести или отменить визит теперь можно только через менеджера." : "To reschedule or cancel now, please contact your manager."}
          </div>
          {visit.contact?.phone ? (
            <a href={telHref(visit.contact.phone)} data-manager-phone style={{ ...button, display: "inline-block", textAlign: "center", textDecoration: "none", background: "var(--visit-primary, #166534)", color: "white", border: "1px solid var(--visit-primary, #166534)" }}>
              📞 {ru ? "Позвонить" : "Call"} {visit.contact.name} · {visit.contact.phone}
            </a>
          ) : (
            <div style={{ fontWeight: 700 }}>{ru ? "Менеджер RolanPRO на связи." : "Your RolanPRO manager is available."}</div>
          )}
        </div>
      ) : !mode ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          <button type="button" style={button} onClick={() => { setMode("reschedule"); setWhen(localInputValue(visit.at)); }}>{ru ? "Перенести" : "Reschedule"}</button>
          <button type="button" style={{ ...button, color: "#b91c1c" }} onClick={() => setMode("cancel")}>{ru ? "Отменить" : "Cancel"}</button>
          <div style={{ flexBasis: "100%", fontSize: 13, opacity: 0.7 }}>{ru ? "Перенести или отменить можно здесь, пока специалист не выехал к вам." : "You can reschedule or cancel here until your specialist is on the way."}</div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
          {mode === "reschedule" ? (
            <label style={{ display: "grid", gap: 4 }}>{ru ? "Новое удобное время (местное время устройства)" : "New time (your device’s local time)"}
              <input type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} style={{ minHeight: 44, padding: "0 10px", borderRadius: 10, border: "1px solid var(--visit-line, #cbd5e1)" }} />
            </label>
          ) : null}
          <label style={{ display: "grid", gap: 4 }}>{ru ? "Причина" : "Reason"}
            <input value={reason} maxLength={500} onChange={event => setReason(event.target.value)} placeholder={ru ? "Например: не будем дома" : "For example: we won't be home"} style={{ minHeight: 44, padding: "0 10px", borderRadius: 10, border: "1px solid var(--visit-line, #cbd5e1)" }} />
          </label>
          {error ? <div style={{ color: "#b91c1c" }}>{error}</div> : null}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" disabled={busy} onClick={send} style={{ ...button, background: "var(--visit-primary, #1d4ed8)", color: "white", border: "1px solid var(--visit-primary, #1d4ed8)" }}>
              {mode === "cancel" ? (ru ? "Попросить отмену" : "Request cancellation") : (ru ? "Попросить перенос" : "Request new time")}
            </button>
            <button type="button" style={button} onClick={() => { setMode(""); setError(""); }}>{ru ? "Назад" : "Back"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
