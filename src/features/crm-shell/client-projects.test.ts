import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("a client card lists every project, not only the latest three", () => {
  const source = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  assert.match(source, /recent: recent\.map\(o =>/);
  assert.doesNotMatch(source, /recent: recent\.slice\(0, 3\)/);
  const page = readFileSync("app/crm/clients/page.tsx", "utf8");
  assert.match(page, /＋ Новый проект/);
});
