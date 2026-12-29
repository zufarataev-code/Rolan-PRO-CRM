import assert from "node:assert/strict";
import test from "node:test";

import {
  canReceiveLeadNotice,
  canReceiveNotice,
  DEFAULT_LEAD_NOTICE_RULES,
  leadNoticeUserIds,
  noticeKindOf,
  noticeVisibleInCabinet,
  notifyNewLeadsChecked,
} from "./staff-routing";

const owner = { userId: "U-OWNER", roles: ["OWNER"], notifyNewLeads: true, activeCabinet: "owner" };
const manager = { userId: "U-MGR", roles: ["MANAGER"], notifyNewLeads: true, activeCabinet: "manager" };
const measurer = { userId: "U-MEAS", roles: ["CONSULTANT"], notifyNewLeads: false, activeCabinet: "measurer" };
const installer = { userId: "U-INST", roles: ["INSTALLER"], notifyNewLeads: false, activeCabinet: "installer" };
const ownerAsMeasurer = { userId: "U-OWNER", roles: ["OWNER", "CONSULTANT"], notifyNewLeads: true, activeCabinet: "measurer" };
const managerAsMeasurer = { userId: "U-MGR", roles: ["MANAGER", "CONSULTANT"], notifyNewLeads: true, activeCabinet: "measurer" };

test("defaults: owner and manager get new leads, field roles do not", () => {
  assert.equal(notifyNewLeadsChecked({ ...owner, notifyNewLeads: null }), true);
  assert.equal(notifyNewLeadsChecked({ ...manager, notifyNewLeads: null }), true);
  assert.equal(notifyNewLeadsChecked({ ...measurer, notifyNewLeads: null }), false);
  assert.equal(notifyNewLeadsChecked({ ...installer, notifyNewLeads: null }), false);
  assert.deepEqual(leadNoticeUserIds([owner, manager, measurer, installer]), ["U-OWNER", "U-MGR"]);
});

test("a measurer never gets a new-lead notice, even if an office rule is left on", () => {
  assert.equal(canReceiveLeadNotice(measurer), false);
  assert.equal(canReceiveNotice(measurer, { title: "Новый лид", kind: "new_lead" }), false);
  assert.equal(canReceiveNotice(measurer, { typeKey: "lead.first_touch", title: "Новый лид — позвонить сейчас" }), false);
  assert.equal(canReceiveNotice(measurer, { typeKey: "lead.sms_reply", title: "Ответ клиента по SMS: Ann" }), false);
  assert.equal(noticeVisibleInCabinet({ title: "Новый лид", body: "Ann · сайт" }, "measurer", false), false);
});

test("a measurer still gets their own visit notices", () => {
  assert.equal(canReceiveNotice(measurer, { title: "Вам назначен замер", kind: "assigned_measure" }), true);
  assert.equal(canReceiveNotice(measurer, { title: "R-1 · замер 10:00 — ещё не выехал" }), true);
  assert.equal(noticeVisibleInCabinet({ title: "Вам назначен замер" }, "measurer", false), true);
});

test("an installer gets installs, not leads or measurements", () => {
  assert.equal(canReceiveLeadNotice(installer), false);
  assert.equal(canReceiveNotice(installer, { title: "Вам назначен монтаж", kind: "assigned_install" }), true);
  assert.equal(canReceiveNotice(installer, { title: "Вам назначен замер", kind: "assigned_measure" }), false);
  assert.equal(noticeVisibleInCabinet({ title: "Новый лид" }, "installer", false), false);
});

test("owner and manager keep new leads, lead replies and cadence events", () => {
  assert.equal(canReceiveLeadNotice(owner), true);
  assert.equal(canReceiveLeadNotice(manager), true);
  assert.equal(canReceiveNotice(manager, { typeKey: "lead.sms_reply", title: "Ответ клиента по SMS: Ann" }), true);
  assert.equal(canReceiveNotice(owner, { kind: "callback_due", title: "Пора перезвонить: Ann" }), true);
  assert.equal(noticeKindOf({ title: "Новый лид — позвонить сейчас" }), "lead");
});

test("field cabinet of a multi-role person does not get lead notices; the checkbox can turn a field role on", () => {
  assert.equal(canReceiveLeadNotice(ownerAsMeasurer), false);
  assert.equal(canReceiveLeadNotice(managerAsMeasurer), false);
  assert.equal(canReceiveLeadNotice({ ...ownerAsMeasurer, notifyNewLeads: true, activeCabinet: "owner" }), true);
  assert.equal(canReceiveLeadNotice({ ...measurer, notifyNewLeads: true }), true);
});

test("a role checkbox still decides when the person has no saved choice", () => {
  assert.equal(canReceiveLeadNotice({ ...manager, notifyNewLeads: null }, { ...DEFAULT_LEAD_NOTICE_RULES, manager: false }), false);
  assert.equal(canReceiveLeadNotice({ ...owner, notifyNewLeads: null }, { ...DEFAULT_LEAD_NOTICE_RULES, owner: false }), false);
  assert.equal(canReceiveLeadNotice({ ...manager, notifyNewLeads: null }), true);
});

test("the owner checkbox turns a person's lead notices off without changing the role default for others", () => {
  assert.equal(canReceiveLeadNotice({ ...manager, notifyNewLeads: false }), false);
  assert.deepEqual(
    leadNoticeUserIds([
      { ...owner, notifyNewLeads: false },
      manager,
      measurer,
    ]),
    ["U-MGR"],
  );
  assert.equal(DEFAULT_LEAD_NOTICE_RULES.measurer, false);
});
