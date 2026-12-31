"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useNearViewport } from "@/features/crm-shell/use-near-viewport";
import { noteInitials, noteTimeLa, type StaffNote } from "@/features/staff-notes/model";

type NotesAnswer = { notes?: StaffNote[]; canWrite?: boolean; canSeeArchived?: boolean; viewerId?: string };

async function readNotes(leadId: string, archived: boolean): Promise<NotesAnswer> {
  const response = await fetch(`/api/v1/leads/${encodeURIComponent(leadId)}/notes${archived ? "?archived=1" : ""}`, { credentials: "same-origin" });
  const body = (await response.json().catch(() => null)) as { data?: NotesAnswer } | null;
  if (!response.ok) return { notes: [] };
  return body?.data ?? { notes: [] };
}

function Avatar({ note }: { note: StaffNote }) {
  if (note.authorPhoto) {
    // The portrait is the employee's own card photo, not a remote URL.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={note.authorPhoto} alt="" className="crm-note-avatar" />;
  }
  return <span className="crm-note-avatar crm-note-avatar-empty" aria-hidden="true">{noteInitials(note.authorName)}</span>;
}

/** Notes block of a lead card: latest notes, pin, edit, archive. */
export function LeadNotes({ leadId, onCount }: { leadId: string; onCount?: (count: number) => void }) {
  const ref = useRef<HTMLElement>(null);
  const seen = useNearViewport(ref);
  const [notes, setNotes] = useState<StaffNote[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [canSeeArchived, setCanSeeArchived] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState("");
  const [editText, setEditText] = useState("");
  const [error, setError] = useState("");
  const [me, setMe] = useState("");

  const reload = async (archived = showArchived) => {
    const answer = await readNotes(leadId, archived);
    const rows = answer.notes ?? [];
    setNotes(rows);
    setCanWrite(answer.canWrite === true);
    setCanSeeArchived(answer.canSeeArchived === true);
    setMe(answer.viewerId || "");
    onCount?.(rows.filter((note) => !note.archived).length);
  };

  useEffect(() => {
    if (!seen) return;
    void reload(false).catch(() => setError("Не удалось загрузить заметки."));
    // The first visible read starts once; scrolling away never discards the draft or loaded notes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId, seen]);

  const shown = useMemo(() => {
    const rows = showArchived ? notes : notes.filter((note) => !note.archived);
    return expanded ? rows : rows.filter((note) => !note.archived).slice(0, 3);
  }, [notes, expanded, showArchived]);
  const active = notes.filter((note) => !note.archived);
  const hidden = Math.max(0, active.length - 3);

  const save = async () => {
    const text = draft.trim();
    if (!text || !canWrite) return;
    const optimistic: StaffNote = {
      id: `tmp-${Date.now()}`,
      text,
      authorId: me,
      authorName: "Вы",
      authorPhoto: "",
      at: new Date().toISOString(),
      editedAt: null,
      pinned: false,
      archived: false,
      fromLead: false,
    };
    setDraft("");
    setNotes((current) => [optimistic, ...current]);
    onCount?.(active.length + 1);
    setError("");
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(leadId)}/notes`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!response.ok) throw new Error("save");
      await reload();
    } catch {
      setNotes((current) => current.filter((note) => note.id !== optimistic.id));
      setDraft(text);
      onCount?.(active.length);
      setError("Заметка не сохранилась. Проверьте связь и нажмите «Сохранить» ещё раз.");
    }
  };

  const patch = async (note: StaffNote, body: Record<string, unknown>) => {
    setError("");
    const response = await fetch(`/api/v1/leads/${encodeURIComponent(leadId)}/notes/${encodeURIComponent(note.id)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const answer = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
      setError(answer?.errors?.[0]?.message || "Заметка не изменилась. Попробуйте ещё раз.");
      return;
    }
    setEditing("");
    await reload();
  };

  return (
    <section ref={ref} className="crm-notes" data-lead-notes={leadId}>
      <div className="crm-notes-head">
        <span className="crm-notes-title">Заметки</span>
        {active.length ? <span className="crm-notes-count">{active.length}</span> : null}
      </div>
      {canWrite ? (
        <form
          className="crm-notes-add"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <input
            aria-label="Новая заметка"
            value={draft}
            maxLength={2000}
            placeholder="+ Заметка"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="crm-notes-save">Сохранить</button>
        </form>
      ) : null}
      {shown.length ? (
        <ul className="crm-notes-list">
          {shown.map((note) => (
            <li key={note.id} className={note.archived ? "crm-note is-archived" : "crm-note"} data-note-id={note.id}>
              <Avatar note={note} />
              <div className="crm-note-body">
                <div className="crm-note-meta">
                  <b>{note.authorName}</b>
                  <span>{noteTimeLa(note.editedAt || note.at)}</span>
                  {note.pinned ? <span className="crm-note-pill">Закреплена</span> : null}
                  {note.fromLead ? <span className="crm-note-pill">из лида</span> : null}
                  {note.archived ? <span className="crm-note-pill">В архиве</span> : null}
                </div>
                {editing === note.id ? (
                  <form
                    className="crm-notes-add"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void patch(note, { text: editText });
                    }}
                  >
                    <input aria-label="Текст заметки" value={editText} onChange={(event) => setEditText(event.target.value)} />
                    <button type="submit" className="crm-notes-save">Сохранить</button>
                  </form>
                ) : (
                  <p>{note.text}</p>
                )}
                {canWrite && !note.id.startsWith("tmp-") ? (
                  <div className="crm-note-actions">
                    <button type="button" onClick={() => void patch(note, { pinned: !note.pinned })}>{note.pinned ? "Открепить" : "Закрепить"}</button>
                    {note.authorId === me && !note.archived ? (
                      <button type="button" onClick={() => { setEditing(note.id); setEditText(note.text); }}>Изменить</button>
                    ) : null}
                    {!note.archived ? (
                      <button type="button" onClick={() => void patch(note, { archived: true })}>В архив</button>
                    ) : canSeeArchived ? (
                      <button type="button" onClick={() => void patch(note, { archived: false })}>Вернуть</button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="crm-notes-empty">Заметок пока нет.</p>
      )}
      {hidden > 0 || expanded ? (
        <button type="button" className="crm-notes-more" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Свернуть" : `Все заметки (${active.length})`}
        </button>
      ) : null}
      {canSeeArchived ? (
        <button
          type="button"
          className="crm-notes-more"
          onClick={() => {
            const next = !showArchived;
            setShowArchived(next);
            void reload(next);
          }}
        >
          {showArchived ? "Скрыть архив" : "Показать архив"}
        </button>
      ) : null}
      {error ? <p className="crm-notes-error" role="status">{error}</p> : null}
    </section>
  );
}

export function LeadNotesChip({ count, preview }: { count: number; preview?: string }) {
  if (!count) return null;
  return (
    <span className="crm-notes-chip" title={preview || undefined} data-notes-count={count}>
      Заметки · {count}
    </span>
  );
}
