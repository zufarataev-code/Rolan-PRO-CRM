import assert from "node:assert/strict";
import test from "node:test";

import { applyCompanyIntake, ensureCompanyIntake, findClientByIntakeToken } from "./company-intake";

const token = "a".repeat(48);

test("only a permanent company receives a data-collection link", () => {
  const once = ensureCompanyIntake({ accountType: "b2b", relationshipType: "one_time" }, token, "2026-12-15T00:00:00Z");
  assert.equal(once && "companyIntake" in once, false);
  const regular = ensureCompanyIntake({ accountType: "b2b", relationshipType: "regular", id: "c1" }, token, "2026-12-15T00:00:00Z");
  assert.equal((regular?.companyIntake as { token: string }).token, token);
  const again = ensureCompanyIntake(regular, "b".repeat(48), "2026-12-15T01:00:00Z");
  assert.equal((again?.companyIntake as { token: string }).token, token);
  assert.equal(findClientByIntakeToken([regular as Record<string, unknown>], token)?.id, "c1");
  assert.equal(findClientByIntakeToken([regular as Record<string, unknown>], "nope"), null);
});

test("the client form writes company facts and leaves the rest of the card", () => {
  const client = { id: "c1", phone: "3105550199", accountType: "b2b", relationshipType: "regular", companyIntake: { token, createdAt: "t", submittedAt: null } };
  const refused = applyCompanyIntake(client, { companyName: "A" }, "now");
  assert.equal(refused.error, "Укажите название компании");
  const saved = applyCompanyIntake(client, { companyName: "Rolan Design", legalAddress: "1 Oak", contactName: "Gary", contactRole: "Owner", siteAddress: "9 Pine" }, "now");
  assert.equal(saved.error, null);
  assert.equal(saved.client.companyName, "Rolan Design");
  assert.equal(saved.client.phone, "3105550199");
  assert.equal((saved.client.companyIntake as { submittedAt: string }).submittedAt, "now");
  assert.equal((saved.client.contacts as Array<{ name: string }>).length, 1);
});
