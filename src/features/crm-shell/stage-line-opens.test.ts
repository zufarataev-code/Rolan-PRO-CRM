import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const page = readFileSync("app/crm/projects/[projectId]/page.tsx", "utf8");

// Owner, 2026-12-06: «мой менеджер не может в проекте сделать ничего… у нас есть сверху шкала-воронка: если он
// жмёт на консультацию — значит, он должен провалиться и назначить или поменять консультацию, и так по всей воронке».
test("each stage of the project page knows whether the working card opens a window for it", () => {
  const start = models.indexOf("function crmShellStages(o) {");
  const body = models.slice(start, models.indexOf("\n}\n", start) + 3);
  const stage = (state: string, attrs: string, label: string) =>
    `<button type="button" class="order-clean-stage-btn ${state}" style="--stage:#f59e0b" ${attrs} title="${label}">
          <span class="order-clean-stage-btn-line"></span>
          <span class="order-clean-stage-btn-label">${label}</span>
          <span class="order-clean-stage-btn-hint">сейчас</span>
        </button>`;
  const html = [stage("done", `onclick="projectCardOpenWorkspace('client')"`, "Новый"), stage("current", `onclick="scheduleConsultationPrompt('o1')"`, "Консультация"), stage("next", "disabled", "КП")].join("\n");
  const stages = vm.runInNewContext(`${body}; crmShellStages({})`, { renderOrderCleanProgress: () => html }) as Array<{ label: string; state: string; open: boolean }>;
  assert.equal(JSON.stringify(stages.map((item) => [item.label, item.state, item.open])), JSON.stringify([["Новый", "done", true], ["Консультация", "current", true], ["КП", "next", false]]));
});

test("the working card gives a manager a window for every step of the funnel", () => {
  const start = legacy.indexOf("function renderOrderCleanProgress(o) {");
  const bar = legacy.slice(start, legacy.indexOf("\n}\n", start));
  assert.match(bar, /const canManage = \['owner', 'manager'\]\.includes\(role\);/);
  for (const action of ["scheduleConsultationPrompt('${o.id}')", "scheduleMeasurementPrompt('${o.id}')", "openManagerMeasureModal('${o.id}')", "openProposalWizard('${o.id}')", "openProjectProductionWorkspace('${o.id}')", "scheduleInstallationPrompt('${o.id}')", "ws('payment')"]) {
    assert.ok(bar.includes(`canManage ? ${action}`) || bar.includes(action), action);
  }
});

// Owner, 2026-12-08: «карточка в карточке — недопустимо». The project page no longer draws a copy of the stage
// line that opens the working card in a panel and presses the stage there: the page IS the working card, and its
// own stage line opens each window directly (the test above).
test("the project page draws no second card, stage line or panel of its own", () => {
  assert.doesNotMatch(page, /StageLine|<Sheet|WorkingFrame|Рабочая карточка проекта: все действия/);
  // Since 2026-12-12 the page only opens the existing scheduler when the calendar asks
  // (?schedule=…) and shows one short alert if that fails; otherwise it draws nothing.
  assert.match(page, /: null;\n\}/);
});

// Screen of manager Danil, 2026-12-06: период «День», «0 проекты», an empty board.
test("a board emptied by a filter says so and shows every project in one press; one create button stays", () => {
  const start = legacy.indexOf("function renderOrders() {");
  const board = legacy.slice(start, legacy.indexOf("\nfunction ", start + 30));
  assert.match(board, /const allVisibleCount = visibleOrdersForUser\(u\)\.filter\(order => !orderIsHistoricalDraft\(order\)\)\.length;/);
  assert.match(board, /!filtered\.length && hasFilters && allVisibleCount > 0 \? `<div class="orders-empty-filter" data-orders-empty-filter>/);
  assert.match(board, /onclick="clearOrderFilters\(\)">Показать все проекты<\/button>/);
  assert.doesNotMatch(board, /onclick="openOrderModal\(\)">\+ \$\{T\('newOrder'\)\}/, "«+ Проект» in the top bar is the one button");
  assert.match(legacy, /onclick="openOrderModal\(\)" title="Создать новый проект">\+ Проект<\/button>/);
});

// Owner, 2026-12-06: «быстрый поиск ищет по всей Америке… он должен искать по Калифорнии, а вообще сначала ЛА и
// окрестности — чтобы он быстро реагировал».
test("the address search answers from California, nearest to the office first, and only then looks further", async () => {
  const from = legacy.indexOf("const ADDRESS_SEARCH_RADIUS_M = 80000;");
  const source = legacy.slice(from, legacy.indexOf("function renderAddressSuggestBox("));
  const calls: string[] = [];
  const photon = { features: [
    { properties: { countrycode: "US", state: "California", city: "San Francisco", street: "Main St", housenumber: "100", postcode: "94105" }, geometry: { coordinates: [-122.39, 37.79] } },
    { properties: { countrycode: "US", state: "California", city: "Santa Monica", street: "Main St", housenumber: "2000", postcode: "90405" }, geometry: { coordinates: [-118.48, 34.0] } },
    { properties: { countrycode: "US", state: "Texas", city: "Houston", street: "Main St", housenumber: "1", postcode: "77002" }, geometry: { coordinates: [-95.36, 29.76] } },
  ] };
  const context = vm.createContext({
    console, URLSearchParams, encodeURIComponent, Map, Set, Date, Math, Number, String, Array, Promise, setTimeout,
    db: { settings: { defaultMapCenter: { lat: 34.0522, lon: -118.2437 } } },
    _lastAddressSuggestAt: 0,
    normalizeStateCode: (value: string) => ({ california: "CA", texas: "TX" } as Record<string, string>)[String(value).toLowerCase()] || value,
    buildAddress: (street: string, city: string, state: string, zip: string) => [street, city, state, zip].filter(Boolean).join(", "),
    normalizeOsmAddressSuggestion: (item: unknown) => item,
    searchGoogleAddressSuggestions: async () => null,
    fetch: async (url: string) => { calls.push(url); return { ok: true, json: async () => (url.includes("photon") ? photon : []) }; },
  });
  vm.runInContext(source, context);
  const found = JSON.parse(await vm.runInContext("findAddressSuggestions('main st').then(JSON.stringify)", context)) as Array<{ address: string; state: string }>;
  assert.deepEqual(found.map((item) => item.address), ["2000 Main St, Santa Monica, CA, 90405", "100 Main St, San Francisco, CA, 94105"], "California only, Los Angeles side first");
  assert.equal(calls.length, 1, "one fast request — no second, slower search when California answered");
  assert.match(calls[0], /bbox=-124\.48,32\.53,-114\.13,42\.01/);
  assert.match(calls[0], /lat=34\.0522&lon=-118\.2437/);
  await vm.runInContext("findAddressSuggestions('Main St ')", context);
  assert.equal(calls.length, 1, "the same text is answered from memory");
  // Nothing in California: the object may be in another state, so the wider search still runs.
  photon.features = [];
  await vm.runInContext("findAddressSuggestions('1 congress ave austin')", context);
  assert.ok(calls.some((url) => url.includes("nominatim") && url.includes("bounded=1")), "California box first");
  assert.ok(calls.some((url) => url.includes("nominatim") && !url.includes("bounded=1")), "then the whole country");
  assert.match(legacy, /locationBias: \{ center: \{ lat: addressSearchCenter\(\)\.lat, lng: addressSearchCenter\(\)\.lon \}, radius: ADDRESS_SEARCH_RADIUS_M \}/);
  assert.match(legacy, /renderAddressSuggestBox\(input, suggestions\);\s*\}, 160\);/);
});
