import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";

import { directCrmWorkspaceEnabled, workingUiAddress } from "@/features/legacy-crm/working-ui-address";
import { ROLE_CODES } from "@/lib/auth/constants";
import { PREVIEW_COOKIE } from "@/lib/auth/preview-edge";
import { getRequestSession } from "@/lib/auth/server";

/**
 * Open the existing working project card as a document on the current origin,
 * not as a duplicate inside a second shell. The preview and rollback paths
 * continue to render the existing CRM layout.
 */
export default async function CrmProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  if (!directCrmWorkspaceEnabled()) return null;
  const { projectId } = await params;
  const address = workingUiAddress(`/crm/projects/${projectId}`);
  if (!address) return null;

  const cookieList = await cookies();
  if (cookieList.has(PREVIEW_COOKIE)) return null;
  const headerList = await headers();
  const request = new NextRequest(`https://${headerList.get("host") ?? "localhost"}/crm`, {
    headers: { cookie: cookieList.toString() },
  });
  const session = await getRequestSession(request);
  if (!session || session.user.must_change_password ||
      !session.roles.some(role => role === ROLE_CODES.OWNER || role === ROLE_CODES.MANAGER)) return null;
  redirect(address);
}
