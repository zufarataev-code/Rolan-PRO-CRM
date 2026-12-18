/**
 * Owner, 2026-12-18 (twice, by voice): «на белом поле белые буквы… во всей CRM, где есть поиск,
 * на белом фоне не должны быть белые буквы. Не только в одном месте».
 *
 * Text colour in this CRM comes from many places: dark bars and sheets set a light
 * `-webkit-text-fill-color` that every child inherits and that beats `color`, Tailwind makes
 * fields inherit their parent's colour, and the old CRM in the frame has its own themes. So a
 * light field can end up with light text anywhere a dark parent sits above it.
 *
 * This guard looks at what is actually painted. For every text field it reads the field's real
 * background (the field, then the parents under it) and its real text colour. When the two are
 * both light (or both dark), it paints the field's text, caret and placeholder with the opposite
 * colour. Fields that already read well are never touched. It runs on this page and inside every
 * same-origin frame (the working CRM), on any change to the page, on theme change and on resize.
 */

export type Rgba = { r: number; g: number; b: number; a: number };

export const DARK_INK = "#0c2e28";
export const DARK_PLACEHOLDER = "#5b7a73";
export const LIGHT_INK = "#f4fff9";
export const LIGHT_PLACEHOLDER = "#b7e6d6";

const MARK = "data-rp-contrast";
const STYLE_ID = "rp-field-contrast-style";

export const FIELD_SELECTOR = [
  "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=hidden]):not([type=image]):not([type=button]):not([type=submit]):not([type=reset])",
  "textarea",
  "select",
  "[contenteditable=''], [contenteditable='true']",
  "[role=combobox], [role=searchbox], [role=textbox]",
].join(", ");

export const CONTRAST_CSS = `
[${MARK}="dark"] { color: ${DARK_INK} !important; -webkit-text-fill-color: ${DARK_INK} !important; caret-color: ${DARK_INK} !important; }
[${MARK}="dark"]::placeholder { color: ${DARK_PLACEHOLDER} !important; -webkit-text-fill-color: ${DARK_PLACEHOLDER} !important; opacity: 1 !important; }
[${MARK}="dark"] option { color: ${DARK_INK}; -webkit-text-fill-color: ${DARK_INK}; }
[${MARK}="light"] { color: ${LIGHT_INK} !important; -webkit-text-fill-color: ${LIGHT_INK} !important; caret-color: ${LIGHT_INK} !important; }
[${MARK}="light"]::placeholder { color: ${LIGHT_PLACEHOLDER} !important; -webkit-text-fill-color: ${LIGHT_PLACEHOLDER} !important; opacity: 1 !important; }
`;

export function parseColor(value: string | null | undefined): Rgba | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = text.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = text.match(/^rgba?\(([^)]+)\)$/);
  if (fn) {
    const parts = fn[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const channel = (p: string) => (p.endsWith("%") ? (parseFloat(p) / 100) * 255 : parseFloat(p));
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    const color = { r: channel(parts[0]), g: channel(parts[1]), b: channel(parts[2]), a: alpha };
    return [color.r, color.g, color.b, color.a].every(Number.isFinite) ? color : null;
  }
  return null;
}

