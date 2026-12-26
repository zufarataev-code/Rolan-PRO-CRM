"use client";

import { useEffect, useRef, useState } from "react";

type Act = {
  state: "ready" | "signed" | "not_ready";
  number: string;
  client_name: string;
  address: string;
  work: string[];
  windows: number | null;
  completed_at: string | null;
  signed: { name: string; signed_at: string } | null;
  total: number | null;
  paid: number;
  due: number | null;
  contact: { name: string; phone: string | null } | null;
  payment: { zelle_recipient: string | null; bank_transfer_instructions: string | null } | null;
};

const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (iso: string | null) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
};
const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

// Colours come from the page (visit-brand.css): emerald on off-white, never light on light.
const button = { minHeight: 46, borderRadius: 10, padding: "10px 16px", fontWeight: 700, fontSize: 15, border: "1px solid var(--visit-line, #cbd5e1)", background: "#ffffff", color: "var(--visit-ink, #0f172a)", cursor: "pointer" } as const;
const primary = { ...button, background: "var(--visit-primary, #002e32)", color: "#f7f8f9", border: "1px solid var(--visit-primary, #002e32)" } as const;
const field = { minHeight: 46, padding: "0 12px", borderRadius: 10, border: "1px solid var(--visit-line, #cbd5e1)", fontSize: 16, color: "var(--visit-ink, #0f172a)", background: "#ffffff" } as const;

/**
 * Owner, 2026-12-20: the client — and only the client — signs the certificate of
 * completion on their own link; then the balance is due.
 */
