import assert from "node:assert/strict";
import test from "node:test";

import { applyDelivery, clientLetterDue, dayNotice, deliveryOf, installAtRisk, installDayOf, lateFilmLetter, markLettersQueued, projectRuns, syncLateTask, type LinkedParcel } from "./delivery";

const NOW = new Date("2027-01-02T18:00:00Z");
const parcel = (extra: Partial<LinkedParcel> = {}): LinkedParcel => ({ status: "transit", eta: "2027-01-05", etaTime: "до 21:00", movedFrom: null, movedAt: null, deliveredOn: null, ...extra });
const order = (extra: Record<string, unknown> = {}): any => ({ id: "o1", number: "R-1", status: "installation_scheduled", clientId: "c1", managerId: "m1", installationAt: "2027-01-07T16:00:00.000Z", ...extra });
const crm = (one: any, extra: Record<string, unknown> = {}): any => ({ orders: [one], clients: [{ id: "c1", name: "Anna Test", email: "anna@example.com" }], tasks: [], notifications: [], purchaseRequests: [], settings: { filmDelivery: { clientLetter: true } }, ...extra });

test("the project gets the state and the day, and nothing that says where the film is from", () => {
  const view = deliveryOf([{ ...parcel(), shipper: "FAR FILM CO", tracking: "1Z999AA10123456784" } as LinkedParcel], NOW);
  assert.deepEqual(view, { status: "transit", eta: "2027-01-05", time: "до 21:00", total: 1, arrived: 0, movedFrom: "", movedAt: "" });
  assert.equal(deliveryOf([parcel({ status: "customs" })], NOW)?.status, "transit", "customs would say that it comes from abroad");
  assert.equal(deliveryOf([], NOW), null);
});

test("several parcels: the project waits for the last one", () => {
  const two = deliveryOf([parcel(), parcel({ eta: "2027-01-08" })], NOW);
  assert.deepEqual([two?.eta, two?.total, two?.time], ["2027-01-08", 2, "до 21:00".slice(0, 0)]);
  const half = deliveryOf([parcel({ status: "delivered", deliveredOn: "2027-01-02" }), parcel()], NOW);
  assert.deepEqual([half?.status, half?.arrived], ["transit", 1]);
  assert.equal(deliveryOf([parcel({ status: "delivered", deliveredOn: "2027-01-02" })], NOW)?.status, "delivered");
  assert.equal(deliveryOf([parcel({ eta: "2027-01-01" })], NOW)?.status, "late");
  assert.equal(deliveryOf([parcel({ eta: null, status: "new" })], NOW)?.status, "waiting");
});

test("the film is needed the day before the installation", () => {
  const view = deliveryOf([parcel()], NOW);
  assert.equal(installDayOf(order(), NOW), "2027-01-07");
  assert.equal(installAtRisk(view, "2027-01-07", NOW), false);
  assert.equal(installAtRisk(view, "2027-01-06", NOW), false);
  assert.equal(installAtRisk(view, "2027-01-05", NOW), true);
  assert.equal(installAtRisk(deliveryOf([parcel({ eta: "2026-12-30" })], NOW), "2027-01-02", NOW), true, "a parcel that did not come is not «in time»");
  assert.equal(installDayOf(order({ serviceSchedules: [{ id: "s1", installationAt: "2027-01-04T09:00:00" }, { id: "s2", installationAt: "2027-01-09T09:00:00" }], serviceProgress: { s1: { status: "done" } } }), NOW), "2027-01-09");
});

