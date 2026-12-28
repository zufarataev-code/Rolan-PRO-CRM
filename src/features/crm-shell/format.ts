/** «$2 146», and a loss as «−$2 146»: the minus stands before the dollar. */
function signedDollars(amount: number, text: string) {
  return amount < 0 ? `−$${text}` : `$${text}`;
}

export function money(value: number) {
  const amount = Math.round(Number(value) || 0);
  return signedDollars(amount, new Intl.NumberFormat("ru-RU").format(Math.abs(amount)));
}

/**
 * Whole dollars for the rows of a table, so that the rows a person adds up give the total under them. Rounding each
 * row by itself can be a dollar off; the spare dollars go to the rows with the largest cents.
 */
export function wholeRows(values: readonly number[], total: number): number[] {
  const rows = values.map((value) => Number(value) || 0);
  const whole = rows.map((value) => Math.floor(value + 1e-9));
  const spare = Math.round(total) - whole.reduce((sum, value) => sum + value, 0);
  const cents = rows.map((value, index) => ({ index, part: value - whole[index] })).filter((row) => row.part > 1e-6);
  // The rows are not all of the total: nothing to share out, show each one as it is.
  if (spare < 0 || spare > cents.length) return rows.map((value) => Math.round(value));
  cents.sort((a, b) => b.part - a.part).slice(0, spare).forEach((row) => { whole[row.index] += 1; });
  return whole;
}

/** A bank balance to the cent: «$1 250,40». */
export function moneyExact(value: number) {
  const amount = Number(value) || 0;
  return signedDollars(amount, new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(amount)));
}

/** $12 400 → «$12,4 тыс.» for tight places (column heads, chart axes). */
export function moneyShort(value: number) {
  const amount = Number(value) || 0;
  if (Math.abs(amount) < 10000) return money(amount);
  return `${signedDollars(amount, new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(Math.abs(amount) / 1000))} тыс.`;
}

export function dateTime(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ru-RU", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function plural(count: number, one: string, few: string, many: string) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** The project card of the working CRM: every action of a project still lives there. */
export function legacyProjectHref(projectId: string) {
  return `/legacy-crm#/order/${encodeURIComponent(projectId)}`;
}

/**
 * Owner, 2026-12-04: «Редактировать» — the same project in its plain entry card: no funnel stages,
 * and nothing is sent to the client while it is open.
 */
export function legacyProjectEditHref(projectId: string) {
  return `${legacyProjectHref(projectId)}/edit`;
}
