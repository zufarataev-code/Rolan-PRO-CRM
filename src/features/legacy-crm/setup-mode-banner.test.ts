import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-10: «сверху написано „ограничения сняты“ — убери это, они видят всё; оставь где-нибудь
// у меня как у овнера, это мешает».
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

test('Режим наладки puts no stripe over the screens; the owner switches it in «Настройки»', () => {
  const run = (testing: boolean, importing: boolean, role: string) => {
    const ctx = { crmTestingMode: () => testing, crmImportMode: () => importing, currentUser: () => ({ role }) };
    vm.createContext(ctx);
    vm.runInContext(fn(stages, 'crmImportBannerHtml'), ctx);
    return vm.runInContext('crmImportBannerHtml()', ctx) as string;
  };
  for (const role of ['owner', 'manager', 'measurer', 'installer']) {
    assert.equal(run(true, false, role), '', role);
    assert.equal(run(false, true, role), '', `${role} sees no implementation-mode stripe`);
  }
  // The switch itself stays where the owner sets the CRM up.
  assert.match(fn(stages, 'crmImportModePanelHtml'), /Режим наладки — все ограничения сняты/);
  assert.match(fn(stages, 'crmImportModePanelHtml'), /Режим внедрения/);
  assert.match(fn(stages, 'crmImportMode'), /importMode\?\.on === true/);
  assert.match(html, /settingsPanelAttrs\('import-mode'\)\}>\$\{typeof crmImportModePanelHtml === 'function'/);
});
