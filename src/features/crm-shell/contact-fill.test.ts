import assert from "node:assert/strict";
import test from "node:test";

import { applyContactFill, clientFillFields, contactFillSms, readContactFillToken, signContactFillToken } from "./contact-fill";

test("a contact link opens one client and stops after 14 days", () => {
  const now = new Date("2026-12-22T16:00:00Z");
  const signed = signContactFillToken("c1", "secret", now);
  assert.equal(readContactFillToken(signed.token, "secret", now)?.clientId, "c1");
  assert.equal(readContactFillToken(signed.token, "other", now), null);
  assert.equal(readContactFillToken(signed.token, "secret", new Date("2027-01-06T16:00:00Z")), null);
});

test("the form asks only for missing or required fields and does not overwrite a filled value", () => {
  const client = { firstName: "Ann", lastName: "", phone: "3105550100", email: "", address: "1 Main St" };
  const shown = clientFillFields(client, undefined);
  assert.deepEqual(shown.keys, ["firstName", "lastName", "phone", "email", "address"]);
  const applied = applyContactFill(client, { ...shown.values, lastName: "Lee", email: "ann@example.com", firstName: "Anna", channel: "" }, shown.keys);
  assert.equal(applied.next.lastName, "Lee");
  assert.equal(applied.next.email, "ann@example.com");
  assert.equal(applied.next.firstName, "Ann");
  assert.equal(applied.conflicts[0]?.field, "firstName");
});

test("the suggested text is the owner's English line", () => {
  assert.equal(
    contactFillSms("Ann Lee", "https://example.test/c/tok"),
    "Hi Ann, this is Rolan Pro. Please fill in your contact details here so we can email you the proposal: https://example.test/c/tok",
  );
});
