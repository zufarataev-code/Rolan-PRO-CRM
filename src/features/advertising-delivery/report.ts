import { deliveryDates, verifiedDeliveryForRange, type DeliveryScope, type GoogleObservation } from "./evidence";

export type AdChannel = "google" | "meta" | "other";
export type AdBankRow = {name:string;merchant_name?:string|null;category_code?:string|null;amount:unknown;pending:boolean;date:Date;account_id:string};
const round = (n:number) => Math.round(n*100)/100;
function channel(row:AdBankRow):AdChannel{
  const text=(row.name+" "+(row.merchant_name??"")).toLowerCase();
  if (/google\s*\*?\s*ads|\bgoogle ads\b|adwords/.test(text)) return "google";
  if (/facebk|facebook|\bmeta\b.*ads|meta platforms/.test(text)) return "meta";
  return "other";
}
export const explicitOverdraft = (name:string) => /^\s*overdraft(?:\s+fee|\s*$)/i.test(name);
/** Cash evidence: canonical deduplicated accounts; no pending, no ad-related overdraft fees. */
export function advertisingBankReport(rows:AdBankRow[],accounts:{accountId:string;institution:string}[]){
  const accepted=new Set(accounts.filter(a=>/\bbmo\b|\bchase\b/i.test(a.institution)).map(a=>a.accountId));
  if(!accepted.size)return null;
  const posted:Record<AdChannel,number>={google:0,meta:0,other:0};
  const pending:Record<AdChannel,number>={google:0,meta:0,other:0};
  const daily:Record<string,{google:number;meta:number;other:number}>= {};
  let excludedFees=0;
  for(const row of rows){
    if(!accepted.has(row.account_id)||row.category_code!=="ADVERTISING"||!Number.isFinite(Number(row.amount))||Number(row.amount)<=0)continue;
    if(explicitOverdraft(row.name)){if(!row.pending)excludedFees=round(excludedFees+Number(row.amount));continue;}
    const group=row.pending?pending:posted, key=channel(row);
    group[key]=round(group[key]+Number(row.amount));
    if(!row.pending){
      const date=row.date.toISOString().slice(0,10);
      const entry=daily[date]??(daily[date]={google:0,meta:0,other:0});
      entry[key]=round(entry[key]+Number(row.amount));
    }
  }
  return {posted,pending,daily,excludedFees,accounts:accepted.size};
}
export type AdOutcome={projectId:string; direction:string; measured:boolean; proposed:boolean; approved:boolean; paid:boolean; completed:boolean; approvedValue:number; received:number; completedValue:number; gross:number|null};
export type AdLead={id:string;code:string;detail?:string|null};
const leadChannel=(code:string):AdChannel|"unattributed"=>code==="google_ads"?"google":code==="meta"?"meta":code==="google_lead_form"?"other":"unattributed";
export type Funnel={leads:number;linked:number;measured:number;proposed:number;approved:number;paid:number;completed:number;approvedValue:number;received:number;completedValue:number;gross:number;grossKnown:number;grossMissing:number};
const empty=():Funnel=>({leads:0,linked:0,measured:0,proposed:0,approved:0,paid:0,completed:0,approvedValue:0,received:0,completedValue:0,gross:0,grossKnown:0,grossMissing:0});
export function advertisingFunnel(leads:AdLead[]|null,outcomes:Record<string,AdOutcome|undefined>) {
  if(leads===null)return null;
  const groups={google:empty(),meta:empty(),other:empty(),unattributed:empty()};
  const directions:Record<string,Funnel>={};
  const seen=new Set<string>(),projects=new Set<string>();
  function add(row:Funnel,o:AdOutcome|undefined){
    row.leads++;
    if(!o)return;
    row.linked++;
    if(o.measured)row.measured++;
    if(o.proposed)row.proposed++;
    if(o.approved){row.approved++;row.approvedValue=round(row.approvedValue+o.approvedValue);}
    if(o.paid){row.paid++;row.received=round(row.received+o.received);}
    if(o.completed){row.completed++;row.completedValue=round(row.completedValue+o.completedValue);if(o.gross===null)row.grossMissing++;else {row.grossKnown++;row.gross=round(row.gross+o.gross);}}
  }
  for(const lead of leads){
    if(!lead.id||seen.has(lead.id))continue;seen.add(lead.id);
    const raw=outcomes[lead.id];
    // A canonical linked project contributes once. A second linked lead can
    // still count as a lead but its project cannot duplicate the revenue.
    const o=raw&&!projects.has(raw.projectId)?raw:undefined;
    if(o)projects.add(o.projectId);
    const source=leadChannel(lead.code);
    add(groups[source],o);
    const direction=o?.direction||"Не определено";
    add(directions[direction]??(directions[direction]=empty()),o);
  }
  return {groups,directions:Object.entries(directions).map(([direction,data])=>({direction,...data})).sort((a,b)=>b.leads-a.leads)};
}
/** Official reviewed delivery and partial observations are never added to bank cash. */
export function advertisingDeliveryReport(input:{range:DeliveryScope;today:string;evidence:unknown;observed:GoogleObservation[]|null}){
  const end=input.range.end<input.today?input.range.end:input.today;
  const closed={start:input.range.start,end};
  const days=deliveryDates(closed);
  const values=days.length?verifiedDeliveryForRange(input.evidence,closed,input.observed):null;
  const verified=Object.values(values??{});
  const complete=days.length>0&&days.length===verified.length;
  const sums={google:0,meta:0,total:0};
  for(const row of verified){sums.google+=row.google;sums.meta+=row.meta;sums.total+=row.total;}
  const observed=(input.observed??[]).filter(r=>r.currency==="USD"&&r.segments_date.toISOString().slice(0,10)>=closed.start&&r.segments_date.toISOString().slice(0,10)<closed.end);
  const byDay:Record<string,number>={};
  for(const row of observed){const date=row.segments_date.toISOString().slice(0,10);byDay[date]=(byDay[date]??0)+Number(row.cost_amount);}
  const daily=days.map(date=>({date,reviewed:values?.[date]??null,googleObserved:date in byDay?round(byDay[date]):null}));
  return {closedDays:days.length,verifiedDays:verified.length,complete,closedEnd:end,daily,
    reviewed:verified.length?{google:round(sums.google),meta:round(sums.meta),total:round(sums.total)}:null,
    googleObserved:input.observed===null?null:observed.length?{amount:round(observed.reduce((n,r)=>n+(Number(r.cost_amount)||0),0)),days:new Set(observed.map(r=>r.segments_date.toISOString().slice(0,10))).size}:null};
}
export type AdvertisingData={bank:ReturnType<typeof advertisingBankReport>;delivery:ReturnType<typeof advertisingDeliveryReport>;funnel:ReturnType<typeof advertisingFunnel>;closedFunnel:ReturnType<typeof advertisingFunnel>};
