import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {dimTexts} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-25: «академия у монтажников только про монтаж», каждой роли свой раздел, «опять тёмный текст на
// тёмном». Every role signs in, opens the Academy, sees only its own section in both themes, on a phone and on a
// computer, with every text readable; the installer's mark survives a reload.
const OUT = 'test-results/academy-by-role';
const THEME_KEY = 'rolanpro.crm.theme.v1';
const FOREIGN = /продаж|маржа|налог|P&L|воронк|бонус|зарплат|CAC|Маркетинг/i;
// Owner, 2026-12-26: no dark screens in the light theme. Everything bigger than a button, painted dark, is named.
const DARK_BLOCKS = `(selector) => {
  const root = document.querySelector(selector), out = [];
  if (!root) return out;
  const light = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const box = el.getBoundingClientRect(), look = getComputedStyle(el);
    if (box.width * box.height < 2500 || el.matches('.btn-primary, .ops-tab.active, .ops-chip.active, .ops-progress > div, iframe')) continue;
    for (const paint of (look.backgroundColor + ' ' + look.backgroundImage).match(/rgba?\\([^)]+\\)/g) || []) {
      const [r, g, b, a = 1] = paint.match(/[\\d.]+/g).map(Number);
      if (a > 0.5 && light(r, g, b) < 0.3) { out.push(el.tagName.toLowerCase() + '.' + el.className + ' ' + paint); break; }
    }
  }
  return out;
}`;
const PEOPLE = [
  {role: 'installer', code: 'INSTALLER', email: 'qa-academy-installer@example.com', tabs: ['install', 'training']},
  {role: 'measurer', code: 'CONSULTANT', email: 'qa-academy-measurer@example.com', tabs: ['measure', 'training', 'knowledge']},
  {role: 'manager', code: 'MANAGER', email: 'qa-academy-manager@example.com', tabs: ['funnel', 'directions', 'training', 'knowledge']},
  {role: 'owner', code: '', email: '', tabs: ['map', 'directions', 'funnel', 'measure', 'install', 'warehouse', 'training', 'knowledge']},
];

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const failures: string[] = [];
  const need = (ok: unknown, text: string) => { if (!ok) failures.push(text); };
  const made: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});

    const signIn = async (email: string, options: object) => {
      const context = await browser.newContext({timezoneId: 'America/Los_Angeles', ...options});
      await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email, password}});
      assert.equal(login.status(), 200, `login ${email}`);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      return context;
    };
    const boss = await signIn(owner.email, {});
    const stateUrl = base + '/api/v1/legacy-crm/state';
    if ((await boss.request.get(stateUrl)).status() === 404) {
      const first = await boss.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], tasks: [], settings: {}}}});
      assert.equal(first.status(), 200, await first.text());
    }
    for (const person of PEOPLE.filter(item => item.code)) {
      const existing = await prisma.user.findFirst({where: {email: person.email}});
      if (!existing) {
        const created = await boss.request.post(base + '/api/v1/team', {data: {email: person.email, fullName: `QA Academy ${person.role}`, roles: [person.code], password: `Temp-${password}-Aa1`}});
        assert.equal(created.status(), 200, await created.text());
      }
      const user = await prisma.user.findFirstOrThrow({where: {email: person.email}});
      made.push(user.user_id);
      await prisma.user.update({where: {user_id: user.user_id}, data: {is_active: true, must_change_password: false, password_hash: hashPassword(password)}});
    }
    await boss.close();

    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const phone = viewport.width < 500;
      for (const person of PEOPLE) {
        for (const theme of ['emerald', 'light']) {
          const at = `${person.role}-${theme}-${viewport.width}`;
          const context = await signIn(person.email || owner.email, {viewport, ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
          await context.addInitScript(`localStorage.setItem('${THEME_KEY}', '${theme}')`);
          const page = await context.newPage();
          page.on('pageerror', (error: Error) => failures.push(`pageerror@${at}: ${error.message}`));
          const office = person.role === 'owner' || person.role === 'manager';
          await page.goto(base + '/crm/section/academy', {waitUntil: 'domcontentloaded'});
          let frame: any = null;
          for (let attempt = 0; attempt < 80 && !frame; attempt += 1) {
            const candidate = page.frames().find((item: any) => item.url().includes('legacy-crm'));
            const ready = candidate && await candidate.evaluate('typeof db !== "undefined" && !!currentUser() && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false);
            if (ready) frame = candidate;
            else await page.waitForTimeout(500);
          }
          if (!frame) { failures.push(`${at}: the CRM did not open`); await context.close(); continue; }
          await page.waitForTimeout(1_500);
          const shot = async (name: string, target: any = page) => {
            const data = (await target.screenshot({path: `${OUT}/${name}-${at}.jpg`, type: 'jpeg', quality: 70})).toString('base64');
            if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
            console.log(`@@SHOT ${name}-${at} ${data.length}`);
            for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${at} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
          };
          const readable = async (scope: string, where: string) => {
            for (const item of (await dimTexts(frame, scope)).filter(text => text.ratio < 3)) failures.push(`unreadable ${where}@${at}: "${item.text}" ${item.ink} on ${item.ground} = ${item.ratio} (${item.where})`);
            if (theme === 'light') for (const item of await frame.evaluate(`(${DARK_BLOCKS})(${JSON.stringify(scope)})`) as string[]) failures.push(`dark block ${where}@${at}: ${item}`);
          };
          need(await frame.evaluate('currentUser().role') === person.role, `${at}: opened as ${await frame.evaluate('currentUser().role')}`);
          // A field role goes there by its own menu item, not only by a direct call.
          if (!office) {
            need(await page.locator('.rp-side-brand a[href="/crm/section/academy"]').count() === 1, `${at}: no Академия in common menu`);
            if (person.role === 'installer') {
              // His cabinet has lessons of its own: they speak only of the installation too and lead on to his whole section.
              const all = frame.getByRole('button', {name: 'Все материалы академии'});
              await all.waitFor({state: 'visible', timeout: 20_000});
              const lessons = await frame.evaluate(`document.querySelector('#iday').textContent`) as string;
              need(!FOREIGN.test(lessons), `${at}: the cabinet's lessons speak of «${(lessons.match(FOREIGN) || [])[0]}»`);
              // Owner, 2026-12-28: how to behave in the client's home, with a short test right here.
              const home = frame.locator('#iday .iday-lesson', {hasText: 'Работа в доме клиента'});
              await home.locator('summary').click();
              await home.scrollIntoViewIfNeeded();
              await page.waitForTimeout(300);
              await shot('cabinet-home');
              // The second theme opens it for the same person, who has passed the test by then.
              await home.getByRole('button', {name: /Короткий тест|Тест сдан/}).click();
              await frame.locator('.modal-content', {hasText: 'Работа в доме клиента'}).waitFor({state: 'visible', timeout: 10_000});
              await readable('.modal-content', 'home test from the cabinet');
              await frame.evaluate('closeModal(); renderNow();');
              await all.click();
            } else await frame.evaluate(`state.view = 'academy'; renderNow();`);
          }
          await frame.locator('[data-academy]').waitFor({state: 'visible', timeout: 20_000}).catch(() => {});
          if (!await frame.locator('[data-academy]').count()) { failures.push(`${at}: the Academy did not open`); await shot('failed'); await context.close(); continue; }
          need(await frame.locator('[data-academy]').getAttribute('data-academy') === person.role, `${at}: another role's Academy`);
          const tabs = await frame.locator('[data-academy] .ops-tab').evaluateAll((items: Element[]) => items.map(item => (item.getAttribute('onclick') || '').replace(/.*'(\w+)'.*/, '$1')));
          assert.deepEqual(tabs, person.tabs, `tabs ${at}`);
          // The search field over the Academy was dark with dark letters in the installer's light theme.
          if (theme === 'light') for (const item of await frame.evaluate(`(${DARK_BLOCKS})('.topbar-search')`) as string[]) failures.push(`dark block search@${at}: ${item}`);
          await shot('first');

          for (const tab of PEOPLE[3].tabs) {
            if (!person.tabs.includes(tab) && (phone || theme === 'light')) continue;
            await frame.evaluate(`academySetTab('${tab}'); renderNow();`);
            await page.waitForTimeout(200);
            const words = await frame.locator('[data-academy]').innerText();
            const active = await frame.evaluate('academyTab()');
            need(active === (person.tabs.includes(tab) ? tab : person.tabs[0]), `${at}: ${tab} opened ${active}`);
            if (person.role === 'installer') need(!FOREIGN.test(words), `${at}: ${tab} speaks of «${(words.match(FOREIGN) || [])[0]}»`);
            if (!person.tabs.includes(tab)) continue;
            await readable('[data-academy]', tab);
            const wide = await frame.evaluate('document.documentElement.scrollWidth - window.innerWidth');
            need(wide <= 1, `${at}: ${tab} scrolls sideways by ${wide}`);
            if (person.role === 'installer' || theme === 'emerald') {
              // The page scrolls inside the CRM's own pane: for one picture the window is as tall as the whole tab.
              const height = Number(await frame.evaluate(`document.querySelector('[data-academy]').scrollHeight`)) + 420;
              await page.setViewportSize({width: viewport.width, height: Math.min(height, 6_000)});
              await page.waitForTimeout(400);
              await shot(tab);
              await page.setViewportSize(viewport);
            }
          }

          // Its windows: a lesson, the exam and the exam's result.
          await frame.evaluate(`academySetTab('training'); academyOpenVideoLesson(academyLessons()[0].id); renderNow();`);
          await readable('.modal-content', 'lesson');
          await page.waitForTimeout(500);
          await shot('lesson');
          await frame.evaluate(`academyOpenStageExam(academyStages().at(-1).id); renderNow();`);
          await readable('.modal-content', 'exam');
          await page.waitForTimeout(500);
          await shot('exam');
          await frame.evaluate(`academySubmitStageExam(academyStages().at(-1).id); renderNow();`);
          await readable('.modal-content', 'result');
          await frame.evaluate('closeModal(); renderNow();');

          if (person.role === 'installer') {
            const whole = async (name: string) => {
              await readable('.modal-content', name);
              const height = Number(await frame.evaluate(`document.querySelector('.modal-content').scrollHeight`)) + 160;
              await page.setViewportSize({width: viewport.width, height: Math.max(viewport.height, Math.min(height, 4_000))});
              await page.waitForTimeout(500);
              await shot(name);
              await page.setViewportSize(viewport);
            };
            // One wrong answer of six: 83% is a pass.
            const answer = () => frame.evaluate(`academyLessons().find(l => l.id === 'installer-client-home').test.forEach((question, index) => {
              const pick = document.querySelector('input[name="academy-exam-' + index + '"][value="' + (index ? question.correct : (question.correct + 1) % 3) + '"]');
              pick.checked = true;
            })`);
            await frame.evaluate(`academyOpenVideoLesson('installer-client-home'); renderNow();`);
            await whole('home-lesson');
            await frame.locator('.modal-content').getByRole('button', {name: /Короткий тест|Пройти тест ещё раз/}).click();
            await frame.getByRole('button', {name: 'Проверить ответы'}).waitFor({state: 'visible', timeout: 10_000});
            await whole('home-test');
            await frame.getByRole('button', {name: 'Проверить ответы'}).click();
            await frame.getByRole('button', {name: 'Пересдать'}).waitFor({state: 'visible', timeout: 10_000});
            await readable('.modal-content', 'home-repeat');
            need(/Нужно повторить урок/.test(await frame.locator('.modal-content').innerText()), `${at}: an empty test is passed`);
            await frame.getByRole('button', {name: 'Пересдать'}).click();
            await frame.locator('input[name="academy-exam-0"]').first().waitFor({state: 'attached', timeout: 10_000});
            await answer();
            await frame.getByRole('button', {name: 'Проверить ответы'}).click();
            await frame.getByRole('button', {name: 'Пересдать'}).waitFor({state: 'visible', timeout: 10_000});
            await whole('home-result');
            need(/Урок пройден/.test(await frame.locator('.modal-content').innerText()), `${at}: five right answers of six do not pass`);
            await frame.evaluate('closeModal(); renderNow();');
          }

          if (person.role === 'installer' && phone && theme === 'emerald') {
            const lesson = await frame.evaluate('academyLessons()[0].id');
            await frame.evaluate(`academyProgress()['${lesson}'] || academyToggleLesson('${lesson}')`);
            await page.waitForTimeout(6_000);
            const saved = ((await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}})).payload as any).users.find((card: any) => String(card.email || '').toLowerCase() === person.email);
            need(saved?.academyRecord?.lessons?.[lesson] === true, `${at}: the passed lesson is not saved: ${JSON.stringify(saved?.academyRecord || null)}`);
            need(saved?.academyRecord?.exams?.stage2?.total === 3, `${at}: the exam is not saved`);
            need(saved?.academyRecord?.lessons?.['installer-client-home'] === true && saved?.academyRecord?.exams?.['installer-client-home']?.correct === 5, `${at}: the short test is not saved: ${JSON.stringify(saved?.academyRecord || null)}`);
            await page.reload({waitUntil: 'domcontentloaded'});
            // The role cabinet now lives inside the shared shell. Reload the real
            // top-level address, then read the reloaded Academy frame, never the
            // stale pre-reload document or the outer shell's JavaScript globals.
            let reloaded: any = null;
            for (let attempt = 0; attempt < 80 && !reloaded; attempt += 1) {
              const candidate = page.frames().find((item: any) => item.url().includes('legacy-crm'));
              if (candidate && await candidate.evaluate('typeof academyProgress === "function" && !!currentUser() && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false)) reloaded = candidate;
              else await page.waitForTimeout(500);
            }
            assert.ok(reloaded, `${at}: the Academy did not reopen in the common shell after a reload`);
            need(await reloaded.evaluate('currentUser().role') === person.role, `${at}: reloaded as another role`);
            need(await reloaded.evaluate(`academyProgress()['${lesson}'] === true`), `${at}: the passed lesson is gone after a reload`);
          }
          await context.close();
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    // Leave the team as other suites expect it.
    if (made.length) await prisma.user.updateMany({where: {user_id: {in: made}}, data: {is_active: false}}).catch(() => {});
    await prisma.$disconnect();
  }
  for (const failure of failures) console.log(`FAIL ${failure}`);
  assert.deepEqual(failures, []);
  console.log('academy by role: ok');
}

main().catch((error) => { console.error(error); process.exit(1); });
