import assert from "node:assert/strict";
import test from "node:test";

import { isInternalNumber, isTeamCall, teamPhoneKeys } from "@/features/zadarma/team-phones-core";

const workspace = {
  users: [
    { id: "u1", name: "Owner", phone: "(805) 555-1212", zadarmaExtension: "" },
    { id: "u2", name: "Danil", phone: "+1 818 555 0100", zadarmaExtension: "100" },
    { id: "u3", name: "No phone" },
    null,
  ],
};

test("team phones come from the staff cards and the server's extra list, as ten digits", () => {
  const keys = teamPhoneKeys(workspace, { ZADARMA_TEAM_PHONES: "310-555-0177; 12" });
  assert.deepEqual([...keys].sort(), ["3105550177", "8055551212", "8185550100"]);
  assert.equal(teamPhoneKeys(null, {}).size, 0);
});

test("a call with a colleague or to an internal number is the team's; a client's call is not", () => {
  const keys = teamPhoneKeys(workspace, {});
  assert.equal(isTeamCall({ phone_number: "18055551212" }, keys), true);
  assert.equal(isTeamCall({ phone_number: "+18185550100" }, keys), true);
  assert.equal(isTeamCall({ phone_number: "101" }, keys), true);
  assert.equal(isTeamCall({ phone_number: "+13105550101" }, keys), false);
  assert.equal(isInternalNumber("100"), true);
  assert.equal(isInternalNumber("+1 424 325 0512"), false);
});
