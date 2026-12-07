import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { CRM_LEGACY_SECTIONS, crmSectionSrc } from "./nav";
import { inboxBadgeText, readInboxCounts } from "./inbox-counts";

const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
const badges = readFileSync("src/features/crm-shell/inbox-badges.tsx", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

// Owner, 2026-12-07 (call): «в её верхнюю панель ещё не добавили сообщения и колокольчик… Ну, перенеси».
test("💬 and 🔔 count what the working CRM's own top bar counts, once it has the server's data", () => {
  const win = { cloudWorkspaceReady: () => true, unreadInboundClientMessages: () => [{ id: "m1" }, { id: "m2" }], unreadCount: () => 3 };
  assert.deepEqual(readInboxCounts(win), { messages: 2, notices: 3 });
  assert.equal(readInboxCounts({ ...win, cloudWorkspaceReady: () => false }), null);
  assert.equal(readInboxCounts({ cloudWorkspaceReady: () => true }), null);
  assert.equal(inboxBadgeText(7), "7");
  assert.equal(inboxBadgeText(140), "99+");
});

test("the top bar of the new screens shows 💬 and 🔔 on a computer and on a phone, for the owner and a manager", () => {
  assert.equal((shell.match(/<InboxBadges/g) ?? []).length, 2);
  assert.match(shell, /sticky top-0 z-20 hidden h-16[^"]*lg:flex">\s*<InboxBadges \/>/);
  assert.match(shell, /\{section \? null : <InboxBadges className="ml-auto" \/>\}/);
  // No role check of their own: who sees which message stays the working CRM's filter.
  assert.doesNotMatch(badges, /role/);
  assert.match(badges, /href="\/crm\/section\/messages"/);
  assert.match(badges, /href="\/crm\/section\/notifications"/);
});

test("a press opens the working CRM's own inbox and notices inside the new frame, for both office roles", () => {
  for (const role of ["owner", "manager"] as const) {
    assert.equal(crmSectionSrc("messages", role)?.src, "/legacy-crm#/messages");
    assert.equal(crmSectionSrc("notifications", role)?.src, "/legacy-crm#/section/notifications");
  }
  assert.ok(CRM_LEGACY_SECTIONS.some((item) => item.key === "notifications" && !item.ownerOnly));
  const parse = legacy.slice(legacy.indexOf("function parseHash() {"), legacy.indexOf("window.addEventListener('hashchange'"));
  assert.match(parse, /if \(\/\^#\\\/messages\\\/\?\$\/\.test\(h\) && crmSectionOpenAllowed\('messages'\) && cloudWorkspaceReady\(\)\)/);
  assert.match(parse, /async function openInboundMessagesFromAddress\(\) \{\s*try \{ await syncTwilioMessages\(\); \}/);
});

test("the working CRM opens #/messages for the owner and a manager only, and the inbox keeps its filter", () => {
  const allowedSource = legacy.slice(legacy.indexOf("function crmSectionOpenAllowed(key) {"), legacy.indexOf("window.addEventListener('hashchange'"));
  for (const [role, key, expected] of [
    ["manager", "messages", true],
    ["manager", "notifications", true],
    ["owner", "messages", true],
    ["installer", "messages", false],
    ["measurer", "notifications", false],
  ] as const) {
    const allowed = vm.runInNewContext(`${allowedSource}; crmSectionOpenAllowed(${JSON.stringify(key)})`, { currentUser: () => ({ role }) });
    assert.equal(allowed, expected, `${role} ${key}`);
  }
  const unread = legacy.slice(legacy.indexOf("function visibleInboundClientMessages() {"), legacy.indexOf("function unreadInboundSmsMessages()"));
  assert.match(unread, /filter\(x => inboundMessageVisibleToUser\(x\)\)/);
});
