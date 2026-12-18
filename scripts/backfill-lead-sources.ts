/**
 * Dry run by default: prints how many untagged leads the rules can tag.
 * Pass --write to tag them in the database this process is connected to.
 * Production runs the same step on every deploy, after the database backup (prisma/seed.ts).
 */
import { PrismaClient } from "@prisma/client";

import { backfillLeadSources } from "../src/features/leads/backfill-sources";

const write = process.argv.includes("--write");
const prisma = new PrismaClient();

async function main() {
  const result = await backfillLeadSources(prisma, { write });
  console.log(`${write ? "tagged" : "would tag"} ${result.tagged} of ${result.checked} untagged leads`, result.found);
}

main().finally(() => prisma.$disconnect());
