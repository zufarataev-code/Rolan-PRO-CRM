/**
 * Address type-ahead for the /crm shell forms.
 *
 * Owner, 2026-12-17 (adding a project on a call): «Адрес проекта… триста шестьдесят четыре… У нас умный поиск
 * опять не работает». Since 2026-12-14 «Новый проект» opens the short form in quick-project-button.tsx, and
 * its address was a plain box — the working CRM's address search (rolanpro-crm-cloud.html,
 * findAddressSuggestions) stayed behind in the old form.
 *
 * The same free search as the working CRM, no paid key: Photon (OpenStreetMap) inside California, nearest to
 * the office first, then Nominatim inside California, then Nominatim for the whole country when California
 * has nothing for the text (owner, 2026-12-06: «сначала ЛА и окрестности… чтобы он быстро реагировал»).
 */

/** The standard US address card: line 1 number + street, line 2 apt/suite, then city, state, ZIP. */
export type AddressParts = { street: string; unit: string; city: string; state: string; zip: string };

export const EMPTY_ADDRESS_PARTS: AddressParts = { street: "", unit: "", city: "", state: "", zip: "" };

export type AddressSuggestion = AddressParts & {
  address: string;
  main: string;
  secondary: string;
  lat: number | null;
  lon: number | null;
};

export const CALIFORNIA_BOX = { west: -124.48, south: 32.53, east: -114.13, north: 42.01 } as const;
/** Los Angeles — the office area, used when nothing else says where to look first. */
export const DEFAULT_SEARCH_CENTER = { lat: 34.0522, lon: -118.2437 } as const;
export const MIN_ADDRESS_QUERY = 3;

const US_STATE_ABBR: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT",
  delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI",
  minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC",
  "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "district of columbia": "DC",
};

export function stateCode(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  return US_STATE_ABBR[raw.toLowerCase()] ?? raw;
}

/** «364 Hampshire Rd, Westlake Village, CA 91361» (with «Apt 2» after the street when there is one). */
export function formatAddress(street: string, city: string, state: string, zip: string, unit = ""): string {
  const tail = [state, zip].map((part) => part.trim()).filter(Boolean).join(" ");
  return [street, unit, city, tail].map((part) => part.trim()).filter(Boolean).join(", ");
}

export function joinAddress(parts: Partial<AddressParts>): string {
  return formatAddress(parts.street ?? "", parts.city ?? "", stateCode(parts.state ?? ""), parts.zip ?? "", parts.unit ?? "");
}

