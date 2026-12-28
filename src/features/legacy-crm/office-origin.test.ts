import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const from = stages.indexOf("/** The forbidden Hampshire street");
const to = stages.indexOf("function officeAddressChanged(");

test("the forbidden Hampshire office address is replaced and never returned", () => {
  const ctx: { db: { settings: { officeAddress: string } }; officeOriginAddress?: () => string } = {
    db: { settings: { officeAddress: "615 Hampshire Road Westlake Village CA 91361" } },
  };
  vm.createContext(ctx);
  vm.runInContext(stages.slice(from, to), ctx);
  assert.equal(ctx.officeOriginAddress?.(), "5320 Derry Ave Ste N, Agoura Hills, CA 91301");
  ctx.db.settings.officeAddress = "";
  assert.equal(ctx.officeOriginAddress?.(), "5320 Derry Ave Ste N, Agoura Hills, CA 91301");
  assert.doesNotMatch(readFileSync("data/legacy-crm-empty.json", "utf8"), /Hampshire/);
});
