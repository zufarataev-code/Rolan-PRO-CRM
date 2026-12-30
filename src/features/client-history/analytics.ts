import { estimate, initial, twoShares, type History, type HistoricalSource, type Order, type OwnerRateProfile } from "./economics";
import { historicalPlanningCost, emptyPlanningBreakdown, addPlanningCost, type PlanningBreakdown } from "./planning-costs";

/** Source scope, not operational category: each order has exactly one group.
 * Unknown, candidates, mixed scopes and non-film work must remain visible. */
export function historicalDirection(direction: string): string {
  if (direction === "unknown" || /unknown|candidate|alternative|_or_|review|_test/.test(direction)) return "Уточнить";
  if (direction.startsWith("mixed_") || direction === "perforated_solar_dual_side") return "Смешанные";
  if (direction === "solar" || direction.startsWith("solar_")) return "Солнцезащитная";
  if (direction === "smart" || direction.startsWith("smart_")) return "Smart";
  if (direction === "security" || direction.startsWith("security_")) return "Защитная";
  if (direction === "decorative" || direction.startsWith("decorative_") || direction === "blackout") return "Декоративная";
  if (direction.startsWith("anti_graffiti")) return "Антивандальная";
  if (direction.startsWith("perforated")) return "Перфорированная";
  if (direction.startsWith("removal")) return "Снятие";
  if (direction === "privacy") return "Приватность · уточнить модель";
  return "Прочие";
}

export type HistoricalEstimate = {
  film: number | null; crew: number | null; rinat: number | null; nurik: number | null;
  manager: number | null; extras: number | null; contribution:number|null; margin: number | null; roll: number | null;
  exactGeometry: boolean; directionCompatible:boolean; eligible: boolean;
};
/** Explicit source direction must agree with the line categories used for rates.
 * A legacy Solar label cannot price Smart work, or an unknown specialty film. */
function compatibleDirection(row:Order, source:HistoricalSource){
  const k=source.direction, group=historicalDirection(k);
  if(group==="Уточнить"||group==="Прочие"||group==="Антивандальная"||group==="Перфорированная"||group.startsWith("Приватность"))return false;
  const kinds=new Set<string>(row.lines.map(l=>l.k==="smart"?"smart":l.k==="solar"?"solar":l.k==="decor"?"decorative":l.k==="removal"?"removal":/^s[0-9]+$/.test(l.k)?"security":"unknown"));
  if(kinds.has("unknown"))return false;
  const expected=["solar","smart","decorative","security","removal"].filter(x=>new RegExp("(?:^|_)"+x+"(?:$|_)").test(k));
  if(k==="blackout")expected.push("decorative");
  if(!expected.length||!expected.every(x=>kinds.has(x)))return false;
  return [...kinds].every(x=>expected.includes(x)) && !/perforated|mirror|privacy|blackout|silicone|sample|glass/.test(k.replace(/^(?:blackout|solar_privacy|decorative_blackout)$/,""));
}
/** Monetary values are cents, areas hundredths of sqft. No payroll accruals or bank entries.
 * Legacy order geometry must agree with the verified live source before using cut data.
 * Only an unheld closed source can contribute to totals. */
export function historicalEstimate(row: Order, source: HistoricalSource, profile?: OwnerRateProfile): HistoricalEstimate {
  const exactGeometry = row.id === source.code && row.internal === source.internal &&
    source.windows.length > 0 && source.glassArea !== null && source.glassArea > 0 &&
    row.area === source.glassArea && row.panes === source.windows.reduce((n,w)=>n+w.qty,0) &&
    row.lines.length > 0;
  const eligible = source.green && !source.hold && !row.history?.hold && row.id === source.code && row.internal === source.internal;
  const directionCompatible=compatibleDirection(row,source);
  const costReady=exactGeometry&&directionCompatible;
  const missing = {film:null,crew:null,rinat:null,nurik:null,manager:null,extras:null,contribution:null,margin:null,roll:null,exactGeometry,directionCompatible,eligible};
  if (!profile || !eligible) return missing;
  // Green value is the independently checked source value; do not substitute an unrelated old quote.
  const result = estimate({...row, bill:source.greenValue, price:null}, {...initial, manager:profile.managerPercent, ownerProfile:profile});
  const film = costReady ? result.film : null;
  const crew = costReady ? result.work : null;
  const [rinat,nurik] = twoShares(crew);
  const roll = costReady && row.lines.filter(l=>l.k!=="removal").every(l=>l.roll!=null)
    ? row.lines.filter(l=>l.k!=="removal").reduce((n,l)=>n+(l.roll??0),0) : null;
  const extras = costReady ? row.history?.extrasCents ?? null : null;
  // An approved quote is not an invoice or received money. Show its commission on
  // the detail only as a scenario; the aggregate below admits invoice basis only.
  const manager = source.greenValue === null ? null : result.fee;
  const contribution = source.greenValueBasis==="invoice" && source.greenValue!==null && film!==null && crew!==null && manager!==null
    ? source.greenValue-film-crew-manager : null;
  const margin=contribution!==null&&extras!==null?contribution-extras:null;
  return {film,crew,rinat,nurik,manager,extras,contribution,margin,roll,exactGeometry,directionCompatible,eligible};
}

