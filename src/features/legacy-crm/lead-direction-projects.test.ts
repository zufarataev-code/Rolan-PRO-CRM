import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const legacyCrm = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function directionDetector() {
  const rules = legacyCrm.match(/const LEAD_DIRECTION_RULES = \[[\s\S]*?\n\];/)?.[0];
  const fn = legacyCrm.match(/function leadServiceDirectionId[\s\S]*?\n}/)?.[0];
  assert.ok(rules && fn, "direction detector present");
  const services = ["smart_film", "solar_film", "protective_film", "decorative_film", "privacy_film"].map((id) => ({ id }));
  return new Function("ORDER_PRIMARY_SERVICES", `${rules}\n${fn}\nreturn leadServiceDirectionId;`)(services) as (
    lead: { notes?: string; message?: string },
  ) => string;
}

test("ad lead service answer becomes the project direction", () => {
  const detect = directionDetector();
  const meta = "Meta instant form quote request\nwhich_window_film_service_are_you_considering?: Solar / heat control film\nCampaign: RP | Leads | Los Angeles County";
  assert.equal(detect({ notes: meta }), "solar_film");
  assert.equal(detect({ notes: "Service: Smart Film\nCity: LA" }), "smart_film");
  assert.equal(detect({ notes: "service: Anti-Graffiti Film" }), "protective_film");
  assert.equal(detect({ notes: "service: Decorative / frosted film" }), "decorative_film");
  assert.equal(detect({ notes: "service: Privacy film" }), "privacy_film");
  // The campaign name must not override an explicit service answer.
  assert.equal(detect({ notes: "service: Security film\nCampaign: Solar | LA 35-60" }), "protective_film");
  assert.equal(detect({ notes: "Hello, call me please" }), "");
  assert.equal(detect({}), "");
});

test("lead projects carry the direction and wait for the measurer's film choice", () => {
  assert.match(legacyCrm, /\.\.\.\(leadDirection \? orderDirectionFields\(leadDirection\.id/);
  assert.match(legacyCrm, /filmChoicePending: true/);
  assert.match(legacyCrm, /направление: \$\{leadDirection\.title\}, плёнку выберет замерщик/);
});

test("incoming leads cannot reserve a project from a background tab", () => {
  assert.doesNotMatch(legacyCrm, /autoCreateDirectionProjects|startLeadAutoProjects/);
  const manual = legacyCrm.match(/async function convertLead\(leadId\)[\s\S]*?\n\}/)?.[0] || "";
  assert.match(manual, /confirm\(/);
  assert.ok(manual.indexOf("confirm(") < manual.indexOf("await convertLeadOnce("));
  assert.match(legacyCrm, /confirmed_by_manager: true/);
  const route = readFileSync("app/api/v1/leads/[leadId]/claim/route.ts", "utf8");
  assert.match(route, /action === "claim" && body\?\.confirmed_by_manager !== true/);
  assert.ok(route.indexOf("lead_conversion_confirmation_required") < route.indexOf("tx.lead.updateMany"));
});

test("manager can create a project with only a direction — film is chosen on site", () => {
  assert.match(legacyCrm, /data-cashier-direction-only/);
  assert.match(legacyCrm, /Линейку и плёнку выберет замерщик на объекте/);
  const create = legacyCrm.match(/function createOrder\(nextStep = 'project'\)[\s\S]*?\n}/)?.[0] || "";
  assert.match(create, /const directionOnlyId = !selectedOfferings\.length && state\._newOrderDirectionOnly/);
  assert.match(create, /\.\.\.\(offering \? \{ offeringId: offering\.id, offeringName: offering\.name \} : \{ filmChoicePending: true \}\)/);
  assert.match(legacyCrm, /newOrderSelectedOfferings\(\)\.length > 0 \|\| Boolean\(state\._newOrderDirectionOnly\)/);
});
