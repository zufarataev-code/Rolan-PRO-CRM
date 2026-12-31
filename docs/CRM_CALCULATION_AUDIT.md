# CRM calculation contract and staged audit (2026-12-30 PT)
 
Status: owner requested a complete formula audit, starting with installer pay. Stage A is a draft, not a production release. No live payment, historical payment mark, stock write-off or owner-defined rate is changed by the draft.
 
## Non-negotiable invariants
 
- Glass area = actual measured panes × actual quantity, in square feet. An explicit zero is zero. Keep planned sizes separately. Do not use consumed roll area for installer pay or customer glass area.
- Material usage = cut-plan consumption (allowances, nesting and waste included), not glass area. Use receipt/allocated stock cost where available; purchased Smart Film under the project is a separate, single cost. Estimated usage, actual stock write-off and purchase receipts are different facts.
- Crew budget = sum of actual service quantities × approved service rates × the applicable configured complexity factor. The whole crew gets the budget once; allocate rounded cents deterministically among assigned installers. Explicit owner-entered crew pay replaces, not adds to, the calculated service amount. Contractor work, minimums, senior bonus, road and owner adjustments remain distinct. No pay is created merely by recalculating a historical estimate.
- Approved commercial scope, paid receipts, accrued pay, actual paid payroll, material consumption, expense and tax reserve must be distinct. Never sum a Stripe payout, Zelle transfer or payroll bank transfer again as revenue or new payroll accrual. Locked signed proposals and settled stage/payroll records must not be rewritten by rate edits.
- Scope/role changes affect visibility only. Owner, own installer cabinet, project, estimate and analytics must show the same underlying calculation when they describe the same metric. Protect other people's pay and company profit.
 
## Reproduced and repaired in Stage A (draft)
 
| Finding | Root cause | Acceptance |
| --- | --- | --- |
| Unlinked historical Solar project with 425.11111 sqft, $2.50 directory rate and 678 sqft film consumption: old crew calculation $1,806.72 instead of $1,062.78 | Old no-offering windows used legacy film/direction rate ($4.25), even while the current Solar film directory rates were $2.50. | Pick exact linked service rate when known, or unanimous compatible directory rate; preserve saved explicit rates and owner overrides. No hardcoded dollar amount. Ambiguous/missing links remain in review, not automatically reassigned. |
| Actual quantity zero was replaced by planned quantity on server; old panes used planned count in browser | Two area formulas, actual quantity ignored in panel path. Actual panel sizes not read. | One pure actual glass area function shared across the browser, server and shell. Exact actual pane size, actual count, zero and manual/auto pane geometry tests. |
| Project budget summed per window, payroll multiplied every window by the first rate and fixed 1.2 for nonstandard work | A second implementation of measured service pay | Payroll reuses the measured service budget; exact cents split; server stage uses same rate, area and configured measured complexity policy. |
| Installer sees redacted service directory, so unlinked rows could fall back to legacy rate while owner sees correct rate | Corrected lookup cannot rely on private owner directory being sent to employee | Server projects only the resolved pay basis for own service; it cannot be saved back. Non-assigned services and owner-only directory remain private. |
 
Only unambiguous legacy service rates are resolved automatically. Existing unmatched/ambiguous configured categories remain review candidates; a full coverage report must precede changes to those projects. Historical payment marks, stage payroll snapshots and receipts must be reconciled separately, never overwritten by derived amounts.
 
## Remaining audit matrix — no claim of complete verification
 
