import { historyCovered, sumTimeline, validDay, type Timeline } from "@/features/owner-analytics/model";
import {leadAnalytics, type LeadAnalytics} from "@/features/crm-shell/lead-analytics";
import {leadRows,type ApiLead,type LeadStage} from "@/features/crm-shell/leads";
import type {CrmLeadLink} from "@/features/crm-shell/types";
import {safeBankAccounts} from "@/features/owner-analytics/model";

export type Unit="day"|"week"|"month"|"year"|"custom";
export type Range={from:string;to:string};
export type PeriodPair={unit:Unit;current:Range;previous:Range;partial:boolean};
const date=(day:string)=>new Date(day+"T00:00:00Z");
const key=(d:Date)=>d.toISOString().slice(0,10);
const shift=(day:string,days:number)=>{const d=date(day);d.setUTCDate(d.getUTCDate()+days);return key(d);};
export function businessDay(value:string|Date=new Date()) {
  if(typeof value==="string"&&validDay(value))return value;
  const d=typeof value==="string"?new Date(value):value;
  if(!Number.isFinite(d.getTime()))return "";
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(p=>[p.type,p.value]));
  return parts.year+"-"+parts.month+"-"+parts.day;
}
export function periodPair(unit:Unit,today:string,custom?:Range):PeriodPair|null{
  if(!validDay(today))return null;
  if(unit==="custom"){
    if(!custom||!validDay(custom.from)||!validDay(custom.to)||custom.from>custom.to||custom.to>today)return null;
    const days=Math.round((date(custom.to).getTime()-date(custom.from).getTime())/86400000)+1;
    if(days>3660)return null;
    return {unit,current:custom,previous:{from:shift(custom.from,-days),to:shift(custom.from,-1)},partial:custom.to===today};
  }
  const d=date(today);
  let start:string,previousFrom:string;
  if(unit==="day"){start=today;previousFrom=shift(start,-1);}
  else if(unit==="week"){
    start=shift(today,-((d.getUTCDay()+6)%7));previousFrom=shift(start,-7);
  }else if(unit==="month"){
    d.setUTCDate(1);start=key(d);d.setUTCMonth(d.getUTCMonth()-1);previousFrom=key(d);
  }else{
    start=today.slice(0,4)+"-01-01";previousFrom=String(Number(today.slice(0,4))-1)+"-01-01";
  }
  return {unit,current:{from:start,to:today},previous:{from:previousFrom,to:shift(start,-1)},partial:true};
}
function covered(t:Timeline,range:Range) {
  return historyCovered(t,range.from,range.to)&&!!t.bank.available&&!t.bank.excludedAccounts&&t.bank.sources.length>0&&t.bank.sources.every(s=>!s.excludedAccounts&&!!s.firstPosted&&s.firstPosted<=range.from&&!!s.lastPosted&&s.lastPosted>=range.to&&!!s.lastSync&&s.lastSync.slice(0,10)>=range.to);
}
/** Never promote partial recorded periods into a change percentage. */
export function comparisonState(pair:PeriodPair,current:Timeline|null,previous:Timeline|null) {
  const reasons:string[]=[];
  if(pair.partial)reasons.push("Текущий период ещё не закончен");
  if(!current||!previous||!covered(current,pair.current)||!covered(previous,pair.previous))reasons.push("Покрытие банка или архива не подтверждено для обоих периодов");
  if(!current?.rows.some(r=>r.journalIn||r.journalOut)||!previous?.rows.some(r=>r.journalIn||r.journalOut))reasons.push("Не найдены записанные движения CRM для обоих периодов");
  return {canCompare:!reasons.length,reasons};
}
export type SalesSummary={analytics:LeadAnalytics;explicitWon:number;linked:number;noReachedMark:number;dueFollowUps:number;firstTouch:{medianMinutes:number|null;sample:number};cohortCount:number};
/** The sales cohort is defined by date received in Los Angeles. Outcomes are live, not assumed historical states. */
export function salesSummary(leads:ApiLead[],stages:LeadStage[],links:Record<string,CrmLeadLink>,range:Range,now:string):SalesSummary{
  const rows=leadRows(leads,stages).filter(r=>{const d=businessDay(r.receivedAt);return d>=range.from&&d<=range.to;});
  const delays:number[]=[];
  let dueFollowUps=0;
  for(const row of rows){
    const created=Date.parse(row.receivedAt);
    const touch=(row.reconciliation?.events||[]).filter(e=>e.direction==="out"&&Date.parse(e.at)>=created).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))[0];
    if(touch&&Number.isFinite(created))delays.push((Date.parse(touch.at)-created)/60000);
    if(!row.stageClosed&&row.reconciliation?.next_touch_at&&Date.parse(row.reconciliation.next_touch_at)<=Date.parse(now))dueFollowUps++;
  }
  delays.sort((a,b)=>a-b);
  const middle=Math.floor(delays.length/2),median=!delays.length?null:delays.length%2?delays[middle]:(delays[middle-1]+delays[middle])/2;
  const analytics=leadAnalytics(rows,links);
  return {analytics,explicitWon:analytics.totals.verifiedWon,linked:rows.filter(r=>links[r.id]&&!links[r.id].archived).length,noReachedMark:rows.filter(r=>!r.stageClosed&&r.contactTag!=="REACHED").length,dueFollowUps,firstTouch:{medianMinutes:median,sample:delays.length},cohortCount:rows.length};
}

