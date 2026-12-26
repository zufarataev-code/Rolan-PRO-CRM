import type { CrmBankMoney, CrmMoneyGroup, CrmProfit } from "@/features/crm-shell/types";

/** What a finished project already carries, from the working CRM's own cost calculation. */
export type ProjectCosts = { film: number; installers: number; managers: number; other: number; salaries: number };

const cents = (value: number) => Math.round(value * 100) / 100;
const sum = (rows: CrmMoneyGroup[], codes: ReadonlySet<string>) => cents(rows.filter((row) => codes.has(row.code)).reduce((total, row) => total + row.total, 0));

const BANK_ADS = new Set(["ADVERTISING"]);
const BANK_OFFICE = new Set(["RENT", "INSURANCE", "SOFTWARE", "SERVICES", "TAXES", "BANK_FEES", "VEHICLE", "OTHER_EXPENSE"]);
/** Projects count these by their own rates, so the same money must not be taken away twice. */
const BANK_IN_PROJECTS = new Set(["FILM_PURCHASE", "SHIPPING", "MATERIALS", "INSTALLER_PAY", "PAYROLL", "FUEL"]);
const CRM_ADS = new Set(["marketing"]);
const CRM_OFFICE = new Set(["rent", "software", "vehicle", "tools", "tax", "insurance", "bank_fee", "utilities", "other"]);

/**
 * «Прибыль» of the period: finished projects minus what they cost, minus salaries, minus advertising and the
 * office. Advertising and the office are taken from the bank when it has operations for the period, otherwise
 * from the expenses written down in CRM. The two are never added together.
 */
export function periodProfit(input: { revenue: number; costs: ProjectCosts; bank: Pick<CrmBankMoney, "connected" | "spent"> | null; spentInCrm: CrmMoneyGroup[] }): CrmProfit {
  const { revenue, costs, bank, spentInCrm } = input;
  const useBank = Boolean(bank?.connected && bank.spent.length);
  const spent = useBank ? (bank?.spent ?? []) : spentInCrm;
  const from = useBank ? "из банка" : "из записей CRM";
  const lines = [
    { key: "film", label: "Плёнка", amount: costs.film },
    { key: "installers", label: "Монтажники", amount: costs.installers },
    { key: "managers", label: "Менеджеры и замер", amount: costs.managers },
    { key: "salaries", label: "Оклады", amount: costs.salaries },
    { key: "other", label: "Остальное по проектам", amount: costs.other, note: "расходники, бензин, доп. работы" },
    { key: "ads", label: "Реклама", amount: sum(spent, useBank ? BANK_ADS : CRM_ADS), note: from },
    { key: "office", label: "Офис и прочее", amount: sum(spent, useBank ? BANK_OFFICE : CRM_OFFICE), note: from },
  ].map((line) => ({ ...line, amount: cents(line.amount) }));
  const left = cents(revenue - lines.reduce((total, line) => total + line.amount, 0));
  return {
    revenue: cents(revenue),
    lines,
    left,
    leftPct: revenue > 0 ? Math.round((left / revenue) * 100) : null,
    source: useBank ? "bank" : "crm",
    outside: {
      inProjects: useBank ? sum(spent, BANK_IN_PROJECTS) : 0,
      owner: useBank ? sum(spent, new Set(["OWNER_DRAW"])) : 0,
      unsorted: useBank ? sum(spent, new Set(["UNSORTED"])) : 0,
    },
  };
}
