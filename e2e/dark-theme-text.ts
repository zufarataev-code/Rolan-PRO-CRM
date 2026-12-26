// Owner, 2026-12-19: «белый текст на белом фоне недопустимо». Opens a screen of /crm in the dark theme, the way the
// office works, and reads the colour each text is really painted with (the fill colour wins over the text colour)
// against the colour really under it. Under 3:1 is a failure; between 3:1 and 4.5:1 is only printed.
const THEME_KEY = 'rolanpro.crm.theme.v1';

export type DarkText = {text: string; ratio: number; ink: string; ground: string; where: string};

export async function openDarkSection(context: any, base: string, path: string) {
  const page = await context.newPage();
  await page.addInitScript((key: string) => localStorage.setItem(key, 'emerald'), THEME_KEY);
  await page.goto(`${base}${path}`, {waitUntil: 'domcontentloaded'});
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const frame = page.frames().find((item: any) => item.url().includes('legacy-crm'));
    if (frame && await frame.evaluate('typeof db !== "undefined" && Array.isArray(db.users) && db.users.length > 0 && document.documentElement.getAttribute("data-rp-crm-theme") === "emerald" && window.innerWidth > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false)) {
      // The page is hidden until it is read whole, and the shell steers the frame to its screen once more when it
      // has loaded: a window opened before that would be closed again.
      await page.waitForTimeout(2_000);
      return {page, frame};
    }
    await page.waitForTimeout(500);
  }
  throw new Error(`${path} did not open in the dark theme`);
}

export async function closeDarkSection(page: any) {
  await page.evaluate((key: string) => localStorage.removeItem(key), THEME_KEY).catch(() => {});
  await page.close();
}

export async function dimTexts(frame: any, scope: string): Promise<DarkText[]> {
  return frame.evaluate((selector: string) => {
    const parse = (value: string) => {
      const parts = (value.match(/[\d.]+/g) || []).map(Number);
      return {r: parts[0] || 0, g: parts[1] || 0, b: parts[2] || 0, a: parts.length > 3 ? parts[3] : 1};
    };
    const over = (top: any, under: any) => ({r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1});
    const lum = (c: any) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const groundOf = (el: Element) => {
      const layers: any[] = [];
      for (let node: Element | null = el; node; node = node.parentElement) {
        const color = parse(getComputedStyle(node).backgroundColor);
        if (color.a > 0) layers.push(color);
        if (color.a >= 1) break;
      }
      return layers.reduceRight((under, top) => over(top, under), {r: 12, g: 39, b: 31, a: 1});
    };
    const found: DarkText[] = [];
    const root = document.querySelector(selector);
    if (!root) throw new Error(`no ${selector} on the screen`);
    for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
      const field = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
      if (el instanceof HTMLInputElement && ['checkbox', 'radio', 'hidden', 'file', 'color', 'range'].includes(el.type)) continue;
      const own = field ? String((el as HTMLInputElement).value || '') : Array.from(el.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent || '').join('');
      if (el instanceof HTMLOptionElement || !/[\p{L}\p{N}$]/u.test(own)) continue;
      const box = el.getBoundingClientRect(), style = getComputedStyle(el);
      if (!box.width || !box.height || style.visibility === 'hidden') continue;
      // A gradient under the text (the primary button) has no single colour to compare with.
      if (/gradient/.test(style.backgroundImage) && parse(style.backgroundColor).a < 1) continue;
      const ground = groundOf(el);
      const ink = over(parse(style.getPropertyValue('-webkit-text-fill-color') || style.color), ground);
      const [high, low] = [lum(ink), lum(ground)].sort((a, b) => b - a);
      const ratio = Math.round((high + 0.05) / (low + 0.05) * 100) / 100;
      const hex = (c: any) => '#' + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
      if (ratio < 4.5) found.push({text: own.trim().replace(/\s+/g, ' ').slice(0, 48), ratio, ink: hex(ink), ground: hex(ground), where: `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '').split(/\s+/).slice(0, 3).join('.')}`});
    }
    return found;
  }, scope);
}
