import assert from "node:assert/strict";
import test from "node:test";

import { readUpsAnswer, upsBatch, upsCheckDue, upsToken, upsTrack, UpsApiError } from "./ups-api";

const TRACK = "1Z999AA10123456784";
const NOW = new Date("2027-01-02T18:00:00Z");
const answer = (extra: Record<string, unknown>) => ({ trackResponse: { shipment: [{ inquiryNumber: TRACK, package: [{ trackingNumber: TRACK, ...extra }] }] } });

test("the expected day, a moved day and the arrival are read; places are not", () => {
  const going = readUpsAnswer(answer({ deliveryDate: [{ type: "SDD", date: "20270105" }], deliveryTime: { type: "EDW", startTime: "133000", endTime: "163000" }, activity: [{ location: { address: { city: "FARVILLE", country: "XX" } }, status: { type: "I", description: "Departed from Facility" } }], referenceNumber: [{ type: "PACKAGE", number: "R-261223-502" }] }), TRACK, NOW);
  assert.deepEqual([going?.status, going?.eta, going?.etaTime, going?.references], ["transit", "2027-01-05", "13:30–16:30", ["R-261223-502"]]);
  assert.doesNotMatch(JSON.stringify(going), /FARVILLE|XX/);
  assert.equal(readUpsAnswer(answer({ deliveryDate: [{ type: "SDD", date: "20270105" }, { type: "RDD", date: "20270107" }], activity: [{ status: { type: "X", description: "A mechanical failure has caused a delay" } }] }), TRACK, NOW)?.eta, "2027-01-07");
  const here = readUpsAnswer(answer({ deliveryDate: [{ type: "DEL", date: "20270102" }], activity: [{ date: "20270102", status: { type: "D", description: "DELIVERED" } }] }), TRACK, NOW);
  assert.deepEqual([here?.status, here?.deliveredOn], ["delivered", "2027-01-02"]);
  assert.equal(readUpsAnswer({ response: { errors: [] } }, TRACK, NOW), null);
});

test("the key goes only to UPS, and a refusal is told from an unknown number", async () => {
  const calls: Array<{ url: string; auth: string }> = [];
  const fake = (status: number, body: unknown) => (async (url: unknown, init?: { headers?: Record<string, string> }) => {
    calls.push({ url: String(url), auth: init?.headers?.Authorization ?? "" });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  assert.equal(await upsToken({ client_id: "id", client_secret: "secret" }, fake(200, { access_token: "pass" })), "pass");
  assert.equal(await upsTrack("pass", TRACK, fake(404, {}), NOW), null);
  await assert.rejects(() => upsToken({ client_id: "id", client_secret: "bad" }, fake(401, {})), (error: unknown) => error instanceof UpsApiError && !/bad/.test(error.message));
  assert.ok(calls.every((call) => call.url.startsWith("https://onlinetools.ups.com/")));
});

test("every 6 hours, every 2 hours from the day before, never after the arrival", () => {
  const row = (extra: Record<string, unknown> = {}) => ({ status: "transit", eta: "2027-01-08", checkedAt: new Date(NOW.getTime() - 3 * 3_600_000), createdAt: new Date(NOW.getTime() - 86_400_000), ...extra });
  assert.equal(upsCheckDue(row(), NOW), false);
  assert.equal(upsCheckDue(row({ checkedAt: new Date(NOW.getTime() - 7 * 3_600_000) }), NOW), true);
  assert.equal(upsCheckDue(row({ eta: "2027-01-03" }), NOW), true);
  assert.equal(upsCheckDue(row({ checkedAt: null }), NOW), true);
  assert.equal(upsCheckDue(row({ status: "delivered", checkedAt: null }), NOW), false);
  assert.equal(upsCheckDue(row({ eta: null, checkedAt: null, createdAt: new Date(NOW.getTime() - 50 * 86_400_000) }), NOW), false);
});

test("numbers nobody asks about any more never take the place of the ones on their way", () => {
  const row = (extra: object = {}) => ({ status: "transit", eta: "2027-01-09" as string | null, checkedAt: null as Date | null, createdAt: NOW, ...extra });
  const old = Array.from({ length: 80 }, () => row({ eta: null, createdAt: new Date(NOW.getTime() - 50 * 86_400_000) }));
  const live = row();
  assert.deepEqual(upsBatch([...old, live], NOW), [live]);
  assert.equal(upsBatch(Array.from({ length: 80 }, () => row()), NOW).length, 60);
});
