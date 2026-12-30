import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ROLE_CODES } from "@/lib/auth/constants";

import { consultationCalendarWhere } from "./api";

test("the office calendar asks for every lead consultation", () => {
  assert.deepEqual(consultationCalendarWhere([ROLE_CODES.OWNER], "owner-1"), {});
  assert.deepEqual(consultationCalendarWhere([ROLE_CODES.MANAGER], "mgr-1"), {});
  assert.deepEqual(consultationCalendarWhere(["SALES_LEAD"], "mgr-2"), {});
  assert.deepEqual(consultationCalendarWhere([ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT], "mgr-3"), {});
});

test("a measurer calendar asks only for his own consultations", () => {
  assert.deepEqual(consultationCalendarWhere([ROLE_CODES.CONSULTANT], "measurer-1"), {
    assigned_consultant_id: "measurer-1",
  });
});

test("an installer calendar asks for no lead consultations", () => {
  assert.equal(consultationCalendarWhere([ROLE_CODES.INSTALLER], "inst-1"), null);
});

test("the calendar model loads consultations through the shared calendar scope", () => {
  const server = readFileSync("src/features/crm-shell/server.ts", "utf8");
  assert.match(server, /listConsultationsForCalendar\(auth\.session\)/);
  assert.doesNotMatch(server, /readConsultations/);
});
