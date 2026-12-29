/**
 * A small PDF writer for the CRM's own sheets: pages, text in the brand font (embedded, so Russian prints on any
 * phone and can be copied), rectangles, links and the real logo from its SVG file. No package is needed for it.
 * Coordinates are in points from the top left corner.
 */

import { deflateSync } from "node:zlib";

type Color = readonly [number, number, number];
const num = (value: number) => String(Math.round(value * 1000) / 1000);
export const hex = (value: string): Color => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as unknown as Color;
const paint = (color: Color, operator: string) => `${color.map(num).join(" ")} ${operator}`;

/* ---------- font ---------- */

export type PdfFont = { id: string; file: Buffer; glyphs: Map<number, number>; widths: number[]; ascent: number; descent: number; capHeight: number; box: number[] };

/** Reads what a PDF needs from a TrueType file: characters → glyphs, glyph widths and the metrics. */
export function readFont(id: string, file: Buffer): PdfFont {
  const tables = new Map<string, number>();
  for (let i = 0; i < file.readUInt16BE(4); i++) tables.set(file.toString("latin1", 12 + i * 16, 16 + i * 16), file.readUInt32BE(20 + i * 16));
  const at = (name: string) => {
    const offset = tables.get(name);
    if (offset === undefined) throw new Error(`Font ${id}: no ${name} table.`);
    return offset;
  };
  const head = at("head"), hhea = at("hhea"), hmtx = at("hmtx"), cmap = at("cmap"), os2 = tables.get("OS/2");
  const scale = 1000 / file.readUInt16BE(head + 18);
  const metrics = file.readUInt16BE(hhea + 34);
  const count = file.readUInt16BE(at("maxp") + 4);
  const widths = Array.from({ length: count }, (_, glyph) => file.readUInt16BE(hmtx + Math.min(glyph, metrics - 1) * 4) * scale);
  const glyphs = new Map<number, number>();
  for (let i = 0; i < file.readUInt16BE(cmap + 2); i++) {
    const table = cmap + file.readUInt32BE(cmap + 8 + i * 8);
    if (file.readUInt16BE(table) !== 4) continue;
    const segments = file.readUInt16BE(table + 6) / 2;
    const ends = table + 14, starts = ends + segments * 2 + 2, deltas = starts + segments * 2, ranges = deltas + segments * 2;
    for (let s = 0; s < segments; s++) {
      const start = file.readUInt16BE(starts + s * 2), end = file.readUInt16BE(ends + s * 2), delta = file.readUInt16BE(deltas + s * 2), range = file.readUInt16BE(ranges + s * 2);
      for (let code = start; code <= end && code !== 0xffff; code++) {
        const raw = range ? file.readUInt16BE(ranges + s * 2 + range + (code - start) * 2) : code;
        const glyph = raw || !range ? (raw + delta) & 0xffff : 0;
        if (glyph) glyphs.set(code, glyph);
      }
    }
    if (glyphs.size) break;
  }
  return {
    id, file, glyphs, widths, ascent: file.readInt16BE(hhea + 4) * scale, descent: file.readInt16BE(hhea + 6) * scale,
    capHeight: os2 !== undefined && file.readUInt16BE(os2) >= 2 ? file.readInt16BE(os2 + 88) * scale : 700,
    box: [36, 38, 40, 42].map((offset) => file.readInt16BE(head + offset) * scale),
  };
}

/** A character the font does not have (an emoji in a note) is left out instead of printing an empty box. */
const known = (font: PdfFont, value: string) => [...value.replace(/\s/g, " ")].filter((char) => font.glyphs.has(char.codePointAt(0)!));

export function textWidth(font: PdfFont, value: string, size: number) {
  return known(font, value).reduce((sum, char) => sum + font.widths[font.glyphs.get(char.codePointAt(0)!)!], 0) * size / 1000;
}

