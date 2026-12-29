"use client";

import { useMemo, useState } from "react";

import type { ClientCabinetView } from "@/features/client-cabinet/types";

import "./cabinet.css";

function money(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export function CabinetView({ view, preview }: { view: ClientCabinetView; preview?: boolean }) {
  const [tab, setTab] = useState<"timeline" | "orders" | "bonuses">("timeline");
  const tabs = useMemo(() => ([
    ["timeline", "Work history"],
    ["orders", "Orders"],
    ["bonuses", "Bonuses"],
  ] as const), []);
  return (
    <div className="cab" data-client-cabinet>
      <div className="cab-wrap">
        <div className="cab-top">
          <div>
            <div className="muted">ROLAN PRO CLIENT CABINET</div>
            <h1>{view.name}</h1>
            <p>{view.accountLabel} · {view.relationshipLabel}{preview ? " · Preview" : ""}</p>
          </div>
        </div>
        {view.contacts.length ? (
          <section className="cab-card">
            <h2>Contacts</h2>
            {view.contacts.map((item) => (
              <div className="cab-row" key={item.id}>
                <div><b>{item.name}</b><div className="muted">{item.role}</div></div>
                <div className="muted">{item.email || item.phone}</div>
              </div>
            ))}
          </section>
        ) : null}
        <div className="cab-tabs" role="tablist" aria-label="Cabinet sections">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>
          ))}
        </div>
        {tab === "timeline" ? (
          <section data-cabinet-timeline>
            <h2>Completed work</h2>
            {view.timeline.length ? view.timeline.map((item) => (
              <article className="cab-card" key={item.id}>
                <div className="cab-row"><b>{item.number}</b><span>{item.date}</span></div>
                <div>{item.buildingName ? `${item.buildingName} · ` : ""}{item.object}{item.unit ? ` · ${item.unit}` : ""}</div>
                <div className="muted">{item.services} · {item.sqft} sq ft</div>
                <div className="cab-status">{item.actLabel}</div>
                {item.photos.length ? <div className="cab-photos">{item.photos.map((photo) => <img key={photo.url} src={photo.url} alt={photo.label} />)}</div> : null}
              </article>
            )) : <p className="cab-card">No completed work yet.</p>}
          </section>
        ) : null}
        {tab === "orders" ? (
          <section data-cabinet-orders>
            <h2>Orders, proposals and payments</h2>
            {view.orders.length ? view.orders.map((item) => (
              <article className="cab-card" key={item.id}>
                <div className="cab-row"><b>{item.number}</b><span className="cab-status">{item.statusLabel}</span></div>
                <div className="muted">{item.address}</div>
                <div className="cab-kpis" style={{ marginTop: 8 }}>
                  <div><span className="muted">Amount</span><b>{money(item.amount)}</b></div>
                  <div><span className="muted">Paid</span><b>{money(item.paid)}</b></div>
                  <div><span className="muted">Balance</span><b>{money(item.balance)}</b></div>
                </div>
                {item.proposalUrl ? <p><a href={item.proposalUrl}>Open proposal</a>{item.proposalStatus ? ` · ${item.proposalStatus}` : ""}</p> : null}
                {item.payments.map((pay, index) => (
                  <div className="cab-row" key={`${item.id}-${index}`}><span>{pay.date || "Payment"} · {pay.method}</span><b>{money(pay.amount)}</b></div>
                ))}
              </article>
            )) : <p className="cab-card">No orders yet.</p>}
          </section>
        ) : null}
        {tab === "bonuses" ? (
          <section data-cabinet-bonuses>
            <h2>Bonus ledger</h2>
            <div className="cab-card">
              <div className="cab-kpis">
                <div><span className="muted">Accrued</span><b>{money(view.bonuses.accrued)}</b></div>
                <div><span className="muted">Paid</span><b>{money(view.bonuses.paid)}</b></div>
                <div><span className="muted">Balance</span><b>{money(view.bonuses.balance)}</b></div>
              </div>
              {view.bonuses.referralCode ? <p>Referral code: <b>{view.bonuses.referralCode}</b>{view.bonuses.invited ? ` · ${view.bonuses.invited} invited` : ""}</p> : null}
              <p className="muted">Balances are recorded by Rolan Pro. Nothing is paid automatically.</p>
            </div>
            {view.bonuses.entries.map((item, index) => (
              <div className="cab-card cab-row" key={`${item.at}-${index}`}>
                <span>{item.at.slice(0, 10)} · {item.kind === "paid" ? "Paid" : "Accrued"}{item.note ? ` · ${item.note}` : ""}</span>
                <b>{money(item.amount)}</b>
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
