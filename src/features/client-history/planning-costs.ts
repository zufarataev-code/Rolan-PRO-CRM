import type { Film, HistoricalSource, Line, Order, OwnerRateProfile } from "./economics";

/** Planning only, separate from verified cut-plan totals, receipts, payroll and stock.
 * All cents/areas use the existing owner snapshot's units. Never invent a film model. */
export type PlanningCost = {
  film: number | null; crew: number | null; commission: number | null;
  filmComplete: boolean; crewComplete: boolean; complete: boolean;
  area: number | null; areaBasis: "source" | "legacy" | "none";
  filmBasis: "cut" | "glass" | "mixed" | "none";
  status: "closed" | "open" | "held" | "unverified";
  reasons: string[];
  scenarios: {label: string; film: number; crew: number}[];
};

function lineCategory(k: Film): string {
  if (k === "solar") return "solar";
  if (k === "smart") return "smart";
  if (k === "decor") return "decorative";
  if (k === "removal") return "removal";
  if (/^s(?:x|[0-9]+)$/.test(k)) return "security";
  return "unknown";
}

export function historicalPlanningCost(row: Order, source: HistoricalSource | undefined, rates: OwnerRateProfile | undefined): PlanningCost {
  const result: PlanningCost = {film:null,crew:null,commission:null,filmComplete:false,crewComplete:false,complete:false,
    area:null,areaBasis:"none",filmBasis:"none",status:"unverified",reasons:[],scenarios:[]};
  const note=(v:string)=>{if(!result.reasons.includes(v))result.reasons.push(v);};
  const matched=Boolean(source&&source.code===row.id&&source.internal===row.internal);
  if (!matched) { note("Не сверена исходная карточка TintWiz"); return result; }
  const s=source!;
  result.status=s.green?(s.hold||row.history?.hold?"held":"closed"):"open";
  const verifiedArea=s.windows.length>0 && s.glassArea!==null && s.glassArea>0 ? s.glassArea : null;
  const oldArea=Number.isFinite(row.area)&&row.area>0?row.area:null;
  result.area=verifiedArea??oldArea;
  result.areaBasis=verifiedArea!==null?"source":oldArea!==null?"legacy":"none";
  if(result.areaBasis==="legacy")note("Метраж старой выгрузки, точные окна не сверены");
  if(result.area===null)note("Нет площади или размеров");
  if(result.status==="held")note("Статус/сумма/дубль на сверке: только сценарий");
  if(result.status==="open")note("Не завершён: прогноз, не выплата");
  if(result.status==="open"&&(s.hold||row.history?.hold))note("Исходный заказ на сверке");
  if(!rates){note("Нет утверждённых ставок");return result;}
  // Quotes/invoices may support a planning commission even when the job is not complete,
  // but no amount becomes a payment, and a held project is never in completed totals.
  const sale=s.green ? s.greenValue : (row.bill??row.price);
  if (sale!==null&&sale>=0&&rates.managerPercent!==null) result.commission=Math.round(sale*rates.managerPercent/100);
  else note("Нет подтверждённой базы для комиссии");

  const direction=s.direction;
  const ambiguous=/unknown|candidate|alternative|_or_|review|_test|^other$|^internal$|^privacy$/.test(direction);
  const special=/perforated|anti_graffiti|blackout|photochromic|sample|silicone|dual_side|mirror/.test(direction);
  const expected=["solar","smart","decorative","security","removal"].filter(k=>new RegExp("(?:^|_)"+k+"(?:$|_)").test(direction));
  if(ambiguous||!expected.length) {
    note("Не подтверждён вид плёнки/работ");
    if(result.area!==null) {
      // Four explicit category scenarios are not an inferred installed film or an expense.
      for(const [label,k] of [["Solar","solar"],["Smart","smart"],["Декоративная","decor"],["Защитная 12 mil","s12"]] as const) {
        const material=rates.material[k], labor=rates.labor[k];
        if(material!==undefined&&labor!==undefined)result.scenarios.push({label,film:Math.round(result.area*material/100),crew:Math.max(rates.dispatchMinimum,Math.round(result.area*labor/100))});
      }
    }
    return result;
  }
  if(special)note("Специальная плёнка/дополнительная работа: проверить ставку и объём");
  const rowsHaveArea=row.lines.length>0&&row.lines.every(l=>Number.isFinite(l.a)&&l.a>0);
  const exact=verifiedArea!==null&&row.area===verifiedArea&&row.panes===s.windows.reduce((n,w)=>n+w.qty,0)&&rowsHaveArea;
  let lines: Line[]=rowsHaveArea?row.lines.filter(l=>expected.includes(lineCategory(l.k))):[];
  const unmatched = row.lines.some(l=>!expected.includes(lineCategory(l.k)));
  const missingKinds=expected.filter(k=>!lines.some(l=>lineCategory(l.k)===k));
  // One simple, verified direction can use the measured glass area even when an
  // operational counterpart is a placeholder. This is a lower-bound estimate, not roll usage.
  const simple=expected.length===1&&!special;
  if(simple&&result.area!==null&&(!exact||!lines.length)) {
    const k=expected[0], matching=lines.map(l=>l.k);
    const film:Film|undefined=k==="solar"?"solar":k==="smart"?"smart":k==="decorative"?"decor":k==="removal"?"removal":
      k==="security"&&matching.length&&new Set(matching).size===1?matching[0]:undefined;
    if(film)lines=[{k:film,a:result.area,n:row.panes,src:"Площадь",models:[],roll:null}];
  }
  const lineArea=lines.filter(l=>l.k!=="removal").reduce((n,l)=>n+l.a,0);
  const onlyRemoval=expected.length===1&&expected[0]==="removal";
  const areasAgree=onlyRemoval||result.area!==null&&lineArea===result.area;
  if(!areasAgree)note("Нужно распределить площадь по услугам");
  if(unmatched||missingKinds.length&&!simple)note("Часть позиций/снятие не распределены");
  // For mixed or unsupported geometry do not assign a stale total-area line.
  if(!simple&&!exact){note("Смешанные услуги: нет согласованных размеров по позициям");return result;}
  if(!lines.length){
    note("Нет позиции с утверждённой ставкой");
    if(result.area!==null&&simple&&expected[0]==="security")for(const [label,k] of [["Защитная 12 mil","s12"],["Защитная 24 mil","s24"]] as const) {
      const material=rates.material[k],labor=rates.labor[k];
      if(material!==undefined&&labor!==undefined)result.scenarios.push({label,film:Math.round(result.area*material/100),crew:Math.max(rates.dispatchMinimum,Math.round(result.area*labor/100))});
    }
    return result;
  }
  let material=0, work=0, materialCount=0, workCount=0, cutCount=0, glassCount=0;
  let filmMissing=false, workMissing=false;
  for(const l of lines) {
    if(l.k!=="removal"){
      const materialRate=rates.material[l.k];
      if(materialRate===undefined){filmMissing=true;note("Нет ставки материала: "+l.k);}
      else {
        const cut=exact&&l.roll!==null&&l.roll!==undefined&&l.roll>=l.a?l.roll:null;
        material+=(cut??l.a)*materialRate/100;materialCount++;
        if(cut!==null)cutCount++;else glassCount++;
      }
    }
    const laborRate=rates.labor[l.k];
    if(laborRate===undefined){workMissing=true;note("Нет ставки монтажа: "+l.k);}
    else {work+=l.a*laborRate/100;workCount++;}
  }
  if(onlyRemoval){result.film=0;result.filmBasis="none";}
  else if(materialCount){result.film=Math.round(material);result.filmBasis=cutCount&&glassCount?"mixed":cutCount?"cut":"glass";}
  if(glassCount)note("Плёнка по площади стекла: нижняя оценка, не фактический расход рулона");
  if(workCount)result.crew=Math.max(rates.dispatchMinimum,Math.round(work));
  if(result.crew!==null)note("Монтаж: расчёт одного выезда, не перечисленная зарплата");
  const scopeComplete=areasAgree&&!unmatched&&(!missingKinds.length||simple)&&!special;
  // Mark completeness of the model only, never factual cost or payment.
  result.filmComplete=result.film!==null&&!filmMissing&&scopeComplete;
  result.crewComplete=result.crew!==null&&!workMissing&&scopeComplete;
  result.complete=result.filmComplete&&result.crewComplete&&result.commission!==null;
  return result;
}

