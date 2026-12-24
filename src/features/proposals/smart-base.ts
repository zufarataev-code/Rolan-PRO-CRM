/**
 * Owner, 2026-12-18: «в КП формируется база… плёнка, электрика, блок питания, чтобы
 * клиент видел, за что он платит, там схема подключения». The smart proposal shows
 * its base system as separate lines in one fixed order, and the standard wiring
 * diagram (Dec 10: it is always part of the smart КП) as its own included line,
 * so the client sees every part of the price, not one lump.
 */

export type SmartBaseLine = {
  id: string;
  title: string;
  detail: string;
  price: string;
  selected: boolean;
  kind: "film" | "choice" | "included" | "option";
};

export const SMART_WIRING_DIAGRAM_LINE_ID = "smart-wiring-diagram";

// Checked in this order (a «zone connection» line also says «smart film»); the number is the place.
const BASE_PARTS: Array<[number, RegExp]> = [
  [4, /wiring\s*diagram|схем/i],
  [3, /zone|зон/i],
  [2, /power\s*supply|transformer|блок\s*питан/i],
  [1, /electric|wiring|электр|проводк/i],
  [0, /smart\s*film|pdlc|smart\s*(?:prime|\d)|пл[её]нк/i],
];

/** 0 film, 1 electrical, 2 power supply, 3 zone connection, 4 wiring diagram, 5 anything else. */
export function smartBaseRank(line: Pick<SmartBaseLine, "id" | "title" | "kind">) {
  if (line.id === SMART_WIRING_DIAGRAM_LINE_ID) return 4;
  if (line.kind === "film") return 0;
  return BASE_PARTS.find(([, pattern]) => pattern.test(line.title))?.[0] ?? 5;
}

/**
 * The smart base in its fixed order with the wiring diagram line added once.
 * Choices (film colours) and paid options keep their own place and order.
 * With the sizes hidden the diagram line promises only what the client sees: the general scheme.
 */
export function smartBaseLines<T extends SmartBaseLine>(lines: T[], language: "en" | "ru" = "en", sizesHidden = false): Array<T | SmartBaseLine> {
  const base = lines.filter((line) => line.kind === "film" || line.kind === "included");
  const rest = lines.filter((line) => line.kind !== "film" && line.kind !== "included");
  const ordered: Array<T | SmartBaseLine> = base
    .map((line, index) => ({ line, index }))
    .sort((a, b) => smartBaseRank(a.line) - smartBaseRank(b.line) || a.index - b.index)
    .map(({ line }) => line);
  if (!ordered.some((line) => smartBaseRank(line) === 4)) {
    ordered.push({
      id: SMART_WIRING_DIAGRAM_LINE_ID,
      title: language === "ru" ? "Схема подключения" : "Wiring Diagram",
      detail: sizesHidden
        ? language === "ru"
          ? "Общая схема на примере одного помещения. Подробный чертёж по вашим замерам — после согласования."
          : "A general scheme on the example of one room. The detailed drawing for your glass opens after you approve."
        : language === "ru"
        ? "Стандартный чертёж по вашим замерам: зоны, провода и блок питания. Смотрите техническую часть."
        : "A standard drawing from your measurements: zones, wire routes and the power supply. See the technical part.",
      price: language === "ru" ? "Входит" : "Included",
      selected: true,
      kind: "included",
    });
  }
  return [...ordered, ...rest];
}
