import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { REPEAT_CLIENT_TAG, buildQuickProject, clientHitById, clientProjectCount } from "./quick-project";

// Owner, 2026-12-17 (voice): «нашёл клиента, повторного. Хочу создать проект…» and «как ты предложил, так и делай».
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");

function fnFrom(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") { depth -= 1; if (depth === 0) return source.slice(start, i + 1); }
  }
  throw new Error(`no end for ${name}`);
}

const client = { id: "c1", name: "Zufar Ataev", firstName: "Zufar", lastName: "Ataev", phone: "3105550199", email: "z@example.com", addresses: [] };
const input = { clientId: "c1", firstName: "Zufar", lastName: "Ataev", phone: "3105550199", address: "1 Main St, Thousand Oaks, CA 91361" };
const viewer = { legacyUserId: "u_m1" };
const when = new Date("2026-12-17T18:00:00Z");

test("a new project for a client who already has one is tagged «Повторный»", () => {
  const draft = buildQuickProject({ clients: [client], orders: [{ id: "o0", clientId: "c1", number: "R-261201-001" }] }, input, viewer, when);
  assert.deepEqual((draft.order as { statusTags?: string[] }).statusTags, [REPEAT_CLIENT_TAG]);
});

test("a client picked from the list without projects gets no tag", () => {
  const draft = buildQuickProject({ clients: [client], orders: [{ id: "x", clientId: "c2" }] }, input, viewer, when);
  assert.equal((draft.order as { statusTags?: string[] }).statusTags, undefined);
});

test("an imported history draft the owner has not closed does not make the client repeat", () => {
  assert.equal(clientProjectCount([{ clientId: "c1", quickEntryDraft: true }], "c1"), 0);
  assert.equal(clientProjectCount([{ clientId: "c1", quickEntryDraft: true, quickProjectImportedCompleted: true }], "c1"), 1);
});

test("«Новый проект для этого клиента» fills the form with that client", () => {
  const [hit] = clientHitById([client], "c1");
  assert.equal(hit.id, "c1");
  assert.equal(hit.firstName, "Zufar");
  assert.deepEqual(clientHitById([client], "nope"), []);
});

test("«Повторный» is in the tag list even when the team keeps its own list", () => {
  const ctx: any = vm.createContext({ db: { settings: { projectTags: [{ id: "hot", label: "Горячий", color: "#f00" }] } } });
  vm.runInContext([fnFrom(stages, "projectTagDefaults"), fnFrom(stages, "projectRepeatTag"), fnFrom(stages, "projectSystemTags"), fnFrom(stages, "projectSiteTags"), fnFrom(stages, "projectTagDictionary"), fnFrom(stages, "projectTagInfo")].join("\n"), ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.projectTagDictionary().map((tag: { label: string }) => tag.label))), ["Горячий", "Повторный", "Одобрено, ждёт аванс", "КП аннулировано", "Ждём стекло для замера", "Ждём доступ на объект", "Согласовать дату монтажа"]);
  assert.equal(ctx.projectTagInfo("repeat").label, "Повторный");
});

function pastContext(orders: Array<Record<string, unknown>>) {
  const ctx: any = vm.createContext({
    db: { orders },
    orderIsHistoricalDraft: (o: { quickEntryDraft?: boolean }) => o.quickEntryDraft === true,
    projectDirectionGroups: (o: { dirs?: string[] }) => (o.dirs || []).map((title) => ({ title })),
    getCatalogItem: (id: string) => ({ id, name: id }),
    catalogLabel: (film: { name: string }) => film.name,
    academyEsc: (v: unknown) => String(v ?? ""),
    jsQuote: (v: string) => v,
    fmtDate: (iso: string) => iso.slice(0, 10),
    fmtMoney: (v: number) => `$${v}`,
    orderRevenue: (o: { sum?: number }) => o.sum || 0,
    currentUser: () => ({ id: "m1", role: "manager" }),
    orderUserCanSeeMoney: (o: { hiddenMoney?: boolean }) => !o.hiddenMoney,
  });
  vm.runInContext(["projectPastDate", "projectClientPastProjects", "projectPastServices", "projectPastFilms", "projectPastProjectsHtml"].map((name) => fnFrom(stages, name)).join("\n"), ctx);
  return ctx;
}

