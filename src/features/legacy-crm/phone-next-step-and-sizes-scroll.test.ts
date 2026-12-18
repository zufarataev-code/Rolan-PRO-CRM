import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { EMBED_LOOK_CSS } from './embed-frame';

// Owner, 2026-12-17 (iPhone): «Следующий шаг» became a strip one letter wide, and the sizes
// window «ran around» like a screen inside the screen.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const shellCss = readFileSync('app/crm/crm.css', 'utf8');

test('on a phone the next step and the steps-to-installation stand one under the other', () => {
  const phone = EMBED_LOOK_CSS.slice(EMBED_LOOK_CSS.indexOf('@media (max-width: 767px)'));
  assert.doesNotMatch(phone, /\.project-feed-top \{\s*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/, 'no two columns on a phone');
  assert.match(phone, /\.project-feed-top \{\s*grid-template-columns: minmax\(0, 1fr\) !important;/);
  assert.match(phone, /\.project-feed-next \{\s*flex-direction: column !important;/);
  assert.match(phone, /\.project-feed-next \.order-action-card \{\s*width: 100% !important;/);
  // The plain CRM on a phone does the same: the label sits above a full-width button.
  assert.match(html, /@media \(max-width:720px\) \{ \.project-feed-top \{ grid-template-columns:1fr; \}[^\n]*\.project-feed-next \{ flex-direction:column; align-items:stretch; gap:6px; \} \.project-feed-next \.order-action-card \{ width:100%; flex:none; \}/);
});

test('while a window is open on a phone only the window scrolls', () => {
  assert.match(html, /html:has\(\.modal-backdrop\),\n\s*html:has\(\.modal-backdrop\) body \{\n\s*overflow: hidden;\n\s*overscroll-behavior: none;/);
  assert.match(EMBED_LOOK_CSS, /html\[data-rp-embed="1"\]:has\(\.modal-backdrop\),\n\s*html\[data-rp-embed="1"\]:has\(\.modal-backdrop\) body \{\n\s*overflow: hidden !important;/);
  assert.match(EMBED_LOOK_CSS, /html\[data-rp-embed="1"\] \.modal-content \{\n\s*overscroll-behavior: contain;/);
});

test('the page behind the working CRM frame does not move with the finger', () => {
  assert.match(shellCss, /html:has\(\.rp-crm-working-section\.is-shown\),\nhtml:has\(\.rp-crm-working-section\.is-shown\) body \{\n\s*overflow: hidden;\n\s*overscroll-behavior: none;/);
  assert.match(shellCss, /\.rp-crm-working-section\.is-shown \{\n\s*overscroll-behavior: contain;/);
});
