import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { agreementDigest, normalizedName, parseAgreement } from "./model";

const v={subjectId:"923a618a-d08a-40d2-83e0-d79d7ad12f87",effectiveMonth:"2027-01",legalName:"Example Manager",jurisdiction:"Country / region",relationship:"Confirmed arrangement",document:"The complete reviewed employment compensation terms match the agreed effective month and the agreed gross profit formula."};

test("immutable agreement digest covers recipient, effective date, legal details and exact document",()=>{
  const valid=parseAgreement(v);
  assert.ok(valid);
  assert.equal(agreementDigest(valid),agreementDigest({...v}));
  for(const key of Object.keys(v) as (keyof typeof v)[])assert.notEqual(agreementDigest(valid),agreementDigest({...v,[key]:v[key]+"!"}));
  assert.equal(normalizedName("  Example   MANAGER "),"example manager");
  for(const bad of [{subjectId:"not-id"},{effectiveMonth:"2027-13"},{legalName:""},{jurisdiction:""},{relationship:""},{document:"short"}])assert.equal(parseAgreement({...v,...bad}),null);
});
test("signature endpoint is private, human-authenticated, bound to recipient and version and not a payroll payment",()=>{
  const route=readFileSync("app/api/v1/crm-ui/pay-agreements/route.ts","utf8");
  assert.match(route,/subject_id = \$\{session.user.user_id\}::uuid/);
  assert.match(route,/session.preview \|\| \("viaApiKey" in session/);
  assert.match(route,/verifyPassword\(raw.password,session.user.password_hash\)/);
  assert.match(route,/subject_id=\$\{session.user.user_id\}::uuid AND digest=\$\{raw.digest\} AND employee_signed_at IS NULL AND NOT EXISTS/);
  assert.match(route,/normalizedName\(name\) !== normalizedName\(entries\[0\].legal_name\)/);
  assert.doesNotMatch(route,/legacyWorkspace\.update|payrollPayments/);
});
