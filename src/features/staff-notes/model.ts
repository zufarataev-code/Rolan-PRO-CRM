/**
 * Staff notes on a lead or a project.
 *
 * Project notes already live on the order timeline as `key: "notes"`
 * (`saveOrderComment`). Lead notes use the existing activity log
 * (`action_key: "lead.staff_note"`). This file only sorts, counts and
 * formats those records. It does not invent a second store.
 */

export const LEAD_NOTE_ACTION = "lead.staff_note";
export const PROJECT_NOTE_KEY = "notes";
export const NOTE_TEXT_MAX = 2000;

export type StaffNote = {
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  at: string;
  editedAt: string | null;
  pinned: boolean;
  archived: boolean;
  fromLead: boolean;
};

export function noteText(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, NOTE_TEXT_MAX) : "";
}

export function noteInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const letters = parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
  return letters || "•";
}

/** Los Angeles clock, the CRM's own time zone. */
export function noteTimeLa(iso: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", {
    timeZone: "America/Los_Angeles",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function sortStaffNotes(notes: StaffNote[]): StaffNote[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return String(b.at).localeCompare(String(a.at));
  });
}

export function visibleStaffNotes(notes: StaffNote[], showArchived: boolean): StaffNote[] {
  return sortStaffNotes(notes.filter((note) => showArchived || !note.archived));
}

export function activeNoteCount(notes: StaffNote[]): number {
  return notes.filter((note) => !note.archived).length;
}

export function previewStaffNotes(notes: StaffNote[], expanded: boolean, limit = 3): StaffNote[] {
  const visible = visibleStaffNotes(notes, false);
  return expanded ? visible : visible.slice(0, limit);
}

export function canWriteStaffNotes(role: string | undefined): boolean {
  return role === "owner" || role === "manager";
}

export function canReadProjectNotes(role: string | undefined): boolean {
  return role === "owner" || role === "manager" || role === "measurer" || role === "installer";
}

type TimelineEvent = {
  id?: unknown;
  at?: unknown;
  key?: unknown;
  by?: unknown;
  note?: unknown;
  pinned?: unknown;
  archived?: unknown;
  editedAt?: unknown;
  fromLead?: unknown;
  leadNoteId?: unknown;
};

export function projectNotesFromTimeline(
  timeline: unknown,
  people: Record<string, { name?: string; photo?: string }>,
): StaffNote[] {
  if (!Array.isArray(timeline)) return [];
  const notes: StaffNote[] = [];
  timeline.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const event = raw as TimelineEvent;
    if (event.key !== PROJECT_NOTE_KEY) return;
    const text = noteText(event.note);
    if (!text) return;
    const authorId = typeof event.by === "string" ? event.by : "";
    const person = people[authorId] || {};
    const at = typeof event.at === "string" ? event.at : "";
    notes.push({
      id: typeof event.id === "string" && event.id ? event.id : `legacy:${at}:${index}`,
      text,
      authorId,
      authorName: person.name || "Сотрудник",
      authorPhoto: typeof person.photo === "string" ? person.photo : "",
      at,
      editedAt: typeof event.editedAt === "string" ? event.editedAt : null,
      pinned: event.pinned === true,
      archived: event.archived === true,
      fromLead: event.fromLead === true,
    });
  });
  return notes;
}

export function leadNoteFromActivity(row: {
  activity_id: string;
  message: string;
  created_at: Date | string;
  actor_user_id: string | null;
  metadata: unknown;
  actor_user?: { full_name: string } | null;
}): StaffNote | null {
  const text = noteText(row.message);
  if (!text) return null;
  const meta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? (row.metadata as Record<string, unknown>)
    : {};
  const at = row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || "");
  return {
    id: row.activity_id,
    text,
    authorId: row.actor_user_id || "",
    authorName: row.actor_user?.full_name || (typeof meta.authorName === "string" ? meta.authorName : "Сотрудник"),
    authorPhoto: typeof meta.authorPhoto === "string" ? meta.authorPhoto : "",
    at,
    editedAt: typeof meta.editedAt === "string" ? meta.editedAt : null,
    pinned: meta.pinned === true,
    archived: meta.archived === true,
    fromLead: false,
  };
}
