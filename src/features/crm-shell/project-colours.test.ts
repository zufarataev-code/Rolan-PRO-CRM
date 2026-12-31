import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { DIRECTIONS, DIRECTION_ALIASES } from "../legacy-crm/entity-tokens";
import { MARKER_DIRECTION_COLORS } from "./project-colour-chips";

test("mixed projects retain each direction, while a particular work event uses its own recorded direction", () => {
  const source = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  const context = vm.createContext({CRM_SHELL_MARKER_DIRECTION_ALIASES: DIRECTION_ALIASES,
    serviceOffering: (id: string) => id === "offer" ? { direction: "solar" } : null,
    projectServiceGroups: () => [{kind:"electric"}, {kind:"film"}, {kind:"film"}],
    installWorkKind: (group: {kind:string}) => group.kind });
  vm.runInContext(source.slice(source.indexOf("function crmShellMarkerDirections("), source.indexOf("function crmShellCard(")), context);
  const project = { serviceType: "smart_film", offeringId: "offer", measurements:{rooms:[{windows:[{measureScope:"privacy_film"}]}]}, extraServices:[{serviceType:"protective_film",autoWindowRemoval:true}] };
  context.project = project;
  assert.deepEqual(Array.from(vm.runInContext("crmShellMarkerDirections(project)", context)), ["smart","solar","privacy"]);
  assert.deepEqual(Array.from(vm.runInContext("crmShellMarkerDirections(project,'privacy_film')", context)), ["privacy"]);
  assert.deepEqual(Array.from(vm.runInContext("crmShellMarkerDirections({serviceType:'unknown'})", context)), []);
  assert.deepEqual(Array.from(vm.runInContext("crmShellMarkerWorkKinds(project)", context)), ["electric","film"]);
  assert.match(source, /markerWorkKinds: ev.kind === "install" \? \(ev.service\?\.kind \? \[ev.service.kind\] : orderKinds\)/);
  assert.match(readFileSync("app/crm/calendar/page.tsx", "utf8"), /ColourChips directions=\{event\.markerDirections\}/);
  assert.match(readFileSync("src/features/crm-shell/project-card.tsx", "utf8"), /ColourChips directions=\{card\.markerDirections\} workKinds=\{card\.markerWorkKinds\}/);
});

// The new hues are local to Calendar and Kanban; the whole CRM's original direction tokens do not change.
test("marker palette is scoped and keeps the approved five colours", () => {
  assert.deepEqual(MARKER_DIRECTION_COLORS,{smart:"#A855F7",solar:"#F97316",protective:"#3B82F6",decorative:"#22C55E",privacy:"#94A3B8"});
  assert.deepEqual(Object.values(DIRECTIONS).map(t=>t.color),["#D97706","#1D4ED8","#6D28D9","#0F766E","#475569"]);
});
