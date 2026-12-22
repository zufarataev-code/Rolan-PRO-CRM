import { requireAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";
import { mailflareDriveUrl } from "@/features/mailflare/service";

export async function GET(_request: Request, context: { params: Promise<{ projectId: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  const session = await requireAppSession([ROLE_CODES.OWNER]);
  if (!session || session.preview || session.user.must_change_password) return new Response("Not found", { status: 404, headers });
  const { projectId } = await context.params;
  const href = mailflareDriveUrl(projectId);
  if (!href) return new Response("Папка Mailflare Drive для этого проекта не подключена.", { status: 404, headers });
  return new Response(null, { status: 302, headers: { ...headers, Location: href } });
}
