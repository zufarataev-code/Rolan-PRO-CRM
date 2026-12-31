import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// #577 (Owner, 2026-11-21): «Новый проект» and the project card fit one screen on a
// big monitor, services are added with one small button, and a phone never scrolls
// sideways. The browser check is e2e/project-intake-layout.browser.ts.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const mobile = readFileSync('src/features/legacy-crm/mobile-workspace.ts', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
const modal = html.slice(html.indexOf('function openOrderModal()'), html.indexOf('function offeringServiceType('));

test('the new-project window has client and object on the left, services and the manager on the right', () => {
  assert.doesNotMatch(modal, /erp-intake-main-grid" style="grid-template-columns:minmax\(0,1fr\)"/, 'no inline single column');
  const left = modal.indexOf('data-intake-col="client"');
  const right = modal.indexOf('data-intake-col="services"');
  assert.ok(left > 0 && right > left);
  for (const marker of ['data-intake-client', 'data-intake-site']) assert.ok(modal.indexOf(marker) > left && modal.indexOf(marker) < right, marker);
  for (const marker of ['data-intake-wait', 'data-intake-offering', 'data-new-order-after-client']) assert.ok(modal.indexOf(marker) > right, marker);
  assert.match(html, /@media \(min-width: 1280px\) \{\n {4}\.modal-content\.workspace-modal\.erp-intake-modal \{ width: min\(1440px, 96vw\); max-width: 1440px; \}\n {4}\.erp-intake-main-grid\.erp-intake-columns \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  assert.ok(html.indexOf('width: min(1440px, 96vw)') > html.indexOf('width: min(1280px, 96vw)'), 'the wide rule comes after the 841px rule, so it wins');
  assert.match(fn(html, 'refreshOrderIntakeGates'), /\[data-intake-wait\]'\)\.forEach\(node => \{ node\.style\.display = hasSite \? 'none' : ''; \}\)/);
});

test('the object type is a compact segmented switch, and «+ Услуга» is a small button', () => {
  assert.match(modal, /<div class="erp-intake-segment mt-1" id="no-site-type-buttons" role="group"/);
  assert.match(modal, /class="erp-intake-segment-option" data-site-type="RESIDENTIAL"/);
  assert.match(modal, /class="erp-intake-segment-option" data-site-type="COMMERCIAL"/);
  assert.doesNotMatch(modal, /class="order-service-card" style="min-height:58px/);
  assert.match(html, /\.erp-intake-segment-option\.active \{/);
  assert.match(html, /\.erp-intake-modal button\[aria-label\^="Убрать"\] \{ white-space: nowrap; flex-shrink: 0; \}/, 'a narrow phone row never breaks «Убрать» into two lines');
  assert.match(fn(html, 'renderNewOrderOfferings'), /class="btn-ghost text-sm mt-2 rp-intake-add" data-intake-offering="add" onclick="openServiceCashier\('', 'intake'\)">\+ Услуга</);
});

test('an empty project shows no big «Добавить услуги проекта» bar; the next step is one button with its whole text', () => {
  assert.match(html, /if \(!projectHasServices\(o\)\) return \{ key: 'add_services', icon: '🧩', title: 'Добавить услуги проекта'/);
  const feed = fn(stages, 'projectFeedHtml');
  assert.match(feed, /const primary = ctx\.primary\?\.key === 'add_services' \? null : ctx\.primary;/);
  // UI stage 1 (a2, 2026-12-06): one CTA; title and hint wrap and are never cut, desktop and phone.
  assert.match(feed, /<div class="project-feed-next-kicker">Рабочий блок этапа · Следующий шаг<\/div>\$\{renderOrderActionCard\(primary\)\}<\/div>/);
  assert.equal((feed.match(/renderOrderActionCard\(/g) || []).length, 1, 'one next-step button in the feed');
  assert.doesNotMatch(feed, /projectInstallShortcutHtml/, 'no second button beside the next step');
  assert.doesNotMatch(html, /\.project-feed-next \.order-action-card \{ max-height:44px/);
  assert.match(html, /\.project-feed-next \.order-action-card \{ max-height:none; overflow:visible; height:auto; \}/);
  assert.match(html, /\.project-feed-next \.order-action-card \.order-action-title \{ display:block; white-space:normal;/);
  assert.match(html, /\.project-feed-next \.order-action-card \.order-action-sub \{ display:block; min-width:0; white-space:normal; overflow:visible; text-overflow:clip;/);
  const css = html.slice(0, html.indexOf('</style>'));
  for (const rule of css.match(/\.project-feed-next[^{]*\{[^}]*\}/g) || []) assert.doesNotMatch(rule, /nowrap|ellipsis|max-height:\s*\d/, rule);
});

// UI stage 1, Codex review r4 (follow-up): the hint under the blue «Следующий шаг» button was slate on
// blue (its selector was nested into itself and never matched). WCAG AA for small text: ≥ 4.5:1.
test('the subtitle on the blue next-step button is light and passes WCAG AA', () => {
  const css = html.slice(0, html.indexOf('</style>'));
  const rule = (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return css.match(new RegExp(`(?:^|[\\n,}])\\s*${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`))?.[1] || '';
  };
  assert.doesNotMatch(css, /\.order-action-card\.primary \.order-action-card\.primary/, 'no self-nested selector');
  const primary = rule('.order-action-card.primary');
  // border-color, then the gradient's two stops.
  const [from, to] = [...primary.matchAll(/#([0-9a-f]{6})/gi)].map((m) => m[1]).slice(1, 3);
  assert.equal(from?.toLowerCase(), '2563eb');
  assert.equal(to?.toLowerCase(), '1d4ed8');
  const sub = rule('.order-action-card.primary .order-action-sub');
  assert.match(sub, /color:\s*#fff;/);
  assert.match(sub, /opacity:\s*1;/);
  assert.match(css, /\.project-feed-next \.order-action-card\.primary \.order-action-sub \{ color:#fff; opacity:1; \}/, 'the feed rule with opacity:.9 does not dim it');
  assert.ok(css.indexOf('.project-feed-next .order-action-card.primary .order-action-sub') > css.indexOf('.project-feed-next .order-action-card .order-action-sub { font-size:11.5px; opacity:.9; }'));
  const lum = (hex: string) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const bg of [from, to]) assert.ok(ratio('ffffff', bg) >= 4.5, `white on #${bg}: ${ratio('ffffff', bg).toFixed(2)}:1`);
  assert.ok(ratio('64748b', '2563eb') < 4.5, 'the old slate subtitle failed');
});

test('from 1600px V2 has a full-width header, services left, working blocks on the right', () => {
  assert.match(html, /@media \(min-width:1600px\) \{\n {4}html body \.order-clean-shell:has\(> \.project-feed\) \{ grid-template-columns:minmax\(0,1\.65fr\) minmax\(0,1fr\);/);
  assert.match(html, /\.order-clean-shell:has\(> \.project-feed\) > \.project-feed \{ display:contents; \}/);
  assert.match(html, /\.order-clean-shell:has\(> \.project-feed\) > \.project-feed > \.project-feed-right \{ grid-column:1; grid-row:2; display:flex; flex-direction:column;/);
  assert.match(html, /\.order-clean-shell:has\(> \.project-feed\) > \.project-feed > \.project-feed-left \{ grid-column:2; grid-row:2; display:flex; flex-direction:column;/, 'working stack is visually on the right');
  assert.match(html,/\.order-clean-shell:has\(> \.project-feed\) > \.project-command-hero \{ grid-column:1 \/ -1; grid-row:1;/);
  assert.match(stages, /class="project-feed-right"[\s\S]*?class="project-feed-services"[\s\S]*?projectFeedHistoryHtml\(o, u, \{ compact: canManage \}\)/, 'history remains below services in the right stack');
  assert.match(html, /\.order-clean-shell:has\(> \.project-feed\) \.order-clean-stage-btn-hint \{ display:none; \}/, 'compact stage strip');
});

test('phones clip sideways overflow and fields never outgrow their box', () => {
  assert.match(mobile, /@supports \(overflow-x: clip\) \{\n\s*body \{ overflow-x: clip !important; \}/);
  assert.match(mobile, /input,\n\s*select,\n\s*textarea \{\n\s*max-width: 100% !important;/);
  assert.match(mobile, /\.erp-intake-col,\n\s*\.erp-intake-card,/);
});

test('CI opens the real CRM at 1920, 1440, 390 and 375 and checks the layout', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /run: node --import tsx e2e\/project-intake-layout\.browser\.ts/);
  const e2e = readFileSync('e2e/project-intake-layout.browser.ts', 'utf8');
  assert.match(e2e, /\{width: 1920, height: 1080\}, \{width: 1440, height: 900\}, \{width: 390, height: 844\}, \{width: 375, height: 812\}/);
  assert.match(e2e, /scrolls sideways/);
});

test('with two or more services every row starts collapsed; one service opens straight away; a second tap closes it', () => {
  let current: any[] = [];
  const context: any = vm.createContext({ state: {}, render: () => undefined, preservePositionForNextRender: () => undefined, getOrder: (id: string) => ({ id }), projectLines: () => current });
  vm.runInContext(`${fn(html, 'projectCardSelectLine')}; ${fn(html, 'projectCardExpandedLine')};`, context);
  const two = [{ key: 'a', kind: 'windows' }, { key: 's', kind: 'included' }, { key: 'b', kind: 'quantity' }];
  const one = [{ key: 'a', kind: 'windows' }, { key: 's', kind: 'included' }];
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, two), null, 'two services: nothing open');
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one).key, 'a', 'one service: open');
  current = two;
  context.projectCardSelectLine('o', 'b');
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, two).key, 'b');
  context.projectCardSelectLine('o', 'b');
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, two), null, 'second tap closes');
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one), null, 'a closed single service stays closed');
  context.state.projectCardSelection = { o: 'b' };
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one).key, 'a', 'after deleting the open service the only one left opens');
  current = one;
  context.projectCardSelectLine('o', 'a');
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one), null, 'a tap closes a service that opened by itself');
  context.state.projectCardSelection = {};
  context.projectPendingSizedServices = () => [{ id: 'waiting-for-measurement' }];
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one), null, 'one service plus one waiting for its measurement: nothing opens');
  context.state.projectCardSelection = {};
  context.projectPendingSizedServices = () => [];
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one, false), null, 'approved V2 office card defaults to compact summary');
  context.projectCardSelectLine('o', 'a', false);
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one, false).key, 'a', 'first click opens existing editor');
  context.projectCardSelectLine('o', 'a', false);
  assert.equal(context.projectCardExpandedLine({ id: 'o' }, one, false), null, 'second click closes existing editor');
  const render = fn(stages, 'renderProjectCardServices');
  assert.match(render, /const chosen = projectCardExpandedLine\(o, lines, !manage\);/);
  assert.match(render, /\$\{selected \? '← Все услуги' :/);
  assert.match(render, /!selected && tracking && \(edit \|\| plan\) && !projectStages\(o,line\.key\)\.length \? `<label class="project-service-progress-inline">Ход работ/, 'progress stays one tap away on a collapsed row');
  assert.match(render, /!selected && tracking \? projectStagesCompactHtml\(o,line\.key\) : ''/, 'staged services keep their stage buttons when collapsed');
  const e2e = readFileSync('e2e/project-intake-layout.browser.ts', 'utf8');
  assert.match(e2e, /the key project blocks do not fit one screen/);
});

test('a collapsed staged service shows each stage with its start/done button for the assigned worker', () => {
  const stagesList = [
    { id: 's1', title: 'Электрика', status: 'done', installerIds: ['w1'] },
    { id: 's2', title: 'Плёнка', status: 'planned', installerIds: ['w1'] },
    { id: 's3', title: 'Отделка', status: 'in_progress', installerIds: ['w2'] },
  ];
  const context: any = vm.createContext({
    PROJECT_SCHEDULED_STATUSES: ['scheduled'],
    projectStages: () => stagesList,
    projectScopeApproved: () => true,
    projectCardInProduction: () => true,
    projectCardCanPlan: () => false,
    currentUser: () => ({ id: 'w1' }),
    academyEsc: (value: string) => String(value),
  });
  vm.runInContext(fn(stages, 'projectStagesCompactHtml'), context);
  const html = context.projectStagesCompactHtml({ id: 'o', status: 'scheduled' }, 'smart');
  assert.match(html, /Электрика · ✓ Выполнен/);
  assert.match(html, /projectSetStageProgress\('o','s2','in_progress'\)">Начать/);
  assert.doesNotMatch(html, /'s3'/, 'another crew\'s stage has no button for this worker');
  assert.doesNotMatch(html, /'s1','/, 'a finished stage has no button');
  context.projectScopeApproved = () => false;
  assert.equal(context.projectStagesCompactHtml({ id: 'o', status: 'scheduled' }, 'smart'), '', 'unapproved extra scope stays in the open card');
});
