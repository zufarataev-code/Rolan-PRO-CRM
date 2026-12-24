import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/features/crm-shell/use-crm-data.ts", "utf8");

// Owner, 2026-12-03: «что у нас с загрузкой, долго очень» — «Проекты» 1.9 s and «Клиенты» 2.5 s on every visit.
test("a screen visited before is shown at once and refreshed behind it", () => {
  assert.match(source, /const shownAtOnce = !quiet && known !== undefined;\s*if \(shownAtOnce\) setState\(\{ data: known, error: "", loading: false \}\);\s*const silent = quiet \|\| shownAtOnce;/);
  assert.equal(source.match(/if \(silent\) return;/g)?.length, 2, "a failed refresh never wipes what is on the screen");
  assert.match(source, /remember\(path, body\.data\);\s*setState\(\{ data: body\.data, error: "", loading: false \}\)/, "the fresh answer replaces what is shown and is kept for the next visit");
  assert.match(source, /cache: "no-store"/, "the server is still asked every time: nothing stale stays on the screen");
});

test("the memory belongs to the open tab only and stays small", () => {
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB/, "nothing about clients or money is written to the device");
  assert.match(source, /remembered\.size > REMEMBERED_MAX\) remembered\.delete\(/);
});