| Area | Canonical paths to compare | Current finding / next gate |
| --- | --- | --- |
| Actual glass area, windows, count and units | windowActualAreaSqft; server stage calculation; projectLines; estimate snapshot | Stage A: common pure geometry. Next check actual panel sources, irregular shapes, perimeter, conversions and stage scope. |
| Service rates, crew, complexity | serviceOfferingInstallerRate; legacy no-offering path; projectLines; installerServiceShareLines; historical accruals; stagePayroll; installer cabinet | Stage A: shared directory resolver and measured crew budget. Next audit ambiguous/unlinked services, explicit zero, non-window jobs, staged manual budgets, visit minimum, weekly guarantee, bonuses, road, contractor and historical paid records. |
| Film/materials | calcFilmPlan → filmPlanUsageByCatalog → orderFilmCost; historyFilmUse/historyRowFilmCost; stock lots/cost snapshots; orderSmartFilmCost | History card recomputes from current warehouse rate while canonical orderFilmCost may use frozen historical inventory cost; these can materially diverge. Quick rows with measurements can use raw area instead of cut consumption. Reconcile actual frozen cost vs planned usage; label missing costs. Never perform duplicate stock write-offs. |
| Approved revenue vs money received vs balance | orderRevenue and frozen approved scope / signed quote; orderPayments and orderPaidTotal; CRM cash/bank/Stripe | Verify closed/imported partial payments, refunds, credits, deposits, tax and no double-counting of copied paid value or payout/bank transfer. Existing paid-history PR #1110 must not be duplicated. |
| Manager compensation | managerOrderRule/managerCommissionAmount; gross profit basis; payroll; historyEconomics and orderPSS | History gross and canonical cost have different paths; verify 5% revenue vs gross, per-contract terms, fixed salaries, faults/corrections, closing date. Never change contractual base as a side effect. |
| Direct and indirect expenses | projectFinanceDirectCost; historyEconomics expense rows; payroll adjustment; orderPSS | Compare cash payment and accrual by expense identity (plan,-paid, direct vs fixed, contractor). History reads expenses directly; analytics uses canonical reconciliation, so verify actual vs forecast labels. |
| Gross/contribution/management net/tax | historyEconomics; orderGrossProfitForCommission; orderPSS; projectProfitability; crmShellAnalytics/owner dynamics | History's tax reserve and net are not the same metric as management net after allocated fixed expenses/tax. Present each explicitly from one component ledger; do not label two different formulas as the same profit. Configure tax reserve separately from actual tax obligations. |
| Reporting dates | completion date, actual payment date, payroll accrual date, paid date; LA reporting calendar | Same metric and date basis on all reports; no retroactive revenue/expense or payroll double-count. Distinguish period reporting from a project's whole-life totals. |
 
## Gate before each release
 
1. One read-only synthetic fixture for each class (standard, tower/ladder/French, multiple services and rates, zero qty, tiny rounding, paid stages, historical imports, partial payment, Smart purchase, missing film cost). Run owner project, estimate, salary, installer own cabinet, stage server and analytics with same source facts. Compare amounts to cents and verify permissions.
2. Read-only reconciliation of real sample cards and historical exports; quantify affected records and missing fields. Preserve user-entered overrides, receipts, payments, locked stage snapshots and stock; no bulk rewrite without explicit approval.
3. Exact complete CI and owner approval for a distinct PR; verify production after release. No new copy of the formula in a screen or report. Track remaining tests and known differences separately.
 
### Read-only archive sample 
The existing Dec 30 source-history export has 619 rows, of which 143 are 2026 Solar, 50 paid Solar rows have exact source geometry, and 43 have both a checked and modeled crew amount (they agree in that export). They are not proof of current live accrued/payroll amounts. In a four-card live read-only sample drawn from that group, one already had two linked measured services with the correct $2.50 crew snapshots, while three were completed but had no assigned installers and only a single unlinked window. The full-history model and historical payment import are separate pending releases; review the missing measured/crew inputs before treating the annual cost report as final. Do not create a payout from the source-history estimate.
 
### Stage A acceptance
2,228 legacy+CRM-shell tests passed locally, including the actual stitched calculation fixture for an owner and assigned installer. Both roles show the same $531.39 share; the crew total, estimate, project historical economics, canonical cost and project-specific weekly accrual agree at $1,062.78 / $531.39. This is a fixture test, not a live recalculation. Full CI and explicit owner approval still required.
