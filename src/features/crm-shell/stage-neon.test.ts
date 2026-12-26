import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { stageNeon } from "./stage-neon";

const read = (path: string) => readFileSync(path, "utf8");

test("every stage of the funnel has a neon colour of its own", () => {
  const legacy = read("private/legacy/rolanpro-crm-cloud.html");
  const start = legacy.indexOf("const ORDER_KANBAN_FUNNEL = [");
  const funnel = legacy.slice(start, legacy.indexOf("];", start));
  const ids = [...funnel.matchAll(/\{ id: '(\w+)'/g)].map((match) => match[1]);
  assert.ok(ids.length >= 7, `only ${ids.length} stages found`);
  const colours = ids.map((id) => stageNeon(id, "missing"));
  assert.ok(!colours.includes("missing"), `no neon colour for ${ids[colours.indexOf("missing")]}`);
  assert.equal(new Set(colours).size, ids.length);
  assert.equal(stageNeon("a-new-stage", "#123456"), "#123456");
});

test("the strip on a project card is solid from end to end, the counter tells the progress", () => {
  const card = read("src/features/crm-shell/project-card.tsx");
  assert.match(card, /className="crm-neon-solid [^"]*" aria-hidden="true"/);
  assert.match(card, /\{card\.servicesDone\}\/\{card\.services\}/);
  assert.doesNotMatch(card, /servicePct/);
  const css = read("app/crm/release-ocean.css");
  const rule = css.match(/\.rp-crm \.crm-neon-solid \{[^}]*\}/)?.[0] ?? "";
  assert.match(rule, /background: var\(--stage[^;]*\) !important;/);
  assert.doesNotMatch(rule, /gradient|white|#fff|inset/);
});
