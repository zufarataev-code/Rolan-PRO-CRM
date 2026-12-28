import assert from "node:assert/strict";
import test from "node:test";

import { contractorMatches, contractorTradeCounts, normalizeContractorInput, parseContractorList, type ContractorRow } from "./model";

test("a contractor needs a name or a company; unknown trades fall back to «Другое»", () => {
  assert.equal(normalizeContractorInput({ phone: "818" }).ok, false);
  const checked = normalizeContractorInput({ name: "  Иван  ", trades: ["painter", "nope", "painter"], verified: "yes" });
  assert.ok(checked.ok);
  if (!checked.ok) return;
  assert.equal(checked.value.name, "Иван");
  assert.deepEqual(checked.value.trades, ["painter"]);
  assert.equal(checked.value.verified, false);
  assert.equal(checked.value.active, true);
  const archived = normalizeContractorInput({ name: "Иван", active: false });
  assert.ok(archived.ok && archived.value.active === false);
  const other = normalizeContractorInput({ company: "ABC LLC" });
  assert.ok(other.ok && other.value.trades[0] === "other");
  assert.equal(normalizeContractorInput({ name: "A", email: "bad" }).ok, false);
});

test("a pasted list becomes unchecked contractors with phone, trades and area", () => {
  const rows = parseContractorList(
    [
      "Vladimir Handyman LA; гипсокартон, покраска; +1 (747) 000-0000; Северный Голливуд; бригада из 2 человек",
      "Пётр | электрик | (818) 000-0001",
      "",
      "; ;",
      "Сантехник Олег; https://example.com/post/1",
      "Иван; маляр; (818) 000-0003; Encino",
    ].join("\n"),
  );
  assert.equal(rows.length, 4);
  assert.equal(rows[0].name, "Vladimir Handyman LA");
  assert.deepEqual(rows[0].trades, ["painter", "drywall"]);
  assert.equal(rows[0].phone, "+1 (747) 000-0000");
  assert.equal(rows[0].area, "Северный Голливуд");
  assert.equal(rows[0].notes, "бригада из 2 человек");
  assert.equal(rows[0].verified, false);
  assert.deepEqual(rows[1].trades, ["electrician"]);
  assert.equal(rows[1].phone, "(818) 000-0001");
  assert.deepEqual(rows[2].trades, ["plumber"]);
  assert.equal(rows[2].source, "https://example.com/post/1");
  assert.equal(rows[2].area, "");
  assert.equal(rows[3].area, "Encino");
  assert.equal(rows[3].notes, "");
});

const row = (patch: Partial<ContractorRow>): ContractorRow => ({
  id: "1", name: "", company: "", trades: ["other"], phone: "", email: "", area: "", source: "", notes: "", verified: false, active: true, lastRate: null, createdAt: "", updatedAt: "", ...patch,
});

test("search finds by phone digits, name and trade; the trade filter narrows", () => {
  const painter = row({ name: "Руслан", trades: ["painter"], phone: "(818) 000-0002", area: "Encino" });
  assert.ok(contractorMatches(painter, "000-0002", "all"));
  assert.ok(contractorMatches(painter, "руслан", "all"));
  assert.ok(contractorMatches(painter, "маляр", "all"));
  assert.ok(contractorMatches(painter, "encino", "painter"));
  assert.equal(contractorMatches(painter, "", "electrician"), false);
  const counts = contractorTradeCounts([painter, row({ trades: ["painter", "drywall"] })]);
  assert.deepEqual(counts.map((item) => [item.code, item.count]), [["painter", 2], ["drywall", 1]]);
});
