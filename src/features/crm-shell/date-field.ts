/**
 * Owner, 2026-12-17: «по всей CRM, где нужно вносить дату, она работает криво — нужно, чтобы
 * открывался календарь и можно было быстро выбрать». One rule for every date and time field in
 * the new interface (the working legacy page keeps the same rule in `openNativeDatePicker`):
 * a click anywhere in the field opens the browser's calendar, not only its small icon.
 * On a phone the browser opens its own wheel on a tap, so we leave touch alone.
 */
export const DATE_FIELD_TYPES = ["date", "time", "datetime-local", "month"] as const;

type DateFieldLike = {
  tagName?: string;
  type?: string;
  disabled?: boolean;
  readOnly?: boolean;
  showPicker?: () => void;
};

export function shouldOpenDatePicker(target: unknown, pointerType?: string): target is DateFieldLike & { showPicker: () => void } {
  const input = target as DateFieldLike | null;
  if (!input || input.tagName !== "INPUT") return false;
  if (!(DATE_FIELD_TYPES as readonly string[]).includes(String(input.type))) return false;
  if (input.disabled || input.readOnly) return false;
  if (pointerType === "touch") return false;
  return typeof input.showPicker === "function";
}

export function openDatePickerOnClick(event: { target: unknown; pointerType?: string }) {
  if (!shouldOpenDatePicker(event.target, event.pointerType)) return;
  try {
    event.target.showPicker();
  } catch {
    // Already open, or the browser refuses: the field still takes typing.
  }
}
