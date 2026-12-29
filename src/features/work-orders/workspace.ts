import { prisma } from "@/lib/db";

type Row = Record<string, unknown>;

/** Read the workspace, change it, and write only if nobody else saved in between. */
export async function updateWorkOrderWorkspace(mutate: (payload: Row) => void, attempts = 4) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({
      where: { workspace_id: "primary" },
      select: { payload: true, revision: true },
    });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const payload = structuredClone(raw) as Row;
    mutate(payload);
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: "primary", revision: workspace.revision },
      data: { payload: payload as object, revision: { increment: 1 } },
    });
    if (updated.count === 1) return payload;
  }
  return null;
}
