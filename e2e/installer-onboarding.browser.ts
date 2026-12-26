import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {INSTALLER_COURSE} from '../src/features/installer-onboarding/course';
import {readAttempt} from '../src/features/installer-onboarding/exam';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {dimTexts} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-25: «когда они войдут, сначала пойдут весь курс… и потом подпишут договор».
// One installer goes the whole way in both themes, on a phone and on a computer: the first login opens the course,
// the jobs stay open, a failed exam shows the mistakes, the owner gives a contract, the installer signs it.
const OUT = 'test-results/installer-onboarding';
const THEME_KEY = 'rolanpro.crm.theme.v1';
const EMAIL = 'qa-first-login-installer@example.com';
const NAME = 'QA Новый Монтажник';
const API = '/api/v1/installer-onboarding';
const SAMPLE = Array.from({length: 12}, (_, index) => `${index + 1}. Пробный пункт договора для проверки экрана. Здесь нет настоящих условий, сумм и имён, только текст обычной длины.`).join('\n\n');
const QUESTIONS = new Map(INSTALLER_COURSE.flatMap(lesson => lesson.questions.map(question => [question.id, question] as const)));

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const failures: string[] = [];
  const need = (ok: unknown, text: string) => { if (!ok) failures.push(text); };
  let userId = '';
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});

    for (const viewport of [{width: 390, height: 844}, {width: 1440, height: 900}]) {
      for (const theme of ['emerald', 'light']) {
        const phone = viewport.width < 500;
        const at = `${theme}-${viewport.width}`;
        const signIn = async (email: string) => {
          const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
          await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('${THEME_KEY}', '${theme}');`);
          const login = await context.request.post(base + '/api/v1/auth/login', {data: {email, password}});
          assert.equal(login.status(), 200, `login ${email}`);
          await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
          return context;
        };
        const shot = async (name: string, target: any) => {
          const data = (await target.screenshot({path: `${OUT}/${name}-${at}.jpg`, type: 'jpeg', quality: 72})).toString('base64');
          if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
          console.log(`@@SHOT ${name}-${at} ${data.length}`);
          for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${at} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
        };
        const readable = async (frame: any, scope: string, where: string) => {
          for (const item of (await dimTexts(frame, scope)).filter(text => text.ratio < 3)) failures.push(`unreadable ${where}@${at}: "${item.text}" ${item.ink} on ${item.ground} = ${item.ratio} (${item.where})`);
          const wide = await frame.evaluate('document.documentElement.scrollWidth - window.innerWidth');
          need(wide <= 1, `${where}@${at}: scrolls sideways by ${wide}`);
        };

        const boss = await signIn(owner.email);
        const stateUrl = base + '/api/v1/legacy-crm/state';
        if ((await boss.request.get(stateUrl)).status() === 404) {
          const first = await boss.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], tasks: [], settings: {}}}});
          assert.equal(first.status(), 200, await first.text());
        }
        if (!await prisma.user.findFirst({where: {email: EMAIL}})) {
          const created = await boss.request.post(base + '/api/v1/team', {data: {email: EMAIL, fullName: NAME, roles: ['INSTALLER'], password: `Temp-${password}-Aa1`}});
          assert.equal(created.status(), 200, await created.text());
        }
        const user = await prisma.user.findFirstOrThrow({where: {email: EMAIL}});
        userId = user.user_id;
        await prisma.user.update({where: {user_id: userId}, data: {is_active: true, must_change_password: false, password_hash: hashPassword(password)}});
        // Every pass starts as a first login.
        await prisma.installerContract.deleteMany({where: {user_id: userId}});
        await prisma.installerCourseProgress.deleteMany({where: {user_id: userId}});

        // 1. The first login: the course opens by itself.
        const staff = await signIn(EMAIL);
        const page = await staff.newPage();
        page.on('pageerror', (error: Error) => failures.push(`pageerror@${at}: ${error.message}`));
        const step = async (name: string, selector: string) => {
          const found = page.locator(selector).first();
          await found.waitFor({state: 'visible', timeout: 30_000}).catch(async () => { await shot(`failed-${name}`, page); throw new Error(`${name}@${at}: ${selector} did not show. ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)}`); });
          await page.waitForTimeout(500);
          return found;
        };
        /** The CRM shows its own message card instead of the browser's window: read it and close it. */
        const notice = async (words: RegExp, problem: string) => {
          const card = page.locator('#crm-notice-layer');
          if (!await card.waitFor({state: 'visible', timeout: 5_000}).then(() => true, () => false)) { failures.push(`${problem}@${at}`); return; }
          const text = await card.innerText();
          need(words.test(text), `${problem}@${at}: ${text}`);
          await page.locator('#crm-notice-ok').click();
          await card.waitFor({state: 'detached', timeout: 5_000});
        };
        /** The page scrolls inside the CRM's own pane: the window is made as tall as the course for one picture. */
        const whole = async (name: string) => {
          await readable(page, '[data-installer-course]', name);
          const height = Number(await page.evaluate(`document.querySelector('[data-installer-course]').scrollHeight`)) + 300;
          await page.setViewportSize({width: viewport.width, height: Math.max(viewport.height, Math.min(height, 6_000))});
          await page.waitForTimeout(400);
          await shot(name, page);
          await page.setViewportSize(viewport);
        };
        await page.goto(base + '/legacy-crm', {waitUntil: 'domcontentloaded'});
        await step('course', '[data-installer-course="course"]');
        await shot('1-first-login', page);
        await whole('2-course');

        // 2. The jobs are open, with the marks.
        await page.getByRole('button', {name: 'К моим объектам'}).click();
        await step('marks', '[data-onboarding-marks]');
        const marks = await page.locator('[data-onboarding-marks]').innerText();
        need(/курс не пройден/.test(marks) && /договор не подписан/.test(marks), `marks@${at}: ${marks}`);
        await readable(page, '.app-content', 'marks');
        await shot('3-jobs-with-marks', page);
        await page.reload({waitUntil: 'domcontentloaded'});
        await step('jobs after reload', '[data-onboarding-marks]');

        // 3. A lesson, then the rest of them; the exam waits for all.
        const early = await staff.request.post(base + API, {data: {action: 'exam-start'}});
        need(early.status() === 409, `exam before the lessons@${at}: ${early.status()}`);
        await page.locator('[data-onboarding-marks] button').click();
        await page.locator(`[data-lesson="${INSTALLER_COURSE[0].id}"]`).click();
        await step('lesson', `[data-open-lesson="${INSTALLER_COURSE[0].id}"]`);
        await whole('4-lesson');
        await page.locator('[data-lesson-done]').click();
        await step('next lesson', `[data-open-lesson="${INSTALLER_COURSE[1].id}"]`);
        await whole('5-lesson-client');
        const broken = await page.evaluate(`[...document.querySelectorAll('[data-installer-course] img')].filter(image => image.complete && !image.naturalWidth).length`);
        need(broken === 0, `lesson@${at}: ${broken} pictures did not load`);
        for (const lesson of INSTALLER_COURSE.slice(1, -1)) assert.equal((await staff.request.post(base + API, {data: {action: 'lesson', lessonId: lesson.id}})).status(), 200, lesson.id);
        await page.evaluate(`onboardingLoad().then(() => onboardingLesson('${INSTALLER_COURSE.at(-1)!.id}'))`);
        await step('last lesson', `[data-open-lesson="${INSTALLER_COURSE.at(-1)!.id}"]`);
        await page.locator('[data-lesson-done]').click();

        // 4. The exam: failed first, passed after.
        const answer = async (right: boolean) => {
          const progress = await prisma.installerCourseProgress.findFirstOrThrow({where: {user_id: userId}});
          for (const item of readAttempt(progress.attempt)!) {
            const correct = item.order.indexOf(QUESTIONS.get(item.id)!.correct);
            await page.locator(`[data-question="${item.id}"] input`).nth(right ? correct : (correct + 1) % item.order.length).check();
          }
        };
        await (await step('exam start', '[data-exam-start]')).click();
        await step('exam', '[data-exam]');
        await page.locator('[data-exam-submit]').click();
        await notice(/Ответьте на все вопросы/, 'an empty exam was accepted');
        await answer(false);
        await whole('6-exam');
        await page.locator('[data-exam-submit]').click();
        await step('failed result', '[data-exam-result="failed"]');
        await whole('7-exam-failed');
        await page.locator('[data-result-next]').click();
        await step('second exam', '[data-exam]');
        await answer(true);
        await page.locator('[data-exam-submit]').click();
        await step('passed result', '[data-exam-result="passed"]');
        await whole('8-exam-passed');
        await page.locator('[data-result-next]').click();
        await step('contract is prepared', '[data-installer-course="contract_wait"]');

        // 5. The owner sees the step and gives the contract.
        const office = await boss.newPage();
        office.on('pageerror', (error: Error) => failures.push(`pageerror owner@${at}: ${error.message}`));
        const blank = await boss.request.post(base + API + '/team', {data: {action: 'offer', userId, title: 'Проба', body: `${SAMPLE} [дата]`, companySigner: 'QA Владелец'}});
        need(blank.status() === 400, `blank places@${at}: ${blank.status()}`);
        need((await staff.request.get(base + API + '/team')).status() === 403, `team@${at}: an installer reads the whole team`);
        await office.goto(base + '/crm/team', {waitUntil: 'domcontentloaded'});
        const tile = office.frameLocator('iframe').locator(`[data-onboarding-person="${userId}"]`);
        await tile.waitFor({state: 'visible', timeout: 60_000});
        await tile.scrollIntoViewIfNeeded();
        await office.waitForTimeout(700);
        need(await tile.getAttribute('data-step') === 'contract_wait', `owner@${at}: the step is ${await tile.getAttribute('data-step')}`);
        const officeFrame = office.frames().find((item: any) => item.url().includes('legacy-crm'))!;
        await readable(officeFrame, '[data-onboarding-team]', 'owner');
        await shot('9-owner-team', office);
        await tile.getByRole('button', {name: 'Дать договор'}).click();
        const offer = office.frameLocator('iframe').locator('[data-contract-offer]');
        await offer.waitFor({state: 'visible', timeout: 15_000});
        await offer.locator('#offer-title').fill('Пробный договор');
        await offer.locator('#offer-body').fill(SAMPLE);
        await offer.locator('#offer-signer').fill('QA Владелец');
        await office.waitForTimeout(500);
        await readable(officeFrame, '[data-contract-offer]', 'offer');
        await shot('10-owner-gives-contract', office);
        await offer.locator('[data-offer-send]').click();
        await office.frameLocator('iframe').locator(`[data-onboarding-person="${userId}"][data-step="contract_sign"]`).waitFor({state: 'visible', timeout: 30_000});

        // 6. The installer reads and signs in person.
        await page.reload({waitUntil: 'domcontentloaded'});
        await step('contract', '[data-contract]');
        await whole('11-contract');
        await page.locator('[data-contract-sign]').click();
        await notice(/Отметьте, что прочитали/, 'signed without the consent');
        await page.locator('#onboarding-consent').check();
        await page.locator('#onboarding-name').fill(NAME);
        await page.locator('[data-contract-sign]').click();
        await step('signed', '[data-installer-course="done"]');
        await whole('12-signed');
        const contract = await prisma.installerContract.findFirstOrThrow({where: {user_id: userId}});
        need(contract.signed_name === NAME && contract.signed_at && contract.body === SAMPLE, `signed@${at}: ${JSON.stringify({name: contract.signed_name, at: contract.signed_at})}`);
        const again = await staff.request.post(base + API + '/contract', {data: {contractId: contract.contract_id, hash: contract.body_hash, name: 'QA Другой', consent: true}});
        need(again.status() === 409, `second signature@${at}: ${again.status()}`);
        const undo = await boss.request.post(base + API + '/team', {data: {action: 'withdraw', contractId: contract.contract_id}});
        need(undo.status() === 409, `withdraw a signed one@${at}: ${undo.status()}`);

        // 7. Both keep a copy; the marks are gone.
        for (const [who, context] of [['installer', staff], ['owner', boss]] as const) {
          const copy = await context.request.get(`${base}${API}/contract?id=${contract.contract_id}`);
          need(copy.status() === 200 && (await copy.text()).includes(NAME), `copy ${who}@${at}: ${copy.status()}`);
        }
        const copyPage = await staff.newPage();
        await copyPage.goto(`${base}${API}/contract?id=${contract.contract_id}`, {waitUntil: 'networkidle'});
        await shot('13-copy', copyPage);
        await copyPage.close();
        await page.evaluate(`selectAppView('installerProfile')`);
        await page.locator(`a[href*="${contract.contract_id}"]`).first().waitFor({state: 'visible', timeout: 10_000}).catch(() => failures.push(`profile@${at}: no copy of the contract`));
        await page.evaluate(`selectAppView('dashboard')`);
        await page.locator('.installer-today').first().waitFor({state: 'visible', timeout: 10_000});
        need(await page.locator('[data-onboarding-marks]').count() === 0, `done@${at}: the marks are still there`);
        await office.reload({waitUntil: 'domcontentloaded'});
        const done = office.frameLocator('iframe').locator(`[data-onboarding-person="${userId}"][data-step="done"]`);
        await done.waitFor({state: 'visible', timeout: 60_000});
        need((await done.innerText()).includes(`Договор подписан: ${NAME}`), `owner@${at}: ${await done.innerText()}`);
        await staff.close();
        await boss.close();
      }
    }
  } finally {
    if (browser) await browser.close();
    // Leave the team as other suites expect it.
    if (userId) {
      await prisma.installerContract.deleteMany({where: {user_id: userId}}).catch(() => {});
      await prisma.installerCourseProgress.deleteMany({where: {user_id: userId}}).catch(() => {});
      await prisma.user.update({where: {user_id: userId}, data: {is_active: false}}).catch(() => {});
    }
    await prisma.$disconnect();
    for (const failure of failures) console.log(`FAIL ${failure}`);
  }
  assert.deepEqual(failures, []);
  console.log('installer onboarding: ok');
}

main().catch((error) => { console.error(error); process.exit(1); });
