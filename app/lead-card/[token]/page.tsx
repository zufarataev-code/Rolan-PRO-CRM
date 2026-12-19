"use client";

import { use, useEffect, useState, type FormEvent } from "react";

import { AddressFields, EMPTY_ADDRESS_PARTS } from "@/features/crm-shell/address-input";
import { joinAddress, type AddressParts } from "@/features/crm-shell/address-suggest";

const STYLE = `
.lead-card-page { max-width: 520px; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: system-ui, -apple-system, sans-serif; color: #10251d; }
.lead-card-page h1 { font-size: 1.35rem; margin: 0 0 0.35rem; }
.lead-card-page p { margin: 0 0 1rem; color: #37554a; line-height: 1.45; }
.lead-card-page form { display: grid; gap: 0.85rem; }
.lead-card-page label { display: grid; gap: 0.3rem; font-size: 0.85rem; font-weight: 600; color: #37554a; }
.lead-card-page input { width: 100%; min-height: 44px; box-sizing: border-box; border: 1px solid #b9cfc5; border-radius: 10px; padding: 0.45rem 0.7rem; font-size: 1rem; background: #fff; color: #10251d; }
.lead-card-page .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
.lead-card-page button[type=submit] { min-height: 50px; border: 0; border-radius: 12px; background: #0f6b4f; color: #fff; font-size: 1.05rem; font-weight: 700; }
.lead-card-page button[type=submit]:disabled { opacity: 0.6; }
.lead-card-page [role=alert] { color: #b42318; margin: 0; }
.lead-card-page .rp-addr-card { display: grid; gap: 0.5rem; padding: 0.7rem; border: 1px solid #b9cfc5; border-radius: 10px; }
.lead-card-page .rp-addr-card.is-bad { border-color: #b42318; }
.lead-card-page .rp-addr-title { font-size: 0.85rem; font-weight: 700; }
.lead-card-page .rp-addr { position: relative; display: block; }
.lead-card-page .rp-addr-box { position: absolute; z-index: 5; left: 0; right: 0; top: calc(100% + 4px); display: grid; background: #fff; border: 1px solid #b9cfc5; border-radius: 10px; box-shadow: 0 8px 24px rgb(0 0 0 / .12); overflow: hidden; }
.lead-card-page .rp-addr-box button { display: grid; text-align: left; gap: 0.1rem; padding: 0.55rem 0.7rem; border: 0; background: transparent; color: #10251d; font-size: 0.95rem; }
.lead-card-page .rp-addr-box button small { color: #5b7a6e; }
.lead-card-page .rp-addr-box button.is-active, .lead-card-page .rp-addr-box button:hover { background: #e8f3ee; }
.lead-card-page .rp-addr-note { padding: 0.55rem 0.7rem; font-size: 0.85rem; color: #5b7a6e; }
.lead-card-page .rp-addr-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
.lead-card-page .rp-addr-grid .rp-addr-street { grid-column: 1 / -1; }
`;

/** The form a client opens from the SMS link. It fills only that client's card: name, email and the site address. */
export default function LeadCardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState<AddressParts>({ ...EMPTY_ADDRESS_PARTS });
  const [state, setState] = useState<"loading" | "form" | "gone" | "done">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    fetch(`/api/v1/public/lead-card/${encodeURIComponent(token)}`)
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: { firstName?: string; lastName?: string } } | null;
        if (!live) return;
        if (!response.ok) return setState("gone");
        setFirstName(body?.data?.firstName ?? "");
        setLastName(body?.data?.lastName ?? "");
        setState("form");
      })
      .catch(() => live && setState("form"));
    return () => {
      live = false;
    };
  }, [token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const siteAddress = joinAddress(address);
    if (!siteAddress.trim()) {
      setError("Please enter the property address.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/public/lead-card/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ firstName, lastName, email, siteAddress }),
      });
      const body = (await response.json().catch(() => null)) as { errors?: Array<{ message?: string }> } | null;
      if (!response.ok) {
        setError(body?.errors?.[0]?.message || "We could not save it. Please try again.");
        setBusy(false);
        return;
      }
      setState("done");
    } catch {
      setError("We could not save it. Please try again.");
      setBusy(false);
    }
  };

  return (
    <main className="lead-card-page">
      <style>{STYLE}</style>
      <h1>Rolan PRO · your details</h1>
      {state === "gone" ? <p>This link is not valid or has expired. Please text or call us and we will send a new one.</p> : null}
      {state === "done" ? <p role="status">Thank you! We have your details, and your manager will contact you to set up the measurement.</p> : null}
      {state === "loading" ? <p>Loading…</p> : null}
      {state === "form" ? (
        <>
          <p>To book your measurement, please tell us who you are and where the property is.</p>
          <form onSubmit={(event) => void submit(event)}>
            <div className="row">
              <label>First name<input name="firstName" required value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" /></label>
              <label>Last name<input name="lastName" value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" /></label>
            </div>
            <label>Email<input name="email" type="email" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="name@example.com" /></label>
            <AddressFields parts={address} onChange={setAddress} label="Property address" lang="en" />
            {error ? <p role="alert">{error}</p> : null}
            <button type="submit" disabled={busy}>{busy ? "Saving…" : "Send"}</button>
          </form>
        </>
      ) : null}
    </main>
  );
}
