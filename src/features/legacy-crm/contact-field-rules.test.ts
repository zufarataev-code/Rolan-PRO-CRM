import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { contactFieldRules, newContactRuleError } from "../crm-shell/contact-field-rules";
import { withContactFieldRules } from "./contact-field-rules-ui";

test("defaults are optional and only boolean true enables a known rule", () => {
  assert.deepEqual(contactFieldRules(undefined), { email: false, lastName: false });
  assert.deepEqual(contactFieldRules({ email: true, lastName: "true", other: true }), { email: true, lastName: false });
});

test("the working CRM has owner controls and both create-contact forms use the rules", () => {
  const html = withContactFieldRules(readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8"));
  assert.match(html, /settingsPanelAttrs\('contact-fields'\)/);
  assert.match(html, /setRequiredClientField\('email', this.checked\)/);
  for (const name of ["createOrderClientFromOverlay", "createClient"]) {
    const block = html.split(`function ${name}() {`)[1].split("\n}")[0];
    assert.match(block, /!existing && requiredClientField\('email'\) && !email/);
    assert.match(block, /!existing && requiredClientField\('lastName'\)/);
  }
  const script = html.slice(html.indexOf("function requiredClientField("), html.indexOf("function settingsSections()"));
  const db = { settings: {} as Record<string, unknown> };
  let role = "manager";
  let saved = 0;
  const context = vm.createContext({ db, currentUser: () => ({ role }), save: () => { saved++; } });
  vm.runInContext(script + "setRequiredClientField('email', true)", context);
  assert.equal(saved, 0);
  role = "owner";
  assert.equal(vm.runInContext("setRequiredClientField('email', true); requiredClientField('email')", context), true);
  assert.equal(vm.runInContext("setRequiredClientField('email', false); requiredClientField('email')", context), false);
  assert.equal(saved, 2);
});

test("server snapshot rules reject new incomplete cards, never existing cards", () => {
  const before = [{ id: "old", email: "", lastName: "" }];
  const next = [...before, { id: "new", email: "", lastName: "" }];
  assert.equal(newContactRuleError(before, next, {}), null);
  assert.equal(newContactRuleError(before, before, { email: true, lastName: true }), null);
  assert.equal(newContactRuleError(before, next, { email: true }), "Укажите email клиента.");
  assert.equal(newContactRuleError(before, next, { lastName: true }), "Укажите фамилию клиента.");
});
