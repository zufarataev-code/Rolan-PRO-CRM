import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { INK_CSS } from "./ink";

test("historical statistics use the existing readable ink of their parent box, not a fixed slate color",()=>{
  const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  assert.match(html,/\.hist-stat-svc span\s*\{[^}]*color:\s*var\(--ink-muted, var\(--text-muted, #374151\)\)/);
  assert.match(INK_CSS,/--ink-muted: #d7f3e8/);
  assert.match(INK_CSS,/--ink-muted: #35544e/);
});
