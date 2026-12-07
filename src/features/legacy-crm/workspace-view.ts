import { createHash } from "node:crypto";

import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import { applyEmployeeDirectory, loadDirectoryMembers, type DirectoryMember } from "@/features/team/directory";
import { createFieldWorkspace, isPrivilegedLegacyWorkspaceRole } from "@/features/legacy-crm/field-workspace";
import { serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";

/**
 * Owner, 2026-12-07: «CRM почему-то подтормаживает, хотя она даже не загружена».
 *
 * Every screen used to fetch the whole shared workspace (one large JSON value)
 * from PostgreSQL, even when nobody had saved anything since the last screen.
 * The workspace only changes on a save, and every save moves `revision` and
 * `updated_at`. So each request asks for those two small columns and reuses the
 * workspace this server process already holds when they match.
 *
 * The cached payload is shared and never changed in place: the helpers below
 * (employee directory, field workspace, owner-only fields) build new objects.
 */

const WORKSPACE_ID = "primary";

export type WorkspaceRow = { payload: Record<string, unknown>; revision: number; updated_at: Date };

type WorkspaceDb = {
  legacyWorkspace: {
    findUnique(args: { where: { workspace_id: string }; select: Record<string, true> }): Promise<Partial<WorkspaceRow> | null>;
  };
};

type Store = { row: WorkspaceRow | null; fullReads: number };
const STORE_KEY = Symbol.for("rolanpro.legacyWorkspaceCache");

function store(): Store {
  const scope = globalThis as typeof globalThis & { [STORE_KEY]?: Store };
  scope[STORE_KEY] ??= { row: null, fullReads: 0 };
  return scope[STORE_KEY];
}

/** For tests: forget the cached workspace. */
export function resetWorkspaceCache() {
  store().row = null;
  store().fullReads = 0;
}

/** How many times the whole workspace was read from the database by this process. */
export function workspaceFullReads() {
  return store().fullReads;
}

export async function readWorkspaceRow(db: WorkspaceDb = prisma as unknown as WorkspaceDb): Promise<WorkspaceRow | null> {
  const where = { workspace_id: WORKSPACE_ID };
  const head = await db.legacyWorkspace.findUnique({ where, select: { revision: true, updated_at: true } });
  if (!head?.updated_at || typeof head.revision !== "number") return null;
  const cached = store().row;
  if (cached && cached.revision === head.revision && cached.updated_at.getTime() === new Date(head.updated_at).getTime()) return cached;

  const full = await db.legacyWorkspace.findUnique({ where, select: { payload: true, revision: true, updated_at: true } });
  if (!full?.payload || typeof full.revision !== "number" || !full.updated_at) return null;
  store().fullReads += 1;
  const row: WorkspaceRow = { payload: full.payload as Record<string, unknown>, revision: full.revision, updated_at: new Date(full.updated_at) };
  // A save that landed between the two reads is simply the newer copy kept here.
  const current = store().row;
  if (!current || current.revision <= row.revision) store().row = row;
  return row;
}

export type WorkspaceViewer = {
  user: { user_id: string; legacy_user_ids?: string[] | null };
  roles: string[];
  preview?: unknown;
};

export type WorkspaceView = {
  data: { payload: Record<string, unknown>; revision: number; updated_at: Date };
  /** Changes whenever anything this viewer receives could change. */
  key: string;
  legacyUserIds: string[];
};

function membersFingerprint(members: readonly DirectoryMember[]) {
  return members.map((member) => [member.userId, member.email, member.fullName, [...member.roles].sort(), member.isActive, member.legacyUserIds]);
}

/** What one signed-in employee may see of the workspace: the one place this is decided. */
export async function loadWorkspaceView(
  session: WorkspaceViewer,
  deps: { readRow?: typeof readWorkspaceRow; loadMembers?: typeof loadDirectoryMembers } = {},
): Promise<WorkspaceView | null> {
  const row = await (deps.readRow ?? readWorkspaceRow)();
  if (!row) return null;

  // Employee cards always come from PostgreSQL (one employee directory).
  // During "view as employee" this read must not write anything.
  const members = await (deps.loadMembers ?? loadDirectoryMembers)(row.payload.users ?? [], { persist: !session.preview });
  // A manager may also have a field role but normally has one manager card.
  // In a role preview, derive this employee's cards from the isolated session
  // roles, in memory only; the directory and production assignments stay intact.
  const viewerMembers = session.preview
    ? members.map((member) => (member.userId === session.user.user_id ? { ...member, roles: session.roles } : member))
    : members;
  const payload = applyEmployeeDirectory(row.payload, viewerMembers);
  const legacyUserIds =
    members.find((member) => member.userId === session.user.user_id)?.legacyUserIds ?? session.user.legacy_user_ids ?? [];
  const responsePayload = isPrivilegedLegacyWorkspaceRole(session.roles)
    ? payload
    : createFieldWorkspace(payload, session.roles, legacyUserIds);

  const owner = session.roles.includes(ROLE_CODES.OWNER);
  const installerIds = session.roles.includes(ROLE_CODES.INSTALLER) ? legacyUserIds : [];
  const key = createHash("sha1")
    .update(JSON.stringify([
      row.revision,
      row.updated_at.getTime(),
      membersFingerprint(viewerMembers),
      session.user.user_id,
      [...session.roles].sort(),
      Boolean(session.preview),
      legacyUserIds,
    ]))
    .digest("base64url");

  return {
    data: { payload: serviceSolutionsForViewer(responsePayload, owner, installerIds), revision: row.revision, updated_at: row.updated_at },
    key,
    legacyUserIds,
  };
}

/** A small «most recently used» store: the oldest entry leaves when it is full or expired. */
export class RecentCache<T> {
  private readonly entries = new Map<string, { value: T; at: number }>();

  constructor(private readonly limit: number, private readonly ttlMs: number, private readonly now: () => number = Date.now) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.at > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T) {
    this.entries.delete(key);
    this.entries.set(key, { value, at: this.now() });
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value as string);
  }

  get size() {
    return this.entries.size;
  }
}

export function sharedCache<T>(name: string, limit: number, ttlMs: number): RecentCache<T> {
  const key = Symbol.for(`rolanpro.${name}`);
  const scope = globalThis as typeof globalThis & Record<symbol, RecentCache<T> | undefined>;
  scope[key] ??= new RecentCache<T>(limit, ttlMs);
  return scope[key];
}
