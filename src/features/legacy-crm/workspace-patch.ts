// Owner, 2026-12-18 («СРМ тормозит», «Делай все», «Очень быстро»): a save sends only what
// changed, not the whole base of every project.
//
// The browser compares its copy of the last saved workspace with the one it saves now
// (cloudWorkspacePatch in private/legacy/production-stages.js) and sends:
//   keys    every top-level key of the workspace it saves, in order;
//   set     a key whose whole value is replaced;
//   arrays  a list of records with unique ids: the full id order plus the changed and new records;
//   objects a plain object (settings, geocache): the changed and removed entries.
// The server puts these changes onto the workspace as the browser last received it (the same
// view the workspace GET gives at this revision) and saves the result through the very same
// checks as a full save. Anything it cannot rebuild exactly (an unknown record, an unknown key)
// is refused with patch_base_mismatch, and the browser sends the whole workspace instead.

export type WorkspacePatch = {
  keys: string[];
  set?: Record<string, unknown>;
  arrays?: Record<string, { ids: string[]; upsert: Record<string, unknown>[] }>;
  objects?: Record<string, { set?: Record<string, unknown>; del?: string[] }>;
};

export type WorkspacePatchResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; reason: string };

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordId(value: unknown): string | null {
  if (!isPlainObject(value)) return null;
  const id = value.id;
  if (typeof id === "string" && id !== "") return id;
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  return null;
}

/** Records of an id list by id, or null when the list is not one (a record without an id, a repeated id). */
function recordsById(list: unknown): Map<string, unknown> | null {
  if (!Array.isArray(list)) return null;
  const byId = new Map<string, unknown>();
  for (const item of list) {
    const id = recordId(item);
    if (id === null || byId.has(id)) return null;
    byId.set(id, item);
  }
  return byId;
}

function own(value: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/** The shape check of a patch body; true only for a well-formed patch. */
export function isWorkspacePatch(value: unknown): value is WorkspacePatch {
  if (!isPlainObject(value) || !Array.isArray(value.keys)) return false;
  if (!value.keys.every((key) => typeof key === "string" && !UNSAFE_KEYS.has(key))) return false;
  if (new Set(value.keys).size !== value.keys.length) return false;
  if (value.set !== undefined && !isPlainObject(value.set)) return false;
  if (value.arrays !== undefined) {
    if (!isPlainObject(value.arrays)) return false;
    for (const op of Object.values(value.arrays)) {
      if (!isPlainObject(op) || !Array.isArray(op.ids) || !Array.isArray(op.upsert)) return false;
      if (!op.ids.every((id) => typeof id === "string")) return false;
    }
  }
  if (value.objects !== undefined) {
    if (!isPlainObject(value.objects)) return false;
    for (const op of Object.values(value.objects)) {
      if (!isPlainObject(op)) return false;
      if (op.set !== undefined && !isPlainObject(op.set)) return false;
      if (op.del !== undefined && (!Array.isArray(op.del) || !op.del.every((key) => typeof key === "string"))) return false;
    }
  }
  return true;
}

/**
 * The workspace the browser saves: its changes put onto `view`, the workspace as it last
 * received it. Untouched records and keys come from `view`.
 */
export function applyWorkspacePatch(view: Record<string, unknown>, patch: unknown): WorkspacePatchResult {
  if (!isWorkspacePatch(patch)) return { ok: false, reason: "invalid_patch" };
  const set = patch.set ?? {};
  const arrays = patch.arrays ?? {};
  const objects = patch.objects ?? {};
  for (const key of [...Object.keys(set), ...Object.keys(arrays), ...Object.keys(objects)]) {
    if (!patch.keys.includes(key)) return { ok: false, reason: `unlisted_key:${key}` };
  }

  const payload: Record<string, unknown> = {};
  for (const key of patch.keys) {
    if (own(set, key)) {
      payload[key] = set[key];
    } else if (own(arrays, key)) {
      const op = arrays[key];
      const before = recordsById(view[key]);
      const changed = recordsById(op.upsert);
      if (!before || !changed) return { ok: false, reason: `not_a_record_list:${key}` };
      if (new Set(op.ids).size !== op.ids.length) return { ok: false, reason: `repeated_id:${key}` };
      const list: unknown[] = [];
      for (const id of op.ids) {
        const record = changed.has(id) ? changed.get(id) : before.get(id);
        if (record === undefined) return { ok: false, reason: `unknown_record:${key}` };
        list.push(record);
      }
      if (list.length !== op.ids.length || [...changed.keys()].some((id) => !op.ids.includes(id))) {
        return { ok: false, reason: `unlisted_record:${key}` };
      }
      payload[key] = list;
    } else if (own(objects, key)) {
      const op = objects[key];
      const before = view[key];
      if (!isPlainObject(before)) return { ok: false, reason: `not_an_object:${key}` };
      const next: Record<string, unknown> = { ...before };
      for (const [entry, value] of Object.entries(op.set ?? {})) {
        if (UNSAFE_KEYS.has(entry)) return { ok: false, reason: `unsafe_entry:${key}` };
        next[entry] = value;
      }
      for (const entry of op.del ?? []) delete next[entry];
      payload[key] = next;
    } else if (own(view, key)) {
      payload[key] = view[key];
    } else {
      return { ok: false, reason: `unknown_key:${key}` };
    }
  }
  return { ok: true, payload };
}
