/**
 * Owner, 2026-12-18: «в КП встречаются русские слова… КП должен быть только в английском варианте.
 * Мы в США». The CRM is kept in Russian (room names typed by the measurer, service names, titles),
 * and those words reached the client's page. Everything the public proposal sends is passed through
 * here: known words are translated, and a text that still has Cyrillic letters is replaced by a
 * neutral English fallback, never shown as is. The Russian fields (*_ru) are left for the manager's
 * own check of the page.
 */

const CYRILLIC = /\p{Script=Cyrillic}/u;

// Whole phrases first, then single words. Lower-case Russian → English.
export const CLIENT_ENGLISH_PHRASES: Array<[RegExp, string]> = [
  [/смарт[- ]?пл[её]нк[аиуе]?/giu, "Smart Film"],
  [/солнцезащитн\p{L}* пл[её]нк\p{L}*/giu, "Solar Window Film"],
  [/защитн\p{L}* пл[её]нк\p{L}*/giu, "Safety and Security Film"],
  [/декоративн\p{L}* пл[её]нк\p{L}*/giu, "Decorative Window Film"],
  [/блок\p{L}* питани\p{L}*/giu, "Power Supply"],
  [/схем\p{L}* подключени\p{L}*/giu, "Wiring Diagram"],
  [/пульт\p{L}* (?:управлени\p{L}*|ду)/giu, "Remote Control"],
  [/голосов\p{L}* управлени\p{L}*/giu, "Voice Control"],
  [/расширенн\p{L}* гаранти\p{L}*/giu, "Extended Warranty"],
  [/снятие (?:старой )?пл[её]нки/giu, "Existing Film Removal"],
  [/входн\p{L}* двер\p{L}*/giu, "Entry Door"],
  [/раздвижн\p{L}* двер\p{L}*/giu, "Sliding Door"],
  [/душев\p{L}* (?:кабин\p{L}*|стекл\p{L}*)/giu, "Shower Glass"],
  [/стеклянн\p{L}* перегородк\p{L}*/giu, "Glass Partition"],
  [/фасадн\p{L}* окн\p{L}*/giu, "Facade windows"],
  [/кабинет руководителя/giu, "Executive office"],
  [/входн\p{L}* групп\p{L}*/giu, "Entrance"],
  [/конференц[- ]?зал\p{L}*/giu, "Conference hall"],
  [/опен[- ]?спейс/giu, "Open space"],
  [/кухня\s*\/\s*столовая/giu, "Kitchen / dining"],
  [/второй этаж/giu, "Second Floor"],
  [/первый этаж/giu, "First Floor"],
];

