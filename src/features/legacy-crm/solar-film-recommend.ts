/**
 * Solar-film recommendation rules. Edit this table to tune the measurer hint.
 * The browser copy lives in private/legacy/production-stages.js as
 * SOLAR_FILM_RECOMMEND_RULES and must stay the same.
 *
 * Sources used for the defaults:
 * - 3M Glass Checklist (2019): dark films on double-pane glass need review;
 *   wired glass has no breakage warranty; large panes and metal frames add stress.
 * - LLumar Film-to-Glass: only films inside the glass/exposure limit; Low-E
 *   glass holds heat, so sun-facing Low-E plus a dark film is a thermal-stress risk.
 * - Solar Gard Film-to-Glass: Low-E insulated glass needs a film matched to that coating.
 * - Rolan PRO catalog notes for Magnitronic Solar Prime SP-5% … SP-70%.
 */

export type SolarFilmRecommendRules = typeof SOLAR_FILM_RECOMMEND_RULES;

export const SOLAR_FILM_RECOMMEND_RULES = {
  hotSides: ["S", "SE", "SW", "W"],
  darkVltMax: 25,
  mediumVltMax: 45,
  lowEHotMinVlt: 50,
  iguHotMinVlt: 35,
  tintedMinVlt: 35,
  largePaneSqft: 35,
  goals: {
    "Heat reduction": "tser",
    "Energy savings": "tser",
    "Glare reduction": "lowVlt",
    "Daytime privacy": "lowVlt",
    "UV protection": "safe",
    "Fade protection": "safe",
  } as Record<string, "tser" | "lowVlt" | "safe">,
  knownFilms: [
    { match: ["SP-5%", "SP-5", "MP05", "SP05"], vlt: 5.7, tser: 93.3 },
    { match: ["SP-15%", "SP-15", "MP15", "SP15"], vlt: 14, tser: 88.5 },
    { match: ["SP-20%", "SP-20", "MP20", "SP20"], vlt: 23.5, tser: 83.2 },
    { match: ["SP-35%", "SP-35", "MP35", "SP35"], vlt: 35.5, tser: 77.1 },
    { match: ["SP-50%", "SP-50", "MP50", "SP50"], vlt: 58.1, tser: 68.2 },
    { match: ["SP-70%", "SP-70", "MP70", "SP70"], vlt: 68, tser: 63.6 },
  ],
};

export type SolarRecommendFilm = {
  id: string;
  brand?: string | null;
  model?: string | null;
  modelCode?: string | null;
  productName?: string | null;
  category?: string | null;
  vlt?: number | null;
  tser?: number | null;
  archived?: boolean | null;
};

export type SolarRecommendWindow = {
  measureScope?: string | null;
  glassType?: string | null;
  glassConstruction?: string | null;
  glassTreatment?: string | null;
  glassLowE?: boolean | null;
  glassTinted?: boolean | null;
  orientation?: string | null;
  frameType?: string | null;
  width?: number | null;
  height?: number | null;
  qty?: number | null;
  solar?: { goal?: string | null } | null;
};

export type SolarFilmChoice = {
  id: string;
  label: string;
  vlt: number | null;
  tser: number | null;
};

export type SolarFilmRecommendation = {
  ready: boolean;
  primary: SolarFilmChoice | null;
  alternatives: SolarFilmChoice[];
  reason: string;
  warnings: string[];
};

function filmText(film: SolarRecommendFilm) {
  return `${film.brand || ""} ${film.productName || ""} ${film.model || ""} ${film.modelCode || ""}`.toUpperCase();
}

export function solarFilmSpecs(film: SolarRecommendFilm, rules = SOLAR_FILM_RECOMMEND_RULES) {
  const text = filmText(film);
  const known = [...rules.knownFilms]
    .sort((a, b) => Math.max(...b.match.map((token) => token.length)) - Math.max(...a.match.map((token) => token.length)))
    .find((row) => row.match.some((token) => text.includes(token.toUpperCase())));
  const named = text.match(/(\d+(?:\.\d+)?)\s*%/) || text.match(/(?:SP|MP|ATR|SELECT|NRE)?\s*0?(\d{1,2})(?:\s|$)/);
  const namedVlt = named ? Number(named[1]) : null;
  const shade = namedVlt != null && namedVlt >= 5 && namedVlt <= 80 ? namedVlt : null;
  const vlt = film.vlt != null && Number.isFinite(Number(film.vlt)) ? Number(film.vlt) : known?.vlt ?? shade;
  const tser = film.tser != null && Number.isFinite(Number(film.tser)) ? Number(film.tser) : known?.tser ?? null;
  return { vlt, tser };
}

function glassFlags(win: SolarRecommendWindow) {
  const legacy = String(win.glassType || "");
  const construction = win.glassConstruction
    || (/triple pane/i.test(legacy) ? "triple_pane_igu"
      : /double pane|IGU/i.test(legacy) ? "double_pane_igu"
        : /single pane/i.test(legacy) ? "single_pane"
          : "unknown");
  const treatment = win.glassTreatment
    || (/tempered/i.test(legacy) ? "tempered"
      : /laminated/i.test(legacy) ? "laminated"
        : /wired/i.test(legacy) ? "wired"
          : "unknown");
  return {
    construction,
    treatment,
    lowE: win.glassLowE ?? /Low-E/i.test(legacy),
    tinted: win.glassTinted ?? /Tinted/i.test(legacy),
    known: construction !== "unknown" || treatment !== "unknown" || Boolean(win.glassLowE) || Boolean(win.glassTinted) || Boolean(legacy && !/unknown/i.test(legacy)),
  };
}

