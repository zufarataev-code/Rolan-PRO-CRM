import assert from "node:assert/strict";
import test from "node:test";

import { leadSourceRows, losAngelesMidnight } from "./lead-sources";

test("leads are counted by source, and only the ones that ordered are «Купили»", () => {
  const link = (ordered: boolean, sum: number) => ({ projectId: "p", number: "1", archived: false, stage: "install", ordered, sum, paid: 0 });
  const rows = leadSourceRows(
    [
      { id: "a", code: "website", detail: null },
      { id: "b", code: "website", detail: null },
      { id: "c", code: "no-such-source", detail: null },
    ],
    { a: link(true, 1200.5), b: link(false, 900) },
  );
  assert.equal(rows[0].leads, 2);
  assert.equal(rows[0].bought, 1);
  assert.equal(rows[0].sum, 1200.5);
  assert.equal(rows.reduce((sum, row) => sum + row.leads, 0), 3);
});

test("a day begins at midnight in Los Angeles in winter and in summer", () => {
  assert.equal(losAngelesMidnight("2026-12-21").toISOString(), "2026-12-21T08:00:00.000Z");
  assert.equal(losAngelesMidnight("2026-07-06").toISOString(), "2026-07-06T07:00:00.000Z");
});
