import assert from "node:assert/strict";
import test from "node:test";

import { hiddenFromManagers, managerMailFilter } from "./manager-mail";

test("a manager does not get UPS's own letters; every other letter of info@ stays, one without a sender too", () => {
  assert.deepEqual(managerMailFilter(), {
    OR: [
      { sender_email: null },
      { NOT: { OR: [{ sender_email: { endsWith: "@ups.com", mode: "insensitive" } }, { sender_email: { endsWith: ".ups.com", mode: "insensitive" } }] } },
    ],
  });
});

test("one loaded letter follows the same rule as the list", () => {
  assert.equal(hiddenFromManagers("pkginfo@ups.com"), true);
  assert.equal(hiddenFromManagers(" Notice@Mail.UPS.com "), true);
  assert.equal(hiddenFromManagers("person@startups.com"), false);
  assert.equal(hiddenFromManagers("client@example.test"), false);
  assert.equal(hiddenFromManagers(null), false);
});
