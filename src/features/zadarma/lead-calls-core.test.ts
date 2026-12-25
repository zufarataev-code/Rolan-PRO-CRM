import assert from "node:assert/strict";
import test from "node:test";

import { buildLeadCallHistory, callResultLabel, chooseLeadCallMode, dialReason, DIAL_REASON, extensionForUser, extensionNames, phoneKey, usPhoneDigits } from "@/features/zadarma/lead-calls-core";

const payload = {
  users: [
    { id: "u_o1", name: "Zufar", zadarmaExtension: "" },
    { id: "u_m1", name: "Danil", zadarmaExtension: "100" },
    { id: "u_m2", name: "Karina", zadarmaExtension: "101" },
  ],
};

test("one phone in any spelling is one key", () => {
  assert.equal(phoneKey("+1 (805) 555-0100"), "8055550100");
  assert.equal(phoneKey("18055550100"), "8055550100");
  assert.equal(phoneKey("805.555.0100"), "8055550100");
  assert.equal(phoneKey(""), "");
});

test("the manager dials from the internal number the owner pinned", () => {
  assert.equal(extensionForUser(payload, ["u_m1"]), "100");
  assert.equal(extensionForUser(payload, ["x", "u_m2"]), "101");
  assert.equal(extensionForUser(payload, ["u_o1"]), "");
  assert.equal(extensionForUser(null, ["u_m1"]), "");
  assert.deepEqual([...extensionNames(payload)], [["100", "Danil"], ["101", "Karina"]]);
});

test("Zadarma rings only with keys, a pinned number and a US phone", () => {
  assert.equal(chooseLeadCallMode({ zadarmaReady: true, extension: "100", phone: "(805) 555-0100" }), "callback");
  assert.equal(chooseLeadCallMode({ zadarmaReady: false, extension: "100", phone: "(805) 555-0100" }), "dial");
  assert.equal(chooseLeadCallMode({ zadarmaReady: true, extension: "", phone: "(805) 555-0100" }), "dial");
  assert.equal(chooseLeadCallMode({ zadarmaReady: true, extension: "100", phone: "555-0100" }), "dial");
  // A foreign number or one with an extension is never cut down to ten digits and called as American.
  assert.equal(chooseLeadCallMode({ zadarmaReady: true, extension: "100", phone: "+44 20 7946 0958" }), "dial");
  assert.equal(chooseLeadCallMode({ zadarmaReady: true, extension: "100", phone: "(805) 555-0100 ext 12" }), "dial");
  assert.equal(chooseLeadCallMode({ zadarmaReady: true, extension: "100", phone: "+1 805 555 0100" }), "callback");
  assert.equal(usPhoneDigits("1 (805) 555-0100"), "8055550100");
  assert.equal(usPhoneDigits("+44 20 7946 0958"), "");
  assert.equal(dialReason({ zadarmaReady: false, extension: "100", phone: "" }), DIAL_REASON.no_keys);
  assert.equal(dialReason({ zadarmaReady: true, extension: "", phone: "" }), DIAL_REASON.no_extension);
});

test("a call reads as a human result", () => {
  assert.equal(callResultLabel({ disposition: "answered", duration_seconds: 192, direction: "outgoing" }), "Разговор 3:12");
  assert.equal(callResultLabel({ disposition: "no answer", duration_seconds: 0, direction: "outgoing" }), "Не ответил");
  assert.equal(callResultLabel({ disposition: "no answer", duration_seconds: 0, direction: "incoming" }), "Пропущенный");
  assert.equal(callResultLabel({ disposition: "busy", duration_seconds: 0, direction: "outgoing" }), "Занято");
  assert.equal(callResultLabel({ disposition: null, duration_seconds: 0, direction: "outgoing" }), "Идёт звонок");
});

test("history: Zadarma calls with the employee's name, phone taps, newest first", () => {
  const rows = buildLeadCallHistory(
    [{ pbx_call_id: "p1", direction: "outgoing", phone_number: "+18055550100", internal_number: "100", disposition: "answered", duration_seconds: 65, is_recorded: true, started_at: "2026-12-18T17:00:00.000Z" }],
    [
      { at: "2026-12-18T18:00:00.000Z", actor: "Misha", mode: "dial" },
      { at: "2026-12-18T16:59:58.000Z", actor: "Danil", mode: "callback" },
    ],
    extensionNames(payload),
  );
  assert.deepEqual(rows.map((row) => [row.who, row.result, row.source]), [
    ["Misha", "Набор с телефона", "phone"],
    ["Danil", "Разговор 1:05", "zadarma"],
  ]);
  assert.equal(rows[1].recorded, true);
  const unmarked = buildLeadCallHistory(
    [{ pbx_call_id: "p2", direction: "outgoing", phone_number: "+18055550100", internal_number: "100", disposition: "answered", duration_seconds: 40, is_recorded: false, recording_id: "rec-2", started_at: "2026-12-18T17:10:00.000Z" }],
    [],
    extensionNames(payload),
  );
  assert.equal(unmarked[0].recorded, true);
});
