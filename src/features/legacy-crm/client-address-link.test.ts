import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { clientMapHref } from "../crm-shell/client-address";

// Owner, 2026-12-28: «карточка клиента, где там есть адресная строка, чтобы она всегда была как ссылка, чтобы нажав
// на адрес, автоматически переходила на Google карту» and «обозначь адрес более таким видным местом, жирным».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
const page = readFileSync("app/crm/clients/page.tsx", "utf8");
const css = readFileSync("app/crm/clients/client-card.module.css", "utf8");
const fn = (name: string) => {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

type Address = { id?: string; label?: string; address?: string; unit?: string; isPrimary?: boolean };
type Client = { address?: string; primaryAddressId?: string; addresses?: Address[] };
const { block, link } = new Function(`
  const intCfg = () => ({ mapsEnabled: false });
  // Like the CRM's own book: every call returns new records, so they cannot be compared as objects.
  const clientAddressBook = c => (c.addresses || []).map(a => ({ ...a }));
  const cleanAddressUnitValue = value => String(value || '').trim();
  ${["mapLink", "academyEsc", "addressContainsUnit", "clientAddressById", "clientAddressLine", "clientAddressLinkHtml", "clientAddressesHtml"].map(fn).join("\n")}
  return { block: clientAddressesHtml, link: clientAddressLinkHtml };
`)() as { block: (c: Client) => string; link: (address: string, label?: string) => string };
const MAPS = "https://www.google.com/maps/search/?api=1&amp;query=";

test("one address is one bold link to Google Maps, also when the maps switch is off", () => {
  const out = block({ address: "100 Test Street, Los Angeles, CA 90017" });
  assert.equal(out.split("<a ").length - 1, 1);
  assert.ok(out.includes(`href="${MAPS}${encodeURIComponent("100 Test Street, Los Angeles, CA 90017")}"`));
  assert.match(out, /target="_blank"/);
  assert.match(html, /\.client-address-value \{[^}]*font-weight: 800/);
  assert.match(html, /\.client-address-link \{[^}]*min-height: 48px/);
});

test("several addresses: the main one first, every other one is its own link", () => {
  const out = block({
    primaryAddressId: "b",
    addresses: [
      { id: "a", label: "Склад", address: "1 First St, Burbank, CA" },
      { id: "b", label: "Офис", address: "2 Second St, Pasadena, CA", unit: "Suite 5", isPrimary: true },
      { id: "c", label: "Дом", address: "3 Third St, Malibu, CA" },
    ],
  });
  assert.equal(out.split("<a ").length - 1, 3);
  assert.ok(out.indexOf("2 Second St, Pasadena, CA, Suite 5") < out.indexOf("Другие адреса: 2"));
  assert.ok(out.indexOf("1 First St") > out.indexOf("Другие адреса: 2"));
});

test("the card in «Клиенты» never lists the main address among the others", () => {
  const filter = /otherAddresses: (book\.filter\(.*?\))\.map\(/.exec(models)?.[1];
  assert.ok(filter);
  const others = new Function("book", "primary", `
    const cleanAddressUnitValue = value => String(value || '').trim();
    ${["addressContainsUnit", "clientAddressLine"].map(fn).join("\n")}
    return ${filter};`) as (book: Address[], primary: Address | null) => Address[];
  const main = { id: "a", address: "1 First St, Burbank, CA", unit: "Suite 5" };
  assert.equal(others([{ ...main }], { ...main }).length, 0);
  assert.deepEqual(others([{ ...main }, { id: "b", address: "2 Second St" }, { id: "c" }], { ...main }).map(a => a.id), ["b"]);
});

test("no address: a plain line without a link; an address is escaped", () => {
  assert.doesNotMatch(block({}), /<a /);
  assert.match(block({}), /Адрес не указан/);
  assert.doesNotMatch(link('1 "A" <b>St</b>'), /<b>St/);
});

test("every client card of the working CRM shows the address through this link", () => {
  assert.match(fn("renderClients"), /\$\{clientAddressesHtml\(c\)\}/);
  assert.match(fn("openClientContactProfile"), /\$\{clientAddressesHtml\(c\)\}/);
  assert.match(fn("openClientAddressOverlay"), /clientAddressLinkHtml\(clientAddressLine\(address\)\)/);
  assert.match(fn("renderProjectCommandHeader"), /clientAddressLinkHtml\(address\)/);
  assert.match(html, /clientAddressLinkHtml\(projectAddress, 'Адрес объекта'\)/);
});

test("the card in «Клиенты» puts the address above the phone, as a link", () => {
  assert.equal(clientMapHref(" 1 Main St "), "https://www.google.com/maps/search/?api=1&query=1%20Main%20St");
  assert.equal(clientMapHref(" "), "");
  assert.ok(page.indexOf("data-client-addresses") < page.indexOf("styles.contacts"));
  assert.match(models, /otherAddresses: book\.filter/);
  assert.match(css, /\.address \{[^}]*min-height: 48px/);
  assert.match(css, /\.addressValue \{[^}]*font-weight: 800/);
});
