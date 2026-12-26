import { installed, type History } from "@/features/client-history/economics";

export type TimelineRow = { month: string; created: number; measured: number; proposed: number; accepted: number; installed: number; projectValue: number; journalIn: number; journalOut: number; historyDone: number; historyValue: number; historyPaid: number; historyMissing: number; bankIn: number; bankOut: number; bankCount: number };
export type BankSourceCoverage = { institution:string; includedAccounts:number; excludedAccounts:number; lastSync:string|null; firstPosted:string|null; lastPosted:string|null; postedCount:number; };
export type BankCoverage = { available:boolean; excludedAccounts:number; latestSync:string|null; sources:BankSourceCoverage[] };
export type Timeline = { rows: TimelineRow[]; historyScope: History["projectScope"] | null; historyAsOf: string | null; bank:BankCoverage; from: string; to: string };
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
export type BankAccountIdentity = { id:string; institution:string|null; institutionId?:string|null; type:string; subtype:string|null; mask:string|null; lastSync?:string|null };
export function safeBankAccounts(accounts:BankAccountIdentity[]) {
  const uncertain=new Set<string>();
  const normalize=(text:string|null|undefined)=>text?.toLowerCase().replace(/[^a-z0-9]/g,"")||"";
  for(const a of accounts) {
    if(!a.mask || (!a.institution&&!a.institutionId)) uncertain.add(a.id);
    for(const b of accounts) {
      if(a.id===b.id || a.type!==b.type || a.subtype!==b.subtype || a.mask!==b.mask) continue;
      const sameInstitution=(normalize(a.institution)&&normalize(a.institution)===normalize(b.institution)) ||
        (a.institutionId&&a.institutionId===b.institutionId);
      if(sameInstitution){uncertain.add(a.id);uncertain.add(b.id);}
    }
  }
  return {ids:accounts.filter(a=>!uncertain.has(a.id)).map(a=>a.id),excludedAccounts:uncertain.size};
}
export type PostedCoverage = { accountId:string; firstPosted:string|null; lastPosted:string|null; count:number };
// Display metadata for excluded accounts too, but never their amounts. A stale or
// duplicated bank must not disappear from the coverage table.
export function bankSourceCoverage(accounts:BankAccountIdentity[], includedIds:string[], posted:PostedCoverage[]):BankSourceCoverage[] {
  const allowed=new Set(includedIds), byId=new Map(posted.map(p=>[p.accountId,p]));
  const sources=new Map<string,BankSourceCoverage>();
  for(const a of accounts){
    const institution=a.institution?.trim() || "Неизвестный банк";
    const key=a.institutionId||institution.toLowerCase();
    const row=sources.get(key)||{institution,includedAccounts:0,excludedAccounts:0,lastSync:null,firstPosted:null,lastPosted:null,postedCount:0};
    if(allowed.has(a.id))row.includedAccounts++;else row.excludedAccounts++;
    if(a.lastSync&&(!row.lastSync||row.lastSync<a.lastSync))row.lastSync=a.lastSync;
    const p=byId.get(a.id);
    if(p){
      // A count for duplicate groups cannot be safely combined; dates alone are evidence.
      if(allowed.has(a.id))row.postedCount+=p.count;
      if(p.firstPosted&&(!row.firstPosted||row.firstPosted>p.firstPosted))row.firstPosted=p.firstPosted;
      if(p.lastPosted&&(!row.lastPosted||row.lastPosted<p.lastPosted))row.lastPosted=p.lastPosted;
    }
    sources.set(key,row);
  }
  return [...sources.values()].sort((a,b)=>a.institution.localeCompare(b.institution));
}
export function endOfMonth(month:string){const d=new Date(month+"-01T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);return d.toISOString().slice(0,10);}
export function historyCovered(data:Timeline,from:string,to:string){
  return Boolean(data.historyScope&&data.historyAsOf&&data.historyScope.from<=from&&data.historyScope.to>=to&&data.historyAsOf.slice(0,10)>=to);
}
export function reportComparison(data:Timeline,today:string) {
  const last=data.rows.at(-1),prev=data.rows.at(-2),reasons:string[]=[];
  if(!last||!prev) return {delta:null,reasons:["Недостаточно месяцев для сравнения"]};
  const from=prev.month+"-01",to=endOfMonth(last.month);
  if(last.month>=today.slice(0,7)||data.to<to||data.from>from)reasons.push("Один из сравниваемых месяцев неполный");
  if(!historyCovered(data,data.from,data.to)||!historyCovered(data,from,to)||!last.historyDone||!prev.historyDone)reasons.push("Покрытие архива TintWiz не подтверждено для обоих месяцев");
  if(!data.bank.available||data.bank.excludedAccounts>0||!data.bank.sources.length||data.bank.sources.some(s=>s.excludedAccounts>0||!s.firstPosted||s.firstPosted>from||!s.lastPosted||s.lastPosted<to||!s.lastSync||s.lastSync.slice(0,10)<to))reasons.push("Банковское покрытие неполное или не сверено");
  if(!last.journalIn&&!last.journalOut||!prev.journalIn&&!prev.journalOut)reasons.push("Нет подтверждённых записей журнала CRM в одном из месяцев");
  if(prev.journalIn<=0)reasons.push("Нет положительной базы сравнения");
  return {delta:reasons.length?null:comparison(last.journalIn,prev.journalIn),reasons};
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
export const analyticsSystemPrompt="Ты помощник по управленческой аналитике. Анализируй только переданные агрегаты. Не заполняй пробелы и не выдумывай причины, суммы или прибыль. Если сравнение процентов запрещено, не рассчитывай процент или рост/падение самостоятельно. Не смешивай журналы, банк и архив. Отдельно укажи ограничения покрытия и 2–3 вопроса для проверки. Отвечай коротко по-русски.";
export function analyticsPrompt(data:Timeline,today:string) {
  const totals=sumTimeline(data.rows);
  const usd=(n:number)=>n.toFixed(2)+" USD";
  const monthly=data.rows.slice(-120).map(r=>[r.month,usd(r.journalIn),usd(r.journalOut),r.created,r.proposed,r.accepted,r.installed,usd(r.projectValue),r.historyDone,usd(r.historyValue),usd(r.historyPaid),r.historyMissing,data.bank.available?usd(r.bankIn):"н/д",data.bank.available?usd(r.bankOut):"н/д"].join(" | ")).join("\n");
  const compare=reportComparison(data,today);
  const sources=data.bank.sources.map(s=>`${s.institution}: ${s.excludedAccounts?"частичное покрытие; исключено/не сверено "+s.excludedAccounts:"доступные счета "+s.includedAccounts}; последняя синхронизация ${s.lastSync??"неизвестна"}; первая/последняя найденная проведённая операция в периоде ${s.firstPosted??"не найдена"} / ${s.lastPosted??"не найдена"} (даты могут относиться к исключённым счетам, их суммы не включены).`).join("\n");
  return [
    `Период ${data.from} — ${data.to}. CRM: поступления ${usd(totals.journalIn)}, расходы ${usd(totals.journalOut)}, монтажей ${totals.installed}, расчётная стоимость работ из текущей CRM ${usd(totals.projectValue)} (не подтверждённый счёт и не оплата).`,
    `Архив TintWiz: ${data.historyAsOf??"нет подтверждённого среза"}, покрытие ${data.historyScope?.from??"не указано"} — ${data.historyScope?.to??"не указано"}. Сумма счетов ${usd(totals.historyValue)}, записано оплачено ${usd(totals.historyPaid)} по датам закрытых монтажей; счетов без суммы ${totals.historyMissing}.`,
    data.bank.available?`Проведенные банковские движения: зачисления ${usd(totals.bankIn)}, списания ${usd(totals.bankOut)}, операций ${totals.bankCount}; исключено неоднозначных счетов ${data.bank.excludedAccounts}; последняя видимая синхронизация ${data.bank.latestSync??"неизвестна"}. Включены переводы/оплаты карт, не бизнес-выручка и расходы.`:"Банк не подтвержден, не считать отсутствием операций.",
    "Банковское покрытие по источникам (без реквизитов):\n"+(sources||"нет доступных источников"),
    compare.delta===null?"Сравнение процентов запрещено: "+compare.reasons.join("; ")+". Не называй эти различия падением или ростом бизнеса.":`Изменение зарегистрированных поступлений CRM между двумя полными месяцами ${compare.delta.toFixed(1)}%; не показатель чистой прибыли.`,
    "Не складывать источники. Чистая/валовая прибыль не сверена. Нулевые месяцы могут означать неполные сведения. Первый и последний месяцы могут быть неполными.",
    compare.delta===null?"Помесячные суммы не переданы ИИ, пока нельзя сравнивать периоды. Объясни покрытие и следующие шаги сверки.":`Месяц | поступления CRM | расходы CRM | создано | КП | согласовано | монтаж | стоимость работ | закрытые TintWiz | счета TintWiz | записанная оплата TintWiz | счета без суммы | банк зачисления | банк списания. ${data.rows.length>120?"Ниже последние 120 месяцев; итоги включают весь выбранный период.":""}\n${monthly}`,
    "Объясни динамику по имеющимся цифрам, что подтверждено и что надо сверить для настоящей прибыли. Не давай рекомендаций на основании отсутствующих данных.",
  ].join("\n");
}
