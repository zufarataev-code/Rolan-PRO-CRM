import { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/http/api-response";
import { requireRequestSession } from "@/lib/auth/server";
import { activeRoleCookie, destinationForActiveRole, heldRoleCodes } from "@/lib/auth/active-role";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

export async function POST(request: NextRequest) {
  const result = await requireRequestSession(request);
  if (!result.ok) return apiError(401, "unauthorized", "Authentication is required.");
  if (result.session.preview) return apiError(403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");

  const body = (await request.json().catch(() => null)) as { role?: string } | null;
  const role = String(body?.role || "").trim();
  const held = heldRoleCodes("heldRoles" in result.session ? result.session.heldRoles : result.session.roles);
  if (!role || !held.includes(role)) {
    return apiError(403, "role_not_held", "Эта роль этому человеку не назначена.");
  }

  await prisma.user.update({
    where: { user_id: result.session.user.user_id },
    data: { last_active_role: role },
  });

  const response = apiSuccess({ role, destination: destinationForActiveRole(role) });
  response.cookies.set({
    ...activeRoleCookie(role),
    secure: getEnv().nodeEnv === "production",
    maxAge: getEnv().sessionTtlHours * 60 * 60,
  });
  return response;
}