type MoneyCoverage={cents:number;count:number};
const amt=():MoneyCoverage=>({cents:0,count:0});
export type PlanningCoverage={
  count:number;complete:number;film:MoneyCoverage;crew:MoneyCoverage;commission:MoneyCoverage;
  partial:number;scenarios:number;none:number;areaCount:number;
};
export type PlanningBreakdown={closed:PlanningCoverage;open:PlanningCoverage;held:PlanningCoverage;unverified:PlanningCoverage};
const empty=():PlanningCoverage=>({count:0,complete:0,film:amt(),crew:amt(),commission:amt(),partial:0,scenarios:0,none:0,areaCount:0});
export const emptyPlanningBreakdown=():PlanningBreakdown=>({closed:empty(),open:empty(),held:empty(),unverified:empty()});
export function addPlanningCost(b:PlanningBreakdown,p:PlanningCost) {
  const row=b[p.status];row.count++;if(p.complete)row.complete++;
  if(p.area!==null)row.areaCount++;
  const add=(x:MoneyCoverage,n:number|null)=>{if(n!==null){x.cents+=n;x.count++;}};
  add(row.film,p.film);add(row.crew,p.crew);add(row.commission,p.commission);
  if(!p.complete){
    if(p.film!==null||p.crew!==null||p.commission!==null)row.partial++;
    else if(p.scenarios.length)row.scenarios++;
    else row.none++;
  }
}