function filmLabel(film: SolarRecommendFilm) {
  return [film.brand, film.productName, film.model || film.modelCode].filter(Boolean).join(" ") || film.id;
}

function choice(film: SolarRecommendFilm, rules = SOLAR_FILM_RECOMMEND_RULES): SolarFilmChoice {
  const specs = solarFilmSpecs(film, rules);
  return { id: film.id, label: filmLabel(film), vlt: specs.vlt, tser: specs.tser };
}

function blockedReason(film: SolarRecommendFilm, win: SolarRecommendWindow, rules = SOLAR_FILM_RECOMMEND_RULES) {
  const glass = glassFlags(win);
  const specs = solarFilmSpecs(film, rules);
  const vlt = specs.vlt ?? 50;
  const hot = rules.hotSides.includes(String(win.orientation || ""));
  if (glass.construction === "triple_pane_igu") return "тройной стеклопакет: внутреннюю плёнку не рекомендуем";
  if (glass.treatment === "wired") return "армированное стекло: сначала проверка, не обычная внутренняя плёнка";
  if (glass.construction === "double_pane_igu" && vlt <= 15) {
    return "тёмная плёнка на стеклопакете даёт риск термошока";
  }
  if (glass.construction === "double_pane_igu" && hot && vlt < rules.iguHotMinVlt) {
    return "на юг/запад стеклопакету нужна более светлая плёнка";
  }
  if ((glass.lowE || glass.tinted) && hot && vlt < rules.lowEHotMinVlt) {
    return "Low-E или тонировка на солнечной стороне: тёмная поглощающая плёнка перегревает стекло";
  }
  if ((glass.lowE || glass.tinted) && vlt < rules.tintedMinVlt) {
    return "на Low-E или тонированном стекле тёмная плёнка слишком сильно поглощает тепло";
  }
  if (glass.treatment !== "tempered" && vlt <= 10) {
    return "SP-5% только на закалённое одинарное стекло";
  }
  return "";
}

function scoreFilm(film: SolarRecommendFilm, goal: string, rules = SOLAR_FILM_RECOMMEND_RULES) {
  const specs = solarFilmSpecs(film, rules);
  const mode = rules.goals[goal] || "tser";
  if (mode === "lowVlt") return -(specs.vlt ?? 50);
  if (mode === "safe") return specs.vlt ?? 50;
  return specs.tser ?? (100 - (specs.vlt ?? 50));
}

export function recommendSolarFilm(
  win: SolarRecommendWindow,
  catalog: SolarRecommendFilm[],
  rules = SOLAR_FILM_RECOMMEND_RULES,
): SolarFilmRecommendation {
  const warnings: string[] = [];
  const glass = glassFlags(win);
  const orientation = String(win.orientation || "");
  const goal = String(win.solar?.goal || "");
  const hot = rules.hotSides.includes(orientation);
  const area = ((Number(win.width) || 0) * (Number(win.height) || 0) * Math.max(1, Number(win.qty) || 1)) / 645.16;
  if (!glass.known) warnings.push("Сначала укажите стекло: одинарное или пакет, Low-E, тонировка.");
  if (!orientation) warnings.push("Укажите сторону фасада: от неё зависит нагрев.");
  if (glass.construction === "triple_pane_igu") warnings.push("Тройной стеклопакет: внутреннюю плёнку обычно не ставят.");
  if (glass.treatment === "wired") warnings.push("Армированное стекло легко трескается от нагрева.");
  if (glass.treatment === "laminated") warnings.push("Ламинированное стекло: перед установкой нужна проверка.");
  if ((glass.lowE || glass.construction.includes("igu")) && hot) {
    warnings.push("Риск термошока: тёмная поглощающая плёнка на пакете или Low-E, если окно смотрит на юг или запад.");
  }
  if (area >= rules.largePaneSqft) warnings.push("Большое стекло: производитель просит проверить термонапряжение.");
  if (/steel|aluminum|concrete/i.test(String(win.frameType || ""))) {
    warnings.push("Металлическая или бетонная рама усиливает краевое напряжение.");
  }

  const films = catalog.filter((film) => film && !film.archived && (!film.category || /solar|солнц/i.test(String(film.category))));
  const allowed = films
    .map((film) => ({ film, block: blockedReason(film, win, rules) }))
    .filter((row) => !row.block)
    .sort((a, b) => scoreFilm(b.film, goal, rules) - scoreFilm(a.film, goal, rules));

  if (!allowed.length) {
    return {
      ready: false,
      primary: null,
      alternatives: [],
      reason: "В каталоге нет безопасной солнцезащитной плёнки для этого стекла. Выберите вручную после проверки.",
      warnings,
    };
  }

  const primary = choice(allowed[0].film, rules);
  const alternatives = allowed.slice(1, 3).map((row) => choice(row.film, rules));
  const goalText = goal ? ` Цель клиента: ${goal}.` : "";
  const glassText = glass.known ? "стекло и сторона фасада учтены" : "стекло ещё не подтверждено, выбран осторожный вариант";
  return {
    ready: glass.known && Boolean(orientation),
    primary,
    alternatives,
    reason: `${primary.label}: ${glassText}.${goalText} Плёнку можно сменить вручную.`,
    warnings,
  };
}
