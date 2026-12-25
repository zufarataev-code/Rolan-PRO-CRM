import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { visitTimePassed } from "@/components/public-visit-card";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const card = readFileSync("src/components/public-visit-card.tsx", "utf8");

function body(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return stages.slice(start, stages.indexOf("\n}\n", start));
}

test("a visit whose time has passed is not shown on the КП page", () => {
  const now = Date.parse("2026-12-24T20:00:00Z");
  assert.equal(visitTimePassed({ at: "2026-12-23T17:00:00Z", locked: null }, now), true);
  assert.equal(visitTimePassed({ at: "2026-12-26T17:00:00Z", locked: "started" }, now), true);
  assert.equal(visitTimePassed({ at: "2026-12-26T17:00:00Z", locked: null }, now), false);
  assert.equal(visitTimePassed({ at: "2026-12-26T17:00:00Z", locked: "en_route" }, now), false);
  assert.match(card, /if \(!standalone && visitTimePassed\(visit\)\) return null;/);
});

test("the КП window keeps its scroll and field changes wait for the press and the typing to end", () => {
  const open = body("openProposalWizard");
  assert.match(open, /proposalWizardScrollSnapshot\(\)/);
  assert.match(open, /proposalWizardScrollRestore\(scroll\)/);
  for (const name of ["proposalOfferEditSet", "proposalVariantDraftOffer", "proposalVariantDraftSet", "proposalVariantDraftRoom", "proposalVariantDraftLine"]) {
    assert.match(body(name), /proposalWizardRefresh\(oid, 'send'\)/, name);
    assert.doesNotMatch(body(name), /openProposalWizard\(oid, 'send'\)/, name);
  }
  const run = body("proposalWizardRefreshRun");
  assert.match(run, /__rpKpPointerDown\) \|\| proposalWizardFieldFocused\(\)/);
  assert.match(body("proposalWizardRefresh"), /proposalWizardWatchPointer\(\)/);
  // Codex on PR 954: days → date must show the date field while the select still has focus.
  assert.match(body("proposalWizardFieldFocused"), /\^\(INPUT\|TEXTAREA\)\$/);
  assert.doesNotMatch(body("proposalWizardFieldFocused"), /SELECT/);
});

const page = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function pageBody(name: string) {
  const start = page.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return page.slice(start, page.indexOf("\n}\n", start) + 2);
}

test("the SMS window opens on the template of the project's stage, never on «Project … is complete»", () => {
  const pick = new Function(`${pageBody("smsComposerTemplateKey")}; return smsComposerTemplateKey;`)();
  const templates = { completed: "ROLANPRO: Project {orderNo} is complete.", proposal_sent: "ROLANPRO: Proposal {orderNo} is ready: {portalUrl}" };
  assert.equal(pick({ status: "proposal_sent" }, templates), "proposal_sent");
  assert.equal(pick({ status: "measurement_done" }, templates), "");
  assert.equal(pick({ status: "completed" }, templates), "completed");
  const composer = pageBody("openSmsComposer");
  assert.doesNotMatch(composer, /templates\[keys\[0\]\]/);
  assert.match(composer, /Без шаблона/);
});

test("the КП window shows what Twilio reported for the WhatsApp and the SMS that replaced it", () => {
  const html = new Function("state", "academyEsc", `${body("proposalPhoneDeliveryStatusRu")}\n}\n${body("proposalPhoneDeliveryHtml")}\n}\nreturn proposalPhoneDeliveryHtml;`)(
    {
      _kpPhoneDelivery: {
        p1: {
          at: 0,
          rows: [
            { channel: "sms", status: "delivered", to: "+18185550100", at: "2026-12-24T21:10:30Z", fallback_of: "WA1" },
            { channel: "whatsapp", status: "undelivered", error_code: "63016", detail: "Не доставлено: клиент не писал нам в WhatsApp последние 24 часа (Twilio 63016)", to: "+18185550100", at: "2026-12-24T21:09:00Z", sms_fallback: "sent" },
          ],
        },
      },
    },
    (value: unknown) => String(value ?? ""),
  );
  const out = html("p1");
  assert.match(out, /SMS вместо WhatsApp<\/b> \+18185550100: <span[^>]*>доставлено/);
  assert.match(out, /WhatsApp<\/b> \+18185550100: <span[^>]*>не доставлено<\/span> — клиент не писал нам в WhatsApp последние 24 часа \(Twilio 63016\) · ушло SMS/);
  assert.equal(html("nothing"), "");
  const send = body("proposalWizardSendNow");
  assert.match(send, /proposalPhoneDeliveryWatch\(oid,/);
});
