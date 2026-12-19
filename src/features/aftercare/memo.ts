// Owner, 2026-12-19 (voice): «когда закрываем заказ, клиентам автоматически отправлять инструкцию по уходу».
// Reason: a client wrote the same day «we weren't given aftercare instructions — when can we open the door?
// Does it take 24 hrs to dry?».
//
// One text for every place the client sees it: the SMS, the email and the public page /care.
// Client-facing text is English only (Owner, 2026-12-17). Pure functions, no database.
//
// Lines marked «confirm» in OWNER_TO_CONFIRM are our best general guidance, not a manufacturer's
// sheet: the owner checks them before the release.

export type AftercareFilm = "solar" | "privacy" | "decorative" | "safety" | "smart";

export const AFTERCARE_FILMS: AftercareFilm[] = ["solar", "privacy", "decorative", "safety", "smart"];

const FILM_TITLE: Record<AftercareFilm, string> = {
  solar: "Solar film",
  privacy: "Privacy film",
  decorative: "Decorative film",
  safety: "Safety film",
  smart: "Smart film",
};

/** Directions of the working CRM (measureScope keys) and short names, in any case and order. */
const FILM_ALIASES: Record<string, AftercareFilm> = {
  solar: "solar",
  solar_film: "solar",
  privacy: "privacy",
  privacy_film: "privacy",
  decorative: "decorative",
  decorative_film: "decorative",
  safety: "safety",
  security: "safety",
  protective: "safety",
  protective_film: "safety",
  smart: "smart",
  smart_film: "smart",
  pdlc: "smart",
};

/** «solar_film, protective_film» → ["solar", "safety"]. Unknown words are dropped; nothing known = solar. */
export function normalizeAftercareFilms(raw: unknown): AftercareFilm[] {
  const words = Array.isArray(raw) ? raw : String(raw ?? "").split(/[\s,;|]+/);
  const found = new Set<AftercareFilm>();
  for (const word of words) {
    const film = FILM_ALIASES[String(word ?? "").trim().toLowerCase()];
    if (film) found.add(film);
  }
  const films = AFTERCARE_FILMS.filter((film) => found.has(film));
  return films.length ? films : ["solar"];
}

/** Window films that are installed with water and dry on the glass (everything but smart film). */
function hasWetFilm(films: AftercareFilm[]) {
  return films.some((film) => film !== "smart");
}

export type AftercareSection = { title: string; points: string[] };

/** The guide as sections, for the page and the email. */
export function aftercareSections(rawFilms: unknown): AftercareSection[] {
  const films = normalizeAftercareFilms(rawFilms);
  const sections: AftercareSection[] = [];
  if (hasWetFilm(films)) {
    const safety = films.includes("safety");
    sections.push({
      title: "The first days",
      points: [
        "The film is drying on the glass. A light haze, a milky look or small water bubbles are normal. They go away on their own in 2 to 4 weeks" +
          (safety ? " (thick safety film can take up to 6 weeks)" : "") +
          ". In cool or cloudy weather it takes longer, in sun it is faster.",
        "Please don't press, push or try to squeeze the bubbles out.",
        "You can open and close doors and windows right away, gently. For the first 3 days don't slam them, and don't touch, pick at or rub the film edges.",
        "Keep blinds, curtains and furniture from rubbing against the film while it dries.",
      ],
    });
    sections.push({
      title: "Cleaning",
      points: [
        "Don't clean the glass with film for 30 days.",
        "After 30 days, use a soft microfiber cloth or a rubber squeegee with mild soapy water or an ammonia-free glass cleaner.",
        "Never use ammonia or vinegar cleaners, abrasive pads, scrapers, razor blades or anything sharp on the film.",
        "Don't put stickers, tape or suction cups on the film.",
      ],
    });
  }
  if (films.includes("safety")) {
    sections.push({
      title: FILM_TITLE.safety,
      points: [
        "Where we sealed the film edges to the frame with silicone, don't touch the silicone for 48 hours while it cures.",
        "Safety film holds broken glass together. If a pane is ever hit or cracked, call us before you remove anything.",
      ],
    });
  }
  if (films.includes("privacy")) {
    sections.push({
      title: FILM_TITLE.privacy,
      points: [
        "Mirror and reflective films give privacy in daylight. At night, with the lights on inside, people outside can see in, so close the blinds for night privacy.",
      ],
    });
  }
  if (films.includes("decorative")) {
    sections.push({
      title: FILM_TITLE.decorative,
      points: [
        "Frosted and patterned film can show water marks while it dries. They fade as the film dries.",
        "After 30 days, wipe it with a damp soft cloth and dry it. Fingerprints wipe off the same way.",
      ],
    });
  }
  if (films.includes("smart")) {
    sections.push({
      title: FILM_TITLE.smart,
      points: [
        "Switch the film only with the remote, the wall switch or the app.",
        "Keep the power supply and its wires dry, and don't unplug or open them.",
        "Don't clean the film for the first 7 days.",
        "To clean it, spray the cleaner on a soft microfiber cloth, never on the film, and keep liquid away from the film edges and the wiring.",
        "Use only mild soapy water or an ammonia-free cleaner. No alcohol, solvents, abrasive pads or anything sharp, and don't press hard.",
        "A slight haze when the film is clear, mostly seen at an angle, is normal for smart film.",
        "If a section stops switching, don't open the power box. Call us.",
      ],
    });
  }
  sections.push({
    title: "Questions",
    points: ["If anything looks wrong after the drying time, or you have a question, just reply to our message and we'll help."],
  });
  return sections;
}

