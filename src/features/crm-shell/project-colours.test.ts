import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { DIRECTION_ALIASES } from "../legacy-crm/entity-tokens";

test("mixed projects retain each direction, while a particular work event uses its own recorded direction", () => {
  const source = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  const context = vm.createContext({rpDirectionKey: (key: string) => DIRECTION_ALIASES[key],
    serviceOffering: (id: string) => id === "offer" ? { direction: "solar" } : null,
    projectServiceGroups: () => [{kind:"electric"}, {kind:"film"}, {kind:"film"}],
    installWorkKind: (group: {kind:string}) => group.kind });
  vm.runInContext(source.slice(source.indexOf("function crmShellDirections("), source.indexOf("function crmShellCard(")), context);
  const project = { serviceType: "smart_film", offeringId: "offer", measurements:{rooms:[{windows:[{measureScope:"privacy_film"}]}]}, extraServices:[{serviceType:"protective_film",autoWindowRemoval:true}] };
  context.project = project;
  assert.deepEqual(Array.from(vm.runInContext("crmShellDirections(project)", context)), ["smart","solar","privacy"]);
  assert.deepEqual(Array.from(vm.runInContext("crmShellDirections(project,'privacy_film')", context)), ["privacy"]);
  assert.deepEqual(Array.from(vm.runInContext("crmShellDirections({serviceType:'unknown'})", context)), []);
  assert.deepEqual(Array.from(vm.runInContext("crmShellWorks(project)", context)), ["electric","film"]);
  assert.match(source, /if \(ev\.service\?\.kind\) return \[ev\.service\.kind\]/);
  assert.match(readFileSync("app/crm/calendar/page.tsx", "utf8"), /ColourChips directions=\{event\.directions\}/);
  assert.match(readFileSync("src/features/crm-shell/project-card.tsx", "utf8"), /ColourChips directions=\{card\.directions\} workKinds=\{card\.workKinds\}/);
});