const UNIT_WORD = /^(apt|apartment|unit|suite|ste|#|rm|room|fl|floor|bldg|building|spc|space|lot)\b\.?\s*#?\s*/i;

const STREET_SUFFIX = new Set([
  "st", "street", "ave", "avenue", "av", "blvd", "boulevard", "rd", "road", "dr", "drive", "ln", "lane", "way", "pl", "place",
  "ct", "court", "cir", "circle", "ter", "terrace", "pkwy", "parkway", "hwy", "highway", "trl", "trail", "sq", "square",
  "plz", "plaza", "aly", "alley", "row", "walk", "loop", "path", "crst", "crest", "cyn", "canyon", "vw", "view", "pt", "point",
]);

function cleanUnit(value: string): string {
  const raw = value.trim().replace(/\s+/g, " ");
  if (!raw) return "";
  if (raw.startsWith("#")) return `#${raw.slice(1).trim()}`;
  const match = raw.match(UNIT_WORD);
  if (!match) return raw;
  const word = match[1].toLowerCase();
  const rest = raw.slice(match[0].length).trim();
  const label = word === "apartment" || word === "apt" ? "Apt" : word === "suite" || word === "ste" ? "Suite" : word === "unit" ? "Unit"
    : word.charAt(0).toUpperCase() + word.slice(1);
  return rest ? `${label} ${rest}` : label;
}

/**
 * Lays a one-line address out on the card: «364 Hampshire Rd Apt 2, Westlake Village, CA 91361, USA»
 * → street «364 Hampshire Rd», unit «Apt 2», city «Westlake Village», state «CA», ZIP «91361».
 * A part the text does not have stays empty; nothing typed is dropped (an unreadable text stays the street).
 */
export function splitAddress(text: string): AddressParts {
  let raw = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return { ...EMPTY_ADDRESS_PARTS };
  raw = raw.replace(/,?\s*(USA|U\.S\.A\.|United States( of America)?|US)\s*$/i, "").trim();
  const segments = raw.split(",").map((part) => part.trim()).filter(Boolean);
  let zip = "";
  let state = "";
  let city = "";
  let unit = "";
  // The end: «CA 91361», «California 91361», «CA», «91361» or «Westlake Village CA 91361».
  if (segments.length > 1) {
    let last = segments[segments.length - 1];
    const zipMatch = last.match(/\b(\d{5})(?:-(\d{4}))?\s*$/);
    if (zipMatch) {
      zip = zipMatch[2] ? `${zipMatch[1]}-${zipMatch[2]}` : zipMatch[1];
      last = last.slice(0, zipMatch.index).trim();
    }
    const fullState = Object.keys(US_STATE_ABBR).sort((a, b) => b.length - a.length).find((name) => new RegExp(`(^|\\s)${name}$`, "i").test(last));
    const codeMatch = last.match(/(^|\s)([A-Za-z]{2})$/);
    if (fullState) {
      state = US_STATE_ABBR[fullState];
      last = last.slice(0, last.length - fullState.length).trim();
    } else if (codeMatch && Object.values(US_STATE_ABBR).includes(codeMatch[2].toUpperCase())) {
      state = codeMatch[2].toUpperCase();
      last = last.slice(0, last.length - 2).trim();
    }
    if (zip || state) {
      segments.pop();
      if (last) city = last;
      else if (segments.length > 1) city = segments.pop() ?? "";
    } else if (segments.length > 1) {
      city = segments.pop() ?? "";
    }
  }
  // No commas: «364 North McCadden Place Los Angeles CA 90004». The city starts after the street's last
  // suffix word (Place, St, Blvd…); without one the line stays the street and only the state and ZIP come out.
  if (segments.length === 1) {
    const one = segments[0].match(/^(.*\S)\s+([A-Za-z]{2})(?:\s+(\d{5})(?:-(\d{4}))?)?$/);
    if (one && Object.values(US_STATE_ABBR).includes(one[2].toUpperCase()) && /^\d/.test(one[1])) {
      state = one[2].toUpperCase();
      zip = one[3] ? (one[4] ? `${one[3]}-${one[4]}` : one[3]) : "";
      const words = one[1].split(" ");
      let cut = -1;
      for (let i = words.length - 2; i >= 1; i--) {
        if (STREET_SUFFIX.has(words[i].replace(/\.$/, "").toLowerCase())) { cut = i; break; }
      }
      if (cut > 0) {
        segments[0] = words.slice(0, cut + 1).join(" ");
        city = words.slice(cut + 1).join(" ");
        const unitFirst = city.match(/^((?:apt|apartment|unit|suite|ste)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)\s+(.+)$/i);
        if (unitFirst) {
          segments[0] = `${segments[0]} ${unitFirst[1]}`;
          city = unitFirst[2];
        }
      } else {
        segments[0] = one[1];
      }
    }
  }
  let street = segments.shift() ?? "";
  const unitSegments = segments.filter((part) => UNIT_WORD.test(part));
  if (unitSegments.length) unit = cleanUnit(unitSegments[0]);
  const leftover = segments.filter((part) => !unitSegments.includes(part));
  if (!unit) {
    const inline = street.match(/\s+((?:apt|apartment|unit|suite|ste)\b\.?\s*#?\s*[\w-]+|#\s*[\w-]+)$/i);
    if (inline) {
      unit = cleanUnit(inline[1]);
      street = street.slice(0, inline.index).trim();
    }
  }
  if (leftover.length && !city) city = leftover.pop() ?? "";
  if (leftover.length) street = [street, ...leftover].join(", ");
  return { street, unit, city, state, zip };
}

function num(value: unknown): number | null {
  const n = typeof value === "string" ? Number.parseFloat(value) : typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

export function distanceKm(item: { lat: number | null; lon: number | null }, center: { lat: number; lon: number } = DEFAULT_SEARCH_CENTER): number {
  if (item.lat == null || item.lon == null) return Number.POSITIVE_INFINITY;
  const rad = (v: number) => (v * Math.PI) / 180;
  const a = Math.sin(rad(item.lat - center.lat) / 2) ** 2
    + Math.cos(rad(center.lat)) * Math.cos(rad(item.lat)) * Math.sin(rad(item.lon - center.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export function photonUrl(query: string, center: { lat: number; lon: number } = DEFAULT_SEARCH_CENTER): string {
  const b = CALIFORNIA_BOX;
  return `https://photon.komoot.io/api/?limit=10&lang=en&osm_tag=!boundary&q=${encodeURIComponent(query)}`
    + `&lat=${center.lat}&lon=${center.lon}&bbox=${b.west},${b.south},${b.east},${b.north}`;
}

export function nominatimUrl(query: string, californiaOnly: boolean): string {
  const b = CALIFORNIA_BOX;
  const box = californiaOnly ? `&viewbox=${b.west},${b.north},${b.east},${b.south}&bounded=1` : "";
  return `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&countrycodes=us&accept-language=en${box}&q=${encodeURIComponent(query)}`;
}

type PhotonFeature = { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> };

export function fromPhoton(feature: PhotonFeature): AddressSuggestion | null {
  const p = feature?.properties ?? {};
  if (String(p.countrycode ?? "").toUpperCase() !== "US") return null;
  const coords = Array.isArray(feature?.geometry?.coordinates) ? (feature.geometry?.coordinates as unknown[]) : [];
  const streetName = String(p.street ?? (p.type === "street" ? p.name ?? "" : ""));
  const street = [p.housenumber, streetName].map((v) => String(v ?? "").trim()).filter(Boolean).join(" ");
  if (!street) return null;
  const city = String(p.city ?? p.town ?? p.village ?? p.locality ?? p.district ?? p.county ?? "");
  const state = stateCode(p.state);
  const zip = String(p.postcode ?? "");
  return {
    address: formatAddress(street, city, state, zip),
    main: street,
    secondary: [city, state, zip].filter(Boolean).join(", "),
    street, unit: "", city, state, zip,
    lat: num(coords[1]), lon: num(coords[0]),
  };
}

type NominatimItem = { lat?: unknown; lon?: unknown; display_name?: unknown; name?: unknown; address?: Record<string, unknown> };

export function fromNominatim(item: NominatimItem): AddressSuggestion | null {
  const a = item?.address ?? {};
  const road = String(a.road ?? a.pedestrian ?? a.footway ?? a.residential ?? a.path ?? "");
  const street = [a.house_number, road].map((v) => String(v ?? "").trim()).filter(Boolean).join(" ");
  const city = String(a.city ?? a.town ?? a.village ?? a.hamlet ?? a.suburb ?? a.county ?? "");
  const state = stateCode(a.state_code ?? a.state);
  const zip = String(a.postcode ?? "");
  const unit = cleanUnit(String(a.unit ?? a.subpremise ?? ""));
  const address = formatAddress(street, city, state, zip, unit) || String(item?.display_name ?? "");
  if (!address) return null;
  return {
    address,
    main: street || String(item?.name ?? "") || address,
    secondary: [city, state, zip].filter(Boolean).join(", ") || String(item?.display_name ?? ""),
    street, unit, city, state, zip,
    lat: num(item?.lat), lon: num(item?.lon),
  };
}

/** One line per address, California first, nearest to the office first, six at most. */
export function rankSuggestions(items: Array<AddressSuggestion | null>, californiaOnly: boolean, center = DEFAULT_SEARCH_CENTER): AddressSuggestion[] {
  const seen = new Set<string>();
  return items
    .filter((item): item is AddressSuggestion => Boolean(item?.address))
    .filter((item) => !californiaOnly || item.state === "CA")
    .filter((item) => {
      const key = item.address.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => distanceKm(a, center) - distanceKm(b, center))
    .slice(0, 6);
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

async function getJson(fetcher: Fetcher, url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetcher(url, { headers: { Accept: "application/json", "Accept-Language": "en" }, signal });
  if (!response.ok) throw new Error(`address search ${response.status}`);
  return response.json();
}

const cache = new Map<string, AddressSuggestion[]>();

/**
 * Photon in California → Nominatim in California → Nominatim in the US. A service that fails or is slow
 * does not stop the next one; nothing found gives an empty list (the person can still type the address).
 */
export async function findAddressSuggestions(query: string, options: { fetcher?: Fetcher; signal?: AbortSignal } = {}): Promise<AddressSuggestion[]> {
  const q = query.trim();
  if (q.length < MIN_ADDRESS_QUERY) return [];
  const key = q.toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  const fetcher = options.fetcher ?? ((url, init) => fetch(url, init));
  const steps: Array<() => Promise<AddressSuggestion[]>> = [
    async () => {
      const body = (await getJson(fetcher, photonUrl(q), options.signal)) as { features?: PhotonFeature[] };
      return rankSuggestions((body?.features ?? []).map(fromPhoton), true);
    },
    async () => rankSuggestions(((await getJson(fetcher, nominatimUrl(q, true), options.signal)) as NominatimItem[] ?? []).map(fromNominatim), true),
    async () => rankSuggestions(((await getJson(fetcher, nominatimUrl(q, false), options.signal)) as NominatimItem[] ?? []).map(fromNominatim), false),
  ];
  for (const step of steps) {
    if (options.signal?.aborted) return [];
    try {
      const found = await step();
      if (found.length) {
        cache.set(key, found);
        if (cache.size > 200) cache.delete(cache.keys().next().value as string);
        return found;
      }
    } catch (error) {
      if (options.signal?.aborted) return [];
      console.warn("address search step failed", error);
    }
  }
  return [];
}
