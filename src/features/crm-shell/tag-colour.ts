/**
 * Owner, 2026-12-13: «Теги… пусть будут такими но квадратными и прозрачными цветными». A client's tag is a
 * square chip: its own colour as a see-through fill (22 %), a solid border of that colour and text in a darker
 * shade of it, so a light colour (amber, yellow) still reads.
 */
const HEX = /^#?([0-9a-f]{6})$/i;

export function tagChipStyle(color: string) {
  const match = HEX.exec(String(color ?? "").trim());
  const base = match ? `#${match[1].toLowerCase()}` : "#64748b";
  return {
    backgroundColor: `${base}38`,
    borderColor: base,
    color: `color-mix(in srgb, ${base} 72%, black)`,
    borderRadius: "3px",
  };
}
