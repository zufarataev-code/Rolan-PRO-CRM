import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PROPOSAL_STATUSES } from "./api";
import { proposalSendMode } from "./send-outcome";
import { variantGroupWhere, VARIANT_CHOSEN_STATUSES } from "./variants";

// Owner, 2026-12-18: «по одному проекту… несколько коммерческих предложений… На весь дом и без фасадной части».
const main = "11111111-1111-4111-8111-111111111111";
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

test("the client sees only the КП he was sent, never a list of the project's other КП", () => {
  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  const pub = service.slice(service.indexOf("export async function getPublicProposal("), service.indexOf("\n}\n", service.indexOf("export async function getPublicProposal(")));
  assert.doesNotMatch(pub, /variants:/);
  const view = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.doesNotMatch(view, /proposal\.variants/);
});
