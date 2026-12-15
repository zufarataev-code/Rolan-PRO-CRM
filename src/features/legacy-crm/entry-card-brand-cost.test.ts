import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return stages.slice(start, stages.indexOf("\n}\n", start) + 3);
}

const brandSource = html.slice(html.indexOf("const CORE_FILM_BRANDS = ["), html.indexOf("// The supplier card the house line is ordered through"));

// Owner, 2026-12-03: «выбираешь производителя, и тогда получается список… мы пользуемся Джонсон, и Нексфил, и Мадико».
test("the entry card picks the manufacturer first: Rolan PRO by default, then its own list of films", () => {
  const films = [
    { id: "rp1", brand: "Rolan PRO" }, { id: "rp2", brand: "Rolan PRO" },
    { id: "j1", brand: "Johnson Window Films" }, { id: "m1", brand: "Madico" }, { id: "n1", brand: "NEXFIL" },
  ];
  const state: { historyFilmBrand?: Record<string, string> } = {};
  const context = vm.createContext({
    state, projectQuickLineFilms: () => films, getCatalogItem: (id: string) => films.find((film) => film.id === id),
    catalogLabel: (film: { id: string }) => film.id, academyEsc: (value: unknown) => String(value), jsQuote: (value: unknown) => String(value), historyRefresh: () => undefined,
  });
  vm.runInContext(`${brandSource}\n${["historyLineFilmList", "historyFilmBrandOf", "historySetFilmBrand", "historyFilmBrandField", "historyLineFilmOptions"].map(fn).join("\n")}`, context);
  const run = (code: string) => vm.runInContext(code, context) as string;
  const o = "({ id: 'o1' })", row = "({ type: 'quick', id: 'l1' })";

  const options = run(`historyLineFilmOptions(${o}, ${row}, 'solar', '', '')`);
  assert.match(options, /value="rp1"/); assert.match(options, /value="rp2"/);
  assert.doesNotMatch(options, /value="j1"|value="m1"|value="n1"/, "by default only the company's own films");

  const field = run(`historyFilmBrandField(${o}, ${row}, 'l1', 'solar', '', '', '')`);
  const labels = [...field.matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(labels, ["rolanpro", "johnson", "madico", "nexfil", "__all"]);

  run(`historySetFilmBrand('o1', 'l1', 'nexfil')`);
  const nexfil = run(`historyLineFilmOptions(${o}, ${row}, 'solar', '', '')`);
  assert.match(nexfil, /value="n1"/); assert.doesNotMatch(nexfil, /value="rp1"|value="j1"/);

  // A film already standing in the service opens the list on its own manufacturer.
  delete state.historyFilmBrand;
  assert.match(run(`historyLineFilmOptions(${o}, ${row}, 'solar', 'm1', '')`), /value="m1" selected/);
  assert.match(run(`historyFilmBrandField(${o}, ${row}, 'l1', 'solar', 'm1', '', '')`), /value="madico" selected/);
});

test("Nexfil films hidden with the other manufacturers come back once; the owner's own archive stays", () => {
  assert.match(html, /\{ key: 'nexfil', label: 'Nexfil', test: \/nexfil\/i \}/);
  assert.match(html, /if \(!db\._nexfilCoreBrand20261203\) \{[\s\S]{0,400}item\.archiveReason !== FILM_BRAND_ARCHIVE_REASON \|\| filmBrandKey\(item\) !== 'nexfil'\) return;\s*item\.archived = false;/);
});

// Owner, 2026-12-03: «карточка должна высчитывать себестоимость: монтаж, плёнка, процент менеджера».
test("the entry card shows the owner the cost: film, installation, manager percent — and the profit", () => {
  const context = vm.createContext({
    role: "owner", currentUser: () => ({ role: (context as { role: string }).role }), academyEsc: (value: unknown) => String(value), fmtMoney: (value: number) => `$${Math.round(value)}`,
    quickEntryEconomics: () => ({ revenue: 3000, margin: 1750, marginPct: 1750 / 3000, flags: ["монтажникам насчитано $0"], pss: { film: 600, installers: 400, manager: 150, measurer: 0, total: 1250 } }),
  });
  vm.runInContext(fn("historyCostBlock"), context);
  const block = vm.runInContext("historyCostBlock({})", context) as string;
  for (const text of ["Плёнка (по цене закупки, с запасом)</span><b>$600", "Монтаж (монтажники)</span><b>$400", "Процент менеджера</span><b>$150", "Прочие расходы проекта", "Себестоимость</span><b>$1250", "Прибыль · 58 %</span><b>$1750", "монтажникам насчитано $0"]) assert.ok(block.includes(text), text);
  assert.doesNotMatch(block, /Замерщик/);
  (context as { role: string }).role = "manager";
  assert.equal(vm.runInContext("historyCostBlock({})", context), "", "money of the project is the owner's");
  assert.match(fn("renderHistoryEntryCard"), /\$\{historyCostBlock\(o\)\}/);
});
