import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { SmartTechnicalPart } from "../../components/proposal-service-showcase";
import { SmartGeneralScheme } from "../../components/smart-general-scheme";
import { SmartPrintDeck } from "../../components/smart-proposal-story";
import { serializePublicProposal } from "./serializers";
import { smartRoomPlans } from "./service-showcase";
import { hasWallSwitch, smartOverview, smartSchemeParts, smartSpecsFor, type SmartOverview } from "./smart-overview";

// The components are compiled for Next.js (automatic JSX); the test runner needs React by name.
(globalThis as any).React = React;

// Owner, 2026-12-21: «клиент не может видеть замеры… в КП только квадратура, предложение и общая схема
// подключения на примере одного офиса… Пульт, настенный выключатель и блок питания в потолочном
// пространстве… какой вольтаж, как работает… И плюс голосовое управление».

type Smart = { control_mode: string; control: string } | undefined;

function win(room: string, name: string, width: number, height: number, quantity: number, smart: Smart) {
  return {
    room_name: room, window_id: `win-${name}`, window_name: `${name} ${width}x${height}`, width: Math.round(width * 25.4), height: Math.round(height * 25.4),
    width_in: width, height_in: height, quantity, sqft: Math.round((width * height * quantity) / 1.44) / 100, glass_type: "Tempered",
    window_type: "Fixed", panels: [], panel_layout: "single", facade_orientation: "South", access_method: "Ladder",
    ...(smart ? { smart: { ...smart, power_supply_model: "Rolan Control 300W" } } : {}),
  };
}

function proposal(options: { smart?: Smart; rooms?: [string, string]; overrides?: Record<string, unknown> } = {}) {
  const smart = "smart" in options ? options.smart : { control_mode: "group", control: "wifi" };
  const [one, two] = options.rooms ?? ["Office 101", "Conference room"];
  const base = { client_selected: true, measurement: null, film: null, service_type: null, dynamic_fields: {}, addons_snapshot: [] };
  return {
    proposal_id: "p1", proposal_code: "PRC-7", title: "Smart film, glass 47 × 101", status: "sent", hide_sizes: true, currency: "USD",
    subtotal_amount: 9000, selected_total_amount: 9000, client_message: "Glass 47x101 in is measured",
    client: { client_id: "c1", name: "Client", email: "c@example.com" },
    deal: { deal_id: "d1", title: "Office 47\" x 101\"" },
    proposal_items: [
      {
        ...base, proposal_item_id: "film", item_kind: "film", room_name: `${one}, ${two}`, title_en: "Smart Film — Smart Prime White",
        description_en: "5 openings · 178.4 sq ft", quantity: 178.4, unit_label: "sq ft", line_price: 7000,
        measurement_snapshot: { windows: [win(one, "A", 47, 101, 3, smart), win(one, "Door", 33, 97, 1, smart), win(two, "B", 59, 141, 1, smart)] },
        dynamic_fields: { materials: ["Smart Prime White"], windows_qty: 5 },
      },
      { ...base, proposal_item_id: "power", item_kind: "service", title_en: "Smart Film Power Supply", quantity: 1, unit_label: "item", line_price: 2000, measurement_snapshot: null },
    ],
    agreement: null,
    ...options.overrides,
  };
}

const overview = (over: Partial<SmartOverview> = {}): SmartOverview => ({ sqft: 178.4, rooms: 2, mode: "group", control: "wifi", wallSwitch: true, place: "office", ...over });

