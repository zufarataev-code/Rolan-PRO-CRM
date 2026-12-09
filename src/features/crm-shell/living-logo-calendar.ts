export type LivingLogoSeason = "regular" | "winter" | "halloween" | "independence";

const californiaCalendar = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  month: "numeric",
  day: "numeric",
});

export function livingLogoSeason(now = new Date()): LivingLogoSeason {
  const parts = californiaCalendar.formatToParts(now);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);

  if (month === 12 || (month === 1 && day <= 7)) return "winter";
  if (month === 10 && day >= 24) return "halloween";
  if (month === 7 && day === 4) return "independence";
  return "regular";
}
