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

test("the shared project card and the new /crm cards show the tags", () => {
  assert.match(readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8"), /function projectReferenceHeaderHtml[\s\S]*?projectTagsHtml\(o\)/);
  assert.match(readFileSync("private/legacy/crm-shell-models.js", "utf8"), /tags: \(Array\.isArray\(o\.statusTags\)/);
  assert.match(readFileSync("src/features/crm-shell/project-card.tsx", "utf8"), /data-project-tags/);
});

// Owner, 2026-11-28 (voice): «напротив каждого проекта тег… не дозвонился».
test("the defaults hold the states the follow-up touches start from", () => {
  const ctx = load();
  const labels = ctx.projectTagDictionary().map((tag: any) => tag.label);
  for (const label of ["Не дозвонился", "Перезвонить", "Думает", "Дорого", "Отложил", "Отказ"]) assert.ok(labels.includes(label), label);
});

test("a measurer or an installer sees the tags but cannot change them", () => {
  const ctx = load();
  ctx.order.statusTags = ["no_answer"];
  ctx.currentUser = () => ({ role: "installer" });
  const chips = ctx.projectTagsHtml(ctx.order);
  assert.match(chips, /Не дозвонился/);
  assert.doesNotMatch(chips, /openProjectTags/);
  ctx.toggleProjectTag("o1", "hot");
  ctx.addProjectTag("o1", "Свой");
  assert.deepEqual([...ctx.order.statusTags], ["no_answer"]);
  ctx.currentUser = () => ({ role: "manager" });
  assert.match(ctx.projectTagsHtml(ctx.order), /openProjectTags\('o1'\)/);
});

test("the tag styles stand apart from the card wrapping rule", () => {
  assert.match(html, /\.table-row td,\n\s*\.kanban-card \{\n\s*min-width: 0;\n\s*overflow-wrap: anywhere;\n\s*\}\n\s*\.project-tags \{/);
});

test("the field workspace gets the tag names to show them", () => {
  assert.match(readFileSync("src/features/legacy-crm/field-workspace.ts", "utf8"), /"projectTags",/);
});

// Owner, 2026-12-06: «нажал на тег — у меня открывается страница старой версии».
test("the /crm list sets a client's tags in its own small window, without opening the working CRM", () => {
  const page = readFileSync("app/crm/projects/page.tsx", "utf8");
  assert.match(page, /<th className="[^"]*px-3 py-2 font-medium">Тег<\/th>/);
  assert.match(page, /<TagChips card=\{card\} api=\{tags\} \/>/);
  assert.match(page, /<Popover\.Content[^>]*data-project-tags-editor/);
  assert.match(page, /runInWorkingCrm<TagsWindow, TagsSaved \| null>\(/);
  assert.match(page, /win\.projectTagsSet\?\.\(card\.id, ids, newLabel\)/);
  assert.doesNotMatch(page, /openProjectTags/, "no window of the working CRM for tags");
  assert.doesNotMatch(page, /<WorkingFrame |<Sheet/, "no second copy of the working CRM in a panel (Owner, 2026-12-08)");
  const frame = readFileSync("src/features/crm-shell/working-frame.tsx", "utf8");
  assert.match(frame, /export async function runInWorkingCrm</);
  assert.match(frame, /if \(!\(await saveWorkingFrame\(sharedFrame\)\)\) return null;/, "the save is confirmed by the server");
  const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  assert.match(models, /tagIds: \(Array\.isArray\(o\.statusTags\) \? o\.statusTags : \[\]\)\.map\(String\),/);
  assert.match(models, /return \{ user: crmShellUser\(user\), columns, tagList, withoutMeasure \};/);
});

test("the whole set of tags is saved in one call, with an own tag, and no window opens", () => {
  const ctx = load();
  ctx.order.statusTags = ["hot"];
  const saved = ctx.projectTagsSet("o1", ["no_answer", "thinking", "not-a-tag"], " Ремонт до весны ");
  assert.deepEqual([...ctx.order.statusTags], ["no_answer", "thinking", "tag_x1"]);
  assert.deepEqual([...saved.tagIds], ["no_answer", "thinking", "tag_x1"]);
  assert.deepEqual([...saved.tags].map((tag: any) => tag.label), ["Не дозвонился", "Думает", "Ремонт до весны"]);
  assert.ok(saved.tagList.some((tag: any) => tag.id === "tag_x1"));
  assert.equal(ctx.state.modal, undefined);
  assert.deepEqual([...ctx.order.tags], ["smart"]);
  // The same set again changes nothing; an empty set clears the tags.
  ctx.projectTagsSet("o1", ["no_answer", "thinking", "tag_x1"], "ремонт до весны");
  assert.equal(ctx.db.settings.projectTags.filter((t: any) => t.label === "Ремонт до весны").length, 1);
  assert.equal(ctx.projectTagsSet("o1", []).tagIds.length, 0);
  ctx.currentUser = () => ({ role: "installer" });
  assert.equal(ctx.projectTagsSet("o1", ["hot"]), null);
  assert.equal(ctx.order.statusTags.length, 0);
});

// Review of PR 674: the copy kept on the device is shown before the server answers, and an edit in it is lost.
test("a tag is not set until the server's data is loaded", () => {
  const ctx = load();
  ctx.cloudWorkspaceReady = () => false;
  assert.equal(ctx.projectTagsSet("o1", ["hot"]), null);
  assert.equal(ctx.order.statusTags, undefined);
  ctx.cloudWorkspaceReady = () => true;
  assert.deepEqual([...ctx.projectTagsSet("o1", ["hot"]).tagIds], ["hot"]);
  assert.match(html, /function cloudWorkspaceReady\(\) \{\n  return !ROLANPRO_CLOUD \|\| cloudReady;\n\}/);
  assert.match(readFileSync("app/crm/projects/page.tsx", "utf8"), /win\.cloudWorkspaceReady\?\.\(\) === true/);
});

// Owner, 2026-12-14: «Создать проект» hung, then opened the old window. The button is the short form.
test("«Новый проект» of the /crm projects screen opens the short form, not the old window", () => {
  const page = readFileSync("app/crm/projects/page.tsx", "utf8");
  assert.match(page, /<QuickProjectButton className="rp-create">Новый проект<\/QuickProjectButton>/);
  assert.doesNotMatch(page, /href="\/crm\/section\/newProject"/);
  assert.match(readFileSync("app/crm/section/[key]/page.tsx", "utf8"), /key === "newProject"/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /sectionKey === "newProject"/);
  const nav = readFileSync("src/features/crm-shell/nav.ts", "utf8");
  assert.match(nav, /newProject: "#\/new-project"/);
  const start = html.indexOf("function parseHash() {");
  const body = html.slice(start, html.indexOf("\n}\n", start) + 3);
  const run = (hash: string, role: string) => {
    const ctx: Record<string, any> = { location: { hash }, state: { modal: null }, opened: 0, console,
      currentUser: () => ({ role }), decodeURIComponent };
    ctx.openOrderModal = () => { ctx.opened += 1; };
    vm.createContext(ctx);
    const allowed = html.slice(html.indexOf("function crmSectionOpenAllowed(key) {"), html.indexOf("window.addEventListener('hashchange'"));
    vm.runInContext(`${body}\n${allowed}\nparseHash();`, ctx);
    return ctx;
  };
  const manager = run("#/new-project", "manager");
  assert.equal(manager.opened, 1);
  assert.equal(manager.state.view, "orders");
  assert.equal(run("#/new-project", "installer").opened, 0);
  assert.equal(run("#/section/orders", "manager").opened, 0);
});


test("site waiting reasons are available in a custom dictionary and do not change payment or measurement status", () => {
  const c=load();
  c.db.settings.projectTags=[{id:"other",label:"Custom"}];
  c.order.paid = 100;
  const result=c.projectTagsSet("o1",["await_glass"]);
  assert.equal(result.tags[0].label, "Ждём стекло для замера");
  assert.equal(c.order.paid,100);
  assert.equal(c.order.measurements,undefined);
});
