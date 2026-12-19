import { readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { buildProposalEmail, buildProposalSms } from "./email";

test("proposal email uses the public client URL and explains PDF download", () => {
  const email = buildProposalEmail({
    clientName: "Taylor",
    proposalCode: "PRP-100",
    proposalTitle: "Window film proposal",
    publicUrl: "https://crm.example.com/proposal/public-token",
  });

  assert.match(email.subject, /PRP-100/);
  assert.match(email.body, /https:\/\/crm\.example\.com\/proposal\/public-token/);
  assert.match(email.body, /does not require access to the ROLANPRO CRM/);
  assert.match(email.body, /Download proposal/);
  assert.doesNotMatch(email.body, /legacy-crm/);
});

test("the SMS / WhatsApp text carries the link, the approve step and the office phone", () => {
  const en = buildProposalSms({ clientName: "Trace Newport", proposalCode: "PRC-75", proposalTitle: "Smart film", publicUrl: "https://crm.example/proposal/pp_x" });
  assert.equal(en, "Hi Trace, your Rolan PRO proposal PRC-75 is ready: https://crm.example/proposal/pp_x — pick the services and tap Approve. Questions? Call (424) 325-0512.");
  assert.ok(en.length < 320);
});

test("Owner, 2026-12-17: the client gets English only, a Russian CRM title never reaches them", () => {
  const sms = buildProposalSms({ clientName: null, proposalCode: null, proposalTitle: "Смарт", publicUrl: "https://crm.example/proposal/pp_y" });
  assert.equal(sms, "Hi, your Rolan PRO proposal is ready: https://crm.example/proposal/pp_y — pick the services and tap Approve. Questions? Call (424) 325-0512.");
  const email = buildProposalEmail({ clientName: "Ann", proposalCode: null, proposalTitle: "Солнцезащита", publicUrl: "https://x/proposal/t" });
  assert.equal(email.subject, "Your ROLANPRO proposal package");
  assert.doesNotMatch(`${email.subject}\n${email.body}\n${sms}`, /\p{Script=Cyrillic}/u);
});

test("the public proposal page is English for the client; Russian only for a signed-in manager", () => {
  const page = readFileSync(path.join(process.cwd(), "app/proposal/[accessToken]/page.tsx"), "utf8");
  assert.match(page, /initialLanguage=\{employee && lang === "ru" \? "ru" : "en"\}/);
  assert.match(page, /allowRussian=\{employee\}/);
  const pkg = readFileSync(path.join(process.cwd(), "src/components/public-proposal-package.tsx"), "utf8");
  assert.match(pkg, /useState<Language>\(allowRussian \? initialLanguage : "en"\)/);
  assert.match(pkg, /\{allowRussian \? \(/);
});

test("proposal email carries the holiday line only when one is given", () => {
  const base = { clientName: "Ann", proposalCode: "PRP-1", proposalTitle: "Film", publicUrl: "https://x/proposal/t" };
  assert.doesNotMatch(buildProposalEmail(base).body, /Happy Holidays/);
  const festive = buildProposalEmail({ ...base, holidayLine: "🎄 Happy Holidays from Rolan PRO!" }).body;
  assert.match(festive, /🎄 Happy Holidays from Rolan PRO!\n\nROLANPRO$/);
});
