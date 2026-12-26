import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.search(new RegExp(`\\n(async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  const next = source.slice(start + 1).search(/\n(async )?function [A-Za-z0-9_]+\(|\n\/\/ /);
  return source.slice(start, next < 0 ? undefined : start + 1 + next);
}

// Owner, 2026-12-12: «нажимаю кнопку и не понимаю, ушло оно или нет … просто кнопка „Отправить“ … и пусть написано „Отправлено“».
function setup(send: (token: string, opts: Record<string, unknown>) => Promise<unknown>) {
  const opened: Array<{ sending: boolean; result: unknown }> = [];
  const ctx = vm.createContext({
    state: { _proposalWizard: { oid: "o1" }, _proposalSend: null as any },
    getPremiumProposalByOrder: () => ({ token: "t1" }),
    premiumSendCanonicalProposal: send,
    getOrder: () => ({ id: "o1" }),
    // Owner, 2026-12-18: the internal cost lines are filled; their gate has its own test.
    proposalCostLineIssues: () => [],
    openProposalWizard: () => { opened.push({ sending: (ctx as any).state._proposalSend?.sending, result: (ctx as any).state._proposalSend?.result }); },
    Date,
  });
  vm.runInContext(fn(stages, "proposalWizardSendNow"), ctx);
  return { ctx: ctx as any, opened };
}

test("pressing «Отправить клиенту» shows «Отправляем…», then what the server did", async () => {
  let asked: Record<string, unknown> = {};
  const { ctx, opened } = setup(async (_token, opts) => { asked = opts; return { ok: true, text: "КП отправлено клиенту: email, WhatsApp." }; });
  await ctx.proposalWizardSendNow("o1");
  assert.equal(JSON.stringify(asked), JSON.stringify({ quiet: true, anyContact: true }), "no alert, and a phone alone is enough");
  assert.equal(opened.length, 2);
  assert.equal(opened[0].sending, true, "the window is redrawn at once with the button busy");
  assert.equal(opened[1].sending, false);
  assert.equal((opened[1].result as any).ok, true);
  assert.equal((opened[1].result as any).text, "КП отправлено клиенту: email, WhatsApp.");
  assert.ok((opened[1].result as any).at);
});

test("a failed send says so in the window; a second press while sending does nothing", async () => {
  let release: (value: unknown) => void = () => {};
  let calls = 0;
  const { ctx, opened } = setup(() => { calls += 1; return new Promise((resolve) => { release = resolve; }); });
  const first = ctx.proposalWizardSendNow("o1");
  await ctx.proposalWizardSendNow("o1");
  assert.equal(calls, 1, "one request");
  release({ ok: false, text: "Не отправлено: Gmail is not connected." });
  await first;
  assert.deepEqual([(opened.at(-1)!.result as any).ok, (opened.at(-1)!.result as any).text], [false, "Не отправлено: Gmail is not connected."]);

  const thrown = setup(async () => { throw new Error("network"); });
  await thrown.ctx.proposalWizardSendNow("o1");
  assert.match((thrown.opened.at(-1)!.result as any).text, /Не отправлено: network/);
});

test("the preview step sends the proposal with one button", () => {
  const step = fn(stages, "proposalWizardHtml");
  assert.match(step, /onclick="proposalWizardSendNow\('\$\{o\.id\}'\)">Отправить КП клиенту/);
  assert.doesNotMatch(step, /Всё верно — к отправке/);
});

test("the send step: one button, the result, who it goes to; no external-app links and no manual consent", () => {
  const step = fn(stages, "proposalWizardHtml");
  assert.match(step, /const sendLabel = run\?\.sending \? 'Отправляем…' : sent \|\| run\?\.result\?\.ok \? 'Отправить ещё раз' : 'Отправить клиенту'/);
  assert.match(step, /✓ Отправлено\$\{run\.result\.at/);
  assert.match(step, /<div class="rp-kpwin-failed" role="alert">Не отправлено/);
  assert.match(step, /<div class="rp-kpwin-to"><b>Кому<\/b>/);
  assert.doesNotMatch(step, /whatsappLink\(|smsLink\(|Клиент уже согласен/);
  // The quiet send returns its answer instead of an alert, and a phone alone is enough for the server.
  const send = fn(html, "premiumSendCanonicalProposal");
  assert.match(send, /if \(opts\.quiet\) return \{ ok: true, text: premiumSendDeliveryText\(payload\) \};/);
  assert.match(send, /if \(!client\.email && !\(opts\.anyContact && client\.phone\)\)/);
  assert.match(html, /\.rp-kpwin-more button \{[^}]*color: #1d4ed8 !important/, "«Все настройки КП» is readable, not an empty box");
});
