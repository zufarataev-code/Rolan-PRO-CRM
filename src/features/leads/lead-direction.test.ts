import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { detectLeadDirection, directionFromText, formServiceAnswers, leadChannel } from "./lead-direction";

const none = { campaigns: [], pages: [], formAnswers: [], callTrackers: [] };

test("a campaign name decides first: «Smart film LA — Search» is smart film", () => {
  const result = detectLeadDirection({ ...none, campaigns: ["Smart film LA — Search"], pages: ["https://rolan-pro.com/solar-film"] });
  assert.equal(result.code, "smart");
  assert.equal(result.reason, "кампания «Smart film LA — Search»");
  assert.equal(result.manual, false);
});

test("no direction word in the campaign: the site page decides", () => {
  const result = detectLeadDirection({ ...none, campaigns: ["Window film LA"], pages: ["https://rolan-pro.com/privacy-film?gclid=abc"] });
  assert.equal(result.code, "privacy");
  assert.equal(result.reason, "страница /privacy-film");
});

test("then the answer in the form, then the CallRail number", () => {
  assert.equal(detectLeadDirection({ ...none, formAnswers: ["Solar & Heat Control"] }).code, "solar");
  const call = detectLeadDirection({ ...none, callTrackers: ["Smart film ad number"] });
  assert.equal(call.code, "smart");
  assert.match(call.reason, /CallRail/);
});

test("nothing matched: «Уточнить», and a manager's choice always wins", () => {
  const unknown = detectLeadDirection({ ...none, campaigns: ["Brand LA"] });
  assert.equal(unknown.code, null);
  assert.equal(unknown.name, "Уточнить");
  const manual = detectLeadDirection({ ...none, campaigns: ["Smart film LA"] }, "decor");
  assert.deepEqual([manual.code, manual.manual], ["decor", true]);
  assert.equal(detectLeadDirection(none, "not-a-direction").code, null);
});

test("smart beats privacy in «smart privacy glass»; Russian words work too", () => {
  assert.equal(directionFromText("Smart privacy glass"), "smart");
  assert.equal(directionFromText("Защитная плёнка"), "safety");
  assert.equal(directionFromText("Декоративная"), "decor");
  assert.equal(directionFromText("тонировка окон"), "solar");
  assert.equal(directionFromText("Window film"), null);
});

test("form answers are read from site and Meta notes, but not from the free message", () => {
  const notes = "Website quote request (site form)\nService: Smart film\nMessage: too much sun in the bedroom\nwhich_service: Solar & Heat Control";
  assert.deepEqual(formServiceAnswers(notes), ["Smart film", "Solar & Heat Control"]);
});

test("channel: the ad network wins over the page; calls, bot and cold calls keep their own badge", () => {
  assert.equal(leadChannel("website", [{ gclid: "abc" }]).code, "google");
  assert.equal(leadChannel("website", [{ utm_source: "facebook" }]).code, "facebook");
  assert.equal(leadChannel("website", []).code, "website");
  assert.equal(leadChannel("meta_lead_ads").code, "facebook");
  assert.equal(leadChannel("callrail").code, "call");
  assert.equal(leadChannel("callrail", [{ gclid: "x" }]).label, "Звонок · Google Ads");
  assert.equal(leadChannel("facebook_messenger").code, "messenger");
  assert.equal(leadChannel("cold_call").code, "cold");
  assert.equal(leadChannel("referral").code, "referral");
});

test("the leads screen shows the badge and the picker, and the server saves only known directions", () => {
  const page = readFileSync("app/crm/leads/page.tsx", "utf8");
  assert.match(page, /<SourceBadge code=\{row\.channel\.code\}/);
  assert.match(page, /<DirectionControl leadId=\{row\.id\}/);
  const route = readFileSync("app/api/v1/leads/[leadId]/route.ts", "utf8");
  assert.match(route, /!isLeadDirection\(body\.service_direction\)/);
  assert.match(readFileSync("prisma/schema.prisma", "utf8"), /service_direction\s+String\?\s+@db\.VarChar\(20\)/);
});
