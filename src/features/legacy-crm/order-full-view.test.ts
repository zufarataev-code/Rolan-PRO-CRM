import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { INK_CSS } from "./ink";
import { ORDER_FULL_VIEW_CSS } from "./order-full-view";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const view = html.slice(html.indexOf('<div class="order-full-view">'), html.indexOf("function openOrderCommentModal(orderId)"));

test("the dense layout is for a computer only: phones and tablets keep their fields", () => {
  const outside = ORDER_FULL_VIEW_CSS.replace(/@media \(min-width: \d+px\) \{[\s\S]*?\n\}/g, "").trim();
  assert.equal(outside, "", "every rule stands inside a query");
  for (const [, width] of ORDER_FULL_VIEW_CSS.matchAll(/@media \(min-width: (\d+)px\)/g)) assert.ok(Number(width) > 1100);
});

test("the layer changes places and sizes, never colours, and hides nothing but one empty label", () => {
  assert.doesNotMatch(ORDER_FULL_VIEW_CSS, /(^|[\s;{])(color|background|background-color|border-color|opacity|visibility)\s*:/);
  assert.deepEqual(ORDER_FULL_VIEW_CSS.match(/[^\n]*display: none[^\n]*/g)?.map((line) => line.includes(".order-full-params .flex-col > label")), [true]);
  assert.match(view, /<div class="flex flex-col">\s*<label>&nbsp;<\/label>/);
});

test("every named part of the grid exists in the page, once", () => {
  for (const name of ["tools", "grid", "main", "side", "work", "extra", "talk", "control", "params", "film", "costs"]) {
    assert.equal(view.split(new RegExp(`order-full-${name}"`)).length - 1, 1, name);
  }
  assert.ok(view.indexOf("order-full-work") < view.indexOf("order-full-extra") && view.indexOf("order-full-talk") < view.indexOf("order-full-control"));
});

test("the full view keeps all its actions", () => {
  for (const action of [
    "acceptMeasurementTask", "openManagerMeasureModal", "openMeasurerV25ForOrder", "openWorkOrder", "openWindowTemplateModal", "addRoom",
    "openProfessionalKP", "updateRoomName", "deleteRoom", "openWindowSketch", "updateWinDim", "setWinCatalog", "deleteWin", "copyPlannedToActual",
    "updateActualWinDim", "openApplyFilmModal", "addExtraService", "deleteExtraService", "addExtraExpense", "deleteExtraExpense", "addOrderPhoto",
    "openOrderCommentModal", "startCall", "renderOrderPassport(", "renderOrderServiceWorkflow(", "renderOrderCommunicationHub(", "renderOrderCommandCenter(",
  ]) assert.ok(view.includes(action), action);
});

test("the current step is white on blue, and «Скрыть» keeps one line", () => {
  assert.match(INK_CSS, /:where\(\.order-passport-action\.primary, \.order-passport-action\.primary \*\)[^{]*\{ color: #fff !important; \}/);
  assert.ok(INK_CSS.lastIndexOf(".order-passport-action.primary *") > INK_CSS.indexOf("small, .hist-stat span"), "it comes after the muted ink of small text");
  assert.match(html, /class="btn-ghost text-sm shrink-0 whitespace-nowrap" onclick="toggleOrderCommunicationHub/);
});

test("the white parts of the full view name dark ink, so the project number is seen in the dark theme", () => {
  const light = INK_CSS.slice(INK_CSS.indexOf(".order-workspace-modal-body:not(.hist-page)"), INK_CSS.indexOf("/* A table shows"));
  for (const box of [".order-passport-hero", ".order-next-step", ".order-action-card:not(.primary, .success)", ".status-badge:is("]) assert.ok(light.includes(box), box);
});

test("a project page has no empty strip for the phone's bottom bar on a computer", () => {
  assert.match(ORDER_FULL_VIEW_CSS, /\.app-main:has\(\.order-full-view, \.order-clean-topbar\) \{ padding-bottom: 0; \}/);
});

test("the layer is the last one on the page", () => {
  assert.match(readFileSync("app/legacy-crm/route.ts", "utf8"), /\$\{PERIOD_BAR_CSS\}<\/style>\$\{ORDER_FULL_VIEW_HTML\}`;/);
});