test("the manager hears about the first day, a new day and the arrival, once each", () => {
  const one = order({ materialReadiness: { stage: "ordered", eta: "2027-01-04" } });
  const payload = crm(one, { purchaseRequests: [{ id: "p1", kind: "film", orderId: "o1", status: "ordered", offer: { eta: "2027-01-04", amount: 1 } }] });
  const first = applyDelivery(one, payload, deliveryOf([parcel()], NOW), NOW);
  assert.equal(first.notice?.title, "Плёнка в пути: R-1");
  assert.equal(one.materialReadiness.eta, "2027-01-05");
  assert.equal(payload.purchaseRequests[0].offer.eta, "2027-01-05");
  assert.deepEqual(applyDelivery(one, payload, deliveryOf([parcel()], NOW), NOW), { changed: false, notice: null });
  const moved = applyDelivery(one, payload, deliveryOf([parcel({ eta: "2027-01-08", movedFrom: "2027-01-05", movedAt: NOW })], NOW), NOW);
  assert.match(moved.notice?.body ?? "", /5 января.*8 января/);
  const here = applyDelivery(one, payload, deliveryOf([parcel({ status: "delivered", eta: "2027-01-08", deliveredOn: "2027-01-08" })], NOW), NOW);
  assert.equal(here.notice?.title, "Плёнка приехала: R-1");
  assert.equal(one.timeline.length, 3);
  assert.doesNotMatch(JSON.stringify([one.filmDelivery, one.timeline, first, moved, here]), /1Z|UPS|тамож/i);
});

const late = (movedAt = new Date(NOW.getTime() - 7 * 3_600_000)) => deliveryOf([parcel({ eta: "2027-01-08", movedFrom: "2027-01-05", movedAt })], NOW);

