import assert from "node:assert/strict";
import test from "node:test";

import { directionKeyOf, taskKindOf, tasksVariantOf } from "./task-kind";

test("a call task is a call even when the title also names a film or a project", () => {
  assert.equal(taskKindOf({ title: "Связаться с новым лидом: плёнка на кухню", call: true }), "call");
  assert.equal(taskKindOf({ title: "Позвонить Amy: показать образцы" }), "call");
  assert.equal(taskKindOf({ title: "Follow up", source: "lead_callback" }), "call");
});

test("email, film order, measurement, installation and claim each get their own kind", () => {
  assert.equal(taskKindOf({ title: "Написать письмо клиенту с КП" }), "email");
  assert.equal(taskKindOf({ title: "Заказать плёнку под проект R-261201-12" }), "film");
  assert.equal(taskKindOf({ title: "Подтвердить замер на четверг" }), "measure");
  assert.equal(taskKindOf({ title: "Согласовать монтаж с бригадой" }), "install");
  assert.equal(taskKindOf({ title: "Разобрать рекламацию по царапине" }), "claim");
  assert.equal(taskKindOf({ title: "Проверить склад" }), "other");
});

test("direction aliases and the review switch", () => {
  assert.equal(directionKeyOf("solar_film"), "solar");
  assert.equal(directionKeyOf("smart"), "smart");
  assert.equal(directionKeyOf("unknown"), null);
  assert.equal(tasksVariantOf("A"), "a");
  assert.equal(tasksVariantOf("b"), "b");
  assert.equal(tasksVariantOf(""), "c");
  assert.equal(tasksVariantOf("z"), "c");
});
