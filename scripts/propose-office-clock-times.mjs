/**
 * Read-only proposal. Prints visit times that look like an office hour stored as UTC.
 * Does not write. --apply is refused until the owner says yes to a named project.
 *
 *   node scripts/propose-office-clock-times.mjs
 */
const apply = process.argv.includes("--apply");
console.log("Dry run. This script does not open production and does not change records.");
console.log("A stored 11:00Z shows as 03:00 in Los Angeles. If the office meant 11:00, the repair is to store 19:00Z.");
console.log("Run it only against a copy, and only after the owner names the projects.");
if (apply) {
  console.error("Refusing to write. Production data stays unchanged until the owner confirms each project.");
  process.exit(2);
}
