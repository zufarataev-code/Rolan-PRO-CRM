export type GmailUserLabel = { id: string; name: string };
export type GmailMessageMutation =
  | { action: "read" }
  | { action: "trash" }
  | { action: "restore" }
  | { action: "star"; starred: boolean }
  | { action: "label"; labelId: string; add: boolean };

export function isGmailUserLabelId(value: unknown): value is string {
  return typeof value === "string" && /^Label_[a-zA-Z0-9_-]{1,80}$/.test(value);
}

export function isGmailMessageId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

export function cleanGmailLabelName(input: unknown): string | null {
  if (typeof input !== "string" || /[\u0000-\u001f\u007f]/.test(input)) return null;
  const name = input.trim();
  return name && Array.from(name).length <= 225 ? name : null;
}

export function parseGmailMessageMutation(value: unknown): GmailMessageMutation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.length === 0 || (body.action === "read" && keys.length === 1)) return { action: "read" };
  if (body.action === "trash" && keys.length === 1) return { action: "trash" };
  if (body.action === "restore" && keys.length === 1) return { action: "restore" };
  if (body.action === "star" && keys.length === 2 && typeof body.starred === "boolean") {
    return { action: "star", starred: body.starred };
  }
  if (body.action === "label" && keys.length === 3 && isGmailUserLabelId(body.label_id) && typeof body.add === "boolean") {
    return { action: "label", labelId: body.label_id, add: body.add };
  }
  return null;
}

export function providerLabelChange(mutation: GmailMessageMutation) {
  const { id, add } = mutation.action === "read" ? { id: "UNREAD", add: false }
    : mutation.action === "trash" ? { id: "TRASH", add: true }
    : mutation.action === "restore" ? { id: "TRASH", add: false }
    : mutation.action === "star" ? { id: "STARRED", add: mutation.starred }
    : { id: mutation.labelId, add: mutation.add };
  return add ? { addLabelIds: [id] } : { removeLabelIds: [id] };
}

export function userGmailLabels(labels: unknown): GmailUserLabel[] {
  if (!Array.isArray(labels)) return [];
  const byId = new Map<string, GmailUserLabel>();
  for (const label of labels) {
    if (!label || typeof label !== "object") continue;
    const { id, name, type } = label as Record<string, unknown>;
    if (type === "user" && isGmailUserLabelId(id) && typeof name === "string" && name) {
      byId.set(id, { id, name });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