export function luminance({ r, g, b }: Rgba): number {
  const lin = (c: number) => {
    const s = Math.min(255, Math.max(0, c)) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Paint `top` (with its alpha) over an opaque `bottom`. */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}

/**
 * The colour behind a field, from the field's own background up through its parents (layers[0] is the
 * field). A layer with a picture or gradient and no solid colour hides what is under it, so the answer
 * is unknown (null) unless the solid colours above it already cover almost everything.
 */
export function backdrop(layers: { color: Rgba | null; image: boolean }[], fallback: Rgba = { r: 255, g: 255, b: 255, a: 1 }): Rgba | null {
  const stack: Rgba[] = [];
  let cover = 0;
  for (const layer of layers) {
    const color = layer.color && layer.color.a > 0 ? layer.color : null;
    if (color) {
      stack.push(color);
      cover = cover + (1 - cover) * color.a;
    }
    if (cover >= 0.9) break;
    if (layer.image) return cover >= 0.6 ? stack.reduceRight((under, top) => over(top, under), fallback) : null;
  }
  return stack.reduceRight((under, top) => over(top, under), fallback);
}

/** "dark" or "light" when the text is hard to read on that background, otherwise null (leave it). */
export function contrastFix(text: Rgba | null, background: Rgba | null): "dark" | "light" | null {
  if (!text || !background) return null;
  const painted = text.a < 1 ? over(text, background) : text;
  if (contrast(painted, background) >= 3) return null;
  return luminance(background) >= 0.35 ? "dark" : "light";
}

function fieldLayers(el: Element, view: Window): { color: Rgba | null; image: boolean }[] {
  const layers: { color: Rgba | null; image: boolean }[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    const image = style.backgroundImage && style.backgroundImage !== "none";
    layers.push({ color: parseColor(style.backgroundColor), image: Boolean(image) });
  }
  return layers;
}

function textColor(el: Element, view: Window): Rgba | null {
  const style = view.getComputedStyle(el);
  const fill = style.getPropertyValue("-webkit-text-fill-color");
  return parseColor(fill) ?? parseColor(style.color);
}

/** Check one field and set or clear its mark. Exported for the page wiring test. */
export function checkField(el: HTMLElement, view: Window) {
  const had = el.getAttribute(MARK);
  if (had) el.removeAttribute(MARK);
  const fix = contrastFix(textColor(el, view), backdrop(fieldLayers(el, view)));
  if (fix) el.setAttribute(MARK, fix);
}

/** Watch one document (this page or a frame's) and keep every text field readable. Returns a stop function. */
export function guardFieldContrast(doc: Document): () => void {
  const view = doc.defaultView;
  // A frame that is being written (document.open) has no root element yet; its load event attaches us again.
  const root = doc.documentElement;
  if (!view || !root) return () => undefined;
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CONTRAST_CSS;
    (doc.head ?? root).appendChild(style);
  }
  const frames = new Map<HTMLIFrameElement, () => void>();
  const watchFrame = (frame: HTMLIFrameElement) => {
    if (frames.has(frame)) return;
    const attach = () => {
      frames.get(frame)?.();
      let inner: Document | null = null;
      try {
        inner = frame.contentDocument;
      } catch {
        inner = null; // another origin: not ours to paint
      }
      let stop: () => void = () => undefined;
      try {
        if (inner && inner !== doc) stop = guardFieldContrast(inner);
      } catch {
        stop = () => undefined; // a readability helper must never break the page
      }
      frames.set(frame, stop);
    };
    frame.addEventListener("load", attach);
    attach();
  };

  let pending = 0;
  const scan = () => {
    pending = 0;
    if (!doc.documentElement) return;
    doc.querySelectorAll<HTMLElement>(FIELD_SELECTOR).forEach((el) => {
      try {
        checkField(el, view);
      } catch {
        // skip a field that cannot be measured
      }
    });
    doc.querySelectorAll<HTMLIFrameElement>("iframe").forEach(watchFrame);
  };
  const schedule = () => {
    if (!pending) pending = view.setTimeout(scan, 120);
  };
  const observer = new view.MutationObserver((records) => {
    // Our own mark changes the field's attributes; ignore those so the guard never loops.
    if (records.every((record) => record.type === "attributes" && record.attributeName === MARK)) return;
    schedule();
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "data-rp-crm-theme", "data-theme", "data-view", "open", "hidden"] });
  view.addEventListener("resize", schedule);
  doc.addEventListener("focusin", schedule, true);
  scan();
  return () => {
    observer.disconnect();
    view.removeEventListener("resize", schedule);
    doc.removeEventListener("focusin", schedule, true);
    if (pending) view.clearTimeout(pending);
    frames.forEach((stop) => stop());
  };
}
