import assert from "node:assert/strict";
import test from "node:test";

import { workOrderFixture } from "./fixture";
import { findOrder, orderPerformers, performerPlan, sheetState, workOrderNotices, workOrderNoticeText, workOrderSheet } from "./model";
import { renderWorkOrderPdf, workOrderFileName } from "./pdf";

// Owner, 2026-12-29: «на разную услугу свои исполнители… чтобы каждый получал по боту ссылку, размеры».
type Row = Record<string, any>;
const NOW = Date.parse("2030-01-27T18:00:00.000Z");
const make = () => workOrderFixture() as Row;
const HIRED = (payload: Row) => orderPerformers(payload, payload.orders[0]).find((person) => person.kind === "hired")!.key;
const sheet = (payload: Row, key: string) => workOrderSheet(payload, payload.orders[0], key)!;

test("everyone gets only their own services and their own time, not the common date of the project", () => {
  const payload = make();
  assert.deepEqual(orderPerformers(payload, payload.orders[0]).map((person) => [person.name, person.kind]), [["Анна Тестова", "employee"], ["Борис Примеров", "employee"], ["Электрик Пробный", "hired"]]);
  assert.deepEqual(sheet(payload, "u_anna").services.map((service) => [service.name, service.visits[0].at]), [["Смарт-плёнка 95", "2030-01-29T16:00:00.000Z"], ["Подключение зоны", "2030-01-29T17:00:00.000Z"]]);
  assert.deepEqual(sheet(payload, "u_boris").services.map((service) => service.name), ["Смарт-плёнка 95"]);
  const electric = sheet(payload, HIRED(payload));
  assert.deepEqual(electric.services.map((service) => [service.name, service.visits[0].at]), [["Электромонтаж", "2030-01-28T22:30:00.000Z"]]);
});

test("the sheet has the address, the film and the sizes, and says plainly when a size was not taken", () => {
  const film = sheet(make(), "u_anna").services[0];
  assert.equal(sheet(make(), "u_anna").address, "100 Example Avenue, Los Angeles, CA 90001");
  assert.equal(film.film, "Demo Smart 95");
  assert.deepEqual(film.rooms[0].windows.map((win) => [win.width, win.height, win.qty]), [["42", "78 1/2", 1], ["48", "60", 2]]);
  assert.deepEqual(film.rooms[1].windows[0].notes, ["размер не снят"]);
});

test("no sheet and no message carries a price, anybody's pay or an employee's phone", () => {
  const payload = make();
  for (const { key } of orderPerformers(payload, payload.orders[0])) {
    const own = sheet(payload, key);
    assert.doesNotMatch(JSON.stringify(own), /777|555\b|98765|\$|price|pay|5550000002|5550000003/i, key);
    assert.doesNotMatch(workOrderNoticeText(own), /777|98765|\$/);
  }
});

test("an outside contractor gets where, when and what: no client phone, gate code or notes", () => {
  const payload = make();
  const own = sheet(payload, HIRED(payload));
  assert.equal(own.client, null);
  assert.equal(own.access + own.notes + own.siteContact, "");
  assert.match(sheet(payload, "u_anna").access, /4321#/, "the team does see the gate code");
});

test("the link opens after the installation is confirmed and closes with the project or two weeks after the work", () => {
  const payload = make(), order = payload.orders[0];
  const state = (now = NOW) => sheetState(payload, order, workOrderSheet(payload, order, "u_anna"), now);
  assert.equal(state(), "open");
  assert.equal(state(Date.parse("2030-02-20T00:00:00Z")), "closed");
  order.status = "proposal_accepted"; assert.equal(state(), "not_confirmed");
  order.status = "completed"; assert.equal(state(), "closed");
  order.status = "installation_scheduled";
  payload.users[1].active = false; assert.equal(state(), "not_assigned", "a person who left opens nothing");
  payload.users[1].active = true;
  order.serviceSchedules.forEach((item: Row) => { item.installerIds = item.installerIds.filter((id: string) => id !== "u_anna"); });
  assert.equal(state(), "not_assigned");
});

test("the bot speaks when a person is put on a service or their own hour moves, and only to that person", () => {
  const after = make(), before = make();
  const keys = (was: Row, is: Row) => workOrderNotices(was, is, NOW).map((notice) => notice.performerKey).sort();
  assert.deepEqual(keys(before, after), [], "a save that changes nothing says nothing");
  before.orders[0].status = "proposal_accepted";
  assert.deepEqual(keys(before, after), ["u_anna", "u_boris"], "«Подтвердить монтаж» tells the crew; the contractor is not in the bot");
  before.orders[0].status = "installation_scheduled";
  after.orders[0].serviceSchedules[1].installationAt = "2030-01-29T11:00:00";
  assert.deepEqual(keys(before, after), ["u_anna"], "Boris is not on the zones");
  const electric = make(); electric.orders[0].serviceSchedules[2].installationAt = "2030-01-29T18:00:00.000Z";
  assert.deepEqual(keys(make(), electric), [], "the electrician's hour is nobody else's news");
  const moved = make(); moved.orders[0].address = "200 Example Avenue";
  assert.deepEqual(keys(make(), moved), ["u_anna", "u_boris"]);
  const longer = make(); longer.orders[0].serviceSchedules[0].endsAt = "2030-01-31T00:00:00.000Z";
  assert.deepEqual(keys(make(), longer), ["u_anna", "u_boris"], "a longer day is news too");
  const started = make(), joined = make();
  started.orders[0].serviceSchedules[0].installationAt = joined.orders[0].serviceSchedules[0].installationAt = new Date(NOW - 3 * 86_400_000).toISOString();
  started.orders[0].serviceSchedules[0].endsAt = joined.orders[0].serviceSchedules[0].endsAt = new Date(NOW + 3 * 86_400_000).toISOString();
  started.orders[0].serviceSchedules[0].installerIds = ["u_anna"];
  assert.deepEqual(keys(started, joined), ["u_boris"], "a person who joins a job that is under way gets the link");
});

test("finished work, past dates and an import are not news", () => {
  const done = make(); done.orders[0].serviceProgress = { "line:zone": { status: "done" } };
  assert.deepEqual(workOrderNotices(make(), done, NOW), []);
  assert.equal(performerPlan(make(), findOrder(make(), "order1"), "u_anna", Date.parse("2030-02-05T00:00:00Z")), null);
  const many = make();
  many.orders = Array.from({ length: 15 }, (_, index) => ({ ...many.orders[0], id: `o${index}` }));
  assert.deepEqual(workOrderNotices({ orders: [] }, many, NOW), []);
});

test("the PDF is a well formed file named after the project and the person", async () => {
  const payload = make();
  const own = sheet(payload, "u_anna");
  assert.equal(workOrderFileName(own), "Заказ-наряд R-000001-001 Анна Тестова.pdf");
  const pdf = (await renderWorkOrderPdf(own)).toString("latin1");
  assert.match(pdf, /^%PDF-1\.\d/); assert.match(pdf, /%%EOF\s*$/);
  const xref = Number(pdf.match(/startxref\s+(\d+)/)![1]);
  assert.equal(pdf.slice(xref, xref + 4), "xref");
  assert.doesNotMatch(pdf, /4321#/, "text is drawn with the embedded font");
});
