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
