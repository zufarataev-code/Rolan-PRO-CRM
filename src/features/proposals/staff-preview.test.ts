import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("staff preview is read-only on the client proposal page", () => {
  const page = readFileSync("app/proposal/[accessToken]/page.tsx", "utf8");
  assert.match(page, /const staffPreview = employee \|\| preview === "team";/);
  assert.match(page, /staffPreview=\{staffPreview\}/);
  assert.match(page, /reportView=\{!staffPreview\}/);
  const pack = readFileSync("src/components/public-proposal-package.tsx", "utf8");
  assert.match(pack, /Предпросмотр — так увидит клиент/);
  assert.match(pack, /staffPreview=\{staffPreview\}/);
  const view = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.match(view, /const isLocked = clientLocked \|\| staffPreview;/);
  assert.match(view, /if \(staffPreview\) return/);
  const pay = readFileSync("src/components/public-payment-options.tsx", "utf8");
  assert.match(pay, /disabled=\{staffPreview \|\|/);
  assert.match(pay, /\(424\) 325-0512/);
});

test("public approve, selection and pay reject a staff preview and log the attempt", () => {
  for (const file of [
    "app/api/public/proposals/[accessToken]/agreement/route.ts",
    "app/api/public/proposals/[accessToken]/selection/route.ts",
    "app/api/public/proposals/[accessToken]/payments/route.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /staffPreviewBlocksClientAction/, file);
  }
  const guard = readFileSync("src/features/proposals/staff-preview.ts", "utf8");
  assert.match(guard, /isCrmEmployeeViewing/);
  assert.match(guard, /staff preview denied/);
  assert.match(guard, /staff_preview_read_only/);
  // The CRM's own «Клиент уже согласен» stays a signed-in staff action, not the client page.
  assert.match(readFileSync("app/api/v1/proposals/[proposalId]/approve/route.ts", "utf8"), /requireRequestSession/);
});
