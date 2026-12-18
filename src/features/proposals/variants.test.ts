import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PROPOSAL_STATUSES } from "./api";
import { proposalSendMode } from "./send-outcome";
import { summarizeVariants, variantGroupWhere, VARIANT_CHOSEN_STATUSES } from "./variants";

// Owner, 2026-12-18: «по одному проекту… несколько коммерческих предложений… На весь дом и без фасадной части».
const main = "11111111-1111-4111-8111-111111111111";
const row = (id: string, label: string | null, total: number, minutes: number, status = "sent") => ({
  proposal_id: id,
  access_token: `tok-${id.slice(0, 4)}`,
  variant_label: label,
  status,
  selected_total_amount: total,
  created_at: new Date(Date.UTC(2026, 11, 18, 10, minutes)),
});

test("the client's list of options: main first, then options in the order they were made", () => {
  const rows = [
    row("33333333-3333-4333-8333-333333333333", "Without facade", 9000.456, 30),
    row("22222222-2222-4222-8222-222222222222", null, 12000, 20),
    row(main, null, 15000, 0),
  ];
  const list = summarizeVariants(rows, main, "22222222-2222-4222-8222-222222222222");
  assert.deepEqual(list.map((item) => item.label), ["Full scope", "Option 2", "Without facade"]);
  assert.deepEqual(list.map((item) => item.total), [15000, 12000, 9000.46]);
  assert.deepEqual(list.map((item) => item.current), [false, true, false]);
});

test("a group is the main КП plus every option pointing at it", () => {
  assert.deepEqual(variantGroupWhere(main), { OR: [{ variant_group: main }, { proposal_id: main }] });
});

test("an option the client did not pick is closed and cannot be sent again", () => {
  assert.equal(PROPOSAL_STATUSES.SUPERSEDED, "superseded");
  assert.ok(!VARIANT_CHOSEN_STATUSES.includes(PROPOSAL_STATUSES.SUPERSEDED), "a closed option is not a chosen one");
  assert.equal(proposalSendMode(PROPOSAL_STATUSES.SUPERSEDED), "locked");
});

test("approving or signing one option locks the group and closes the others in the same transaction", () => {
  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  const approve = service.slice(service.indexOf("export async function approveProposal("), service.indexOf("\nexport ", service.indexOf("export async function approveProposal(") + 10));
  assert.match(approve, /lockVariantGroup\(tx, proposalId\)/);
  assert.match(approve, /supersedeOtherVariants\(tx,/);
  assert.match(approve, /"variant_superseded"/);
  const sign = service.slice(service.indexOf("export async function signPublicAgreement("), service.indexOf("\nexport ", service.indexOf("export async function signPublicAgreement(") + 10));
  assert.match(sign, /lockVariantGroup\(tx,/);
  assert.match(sign, /supersedeOtherVariants\(tx,/);
  const variants = readFileSync("src/features/proposals/variants.ts", "utf8");
  assert.match(variants, /FOR UPDATE/, "two options cannot be approved at the same moment");
});

test("publishing an option ties it to the project's main КП and never moves the deal value", () => {
  const publish = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
  assert.match(publish, /variant_of_token/);
  assert.match(publish, /Сначала опубликуйте основное КП этого проекта\./);
  assert.match(publish, /Клиент уже выбрал один из вариантов КП/);
  const migration = readFileSync("prisma/migrations/20261218203000_proposal_variants/migration.sql", "utf8");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "?variant_group"? UUID/i);
  assert.doesNotMatch(migration, /DROP|ALTER COLUMN/i, "additive only");
});
