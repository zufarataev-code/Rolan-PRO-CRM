import type { ScenarioTotals } from "@/features/proposals/scenario-totals";

/**
 * Owner, 2026-12-28 (call): the rooms with their sum, the room offered as smart film or plain film with both sums,
 * then «Total Project» with smart and without smart, each with the price before the promo, the promo and after.
 * English only, like the whole client page.
 */
function usd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function Scenario({ title, total, current }: { title: string; total: ScenarioTotals["withSmart"]; current: boolean }) {
  return (
    <div className={`pst-total${current ? " is-current" : ""}`} data-scenario-total>
      <div className="pst-total-head">
        <b>{title}</b>
        {current ? <span className="pob-badge">Your pick</span> : null}
      </div>
      {total.discount > 0 ? (
        <>
          <div className="pob-discount-row"><span>Regular price</span><s>{usd(total.before)}</s></div>
          <div className="pob-discount-row is-off"><span>Promo discount</span><b>−{usd(total.discount)}</b></div>
          <div className="pob-discount-row is-total"><span>Your price</span><strong>{usd(total.after)}</strong></div>
        </>
      ) : (
        <div className="pob-discount-row is-total"><span>Price</span><strong>{usd(total.after)}</strong></div>
      )}
    </div>
  );
}

export function ProposalScenarioTotals({ totals, smartPicked }: { totals: ScenarioTotals | null; smartPicked: boolean }) {
  if (!totals) return null;
  return (
    <section className="pob pst" data-scenario-totals aria-label="Project totals">
      <div className="pob-title">Project totals</div>
      <div className="pst-sums">
        <div><span>{totals.base.label}</span><b>{usd(totals.base.total)}</b></div>
        <div><span>{totals.choice.label}: {totals.choice.smart.title}</span><b>{usd(totals.choice.smart.total)}</b></div>
        <div><span>{totals.choice.label}: {totals.choice.plain.title}</span><b>{usd(totals.choice.plain.total)}</b></div>
      </div>
      <div className="pst-grid">
        <Scenario title="Total Project with smart film" total={totals.withSmart} current={smartPicked} />
        <Scenario title="Total Project without smart film" total={totals.withoutSmart} current={!smartPicked} />
      </div>
    </section>
  );
}
