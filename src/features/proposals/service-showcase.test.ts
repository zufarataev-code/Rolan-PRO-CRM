import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DIRECTION_SHOWCASES,
  SMART_SCHEMES,
  confirmedSmartSpecs,
  proposalDirections,
  proposalItemDirection,
  smartDrawingSvg,
  smartPassportLinks,
  smartRoomPlans,
  smartSchemeCode,
  smartSchemesFor,
} from "./service-showcase";

const film = (code: string, price: number, windows: any[] = [], extra: Record<string, unknown> = {}) => ({
  item_kind: "film",
  line_price: price,
  service_type: { service_code: code },
  measurement_snapshot: { windows },
  ...extra,
});

/** Строка «доп. выключатель на стену», как её публикует CRM из замера. */
const wallSwitchLine = { item_kind: "service", line_price: 120, title_en: "Wall Switch", client_selected: true, dynamic_fields: { smart_role: "switch" }, service_type: { service_code: "SMART_FILM" } };

test("direction comes from the service code, privacy shows as decorative", () => {
  assert.equal(proposalItemDirection(film("SMART_FILM", 1)), "smart");
  assert.equal(proposalItemDirection(film("SOLAR_FILM", 1)), "solar");
  assert.equal(proposalItemDirection(film("SAFETY_FILM", 1)), "safety");
  assert.equal(proposalItemDirection(film("DECORATIVE_FILM", 1)), "decorative");
  assert.equal(proposalItemDirection(film("PRIVACY_FILM", 1)), "decorative");
  assert.equal(proposalItemDirection({ service_type: { service_code: "REMOVAL" } }), null);
  assert.equal(proposalItemDirection({ film: { category_name_en: "Security film" } }), "safety");
});

test("directions are ordered by amount and ignore side work", () => {
  const items = [
    film("SOLAR_FILM", 900),
    film("SMART_FILM", 4000),
    { item_kind: "service", line_price: 300, service_type: { service_code: "REMOVAL" } },
  ];
  assert.deepEqual(proposalDirections(items), ["smart", "solar"]);
});

test("a non-film line defaulted to solar does not add a solar tab to a smart project", () => {
  const items = [
    film("SMART_FILM", 4000),
    { item_kind: "service", line_price: 150, service_type: { service_code: "SOLAR_FILM" } },
  ];
  assert.deepEqual(proposalDirections(items), ["smart"]);
});

test("every direction has photorealistic photos on disk and three steps", () => {
  for (const showcase of Object.values(DIRECTION_SHOWCASES)) {
    for (const photo of [showcase.photos.before, showcase.photos.after]) {
      assert.ok(photo.endsWith(".jpg"), photo);
      assert.ok(existsSync(path.join(process.cwd(), "public", photo)), photo);
    }
    assert.equal(showcase.facts.length, 3);
    assert.equal(showcase.steps.length, 3);
    for (const text of [showcase.title.lead, showcase.subtitle, ...showcase.steps.map((step) => step.text)]) {
      assert.ok(text.en.trim() && text.ru.trim());
    }
  }
});

test("unconfirmed smart specs never reach the client", () => {
  const shown = confirmedSmartSpecs().map((spec) => spec.label.en);
  assert.ok(shown.includes("Power in"));
  assert.ok(!shown.includes("Voltage to the film"));
  assert.ok(!shown.includes("Warranty"));
});

test("four fixed schemes A-D", () => {
  assert.equal(SMART_SCHEMES.length, 4);
  assert.equal(smartSchemeCode("group", "wired"), "A");
  assert.equal(smartSchemeCode("group", "wifi"), "B");
  assert.equal(smartSchemeCode("multi", "wired"), "C");
  assert.equal(smartSchemeCode("multi", "wifi"), "D");
});

