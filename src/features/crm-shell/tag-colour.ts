/**
 * Owner, 2026-12-13: «Теги… пусть будут такими но квадратными и прозрачными цветными». A client's tag is a
 * square chip: a light, slightly see-through fill of its own colour, a solid border of that colour and text in a
 * darker shade of it.
 *
 * Owner, 2026-12-17 (iPad, the project list): «Не дозвонился» was pale text on a pale chip. The fill used to be
 * the colour at 22 % over whatever lay behind it, so on the dark emerald table a slate tag became dark text on a
 * dark chip. The fill is now light on its own (the colour mixed into white, 92 % opaque), and the text is darkened
 * until it reads at WCAG AA (4.5 : 1) on that fill over both the light and the dark CRM skins.
 */
const HEX = /^#?([0-9a-f]{6})$/i;
const FALLBACK = "#64748b";
/** Share of the tag's own colour in the fill; the rest is white. */
const FILL_SHARE = 0.26;
/** Opacity of the fill: a little of the table shows through. */
export const FILL_ALPHA = 0.92;
/** The lightest and the darkest surfaces a chip sits on: the light glass card and the emerald card. */
export const CHIP_BACKDROPS = ["#eef6f2", "#082a2c"] as const;
export const MIN_CONTRAST = 4.5;

type Rgb = [number, number, number];

function parse(hex: string): Rgb {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16)) as Rgb;
}

function hex(rgb: Rgb) {
  return `#${rgb.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, "0")).join("")}`;
}

function mix(a: Rgb, b: Rgb, shareOfA: number): Rgb {
  return [0, 1, 2].map((i) => a[i] * shareOfA + b[i] * (1 - shareOfA)) as Rgb;
}

function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((part) => {
    const c = part / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(parse(a)), luminance(parse(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** What the see-through fill looks like over one backdrop. */
export function fillOver(fill: string, backdrop: string) {
  return hex(mix(parse(fill), parse(backdrop), FILL_ALPHA));
}

export function tagChipColours(color: string) {
  const match = HEX.exec(String(color ?? "").trim());
  const base = match ? `#${match[1].toLowerCase()}` : FALLBACK;
  const fill = hex(mix(parse(base), [255, 255, 255], FILL_SHARE));
  // Start from the colour's own dark shade and darken until it reads on the fill over every backdrop.
  let share = 0.72;
  let text = hex(mix(parse(base), [0, 0, 0], share));
  while (share > 0.2 && CHIP_BACKDROPS.some((backdrop) => contrast(text, fillOver(fill, backdrop)) < MIN_CONTRAST)) {
    share -= 0.04;
    text = hex(mix(parse(base), [0, 0, 0], share));
  }
  return { base, fill, text };
}

export function tagChipStyle(color: string) {
  const { base, fill, text } = tagChipColours(color);
  const alpha = Math.round(FILL_ALPHA * 255).toString(16).padStart(2, "0");
  return {
    backgroundColor: `${fill}${alpha}`,
    borderColor: base,
    color: text,
    // The skins set an inherited text fill on some screens; the chip keeps its own.
    WebkitTextFillColor: text,
    borderRadius: "3px",
  };
}
