const prefix = "rolanpro.project-intake.v1:";
const maxAge = 24 * 60 * 60 * 1000;

export function projectIntakeDraftPresent(storage: Pick<Storage, "getItem">, id: string, now = Date.now()) {
  if (!id) return false;
  try {
    const draft = JSON.parse(storage.getItem(prefix + id) || "null");
    return Boolean(draft && Number.isFinite(draft.at) && now - draft.at < maxAge && draft.state && draft.fields);
  } catch {
    return false;
  }
}

export function clearProjectIntakeDrafts(storage: Pick<Storage, "length" | "key" | "removeItem">) {
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    if (key?.startsWith(prefix)) storage.removeItem(key);
  }
}