test("late film: one task for the project's manager, it follows the day and closes by itself", () => {
  const one = order();
  const payload = crm(one);
  applyDelivery(one, payload, late(), NOW);
  assert.equal(syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t1" }), "added");
  assert.equal(payload.tasks[0].responsibleId, "m1");
  assert.match(payload.tasks[0].notes, /8 января.*7 января.*9 января/);
  assert.equal(syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t2" }), null);
  applyDelivery(one, payload, deliveryOf([parcel()], NOW), NOW);
  assert.equal(syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t3" }), "closed");
  applyDelivery(one, payload, late(), NOW);
  assert.equal(syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t4" }), "added", "late again after being in time");
});

test("a task the manager closed himself comes back only for a later day", () => {
  const one = order();
  const payload = crm(one);
  applyDelivery(one, payload, late(), NOW);
  syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t1" });
  payload.tasks[0].status = "done";
  assert.equal(syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t2" }), null);
  applyDelivery(one, payload, deliveryOf([parcel({ eta: "2027-01-11", movedFrom: "2027-01-08", movedAt: NOW })], NOW), NOW);
  assert.equal(syncLateTask(one, payload, { responsibleId: "m1", now: NOW, id: "t3" }), "added");
});

test("the client's letter: only when switched on, only for a moved day, once per installation day", () => {
  const one = order();
  const payload = crm(one);
  applyDelivery(one, payload, late(), NOW);
  assert.deepEqual(clientLetterDue(one, payload, NOW), { to: "anna@example.com", name: "Anna Test", install: "2027-01-07" });
  assert.equal(clientLetterDue(one, { ...payload, settings: {} }, NOW), null, "off until the owner turns it on");
  one.filmDelivery.letter = { install: "2027-01-07", eta: "2027-01-08", at: NOW.toISOString() };
  applyDelivery(one, payload, deliveryOf([parcel({ eta: "2027-01-11", movedFrom: "2027-01-08", movedAt: new Date(NOW.getTime() - 9 * 3_600_000) })], NOW), NOW);
  assert.equal(clientLetterDue(one, payload, NOW), null, "UPS moved it again: no second letter for the same day");
  one.installationAt = "2027-01-10T16:00:00.000Z";
  assert.equal(clientLetterDue(one, payload, NOW)?.install, "2027-01-10", "a newly agreed day slipped too");
});

test("the client's letter waits for a day that holds, and never goes to the wrong people", () => {
  const try_ = (project: any, client: Record<string, unknown> = {}, view = late()) => {
    const payload = crm(project);
    Object.assign(payload.clients[0], client);
    applyDelivery(project, payload, view, NOW);
    return clientLetterDue(project, payload, NOW);
  };
  assert.ok(try_(order()));
  assert.equal(try_(order(), {}, late(NOW)), null, "UPS has just moved it and may move it back");
  assert.ok(try_(order({ installationAt: "2027-01-04T16:00:00.000Z" }), {}, late(NOW)), "two days before the installation there is no time to wait");
  assert.equal(try_(order(), {}, deliveryOf([parcel({ eta: "2027-01-08" })], NOW)), null, "late from the start: the manager explains it himself");
  assert.equal(try_(order(), { emailOptOut: true }), null);
  assert.equal(try_(order(), { email: "no@no.com" }), null);
  assert.equal(try_(order(), { email: "" }), null);
  assert.equal(try_(order(), { callbackPause: { until: "2027-01-20T00:00:00Z" } }), null);
  for (const extra of [{ status: "completed" }, { status: "cancelled" }, { quickEntry: true }, { quickProjectImportedCompleted: true }, { archived: true }]) {
    assert.equal(projectRuns(order(extra)), false);
    assert.equal(try_(order(extra)), null, JSON.stringify(extra));
  }
});

test("the letter is plain, promises no new day and names no supplier, carrier or other phone", () => {
  const { subject, body } = lateFilmLetter({ name: "Anna Test", install: "2027-01-07" });
  assert.match(body, /^Hi Anna,/);
  assert.match(body, /installation on Thursday, January 7\./);
  assert.match(body, /We are sorry/);
  assert.deepEqual(body.match(/\(?\d{3}\)?[ -]\d{3}-\d{4}/g), ["(424) 325-0512"]);
  assert.doesNotMatch(subject + body, /UPS|carrier|supplier|factory|China|customs|tracking|1Z/i);
  assert.match(lateFilmLetter({ name: "Новый клиент", install: "2027-01-07" }).body, /^Hi there,/);
  assert.match(lateFilmLetter({ name: "-", install: "2027-01-07" }).body, /^Hi there,/);
});

test("a service done in stages: the next unfinished stage is the installation day", () => {
  const staged = order({
    installationAt: "2026-12-20T16:00:00.000Z",
    serviceSchedules: [{ id: "s1", installationAt: "2026-12-20T16:00:00.000Z" }],
    serviceProgress: { s1: { status: "in_progress" } },
    productionStages: [
      { id: "a", serviceId: "s1", startsAt: "2026-12-20T16:00:00.000Z", status: "done" },
      { id: "b", serviceId: "s1", startsAt: "2027-01-07T16:00:00.000Z", status: "planned" },
    ],
  });
  assert.equal(installDayOf(staged, NOW), "2027-01-07");
  const payload = crm(staged);
  applyDelivery(staged, payload, late(), NOW);
  assert.equal(syncLateTask(staged, payload, { responsibleId: "m1", now: NOW, id: "t1" }), "added");
  staged.productionStages[1].status = "done";
  assert.equal(installDayOf(staged, NOW), "");
});

test("the client's letter stays due until it really is in the queue", () => {
  const one = order();
  const payload = crm(one);
  applyDelivery(one, payload, late(), NOW);
  one.filmDelivery.letter = { install: "2027-01-07", eta: "2027-01-08", at: NOW.toISOString(), pending: true };
  assert.equal(clientLetterDue(one, payload, NOW)?.install, "2027-01-07", "the queue failed: the next round tries again");
  assert.equal(markLettersQueued(payload, new Map([[String(one.id), "2027-01-20"]])), false, "another day's letter");
  assert.equal(markLettersQueued(payload, new Map([[String(one.id), "2027-01-07"]])), true);
  assert.equal(clientLetterDue(one, payload, NOW), null);
});

test("a parcel for the stock tells its day, its new day and its arrival, once each", () => {
  const way = (eta: string | null, status = "transit") => ({ status, eta });
  assert.equal(dayNotice("на склад", way(null), way(null)), null);
  assert.match(dayNotice("на склад", way(null), way("2027-01-05"))!.title, /Плёнка в пути: на склад/);
  assert.equal(dayNotice("на склад", way("2027-01-05"), way("2027-01-05")), null);
  assert.match(dayNotice("на склад", way("2027-01-05"), way("2027-01-07"))!.body, /Была .*5 января.*теперь .*7 января/);
  assert.match(dayNotice("на склад", way("2027-01-07"), way("2027-01-07", "delivered"))!.title, /приехала/);
  assert.equal(dayNotice("на склад", way("2027-01-07", "delivered"), way("2027-01-07", "delivered")), null);
});
