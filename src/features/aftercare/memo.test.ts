import assert from "node:assert/strict";
import test from "node:test";

import { existsSync, statSync } from "node:fs";

import { AFTERCARE_GUIDE_PDF_PATH, aftercareEmail, aftercarePdfUrl, aftercareSections, aftercareSms, aftercareUrl, normalizeAftercareFilms } from "./memo";

test("CRM directions become film types; unknown words fall back to solar", () => {
  assert.deepEqual(normalizeAftercareFilms("protective_film, solar_film"), ["solar", "safety"]);
  assert.deepEqual(normalizeAftercareFilms(["smart_film", "privacy_film", "smart"]), ["privacy", "smart"]);
  assert.deepEqual(normalizeAftercareFilms("whatever"), ["solar"]);
  assert.deepEqual(normalizeAftercareFilms(null), ["solar"]);
});

test("the guide link carries the film types and no client data", () => {
  assert.equal(aftercareUrl("https://crm.example.com/", ["decorative_film"]), "https://crm.example.com/care?film=decorative");
  assert.equal(aftercareUrl("https://crm.example.com", "protective_film solar_film"), "https://crm.example.com/care?film=solar,safety");
});

test("the day-one answers are in the SMS: cleaning, haze, doors (the 2026-12-19 client question)", () => {
  const sms = aftercareSms({ films: ["solar"], orderNo: "R-261219-001", url: "https://x/care?film=solar" });
  assert.match(sms, /^Rolan PRO: your window film is installed \(R-261219-001\)/);
  assert.match(sms, /don't clean the glass for 30 days/);
  assert.match(sms, /2-4 weeks/);
  assert.match(sms, /doors are fine to use gently/);
  assert.match(sms, /Care guide: https:\/\/x\/care\?film=solar$/);
  assert.ok(sms.length < 400, `SMS is ${sms.length} characters`);
});

test("safety film says it dries longer and has the silicone rule", () => {
  assert.match(aftercareSms({ films: ["safety"], url: "u" }), /2-6 weeks/);
  const text = JSON.stringify(aftercareSections(["safety"]));
  assert.match(text, /up to 6 weeks/);
  assert.match(text, /silicone for 48 hours/);
});

test("smart film alone has its own rules and none of the wet-film ones", () => {
  const sections = aftercareSections(["smart_film"]);
  assert.deepEqual(sections.map((section) => section.title), ["Smart film", "Questions"]);
  const sms = aftercareSms({ films: ["smart_film"], url: "u" });
  assert.doesNotMatch(sms, /30 days/);
  assert.match(sms, /keep the power supply dry/);
});

test("the email is English, greets the client by name and links the same guide", () => {
  const email = aftercareEmail({ films: ["solar_film", "privacy_film"], clientName: "Kenya", orderNo: "R-1", url: "https://x/care?film=solar,privacy" });
  assert.equal(email.subject, "Caring for your new window film - R-1");
  assert.match(email.body, /^Hi Kenya,/);
  assert.match(email.body, /Cleaning\n- Don't clean the glass with film for 30 days\./);
  assert.match(email.body, /Privacy film\n- Mirror and reflective films/);
  assert.match(email.body, /The same guide online: https:\/\/x\/care\?film=solar,privacy/);
  assert.doesNotMatch(email.body, /[А-Яа-яЁё]/);
});

test("the SMS and the email link the visual PDF guide, and the PDF is in public/guides", () => {
  const pdfUrl = aftercarePdfUrl("https://crm.example.com/");
  assert.equal(pdfUrl, "https://crm.example.com/guides/rolanpro-film-care-guide.pdf");
  const sms = aftercareSms({ films: ["solar"], url: "https://x/care?film=solar", pdfUrl });
  assert.match(sms, /Care guide: https:\/\/crm\.example\.com\/guides\/rolanpro-film-care-guide\.pdf$/);
  const email = aftercareEmail({ films: ["safety"], clientName: "Ann", url: "https://x/care?film=safety", pdfUrl });
  assert.match(email.body, /Your care guide \(PDF\): https:\/\/crm\.example\.com\/guides\/rolanpro-film-care-guide\.pdf/);
  assert.match(email.body, /The same guide online: https:\/\/x\/care\?film=safety/);
  const file = `public${AFTERCARE_GUIDE_PDF_PATH}`;
  assert.ok(existsSync(file), "the client PDF is committed");
  assert.ok(statSync(file).size < 2_000_000, "the PDF stays small enough for a phone");
});