export const CLIENT_ENGLISH_WORDS: Record<string, string> = {
  "комната": "Room", "комнаты": "Room", "гостиная": "Living Room", "гостиной": "Living Room", "зал": "Living Room",
  "спальня": "Bedroom", "спальни": "Bedroom", "детская": "Kids Room", "кухня": "Kitchen", "кухни": "Kitchen",
  "столовая": "Dining Room", "кабинет": "Office", "офис": "Office", "ванная": "Bathroom", "ванна": "Bathroom",
  "санузел": "Restroom", "туалет": "Restroom", "коридор": "Hallway", "прихожая": "Entryway", "холл": "Hall",
  "лестница": "Staircase", "гараж": "Garage", "балкон": "Balcony", "терраса": "Patio", "веранда": "Patio",
  "переговорная": "Conference Room", "приёмная": "Reception", "приемная": "Reception", "ресепшн": "Reception", "ресепшен": "Reception",
  "витрина": "Storefront", "фасад": "Facade", "фасадные": "Facade", "мансарда": "Attic", "чердак": "Attic", "подвал": "Basement",
  "опенспейс": "Open space",
  "окно": "Window", "окна": "Windows", "окон": "Windows", "дверь": "Door", "двери": "Door", "стекло": "Glass",
  "световой": "Skylight", "фонарь": "Skylight", "мансардное": "Skylight", "перегородка": "Partition",
  "этаж": "Floor", "общее": "General", "проект": "Project", "объект": "Property", "дом": "Home",
  "плёнка": "Film", "пленка": "Film", "плёнки": "Film", "пленки": "Film", "монтаж": "Installation",
  "установка": "Installation", "демонтаж": "Removal", "снятие": "Removal", "мойка": "Glass Cleaning",
  "силикон": "Structural Silicone", "электрика": "Electrical Work", "электромонтаж": "Electrical Work",
  "проводка": "Wiring", "пульт": "Remote", "гарантия": "Warranty", "выключатель": "Switch", "выключатели": "Switches",
  "внутри": "Interior", "снаружи": "Exterior", "внутренняя": "Interior", "наружная": "Exterior",
  "север": "North", "юг": "South", "запад": "West", "восток": "East",
  "одинарное": "Single Pane", "двойное": "Double Pane", "закалённое": "Tempered", "закаленное": "Tempered",
  "ламинированное": "Laminated", "стремянка": "Ladder", "леса": "Scaffolding", "подъёмник": "Lift", "подъемник": "Lift",
  "левое": "Left", "правое": "Right", "левая": "Left", "правая": "Right", "большое": "Large", "малое": "Small",
  "шт": "pcs", "услуга": "service", "кв": "sq", "фут": "ft",
};

function translateWords(text: string) {
  let result = text;
  for (const [pattern, english] of CLIENT_ENGLISH_PHRASES) result = result.replace(pattern, english);
  return result.replace(/\p{Script=Cyrillic}[\p{Script=Cyrillic}\p{M}]*/gu, (word) => CLIENT_ENGLISH_WORDS[word.toLowerCase()] ?? word);
}

/** One client-facing text in English: translated when every word is known, else the fallback. */
export function clientEnglish(text: unknown, fallback = ""): string {
  if (typeof text !== "string") return text == null ? fallback : String(text);
  if (!CYRILLIC.test(text)) return text;
  const translated = translateWords(text).replace(/\s{2,}/g, " ").trim();
  return CYRILLIC.test(translated) || !translated ? fallback : translated;
}

/** Every string inside a snapshot (measurement drawing, film specs, materials) made client English. */
/**
 * Names that identify a place (rooms, zones) must stay distinct after translation: the smart-film
 * plan groups windows by room name, so «Спальня родителей» and «Спальня ребёнка» must not both turn
 * into the same English fallback. A namer gives each untranslatable name its own stable label
 * («Room 1», «Room 2») for the whole proposal.
 */
export type ClientEnglishNamer = (text: unknown) => string;

export function createClientEnglishNamer(prefix: string): ClientEnglishNamer {
  const labels = new Map<string, string>();
  return (text: unknown) => {
    const original = String(text ?? "").trim();
    if (!original) return "";
    const translated = clientEnglish(original, "");
    if (translated) return translated;
    const key = original.toLocaleLowerCase();
    if (!labels.has(key)) labels.set(key, `${prefix} ${labels.size + 1}`);
    return labels.get(key) as string;
  };
}

export type ClientEnglishNamers = Partial<Record<string, ClientEnglishNamer>>;

export function clientEnglishDeep<T>(value: T, namers: ClientEnglishNamers = {}, depth = 0): T {
  if (depth > 6 || value == null) return value;
  if (typeof value === "string") return clientEnglish(value, "") as unknown as T;
  if (Array.isArray(value)) {
    return value.map((entry) => clientEnglishDeep(entry, namers, depth + 1)).filter((entry) => entry !== "") as unknown as T;
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => {
        const namer = namers[key];
        if (namer && typeof entry === "string") return [key, namer(entry)];
        return [key, clientEnglishDeep(entry, namers, depth + 1)];
      }),
    ) as T;
  }
  return value;
}
