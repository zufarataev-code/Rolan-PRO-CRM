import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import type { Row } from "./types";

export async function readWorkspace() {
  return prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
}

export function payloadOf(value: unknown): Row | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : null;
}

export async function saveWorkspace(revision: number, payload: Row, userId?: string) {
  const updated = await prisma.legacyWorkspace.updateMany({
    where: { workspace_id: "primary", revision },
    data: {
      payload: payload as Prisma.InputJsonValue,
      revision: { increment: 1 },
      ...(userId ? { updated_by: userId } : {}),
    },
  });
  return updated.count === 1;
}

export async function mutateWorkspace(run: (payload: Row) => Row | null | Promise<Row | null>, userId?: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await readWorkspace();
    const payload = payloadOf(row?.payload);
    if (!row || !payload) return { ok: false as const, error: "missing" as const };
    const next = await run(payload);
    if (!next) return { ok: false as const, error: "rejected" as const };
    if (await saveWorkspace(row.revision, next, userId)) return { ok: true as const, payload: next };
  }
  return { ok: false as const, error: "conflict" as const };
}

export function clientsOf(payload: Row): Row[] {
  return Array.isArray(payload.clients) ? payload.clients as Row[] : [];
}

export function replaceClient(payload: Row, client: Row): Row {
  const clients = clientsOf(payload).map((item) => (String(item.id) === String(client.id) ? client : item));
  return { ...payload, clients };
}
