-- Owner, 2026-12-28: nobody is senior in a crew. The CRM no longer reads the old mark.
-- The stored values stay: users[].installerLevel, settings.seniorInstallerBonusPct and
-- settings.seniorInstallerBonusEnabled are left in the workspace. Nothing is deleted,
-- so a rollback still finds the same data.
SELECT 1;
