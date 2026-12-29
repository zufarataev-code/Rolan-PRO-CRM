import assert from "node:assert/strict";
import test from "node:test";

import { fillLeadPhones, leadHref, leadIdsWithoutPhone, leadToShow, mailHref, projectHref, telHref } from "./task-links";

test("a lead's task without a phone takes the lead's own number; other rows stay as they are", () => {
  const rows = [
    { id: "1", leadId: "L1", phone: "" },
    { id: "2", leadId: "L2", phone: "+1 818 555 0100" },
    { id: "3", leadId: "", phone: "" },
    { id: "4", leadId: "gone", phone: "" },
  ];
  assert.deepEqual(leadIdsWithoutPhone(rows), ["L1", "gone"]);
  const filled = fillLeadPhones(rows, [{ id: "L1", name: "Ann", phone: " +13105550111 " }, { id: "L2", name: "Bob", phone: "+10000000000" }]);
  assert.deepEqual(filled.map((row) => row.phone), ["+13105550111", "+1 818 555 0100", "", ""]);
  assert.equal(filled[2], rows[2], "untouched rows are the same objects");
});

test("the links a task opens: lead and project addresses, the dialled number", () => {
  assert.equal(leadHref("a b"), "/crm/leads#show=a%20b");
  assert.equal(projectHref("o1"), "/crm/projects/o1");
  assert.equal(mailHref("18f0a_b-9"), "/crm/mail?message=18f0a_b-9");
  assert.equal(mailHref("a&b"), "/crm/mail?message=a%26b");
  assert.equal(telHref("+1 (818) 555-0100"), "tel:+18185550100");
  assert.equal(telHref("818-555-0100"), "tel:8185550100");
  assert.equal(telHref("12"), "", "too short to be a number: no button");
  assert.equal(leadToShow("#show=a%20b"), "a b");
  assert.equal(leadToShow("#lead=x"), "");
});
