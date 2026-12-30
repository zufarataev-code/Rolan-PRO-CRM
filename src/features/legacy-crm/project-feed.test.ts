import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Owner walkthrough, 2026-10-26: the project must not repeat the funnel with
// «Визиты», client and history sections. One card keeps only working modules.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');

test('the project card is one compact feed without duplicate stages', () => {
  const feed = stages.slice(stages.indexOf('function projectFeedHtml('), stages.indexOf('\n}\n', stages.indexOf('function projectFeedHtml(')));
  // Owner, 2026-11-06: the stage buttons open every step, so the feed keeps only the next step, the composition and the document chips.
  const order = ['data-panel="overview"', 'data-panel="scope"', 'data-panel="docs"', 'data-panel="history"'];
  let last = -1;
  for (const name of order) { const at = feed.indexOf(name); assert.ok(at > last, `${name} after the previous section`); last = at; }
  assert.match(feed, /project-feed-next-kicker">Что делать сейчас<\/div>/);
  // Owner, 2026-12-30: the install checklist leaves the card; the next step stays one button.
  assert.doesNotMatch(feed, /projectCardGateChecklist/);
  assert.match(feed, /data-panel="docs"/);
  assert.match(feed, /data-panel="money"/);
  assert.match(feed, /projectFeedBtn\('Invoice', `openProjectInvoice\('\$\{o\.id\}'\)`\)/);
  // Owner, 2026-12-20: «текст на белом фоне — это не допустимо, что за дизайн, он отличается». The document
  // buttons are the project's one button, not a white style of their own.
  for (const label of ["'Заказ-наряд'", "'ТЗ-лист'", "'Акт ✓'", "money ? 'КП и документы' : 'Документы'"]) {
    assert.ok(feed.includes(`projectFeedBtn(${label},`), `${label} is a projectFeedBtn`);
  }
  assert.doesNotMatch(feed, /<button[^>]*class="project-feed-doc"/, "no document button keeps the old white style");
  assert.doesNotMatch(feed, /'Визиты'|Назначить визит|next\(\)|project-feed-num/);
  // Owner, 2026-10-26: the «Клиент и объект» block is gone from the card; the
  // client name in the command header links to the client card instead.
  assert.doesNotMatch(feed, /data-project-feed="context"/);
  assert.doesNotMatch(feed, /projectCardOpenWorkspace\('site'\)/);
  assert.match(html, /class="project-command-client" onclick="projectCardOpenWorkspace\('client'\) \|\| openClientContactProfile/);
  assert.match(html, /\$\{projectFeedHtml\(o, c, u, \{ canManage, canSeeMoney, canSeeInternalEconomics, primary, measureAction, recentTimeline \}\)\}/);
  assert.doesNotMatch(html.slice(html.indexOf('function renderOrderCleanDetails('), html.indexOf('function renderInstallerTechnicalWorkspace(')), /\$\{renderProjectCommandNav\(|<div class="project-command-mobile-action">/);
  assert.doesNotMatch(html.slice(html.indexOf('function renderOrderCleanDetails('), html.indexOf('function renderInstallerTechnicalWorkspace(')), />Последние события</);
});

test('money stays hidden from field roles in the feed', () => {
  const feed = stages.slice(stages.indexOf('function projectFeedHtml('), stages.indexOf('\n}\n', stages.indexOf('function projectFeedHtml(')));
  assert.doesNotMatch(feed, /projectCardGateChecklist/);
  assert.match(feed, /projectFeedCheckHtml\(o, lines, proposal\)/);
  assert.doesNotMatch(feed, /projectFeedSection\('КП и оплата'|projectFeedSection\('Материалы'/);
});
