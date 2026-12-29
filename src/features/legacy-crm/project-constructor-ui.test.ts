import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const legacyCrm = fs.readFileSync(
  path.join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"),
  "utf8",
);

test("canonical project constructor stays inside the one legacy CRM shell", () => {
  assert.match(legacyCrm, /\['orders', T\('orders'\), '🏗'\]/);
  assert.doesNotMatch(legacyCrm, /\['canonicalProjects', 'Проекты', '🏗'\]/);
  assert.match(legacyCrm, /📐 Проверенные замеры/);
  assert.ok(legacyCrm.includes("const canonicalProject = h.match(/^#\\/projects\\/([^/]+)$/)"));
  assert.match(legacyCrm, /renderCanonicalProjects\(\)/);
  assert.match(legacyCrm, /\/api\/v1\/projects\/constructor/);
  assert.doesNotMatch(legacyCrm, /canonicalProjectRequest\([^)]*localStorage/);
});

test("legacy CRM inline script remains valid JavaScript", () => {
  const script = legacyCrm.match(/<script>\s*([\s\S]*?)\s*<\/script>/)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Function(script));
});

test("Solar V1 UI exposes source, inheritance, French cells, glass and removal", () => {
  assert.match(legacyCrm, /Клиент · не проверено/);
  assert.match(legacyCrm, /Замерщик · подтверждено/);
  assert.match(legacyCrm, /Плёнка для помещения/);
  assert.match(legacyCrm, /Плёнка для проёма/);
  assert.match(legacyCrm, /Переопределить плёнку/);
  assert.match(legacyCrm, /canonicalFilmPickerHtml/);
  assert.match(legacyCrm, /canonicalFilmPickerChanged/);
  assert.match(legacyCrm, /Категория<select/);
  assert.match(legacyCrm, /Название<select/);
  assert.match(legacyCrm, /Модель<select/);
  assert.match(legacyCrm, /Французское окно/);
  assert.match(legacyCrm, /Французская дверь/);
  assert.match(legacyCrm, /Конструкция стекла/);
  assert.match(legacyCrm, /Термоупрочнённое/);
  assert.match(legacyCrm, /Low-E/);
  assert.match(legacyCrm, /Removal/);
  assert.match(legacyCrm, /NOT RECOMMENDED/);
  assert.match(legacyCrm, /film\.appearance_code \|\| film\.category_name_ru/);
  assert.match(legacyCrm, /film\.model_name_ru/);
  assert.match(legacyCrm, /film\.model_code/);
});

test("legacy catalog stores film category, product name and model separately", () => {
  assert.match(legacyCrm, /item\.filmCategory = item\.appearance/);
  assert.match(legacyCrm, /item\.productName = item\.series/);
  assert.match(legacyCrm, /item\.modelCode = item\.sku/);
  assert.match(legacyCrm, /Категория плёнки/);
  assert.match(legacyCrm, /placeholder="Prime"/);
  assert.match(legacyCrm, /placeholder="NE2"/);
});

test("new order form stays compact without redundant guidance", () => {
  assert.doesNotMatch(legacyCrm, /Фиксируем только ядро/);
  assert.doesNotMatch(legacyCrm, /Сначала ищем существующего клиента/);
  assert.doesNotMatch(legacyCrm, /Выберите одно или несколько направлений/);
  assert.doesNotMatch(legacyCrm, /Минимум для старта/);
  assert.doesNotMatch(legacyCrm, /Что будет после создания/);
  assert.doesNotMatch(legacyCrm, /Что происходит дальше/);
  assert.doesNotMatch(legacyCrm, /Допуслуги, рекомендации пленки/);
});

test("new order requires site type and site type drives room presets", () => {
  assert.match(legacyCrm, /id="no-site-type-buttons"/);
  assert.match(legacyCrm, /data-site-type="RESIDENTIAL"/);
  assert.match(legacyCrm, /data-site-type="COMMERCIAL"/);
  assert.match(legacyCrm, /Выберите тип объекта: жилой или коммерческий/);
  assert.match(legacyCrm, /siteType,/);
  assert.match(legacyCrm, /const RESIDENTIAL_ROOM_PRESETS/);
  assert.match(legacyCrm, /const COMMERCIAL_ROOM_PRESETS/);
  assert.match(legacyCrm, /function roomPresetsForOrder/);
  assert.match(legacyCrm, /unusedRoomPresetRecords\(o\)/);
  assert.match(legacyCrm, /Фасадные окна/);
  assert.match(legacyCrm, /Патио \/ зимний сад/);
  assert.match(legacyCrm, /Residential · жилой · комнаты дома/);
  assert.match(legacyCrm, /Commercial · офисы и зоны/);
  assert.match(legacyCrm, /room_template_mismatch/);
  assert.match(legacyCrm, /site_type_locked/);
  const siteTypeResolver = legacyCrm.match(/function orderSiteType\(order\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.doesNotMatch(siteTypeResolver, /accountType|client|B2B|B2C/);
});

test("surveyor uses assigned canonical projects without finance controls", () => {
  // Owner, 2026-10-24: the measurer's menu is his day and his measurements; the
  // canonical constructor stays for the office.
  assert.doesNotMatch(legacyCrm, /\['canonicalProjects', 'Замеры проектов', '🏗'\]/);
  assert.match(legacyCrm, /currentUser\(\)\?\.role === 'measurer'/);
  assert.match(legacyCrm, /sourceSelect\.disabled = true/);
});

test("project adds another service from one button and a filtered service list", () => {
  assert.match(legacyCrm, /onclick="openCanonicalProjectServicePicker\(\)"/);
  assert.match(legacyCrm, /function canonicalAvailableProjectServices/);
  assert.match(legacyCrm, /existing\.has\(service\.service_type_id\)/);
  assert.match(legacyCrm, /addCanonicalProjectService\('\$\{service\.service_type_id\}'\)/);
  assert.doesNotMatch(legacyCrm, /id="cp-add-service"/);
});

test("commercial measurements expose office glass partitions as their own opening category", () => {
  assert.match(legacyCrm, /key: 'glass_partition'/);
  assert.match(legacyCrm, /label: 'Стеклянная перегородка'/);
  assert.match(legacyCrm, /commercialOnly: true/);
  assert.match(legacyCrm, /orderSiteType\(order\) === 'COMMERCIAL'/);
  assert.match(legacyCrm, /glass_partition: 'Офисная стеклянная перегородка'/);
  assert.match(legacyCrm, /if \(siteType === 'COMMERCIAL'\) values\.splice/);
});

test("canonical openings expose one action to mark the whole opening for film removal", () => {
  assert.match(legacyCrm, /function canonicalToggleOpeningRemoval\(button\)/);
  assert.match(legacyCrm, /Удаление плёнки со всего проёма/);
  assert.match(legacyCrm, /inputs\.forEach\(input => \{ input\.checked = enabled; \}\)/);
});
