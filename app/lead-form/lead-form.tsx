"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { captureGoogleAdsUrl } from "@/features/google-ads/browser-attribution";
import { siteFormContactDisclosure } from "@/features/leads/site-lead-notes";
import { COMPANY_PHONE_DISPLAY, leadCallTimeOptions } from "@/features/sales/lead-first-touch-core";

import styles from "./lead-form.module.css";

const SERVICES = [
  { value: "smart", label: "Smart / switchable film" },
  { value: "privacy", label: "Privacy / frosted film" },
  { value: "solar", label: "Solar / heat control film" },
  { value: "safety", label: "Safety / security film" },
  { value: "decorative", label: "Decorative film" },
  { value: "graffiti", label: "Anti-graffiti film" },
  { value: "unsure", label: "Not sure yet" },
] as const;

const PROPERTIES = ["Residential", "Commercial", "Not sure"] as const;

type Days = ReturnType<typeof leadCallTimeOptions>;
type State = { kind: "idle" } | { kind: "error"; message: string } | { kind: "done"; name: string; call: { day: string; time: string } | null };

/** Tells the page that embeds the form how tall it is and when a request was sent (for the site's ad tags). */
function tellParent(message: Record<string, unknown>) {
  if (typeof window !== "undefined" && window.parent !== window) window.parent.postMessage({ type: "rolanpro-lead-form", ...message }, "*");
}

export function LeadForm({ theme, service }: { theme: "light" | "dark"; service: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [days, setDays] = useState<Days>([]);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [sending, setSending] = useState(false);

  // The slots are on the Los Angeles clock and depend on «now», so they are built in the browser.
  useEffect(() => setDays(leadCallTimeOptions(new Date())), []);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const report = () => tellParent({ height: Math.ceil(node.getBoundingClientRect().height) });
    report();
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const times = useMemo(() => days.find((item) => item.value === day)?.times ?? [], [days, day]);
  const chosenTime = times.some((item) => item.value === time) ? time : times[0]?.value ?? "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const page = new URLSearchParams(window.location.search).get("page");
    setSending(true);
    setState({ kind: "idle" });
    try {
      const response = await fetch("/api/public/site-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: text("name"),
          phone: text("phone"),
          email: text("email"),
          serviceType: SERVICES.find((item) => item.value === text("serviceType"))?.label ?? "",
          propertyType: text("propertyType"),
          city: text("zip") ? `ZIP ${text("zip")}` : "",
          message: text("message"),
          callTime: day && chosenTime ? `${day}T${chosenTime}` : "",
          company: text("company"),
          smsConsent: true,
          consentSource: "website_form",
          attribution: { ...captureGoogleAdsUrl(window.location.href), ...(page ? { landing_page: page.slice(0, 4096) } : {}) },
        }),
      });
      const result = (await response.json().catch(() => null)) as { data?: { call_time?: { day: string; time: string } | null }; errors?: Array<{ message?: string }> } | null;
      if (!response.ok) {
        setState({ kind: "error", message: result?.errors?.[0]?.message ?? "We could not send your request. Please try again or call us." });
        return;
      }
      setState({ kind: "done", name: text("name").split(/\s+/)[0] ?? "", call: result?.data?.call_time ?? null });
      tellParent({ event: "submitted" });
    } catch {
      setState({ kind: "error", message: "We could not send your request. Please check your connection and try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <div ref={root} className={`${styles.shell} ${theme === "dark" ? styles.dark : ""}`}>
      {state.kind === "done" ? (
        <div className={styles.done} role="status">
          <div className={styles.doneMark} aria-hidden="true">✓</div>
          <h2>Thank you{state.name ? `, ${state.name}` : ""}!</h2>
          <p>
            {state.call
              ? `Your request is in. We will call you ${state.call.day} at ${state.call.time} (Pacific time).`
              : "Your request is in. Our manager will call you shortly."}
          </p>
          <p className={styles.doneNote}>Need us sooner? Call <a href={`tel:+1${COMPANY_PHONE_DISPLAY.replace(/\D/g, "")}`}>{COMPANY_PHONE_DISPLAY}</a>.</p>
        </div>
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate={false}>
          <div className={styles.grid}>
            <label className={styles.field}>
              <span>Service</span>
              <select name="serviceType" defaultValue={SERVICES.some((item) => item.value === service) ? service : ""} required>
                <option value="" disabled>Choose a service</option>
                {SERVICES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className={styles.field}>
              <span>Property type</span>
              <select name="propertyType" defaultValue="">
                <option value="">Choose a type</option>
                {PROPERTIES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className={styles.field}>
              <span>Full name</span>
              <input name="name" autoComplete="name" maxLength={160} required />
            </label>
            <label className={styles.field}>
              <span>Phone number</span>
              <input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={40} required />
            </label>
            <label className={styles.field}>
              <span>Email <em>optional</em></span>
              <input name="email" type="email" autoComplete="email" maxLength={191} />
            </label>
            <label className={styles.field}>
              <span>Installation ZIP code <em>optional</em></span>
              <input name="zip" inputMode="numeric" autoComplete="postal-code" maxLength={10} />
            </label>
          </div>

          <fieldset className={styles.call}>
            <legend>When should we call you?</legend>
            <div className={styles.grid}>
              <label className={styles.field}>
                <span>Day</span>
                <select name="callDay" value={day} onChange={(event) => setDay(event.target.value)}>
                  <option value="">As soon as possible</option>
                  {days.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <label className={styles.field}>
                <span>Time <em>Pacific</em></span>
                <select name="callTime" value={chosenTime} onChange={(event) => setTime(event.target.value)} disabled={!day}>
                  {day ? times.map((item) => <option key={item.value} value={item.value}>{item.label}</option>) : <option value="">Any time</option>}
                </select>
              </label>
            </div>
          </fieldset>

          <label className={styles.field}>
            <span>Project details <em>optional</em></span>
            <textarea name="message" rows={3} maxLength={2000} placeholder="Number of windows, rooms, what you want to achieve" />
          </label>

          {/* Hidden from people; only a bot fills it. */}
          <div className={styles.trap} aria-hidden="true">
            <label>Company<input name="company" tabIndex={-1} autoComplete="off" /></label>
          </div>

          <button className={styles.submit} type="submit" disabled={sending}>{sending ? "Sending…" : "Request a quote"}</button>

          {state.kind === "error" ? <p className={styles.error} role="alert">{state.message}</p> : null}

          <p className={styles.disclosure}>
            {siteFormContactDisclosure}{" "}
            <a href="/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="/terms" target="_blank" rel="noopener">Terms</a>
          </p>
        </form>
      )}
    </div>
  );
}
