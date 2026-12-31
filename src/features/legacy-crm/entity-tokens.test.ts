import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { ADDONS, DIRECTIONS, DIRECTION_ALIASES, DIRECTION_KEYS, ENTITY_TOKENS_HTML, STOCK } from './entity-tokens';

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');

test('every direction, add-on and stock level has a full tone and an icon', () => {
  for (const key of DIRECTION_KEYS) {
    const t = DIRECTIONS[key];
    for (const field of ['color', 'tint', 'deep'] as const) assert.match(t[field], /^#[0-9A-Fa-f]{6}$/, `${key}.${field}`);
    assert.ok(t.icon.length > 10, `${key} icon`);
    assert.ok(t.short, `${key} short`);
  }
  for (const [key, t] of Object.entries(ADDONS)) assert.ok(t.icon && t.color && t.tint && t.deep, key);
  for (const [key, t] of Object.entries(STOCK)) assert.ok(t.color && t.tint && t.deep, key);
});

test('one colour — one meaning: the five directions do not share a full colour', () => {
  const colours = DIRECTION_KEYS.map((k) => DIRECTIONS[k].color.toLowerCase());
  assert.equal(new Set(colours).size, colours.length);
});

test('every legacy alias resolves to a declared direction', () => {
  for (const [alias, key] of Object.entries(DIRECTION_ALIASES)) assert.ok(DIRECTIONS[key], `${alias} → ${key}`);
  for (const key of DIRECTION_KEYS) {
    assert.equal(DIRECTION_ALIASES[key], key);
    assert.equal(DIRECTION_ALIASES[`${key}_film`], key);
  }
  assert.equal(DIRECTION_ALIASES.privacy, 'privacy');
  assert.equal(DIRECTION_ALIASES.privacy_film, 'privacy');
});

test('the head snippet carries CSS variables and window.RP_ENTITY', () => {
  assert.match(ENTITY_TOKENS_HTML, /^<style id="rolanpro-entity-tokens">:root\{--dir-solar:#F97316;/);
  assert.match(ENTITY_TOKENS_HTML, /--stock-low:#CA8A04;/);
  assert.match(ENTITY_TOKENS_HTML, /<script id="rolanpro-entity-tokens-js">window\.RP_ENTITY=\{"directions":/);
  assert.doesNotMatch(ENTITY_TOKENS_HTML, /<\/script>.*<\/script>/s, 'the JSON must not close the script early');
});

test('the legacy palettes read window.RP_ENTITY instead of keeping their own copies', () => {
  assert.doesNotMatch(html, /const ORDER_SERVICE_PALETTE = \{/);
  assert.doesNotMatch(html, /const CAT_COLORS = \{/);
  assert.doesNotMatch(html, /smart_film: \{ color: '#0284c7'/);
  assert.doesNotMatch(html, /firstCat === 'solar'\) return \{ color: '#0891b2'/);
  assert.match(html, /id: 'privacy_film',[\s\S]{0,300}title: 'Приватная плёнка'/);
  assert.match(html, /id: 'smart',[\s\S]{0,200}color: rpDir\('smart'\)\.color,/);
});

test('rpDir resolves order and catalog keys to the same tone, unknown keys to neutral', () => {
  const context: any = vm.createContext({ console });
  vm.runInContext(ENTITY_TOKENS_HTML.replace(/^.*<script id="rolanpro-entity-tokens-js">/s, '').replace(/<\/script>$/, '').replace(/^window\./, 'var window = {}; window.'), context);
  vm.runInContext(html.slice(html.indexOf('// ---------- ENTITY COLOUR CODE'), html.indexOf('// ---------- ENGINEERING MEASUREMENT STUDIO')), context);
  assert.equal(context.rpDir('solar_film').color, DIRECTIONS.solar.color);
  assert.equal(context.rpDir('solar').color, DIRECTIONS.solar.color);
  assert.equal(context.rpDir('safety').color, DIRECTIONS.protective.color);
  assert.equal(context.rpDir('privacy').color, DIRECTIONS.privacy.color);
  assert.equal(context.rpDir('privacy_film').color, DIRECTIONS.privacy.color);
  assert.equal(context.rpDir('nope').short, 'Film');
  assert.deepEqual(context.orderServicePalette?.('smart_film') ?? { color: context.rpDir('smart_film').color }, { color: DIRECTIONS.smart.color, ...(context.orderServicePalette ? { bg: DIRECTIONS.smart.tint, deep: DIRECTIONS.smart.deep } : {}) });
  assert.match(context.rpStockBadge('out'), /нет/);
  assert.match(context.rpDirBadge('smart', 'Smart'), /<svg/);
});

test('film directions show a real photo; unknown keys keep their fallback icon', () => {
  const context: any = vm.createContext({ console });
  vm.runInContext(ENTITY_TOKENS_HTML.replace(/^.*<script id="rolanpro-entity-tokens-js">/s, '').replace(/<\/script>$/, '').replace(/^window\./, 'var window = {}; window.'), context);
  vm.runInContext(html.slice(html.indexOf('// ---------- ENTITY COLOUR CODE'), html.indexOf('// ---------- ENGINEERING MEASUREMENT STUDIO')), context);
  for (const key of ['solar', 'protective', 'smart', 'decorative', 'privacy'] as const) {
    assert.equal(DIRECTIONS[key].photo, `/brand/directions/${key}.jpg`);
    assert.ok(fs.existsSync(path.join(process.cwd(), 'public', DIRECTIONS[key].photo!)), `${key} photo file exists`);
  }
  assert.equal(context.rpDirPhotoSrc('solar_film'), '/brand/directions/solar.jpg');
  assert.equal(context.rpDirPhotoSrc('safety'), '/brand/directions/protective.jpg');
  assert.match(context.rpDirPhoto('smart_film', 40), /<img class="rp-dir-photo[^"]*" src="\/brand\/directions\/smart.jpg"/);
  assert.match(context.rpDirCover('decorative_film'), /rp-dir-cover[\s\S]*decorative.jpg/);
  assert.equal(context.rpDirCover('general_works', '<span>🧰</span>'), '<span>🧰</span>');
  assert.equal(context.rpDirPhoto('nope', 40, '', 'X'), 'X');
});

test("the five film directions have fixed bright and distinct colours", () => {
  assert.deepEqual([DIRECTIONS.solar.color, DIRECTIONS.protective.color, DIRECTIONS.smart.color, DIRECTIONS.decorative.color, DIRECTIONS.privacy.color], ["#F97316", "#3B82F6", "#A855F7", "#22C55E", "#94A3B8"]);
});

test('direction fill has accessible text on all five bright hues', () => {
  const ctx:any=vm.createContext({});
  const begin=html.indexOf('function rpFillInk(');
  vm.runInContext(html.slice(begin, html.indexOf('function rpDir(',begin)),ctx);
  const luminance=(hex:string)=>{
    const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  };
  for (const tone of Object.values(DIRECTIONS)) {
    const a=luminance(tone.color),b=luminance(ctx.rpFillInk(tone.color));
    assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,tone.short);
  }
});
