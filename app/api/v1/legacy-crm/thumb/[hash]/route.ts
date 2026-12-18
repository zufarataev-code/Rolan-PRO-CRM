import { NextRequest, NextResponse } from "next/server";

import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http/api-response";
import { LEGACY_WORKSPACE_VIEW_ROLES } from "@/features/legacy-crm/api";
import { cachedThumbIndex, decodePreview, thumbIndex } from "@/features/legacy-crm/photo-thumbs";

export const dynamic = "force-dynamic";

/** One read of the workspace for all the previews a page asks for at the same moment. */
let loading: { revision: number; index: Promise<ReturnType<typeof thumbIndex> | null> } | null = null;
async function readIndex() {
  const workspace = await prisma.legacyWorkspace.findUnique({
    where: { workspace_id: "primary" },
    select: { payload: true, revision: true },
  });
  return workspace ? thumbIndex(workspace.payload, workspace.revision) : null;
}

type RouteContext = { params: Promise<{ hash: string }> };

/**
 * One photo preview of the workspace (src/features/legacy-crm/photo-thumbs.ts). The address is
 * the fingerprint of the picture itself, so it never changes meaning and the browser keeps it.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Legacy CRM workspace access denied.");
  }
  const { hash } = await context.params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(hash)) return apiError(404, "not_found", "Preview not found.");

  const headers = {
    "Cache-Control": "private, max-age=31536000, immutable",
    ETag: `"${hash}"`,
    // A picture, never a page: no scripts even if opened directly.
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
  };
  if (request.headers.get("if-none-match")?.includes(hash)) return new NextResponse(null, { status: 304, headers });

  // A page shows many previews at once: the whole workspace is read only when this revision's
  // previews are not indexed yet (the browser's own read of the workspace builds the index).
  const current = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { revision: true } });
  if (!current) return apiError(404, "not_found", "Preview not found.");
  let index = cachedThumbIndex(current.revision);
  if (!index) {
    if (loading?.revision !== current.revision) {
      const entry = { revision: current.revision, index: readIndex() };
      loading = entry;
      // A failed read is not kept: the next request reads again.
      entry.index.catch(() => {
        if (loading === entry) loading = null;
      });
    }
    index = await loading.index;
  }
  const dataUrl = index?.byHash.get(hash);
  const preview = dataUrl ? decodePreview(dataUrl) : null;
  if (!preview) return apiError(404, "not_found", "Preview not found.");
  return new NextResponse(new Uint8Array(preview.body), { headers: { ...headers, "Content-Type": preview.type } });
}
