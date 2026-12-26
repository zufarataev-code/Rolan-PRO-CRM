/**
 * The CRM engine works on a copy of the workspace without the inside of stored pictures (slimEnginePayload)
 * and answers with a list of changes. This puts them onto the full workspace. Pure, so it is tested.
 */
type Row = Record<string, unknown>;

export type WorkspaceChange = { key: string; id: string; set?: Row; add?: Row };

const STUB = /^data:[^,]{0,99},$/;

class LostPicture extends Error {}

/** The engine's value with the pictures it was not given put back from the stored one. */
function withPictures(next: unknown, stored: unknown): unknown {
  if (typeof next === "string") {
    if (!STUB.test(next)) return next;
    if (typeof stored === "string" && (stored === next || (stored.startsWith("data:") && (stored.startsWith(next) || next === "data:,")))) return stored;
    throw new LostPicture();
  }
  if (Array.isArray(next)) {
    const list = Array.isArray(stored) ? stored : [];
    const byId = new Map(list.filter((item): item is Row => Boolean(item) && typeof item === "object" && "id" in (item as Row)).map((item) => [String(item.id), item]));
    return next.map((item, index) => withPictures(item, item && typeof item === "object" && !Array.isArray(item) && (item as Row).id ? byId.get(String((item as Row).id)) : list[index]));
  }
  if (next && typeof next === "object") {
    const from = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Row) : {};
    return Object.fromEntries(Object.entries(next as Row).map(([key, value]) => [key, withPictures(value, from[key])]));
  }
  return next;
}

/** Writes the changes into `payload`. False means a change cannot be placed safely; then `payload` must be thrown away. */
export function applyWorkspaceChanges(payload: Row, changes: WorkspaceChange[]): boolean {
  try {
    for (const change of changes) {
      if (payload[change.key] === undefined || payload[change.key] === null) payload[change.key] = [];
      const list = payload[change.key];
      if (!Array.isArray(list)) return false;
      const record = (list as Row[]).find((item) => String(item?.id ?? "") === change.id);
      if (change.add) {
        if (record) return false;
        (list as Row[]).push(withPictures(change.add, undefined) as Row);
        continue;
      }
      if (!record) return false;
      for (const [field, value] of Object.entries(change.set ?? {})) record[field] = withPictures(value, record[field]);
    }
    return true;
  } catch (error) {
    if (error instanceof LostPicture) return false;
    throw error;
  }
}
