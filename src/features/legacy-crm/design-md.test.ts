import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("DESIGN.md is the shared visual canon and the agent files point to it", () => {
  const design = readFileSync("DESIGN.md", "utf8");
  assert.match(design, /#004d4f/);
  assert.match(design, /#f7f8f9/);
  assert.match(design, /emerald/);
  assert.match(design, /Собрать КП/);
  assert.match(design, /падающий снег/);
  assert.match(design, /7:1/);
  assert.match(design, /15px/);
  assert.match(readFileSync("AGENTS.md", "utf8"), /DESIGN\.md/);
  assert.match(readFileSync("CLAUDE.md", "utf8"), /DESIGN\.md/);
  assert.match(readFileSync(".cursor/rules/design.mdc", "utf8"), /alwaysApply: true/);
  assert.match(readFileSync("docs/design-style-guide.html", "utf8"), /Светлая тема/);
});
