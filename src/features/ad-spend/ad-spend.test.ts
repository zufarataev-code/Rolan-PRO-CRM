import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { adSpendOf, adSpendReport, checkAdSpend, lastDayOf, monthOfPeriod, nextDay, parseAmount } from "./ad-spend";

test("a sum is read the way people write it, and an unclear one is refused", () => {
  for (const text of ["6 001,81", "6\u00a0001,81", "6,001.81", "6.001,81", "$6001.81", "6001,81"]) assert.equal(parseAmount(text), 6001.81, text);
  assert.equal(parseAmount("1,297"), 1297);
  assert.equal(parseAmount("0"), 0);
  assert.equal(parseAmount("  "), null);
  for (const text of ["abc", "-5", "1.2.3", "12,3456", "1.297", "1e5", "99999999999"]) assert.equal(parseAmount(text), undefined, text);
});

test("months and days are plain calendar dates", () => {
  assert.equal(lastDayOf("2028-02"), "2028-02-29");
  assert.equal(nextDay("2026-12-31"), "2027-01-01");
});

test("the card shows the month of the period chosen above", () => {
  const today = "2026-12-28";
  for (const [from, to, month] of [
    ["2026-12-01", "2026-12-31", "2026-12"], ["2026-11-01", "2026-11-30", "2026-11"], ["2027-01-01", "2027-01-31", "2027-01"],
    // The week that is running when the year turns stays in December until January begins.
    ["2026-12-28", "2027-01-03", "2026-12"], ["2026-11-30", "2026-12-06", "2026-12"], ["2026-10-05", "2026-10-05", "2026-10"],
    ["2026-01-01", "2026-12-31", "2026-12"], ["2025-01-01", "2025-12-31", "2025-12"], ["2019-01-01", "2026-12-28", "2026-12"],
  ]) assert.equal(monthOfPeriod(from, to, today), month, `${from} ${to}`);
  for (const [from, to] of [[null, null], ["2026-11-31", "2026-12-01"], ["2026-11-10", "2026-11-01"], ["x", "2026-11-01"]]) assert.equal(monthOfPeriod(from, to, today), "2026-12");
});

test("only a clear record is saved", () => {
  const good = { channel: "google", month: "2026-11", total: 1000, smart: 300.1, protective: 200.2, through: "2026-11-20" };
  assert.deepEqual(checkAdSpend(good), { ok: true, value: good });
  assert.deepEqual(checkAdSpend({ ...good, through: "2026-11-30" }), { ok: true, value: { ...good, through: null } }, "the last day is the whole month");
  assert.deepEqual(checkAdSpend({ ...good, total: null, smart: null, protective: null }), { ok: true, value: { ...good, total: null, smart: null, protective: null, through: null } });
  // Cents that a computer does not add up exactly still fill the total.
  assert.equal(checkAdSpend({ ...good, total: 0.3, smart: 0.1, protective: 0.2 }).ok, true);
  for (const bad of [
    null, {}, { ...good, channel: "tiktok" }, { ...good, month: "2026-13" }, { ...good, total: "1000" }, { ...good, total: -1 }, { ...good, total: Infinity },
    { ...good, total: null }, { ...good, smart: 900 }, { ...good, through: "2026-12-01" }, { ...good, through: "2026-11-31" }, { ...good, through: 20 },
  ]) assert.equal(checkAdSpend(bad).ok, false, JSON.stringify(bad));
});

test("a lead is counted for its channel, and only up to the day the spend covers", () => {
  const leads = [
    { day: "2026-11-03", tag: "google_ads" }, { day: "2026-11-20", tag: "google_lead_form" }, { day: "2026-11-21", tag: "google_ads" },
    { day: "2026-11-30", tag: "meta" }, { day: "2026-12-01", tag: "meta" }, { day: "2026-11-04", tag: "website" },
  ];
  const google = adSpendOf({ total: 1000.5, smart: 300.1, protective: null, through: "2026-11-20" });
  assert.equal(google.other, 700.4);
  const one = adSpendReport({ month: "2026-11", today: "2026-12-05", spend: { google }, leads });
  assert.deepEqual(one.rows.map((row) => [row.label, row.leads, row.costPerLead]), [["Google", 2, 500.25], ["Facebook", 1, null]]);
  assert.equal(one.total, null, "with one channel missing there is no total");

  const facebook = adSpendOf({ total: 400, smart: null, protective: null, through: null });
  assert.equal(facebook.other, null);
  const both = adSpendReport({ month: "2026-11", today: "2026-12-05", spend: { google, facebook }, leads });
  assert.deepEqual(both.total, { spend: 1400.5, leads: 3, costPerLead: 466.83 });
  assert.equal(adSpendReport({ month: "2026-10", today: "2026-10-05", spend: { facebook }, leads }).rows[1].costPerLead, null, "no leads, no price of a lead");
});

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(path.join(folder, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(folder, entry.name)] : []));

test("the spend is for analysis only: nothing about profit, cash, the bank or payroll reads it", () => {
  const readers = [...files("src"), ...files("app")].filter((file) => !file.endsWith("ad-spend.test.ts") && /adChannelSpend|ad_channel_spend/.test(readFileSync(file, "utf8")));
  assert.deepEqual(readers, [path.join("src", "features", "ad-spend", "store.ts")]);
  const users = [...files("src"), ...files("app")].filter((file) => !file.startsWith(path.join("src", "features", "ad-spend")) && /features\/ad-spend/.test(readFileSync(file, "utf8")));
  assert.deepEqual(users.sort(), [path.join("app", "api", "v1", "crm-ui", "ad-spend", "route.ts"), path.join("app", "crm", "analytics", "page.tsx")]);
});

test("the server gives and takes the spend only from the owner", () => {
  const route = readFileSync("app/api/v1/crm-ui/ad-spend/route.ts", "utf8");
  assert.equal((route.match(/export async function (GET|PUT)/g) ?? []).length, 2);
  assert.equal((route.match(/requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/g) ?? []).length, 2);
  assert.doesNotMatch(route, /ROLE_CODES\.(?!OWNER)/);
});
