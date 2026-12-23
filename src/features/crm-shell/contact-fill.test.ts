import assert from "node:assert/strict";
import test from "node:test";

import { readFileSync } from "node:fs";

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

test("the manager only copies the client link", () => {
  const page = readFileSync(new URL("../../../app/crm/clients/page.tsx", import.meta.url), "utf8");
  const route = readFileSync(new URL("../../../app/api/v1/crm-ui/contact-fill/route.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("./contact-fill-server.ts", import.meta.url), "utf8");
  const button = page.slice(page.indexOf("data-ask-client-details"), page.indexOf("Запросить данные у клиента"));
  assert.match(button, /navigator\.clipboard\?\.writeText\(url\)/);
  assert.match(button, /CRM не отправляет SMS и email/);
  assert.doesNotMatch(button, /sendSms|sendEmail|twilio|sms:/i);
  assert.doesNotMatch(route, /sendSms|sendEmail|twilio/i);
  assert.doesNotMatch(server, /sendSms|sendEmail|twilio|contactFillSms/);
  assert.match(route, /does not send SMS or email/);
});
