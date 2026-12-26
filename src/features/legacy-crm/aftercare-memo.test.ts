import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-19 (voice): «когда закрываем заказ, клиентам автоматически отправлять инструкцию по уходу».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const start = html.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

function dueContext(settings: Record<string, unknown> = {}, allowed = true) {
  const ctx: Record<string, unknown> = {
    CLOSED_PROJECT_STATUSES: ["installation_done", "act_signed", "payment_received", "completed", "review_received"],
    AFTERCARE_LATE_DAYS: 14,
    AFTERCARE_CLAIM_MS: 10 * 60 * 1000,
    communicationSettings: () => settings,
    projectClientAutoNotificationsAllowed: () => allowed,
  };
  vm.createContext(ctx);
  vm.runInContext(fn("projectAftercareMemoOff") + fn("projectAftercareSentAt") + fn("projectAftercareDue"), ctx);
  return ctx.projectAftercareDue as (o: unknown, s: string) => boolean;
}

test("the memo is owed once, when the installation closes", () => {
  const due = dueContext();
  const now = new Date().toISOString();
  assert.equal(due({ installationDoneAt: now }, "installation_done"), true);
  assert.equal(due({ installationDoneAt: now }, "installation_scheduled"), false, "only closed statuses");
  assert.equal(due({ installationDoneAt: now, aftercareMemo: { sentAt: now } }, "act_signed"), false, "never twice");
  assert.equal(due({ installationDoneAt: now, aftercareMemo: { autoAt: now } }, "act_signed"), false, "a send in progress counts");
  const stale = new Date(Date.now() - 30 * 60000).toISOString();
  assert.equal(due({ installationDoneAt: now, aftercareMemo: { autoAt: stale } }, "act_signed"), true, "an abandoned send is retried");
  assert.equal(due({ installationDoneAt: now, aftercareMemoOff: true }, "installation_done"), false, "off for this project");
  const old = new Date(Date.now() - 20 * 86400000).toISOString();
  assert.equal(due({ installationDoneAt: old }, "payment_received"), false, "a project closed weeks later stays silent");
});

test("the general switch and muted (imported) projects stop the memo", () => {
  assert.equal(dueContext({ autoAftercare: false })({}, "installation_done"), false);
  assert.equal(dueContext({}, false)({}, "installation_done"), false);
});

test("closing a project sends the memo, even with status notices off", () => {
  const notify = fn("autoNotifyClient");
  assert.match(notify, /autoOnStatus === false\) \{ if \(projectAftercareDue\(o, statusKey\)\) await sendProjectAftercareMemo\(o\); return; \}/);
  assert.match(notify, /\n  if \(projectAftercareDue\(o, statusKey\)\) await sendProjectAftercareMemo\(o\);\n\}/);
  const send = fn("sendProjectAftercareMemo");
  assert.match(send, /dispatchClientCommunication\(o, memo\.subject, memo\.email, 'aftercare_memo'/);
  assert.match(send, /onDelivery: ok => \{ reached = ok === true; \}/);
  assert.match(send, /if \(reached\) o\.aftercareMemo = \{/, "marked sent only when SMS or email took it");
  assert.match(fn("dispatchClientCommunication"), /if \(typeof opts\.onDelivery === 'function'\) opts\.onDelivery\(reachedClient\);/);
  assert.match(fn("fetchAftercareMemo"), /\/api\/v1\/legacy-crm\/aftercare\?/);
  assert.match(fn("communicationSettings"), /if \(s\.autoAftercare == null\) s\.autoAftercare = true;/);
  assert.match(html, /db\.settings\.communication\.autoAftercare=this\.checked/);
});

test("each project card shows the memo switch and a send-now button", () => {
  assert.equal((html.match(/\$\{renderProjectAftercareControl\(o, (true|canManage)\)\}/g) || []).length, 2);
  const ctx: Record<string, unknown> = {
    orderUserCanManage: () => true,
    currentUser: () => ({}),
    fmtDateTime: () => "19.12 10:00",
    academyEsc: (s: string) => s,
  };
  vm.createContext(ctx);
  vm.runInContext(fn("projectAftercareMemoOff") + fn("renderProjectAftercareControl"), ctx);
  const render = ctx.renderProjectAftercareControl as (o: unknown, c: boolean) => string;
  const fresh = render({ id: "o1" }, true);
  assert.match(fresh, /setProjectAftercareMemoOff\('o1',this\.checked\)/);
  assert.match(fresh, /Отправить памятку сейчас/);
  assert.match(render({ id: "o1", aftercareMemoOff: true }, true), /Памятка по уходу выключена/);
  assert.match(render({ id: "o1", aftercareMemo: { sentAt: "x" } }, true), /Отправить ещё раз/);
  assert.doesNotMatch(render({ id: "o1" }, false), /onclick=/);
});

test("a memo that reached nobody is not marked sent and can go again", async () => {
  const run = async (reached: boolean) => {
    const o: Record<string, any> = { id: "o1", timeline: [] };
    const ctx: Record<string, unknown> = {
      getOrder: () => o,
      orderUserCanManage: () => true,
      currentUser: () => ({}),
      state: { currentUserId: "u1" },
      save() {},
      render() {},
      alert() {},
      fetchAftercareMemo: async () => ({ subject: "s", email: "e", sms: "m", films: ["solar"] }),
      dispatchClientCommunication: async (_o: unknown, _s: string, _b: string, _k: string, opts: any) => {
        opts.onDelivery(reached);
        return [];
      },
    };
    vm.createContext(ctx);
    vm.runInContext(fn("sendProjectAftercareMemo"), ctx);
    const ok = await (ctx.sendProjectAftercareMemo as (o: unknown) => Promise<boolean>)(o);
    return { ok, memo: o.aftercareMemo };
  };
  const sent = await run(true);
  assert.equal(sent.ok, true);
  assert.ok(sent.memo.sentAt);
  const nobody = await run(false);
  assert.equal(nobody.ok, false);
  assert.equal(nobody.memo.sentAt, undefined);
  assert.equal(nobody.memo.autoAt, undefined, "the claim is released");
});