test("the client's data has the total sq ft and the scheme, and nothing about single glasses", () => {
  const view = serializePublicProposal(proposal());
  assert.deepEqual(view.smart_overview, { sqft: 178.4, rooms: 2, mode: "group", control: "wifi", wallSwitch: false, place: "office" });
  const json = JSON.stringify(view);
  for (const secret of [/47\s*[x×"]/, /101/, /\b33\b/, /\b97\b/, /\b59\b/, /\b141\b/, /1194|2565/, /win-/, /"window_name"/, /openings/i, /windows_qty/, /Ladder|South/, /300W/]) {
    // «Office 101» is the room's own name, not a size.
    assert.doesNotMatch(json.replaceAll("Office 101", "Office"), secret, `${secret} must not reach the client`);
  }
  for (const entry of proposal().proposal_items[0].measurement_snapshot!.windows) assert.ok(!json.includes(String(entry.sqft)), "one glass's sq ft stays in the CRM");
  assert.equal(view.items[0].measurement_snapshot.sqft, 178.4);
  assert.equal(view.items[0].measurement_snapshot.windows.length, 2, "one entry per room");
  assert.equal(smartRoomPlans(view.items).length, 0, "no detailed drawing before approval");
});

test("the scheme follows the measurement: zones, switch, place", () => {
  assert.equal(smartOverview(proposal({ smart: { control_mode: "multi", control: "wired" } }).proposal_items)!.mode, "multi");
  assert.equal(smartOverview(proposal({ smart: { control_mode: "multi", control: "wired" } }).proposal_items)!.control, "wired");
  assert.equal(smartOverview(proposal({ rooms: ["Bathroom", "Bedroom"] }).proposal_items)!.place, "room");
  // An old КП without smart data in the windows: the names of its lines decide.
  const old = proposal({ smart: undefined }).proposal_items;
  assert.equal(smartOverview(old)!.control, "wired");
  assert.equal(smartOverview([...old, { title_en: "Smart Film Multi-Zone Wi-Fi unit", client_selected: true }])!.mode, "multi");
  // A film the client has not chosen does not count; no sq ft, no scheme.
  assert.equal(smartOverview(old.map((item) => ({ ...item, client_selected: false }))), null);
  assert.equal(smartOverview([]), null);
});

test("after approval, or with the switch off, the detailed drawing replaces the general scheme", () => {
  for (const overrides of [{ status: "approved" }, { hide_sizes: false }]) {
    const view = serializePublicProposal(proposal({ overrides }));
    assert.equal(view.smart_overview, null);
    assert.equal(smartRoomPlans(view.items).length, 2);
    const html = renderToStaticMarkup(createElement(SmartTechnicalPart, { items: view.items, language: "en", overview: view.smart_overview }));
    assert.match(html, /pss-drawing/);
    assert.doesNotMatch(html, /data-smart-general-scheme/);
  }
});

test("another service with hidden sizes gets no smart scheme and keeps its window count", () => {
  const items = proposal().proposal_items.slice(0, 1).map((item) => ({ ...item, title_en: "Solar film — Prestige 70" }));
  const view = serializePublicProposal(proposal({ overrides: { proposal_items: items } }));
  assert.equal(view.smart_overview, null);
  assert.match(view.items[0].description_en, /5 openings/);
  assert.equal(view.items[0].measurement_snapshot.windows[0].quantity, 4);
});

test("the scheme names every part, the mains voltage and the voice, and no unconfirmed 48 V", () => {
  for (const control of ["wifi", "wired"] as const) {
    for (const mode of ["group", "multi"] as const) {
      const html = renderToStaticMarkup(createElement(SmartGeneralScheme, { overview: overview({ control, mode }), language: "en" }));
      for (const text of [/178\.4 sq ft/, /one office/, /Power supply/, /ceiling space/i, /110–120V/, /Remote control/, /[Ww]all switch/, /Voice control/, /Alexa/, /Power on: clear/, /after you approve/]) assert.match(html, text);
      assert.match(html, new RegExp(`data-scheme-mode="${mode}" data-scheme-control="${control}"`));
      assert.doesNotMatch(html, /48\s?V|[А-Яа-яЁё]/);
    }
  }
  assert.match(smartSchemeParts(overview({ mode: "multi" }))[1].text.en, /Each zone/);
  assert.match(smartSchemeParts(overview({ control: "wired" }))[4].text.en, /with a Wi-Fi switch/);
});

test("the page, the technical part and the PDF show the scheme", () => {
  const view = serializePublicProposal(proposal());
  const sheet = renderToStaticMarkup(createElement(SmartTechnicalPart, { items: view.items, language: "en", overview: view.smart_overview }));
  assert.match(sheet, /data-smart-general-scheme/);
  assert.doesNotMatch(sheet, /pss-drawing/);
  const deck = renderToStaticMarkup(createElement(SmartPrintDeck, {
    language: "en", items: view.items, lines: [], clientName: "Client", address: "", code: "PRC-7", preparedOn: "", validThrough: "",
    facts: [], total: "$9,000.00", filmColor: "white", signatureRequired: false, overview: view.smart_overview,
  }));
  assert.match(deck, /General wiring scheme/);
  assert.match(deck, /data-smart-general-scheme/);
  assert.doesNotMatch(deck, /spd-drawing/);
  const story = readFileSync("src/components/smart-proposal-story.tsx", "utf8");
  assert.match(story, /\{overview \? <SmartGeneralScheme overview=\{overview\} language=\{language\} \/> : null\}\s*<div className="sps-techcta">/);
  const page = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.match(page, /overview: isSmartStory \? proposal\.smart_overview/);
  assert.match(page, /<ProposalServiceShowcase[^>]*overview=\{proposal\.smart_overview\}/);
  assert.match(readFileSync("app/layout.tsx", "utf8"), /proposal-smart-scheme\.css/);
});

// Owner, 2026-12-21: the wall switch is a line of its own that the client pays for; a КП without it (only the
// remote that comes with the power supply) must not show him a switch, nor the voice that works through it.
const line = (over: Record<string, unknown>) => ({
  proposal_item_id: "extra", item_kind: "service", title_en: "Wall Switch", quantity: 1, unit_label: "piece", line_price: 120,
  client_selected: true, measurement: null, film: null, service_type: null, measurement_snapshot: null, dynamic_fields: {}, addons_snapshot: [], ...over,
});

function rendered(extra: any[]) {
  const base = proposal();
  const view = serializePublicProposal({ ...base, proposal_items: [...base.proposal_items, ...extra] });
  const scheme = renderToStaticMarkup(createElement(SmartGeneralScheme, { overview: view.smart_overview!, language: "en" }));
  const sheet = renderToStaticMarkup(createElement(SmartTechnicalPart, { items: view.items, language: "en", overview: view.smart_overview }));
  const deck = renderToStaticMarkup(createElement(SmartPrintDeck, {
    language: "en", items: view.items, lines: [], clientName: "Client", address: "", code: "PRC-7", preparedOn: "", validThrough: "",
    facts: [], total: "$9,000.00", filmColor: "white", signatureRequired: false, overview: view.smart_overview,
  }));
  return { view, scheme, sheet, deck };
}

test("a КП without the wall switch line draws neither the switch nor the voice, on the page and in the PDF", () => {
  for (const extra of [[], [line({ client_selected: false, is_optional: true })]]) {
    const { view, scheme, sheet, deck } = rendered(extra);
    assert.equal(view.smart_overview!.wallSwitch, false);
    assert.deepEqual(smartSchemeParts(view.smart_overview!).map((part) => part.key), ["power", "film", "remote"]);
    assert.doesNotMatch(scheme, /switch\b(?! off)|voice|alexa|private”|data-scheme-switch/i);
    assert.equal(scheme.match(/<li>/g)!.length, 3);
    assert.equal(scheme.match(/class="sgs-mark/g)!.length, 3);
    for (const html of [sheet, deck]) {
      assert.match(html, /data-smart-general-scheme/);
      assert.doesNotMatch(html, /data-scheme-switch|[Ww]all switch|Voice control|<dd>[^<]*Alexa/);
      assert.match(html, /<dt>Control<\/dt><dd>Remote<\/dd>/);
    }
  }
});

test("a КП with the wall switch line draws the switch and the voice everywhere", () => {
  const { view, scheme, sheet, deck } = rendered([line({})]);
  assert.equal(view.smart_overview!.wallSwitch, true);
  assert.deepEqual(smartSchemeParts(view.smart_overview!).map((part) => part.key), ["power", "film", "switch", "remote", "voice"]);
  for (const html of [scheme, sheet, deck]) {
    assert.match(html, /data-scheme-switch/);
    assert.match(html, /[Ww]all switch/);
    assert.match(html, /Voice control/);
  }
  assert.match(sheet, /<dt>Control<\/dt><dd>Remote, wall switch/);
});

test("the wall switch line is known by its role from the measurement or by its name", () => {
  for (const over of [
    { title_en: "Extra", dynamic_fields: { smart_role: "switch" } }, { title_en: "Wall Switch" }, { title_en: "Additional wall switch for the remote" },
    { title_en: "Wi-Fi Switch" }, { title_en: "Доп. выключатель на стену" }, { title_en: "Service", title_ru: "Настенный выключатель" },
  ]) assert.equal(hasWallSwitch([line(over)]), true, JSON.stringify(over));
  for (const title_en of ["Smart switchable film", "Smart Film Power Supply", "Electrical Installation", "Zone Connection", "Remote control"]) {
    assert.equal(hasWallSwitch([line({ title_en })]), false, title_en);
  }
  assert.equal(hasWallSwitch(null), false);
});

test("technical data next to the drawing names the wall switch and voice only with that line", () => {
  const control = (wallSwitch: boolean) => smartSpecsFor(wallSwitch).find((spec) => spec.label.en === "Control")!.value;
  assert.deepEqual(control(false), { en: "Remote", ru: "Пульт" });
  assert.match(control(true).en, /wall switch.*Alexa/);
});