/** Words onto lines of the given width; a word longer than the line is cut into pieces. */
export function wrapText(font: PdfFont, value: string, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (let word of value.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (textWidth(font, joined, size) <= width) { line = joined; continue; }
    if (line) lines.push(line);
    while (textWidth(font, word, size) > width && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && textWidth(font, word.slice(0, cut), size) > width) cut--;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

/* ---------- logo ---------- */

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";

/** An SVG path (M L H V C S Z, absolute or relative) as PDF drawing commands. */
export function svgPath(d: string) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const out: string[] = [];
  let i = 0, x = 0, y = 0, startX = 0, startY = 0, controlX = 0, controlY = 0, command = "";
  const next = () => Number(tokens[i++]);
  const point = (relative: boolean): [number, number] => { const px = next(), py = next(); return relative ? [x + px, y + py] : [px, py]; };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++];
    const relative = command === command.toLowerCase();
    const kind = command.toUpperCase();
    if (kind === "Z") { out.push("h"); x = startX; y = startY; }
    else if (kind === "M") { [x, y] = point(relative); startX = x; startY = y; out.push(`${num(x)} ${num(y)} m`); command = relative ? "l" : "L"; }
    else if (kind === "L") { [x, y] = point(relative); out.push(`${num(x)} ${num(y)} l`); }
    else if (kind === "H") { x = (relative ? x : 0) + next(); out.push(`${num(x)} ${num(y)} l`); }
    else if (kind === "V") { y = (relative ? y : 0) + next(); out.push(`${num(x)} ${num(y)} l`); }
    else if (kind === "C" || kind === "S") {
      const first: [number, number] = kind === "C" ? point(relative) : [2 * x - controlX, 2 * y - controlY];
      const second = point(relative);
      [x, y] = point(relative);
      [controlX, controlY] = second;
      out.push(`${[...first, ...second, x, y].map(num).join(" ")} c`);
      continue;
    } else throw new Error(`SVG path command ${command} is not supported.`);
    controlX = x; controlY = y;
  }
  return out.join("\n");
}

/* ---------- document ---------- */

type Page = { ops: string[]; links: { box: number[]; url: string }[] };

export class PdfDocument {
  private readonly pages: Page[] = [];
  private readonly fonts = new Map<string, { font: PdfFont; used: Map<number, number> }>();
  private shading = "";
  private current: Page = { ops: [], links: [] };

  readonly width: number;
  readonly height: number;
  private readonly title: string;

  constructor(width: number, height: number, title: string) {
    this.width = width;
    this.height = height;
    this.title = title;
  }

  addPage() {
    this.current = { ops: [], links: [] };
    this.pages.push(this.current);
  }

  get pageCount() { return this.pages.length; }

  /** Goes back to a page that is already drawn, for «страница 1 из 3» at the end. */
  onPage(index: number, draw: () => void) {
    const current = this.current;
    this.current = this.pages[index];
    draw();
    this.current = current;
  }

  rect(x: number, y: number, width: number, height: number, color: Color) {
    this.current.ops.push(paint(color, "rg"), `${num(x)} ${num(this.height - y - height)} ${num(width)} ${num(height)} re f`);
  }

  /** `y` is the baseline of the line. */
  text(font: PdfFont, value: string, x: number, y: number, size: number, color: Color) {
    const use = this.fonts.get(font.id) ?? { font, used: new Map<number, number>() };
    this.fonts.set(font.id, use);
    const glyphs = known(font, value).map((char) => {
      const code = char.codePointAt(0)!;
      const glyph = font.glyphs.get(code)!;
      use.used.set(glyph, code);
      return glyph.toString(16).padStart(4, "0");
    });
    if (glyphs.length) this.current.ops.push(paint(color, "rg"), `BT /${font.id} ${num(size)} Tf ${num(x)} ${num(this.height - y)} Td <${glyphs.join("")}> Tj ET`);
  }

  link(x: number, y: number, width: number, height: number, url: string) {
    this.current.links.push({ box: [x, this.height - y - height, x + width, this.height - y], url });
  }

