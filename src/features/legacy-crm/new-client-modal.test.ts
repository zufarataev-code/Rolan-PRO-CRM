import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// 2026-12-18 test run: «Сохранить» in «Новый клиент» (раздел «Клиенты») did nothing. The form's
// fields had been renamed to ncat-* while createClient() still read nc-*, so it threw before
// saving, and the smart address search wrote the whole address into «Название адреса».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function body(start: string, end: string) {
  const from = html.indexOf(start);
  assert.ok(from >= 0, `${start} not found`);
  const to = html.indexOf(end, from + start.length);
  assert.ok(to > from, `${end} not found after ${start}`);
  return html.slice(from, to);
}

const modal = body("function openClientModal()", "function createClient()");
const save = body("function createClient()", "function closeModal()");

test("every field «Новый клиент» saves exists in its form", () => {
  const read = [...save.matchAll(/getElementById\('(nc-[a-z-]+)'\)/g)].map((m) => m[1]);
  assert.ok(read.length >= 15);
  for (const id of new Set(read)) assert.match(modal, new RegExp(`id="${id}"`), `${id} is missing from the form`);
  assert.doesNotMatch(modal, /id="ncat-/);
});

test("smart address search fills the form's own street, city, state and ZIP", () => {
  const targets = modal.match(/addressSearchHtml\('client-addr-search', \{([^}]*)\}/);
  assert.ok(targets);
  for (const id of [...targets[1].matchAll(/'(nc-[a-z-]+)'/g)].map((m) => m[1])) {
    assert.match(modal, new RegExp(`id="${id}"`), `${id} is missing from the form`);
  }
});

test("film card brand suggestions point at their own list", () => {
  assert.match(html, /list="ncat-brand-list"/);
  assert.match(html, /<datalist id="ncat-brand-list">/);
});
