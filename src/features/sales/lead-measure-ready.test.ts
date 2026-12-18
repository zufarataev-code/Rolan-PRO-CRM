import assert from "node:assert/strict";
import test from "node:test";

import { leadMeasureGaps, leadMeasureGapsMessage } from "@/features/sales/lead-measure-ready";

const person = { customer_type: "B2C", first_name: "Anna", last_name: "Smith", email: "anna@example.com", site_address: "123 Main St, Agoura Hills, CA 91301" };

test("a private client needs first and last name, email and the site address", () => {
  assert.deepEqual(leadMeasureGaps(person), []);
  assert.deepEqual(leadMeasureGaps({ customer_type: "B2C" }), ["имя", "фамилия", "email", "адрес объекта"]);
  assert.deepEqual(leadMeasureGaps({ ...person, email: "anna@" }), ["правильный email"]);
  assert.deepEqual(leadMeasureGaps({ ...person, site_address: "  " }), ["адрес объекта"]);
});

test("a company also needs its name, and a legal address when it differs from the site", () => {
  const company = { ...person, customer_type: "B2B", company_name: "Acme LLC" };
  assert.deepEqual(leadMeasureGaps({ ...company, legal_address_same: true }), []);
  assert.deepEqual(leadMeasureGaps({ ...company, legal_address_same: false }), ["юридический адрес"]);
  assert.deepEqual(leadMeasureGaps({ ...company, legal_address_same: false, legal_address: "1 Corp Way, Irvine, CA 92618" }), []);
  assert.deepEqual(leadMeasureGaps({ ...company, company_name: "" }), ["название компании"]);
});

test("the message names what is missing", () => {
  assert.equal(leadMeasureGapsMessage(["имя", "email"]), "Чтобы назначить замер, дозаполните карточку лида: имя, email.");
  assert.equal(leadMeasureGapsMessage([]), "");
});

test("the leads API returns the card's addresses, so a saved card stays filled", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./serializers.ts", import.meta.url), "utf8");
  for (const field of ["site_address", "legal_address", "legal_address_same"]) assert.match(source, new RegExp(`${field}: lead\\.${field}`));
});
