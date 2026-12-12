import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { currentStaffPhoto } from "./staff-photo";
import { directWorkspacePresentation } from "../legacy-crm/direct-workspace-presentation";

test("photos use only the existing embedded raster upload, never stock, external, or SVG URLs", () => {
  const photo = "data:image/jpeg;base64,YWJj";
  assert.equal(currentStaffPhoto(photo), photo);
  for (const invalid of [null, "https://example.com/headshot.jpg", "data:image/svg+xml;base64,YWJj", 'data:image/jpeg;base64,YWJj" onload=evil', "data:image/png;base64," + "a".repeat(160_000)]) {
    assert.equal(currentStaffPhoto(invalid), null);
  }
});

test("the same working header renders a real upload or deterministic initials, with the name beside it", () => {
  const header = '<div class="topbar-user-pill" title="${academyEsc(u.name)}">${academyEsc(u.name)} · ${T(u.role)}</div>';
  const make = (photo: string) => runInNewContext("`" + directWorkspacePresentation(header) + "`", {
    u: { photo, name: "Анна Тест", role: "Монтажник" },
    academyEsc: (value: string) => value,
    T: (value: string) => value,
  }) as string;
  assert.match(make(""), /crm-topbar-avatar[^>]+>АТ<\/span><span class="crm-topbar-user-name">Анна Тест/);
  assert.doesNotMatch(make("https://example.com/face.jpg"), /<img\b/);
  assert.match(make("data:image/jpeg;base64,YWJj"), /crm-topbar-portrait" src="data:image\/jpeg;base64,YWJj"/);
});

test("four semantic icon palettes stay readable against solid backgrounds in both themes", () => {
  const css = readFileSync("app/crm/crm.css", "utf8").split("A sharp, opaque layer for controls")[1];
  const luminance = (hex: string) => [0, 2, 4].reduce((sum, i, index) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][index] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
  for (const block of css.match(/--crm-control-surface:[^}]+/g) ?? []) {
    for (const [bg, fg] of [["control-surface", "control-text"], ...["icon", "blue", "amber", "violet"].map((kind) => [`${kind}-bg`, `${kind}-fg`])]) {
      const a = luminance(block.match(new RegExp(`--crm-${bg}: #([\\da-f]{6})`))![1]);
      const b = luminance(block.match(new RegExp(`--crm-${fg}: #([\\da-f]{6})`))![1]);
      assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) > 4.5, bg);
    }
  }
  assert.equal((css.match(/--crm-control-surface: #/g) ?? []).length, 2);
});
