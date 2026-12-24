import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { LEGACY_PAGE_FILES, stitchLegacyPage } from "./page-cache";

const read = (file: string) => readFileSync(`private/legacy/${file}`, "utf8");
const MODULES = LEGACY_PAGE_FILES.filter((file) => file !== "rolanpro-crm-cloud.html");

// Owner, 2026-12-06: «мой менеджер не может в проекте сделать ничего… у него кнопки не работают, он не может
// создать проект». Live: a manager opening any project card got «PROJECT_EDIT_LOCKED_STATUSES is not defined» —
// the page takes only the functions of the module files, and the constant declared beside them never arrived.
test("every constant a module file declares is also declared in the page, with the same value", () => {
  const page = read("rolanpro-crm-cloud.html");
  for (const file of MODULES) {
    for (const match of read(file).matchAll(/^(?:const|let|var|class) ([A-Za-z_$][\w$]*) = ([^\n]*);$/gm)) {
      const [, name, value] = match;
      const inPage = new RegExp(`^(?:const|let|var) ${name.replace(/\$/g, "\\$")} = ([^\\n]*);$`, "m").exec(page);
      assert.ok(inPage, `${file}: «${name}» is not declared in rolanpro-crm-cloud.html — its functions would throw in the browser`);
      assert.equal(inPage[1], value, `${name} differs between ${file} and the page`);
    }
    assert.doesNotMatch(read(file), /^(?:const|let|var|class) [^\n=]*$/m, `${file}: a multi-line top-level declaration is not carried to the page`);
  }
});

test("the stitched page a browser receives declares what its project card reads", () => {
  const files = Object.fromEntries(LEGACY_PAGE_FILES.map((file) => [file, read(file)])) as Record<(typeof LEGACY_PAGE_FILES)[number], string>;
  const { html } = stitchLegacyPage(files);
  assert.equal(html.split("const PROJECT_EDIT_LOCKED_STATUSES = ").length - 1, 1);
  assert.equal(html.split("const PROJECT_EDIT_GRANT_HOURS = ").length - 1, 1);
  // The manager's banner in the project card is the function that threw.
  const cabinet = read("project-cabinet.js");
  const uses = [...cabinet.matchAll(/^function (\w+)\([^\n]*\) \{[\s\S]*?\n\}/gm)].filter((fn) => /PROJECT_EDIT_(LOCKED_STATUSES|GRANT_HOURS)/.test(fn[0])).map((fn) => fn[1]);
  assert.ok(uses.length >= 2, "the functions that read the constants are found");
  for (const name of uses) assert.match(html, new RegExp(`^function ${name}\\(`, "m"));
  const declared = vm.runInNewContext(`${/^const PROJECT_EDIT_LOCKED_STATUSES = [^\n]*;$/m.exec(html)![0]}\n${/^const PROJECT_EDIT_GRANT_HOURS = [^\n]*;$/m.exec(html)![0]}\nJSON.stringify([PROJECT_EDIT_LOCKED_STATUSES, PROJECT_EDIT_GRANT_HOURS])`) as string;
  assert.equal(declared, JSON.stringify([["act_signed", "payment_received", "completed", "review_received"], 24]));
});
