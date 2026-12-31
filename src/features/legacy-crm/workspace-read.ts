import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

/**
 * The workspace is one JSON record of several megabytes, and every screen of the CRM starts by reading it.
 * Fetching and parsing it took most of the time of each answer although it had not changed since the
 * previous one. The parsed record is now kept in memory and reused while the database row is the same.
 *
 * «The same» is asked of PostgreSQL itself on every read (a query of about a millisecond): `xmin` and `ctid`
 * change with every write to the row, whoever makes it and whether or not it raises `revision`. So a
 * change is seen by the very next read, exactly as before.
 *
 * The record is shared between requests: READ ONLY. Code that changes the payload (every save) reads its own
 * copy with prisma.legacyWorkspace, as it always did.
 */
export type WorkspaceRecord = { payload: Prisma.JsonValue; revision: number; updated_at: Date };

type Row = WorkspaceRecord & { stamp: string };
type Store = { row: Row | null; pending: { stamp: string; promise: Promise<Row | null> } | null };

const store: Store = { row: null, pending: null };

type Reader = {
  stamp: () => Promise<string | null>;
  load: () => Promise<Row | null>;
};

const database: Reader = {
  async stamp() {
    const rows = await prisma.$queryRaw<{ stamp: string }[]>`
      SELECT xmin::text || ':' || ctid::text AS stamp FROM legacy_workspaces WHERE workspace_id = 'primary'`;
    return rows[0]?.stamp ?? null;
  },
  async load() {
    const rows = await prisma.$queryRaw<Row[]>`
      SELECT xmin::text || ':' || ctid::text AS stamp, payload, revision, updated_at
      FROM legacy_workspaces WHERE workspace_id = 'primary'`;
    return rows[0] ?? null;
  },
};

/** The current workspace, parsed once per change. READ ONLY: never change what it returns. */
export async function readWorkspaceShared(reader: Reader = database): Promise<WorkspaceRecord | null> {
  const stamp = await reader.stamp();
  if (!stamp) return null;
  if (store.row?.stamp === stamp) return store.row;
  // Several screens opening at once after a save share one reading.
  if (store.pending?.stamp === stamp) return store.pending.promise;
  const promise = reader.load();
  store.pending = { stamp, promise };
  try {
    const row = await promise;
    // The row carries its own stamp, read in the same statement as the payload.
    store.row = row;
    return row;
  } finally {
    if (store.pending?.promise === promise) store.pending = null;
  }
}

/**
 * The calendar keeps only tasks a person saved with «Создать задачу» (`source: "calendar"`).
 * Those rows are chosen in PostgreSQL, so the hundreds of automatic tasks never enter the calendar answer.
 * This read is not stored in the shared workspace cache: «Задачи» still needs every task.
 */
export async function readCalendarWorkspace(): Promise<WorkspaceRecord | null> {
  const rows = await prisma.$queryRaw<WorkspaceRecord[]>`
    SELECT
      jsonb_set(
        payload,
        '{tasks}',
        COALESCE((
          SELECT jsonb_agg(task)
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(payload->'tasks') = 'array' THEN payload->'tasks' ELSE '[]'::jsonb END
          ) AS task
          WHERE task->>'source' = 'calendar'
            AND COALESCE(task->>'status', '') <> 'done'
        ), '[]'::jsonb)
      ) AS payload,
      revision,
      updated_at
    FROM legacy_workspaces
    WHERE workspace_id = 'primary'`;
  return rows[0] ?? null;
}

/** Test hook. */
export function resetWorkspaceShared() {
  store.row = null;
  store.pending = null;
}
