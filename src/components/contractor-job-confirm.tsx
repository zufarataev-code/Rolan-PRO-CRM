"use client";

import { useEffect, useState } from "react";

const send = (apiPath: string, shown: string, action: "open" | "confirm") =>
  fetch(apiPath, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, shown }) });

/** «Подтверждаю»: tells the office that the contractor has seen the job and is coming. */
export function ContractorJobConfirm({ apiPath, shown, confirmed: initial }: { apiPath: string; shown: string; confirmed: boolean }) {
  const [confirmed, setConfirmed] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Marked from the page itself: a phone that only fetches the link for its preview does not count as «открыл».
  useEffect(() => {
    void send(apiPath, shown, "open").catch(() => undefined);
  }, [apiPath, shown]);

  async function confirm() {
    setBusy(true);
    setError("");
    const response = await send(apiPath, shown, "confirm").catch(() => null);
    const result = response?.ok ? await response.json().catch(() => null) : null;
    if (result?.data?.changed) {
      window.location.reload();
      return;
    }
    setBusy(false);
    if (response?.ok) setConfirmed(true);
    else setError("Не получилось. Попробуйте ещё раз или позвоните нам.");
  }

  if (confirmed) return <p className="job-confirmed" role="status">Вы подтвердили, что приедете</p>;
  return (
    <>
      <button type="button" className="job-confirm" onClick={confirm} disabled={busy}>{busy ? "Отправляем…" : "Подтверждаю, приеду"}</button>
      {error ? <p className="job-error" role="alert">{error}</p> : null}
    </>
  );
}