export function PublicActSign({ apiPath }: { apiPath: string }) {
  const [act, setAct] = useState<Act | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef(0);

  useEffect(() => {
    let alive = true;
    fetch(apiPath, { cache: "no-store" })
      .then(response => (response.ok ? response.json() : null))
      .then(payload => {
        if (!alive) return;
        const next = (payload?.data?.act as Act | undefined) || null;
        setAct(next);
        if (next?.client_name) setName(next.client_name);
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [apiPath]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || act?.state !== "ready") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#002e32";
    let drawing = false;
    const point = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height };
    };
    const down = (event: PointerEvent) => { drawing = true; canvas.setPointerCapture?.(event.pointerId); const p = point(event); ctx.beginPath(); ctx.moveTo(p.x, p.y); event.preventDefault(); };
    const move = (event: PointerEvent) => { if (!drawing) return; const p = point(event); ctx.lineTo(p.x, p.y); ctx.stroke(); strokes.current += 1; event.preventDefault(); };
    const stop = () => { drawing = false; };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
    canvas.addEventListener("pointerleave", stop);
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", stop);
      canvas.removeEventListener("pointercancel", stop);
      canvas.removeEventListener("pointerleave", stop);
    };
  }, [act?.state]);

  function clear() {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    strokes.current = 0;
  }

  async function sign() {
    setError("");
    if (name.trim().length < 2) return setError("Please type your full name.");
    if (strokes.current < 5) return setError("Please sign in the box with your finger or mouse.");
    if (!accept) return setError("Please confirm that you accept the completed work.");
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusy(true);
    try {
      const response = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), image: canvas.toDataURL("image/png"), accept: true }),
      });
      const payload = await response.json().catch(() => null);
      if (response.ok && payload?.data?.act) setAct(payload.data.act);
      else if (payload?.errors?.[0]?.code === "already_signed" || payload?.errors?.[0]?.code === "not_ready") {
        const fresh = await fetch(apiPath, { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).catch(() => null);
        if (fresh?.data?.act) setAct(fresh.data.act);
        setError(payload.errors[0].message);
      } else setError(payload?.errors?.[0]?.message || "Could not sign. Please try again or call us.");
    } finally {
      setBusy(false);
    }
  }

  if (!act) {
    if (!loaded) return null;
    return <section className="proposal-section"><h2 style={{ margin: 0 }}>This link is not valid</h2><p style={{ opacity: 0.75 }}>Please contact your RolanPRO manager.</p></section>;
  }

  const contact = act.contact?.phone ? (
    <a href={telHref(act.contact.phone)} data-manager-phone style={{ ...button, display: "inline-block", textAlign: "center", textDecoration: "none" }}>
      Call {act.contact.name} · {act.contact.phone}
    </a>
  ) : null;

  return (
    <>
      <section className="proposal-section" data-act-state={act.state}>
        <div className="proposal-section-kicker">Project {act.number}</div>
        <h2 style={{ margin: "6px 0 4px" }}>Certificate of completion</h2>
        {act.client_name ? <div style={{ fontWeight: 700, fontSize: 17 }}>{act.client_name}</div> : null}
        {act.address ? <div style={{ opacity: 0.75, marginTop: 2 }}>{act.address}</div> : null}
        {act.completed_at ? <div style={{ opacity: 0.75, marginTop: 2 }}>Work completed {day(act.completed_at)}</div> : null}
        <div style={{ marginTop: 16, padding: 14, borderRadius: 12, background: "var(--visit-soft, #eaf2ee)", color: "var(--visit-ink, #002e32)" }}>
          <div style={{ fontWeight: 700 }}>Completed work{act.windows ? ` · ${act.windows} windows` : ""}</div>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
            {(act.work.length ? act.work : ["Window film installation"]).map((line, index) => <li key={index}>{line}</li>)}
          </ul>
          {act.total !== null ? <div style={{ marginTop: 10, fontWeight: 700 }}>Project total: {money(act.total)}</div> : null}
        </div>

        {act.state === "ready" ? (
          <div style={{ display: "grid", gap: 12, marginTop: 18 }} data-act-sign>
            <p style={{ margin: 0 }}>Please check the work. By signing below, you confirm that the work listed above is completed and accepted.</p>
            <label style={{ display: "grid", gap: 4, fontWeight: 600 }}>Your full name
              <input value={name} maxLength={120} autoComplete="name" onChange={event => setName(event.target.value)} style={field} />
            </label>
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ fontWeight: 600 }}>Your signature</div>
              <canvas ref={canvasRef} width={600} height={220} aria-label="Signature" style={{ width: "100%", height: "auto", aspectRatio: "600 / 220", borderRadius: 12, border: "1px dashed var(--visit-accent, #004d4f)", background: "#ffffff", touchAction: "none" }} />
              <div style={{ fontSize: 13, opacity: 0.7 }}>Sign with your finger or mouse.</div>
            </div>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 15 }}>
              <input type="checkbox" checked={accept} onChange={event => setAccept(event.target.checked)} style={{ width: 22, height: 22, marginTop: 1, flex: "none" }} />
              <span>I have checked the work and accept it as completed. I agree to sign this certificate electronically.</span>
            </label>
            {error ? <div style={{ color: "#b91c1c" }} role="alert">{error}</div> : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" disabled={busy} onClick={sign} style={primary}>{busy ? "Signing…" : "Sign the certificate"}</button>
              <button type="button" disabled={busy} onClick={clear} style={button}>Clear signature</button>
            </div>
            <div style={{ fontSize: 13, opacity: 0.7 }}>Not satisfied with something? Please call us before signing.</div>
            {contact}
          </div>
        ) : act.state === "signed" && act.signed ? (
          <div style={{ marginTop: 18, display: "grid", gap: 6 }} data-act-signed>
            <div style={{ fontWeight: 700, fontSize: 17, color: "var(--visit-accent, #004d4f)" }}>✓ Signed by {act.signed.name}</div>
            <div style={{ opacity: 0.75 }}>{day(act.signed.signed_at)}. Thank you for choosing RolanPRO!</div>
          </div>
        ) : (
          <div style={{ marginTop: 18, display: "grid", gap: 10 }}>
            <div>The work on this project is not finished yet. Your manager will send you this certificate when it is.</div>
            {contact}
          </div>
        )}
      </section>

      {act.state === "signed" ? (
        <section className="proposal-section" data-act-balance>
          <div className="proposal-section-kicker">Payment</div>
          {act.due === null ? (
            <p style={{ margin: "8px 0 0" }}>Your manager will send you the final invoice.</p>
          ) : act.due <= 0 ? (
            <h2 style={{ margin: "6px 0 0" }}>Paid in full. Thank you!</h2>
          ) : (
            <div style={{ display: "grid", gap: 10, marginTop: 6 }}>
              <h2 style={{ margin: 0 }}>Balance due: {money(act.due)}</h2>
              {act.paid > 0 ? <div style={{ opacity: 0.75 }}>Project total {money(act.total ?? 0)} · paid {money(act.paid)}</div> : null}
              {act.payment?.zelle_recipient ? <div><b>Zelle:</b> {act.payment.zelle_recipient}</div> : null}
              {act.payment?.bank_transfer_instructions ? <div style={{ whiteSpace: "pre-line" }}><b>Bank transfer:</b> {act.payment.bank_transfer_instructions}</div> : null}
              <div>Please add <b>{act.number}</b> to the payment note.</div>
              {!act.payment?.zelle_recipient && !act.payment?.bank_transfer_instructions ? <div>Your manager will send you the payment details.</div> : null}
              {contact}
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}
