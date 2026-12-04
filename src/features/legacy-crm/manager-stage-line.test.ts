import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

import { legacyProjectStageHref } from "@/features/crm-shell/format";

// Owner, 2026-12-04 (голосом): «менеджер при создании заказа не может назначить консультацию.
// Сверху, где у нас есть шкала воронки — у меня они нажимаются, а у менеджера не нажимаются…
// Мы заводим клиента и после этого назначаем консультацию, замер». The project screen of the
// new interface drew the stage line as a picture; now every stage opens its window.
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");
const page = readFileSync(join(process.cwd(), "app/crm/projects/[projectId]/page.tsx"), "utf8");

function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}

test("a stage on the project screen opens the working card at #/order/<id>/stage/<n>", () => {
  assert.equal(legacyProjectStageHref("ord_1", 1), "/legacy-crm#/order/ord_1/stage/1");
  assert.equal(legacyProjectStageHref("ord 2", 2), "/legacy-crm#/order/ord%202/stage/2");
  assert.equal(legacyProjectStageHref("ord_1", -3), "/legacy-crm#/order/ord_1/stage/0");
  // Each stage is a button with the same rights for owner and manager: no role check on the screen.
  assert.match(page, /function StageLine\(\{ stages, onOpen \}/);
  assert.match(page, /<button\s+type="button"\s+onClick=\{\(\) => onOpen\(index\)\}/);
  assert.match(page, /<StageLine stages=\{project\.stages\} onOpen=\{openStage\} \/>/);
  assert.match(page, /stageIndex !== null \? legacyProjectStageHref\(project\.id, stageIndex\)/);
  assert.doesNotMatch(fn(page, "StageLine"), /role|owner|manager/);
});

test("the working card reads the stage address and presses that stage once it is painted", () => {
  assert.match(html, /const stageLink = h\.match\(\/\^#\\\/order\\\/\(\[\^\/\]\+\)\\\/stage\\\/\(\\d\+\)\\\/\?\$\/\);/);
  assert.match(html, /state\.pendingProjectStage = stageLink \? \{ orderId: stageLink\[1\], index: Number\(stageLink\[2\]\) \} : null;/);
  // Both render paths (new markup and unchanged markup) finish with the pending stage.
  assert.equal((fn(html, "renderNow").match(/openPendingProjectStage\(\);/g) || []).length, 2);
  // After the server's data replaces the locked device copy, the stage is pressed.
  assert.match(fn(html, "cloudBoot"), /cloudLeaveDeviceView\(\);\n\s*openPendingProjectStage\(\);/);

  const clicked: number[] = [];
  const replaced: string[] = [];
  const makeButtons = (disabled: boolean[]) => disabled.map((off, index) => ({ disabled: off, click: () => clicked.push(index) }));
  const ctx: any = {
    state: { view: "orderDetails", openOrderId: "o1", pendingProjectStage: { orderId: "o1", index: 1 } },
    buttons: makeButtons([false, false, false]),
    location: { pathname: "/legacy-crm", search: "" },
    history: { replaceState: (_a: unknown, _b: unknown, url: string) => replaced.push(url) },
    setTimeout: (run: () => void) => run(),
  };
  ctx.app = { dataset: {} as Record<string, string> };
  ctx.document = { querySelectorAll: () => ctx.buttons, getElementById: () => ctx.app };
  vm.createContext(ctx);
  vm.runInContext(fn(html, "openPendingProjectStage"), ctx);

  // The device's saved copy is still on screen (locked): the stage waits for the live data.
  ctx.app.dataset.deviceCopy = "1";
  ctx.openPendingProjectStage();
  assert.deepEqual(clicked, []);
  assert.deepEqual(ctx.state.pendingProjectStage, { orderId: "o1", index: 1 });
  delete ctx.app.dataset.deviceCopy;

  ctx.openPendingProjectStage();
  assert.deepEqual(clicked, [1], "«Консультация» (stage 1) opens");
  assert.equal(ctx.state.pendingProjectStage, null, "pressed once only");
  assert.deepEqual(replaced, ["/legacy-crm#/order/o1"], "a reload does not press it again");

  ctx.openPendingProjectStage();
  assert.deepEqual(clicked, [1]);

  // The card is still loading: wait for the next paint instead of dropping the stage.
  ctx.state.pendingProjectStage = { orderId: "o1", index: 2 };
  ctx.buttons = [];
  ctx.openPendingProjectStage();
  assert.deepEqual(ctx.state.pendingProjectStage, { orderId: "o1", index: 2 });
  ctx.buttons = makeButtons([false, false, false]);
  ctx.openPendingProjectStage();
  assert.deepEqual(clicked, [1, 2]);

  // Another project on screen: nothing is pressed. A stage the role may not open stays closed.
  ctx.state.pendingProjectStage = { orderId: "o2", index: 0 };
  ctx.openPendingProjectStage();
  assert.deepEqual(clicked, [1, 2]);
  ctx.state.openOrderId = "o2";
  ctx.buttons = makeButtons([true]);
  ctx.openPendingProjectStage();
  assert.deepEqual(clicked, [1, 2]);
  assert.equal(ctx.state.pendingProjectStage, null);
});

test("on the working card the manager's consultation and measurement stages open their windows", () => {
  const progress = fn(html, "renderOrderCleanProgress");
  assert.match(progress, /const canManage = \['owner', 'manager'\]\.includes\(role\);/);
  assert.match(progress, /\{ color: '#f59e0b', onclick: canManage \? `scheduleConsultationPrompt\('\$\{o\.id\}'\)` : '' \}/);
  assert.match(progress, /\{ color: '#0891b2', onclick: canManage \?/);
});