export type CoveredAmount = { cents: number; count: number };
type Counts = { reviewed:number; geometry:number; matchedGeometry:number; green:number; heldGreen:number; unknown:number;
  invoice:CoveredAmount; heldInvoice:CoveredAmount; quote:CoveredAmount; film:CoveredAmount; crew:CoveredAmount;
  manager:CoveredAmount; rinat:CoveredAmount; nurik:CoveredAmount; contribution:CoveredAmount; margin:CoveredAmount };
export type HistoricalAnalyticsRow = Counts & {key:string; receipts:CoveredAmount; planning:PlanningBreakdown};
export type HistoricalAnalytics = {
  asOf:string; scope:NonNullable<History["projectScope"]>; ratesAsOf:string|null;
  total:HistoricalAnalyticsRow; months:HistoricalAnalyticsRow[]; directions:HistoricalAnalyticsRow[];
  directionByMonth:Record<string,HistoricalAnalyticsRow[]>;
};
const amount = ():CoveredAmount=>({cents:0,count:0});
const empty = (key:string):HistoricalAnalyticsRow=>({key,planning:emptyPlanningBreakdown(),reviewed:0,geometry:0,matchedGeometry:0,green:0,heldGreen:0,unknown:0,
  invoice:amount(),heldInvoice:amount(),quote:amount(),film:amount(),crew:amount(),manager:amount(),rinat:amount(),nurik:amount(),contribution:amount(),margin:amount(),receipts:amount()});
function add(dst:CoveredAmount,value:number|null) { if(value!==null){dst.cents+=value;dst.count++;} }
function addOrder(dst:HistoricalAnalyticsRow, source:HistoricalSource, cost:HistoricalEstimate) {
  dst.reviewed++; if(source.windows.length)dst.geometry++; if(cost.exactGeometry)dst.matchedGeometry++;
  if(historicalDirection(source.direction)==="Уточнить")dst.unknown++;
  if(!source.green)return;
  dst.green++; if(!cost.eligible)dst.heldGreen++;
  if(source.greenValueBasis==="invoice"){add(dst.invoice,source.greenValue);if(!cost.eligible)add(dst.heldInvoice,source.greenValue);}
  if(source.greenValueBasis==="approved_quote")add(dst.quote,source.greenValue);
  add(dst.film,cost.film);add(dst.crew,cost.crew);add(dst.rinat,cost.rinat);add(dst.nurik,cost.nurik);
  if(source.greenValueBasis==="invoice")add(dst.manager,cost.manager);
  add(dst.contribution,cost.contribution);add(dst.margin,cost.margin);
}
/** Creation cohort and dated receipt streams deliberately stay distinct. Never
 * merge these aggregates with CRM journal or bank sums. */
export function buildHistoricalAnalytics(history:History):HistoricalAnalytics|null {
  const scope=history.projectScope, sources=history.sourceEvidence;
  if(!scope || !sources?.length)return null;
  const rows=new Map(history.rows.map(r=>[r.id,r])), months=new Map<string,HistoricalAnalyticsRow>(), directions=new Map<string,HistoricalAnalyticsRow>();
  const byMonth=new Map<string,Map<string,HistoricalAnalyticsRow>>();
  const total=empty("all");
  const get=(map:Map<string,HistoricalAnalyticsRow>,key:string)=>{let row=map.get(key);if(!row){row=empty(key);map.set(key,row);}return row;};
  for(const source of sources) {
    const row=rows.get(source.code);
    if(!row || row.internal!==source.internal)continue;
    const key=historicalDirection(source.direction);
    if(row.date>=scope.from && row.date<=scope.to){
      const month=row.date.slice(0,7);
      const cost=historicalEstimate(row,source,history.ownerRates);
      let m=byMonth.get(month); if(!m){m=new Map();byMonth.set(month,m);}
      const planning=historicalPlanningCost(row,source,history.ownerRates);
      for(const target of [total,get(months,month),get(directions,key),get(m,key)]){addOrder(target,source,cost);addPlanningCost(target.planning,planning);}
    }
    for(const payment of source.datedReceipts){
      const day=payment.date.slice(0,10);
      if(day<scope.from||day>scope.to)continue;
      // The validated source snapshot rejects duplicate invoice/date/amount references.
      add(total.receipts,payment.cents);
      const month=payment.date.slice(0,7);
      add(get(months,month).receipts,payment.cents);add(get(directions,key).receipts,payment.cents);
      let m=byMonth.get(month);if(!m){m=new Map();byMonth.set(month,m);}
      add(get(m,key).receipts,payment.cents);
    }
  }
  // Include rows missing a verified source in the planning coverage only.
  const matched=new Map(sources.map(s=>[s.code,s.internal]));
  for(const row of history.rows){
    if(row.date<scope.from||row.date>scope.to||matched.get(row.id)===row.internal)continue;
    const month=row.date.slice(0,7),key="Нет источника";
    let m=byMonth.get(month);if(!m){m=new Map();byMonth.set(month,m);}
    const p=historicalPlanningCost(row,undefined,history.ownerRates);
    for(const target of [total,get(months,month),get(directions,key),get(m,key)])addPlanningCost(target.planning,p);
  }
  const sorted=(m:Map<string,HistoricalAnalyticsRow>)=>[...m.values()].sort((a,b)=>b.reviewed-a.reviewed||a.key.localeCompare(b.key));
  return {asOf:history.asOf,scope,ratesAsOf:history.ownerRates?.effectiveDate??null,total,
    months:[...months.values()].sort((a,b)=>a.key.localeCompare(b.key)),directions:sorted(directions),
    directionByMonth:Object.fromEntries([...byMonth].map(([month,map])=>[month,sorted(map)]))};
}
