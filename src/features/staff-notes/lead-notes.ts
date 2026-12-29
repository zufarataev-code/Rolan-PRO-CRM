import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import { LEAD_NOTE_ACTION, leadNoteFromActivity, noteText, type StaffNote } from "./model";

const noteSelect = {
  activity_id: true,
  message: true,
  created_at: true,
  actor_user_id: true,
  metadata: true,
  actor_user: { select: { full_name: true } },
} as const;

function metaOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

export async function listLeadNotes(leadId: string): Promise<StaffNote[]> {
  const rows = await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: leadId, action_key: LEAD_NOTE_ACTION },
    select: noteSelect,
    orderBy: { created_at: "desc" },
  });
  return rows.map(leadNoteFromActivity).filter((note): note is StaffNote => Boolean(note));
}

export async function countLeadNotes(leadIds: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const id of leadIds) counts[id] = 0;
  if (!leadIds.length) return counts;
  const rows = await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: { in: leadIds }, action_key: LEAD_NOTE_ACTION },
    select: { entity_id: true, metadata: true },
  });
  for (const row of rows) {
    if (!row.entity_id) continue;
    const meta = metaOf(row.metadata);
    if (meta.archived === true) continue;
    counts[row.entity_id] = (counts[row.entity_id] || 0) + 1;
  }
  return counts;
}

export async function addLeadNote(input: {
  leadId: string;
  actorUserId: string;
  authorName: string;
  text: string;
}): Promise<StaffNote | null> {
  const text = noteText(input.text);
  if (!text) return null;
  const row = await prisma.activityLog.create({
    data: {
      actor_user_id: input.actorUserId,
      entity_type: "lead",
      entity_id: input.leadId,
      action_key: LEAD_NOTE_ACTION,
      message: text,
      metadata: { pinned: false, archived: false, authorName: input.authorName },
    },
    select: noteSelect,
  });
  return leadNoteFromActivity(row);
}

async function loadLeadNote(leadId: string, noteId: string) {
  return prisma.activityLog.findFirst({
    where: { activity_id: noteId, entity_type: "lead", entity_id: leadId, action_key: LEAD_NOTE_ACTION },
    select: noteSelect,
  });
}

export async function updateLeadNote(input: {
  leadId: string;
  noteId: string;
  actorUserId: string;
  owner: boolean;
  text?: string;
  pinned?: boolean;
  archived?: boolean;
}): Promise<{ note: StaffNote | null; error?: string }> {
  const row = await loadLeadNote(input.leadId, input.noteId);
  if (!row) return { note: null, error: "Заметка не найдена." };
  const meta = metaOf(row.metadata);
  let message = row.message;
  if (input.text !== undefined) {
    if (row.actor_user_id !== input.actorUserId) return { note: null, error: "Править можно только свою заметку." };
    const text = noteText(input.text);
    if (!text) return { note: null, error: "Напишите текст заметки." };
    message = text;
    meta.editedAt = new Date().toISOString();
  }
  if (input.pinned !== undefined) meta.pinned = input.pinned;
  if (input.archived !== undefined) {
    if (input.archived === false && !input.owner) return { note: null, error: "Вернуть заметку из архива может владелец." };
    meta.archived = input.archived;
  }
  const saved = await prisma.activityLog.update({
    where: { activity_id: row.activity_id },
    data: { message, metadata: meta as Prisma.InputJsonValue },
    select: noteSelect,
  });
  return { note: leadNoteFromActivity(saved) };
}
