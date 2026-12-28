import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-13: «как увидит клиент — открывается в маленьком окошке, ничего не понятно».
// The «Как увидит» step shows the real client page at full size: a wide window, a computer/phone
// switch (computer by default) and a full-screen view.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (name: string) => { const a = stages.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return stages.slice(a, stages.indexOf('\n}\n', a) + 3); };

function world(saved: string | null = null) {
  const classes = new Set<string>();
  const attrs: Record<string, string> = {};
  const buttons = ['desktop', 'phone'].map(id => { const own = new Set<string>(); const a: Record<string, string> = { 'data-kp-view': id }; return { own, a, getAttribute: (k: string) => a[k], setAttribute: (k: string, v: string) => { a[k] = v; }, classList: { toggle: (c: string, on: boolean) => on ? own.add(c) : own.delete(c) } }; });
  const label = { textContent: 'На весь экран' };
  const box = {
    setAttribute: (k: string, v: string) => { attrs[k] = v; },
    classList: { contains: (c: string) => classes.has(c), toggle: (c: string, on: boolean) => on ? classes.add(c) : classes.delete(c) },
    querySelectorAll: () => buttons, querySelector: () => label,
  };
  const bodyClasses = new Set<string>();
  const store: Record<string, string> = saved ? { 'rp-kp-preview-mode': saved } : {};
  const ctx: any = {
    state: {}, academyEsc: (s: string) => String(s),
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } },
    document: { querySelector: () => box, body: { classList: { toggle: (c: string, on: boolean) => on ? bodyClasses.add(c) : bodyClasses.delete(c), remove: (c: string) => bodyClasses.delete(c) } }, addEventListener: () => {}, removeEventListener: () => {} },
  };
  vm.createContext(ctx);
  vm.runInContext(['proposalWizardPreviewMode', 'proposalWizardTeamPreviewUrl', 'proposalWizardPreviewHtml', 'proposalWizardSetPreviewMode', 'proposalWizardTogglePreviewFull'].map(fn).join('\n'), ctx);
  return { ctx, attrs, classes, bodyClasses, buttons, label, store };
}

test('the client preview opens wide, on the computer view by default (Owner, 2026-12-13)', () => {
  const { ctx } = world();
  const out = ctx.proposalWizardPreviewHtml('/proposal/tok');
  assert.match(out, /data-mode="desktop"/);
  // Owner, 2026-12-20: the frame is the team's look — approve and pay are off there.
  assert.match(out, /src="\/proposal\/tok\?preview=team"/);
  assert.match(out, /🖥 Компьютер/);
  assert.match(out, /📱 Телефон/);
  assert.match(out, /На весь экран/);
  assert.match(stages, /proposalWizardPreviewHtml\(url\)/);
  assert.doesNotMatch(stages, /Так клиент увидит КП на телефоне/);
  assert.match(stages, /step === 'preview' && ready \? ' rp-kpwin-wide' : ''/);
  assert.match(html, /\.modal-content\.workspace-modal\.rp-dirwin\.rp-kpwin-wide \{ width: min\(1320px, 96vw\) !important/);
  assert.match(html, /\.rp-kpwin-preview\[data-mode="desktop"\] \.rp-kpwin-frame \{ max-width: none/);
  assert.match(html, /\.rp-kpwin-preview\.is-full \{ position: fixed; inset: 0/);
});

test('the phone/computer switch and the full-screen view work and the choice is kept', () => {
  const w = world();
  w.ctx.proposalWizardSetPreviewMode('phone');
  assert.equal(w.attrs['data-mode'], 'phone');
  assert.equal(w.store['rp-kp-preview-mode'], 'phone');
  assert.ok(w.buttons[1].own.has('on'));
  assert.ok(!w.buttons[0].own.has('on'));
  w.ctx.proposalWizardTogglePreviewFull();
  assert.ok(w.classes.has('is-full'));
  assert.ok(w.bodyClasses.has('rp-kpwin-full-open'));
  assert.equal(w.label.textContent, 'Свернуть');
  w.ctx.proposalWizardTogglePreviewFull();
  assert.ok(!w.classes.has('is-full'));
  assert.ok(!w.bodyClasses.has('rp-kpwin-full-open'));
  assert.match(world('phone').ctx.proposalWizardPreviewHtml('/p'), /data-mode="phone"/);
  // Leaving the wizard never leaves the page locked in full screen.
  assert.match(fn('closeProposalWizard'), /classList\.remove\('rp-kpwin-full-open'\)/);
  assert.match(fn('openProposalWizard'), /classList\.remove\('rp-kpwin-full-open'\)/);
});
