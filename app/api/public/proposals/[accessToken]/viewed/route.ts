import { apiSuccess } from "@/lib/http/api-response";
import { recordPublicProposalView } from "@/features/proposals/service";
import { isLinkPreviewAgent } from "@/features/proposals/viewed-notice";
import { isCrmEmployeeViewing } from "@/features/proposals/viewer";

type RouteContext = {
  params: Promise<{
    accessToken: string;
  }>;
};

/**
 * The client's browser reports that the КП page was opened (Owner's full test run,
 * 2026-12-18: «Клиент открыл КП» fired ~7 s after every send, from link previews).
 * Bots do not run the page's script; a preview agent or a signed-in employee is
 * ignored here too. Always answers ok, so the page never shows an error for it.
 */
export async function POST(request: Request, context: RouteContext) {
  const { accessToken } = await context.params;
  if (isLinkPreviewAgent(request.headers.get("user-agent")) || (await isCrmEmployeeViewing())) {
    return apiSuccess({ counted: false });
  }
  const counted = await recordPublicProposalView(accessToken).catch((error) => {
    console.error("[proposals] view record failed", error instanceof Error ? error.message : error);
    return false;
  });
  return apiSuccess({ counted });
}
