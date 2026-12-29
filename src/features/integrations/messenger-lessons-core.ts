/**
 * The CRM side of Gene's daily learning: the owner's bell line after each run. The lessons themselves come
 * from the call-lessons pack (src/features/zadarma/call-lessons-core.ts, docs/CALL_LESSONS.md).
 */
const MAX_ITEM_CHARS = 240;

export function scrubLessonText(text: string) {
  return String(text ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/https?:\/\/\S+|www\.\S+/g, "[link]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[phone]")
    .replace(/(?:US)?\$\s?\d[\d,.]*(?:\s?k\b)?|\d[\d,.]*\s?(?:\$|USD|dollars?|долларов|доллара|доллар)/gi, "[amount]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_ITEM_CHARS);
}

/** The owner's bell line after Gene's daily run: what Gene learned, what it dropped, what waits for him. */
export function lessonReportText(value: unknown) {
  const body = (value && typeof value === "object" ? value : {}) as { day?: unknown; added?: unknown; removed?: unknown; pending?: unknown };
  const lines = (items: unknown) => (Array.isArray(items) ? items.map((item) => scrubLessonText(String(item))).filter(Boolean).slice(0, 10) : []);
  const added = lines(body.added);
  const removed = lines(body.removed);
  const pending = lines(body.pending);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day ?? "")) ? String(body.day) : "";
  if (!added.length && !removed.length && !pending.length) return null;
  const parts = [
    added.length ? `Новые уроки:\n${added.map((item) => `+ ${item}`).join("\n")}` : "",
    removed.length ? `Убраны:\n${removed.map((item) => `− ${item}`).join("\n")}` : "",
    pending.length ? `Ждут вас (про цены или обещания, Gene их не видит):\n${pending.map((item) => `? ${item}`).join("\n")}` : "",
    day ? `Откатить этот день можно одной командой (${day}).` : "",
  ].filter(Boolean);
  return { title: `Gene выучил за ${day || "день"}: +${added.length}, −${removed.length}`, message: parts.join("\n\n") };
}
