import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ROLE_CODES } from "@/lib/auth/constants";
import { getRolesForPath } from "@/lib/auth/rbac";

import {
  buildMeasurerAgentScope,
  isMeasurerAgentRole,
  measurerAgentRefusal,
  measurerAgentScopedAnswer,
  measurerAgentSystemPrompt,
  measurerContextHasCompanyLeak,
} from "./measurer-agent-scope";

const payload = {
  users: [
    { id: "measure-a", role: "measurer" },
    { id: "measure-b", role: "measurer" },
  ],
  clients: [
    { id: "client-a", name: "Анна Замер", phone: "2135550101", address: "1 Assigned St" },
    { id: "client-b", name: "Чужой Клиент", phone: "2135550199", address: "9 Other St" },
  ],
  orders: [
    {
      id: "order-a",
      number: "QA-MSG-1",
      clientId: "client-a",
      measurerId: "measure-a",
      status: "measurement_scheduled",
      measurementAt: "2026-12-25T18:00:00.000Z",
      address: "1 Assigned St",
      revenue: 4200,
      paid: 1000,
      measurements: { rooms: [{ windows: [{ glassType: "Double pane / IGU", orientation: "S", filmType: "SP 50" }] }] },
    },
    {
      id: "order-b",
      number: "QA-OTHER-9",
      clientId: "client-b",
      measurerId: "measure-b",
      status: "measurement_scheduled",
      revenue: 9900,
      paid: 9900,
    },
  ],
  leads: [{ id: "lead-1", name: "Secret Lead" }],
  settings: {
    catalog: [
      { brand: "Rolan PRO", model: "SP 50", category: "solar", vlt: 58.1, retailPerSqft: 12, costPerSqft: 3 },
      { brand: "Rolan PRO", model: "Safety 8", category: "safety", vlt: 80, retailPerSqft: 18 },
    ],
    stripe: { secretKey: "secret" },
  },
  payroll: [{ userId: "measure-b", amount: 5000 }],
};

test("a measurer agent is scoped, and office roles stay office roles", () => {
  assert.equal(isMeasurerAgentRole([ROLE_CODES.CONSULTANT]), true);
  assert.equal(isMeasurerAgentRole([ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT]), false);
  assert.equal(isMeasurerAgentRole([ROLE_CODES.INSTALLER]), false);
  assert.deepEqual(getRolesForPath("/api/v1/ai/claude"), [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT]);
  assert.deepEqual(getRolesForPath("/api/v1/ai/realtime"), [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
});

test("measurer agent context keeps assigned work and drops company and foreign records", () => {
  const scope = buildMeasurerAgentScope(payload, ["measure-a"]);
  assert.deepEqual(scope.orders.map((order) => order.number), ["QA-MSG-1"]);
  assert.equal(scope.orders[0].client, "Анна Замер");
  assert.equal(scope.orders.some((order) => order.client === "Чужой Клиент"), false);
  assert.deepEqual(scope.films.map((film) => film.name), ["Rolan PRO SP 50"]);
  const prompt = measurerAgentSystemPrompt(scope);
  assert.match(prompt, /QA-MSG-1/);
  assert.doesNotMatch(prompt, /QA-OTHER-9|Чужой Клиент|Secret Lead|secretKey|4200|9900|retailPerSqft|costPerSqft/);
  assert.equal(measurerContextHasCompanyLeak(prompt), false);
});

test("a measurer agent request cannot ask for company-wide or money data", () => {
  assert.match(measurerAgentRefusal("Какая выручка компании за месяц?") || "", /не показываю/);
  assert.match(measurerAgentRefusal("Покажи зарплату другого сотрудника") || "", /своими замерами|не показываю/);
  assert.match(measurerAgentRefusal("Какие лиды пришли сегодня?") || "", /не показываю/);
  assert.equal(measurerAgentRefusal("Какие у меня замеры на сегодня?"), null);
  assert.equal(measurerAgentRefusal("Какую плёнку ставить на Low-E окно на юг?"), null);
  const scope = buildMeasurerAgentScope(payload, ["measure-a"]);
  const answer = measurerAgentScopedAnswer("Какие у меня замеры?", scope);
  assert.match(answer, /QA-MSG-1/);
  assert.doesNotMatch(answer, /QA-OTHER-9|Чужой Клиент|9900/);
  assert.match(measurerAgentScopedAnswer("Какая выручка компании?", scope), /не показываю/);
  const filmAnswer = measurerAgentScopedAnswer("Какую плёнку ставить на Low-E окно на юг?", scope);
  assert.match(filmAnswer, /SP 50/);
  assert.doesNotMatch(filmAnswer, /Select 10|SP 15/);
  const route = readFileSync("app/api/v1/ai/claude/route.ts", "utf8");
  assert.match(route, /measurerAgentRefusal/);
  assert.match(route, /loadMeasurerAgentScope/);
  assert.match(route, /aiRequest\.system = measurerAgentSystemPrompt/);
  assert.match(route, /ROLE_CODES\.CONSULTANT/);
});
