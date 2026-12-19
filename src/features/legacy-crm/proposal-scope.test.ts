import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18 (call): one КП — the whole scope with the manager's discount beside his named variants,
// and the client can tick rooms out. «Фасад это просто название комнаты».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => { const a = src.indexOf(`\nfunction ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

function world(filmVariants: string[] = []) {
  const order = { id: "o", measurements: { rooms: [
    { id: "a", name: "Bedroom" }, { id: "b", name: "Bedroom" }, { id: "c", name: "Facade" }, { id: "d", name: "" },
  ] } };
  const ctx: any = { projectFilmVariants: () => filmVariants, premiumIsVariant: (p: any) => !!p.variantOf };
  vm.createContext(ctx);
  vm.runInContext(["premiumRoomIncluded", "premiumScopeBlocked", "premiumScopeSettings", "premiumScopeOn", "premiumScopeRoomNames", "premiumScopeSnapshot"].map((name) => fnOf(html, name)).join(""), ctx);
  return { ctx, order };
}

test("the snapshot carries the discount and each variant's rooms by the names the client sees", () => {
  const { ctx, order } = world();
  const prop = { selections: { rooms: { d: false } }, scope: { mode: "percent", value: 10, options: [
    { label: "Without the facade", rooms: { c: false } },
    { label: "Everything", rooms: {} },
    { label: "", rooms: { a: false } },
  ] } };
  const snapshot = JSON.parse(JSON.stringify(ctx.premiumScopeSnapshot(prop, order)));
  assert.deepEqual(snapshot, { discount_percent: 10, options: [{ label: "Without the facade", rooms: ["Bedroom", "Bedroom 2"] }] });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.premiumScopeRoomNames(order))), { a: "Bedroom", b: "Bedroom 2", c: "Facade", d: "Project area" });
});

test("an amount discount, no scope on an option КП, and none while the client picks a film", () => {
  const { ctx, order } = world();
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.premiumScopeSnapshot({ selections: {}, scope: { mode: "amount", value: 500, options: [] } }, order))), { discount_amount: 500, options: [] });
  assert.equal(ctx.premiumScopeSnapshot({ selections: {}, variantOf: "m", scope: { mode: "percent", value: 10 } }, order), null);
  assert.equal(ctx.premiumScopeSnapshot({ selections: {} }, order), null);
  const films = world(["x", "y"]);
  assert.equal(films.ctx.premiumScopeSnapshot({ selections: {}, scope: { mode: "percent", value: 10 } }, films.order), null);
});

test("with a scope each room is its own line in the КП, and the scope rides with every publish", () => {
  const items = fnOf(html, "projectProposalItemsFromEstimate");
  assert.match(items, /premiumScopeOn\(prop, order\) \? premiumScopeRoomNames\(order\)/);
  assert.match(items, /windowGroups\.forEach/);
  const snapshot = fnOf(html, "premiumCanonicalSnapshot");
  assert.match(snapshot, /scope: typeof premiumScopeSnapshot === 'function' \? premiumScopeSnapshot\(prop, order\) : null/);
  const ensure = fnOf(html, "ensurePremiumProposal");
  assert.match(ensure, /previous\?\.scope/, "a new version keeps the manager's discount and variants");
});

test("the КП window: discount in % or $, variants by unticking rooms, a difference line, saved to the КП", () => {
  const panel = fnOf(stages, "proposalWizardScopeHtml");
  assert.match(panel, /Скидка за весь объём/);
  assert.match(panel, /Весь объём до скидки/);
  assert.match(panel, /Весь объём со скидкой/);
  assert.match(panel, /разница со всем объёмом/);
  assert.match(panel, /\+ Вариант без части комнат/);
  assert.doesNotMatch(panel, /value="10"/, "no discount is set until the manager types one");
  assert.match(stages, /proposalWizardScopeHtml\(o, prop\)/);
  const saveFn = stages.slice(stages.indexOf("async function proposalScopeSave("), stages.indexOf("\n}\n", stages.indexOf("async function proposalScopeSave(")));
  assert.match(saveFn, /premiumPublishCanonicalProposal\(updated\)/);
  assert.match(saveFn, /shared/, "a КП the client already has changes as a new version");
});
