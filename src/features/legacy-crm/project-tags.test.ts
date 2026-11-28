import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-11-27/28: tags on every project in the list, changeable, to see where the client stands.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const from = stages.indexOf("function projectTagDefaults()");
const to = stages.indexOf("// ---------- БЫСТРЫЙ КАЛЬКУЛЯТОР");

function load() {
  const order: any = { id: "o1", number: "R-1", clientId: "c1", tags: ["smart"] };
  const ctx: Record<string, any> = {
    db: { settings: {} }, state: {}, order,
    getOrder: () => order, getClient: () => ({ name: "Josh" }),
    academyEsc: (v: string) => v, render: () => {}, save: () => {}, uid: () => "x1",
  };
  vm.createContext(ctx);
  vm.runInContext(stages.slice(from, to), ctx);
  return ctx;
}

test("a tag is switched on and off, apart from the service tags", () => {
  const ctx = load();
  ctx.toggleProjectTag("o1", "hot");
  assert.deepEqual([...ctx.order.statusTags], ["hot"]);
  assert.deepEqual([...ctx.order.tags], ["smart"]);
  ctx.toggleProjectTag("o1", "hot");
  assert.equal(ctx.order.statusTags.length, 0);
});

test("an own tag joins the shared list once and is set on the project", () => {
  const ctx = load();
  ctx.addProjectTag("o1", "Ремонт до весны");
  ctx.addProjectTag("o1", "ремонт до весны");
  assert.equal(ctx.db.settings.projectTags.filter((t: any) => t.label === "Ремонт до весны").length, 1);
  assert.deepEqual([...ctx.order.statusTags], ["tag_x1"]);
  assert.match(ctx.projectTagsHtml(ctx.order), /Ремонт до весны/);
});

test("the list, the kanban card and the filter carry the tags", () => {
  assert.match(html, /<div class="text-xs text-gray-500">\$\{c\?\.phone \|\| ''\}<\/div>\s*\$\{typeof projectTagsHtml === 'function' \? projectTagsHtml\(o\) : ''\}/);
  assert.match(html, /<div class="mt-1">\$\{projectTagsHtml\(o\)\}<\/div>/);
  assert.match(html, /if \(state\.projectTagFilter && !\(o\.statusTags \|\| \[\]\)\.includes\(state\.projectTagFilter\)\) return false;/);
});

test("the project cabinet and the new /crm cards show the tags", () => {
  assert.match(readFileSync("private/legacy/project-cabinet.js", "utf8"), /<div data-cabinet-tags>\$\{projectTagsHtml\(o\)\}<\/div>/);
  assert.match(readFileSync("private/legacy/crm-shell-models.js", "utf8"), /tags: \(Array\.isArray\(o\.statusTags\)/);
  assert.match(readFileSync("src/features/crm-shell/project-card.tsx", "utf8"), /data-project-tags/);
});
