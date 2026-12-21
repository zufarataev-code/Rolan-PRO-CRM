import { prisma } from "@/lib/db";

/** The working CRM's workspace record (payload + revision) the gateway writes into with a revision check. */
export async function readWorkspace() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
  const payload = workspace?.payload;
  if (!workspace || !payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  return { payload: payload as Record<string, unknown>, revision: workspace.revision };
}
