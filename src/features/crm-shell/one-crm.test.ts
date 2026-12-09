import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { CRM_AGENT_PATH, crmAgentFrame } from "./nav";
import { EMBED_FRAME_SCRIPT } from "../legacy-crm/embed-frame";

// Owner, 2026-12-08/09: one CRM. The agent and «Удалить в архив» used to load a second (and third) copy of the
// working CRM into side panels; both now open in the one working CRM of the visit.

test("the agent has its own address, shown in the one working frame", () => {
  assert.equal(CRM_AGENT_PATH, "/crm/agent");
  assert.deepEqual(crmAgentFrame("/crm/agent"), { title: "Агент Rolan PRO", src: "/legacy-crm#/ai" });
  assert.deepEqual(crmAgentFrame("/crm/agent/"), { title: "Агент Rolan PRO", src: "/legacy-crm#/ai" });
  assert.equal(crmAgentFrame("/crm/agent/x"), null);
  assert.equal(crmAgentFrame("/crm"), null);
  const page = readFileSync("app/crm/agent/page.tsx", "utf8");
  assert.match(page, /return null;/, "the shell shows the frame; the page adds nothing");
  const agent = readFileSync("src/features/crm-shell/ai-agent.tsx", "utf8");
  assert.doesNotMatch(agent, /WorkingFrame|useState/, "no panel and no second frame");
});

function agentFrame(open: boolean) {
  const attrs = new Set<string>();
  const crm = { state: { aiSidebarOpen: open }, toggled: 0 };
  let onHash: (() => void) | null = null;
  let watch: (() => void) | null = null;
  const win: Record<string, unknown> = {
    location: { hash: "#/ai", origin: "https://crm.test" },
    parent: { location: { pathname: "/crm/agent" }, postMessage: () => undefined },
    addEventListener: (name: string, fn: () => void) => {
      if (name === "hashchange") onHash = fn;
    },
  };
  win.self = win;
  win.top = {};
  const root = {
    setAttribute: (name: string) => void attrs.add(name),
    removeAttribute: (name: string) => void attrs.delete(name),
    hasAttribute: (name: string) => attrs.has(name),
  };
  vm.runInNewContext(EMBED_FRAME_SCRIPT.replace(/<\/?script>/g, ""), {
    window: win,
    document: { documentElement: root, body: {}, querySelector: () => ({ getAttribute: () => "dashboard" }) },
    state: crm.state,
    toggleAiSidebar: () => {
      crm.toggled += 1;
      crm.state.aiSidebarOpen = !crm.state.aiSidebarOpen;
    },
    MutationObserver: class {
      constructor(fn: () => void) { watch = fn; }
      observe() {}
    },
    decodeURIComponent,
    encodeURIComponent,
    String,
  });
  const hash = (value: string, path: string) => {
    (win.location as { hash: string }).hash = value;
    (win.parent as { location: { pathname: string } }).location.pathname = path;
    onHash?.();
  };
  return { attrs, crm, hash, render: () => watch?.() };
}

test("at /crm/agent the working CRM shows only its agent; moving on closes the agent", () => {
  const frame = agentFrame(true);
  assert.ok(frame.attrs.has("data-rp-embed-ai"), "opened at #/ai: the agent alone");
  frame.hash("#/section/orders", "/crm/section/orders");
  assert.equal(frame.attrs.has("data-rp-embed-ai"), false);
  assert.equal(frame.crm.toggled, 1, "the agent closes, so the section does not open with the agent over it");
  assert.equal(frame.crm.state.aiSidebarOpen, false);
  frame.hash("#/section/leads", "/crm/section/leads");
  assert.equal(frame.crm.toggled, 1, "a section after a section closes nothing");
  frame.hash("#/ai", "/crm/agent");
  assert.ok(frame.attrs.has("data-rp-embed-ai"), "back at the agent's address");
});

test("when the agent itself opens another screen, that screen is shown, not an empty page", () => {
  const frame = agentFrame(true);
  frame.render();
  assert.ok(frame.attrs.has("data-rp-embed-ai"), "the agent open: it stays alone on the page");
  frame.crm.state.aiSidebarOpen = false; // the agent's «open the tasks»
  frame.render();
  assert.equal(frame.attrs.has("data-rp-embed-ai"), false);
});

test("«Удалить в архив» opens over the project's own card, in the one working CRM", () => {
  const page = readFileSync("app/crm/projects/page.tsx", "utf8");
  assert.doesNotMatch(page, /<WorkingFrame |<Sheet|saveWorkingFrame/);
  assert.match(page, /router\.push\(`\/crm\/projects\/\$\{encodeURIComponent\(card\.id\)\}`\);\s*void runInWorkingCrm/);
  assert.match(page, /shown === `#\/order\/\$\{card\.id\}` && win\.document\.querySelector\("\.app-shell"\)\?\.getAttribute\("data-view"\) === "orderDetails"/);
  assert.match(page, /\(win\) => win\.openArchiveProjectModal\?\.\(card\.id\)/);
  assert.match(page, /onArchive=\{archive\}/);
});

// Review of PR 709: the archive is saved a moment after the click; the list must not open before it is on the server.
test("leaving a card with a change not yet saved returns to the list only once the server has it", async () => {
  const posted: unknown[] = [];
  const hooks: { onHash?: () => void } = {};
  let saved: (value: boolean) => void = () => undefined;
  let pending = true;
  const win: Record<string, unknown> = {
    location: { hash: "#/order/o77", origin: "https://crm.test" },
    parent: { location: { pathname: "/crm/projects/o77" }, postMessage: (data: unknown) => posted.push(data) },
    addEventListener: (name: string, fn: () => void) => {
      if (name === "hashchange") hooks.onHash = fn;
    },
    cloudHasPendingChanges: () => pending,
    cloudPersistConfirmed: () => new Promise<boolean>((resolve) => { saved = resolve; }),
  };
  win.self = win;
  win.top = {};
  vm.runInNewContext(EMBED_FRAME_SCRIPT.replace(/<\/?script>/g, ""), {
    window: win,
    document: { documentElement: { setAttribute: () => undefined } },
    setTimeout: () => 0,
    decodeURIComponent,
    encodeURIComponent,
    String,
  });
  (win.location as { hash: string }).hash = ""; // archiveProject: the card closes, the save is scheduled
  hooks.onHash?.();
  assert.equal(posted.length, 0, "the list waits for the save");
  pending = false;
  saved(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posted.length, 1);
  assert.equal(JSON.parse(JSON.stringify(posted[0])).href, "/crm/projects");
});
