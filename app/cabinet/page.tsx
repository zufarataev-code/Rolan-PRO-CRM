"use client";

import { useEffect, useState, type FormEvent } from "react";

import type { ClientCabinetView } from "@/features/client-cabinet/types";

import { CabinetChrome, CabinetContactLine, CabinetView } from "@/features/client-cabinet/cabinet-view";
import "@/features/client-cabinet/cabinet.css";

export default function CabinetHomePage() {
  const [view, setView] = useState<ClientCabinetView | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/v1/public/cabinet/session", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (response.ok && body?.data) setView(body.data as ClientCabinetView);
      })
      .catch(() => undefined);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/public/cabinet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        setError(body?.errors?.[0]?.message || "That code is not valid.");
        return;
      }
      const session = await fetch("/api/v1/public/cabinet/session", { cache: "no-store" });
      const next = await session.json().catch(() => null);
      if (session.ok && next?.data) setView(next.data as ClientCabinetView);
    } finally {
      setBusy(false);
    }
  };

  if (view) return <CabinetView view={view} />;
  return (
    <CabinetChrome>
      <div className="cab-wrap">
        <div className="cab-hero">
          <div className="cab-kicker">Rolan Pro</div>
          <h1>Client cabinet</h1>
          <p>Enter the code from your Rolan Pro manager, or open the personal link they gave you.</p>
        </div>
        <CabinetContactLine />
        <div className="cab-body">
          <form className="cab-card" onSubmit={(event) => void submit(event)}>
            <label>Access code
              <input value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" />
            </label>
            {error ? <p>{error}</p> : null}
            <button className="primary" type="submit" disabled={busy}>{busy ? "Checking…" : "Open cabinet"}</button>
          </form>
        </div>
      </div>
    </CabinetChrome>
  );
}
