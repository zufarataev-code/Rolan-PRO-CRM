import { INTAKE_SERVICES } from "./quick-project";

/** The price list the fast order shows as cards. Costs stay out: a manager sells at the client price. */

export type MenuOffering = {
  id: string;
  name: string;
  direction: string;
  unit: string;
  price: number;
  filmIds: string[];
  noFilm: boolean;
};

export type MenuFilm = { id: string; name: string; category: string };

const text = (value: unknown) => String(value ?? "").trim();

export function readServiceMenu(settings: { serviceOfferings?: unknown; catalog?: unknown } | undefined) {
  const offerings = (Array.isArray(settings?.serviceOfferings) ? settings.serviceOfferings : [])
    .map((item) => item as Record<string, unknown>)
    .filter((item) => item.active !== false && text(item.id) && text(item.name))
    .map((item): MenuOffering => ({
      id: text(item.id),
      name: text(item.name),
      direction: text(item.direction),
      unit: text(item.unit) || "sqft",
      price: Math.max(0, Number(item.pricePerSqft) || 0),
      filmIds: item.noFilm === true ? [] : (Array.isArray(item.filmIds) ? item.filmIds.map((id) => text(id)).filter(Boolean) : []),
      noFilm: item.noFilm === true,
    }));
  const films = (Array.isArray(settings?.catalog) ? settings.catalog : [])
    .map((item) => item as Record<string, unknown>)
    .filter((item) => item.archived !== true && text(item.id))
    .map((item): MenuFilm => ({
      id: text(item.id),
      name: [text(item.brand), text(item.series), text(item.model) || text(item.name)].filter(Boolean).join(" ") || text(item.id),
      category: text(item.category),
    }));
  return {
    directions: INTAKE_SERVICES.map((item) => ({ id: item.id, title: item.title, category: item.category })),
    offerings,
    films,
  };
}

/** Offerings of one direction. The direction id on a card is solar_film; the price list says solar. */
export function offeringsForDirection(offerings: MenuOffering[], directionId: string) {
  const key = INTAKE_SERVICES.find((item) => item.id === directionId)?.category ?? directionId;
  return offerings.filter((item) => item.direction === key || item.direction === directionId);
}

export function filmsForOffering(films: MenuFilm[], offering: MenuOffering) {
  if (offering.noFilm) return [];
  if (offering.filmIds.length) {
    const ids = new Set(offering.filmIds);
    return films.filter((film) => ids.has(film.id));
  }
  return films.filter((film) => film.category && film.category === offering.direction);
}