/** The address of the public guide for these films. */
export function aftercareUrl(baseUrl: string, rawFilms: unknown) {
  const base = String(baseUrl || "").replace(/\/+$/, "");
  return `${base}/care?film=${normalizeAftercareFilms(rawFilms).join(",")}`;
}

/**
 * The visual care guide (Owner, 2026-12-19: «сначала в PDF формате визуал, в виде презентации»):
 * one PDF for every film type, in public/guides. The SMS and the email link to it.
 */
export const AFTERCARE_GUIDE_PDF_PATH = "/guides/rolanpro-film-care-guide.pdf";

export function aftercarePdfUrl(baseUrl: string) {
  return `${String(baseUrl || "").replace(/\/+$/, "")}${AFTERCARE_GUIDE_PDF_PATH}`;
}

/** A short SMS: the three things people ask on day one, and the link to the full guide. */
export function aftercareSms(input: { films: unknown; orderNo?: string | null; url: string; pdfUrl?: string | null }) {
  const films = normalizeAftercareFilms(input.films);
  const order = input.orderNo ? ` (${input.orderNo})` : "";
  const tips: string[] = [];
  if (hasWetFilm(films)) {
    tips.push("don't clean the glass for 30 days");
    tips.push(films.includes("safety") ? "light haze or small water bubbles are normal and clear in 2-6 weeks" : "light haze or small water bubbles are normal and clear in 2-4 weeks");
    tips.push("doors are fine to use gently, just don't slam them or touch the film edges for 3 days");
  }
  if (films.includes("smart")) {
    tips.push("smart film: no cleaning for 7 days, keep the power supply dry, never spray liquid on the film");
  }
  return `Rolan PRO: your window film is installed${order}. Care tips: ${tips.join("; ")}. Care guide: ${input.pdfUrl || input.url}`;
}

/** The whole guide as a plain-text email. */
export function aftercareEmail(input: { films: unknown; clientName?: string | null; orderNo?: string | null; url: string; pdfUrl?: string | null }) {
  const name = String(input.clientName ?? "").trim();
  const order = input.orderNo ? ` for project ${input.orderNo}` : "";
  const sections = aftercareSections(input.films)
    .map((section) => `${section.title}\n${section.points.map((point) => `- ${point}`).join("\n")}`)
    .join("\n\n");
  const guide = input.pdfUrl ? `Your care guide (PDF): ${input.pdfUrl}\n` : "";
  return {
    subject: `Caring for your new window film${input.orderNo ? ` - ${input.orderNo}` : ""}`,
    body: `${name ? `Hi ${name},` : "Hello,"}\n\nThank you for choosing Rolan PRO. Your installation${order} is done. Here is how to care for the film so it dries clear and lasts.\n\n${sections}\n\n${guide}The same guide online: ${input.url}\n\nRolan PRO`,
  };
}

export function aftercareTitle(rawFilms: unknown) {
  const films = normalizeAftercareFilms(rawFilms);
  return films.length === 1 ? `${FILM_TITLE[films[0]]} care` : "Window film care";
}

/** What the owner checks before the release (shown in the PR, not to clients). */
export const OWNER_TO_CONFIRM = [
  "Drying: 2-4 weeks for solar, privacy and decorative film; up to 6 weeks for thick safety film.",
  "Doors and windows: use gently from day one, no slamming and no touching the edges for 3 days (instead of «keep closed for 24 hours»).",
  "Safety film silicone: don't touch for 48 hours.",
  "Smart film: no cleaning for 7 days; no alcohol cleaners.",
];