test("room plan uses the snapshot scheme, sizes in inches and a sized power unit", () => {
  const items = [
    film("SMART_FILM", 5000, [
      { room_name: "Living room", window_name: "Left", width_in: 48, height_in: 96, quantity: 1, smart: { control_mode: "multi", control: "wifi", power_supply_model: null } },
      { room_name: "Living room", window_name: "Right", width: 1219.2, height: 2438.4, quantity: 1, smart: { control_mode: "multi", control: "wifi" } },
      { room_name: "Bath", window_name: "Door", window_type: "Door", width_in: 30, height_in: 80, quantity: 1, smart: { control_mode: "group", control: "wired" } },
    ]),
    wallSwitchLine,
  ];
  const plans = smartRoomPlans(items);
  assert.equal(plans.length, 2);
  const living = plans[0];
  assert.equal(living.code, "D");
  assert.equal(living.zones, 2);
  assert.equal(living.glasses.length, 2);
  assert.ok(Math.abs(living.glasses[1].widthIn - 48) < 0.01);
  assert.ok(Math.abs(living.sqft - 64) < 0.01);
  // 64 sq ft = 5.95 m² × 6 W = 35.7 W, +20% = 43 W → 50 W unit.
  assert.equal(living.requiredW, 43);
  assert.equal(living.unitW, 50);
  const bath = plans[1];
  assert.equal(bath.code, "A");
  assert.equal(bath.zones, 1);
  assert.equal(bath.glasses[0].door, true);
});

test("old proposals without smart data infer the scheme from line titles", () => {
  const items = [
    film("SMART_FILM", 3000, [{ room_name: "Office", window_name: "Glass", width_in: 40, height_in: 90, quantity: 2 }]),
    { item_kind: "equipment", line_price: 500, title_en: "Multi-Zone Power Supply 300W", service_type: { service_code: "SMART_FILM" } },
    { item_kind: "equipment", line_price: 200, title_en: "Lutron Wi-Fi switch", service_type: { service_code: "SMART_FILM" } },
  ];
  const [plan] = smartRoomPlans(items);
  assert.equal(plan.code, "D");
  assert.equal(plan.glasses.length, 2);
  assert.deepEqual(plan.glasses.map((glass) => glass.code), ["Z1", "Z2"]);
});

test("the detailed drawing has the wall switch and voice only when the КП has that line (Owner, 2026-12-21)", () => {
  const SWITCH = /switch(?!es together)|Wi-Fi|Lutron|Alexa|Google|voice|\bapp\b|>SW<|выключател|голос|приложен/i;
  for (const [mode, withoutCode] of [["group", "A"], ["multi", "C"]] as const) {
    for (const control of ["wifi", "wired"]) {
      const line = film("SMART_FILM", 5000, [{ room_name: "Office", window_name: "Glass", width_in: 48, height_in: 96, quantity: 2, smart: { control_mode: mode, control } }]);
      for (const language of ["en", "ru"] as const) {
        for (const items of [[line], [line, { ...wallSwitchLine, is_optional: true, client_selected: false }]]) {
          const [plan] = smartRoomPlans(items);
          assert.equal(plan.wallSwitch, false);
          assert.equal(plan.code, withoutCode);
          const svg = smartDrawingSvg(plan, { language });
          assert.ok(!SWITCH.test(svg.replace(/<style>.*?<\/style>/s, "")), `${mode} ${control} ${language}: ${svg.match(SWITCH)?.[0]}`);
          assert.ok(svg.includes(language === "ru" ? "Пульт" : "Remote control"));
        }
        const [plan] = smartRoomPlans([line, wallSwitchLine]);
        assert.equal(plan.wallSwitch, true);
        assert.equal(plan.code, smartSchemeCode(mode, control as "wifi" | "wired"));
        assert.match(smartDrawingSvg(plan, { language }), SWITCH);
      }
    }
  }
  assert.deepEqual(smartSchemesFor(false).map((scheme) => [scheme.code, scheme.switchName.en]), [["A", "Remote control"], ["C", "Remote control"]]);
  assert.equal(smartSchemesFor(true).length, 4);
});

