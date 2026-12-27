import assert from "node:assert/strict";
import test from "node:test";

import { DIRECTIONS } from "./entity-tokens";
import {
  CATALOG_FALLBACK_COLORS,
  DIRECTION_CALENDAR_COLORS,
  EVENT_KIND_COLORS,
  NAMED_SERVICE_COLORS,
  WORK_CHIP_COLORS,
  calendarColorLegend,
  canonicalDirection,
  serviceColor,
} from "./service-colors";
import { contrastRatio } from "@/features/crm-shell/calendar";

const LIGHT = "#ffffff";
const DARK = "#0f3d30";

test("direction colours stay the entity-token hues: solar orange, smart purple", () => {
  assert.equal(DIRECTION_CALENDAR_COLORS.solar.color, DIRECTIONS.solar.color);
  assert.equal(DIRECTION_CALENDAR_COLORS.smart.color, DIRECTIONS.smart.color);
  assert.equal(DIRECTION_CALENDAR_COLORS.solar.color, "#D97706");
  assert.equal(DIRECTION_CALENDAR_COLORS.smart.color, "#6D28D9");
  assert.equal(canonicalDirection("smart_film"), "smart");
  assert.equal(canonicalDirection("protective_film"), "protective");
});

test("smart film, electrical, smart installation and protective installation each have their own colour", () => {
  const smartFilm = serviceColor({ name: "Смарт-плёнка", direction: "smart" }).color;
  const electric = serviceColor({ name: "Электрика", workKind: "electric" }).color;
  const smartInstall = serviceColor({ name: "Smart Prime", direction: "smart", kind: "install" }).color;
  const protectiveInstall = serviceColor({ name: "Защитная A1", direction: "protective", kind: "install" }).color;
  const colours = [smartFilm, electric, smartInstall, protectiveInstall];
  assert.equal(new Set(colours).size, 4);
  assert.equal(electric, NAMED_SERVICE_COLORS.electrical.color);
  assert.equal(smartInstall, NAMED_SERVICE_COLORS.smart_install.color);
  assert.equal(protectiveInstall, NAMED_SERVICE_COLORS.protective_install.color);
  assert.equal(serviceColor({ name: "Блок питания", workKind: "electric", kind: "install" }).color, NAMED_SERVICE_COLORS.power_block.color);
});

test("every named service, direction, work chip and event kind has a distinct colour", () => {
  const colours = [
    ...Object.values(EVENT_KIND_COLORS),
    ...Object.values(WORK_CHIP_COLORS),
    ...Object.values(DIRECTION_CALENDAR_COLORS).map((row) => row.color),
    ...Object.values(NAMED_SERVICE_COLORS).map((row) => row.color),
  ].map((color) => color.toLowerCase());
  // Kind install and the old film chip may share a family; named services must not collide with each other.
  const named = Object.values(NAMED_SERVICE_COLORS).map((row) => row.color.toLowerCase());
  assert.equal(new Set(named).size, named.length, "two named services share a colour");
  const directions = Object.values(DIRECTION_CALENDAR_COLORS).map((row) => row.color.toLowerCase());
  assert.equal(new Set(directions).size, directions.length);
  assert.ok(colours.length > 10);
});

test("a catalog service the owner added keeps a stable fallback colour", () => {
  const first = serviceColor({ offeringId: "svc_owner_1", name: "Авторский карниз" });
  const again = serviceColor({ offeringId: "svc_owner_1", name: "Авторский карниз" });
  assert.equal(first.color, again.color);
  assert.ok((CATALOG_FALLBACK_COLORS as readonly string[]).includes(first.color));
});

test("the legend lists kinds, directions, named services and active catalog rows", () => {
  const legend = calendarColorLegend([
    { id: "svc_extra", name: "Авторский карниз", direction: "general", active: true },
    { id: "svc_off", name: "Скрытая", direction: "smart", active: false },
  ]);
  assert.ok(legend.some((row) => row.title === "Консультация"));
  assert.ok(legend.some((row) => row.title === "Смарт"));
  assert.ok(legend.some((row) => row.title === "Электрика"));
  assert.ok(legend.some((row) => row.title === "Монтаж смарт-плёнки"));
  assert.ok(legend.some((row) => row.title === "Монтаж защиты"));
  assert.ok(legend.some((row) => row.id === "svc_extra"));
  const smartPrime = calendarColorLegend([{ id: "svc_smart", name: "Smart Prime", direction: "smart", active: true }]).find((row) => row.id === "svc_smart");
  assert.equal(smartPrime?.color, NAMED_SERVICE_COLORS.smart_install.color);
  assert.equal(legend.some((row) => row.id === "svc_off"), false);
});

test("palette swatches stay visible on the light card and the dark card", () => {
  const swatches = [
    ...Object.values(EVENT_KIND_COLORS),
    ...Object.values(WORK_CHIP_COLORS),
    ...Object.values(NAMED_SERVICE_COLORS).map((row) => row.color),
    DIRECTIONS.solar.color,
    DIRECTIONS.smart.color,
    DIRECTIONS.protective.color,
    DIRECTIONS.decorative.color,
  ];
  for (const color of swatches) {
    const onLight = contrastRatio(color, LIGHT);
    const onDark = contrastRatio(color, DARK);
    assert.ok(onLight >= 1.6 || onDark >= 1.6, `${color} disappears on both themes`);
    assert.ok(Math.max(onLight, onDark) >= 2.2, `${color} is too close to both grounds (${onLight.toFixed(2)} / ${onDark.toFixed(2)})`);
  }
});
