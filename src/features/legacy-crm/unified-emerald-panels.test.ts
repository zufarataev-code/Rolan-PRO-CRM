import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { INK_CSS, UNIFIED_EMERALD_PANELS } from './ink';
import { LIVING_GLASS_CSS } from './living-glass';
import { stageNeon } from '../crm-shell/stage-neon';

const stages=readFileSync('private/legacy/production-stages.js','utf8');
const html=readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8');
test('unified panel treatment is emerald-only, has paired light ink, and excludes print and map elements',()=>{
  for(const box of ['.crm-notes','.project-feed-services','.rp-dirwin-body','.service-pricing-metric','.ops-card','.rates-hero','.phone-user-menu','.rp-invoice-pay'])
    assert.ok((UNIFIED_EMERALD_PANELS as readonly string[]).includes(box), box);
  assert.match(INK_CSS,/data-rp-crm-theme="emerald"[^\n]*:where\(\.crm-notes,[^\n]*:not\(\.pdf-document, \.pdf-document \*, \.gm-style, \.gm-style \*\) \{\s*background: linear-gradient\(150deg, #17483c, #0f362e\) !important;\s*border-color: #52947c !important; --ink: #f7fffb/);
  assert.match(LIVING_GLASS_CSS,/data-rp-crm-theme="emerald"[^\n]*[\s\S]*background: linear-gradient\(150deg,#17483c,#0f362e\)/);
});
test('stage picker uses the board shared neon palette, work type preserves its own colour',()=>{
  for(const stage of ['lead','consult','measure','proposal','install','payment','done'])
    assert.ok(INK_CSS.includes(`[data-rp-stage-picker="${stage}"] { --stage-picker-color: ${stageNeon(stage, '#52947c')}; }`));
  assert.match(html,/data-rp-stage-picker="\$\{column.id\}"/);
  assert.match(html,/--work-color:\$\{w.color\}/);
});
test('phone invoice is one-column internal editor, printable document remains unchanged',()=>{
  assert.match(stages,/rp-invoice-grid/);
  assert.match(INK_CSS,/rp-invoice-modal > \.rp-invoice-grid \{ grid-template-columns: minmax\(0,1fr\) !important/);
  const document=stages.slice(stages.indexOf('function invoiceDocumentHtml('),stages.indexOf('function issueProjectInvoice('));
  assert.doesNotMatch(document,/rp-invoice-grid|rp-invoice-pay|rp-invoice-issue/);
  assert.match(document,/color:#0f172a/);
});

test('contrast audit: nested labels follow dark panels and pale pills keep dark ink',()=>{
  const audited=INK_CSS.slice(INK_CSS.indexOf('/* Keep nested controls paired'));
  for(const label of ['.project-feed-gate-head b','.service-directory-row-title','.service-directory-row-price'])
    assert.match(audited,new RegExp(label.replace(/[.]/g,'\\.')+'[^\\n]*\\n\\s*color: var\\(--ink\\) !important'));
  for(const label of ['.project-past-summary','.rp-dirwin-body .rp-dirwin-empty','.rp-dirwin-body .rp-dirwin-move > summary','.install-travel-pay','.service-directory-row-meta'])
    assert.match(audited,new RegExp(label.replace(/[.]/g,'\\.')+'[^\\n]*\\n\\s*color: var\\(--ink-muted\\) !important'));
  assert.match(audited,/\.service-directory-kicker[^\n]*\n\s*color: color-mix\(in srgb, var\(--svc-color,#8fd0b4\) 25%, #fff\)/);
  assert.match(audited,/\.project-service-row \.project-service-status[^\n]*\n\s*background: #eef2f7 !important; --ink: #10312b/);
  assert.match(audited,/\.rp-invoice-modal \.workspace-back,\.install-row.open\[data-install-whole\][^\n]*\n\s*background: linear-gradient\(150deg, #17483c, #0f362e\) !important;\s*border-color: #52947c !important; --ink: #f7fffb/);
  assert.match(LIVING_GLASS_CSS,/data-rp-crm-theme="emerald"[^\n]*\.field-task-actions > :is\(button, a\):not\(\.field-primary-action\) \{\s*background: #17483c !important;\s*border-color: #52947c !important;\s*color: #f7fffb !important/);
});
