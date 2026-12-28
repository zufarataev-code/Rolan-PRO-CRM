import assert from "node:assert/strict";
import test from "node:test";

import { PG_PUSH_TYPES, pgNotificationEvents } from "@/features/push/events";
import { addSiteNoticeToWorkspace, siteNotice } from "./site-notice-core";

const ask = (step: string, answer: string | null, note: string | null = null, walk: string | null = null) => siteNotice({ step: step as "glass", answer, note, walk, order: "Марк, R-TEST-1" });

test("chips found before the work reach the manager and the owner with the place", () => {
  const notice = ask("glass", "marked", "Гостиная, окно 2: скол.", "nobody")!;
  assert.equal(notice.type, "site.marks");
  assert.equal(notice.owners, true);
  assert.equal(notice.message, "Марк, R-TEST-1. Гостиная, окно 2: скол. Хозяина на объекте нет. Посмотри фото «до» в проекте и напиши хозяину до начала работы.");
  assert.match(ask("glass", "marked", "скол", "owner")!.message, /вместе с хозяином/);
});

test("only the answers that need the office are sent", () => {
  assert.deepEqual([["call", "manager"], ["move", "away"], ["show", "remarks"], ["show", "absent"]].map(([step, answer]) => ask(step, answer)?.type), ["site.call", "site.move", "site.remarks", "site.absent"]);
  for (const [step, answer] of [["call", "company"], ["shoes", null], ["walk", "nobody"], ["glass", "clean"], ["move", "yes"], ["move", "no"], ["floor", null], ["show", "accepted"], ["thanks", "asked"]] as const) assert.equal(ask(step, answer), null);
});

test("every notice becomes a phone push", () => {
  for (const type of ["site.call", "site.marks", "site.move", "site.remarks", "site.absent"]) {
    assert.ok(PG_PUSH_TYPES.includes(type));
    const [event] = pgNotificationEvents([{ notification_id: "1", recipient_user_id: "m", actor_user_id: null, type_key: type, title: "t", message: "Марк", entity_type: "installer_site_step" }], ["owner"]);
    assert.deepEqual(event.recipients, ["m"]);
  }
});

test("the bell of the CRM: the project's manager, and the owner when it concerns him", () => {
  const users = [{ id: "m1", role: "manager" }, { id: "m2", role: "manager" }, { id: "o", role: "owner" }, { id: "old", role: "owner", active: false }];
  const add = (ownersToo: boolean) => {
    const payload: Record<string, any> = { users, orders: [{ id: "p", managerId: "m1" }] };
    addSiteNoticeToWorkspace(payload, { stepId: "s", orderId: "p", notice: ask("glass", "marked", "скол")!, ownersToo, now: new Date("2027-01-07T17:00:00Z") });
    return payload.notifications.map((item: any) => [item.userId, item.link]);
  };
  assert.deepEqual(add(true), [["m1", "#/order/p"], ["o", "#/order/p"]]);
  assert.deepEqual(add(false), [["m1", "#/order/p"]]);
});
