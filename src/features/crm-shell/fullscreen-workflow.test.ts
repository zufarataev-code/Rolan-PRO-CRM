import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FULLSCREEN_WORKFLOW_CSS, LARGE_WORKFLOW_SELECTOR } from "./fullscreen-workflow";

test("work focus is opt-in by real large workflow classes and stays off for ordinary modal dialogs", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  for (const selector of [".manager-measure-modal", ".measure-modal", ".project-sizes-modal", ".order-workspace-modal.order-workspace-modal-wide"]) {
    assert.ok(LARGE_WORKFLOW_SELECTOR.includes(selector));
    assert.ok(html.includes(selector.slice(1).replace(".", " ")));
  }
  for (const selector of [".modal-content", ".workspace-modal", ".modal-backdrop", ".order-workspace-modal"]) {
    assert.ok(!LARGE_WORKFLOW_SELECTOR.split(", ").includes(selector));
  }
  assert.match(FULLSCREEN_WORKFLOW_CSS, /@media \(min-width: 1024px\)/);
  assert.match(FULLSCREEN_WORKFLOW_CSS, /\.manager-measure-body.*[\s\S]*?overflow: auto/);
  const shell = readFileSync("app/crm/fullscreen-workflow.css", "utf8");
  assert.match(shell, /is-shown\.is-workspace-full/);
  assert.match(shell, /@media \(min-width: 1024px\)/);
  assert.match(shell, /inset: 0 !important/);
});

test("working frame watches only while visible and keeps existing save/route machinery", () => {
  const frame = readFileSync("src/features/crm-shell/working-frame.tsx", "utf8");
  assert.match(frame, /if \(!visible \|\| !first \|\| !frame\.current\) return;/);
  assert.match(frame, /return observeFullscreenWorkflow\(frame\.current, setWorkspaceFull\)/);
  assert.match(frame, /visible && workspaceFull && "is-workspace-full"/);
  assert.match(frame, /cloudPersistConfirmed/);
});
