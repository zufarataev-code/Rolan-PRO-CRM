import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { fieldPathFor } from "../crm-shell/field-sections";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("the installer reaches salary from the menu, and the old week address still opens it", () => {
  assert.match(html, /case 'payroll': return renderInstallerDayPay\(\);/);
  assert.equal(fieldPathFor("installer", "#/payroll"), "/crm/section/payroll");
  assert.equal(fieldPathFor("installer", "#/analytics"), "/crm/section/analytics");
});

test("the installer title is «Специалист по установке» everywhere", () => {
  // Normal business labels such as «Монтажнику, $ / sqft» are allowed.
  // Only the employee-role title must not regress to «Монтажник».
  assert.doesNotMatch(html, />\s*[Мм]онтажник\s*</);
  // The provisioning workspace and the stored SMS templates too.
  for (const file of ["data/legacy-crm-empty.json", "demo/installer-demo.html", "demo/crm-demo.html"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /[Мм]онтажник/, file);
  }
  // Superseded senior-role titles: the senior role is «Руководитель отдела монтажа».
  for (const file of ["private/legacy/rolanpro-crm-cloud.html", "demo/installer-demo.html", "demo/crm-demo.html", "data/legacy-crm-empty.json"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /[Сс]тарш[а-яё]* специалист|[Гг]лавн[а-яё]* специалист[а-яё]* по установке|[Рр]уководител[а-яё]* монтажн[а-яё]* групп/, file);
  }
  assert.match(
    readFileSync("prisma/migrations/20261001130000_installer_title_in_sms_templates/migration.sql", "utf8"),
    /'Монтажник', 'Специалист по установке'/,
  );
  assert.match(html, /installer: 'Специалист по установке'/);
  assert.match(html, /\{ role: 'installer', title: T\('installers'\) \}/);
  assert.match(readFileSync("components/team-directory.tsx", "utf8"), /label: "Монтажник"/);
  assert.match(readFileSync("src/lib/auth/constants.ts", "utf8"), /ru: "Специалист по установке"/);
});
