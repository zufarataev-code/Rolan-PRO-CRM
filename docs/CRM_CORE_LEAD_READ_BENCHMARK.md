# Lead notes / initial read budget

Local prototype only, no production modification. Benchmark 30 Dec 2026 (Los Angeles).
Same 200 synthetic lead-note cards, viewport 1280×900, same local Chromium, 60 ms artificial response delay per API call, identical role/notes; 5 cold and 5 warm browser runs for each variant, alternating order. No production client information. Measures the first visible notes block, not the whole CRM page.

| Median | Baseline cold | Candidate cold | Baseline reload | Candidate reload |
|---|---:|---:|---:|---:|
| Initial notes GETs | 200 | 3 | 200 | 3 |
| Initial auth/me GETs | 200 | 0 | 200 | 0 |
| First visible notes, ms | 229 | 156 | 229 | 149 |
| Scroll to previously offscreen note, ms | 41 | 216 | 33 | 211 |
| Edit/save and show persisted mock server value, ms | 241 | 237 | 212 | 223 |

The candidate optimizes the load burst and first useful notes, not every interaction; the first scroll to an uncached card pays a short deferred-read delay. Once visible, it retains loaded state and drafts, scrolling back does not trigger duplicate reads. Note own-author editing and permissions are retained, no changes to callback scheduler, event history, API access rules, phone, or financial flows. Actual production full-screen speed still needs verification after separately approved release; hidden legacy frame, callback queries and server read model are other independent bottlenecks.
