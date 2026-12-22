import { Prisma } from "@prisma/client";

import { measurementCaptureEnabled, parseMeasurementDraft } from "@/features/measurements/draft";
import { prisma } from "@/lib/db";

import { readWorkspace } from "./legacy-workspace";

type Row = Record<string, unknown>;

function records(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

/** Stores a draft on the project. Confirmed measurements stay as they are. */
export async function draftCrmMeasurements(args: Record<string, unknown>, actorUserId: string) {
  const projectId = String(args.project_id || args.order_id || "").trim();
  const text = String(args.text || "").trim();
  if (!projectId || !text) return { ok: false as const, code: "invalid_payload", message: "project_id and text are required." };
  const workspace = await readWorkspace();
  if (!workspace) return { ok: false as const, code: "workspace_missing", message: "CRM workspace is missing." };
  const settings = workspace.payload.settings;
  if (!measurementCaptureEnabled(settings)) {
    return { ok: false as const, code: "capture_off", message: "Voice and photo measurement is off. The owner turns it on in Settings." };
  }
  const payload = structuredClone(workspace.payload);
  const order = records(payload.orders).find((item) => String(item.id ?? "") === projectId || String(item.number ?? "") === projectId);
  if (!order) return { ok: false as const, code: "not_found", message: "Project not found." };
  const draft = parseMeasurementDraft(text, "mcp");
  if (!draft.rows.length) return { ok: false as const, code: "no_sizes", message: "No window size with width and height was found." };
  order.measurementDraft = { ...draft, createdAt: new Date().toISOString(), confirmedAt: null };
  const updated = await prisma.legacyWorkspace.updateMany({
    where: { workspace_id: "primary", revision: workspace.revision },
    data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: actorUserId },
  });
  if (updated.count !== 1) return { ok: false as const, code: "revision_conflict", message: "CRM changed. Try again." };
  return { ok: true as const, draft, projectId: String(order.id ?? projectId) };
}
