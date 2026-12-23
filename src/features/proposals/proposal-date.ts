/** Proposal dates follow the office calendar, so the server and the client's browser print the same day. */
export function formatProposalDate(value: string | null | undefined, language: "en" | "ru" = "en") {
  if (!value) {
    return language === "ru" ? "не указано" : "Not specified";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return language === "ru" ? "не указано" : "Not specified";
  }

  return new Intl.DateTimeFormat(language === "ru" ? "ru-RU" : "en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Los_Angeles",
  }).format(date);
}
