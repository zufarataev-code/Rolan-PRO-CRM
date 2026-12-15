import assert from "node:assert/strict";
import test from "node:test";

import { projectDestination } from "@/lib/auth/project-destination";
import { projectAssignmentNotices } from "./project-assignments";

const app = "https://crm.example.com";
const now = Date.parse("2026-12-14T18:00:00Z");
const users = [
  { id: "a", role: "installer", telegramChatId: "10001" },
  { id: "b", role: "installer", telegramChatId: "10002" },
  { id: "owner", role: "owner", telegramChatId: "10003" },
  { id: "inactive", active: false, telegramChatId: "10004" },
  { id: "group", telegramChatId: "-10005" },
];
const project = {
  id: "ord-test",
  number: "R-42 & <дата>",
  status: "installation_scheduled",
  installationAt: "2026-12-16T09:00:00",
  address: "Private address",
  installerIds: ["a", "b", "inactive", "group", "a"],
};
const workspace = (order: Record<string, unknown>) => ({ users, orders: [order] });
const compare = (before: ReturnType<typeof workspace>, after: ReturnType<typeof workspace>) =>
  projectAssignmentNotices(before, after, app, now);

test("a new assignment goes to the new installers, with a private cabinet link and LA time", () => {
  const result = compare(workspace({ ...project, installerIds: ["a"] }), workspace(project));
  assert.deepEqual(result.map(({ chat }) => chat), ["10002"]);
  assert.match(result[0].html, /Вам назначен монтаж/);
  assert.match(result[0].html, /16\.12\.2026 09:00/);
  assert.match(result[0].html, /R-42 &amp; &lt;дата&gt;/);
  assert.match(result[0].html, /href="https:\/\/crm\.example\.com\/legacy-crm\?project=ord-test"/);
  assert.doesNotMatch(result[0].html, /Private address/);
  assert.deepEqual(compare(workspace(project), workspace({ ...project, notes: "edited" })), []);
});

test("the owner can receive a measurement or installation assigned to their own card", () => {
  const before = workspace({ ...project, installerIds: [], measurerId: null });
  const after = workspace({ ...project, installerIds: ["owner"], measurerId: "owner" });
  assert.deepEqual(compare(before, after).map(({ chat }) => chat), ["10003", "10003"]);
  assert.match(compare(before, after)[0].html, /Вам назначен замер/);
});

test("a new service installer receives their own schedule and reschedules stay targeted", () => {
  const schedule = (time: string) => ({ id: "service-a", installerIds: ["a"], installationAt: time });
  const before = workspace({ ...project, serviceSchedules: [schedule("2026-12-16T09:00:00")] });
  const after = workspace({ ...project, serviceSchedules: [schedule("2026-12-17T13:30:00")] });
  const result = compare(before, after);
  assert.deepEqual(result.map(({ chat }) => chat), ["10001"]);
  assert.match(result[0].html, /График монтажа изменился/);
  assert.match(result[0].html, /17\.12\.2026 13:30/);
});

test("archived, closed and historical projects do not send on restore or import", () => {
  assert.deepEqual(projectAssignmentNotices({ archivedOrders: [project] }, workspace(project), app, now), []);
  assert.deepEqual(projectAssignmentNotices({}, workspace({ ...project, status: "completed" }), app, now), []);
  assert.deepEqual(projectAssignmentNotices({}, workspace({ ...project, installationAt: "2025-03-08T09:00:00" }), app, now), []);
});

test("the project destination round-trips across sign-in and password changes without arbitrary URLs", () => {
  assert.equal(projectDestination("ord-test", "/login"), "/login?project=ord-test");
  assert.equal(projectDestination("ord-test", "/change-password"), "/change-password?project=ord-test");
  assert.equal(projectDestination("ord-test"), "/legacy-crm?project=ord-test");
  for (const attempt of ["https://example.com", "../other", "x#y", "x&admin=true", "%2F%2Fexample.com"]) {
    assert.equal(projectDestination(attempt), null);
  }
});
