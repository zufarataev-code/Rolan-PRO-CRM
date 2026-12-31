process.env.TZ = "America/Los_Angeles";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildTeamCallRows, leadLookupTails, leadsByPhone, teamCallExtension, teamCallQuery, teamCallRange, teamCallTotals, teamCallTotalsFromGroups, type TeamCallRecord } from "@/features/zadarma/team-calls-core";
import { projectPeriodRange } from "@/features/crm-shell/project-period";

const names = new Map([["100", "Danil"], ["101", "Karina"]]);
const call = (over: Partial<TeamCallRecord>): TeamCallRecord => ({
  pbx_call_id: "in_1", direction: "outgoing", phone_number: "18055550100", internal_number: "100", disposition: "answered",
  duration_seconds: 75, is_recorded: true, started_at: "2026-12-19T10:00:00.000Z", analyzed_at: null, ...over,
});

test("the calls are counted by the borders of the page's period in Los Angeles", () => {
  const now = new Date(2026, 11, 26, 22, 30); // Saturday evening, already Dec 27 in UTC
  const asked = (unit: string, offset = 0, extension = "") => new URLSearchParams(teamCallQuery(projectPeriodRange(unit, offset, now), extension));
  const range = (unit: string, offset = 0) => {
    const params = asked(unit, offset);
    const { from, to } = teamCallRange(params.get("from"), params.get("to"));
    return [from?.toISOString() ?? null, to?.toISOString() ?? null];
  };
  assert.deepEqual(range("day"), ["2026-12-26T08:00:00.000Z", "2026-12-27T08:00:00.000Z"]);
  assert.deepEqual(range("day", -1), ["2026-12-25T08:00:00.000Z", "2026-12-26T08:00:00.000Z"]);
  assert.deepEqual(range("week"), ["2026-12-21T08:00:00.000Z", "2026-12-28T08:00:00.000Z"], "from Monday");
  assert.deepEqual(range("month", -1), ["2026-11-01T07:00:00.000Z", "2026-12-01T08:00:00.000Z"], "November starts in summer time");
  assert.deepEqual(range("year"), ["2026-01-01T08:00:00.000Z", "2027-01-01T08:00:00.000Z"]);
  assert.deepEqual(range("all"), [null, null]);
  assert.equal(asked("all").toString(), "");
  assert.equal(asked("week", 0, "100").get("extension"), "100");
});

test("a border that is not a moment is no border, and the employee is a three-digit number", () => {
  assert.deepEqual(teamCallRange("30", "2026-12-99T00:00:00Z"), { from: null, to: null });
  assert.deepEqual(teamCallRange(null, undefined), { from: null, to: null });
  assert.equal(teamCallExtension("100"), "100");
  assert.equal(teamCallExtension("1000"), "");
  assert.equal(teamCallExtension("abc"), "");
});

test("each call names the employee and the lead with that phone, newest first", () => {
  const leads = leadsByPhone([
    { lead_id: "L2", name: "Anna Lee", phone: "(805) 555-0100" },
    { lead_id: "L1", name: "Old lead", phone: "805-555-0100" },
  ]);
  const rows = buildTeamCallRows([
    call({}),
    call({ pbx_call_id: "in_2", direction: "incoming", phone_number: "13105550111", internal_number: "102", disposition: "no answer", duration_seconds: 0, is_recorded: false, started_at: "2026-12-19T11:00:00.000Z" }),
    call({ pbx_call_id: "in_3", internal_number: "101", started_at: "2026-12-18T09:00:00.000Z", analyzed_at: "2026-12-18T10:00:00.000Z" }),
  ], names, leads);
  assert.deepEqual(rows.map((row) => row.pbxCallId), ["in_2", "in_1", "in_3"]);
  assert.equal(rows[0].who, "вн. 102", "an internal number without a pinned name still shows");
  assert.equal(rows[0].result, "Пропущенный");
  assert.equal(rows[0].client, "");
  assert.equal(rows[1].who, "Danil");
  assert.equal(rows[1].client, "Anna Lee", "the newest lead with the phone is the client");
  assert.equal(rows[1].leadId, "L2");
  assert.equal(rows[1].result, "Разговор 1:15");
  assert.equal(rows[2].reviewed, true);
});

test("leads are looked up by the last four digits of the calls' phones", () => {
  assert.deepEqual(leadLookupTails([{ phone_number: "18055550100" }, { phone_number: "+1 805 555 0100" }, { phone_number: "123" }]), ["0100"]);
});

test("totals count calls, talks and minutes per employee, the longest talker first", () => {
  const rows = buildTeamCallRows([
    call({}),
    call({ pbx_call_id: "in_2", duration_seconds: 0, disposition: "busy" }),
    call({ pbx_call_id: "in_3", internal_number: "101", duration_seconds: 300 }),
  ], names, new Map());
  assert.deepEqual(teamCallTotals(rows), [
    { extension: "101", who: "Karina", calls: 1, talks: 1, seconds: 300 },
    { extension: "100", who: "Danil", calls: 2, talks: 1, seconds: 75 },
  ]);
});

test("only the owner reads the team's calls, and the page sits in the owner's menu", () => {
  const route = readFileSync("app/api/v1/integrations/zadarma/team-calls/route.ts", "utf8");
  assert.match(route, /const OWNER_ONLY = \[ROLE_CODES\.OWNER\] as const;/);
  assert.match(route, /requireRequestSession\(request, OWNER_ONLY\)/);
  const page = readFileSync("app/crm/calls/page.tsx", "utf8");
  assert.match(page, /!session\.roles\.includes\(ROLE_CODES\.OWNER\)\) redirect\("\/crm"\)/);
  const nav = readFileSync("src/features/crm-shell/nav.ts", "utf8");
  assert.match(nav, /\{ title: "Звонки команды", href: "\/crm\/calls", icon: HeadphonesIcon, ownerOnly: true \}/);
});

test("a second tap on «Позвонить» does not start a second Zadarma call, and the manager is told the call is recorded", () => {
  const button = readFileSync("src/features/crm-shell/lead-call.tsx", "utf8");
  // A ref, not `busy`: a fast double tap fires before React re-renders, so `busy` would still read false.
  assert.match(button, /event\.preventDefault\(\);\n\s+if \(calling\.current\) return;\n\s+calling\.current = true;\n\s+setBusy\(true\);/);
  const calls = readFileSync("src/features/zadarma/lead-calls.ts", "utf8");
  assert.match(calls, /This call may be recorded/);
  assert.match(calls, /соединит с клиентом\. \$\{RECORDING_NOTICE\}/);
});

test("totals from database groups count the whole period and merge one extension's spellings", () => {
  const names = new Map([["100", "Данил"]]);
  assert.deepEqual(
    teamCallTotalsFromGroups([
      { internal_number: "100", calls: 250, talks: 200, seconds: 30000 },
      { internal_number: " 100", calls: 100, talks: 50, seconds: 6000 },
      { internal_number: "101", calls: 5, talks: 4, seconds: 600 },
      { internal_number: null, calls: 2, talks: 0, seconds: 0 },
    ], names),
    [
      { extension: "100", who: "Данил", calls: 350, talks: 250, seconds: 36000 },
      { extension: "101", who: "вн. 101", calls: 5, talks: 4, seconds: 600 },
      { extension: "—", who: "Без внутреннего номера", calls: 2, talks: 0, seconds: 0 },
    ],
  );
});
