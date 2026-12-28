import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { messengerReferral, messagingReferral } from "./messaging-referral";
import { whatsappMessages } from "./whatsapp-cloud";
import { buildFacebookMessengerLeadNotes, parseFacebookMessengerBookingPayload } from "./facebook-messenger-core";
import { GET, POST } from "../../../app/api/webhooks/whatsapp/route";

const at = new Date("2026-12-09T19:00:00.000Z");
const ad = "120255924957540230";
const booking = parseFacebookMessengerBookingPayload({
  external_event_id: "event", external_contact_id: "fixture", page_id: "100",
  name: "Test", phone: "+12025550101", scheduled_start_at: "2027-01-20T18:00:00Z",
  scheduled_end_at: "2027-01-20T19:00:00Z", ad_id: ad, ad_source: "ADS", ad_observed_at: at.toISOString(),
});

test("a booking carries the original paid ad but a form, tag or missing proof gets no direct credit", () => {
  const first = messengerReferral(booking);
  assert.equal(first?.ad_id, ad);
  assert.equal(first?.adset_id, "120255792089100230");
  assert.equal(first?.campaign_id, "120255792069620230");
  assert.equal(first?.observed_at, at.toISOString());
  const notes = buildFacebookMessengerLeadNotes({ ...booking, ad_source: undefined, ad_title: "Smart Film", ad_ref: "tag" });
  assert.match(notes, /Referral \(unattributed\): Smart Film \/ tag \/ 120255924957540230/);
  assert.doesNotMatch(notes, /^Ad:/m);
  for (const change of [{ form_summary: true }, { ad_source: "SHORTLINK" }, { ad_id: undefined, ad_title: "Smart Film" },
    { ad_id: "not-a-number" }, { ad_observed_at: undefined }, { ad_observed_at: "bad" }, { ad_source: undefined }]) {
    assert.equal(messengerReferral({ ...booking, ...change }), null);
  }
  const other = messengerReferral({ ...booking, ad_id: "98765" });
  assert.equal(other?.ad_id, "98765");
  assert.equal(other?.campaign_id, null);
  assert.equal(other?.adset_id, null);
  assert.equal(messagingReferral("twilio_whatsapp", "ad", ad, at), null);
  assert.equal(messagingReferral("twilio_whatsapp", "ad", "120256011952040230", at), null);
  assert.equal(messagingReferral("twilio_whatsapp", "ad", "98765", at)?.time_source, "received");
  assert.equal(messagingReferral("twilio_whatsapp", "post", "98765", at), null);
});

test("Cloud API scopes messages to account and destination, excluding statuses, echoes, organic and post referrals from paid", () => {
  const m = { from: "12025550123", timestamp: String(at.getTime() / 1000), type: "text", text: { body: "Test" } };
  const value = { messaging_product: "whatsapp", metadata: { phone_number_id: "222" },
    messages: [
      { ...m, id: "wamid.first", referral: { source_type: "ad", source_id: "120256011952040230", ctwa_clid: "private-click" } },
      { ...m, id: "wamid.later" },
      { ...m, id: "wamid.post", referral: { source_type: "post", source_id: "123" } },
      { ...m, id: "wamid.system", type: "system" },
    ] };
  const data = { object: "whatsapp_business_account", entry: [{ id: "111", changes: [
    { field: "messages", value }, { field: "smb_message_echoes", value },
    { field: "messages", value: { ...value, messages: undefined, statuses: [{}] } },
  ] }] };
  assert.deepEqual(whatsappMessages(data, "wrong", "222"), []);
  assert.deepEqual(whatsappMessages(data, "111", "wrong"), []);
  const messages = whatsappMessages(data, "111", "222")!;
  assert.equal(messages.length, 3);
  assert.equal(messages[0].referral?.adset_id, "120256011895250230");
  assert.equal(messages[0].referral?.observed_at, at.toISOString());
  assert.doesNotMatch(JSON.stringify(messages[0].referral), /private-click|12025550123/);
  assert.equal(messages[1].referral, null);
  assert.equal(messages[2].referral, null);
});

test("Cloud webhook requires configuration, challenge token and signature", async () => {
  const url = "https://crm.test/api/webhooks/whatsapp";
  const req = () => new Request(url, { method: "POST", body: "{}" });
  delete process.env.WHATSAPP_CLOUD_APP_SECRET;
  assert.equal((await POST(req())).status, 503);
  Object.assign(process.env, { WHATSAPP_CLOUD_APP_SECRET: "test", WHATSAPP_CLOUD_ACCOUNT_ID: "111",
    WHATSAPP_CLOUD_PHONE_NUMBER_ID: "222", WHATSAPP_CLOUD_VERIFY_TOKEN: "offline" });
  assert.equal((await POST(req())).status, 401);
  const batch = JSON.stringify({ object: "whatsapp_business_account", entry: [], padding: "x".repeat(150_000) });
  const signature = "sha256=" + createHmac("sha256", "test").update(batch).digest("hex");
  assert.equal((await POST(new Request(url, { method: "POST", body: batch, headers: { "x-hub-signature-256": signature } }))).status, 200);
  assert.equal((await POST(new Request(url, { method: "POST", body: "x".repeat(3 * 1024 * 1024 + 1) }))).status, 413);
  assert.equal(GET(new Request(url)).status, 403);
  assert.equal(await GET(new Request(url + "?hub.mode=subscribe&hub.verify_token=offline&hub.challenge=42")).text(), "42");
});
