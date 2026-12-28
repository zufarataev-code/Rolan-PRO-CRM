import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_VIEW_ROLES } from "@/features/legacy-crm/api";
import { prepareStaffPhoto, StaffPhotoError } from "@/features/team/staff-photo";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";

/** Converts an employee photo, including iPhone HEIC, into the small portrait stored on the card. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Войдите, чтобы загрузить фото.");
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("photo");
  if (!(file instanceof File)) {
    return apiError(400, "invalid_input", "Выберите фотографию.");
  }

  try {
    const photo = await prepareStaffPhoto(Buffer.from(await file.arrayBuffer()));
    return apiSuccess({ photo });
  } catch (error) {
    const message = error instanceof StaffPhotoError ? error.message : "Не удалось загрузить фотографию.";
    return apiError(400, "invalid_photo", message);
  }
}
