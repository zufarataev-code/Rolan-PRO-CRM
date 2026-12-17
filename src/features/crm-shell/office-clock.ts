/** Company hours in Los Angeles. Change the numbers here to move the workday. */
export const OFFICE_HOURS = { startHour: 8, endHour: 17, timeZone: "America/Los_Angeles" } as const;

export type Workday = {
  clock: string;
  phase: "before" | "open" | "after";
  label: string;
  /** 0 before the day starts, 1 after it ends, otherwise the share of the day already gone. */
  progress: number;
};

export function laClock(now: Date, timeZone: string = OFFICE_HOURS.timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return { hour, minute, clock: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}

export function workdayStatus(now: Date, hours: { startHour: number; endHour: number; timeZone: string } = OFFICE_HOURS): Workday {
  const { hour, minute, clock } = laClock(now, hours.timeZone);
  const at = hour * 60 + minute;
  const start = hours.startHour * 60;
  const end = hours.endHour * 60;
  if (at < start) return { clock, phase: "before", label: "до начала", progress: 0 };
  if (at >= end) return { clock, phase: "after", label: "день завершён", progress: 1 };
  const left = end - at;
  return { clock, phase: "open", label: `осталось ${Math.floor(left / 60)}ч ${left % 60}м`, progress: (at - start) / (end - start) };
}
