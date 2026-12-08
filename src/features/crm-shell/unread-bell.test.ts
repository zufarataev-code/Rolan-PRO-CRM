import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { crmSectionSrc } from "./nav";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

// Owner, 2026-12-07: «ты убрала колокольчик и сообщения сверху — как они должны читать сообщения?»
test("every /crm screen has the bell and the client messages, on a computer and on a phone", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.equal(shell.match(/<UnreadBell /g)?.length, 2, "the top bar of a computer and the top bar of a phone");
  // Owner, 2026-12-08: one pair, top right — none next to the logo in the side menu.
  const aside = shell.slice(shell.indexOf("<aside"), shell.indexOf("</aside>"));
  assert.doesNotMatch(aside, /UnreadBell/);
  // A section of the working CRM shows its own top bar with 💬 and 🔔, so the new screens draw no second pair there.
  assert.equal(shell.match(/\{section \? null : <UnreadBell \/>\}/g)?.length, 1, "the phone's top bar");
  assert.match(shell, /\{section \? null : \(\s*<div className="bg-card\/95 sticky top-0 z-20 hidden h-16 items-center justify-end[^"]*lg:flex">\s*<UnreadBell \/>/);
  const bell = () => readFileSync("src/features/crm-shell/unread-bell.tsx", "utf8");
  // Every office role sees the pair: the counts come from the working CRM's own visibility rules, no role check here.
  assert.doesNotMatch(bell(), /role/);
  assert.match(bell(), /href="\/crm\/section\/inbox"/);
  assert.match(bell(), /href="\/crm\/section\/notifications"/);
  assert.match(bell(), /win\.crmUnreadCounts\?\.\(\)/);
  for (const role of ["owner", "manager"] as const) {
    assert.deepEqual(crmSectionSrc("notifications", role), { title: "Уведомления", src: "/legacy-crm#/notifications" });
    assert.deepEqual(crmSectionSrc("inbox", role), { title: "Сообщения клиентов", src: "/legacy-crm#/inbox" });
  }
});

test("the working CRM opens notices (marking them read) and client messages by their addresses", () => {
  const start = html.indexOf("function parseHash() {");
  const body = html.slice(start, html.indexOf("\n}\n", start) + 3);
  const allowed = html.slice(html.indexOf("function crmSectionOpenAllowed(key) {"), html.indexOf("window.addEventListener('hashchange'"));
  const run = (hash: string, role: string) => {
    const ctx: Record<string, any> = { location: { hash }, state: { modal: "x" }, read: 0, inbox: 0, console, decodeURIComponent, currentUser: () => ({ role }) };
    ctx.markAllRead = () => { ctx.read += 1; };
    ctx.openInboundMessagesInbox = () => { ctx.inbox += 1; };
    ctx.openOrderModal = () => {};
    vm.createContext(ctx);
    vm.runInContext(`${body}\n${allowed}\nparseHash();`, ctx);
    return ctx;
  };
  const notices = run("#/notifications", "manager");
  assert.equal(notices.state.view, "notifications");
  assert.equal(notices.read, 1);
  assert.equal(notices.inbox, 0);
  const inbox = run("#/inbox", "owner");
  assert.equal(inbox.inbox, 1);
  assert.equal(inbox.read, 0);
  assert.equal(run("#/inbox", "installer").inbox, 0);
  // Review of PR 686: the window opened before the first sync is rebuilt when messages arrive,
  // and a second tap on the bell returns from a project the notice had opened.
  assert.match(html, /data-inbound-inbox/);
  assert.match(html, /else if \(typeof state\.modal === 'string' && state\.modal\.includes\('data-inbound-inbox'\)\) openInboundMessagesInbox\(\);/);
  assert.match(readFileSync("src/features/crm-shell/unread-bell.tsx", "utf8"), /if \(win\.location\.hash !== hash\) \{\n\s+win\.location\.hash = hash;/);
  assert.match(html, /function crmUnreadCounts\(\) \{\n  if \(!currentUser\(\)\) return \{ notices: 0, messages: 0 \};\n  return \{ notices: unreadCount\(\), messages: unreadInboundClientMessages\(\)\.length \};\n\}/);
});

// Owner, 2026-12-07: «зелёная чёрточка большая на пол-экрана — замени на что-нибудь полезное».
test("the main screen shows who owes money instead of the one-bar chart", () => {
  const page = readFileSync("app/crm/page.tsx", "utf8");
  assert.doesNotMatch(page, /MonthBars|bg-primary w-full rounded-md/);
  assert.match(page, /<Owed rows=\{data\.owed \?\? \[\]\} total=\{data\.owedTotal \?\? 0\} count=\{data\.owedCount \?\? 0\} \/>/);
  assert.match(page, /С кого получить деньги/);
});

// Owner, 2026-12-07: «в настройках их теперь два… ты всё дублируешь».
test("inside /crm the working CRM hides its own bell and client messages: one of each on a screen", () => {
  const css = readFileSync("src/features/legacy-crm/embed-frame.ts", "utf8");
  assert.match(css, /\$\{ON\} \.app-topbar button\[onclick="openInboundMessagesInbox\(\)"\],/);
  assert.match(css, /\$\{ON\} \.app-topbar button\[onclick\*="state\.view='notifications'"\],/);
  assert.match(html, /<button class="topbar-icon-btn relative" onclick="state\.view='notifications'; markAllRead\(\);">/);
  assert.match(html, /onclick="openInboundMessagesInbox\(\)" title="Открыть входящие SMS и WhatsApp"/);
});
