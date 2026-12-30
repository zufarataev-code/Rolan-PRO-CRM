import assert from "node:assert/strict";
import test from "node:test";

import {
  activeNoteCount,
  canWriteStaffNotes,
  leadNoteFromActivity,
  noteInitials,
  noteTimeLa,
  previewStaffNotes,
  projectNotesFromTimeline,
  sortStaffNotes,
  visibleStaffNotes,
  type StaffNote,
} from "./model";

const note = (patch: Partial<StaffNote>): StaffNote => ({
  id: "n1",
  text: "Позвонить после обеда",
  authorId: "u1",
  authorName: "Данила",
  authorPhoto: "",
  at: "2026-12-29T18:00:00.000Z",
  editedAt: null,
  pinned: false,
  archived: false,
  fromLead: false,
  ...patch,
});

test("pinned notes stand first, then the newest", () => {
  const sorted = sortStaffNotes([
    note({ id: "old", at: "2026-12-28T10:00:00.000Z" }),
    note({ id: "pin", at: "2026-12-27T10:00:00.000Z", pinned: true }),
    note({ id: "new", at: "2026-12-29T10:00:00.000Z" }),
  ]);
  assert.deepEqual(sorted.map((item) => item.id), ["pin", "new", "old"]);
});

test("archived notes stay hidden unless the owner asks for them", () => {
  const rows = [note({ id: "live" }), note({ id: "gone", archived: true })];
  assert.deepEqual(visibleStaffNotes(rows, false).map((item) => item.id), ["live"]);
  assert.equal(visibleStaffNotes(rows, true).length, 2);
  assert.equal(activeNoteCount(rows), 1);
});

test("the card shows three notes until «Все заметки»", () => {
  const rows = [1, 2, 3, 4].map((n) => note({ id: `n${n}`, at: `2026-12-2${n}T10:00:00.000Z` }));
  assert.equal(previewStaffNotes(rows, false).length, 3);
  assert.equal(previewStaffNotes(rows, true).length, 4);
});

test("existing project comments on the timeline are the project notes", () => {
  const notes = projectNotesFromTimeline(
    [
      { at: "2026-12-29T18:00:00.000Z", key: "orderCreated", note: "Из лида" },
      { at: "2026-12-29T19:00:00.000Z", key: "notes", by: "u2", note: "Клиент просил перезвонить" },
      { id: "carried", at: "2026-12-29T17:00:00.000Z", key: "notes", by: "u1", note: "Из лида: код ворот", fromLead: true, pinned: true },
    ],
    { u1: { name: "Миша" }, u2: { name: "Данила", photo: "data:image/jpeg;base64,xx" } },
  );
  assert.equal(notes.length, 2);
  assert.equal(notes.find((item) => item.id === "carried")?.fromLead, true);
  assert.equal(notes.find((item) => item.authorId === "u2")?.authorName, "Данила");
  assert.equal(notes.find((item) => item.authorId === "u2")?.authorPhoto.startsWith("data:image/"), true);
});

test("a lead note is read from the activity log row", () => {
  const parsed = leadNoteFromActivity({
    activity_id: "a1",
    message: "  Код на калитке 12  ",
    created_at: "2026-12-29T20:15:00.000Z",
    actor_user_id: "u1",
    metadata: { pinned: true, authorName: "Миша" },
    actor_user: { full_name: "Миша" },
  });
  assert.equal(parsed?.text, "Код на калитке 12");
  assert.equal(parsed?.pinned, true);
  assert.equal(parsed?.authorName, "Миша");
});

test("note time is Los Angeles, and only office roles write", () => {
  assert.match(noteTimeLa("2026-12-29T20:15:00.000Z"), /12:15/);
  assert.equal(noteInitials("Данила Петров"), "ДП");
  assert.equal(canWriteStaffNotes("manager"), true);
  assert.equal(canWriteStaffNotes("measurer"), false);
});
