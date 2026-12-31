import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("lead conversation, touches and notes share one near-viewport read policy", () => {
  for (const file of ["lead-messages", "lead-touches", "staff-notes"]) {
    const source = read(`src/features/crm-shell/${file}.tsx`);
    assert.match(source, /useNearViewport\(ref\)/);
    assert.doesNotMatch(source, /new IntersectionObserver/);
  }
  const policy = read("src/features/crm-shell/use-near-viewport.ts");
  assert.match(policy, /rootMargin = "200px"/);
  assert.match(policy, /if \(!node \|\| seen\) return/);
  assert.match(policy, /typeof IntersectionObserver === "undefined"/);
  assert.match(policy, /observer\.disconnect\(\)/);
});

test("notes wait until near viewport and use the same authenticated read for the current author", () => {
  const ui = read("src/features/crm-shell/staff-notes.tsx");
  assert.match(ui, /if \(!seen\) return;\s*void reload\(false\)/);
  assert.doesNotMatch(ui, /\/api\/v1\/auth\/me/);
  assert.match(ui, /setMe\(answer\.viewerId \|\| ""\)/);
  assert.match(ui, /note\.authorId === me && !note\.archived/);
  const route = read("app/api/v1/leads/[leadId]/notes/route.ts");
  assert.match(route, /requireRequestSession\(request, MANAGER_ROLES\)/);
  assert.match(route, /canSeeArchived: owner, viewerId: auth\.session\.user\.user_id/);
  assert.match(route, /const showArchived = owner &&/);
});
