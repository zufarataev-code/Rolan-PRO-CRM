import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string): string {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = html.indexOf(") {", start) + 2; i < html.length; i += 1) {
    if (html[i] === "{") depth += 1;
    if (html[i] === "}") {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`no end for ${name}`);
}

test("manager client sizes use a full-screen desktop table and keep the phone cards", () => {
  const modal = fn("renderManagerMeasureModal");
  assert.match(modal, /mm-client-sizes/);
  assert.match(modal, /managerClientSizesDesktopHtml\(oid\)/);
  assert.match(modal, /manager-window-cards/);
  assert.match(modal, /managerRoomAddChooserHtml/);
  assert.match(html, /@media \(min-width: 1024px\)/);
  assert.match(html, /\.mm-client-sizes \.manager-measure-body/);
  assert.match(html, /@media \(max-width: 1023px\) \{\s*\.mm-desk \{ display: none !important; \}/);
  const desk = fn("managerClientSizesDesktopHtml");
  for (const col of ["№", "Название", "Тип", "Услуга", "Плёнка", "Кол.", "Ширина", "Высота", "sq ft", "Источник"]) {
    assert.match(desk, new RegExp(col.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(desk, /data-mm-desk-width/);
  assert.match(desk, /data-mm-desk-height/);
  assert.match(desk, /От клиента/);
  assert.match(desk, /Замерил замерщик/);
  assert.match(desk, /Удалить элемент/);
  assert.match(fn("managerClientSizesFilmChoices"), /serviceOfferingAllowedFilmIds/);
  assert.match(fn("managerClientSizesFilmCellHtml"), /filmBrandPickerHtml/);
  assert.match(fn("managerClientSizesDeskKey"), /height/);
  assert.match(fn("managerAddWindow"), /_mmDeskFocus/);
  assert.match(fn("refreshManagerMeasureModal"), /requestAnimationFrame\(\(\) => requestAnimationFrame\(\(\) => managerClientSizesRestoreFocus\(\)\)\)/);
  assert.match(html, /html\[data-rp-crm-theme="emerald"\] \.mm-client-sizes \.mm-desk/);
});
