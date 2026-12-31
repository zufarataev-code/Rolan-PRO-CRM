# Owner home — period-only refresh (2026-12-30 PT)

The financial period filter must use the existing common PeriodBar. The finance-only quarter is a parameter of that control, not a separate widget. Initial home load still fetches the full current snapshot and calendar/map. Subsequent period changes fetch only the same canonical period pulse, funnel, advertising and fixed-cost estimates; neither unrelated project board nor calendar engine is rebuilt. Static current-state cards retain the initial snapshot until the page is reopened/refreshed.

## Local isolated evidence, not production latency

Five cold runs, same generated demo workspace expanded to 619 synthetic orders and clients, same compiled legacy source and Los Angeles time zone, month offsets 0 to -4. For each trial the old path invoked overview + projects + calendar, the new path invoked ownerPeriod alone. Same period pulse was asserted to be deeply identical. This measures synchronous engine work only; no database, network, browser or production records.

| Path | Median | Individual runs (ms) |
| --- | ---: | --- |
| Full home engines | 1094.3 ms | 1140.5, 1094.3, 1092.3, 1092.5, 2226.3 |
| Period-only engine | 50.2 ms | 48.4, 50.2, 47.5, 119.7, 50.6 |

Actual end-to-end performance requires production smoke testing after approved release; authorization and state reads remain necessary. The mobile period table uses one responsive row markup and was checked in local Chromium with synthetic rows and the actual scoped CSS at 375/390/1440 px, both themes. Full CI retains the existing overflow guard and adds checks for all five period changes, ensuring the partial API does not return calendar/districts.

## Accounting boundary

Google Ads delivery cost, posted bank debit, and manually entered CRM cash rows are independently labeled and never added together. Coverage of all channels and transaction matching is not proven. A Dec 20 Google cost, Dec 22 Meta bank debit and Jan 1 bank settlement stay in their separate date series through day/month changes; known zero differs from missing data. The existing project advertising budget remains inside the explicitly estimated profit until full ad expense reconciliation. Bank posting is not delivery cost. No payments or financial records are changed by this view.

### Mobile scroll regression, following integrated CI

Previous integrated CI reported browser-window scroll instead of the shell's inner scroll at 390 px. Actual React OwnerHome rendered in a synthetic shell using the CRM CSS reproduced the issue (root scrolled 396 px at 375 width and 294 px at 390, with the hidden thead positioned relative to the document). Anchoring that header at the top of its own positioned report wrapper makes window scroll exactly zero while internal main scroll stays 640 px, both themes at both widths. Desktop remains unchanged. The existing topbar E2E is unchanged; the selected-period E2E now also asserts the hidden header's containing block.
