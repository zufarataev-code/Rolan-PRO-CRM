-- Owner, 2026-12-28: «просто монтажники, все, никаких, я больше не буду никаких поблажек делать».
-- Nobody is senior in a crew. The mark lived on the person's card in the workspace (users[].installerLevel) and the
-- extra percent in its settings (switched off since 2026-12-23, so no counted pay changes here).
-- Only these three keys go. Data only, idempotent; the revision bump makes open browsers merge it.
UPDATE "legacy_workspaces" AS w
SET "payload" = (
      CASE WHEN jsonb_typeof(w."payload" -> 'users') = 'array' THEN jsonb_set(
        w."payload",
        '{users}',
        (
          SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(u.value) = 'object' THEN u.value - 'installerLevel' ELSE u.value END ORDER BY u.ordinality), '[]'::jsonb)
          FROM jsonb_array_elements(w."payload" -> 'users') WITH ORDINALITY AS u
        )
      ) ELSE w."payload" END
    ) #- '{settings,seniorInstallerBonusPct}' #- '{settings,seniorInstallerBonusEnabled}',
    "revision" = w."revision" + 1,
    "updated_at" = now()
WHERE (w."payload" -> 'settings') ?| array['seniorInstallerBonusPct', 'seniorInstallerBonusEnabled']
   OR jsonb_path_exists(w."payload", '$.users[*].installerLevel');
