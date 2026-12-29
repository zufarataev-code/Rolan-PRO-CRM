import assert from "node:assert/strict";
import test from "node:test";

import { managerMailFilter } from "./manager-mail";

test("a manager does not get UPS's own letters; every other letter of info@ stays, one without a sender too", () => {
  assert.deepEqual(managerMailFilter(), {
    OR: [
      { sender_email: null },
      { NOT: { OR: [{ sender_email: { endsWith: "@ups.com", mode: "insensitive" } }, { sender_email: { endsWith: ".ups.com", mode: "insensitive" } }] } },
    ],
  });
});
