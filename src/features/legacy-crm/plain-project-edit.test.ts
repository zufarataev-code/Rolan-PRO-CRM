import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

import { legacyProjectEditHref } from "@/features/crm-shell/format";

// Owner, 2026-12-04: «я открываю проект, нажимаю кнопку „Редактировать“. И редактирую. Но редактирую я
// без воронки… метраж, из которого будет начисляться зарплата, расходные составляющие… Сейчас
// редактирование через воронки идут, и миллион уведомлений повторно приходит клиенту».
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");
const cabinet = readFileSync(join(process.cwd(), "private/legacy/project-cabinet.js"), "utf8");
const stages = readFileSync(join(process.cwd(), "private/legacy/production-stages.js"), "utf8");
const page = readFileSync(join(process.cwd(), "app/crm/projects/[projectId]/page.tsx"), "utf8");

function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}

function muted(order: Record<string, unknown>, plainEditOrderId: string | null = null) {
  const ctx: Record<string, unknown> = { state: { plainEditOrderId } };
  vm.createContext(ctx);
  vm.runInContext(fn(html, "projectClientAutoNotificationsMuted"), ctx);
  return (ctx.projectClientAutoNotificationsMuted as (o: unknown) => boolean)(order);
}

test("the new project page has one «Редактировать» that opens the plain card at #/order/<id>/edit", () => {
  assert.equal(legacyProjectEditHref("ord_1"), "/legacy-crm#/order/ord_1/edit");
  assert.match(page, /<PencilIcon \/> Редактировать/);
  assert.match(page, /src=\{editing \? legacyProjectEditHref\(project\.id\) : stageIndex !== null \? legacyProjectStageHref\(project\.id, stageIndex\) : legacyProjectHref\(project\.id\)\}/);
  assert.match(page, /клиенту ничего не отправляется/);
});

test("the edit address opens any project in the entry card instead of the funnel", () => {
  assert.match(html, /const plainEdit = h\.match\(\/\^#\\\/order\\\/\(\[\^\/\]\+\)\\\/edit\\\/\?\$\/\);\n\s*state\.plainEditOrderId = plainEdit \? plainEdit\[1\] : null;/);
  assert.match(html, /\(projectIsHistory\(o\) \|\| plainEditOpen\) && historyCardEditable\(o\) && !state\.historyFullCard\?\.\[o\.id\]/);
  // «Полная карточка» and «Закрыть» leave the plain edit behind.
  assert.match(fn(stages, "historyOpenFullCard"), /state\.plainEditOrderId = null;/);
  assert.match(fn(stages, "historyDone"), /state\.plainEditOrderId = null;/);
  // Editing footage or prices there does not reopen the calculation or the KP.
  assert.match(fn(html, "invalidateProjectEstimate"), /state\.plainEditOrderId === o\.id\) return;/);
});

test("«✏️ Редактировать проект» in the old card goes to the same plain edit", () => {
  const ctx: any = {
    state: { view: "orders", openOrderId: null, historyFullCard: { o1: true } },
    location: { hash: "#/order/o1" },
    rendered: 0,
  };
  Object.assign(ctx, {
    getOrder: () => ({ id: "o1" }),
    currentUser: () => ({ id: "u", role: "manager" }),
    projectEditLocked: () => false,
    projectEditorCanEdit: () => true,
    closeModal: () => {},
    render: () => { ctx.rendered += 1; },
    alert: () => {},
  });
  vm.createContext(ctx);
  vm.runInContext(fn(cabinet, "projectEditStart"), ctx);
  ctx.projectEditStart("o1");
  assert.equal(ctx.state.plainEditOrderId, "o1");
  assert.equal(ctx.state.view, "orderDetails");
  assert.equal(ctx.location.hash, "#/order/o1/edit");
  assert.equal(ctx.state.historyFullCard.o1, undefined);
  assert.equal(ctx.rendered, 1);
});

test("nothing goes to the client while a project is in plain edit, or when it came from TintWiz or left the funnel", () => {
  assert.equal(muted({ id: "o1", status: "installation_scheduled" }, "o1"), true);
  assert.equal(muted({ id: "o1", status: "installation_scheduled" }, "o2"), false);
  assert.equal(muted({ id: "o1", _imported: true }), true);
  assert.equal(muted({ id: "o1", historyMode: true }), true);
  // The owner can still switch messages on for such a project.
  assert.equal(muted({ id: "o1", historyMode: true, clientNotificationsMuted: false }), false);
  assert.equal(muted({ id: "o1", quickEntry: true }), true);
  assert.equal(muted({ id: "o1" }), false);
});
