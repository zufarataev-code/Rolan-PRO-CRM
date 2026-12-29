import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { businessRules, contactFieldRules, requiredFieldRules } from "../crm-shell/contact-field-rules";
import { withContactFieldRules } from "./contact-field-rules-ui";

test("defaults are optional and only boolean true enables a known rule", () => {
  assert.deepEqual(contactFieldRules(undefined), { email: false, lastName: false });
  assert.deepEqual(contactFieldRules({ email: true, lastName: "true", other: true }), { email: true, lastName: false });
});

test("required field defaults keep today's intake rules", () => {
  const rules = requiredFieldRules(undefined);
  assert.equal(rules.clientCreate.firstName, true);
  assert.equal(rules.clientCreate.phone, false);
  assert.equal(rules.clientCreate.email, false);
  assert.equal(rules.projectCreate.phone, true);
  assert.equal(rules.projectCreate.address, true);
  assert.equal(rules.projectCreate.lastName, false);
  assert.equal(rules.proposalSend.email, false);
  assert.equal(requiredFieldRules({ contactFieldRules: { email: true } }).projectCreate.email, true);
  assert.equal(businessRules(undefined).marginThresholdPercent, 20);
  assert.equal(businessRules(undefined).automations.materialReadiness, false);
  assert.equal(businessRules(undefined).automations.ownerPayrollInOutlook, false);
  assert.equal(businessRules({ automations: { ownerPayrollInOutlook: true } }).automations.ownerPayrollInOutlook, true);
});

test("the working CRM has owner controls and both create-contact forms use the rules", () => {
  const html = withContactFieldRules(readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8"));
  assert.match(html, /settingsPanelAttrs\('contact-fields'\)/);
  assert.match(html, /Обязательные поля и правила/);
  assert.match(html, /setRequiredStageField\('projectCreate', 'email', this.checked\)/);
  for (const name of ["createOrderClientFromOverlay", "createClient"]) {
    const block = html.split(`function ${name}() {`)[1].split("\n}")[0];
    assert.match(block, /requiredStageField\('/);
    assert.match(block, /Укажите email клиента/);
    assert.match(block, /Укажите фамилию клиента/);
  }
  const script = html.slice(html.indexOf("function ownerRulesSettings("), html.indexOf("function settingsSections()"));
  const db = { settings: {} as Record<string, unknown> };
  let role = "manager";
  let saved = 0;
  const context = vm.createContext({ db, currentUser: () => ({ role, id: "u1" }), save: () => { saved++; } });
  vm.runInContext(script + "setRequiredStageField('projectCreate', 'email', true)", context);
  assert.equal(saved, 0);
  role = "owner";
  assert.equal(vm.runInContext("setRequiredStageField('projectCreate', 'email', true); requiredStageField('projectCreate', 'email')", context), true);
  assert.equal(vm.runInContext("setRequiredStageField('projectCreate', 'email', false); requiredStageField('projectCreate', 'email')", context), false);
  assert.equal(saved, 2);
  assert.equal(vm.runInContext("requiredStageField('projectCreate', 'phone')", context), true);
});
