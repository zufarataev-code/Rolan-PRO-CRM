/**
 * Owner, 2026-12-12: «ещё теги цветные должны быть». A client's tag is a filled chip in its own colour, not a
 * thin outline: the colour is what the eye finds in a list. The text is white, or dark where white would not
 * read on a light colour (amber, yellow).
 */
function luminance(hex: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? "").trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255);
}

/** White on the colour when it reads (contrast 3.5:1 or better), dark ink otherwise. */
export function tagInk(color: string) {
  const l = luminance(color);
  if (l === null) return "#ffffff";
  return 1.05 / (l + 0.05) >= 3.5 ? "#ffffff" : "#16201f";
}

export function tagChipStyle(color: string) {
  const fill = luminance(color) === null ? "#64748b" : color;
  return { backgroundColor: fill, borderColor: fill, color: tagInk(fill) };
}
