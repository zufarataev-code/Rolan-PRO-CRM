import { installed, type History } from "@/features/client-history/economics";

export type TimelineRow = { month: string; created: number; measured: number; proposed: number; accepted: number; installed: number; projectValue: number; journalIn: number; journalOut: number; historyDone: number; historyValue: number; historyPaid: number; historyMissing: number; bankIn: number; bankOut: number; bankCount: number };
export type Timeline = { rows: TimelineRow[]; historyScope: History["projectScope"] | null; historyAsOf: string | null; bank: { available: boolean; excludedAccounts: number; latestSync: string | null }; from: string; to: string };
export function validDay(day: unknown): day is string {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(day + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day && day >= "2000-01-01";
}
export const blank = (month: string): TimelineRow => ({ month, created:0, measured:0, proposed:0, accepted:0, installed:0, projectValue:0, journalIn:0, journalOut:0, historyDone:0, historyValue:0, historyPaid:0, historyMissing:0, bankIn:0, bankOut:0, bankCount:0 });
export function monthRows(from:string,to:string) {
  const rows: TimelineRow[] = [];
  if (!validDay(from) || !validDay(to) || from > to) return rows;
  const cursor = new Date(from.slice(0,7)+"-01T00:00:00Z");
  while (cursor.toISOString().slice(0,7) <= to.slice(0,7)) {
    rows.push(blank(cursor.toISOString().slice(0,7)));
    cursor.setUTCMonth(cursor.getUTCMonth()+1);
  }
  return rows;
}
// The historical report's dates are job dates, not dates of bank receipt. Never
// combine these columns or count them as the live CRM's revenue/expenses.
export function addHistory(rows:TimelineRow[], history:History|null, from:string,to:string) {
  if (!history) return;
  const byMonth = new Map(rows.map(row => [row.month,row]));
  for (const order of history.rows) {
    const day = order.history?.day;
    if (!installed(order.history) || !validDay(day) || day < from || day > to) continue;
    const row = byMonth.get(day.slice(0,7));
    if (!row) continue;
    row.historyDone++;
    if (order.bill !== null) row.historyValue += order.bill/100;
    else row.historyMissing++;
    if (order.paid !== null) row.historyPaid += order.paid/100;
  }
}
// Account duplicates are not safe to add together. Exclude every ambiguous group;
// the owner can reconcile them before relying on bank totals.
export type BankAccountIdentity = { id:string; institution:string|null; type:string; subtype:string|null; mask:string|null };
export function safeBankAccounts(accounts:BankAccountIdentity[]) {
  const groups = new Map<string, BankAccountIdentity[]>();
  for (const account of accounts) {
    const key = JSON.stringify([account.institution?.toLowerCase().trim(),account.type,account.subtype,account.mask]);
    groups.set(key,[...(groups.get(key)||[]),account]);
  }
  const ids:string[] = []; let excludedAccounts=0;
  for (const group of groups.values()) {
    if (group.length === 1 && group[0].mask && group[0].institution) ids.push(group[0].id);
    else excludedAccounts+=group.length;
  }
  return { ids,excludedAccounts };
}
export function sumTimeline(rows:TimelineRow[]) {
  const total=blank("");
  for (const row of rows) for (const key of Object.keys(total) as (keyof TimelineRow)[]) {
    if (key !== "month") total[key]+=row[key];
  }
  return total;
}
export function comparison(current:number,previous:number) {
  return previous > 0 ? (current-previous)/previous*100 : null;
}

// A deliberately narrow prompt for the existing configured CRM AI endpoint.
// Unlike the general assistant, it receives no customer list, project cards,
// contact information, banking identities or free-text transaction names.
export const analyticsSystemPrompt="Ты помощник по управленческой аналитике. Анализируй только переданные агрегаты. Не заполняй пробелы и не выдумывай причины, суммы или прибыль. Не смешивай журналы, банк и архив. Отдельно укажи ограничения покрытия и 2–3 вопроса для проверки. Отвечай коротко по-русски.";
export function analyticsPrompt(data:Timeline) {
  const totals=sumTimeline(data.rows);
  const usd=(n:number)=>n.toFixed(2)+" USD";
  const monthly=data.rows.slice(-120).map(r=>[r.month,usd(r.journalIn),usd(r.journalOut),r.created,r.proposed,r.accepted,r.installed,usd(r.projectValue),r.historyDone,usd(r.historyValue),usd(r.historyPaid),r.historyMissing,data.bank.available?usd(r.bankIn):"н/д",data.bank.available?usd(r.bankOut):"н/д"].join(" | ")).join("\n");
  return [
    `Период ${data.from} — ${data.to}. CRM: поступления ${usd(totals.journalIn)}, расходы ${usd(totals.journalOut)}, монтажей ${totals.installed}, расчётная стоимость работ из текущей CRM ${usd(totals.projectValue)} (не подтверждённый счёт и не оплата).`,
    `Архив TintWiz: ${data.historyAsOf??"нет подтверждённого среза"}, покрытие ${data.historyScope?.from??"не указано"} — ${data.historyScope?.to??"не указано"}. Сумма счетов ${usd(totals.historyValue)}, записано оплачено ${usd(totals.historyPaid)} по датам закрытых монтажей; счетов без суммы ${totals.historyMissing}.`,
    data.bank.available?`Проведенные банковские движения: зачисления ${usd(totals.bankIn)}, списания ${usd(totals.bankOut)}, операций ${totals.bankCount}; исключено неоднозначных счетов ${data.bank.excludedAccounts}; последняя видимая синхронизация ${data.bank.latestSync??"неизвестна"}. Включены переводы/оплаты карт, не бизнес-выручка и расходы.`:"Банк не подтвержден, не считать отсутствием операций.",
    "Не складывать источники. Чистая/валовая прибыль не сверена. Нулевые месяцы могут означать неполные сведения. Первый и последний месяцы могут быть неполными.",
    `Месяц | поступления CRM | расходы CRM | создано | КП | согласовано | монтаж | стоимость работ | закрытые TintWiz | счета TintWiz | записанная оплата TintWiz | счета без суммы | банк зачисления | банк списания. ${data.rows.length>120?"Ниже последние 120 месяцев; итоги включают весь выбранный период.":""}\n${monthly}`,
    "Объясни динамику по имеющимся цифрам, где известные расходы выросли или снизились, и что надо сверить для настоящей прибыли. Не давай рекомендаций на основании отсутствующих данных.",
  ].join("\n");
}