test("drawing escapes text and uses the real logo file", () => {
  const [plan] = smartRoomPlans([
    film("SMART_FILM", 1, [{ room_name: "<script>x</script>", window_name: "A&B", width_in: 40, height_in: 80, quantity: 1 }]),
  ]);
  const svg = smartDrawingSvg(plan, { project: "O'Neil & Co", date: "Dec 12, 2026" });
  assert.ok(svg.startsWith("<svg"));
  assert.ok(!svg.includes("<script>"));
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.ok(svg.includes("A&amp;B"));
  assert.ok(svg.includes('href="/brand/rolan-pro-logo-dark.svg"'));
  assert.ok(existsSync(path.join(process.cwd(), "public/brand/rolan-pro-logo-dark.svg")));
  assert.ok(svg.includes("SCHEME A"));
});

test("passport link follows the film color and points outside the proposal", () => {
  const links = smartPassportLinks([film("SMART_FILM", 1, [], { title_en: "Smart PDLC film Gray" })]);
  assert.equal(links.color, "gray");
  assert.ok(links.main.endsWith("#gray"));
  assert.equal(links.others.length, 3);
});

test("a window of several panes is drawn and counted pane by pane", () => {
  const [plan] = smartRoomPlans([
    film("SMART_FILM", 1, [{ room_name: "Den", window_name: "Slider", width_in: 80, height_in: 80, quantity: 1, panels: [{ width_in: 30, height_in: 70 }, { width_in: 30, height_in: 70 }] }]),
  ]);
  assert.equal(plan.glasses.length, 2);
  assert.ok(Math.abs(plan.sqft - (2 * 30 * 70) / 144) < 0.01);
});

test("a room above the biggest unit asks for engineering instead of an undersized unit", () => {
  const [plan] = smartRoomPlans([
    film("SMART_FILM", 1, [{ room_name: "Hall", window_name: "Glass", width_in: 48, height_in: 96, quantity: 60 }]),
  ]);
  assert.ok(plan.requiredW > 1000);
  assert.equal(plan.unitW, null);
  assert.equal(plan.engineeringRequired, true);
  assert.ok(smartDrawingSvg(plan).includes("engineering required"));
});

test("a room with many glasses keeps positive sizes on the drawing", () => {
  const [plan] = smartRoomPlans([
    film("SMART_FILM", 1, [{ room_name: "Office", window_name: "Glass", width_in: 36, height_in: 84, quantity: 30 }]),
  ]);
  const svg = smartDrawingSvg(plan);
  assert.ok(!/width="-|height="-/.test(svg));
  assert.ok(svg.includes("22 more glass"));
});

test("passport colour reads the film model from the description or film relation", () => {
  const byDescription = smartPassportLinks([film("SMART_FILM", 1, [], { title_en: "Living room smart film", description_en: "Rolan PRO PDLC Black" })]);
  assert.equal(byDescription.color, "black");
  const byFilm = smartPassportLinks([film("SMART_FILM", 1, [], { title_en: "Office", film: { model_name_en: "PDLC Gray" } })]);
  assert.equal(byFilm.color, "gray");
});

test("the client КП opens with the new cover, real logo and a pulsing main button (Owner, 2026-12-13)", async () => {
  const { readFileSync } = await import("node:fs");
  const view = readFileSync(path.join(process.cwd(), "src/components/client-proposal-view.tsx"), "utf8");
  const cover = readFileSync(path.join(process.cwd(), "src/components/proposal-service-showcase.tsx"), "utf8");
  const css = readFileSync(path.join(process.cwd(), "app/proposal-services.css"), "utf8");
  assert.ok(view.includes("<ProposalCover"), "the КП page renders the new cover");
  assert.ok(!view.includes('className="client-proposal-hero"'), "the old blue sky header is gone");
  assert.ok(!view.includes("Window film proposal prepared for"), "the old header wording is gone");
  assert.ok(cover.includes('src="/brand/rolan-pro-logo-dark.svg"'), "the cover uses the real logo");
  assert.ok(view.includes('id="proposal-approve"') && view.includes("rp-cta-pulse"), "the main button points to approval and pulses");
  assert.ok(css.includes("@keyframes rp-cta-pulse") && css.includes("prefers-reduced-motion"), "pulse respects reduced motion");
});
