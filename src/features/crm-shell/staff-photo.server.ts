import { prisma } from "@/lib/db";
import { currentStaffPhoto } from "./staff-photo";

/** Project just one signed-in employee's photo out of the existing Team store. */
export async function readStaffPhoto(legacyIds: string[], email: string) {
  if (!legacyIds.length || !email) return null;
  const [row] = await prisma.$queryRaw<Array<{ photo: string }>>`
    SELECT card.value->>'photo' AS photo
    FROM legacy_workspaces workspace,
    LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(workspace.payload->'users') = 'array'
        THEN workspace.payload->'users' ELSE '[]'::jsonb END
    ) AS card(value)
    WHERE workspace.workspace_id = 'primary'
      AND card.value->>'id' = ANY(${legacyIds}::text[])
      AND lower(trim(card.value->>'email')) = lower(trim(${email}))
      AND char_length(card.value->>'photo') <= 160000
    ORDER BY array_position(${legacyIds}::text[], card.value->>'id')
    LIMIT 1`;
  return currentStaffPhoto(row?.photo);
}
