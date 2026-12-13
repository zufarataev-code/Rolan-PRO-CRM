#!/usr/bin/env bash
# Run against the same local, marked E2E database/server as npm run test:e2e.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
crm_root=$PWD
consent_head=$(git rev-parse HEAD)
holiday_head=3f070a2b4166e5a8bf16f9fb26f14ed78589e6cf
if ! git cat-file -e "$holiday_head^{commit}" 2>/dev/null; then
  echo "Fetch PR #695's pinned commit $holiday_head before running this test." >&2
  exit 1
fi

# merge-tree never updates the checkout or a branch. A documentation conflict is
# immaterial to the fixture. Any conflict in executable code must stop the test.
merge_status=0
merge_output=$(git merge-tree --write-tree --name-only --no-messages "$consent_head" "$holiday_head") || merge_status=$?
tree=$(head -n 1 <<<"$merge_output")
conflicts=$(tail -n +2 <<<"$merge_output" | sed '/^$/d')
if [[ $merge_status != 0 && ( $merge_status != 1 || "$conflicts" != "PROJECT_STATE.md" ) ]]; then
  echo "Cannot run the automatic combination. git merge-tree reported:" >&2
  echo "$merge_output" >&2
  exit 1
fi

fixture=$(mktemp -d "${TMPDIR:-/tmp}/meta-holiday-compatibility.XXXXXXXX")
trap 'rm -rf -- "$fixture"' EXIT
git archive "$tree" src app e2e tsconfig.json package.json | tar -xf - -C "$fixture"
ln -s "$crm_root/node_modules" "$fixture/node_modules"
cd "$fixture"
printf 'Consent head: %s\nHoliday head: %s\nCombined tree: %s\nFirst-touch blob: %s\n' \
  "$consent_head" "$holiday_head" "$tree" "$(git -C "$crm_root" rev-parse "$tree:src/features/sales/lead-first-touch.ts")"
ROLAN_TEST_COMBINED_HOLIDAY=1 node --import tsx --test e2e/meta-service-sms.e2e.ts
