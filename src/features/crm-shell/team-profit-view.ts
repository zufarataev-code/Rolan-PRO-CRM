/** What leaves the server: one cost, the profit and its percent, never the crew pay or a material's price. */
export type TeamProfit = {
  projectId: string;
  price: number;
  cost: number;
  profit: number;
  pct: number;
  smart: boolean;
  smartFilm: "none" | "estimate" | "unpriced" | "purchase";
  smartParts: string[];
  /** "reference" when an installer paid by the hour or a salary is counted at the services' crew rates. */
  crew: "project" | "reference";
};

/** Keeps only the fields above, so a later change of the CRM script cannot send the parts by mistake. */
export function teamProfitForViewer(result: Record<string, unknown>): TeamProfit {
  const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100;
  const film = String(result.smartFilm);
  return {
    projectId: String(result.projectId ?? ""),
    price: money(result.price),
    cost: money(result.cost),
    profit: money(result.profit),
    pct: Math.round((Number(result.pct) || 0) * 10) / 10,
    smart: result.smart === true,
    smartFilm: (["none", "estimate", "unpriced", "purchase"].includes(film) ? film : "none") as TeamProfit["smartFilm"],
    smartParts: Array.isArray(result.smartParts) ? result.smartParts.filter((part): part is string => typeof part === "string" && /^[a-z]{1,12}$/.test(part)) : [],
    crew: result.crew === "reference" ? "reference" : "project",
  };
}
