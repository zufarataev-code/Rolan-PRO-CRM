/** Compose the service-production module into the legacy script before boot.
 * Existing functions are replaced in place so there is one implementation per name.
 */
function functionEnd(source: string, start: number, label: string): number {
  const firstLineEnd = source.indexOf("\n", start);
  const firstLine = source.slice(start, firstLineEnd < 0 ? source.length : firstLineEnd);

  // A few legacy helpers are deliberately kept on one line. Looking only for
  // a later `\n}` would consume the next function together with that helper.
  if (firstLine.trimEnd().endsWith("}")) return firstLineEnd < 0 ? source.length : firstLineEnd;

  const end = source.indexOf("\n}", start);
  if (end < 0) throw new Error(`Unclosed ${label}`);
  return end + 2;
}

/**
 * Every function of the page is found in one pass. Looking for each module function with its own regular
 * expression over the whole 3.3 MB page took 4-5 seconds of CPU, twice after every release, and during it the
 * one Node.js process answered nobody. The result is the same text (production-ui.test.ts compares them).
 */
export function composeProductionHtml(html: string, module: string): string {
  const existing = new Map<string, number>();
  for (const match of html.matchAll(/^(?:async )?function (\w+)\(/gm)) {
    if (!existing.has(match[1])) existing.set(match[1], match.index!);
  }
  const additions: string[] = [];
  const replacements = new Map<number, { end: number; source: string }>();
  for (const match of module.matchAll(/^(?:async )?function (\w+)\([^\n]*\) \{/gm)) {
    const source = module.slice(match.index!, functionEnd(module, match.index!, `production function: ${match[1]}`));
    const start = existing.get(match[1]);
    if (start === undefined) additions.push(source);
    // A name written twice in the module: the later one wins.
    else replacements.set(start, { end: functionEnd(html, start, `legacy function: ${match[1]}`), source });
  }
  const parts: string[] = [];
  let at = 0;
  for (const [start, { end, source }] of [...replacements].sort((a, b) => a[0] - b[0])) {
    if (start < at) throw new Error("Legacy functions overlap");
    parts.push(html.slice(at, start), source);
    at = end;
  }
  parts.push(html.slice(at));
  const composed = parts.join("");
  const boot = '// ---------- BOOT ----------';
  if (!composed.includes(boot)) throw new Error('Legacy boot anchor missing');
  return composed.replace(boot, () => additions.join('\n\n') + '\n\n' + boot);
}