test("past projects stay behind one closed line; on a tap they show date, service, film and sum, newest first", () => {
  const orders = [
    { id: "o1", clientId: "c1", number: "R-1", createdAt: "2026-03-01", installationDoneAt: "2026-03-10", dirs: ["Солнцезащитная плёнка"], offeringCatalogIds: { a: "3M Prestige 70" }, sum: 1800 },
    { id: "o2", clientId: "c1", number: "R-2", createdAt: "2026-09-01", dirs: ["Smart Film"], sum: 5200 },
    { id: "o9", clientId: "c9", number: "R-9", createdAt: "2026-05-01" },
    { id: "now", clientId: "c1", number: "R-3", createdAt: "2026-12-17" },
  ];
  const ctx = pastContext(orders);
  const out = String(ctx.projectPastProjectsHtml(orders[3], true));
  assert.match(out, /^<details class="project-feed-section project-past"/, "closed by default: a new project shows nothing of the old ones");
  assert.doesNotMatch(out, /<details[^>]*\bopen\b/);
  assert.match(out, /<summary class="project-past-summary">Повторный клиент · 2 прошлых проекта<\/summary>/);
  const summary = out.slice(0, out.indexOf("</summary>"));
  assert.doesNotMatch(summary, /\$|Солнцезащитная|Smart Film|3M/, "no old services, films or sums before the tap");
  assert.ok(out.indexOf("R-2") < out.indexOf("R-1"), "newest first");
  assert.match(out, /2026-03-10[\s\S]*R-1[\s\S]*\$1800[\s\S]*Солнцезащитная плёнка · 3M Prestige 70/);
  assert.match(out, /onclick="openOrder\('o1'\)"/);
  assert.doesNotMatch(out, /R-9|R-3/);
  assert.doesNotMatch(String(ctx.projectPastProjectsHtml(orders[3], false)), /\$/, "no sums without money rights");
  assert.equal(ctx.projectPastProjectsHtml(orders[2], true), "", "a first project shows no block");
  assert.match(String(ctx.projectPastProjectsHtml({ id: "x", clientId: "c1", createdAt: "2026-04-01" }, true)), /Повторный клиент · 1 прошлый проект</);
  // A manager sees the sum only of the past projects they may see money on.
  (orders[0] as Record<string, unknown>).hiddenMoney = true;
  const limited = String(ctx.projectPastProjectsHtml(orders[3], true));
  assert.doesNotMatch(limited, /\$1800/, "no sum on a past project the viewer may not see money on");
  assert.match(limited, /\$5200/);
});

test("the block follows the next step and documents on the project card; rows wrap on a 390px phone", () => {
  assert.match(fnFrom(stages, "projectFeedHtml"), /projectCardGateChecklist\([\s\S]*?Документы проекта[\s\S]*?\$\{projectPastProjectsHtml\(o, money\)\}/);
  assert.match(html, /\.project-past-top \{ display:flex; flex-wrap:wrap;/);
  assert.match(html, /\.project-past-what \{[^}]*overflow-wrap:anywhere;/);
});

test("statistics count repeat clients and their projects apart, with the share", () => {
  const ctx: any = vm.createContext({});
  vm.runInContext(fnFrom(html, "repeatClientStats"), ctx);
  const orders = [
    { id: "a1", clientId: "A", createdAt: "2026-01-01" },
    { id: "a2", clientId: "A", createdAt: "2026-06-01" },
    { id: "b1", clientId: "B", createdAt: "2026-02-01" },
    { id: "c1", clientId: "C", createdAt: "2026-03-01", statusTags: ["repeat"] },
  ];
  const r = ctx.repeatClientStats(orders);
  assert.equal(r.projects, 4);
  assert.equal(r.repeatProjects, 2);
  assert.equal(r.repeatProjectShare, 50);
  assert.equal(r.clients, 3);
  assert.equal(r.repeatClients, 2);
  assert.equal(r.repeatClientShare, 67);
  // A manager's own second project of a client is repeat even when the first was someone else's.
  assert.equal(ctx.repeatClientStats([orders[1]], orders).repeatProjects, 1);
  assert.match(fnFrom(html, "renderReports"), /repeatClientStats\(orders, financialOrders\(db\.orders\)\)/);
});

test("from an old project and from the client card one tap starts a new project for that client", () => {
  assert.match(cabinet, /＋ Новый проект<span class="project-entry-long"> для этого клиента<\/span>/);
  assert.match(fnFrom(cabinet, "projectNewForClient"), /\/crm\/new-project\/\$\{encodeURIComponent\(clientId\)\}/);
  assert.match(readFileSync("app/crm/new-project/[clientId]/page.tsx", "utf8"), /<QuickProjectButton initialOpen clientId=\{id\}/);
  assert.match(readFileSync("app/crm/clients/page.tsx", "utf8"), /href=\{`\/crm\/new-project\/\$\{encodeURIComponent\(client\.id\)\}`\}>＋ Новый проект</);
  assert.match(readFileSync("src/features/crm-shell/quick-project-button.tsx", "utf8"), /client-search\?id=\$\{encodeURIComponent\(clientId\)\}/);
});