  /** The company's logo, drawn from its own file: shapes and colours exactly as they are there. */
  logo(svg: string, x: number, y: number, height: number) {
    const [left, top, , viewHeight] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? "0 0 100 100").split(/\s+/).map(Number);
    const scale = height / viewHeight;
    const ops = ["q", `${num(scale)} 0 0 ${num(-scale)} ${num(x - left * scale)} ${num(this.height - y + top * scale)} cm`];
    const gradient = /<linearGradient([^>]*)>([\s\S]*?)<\/linearGradient>/.exec(svg);
    if (gradient) {
      const stops = [...gradient[2].matchAll(/<stop([^>]*)\/>/g)].map((stop) => ({ at: Number(attribute(stop[1], "offset")), color: hex(attribute(stop[1], "stop-color")) }));
      const parts = stops.slice(1).map((stop, index) => `<< /FunctionType 2 /Domain [0 1] /C0 [${stops[index].color.map(num).join(" ")}] /C1 [${stop.color.map(num).join(" ")}] /N 1 >>`);
      const coords = ["x1", "y1", "x2", "y2"].map((name) => attribute(gradient[1], name)).join(" ");
      this.shading = `<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [${coords}] /Extend [true true] /Function << /FunctionType 3 /Domain [0 1] /Functions [${parts.join(" ")}] /Bounds [${stops.slice(1, -1).map((stop) => num(stop.at)).join(" ")}] /Encode [${parts.map(() => "0 1").join(" ")}] >> >>`;
    }
    for (const [, tag, attributes] of svg.matchAll(/<(polygon|path|rect)(\s[^>]*?)\/>/g)) {
      const value = (name: string) => Number(attribute(attributes, name));
      const shape = tag === "path" ? svgPath(attribute(attributes, "d"))
        : tag === "rect" ? `${num(value("x"))} ${num(value("y"))} ${num(value("width"))} ${num(value("height"))} re`
          : svgPath(`M${attribute(attributes, "points").trim()}Z`);
      const fill = attribute(attributes, "fill");
      if (fill.startsWith("url(")) ops.push("q", shape, "W n", "/Logo sh", "Q");
      else ops.push(paint(hex(fill), "rg"), shape, "f");
    }
    ops.push("Q");
    this.current.ops.push(...ops);
  }

  toBuffer() {
    const objects: Buffer[] = [];
    const add = (body: string | Buffer) => objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
    const stream = (data: Buffer, extra = "") => {
      const packed = deflateSync(data);
      return Buffer.concat([Buffer.from(`<< ${extra}/Length ${packed.length} /Filter /FlateDecode >>\nstream\n`, "latin1"), packed, Buffer.from("\nendstream", "latin1")]);
    };
    const utf16 = (value: string) => `<feff${Buffer.from(value, "utf16le").swap16().toString("hex")}>`;
    const reserve = () => add("");
    const catalog = reserve(), tree = reserve();
    const fonts = [...this.fonts.values()].map(({ font, used }) => {
      const file = add(stream(font.file, `/Length1 ${font.file.length} `));
      const name = `ROLANP+${font.id}`;
      const descriptor = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${font.box.map(num).join(" ")}] /ItalicAngle 0 /Ascent ${num(font.ascent)} /Descent ${num(font.descent)} /CapHeight ${num(font.capHeight)} /StemV 80 /FontFile2 ${file} 0 R >>`);
      const widths = [...used.keys()].sort((a, b) => a - b).map((glyph) => `${glyph} [${num(font.widths[glyph])}]`).join(" ");
      const descendant = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /CIDToGIDMap /Identity /W [${widths}] >>`);
      const pairs = [...used].map(([glyph, code]) => `<${glyph.toString(16).padStart(4, "0")}> <${code.toString(16).padStart(4, "0")}>`);
      const blocks = Array.from({ length: Math.ceil(pairs.length / 100) }, (_, index) => pairs.slice(index * 100, index * 100 + 100)).map((block) => `${block.length} beginbfchar\n${block.join("\n")}\nendbfchar`);
      const unicode = add(stream(Buffer.from(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`, "latin1")));
      return `/${font.id} ${add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${unicode} 0 R >>`)} 0 R`;
    });
    const resources = `<< /Font << ${fonts.join(" ")} >>${this.shading ? ` /Shading << /Logo ${this.shading} >>` : ""} >>`;
    const kids = this.pages.map((page) => {
      const content = add(stream(Buffer.from(page.ops.join("\n"), "latin1")));
      const links = page.links.map((link) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${link.box.map(num).join(" ")}] /A << /S /URI /URI (${encodeURI(decodeURI(link.url)).replace(/[()\\]/g, "\\$&")}) >> >>`);
      return `${add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources ${resources} /Contents ${content} 0 R${links.length ? ` /Annots [${links.join(" ")}]` : ""} >>`)} 0 R`;
    });
    objects[tree - 1] = Buffer.from(`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`, "latin1");
    objects[catalog - 1] = Buffer.from(`<< /Type /Catalog /Pages ${tree} 0 R /Lang (ru) /ViewerPreferences << /DisplayDocTitle true >> >>`, "latin1");
    const info = add(`<< /Title ${utf16(this.title)} /Author (RolanPRO) >>`);

    const chunks: Buffer[] = [Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n", "latin1")];
    let offset = chunks[0].length;
    const offsets = objects.map((body, index) => {
      const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, "latin1"), body, Buffer.from("\nendobj\n", "latin1")]);
      const start = offset;
      chunks.push(chunk);
      offset += chunk.length;
      return start;
    });
    chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`, "latin1"));
    return Buffer.concat(chunks);
  }
}
