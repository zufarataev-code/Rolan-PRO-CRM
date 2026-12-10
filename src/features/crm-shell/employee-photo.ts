import "server-only";
import { prisma } from "@/lib/db";

/** Current employee only. Match the account email as well as the card ID so
 * a historical duplicate legacy ID cannot pick a different account's photo. */
export async function ownEmployeePhoto(email: string, ids: readonly string[]): Promise<string | null> {
  if (!email || !ids.length) return null;
  const [row] = await prisma.$queryRaw<Array<{ photo: string | null }>>`
    SELECT card ->> 'photo' AS photo
    FROM legacy_workspaces w
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(w.payload -> 'users') = 'array' THEN w.payload -> 'users' ELSE '[]'::jsonb END
    ) AS entry(card)
    WHERE w.workspace_id = 'primary'
      AND card ->> 'id' = ANY(${ids as string[]}::text[])
      AND lower(card ->> 'email') = lower(${email})
      AND card ->> 'active' IS DISTINCT FROM 'false'
      AND length(card ->> 'photo') <= 150000
    ORDER BY card ->> 'id'
    LIMIT 1
  `;
  const value = row?.photo;
  return value && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : null;
}
