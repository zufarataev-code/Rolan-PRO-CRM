import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { createFieldWorkspace } from "./field-workspace";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

// The part of the start-up migration that used to rename the built-in cards.
function teamMigration() {
  const from = html.indexOf("// ---- REAL TEAM AUTO-RENAME");
  const to = html.indexOf("// ---- ORDER fields migration ----");
  assert.ok(from > 0 && to > from);
  return html.slice(from, to);
}

function run(db: Record<string, unknown>, cloud: boolean) {
  vm.runInNewContext(teamMigration(), { db, ROLANPRO_CLOUD: cloud, CORE_LOGIN_ACCESS: {} });
  return db as { users: Array<{ id: string; name: string; payConfig?: unknown }>; orders: Array<{ timeline: Array<{ note: string }> }>; archivedOrders: Array<{ timeline: Array<{ note: string }> }> };
}

// Owner, 2026-12-11: «и отовсюду слово Алан — он везде меня преследует, его нет давно уже».
test("a field cabinet keeps the names the server gave: no card is renamed to a former employee", () => {
  const payload = {
    users: [
      { id: "u_m1", role: "manager", name: "Danil", active: true },
      { id: "u_z1", role: "measurer", name: "Zufar Ataev", active: true },
      { id: "u_i1", role: "installer", name: "Zufar Ataev", active: true },
    ],
    orders: [{ id: "o1", managerId: "u_m1", measurerId: "u_z1", installerIds: ["u_i1"], timeline: [] }],
    clients: [],
    _realTeamApplied: true,
    _teamCompensationModel20260916: true,
  };
  const field = createFieldWorkspace(payload, ["CONSULTANT"], ["u_z1"]) as Record<string, unknown>;
  assert.equal(field._realTeamApplied, undefined, "the field workspace carries no one-shot flags — the page must not depend on them");

  const after = run(field, true);
  assert.ok(after.users.some((user) => user.id === "u_z1" && user.name === "Zufar Ataev"));
  for (const user of after.users) {
    assert.notEqual(user.name, "Алан");
    assert.notEqual(user.name, "Зуфар");
    assert.notEqual(user.name, "Данилла");
    assert.equal(user.payConfig, undefined, "and no pay scheme is invented in the cabinet");
  }
});

test("history notes written under the former surveyor's name show who did the step", () => {
  const db = run({
    users: [{ id: "u_z1", role: "measurer", name: "Zufar Ataev" }],
    orders: [{ timeline: [
      { by: "u_z1", note: "Алан принял замер и приступил к подготовке" },
      { by: "u_z1", note: "Замерщик на объекте: Алан" },
      { by: "u_m1", note: "Баланс проверен, Аланья — город" },
    ] }],
    archivedOrders: [{ timeline: [{ by: "u_gone", note: "Замерщик выехал к клиенту: Алан" }] }],
  }, true);
  assert.deepEqual(db.orders[0].timeline.map((row) => row.note), [
    "Zufar Ataev принял замер и приступил к подготовке",
    "Замерщик на объекте: Zufar Ataev",
    "Баланс проверен, Аланья — город",
  ]);
  assert.equal(db.archivedOrders[0].timeline[0].note, "Замерщик выехал к клиенту: Замерщик");
});

test("the name is not in the working CRM's code", () => {
  for (const file of ["private/legacy/rolanpro-crm-cloud.html", "private/legacy/production-stages.js"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /(^|[^А-Яа-яЁё])Алан(?![а-яё])/m, file);
  }
});
