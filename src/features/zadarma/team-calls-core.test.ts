import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildTeamCallRows, leadLookupTails, leadsByPhone, teamCallDays, teamCallExtension, teamCallTotals, teamCallTotalsFromGroups, type TeamCallRecord } from "@/features/zadarma/team-calls-core";

const names = new Map([["100", "Danil"], ["101", "Karina"]]);
const call = (over: Partial<TeamCallRecord>): TeamCallRecord => ({
  pbx_call_id: "in_1", direction: "outgoing", phone_number: "18055550100", internal_number: "100", disposition: "answered",
  duration_seconds: 75, is_recorded: true, started_at: "2026-12-19T10:00:00.000Z", analyzed_at: null, ...over,
});

test("the owner's filters take only the offered spans and a three-digit internal number", () => {
  assert.equal(teamCallDays("30"), 30);
  assert.equal(teamCallDays("5"), 14);
  assert.equal(teamCallDays(null), 14);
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
  assert.equal(rows[1].recorded, true);
  const kept = buildTeamCallRows([call({ is_recorded: false, recording_id: "rec-1" })], names, leads);
  assert.equal(kept[0].recorded, true);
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
  assert.match(button, /event\.preventDefault\(\);\n\s+\/\/ .*\n\s+if \(busy\) return;\n\s+setBusy\(true\);/);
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
