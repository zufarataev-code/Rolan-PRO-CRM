import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18 (on site): «Сначала должны показываться новые. Если замеры которые просроченные висят
// после 3 дней, они уходят в архив». «Я не могу давать плёнку» — Madico 14 mil on a protective window.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  const a = src.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};

const localDateKey = (value?: string | Date) => {
  const d = value ? new Date(value) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("measurer sees today first, then the coming days; overdue over 3 days goes to the archive", () => {
  const ctx = vm.createContext({ localDateKey, result: null as unknown });
  vm.runInContext(
    ["measurementHandedInAt", "measurerTaskOpen", "measurerArchiveDays", "measurerTaskArchived", "measurerTaskRank", "measurerOpenTasksOrdered"]
      .map((name) => fnOf(html, name)).join("\n"),
    ctx,
  );
  const now = new Date(2026, 11, 18, 12, 0).getTime();
  const at = (day: number, hour = 10) => new Date(2026, 11, day, hour, 0).toISOString();
  const open = (id: string, measurementAt?: string) => ({ id, status: "measurement_scheduled", measurementAt });
  const orders = [
    open("hyp", new Date(2026, 10, 23, 10, 0).toISOString()),
    open("lorena", at(9)),
    open("yesterday", at(17)),
    open("three-days", at(15)),
    open("tomorrow", at(19)),
    open("today-late", at(18, 15)),
    open("today-early", at(18, 9)),
    open("no-date"),
    { id: "done", status: "measurement_done", measurementAt: at(18), measurementDoneAt: at(18) },
  ];
  ctx.orders = orders;
  ctx.now = now;
  vm.runInContext("result = measurerOpenTasksOrdered(orders, now)", ctx);
  const result = ctx.result as { main: { id: string }[]; archive: { id: string }[] };
  assert.deepEqual(result.main.map((o) => o.id), ["today-early", "today-late", "tomorrow", "yesterday", "three-days", "no-date"]);
  assert.deepEqual(result.archive.map((o) => o.id), ["lorena", "hyp"]);
});

// Owner, 2026-12-28: «замерщик до сих пор не видит замеры, где я был утром». The office had marked the sizes «со слов
// клиента» and booked the visit after that; the old mark hid the visit from the measurer.
test("a visit booked after the sizes were marked stays with the measurer until it is handed in", () => {
  const ctx = vm.createContext({ o: null as unknown });
  vm.runInContext(["measurementHandedInAt", "measurementDropStaleHandIn", "measurerTaskOpen"].map((name) => fnOf(html, name)).join("\n"), ctx);
  const open = (o: unknown) => { ctx.o = o; return vm.runInContext("measurerTaskOpen(o)", ctx); };
  const at = (hour: number) => new Date(2026, 11, 18, hour).toISOString();
  const booked = [{ key: "measurement_scheduled", at: at(9) }];
  const client = { status: "measurement_scheduled", measurementBy: "client", measurementDoneAt: at(8), timeline: booked };
  assert.equal(open(client), true);
  assert.equal(open({ ...client, timeline: undefined }), true, "sizes from the client never count as a visit");
  assert.equal(open({ status: "measurement_scheduled", measurementDoneAt: at(8), timeline: booked }), true, "a second visit booked after the first hand-in");
  assert.equal(open({ status: "measurement_scheduled", measurementDoneAt: at(11), timeline: booked }), false, "handed in after the booking");
  assert.equal(open({ status: "measurement_done", measurementBy: "client", measurementDoneAt: at(8) }), false);
  // Handing the visit in writes its own date over the old mark; a real hand-in is kept.
  ctx.o = { ...client, measurementBackdated: true };
  vm.runInContext("measurementDropStaleHandIn(o)", ctx);
  assert.equal("measurementDoneAt" in (ctx.o as object) || "measurementBackdated" in (ctx.o as object), false);
  ctx.o = { status: "measurement_scheduled", measurementDoneAt: at(11), timeline: booked };
  vm.runInContext("measurementDropStaleHandIn(o)", ctx);
  assert.equal((ctx.o as { measurementDoneAt: string }).measurementDoneAt, at(11));
});

// Owner, 2026-12-28: «по умолчанию, если назначаешь замер, он должен приходить ко мне. Пока других людей у меня нет».
test("a visit booked without a name goes to the only measurer; with several the office chooses", () => {
  const ctx = vm.createContext({ team: [] as unknown[] });
  vm.runInContext(`function usersByRole() { return team; }\n${fnOf(html, "defaultMeasurerId")}`, ctx);
  const pick = (team: unknown[]) => { ctx.team = team; return vm.runInContext("defaultMeasurerId()", ctx); };
  assert.equal(pick([{ id: "m1" }]), "m1");
  assert.equal(pick([{ id: "m1" }, { id: "m2" }]), "");
  assert.equal(pick([]), "");
  for (const name of ["confirmScheduleMeasurement", "confirmScheduleConsultation"]) assert.match(fnOf(html, name), /\|\| defaultMeasurerId\(\)/, name);
});

test("the measurer dashboard and list use the ordered tasks and show the archive apart", () => {
  const dashboard = fnOf(html, "renderMeasurerDashboard");
  assert.match(dashboard, /measurerOpenTasksOrdered\(assigned\)/);
  assert.match(dashboard, /в архиве: \$\{archive\.length\}/);
  const tasks = fnOf(html, "renderMeasurerTasks");
  assert.match(tasks, /measurerOpenTasksOrdered\(mine\)/);
  assert.match(tasks, /measurerArchiveHtml\(archive\)/);
  assert.match(fnOf(html, "measurerArchiveHtml"), /Архив просроченных/);
});

test("the window's film select lists «также в» films, keeps the chosen film and shows it plainly", () => {
  const select = fnOf(stages, "windowFilmQuickSelectHtml");
  assert.match(select, /catalogItemInCategory\(film, ownCategory\)/);
  assert.match(select, /films\.unshift\(current\)/);
  assert.match(select, /data-window-film-chosen/);
  assert.match(select, /✓ Плёнка: /);
});

test("the measurer can put a film from the general list on the window without changing the warehouse", () => {
  const pick = fnOf(stages, "projectPickWindowFilmFromList");
  assert.doesNotMatch(pick, /Попросите менеджера добавить её/);
  assert.match(pick, /if \(\['owner', 'manager'\]\.includes\(currentUser\(\)\?\.role\)\) \{\s*if \(!confirm/);
});