export type AccountInput={accountId:string;institution:string;mask:string|null;type:string;subtype:string|null;currency:string;current:number|null;available:number|null;updatedAt:string|null};
export type CashSnapshot={available:number|null;included:number;excluded:number;stale:number;accounts:{institution:string;current:number|null;available:number|null;updatedAt:string|null;fresh:boolean}[]};
export function cashSnapshot(accounts:AccountInput[],now:string,production:boolean):CashSnapshot {
  const usd=accounts.filter(a=>a.currency==="USD"&&a.type==="depository");
  const safe=safeBankAccounts(usd.map(a=>({id:a.accountId,institution:a.institution,type:a.type,subtype:a.subtype,mask:a.mask})));
  const ids=new Set(safe.ids);
  const included=usd.filter(a=>ids.has(a.accountId)).map(a=>({institution:a.institution,current:a.current,available:a.available,updatedAt:a.updatedAt,fresh:!!a.updatedAt&&Date.parse(now)>=Date.parse(a.updatedAt)&&Date.parse(now)-Date.parse(a.updatedAt)<=86400000}));
  const stale=included.filter(a=>!a.fresh||a.available===null||!Number.isFinite(a.available)).length;
  const available=production&&included.length&&!safe.excludedAccounts&&!stale?included.reduce((s,a)=>s+(a.available??0),0):null;
  return {available,included:included.length,excluded:safe.excludedAccounts,stale,accounts:production?included:[]};
}
export type OpsSummary={active:number;owedTotal:number|null;owedCount:number|null;installs:number;serviceLines:{title:string;lines:number;value:number}[];costEstimate:{projects:number;material:number;labor:number;manager:number;other:number}|null;excludedHistorical:number;payrollJournal:number|null;journalTrend:{key:string;received:number;spent:number;records:number}[];trendUnit:"day"|"week"|"month"};
export type CompanyDashboard={pair:PeriodPair;current:Timeline|null;previous:Timeline|null;sales:SalesSummary|null;ops:OpsSummary|null;cash:CashSnapshot|null;asOf:string};
export function ledgerTotals(t:Timeline|null){if(!t)return null;const sum=sumTimeline(t.rows);return {receipts:sum.journalIn,expenses:sum.journalOut,known:!!(sum.journalIn||sum.journalOut),postedCount:sum.bankCount,postedIn:sum.bankIn,postedOut:sum.bankOut,created:sum.created,proposed:sum.proposed,accepted:sum.accepted,installed:sum.installed};}
