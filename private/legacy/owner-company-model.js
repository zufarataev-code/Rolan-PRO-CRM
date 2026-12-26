// Owner dashboard aggregate. Reuses the workspace's own project, debt and journal
// functions and returns no client records. Current-rate estimates exclude historical jobs.
function ownerCompanyModel(user, request) {
  if(user.role!=='owner')return {error:'forbidden'};
  const from=request.from,to=request.to;
  const day=v=>v&&Number.isFinite(new Date(v).getTime())?(/^\d{4}-\d{2}-\d{2}$/.test(String(v))?String(v):crmShellDayKey(new Date(v))):'';
  const orders=financialOrders(crmShellOrders(user));
  const installed=orders.filter(o=>day(o.installationDoneAt)>=from&&day(o.installationDoneAt)<=to);
  const serviceLines=new Map();
  const estimate={projects:0,material:0,labor:0,manager:0,other:0};
  let excludedHistorical=0;
  for(const o of installed){
    try{
      for(const line of projectLines(o)||[]){
        const title=projectLineDirectionInfo(line).title||'Без направления';
        const row=serviceLines.get(title)||{title,lines:0,value:0};
        row.lines++;row.value+=Number(line.price)||0;serviceLines.set(title,row);
      }
    }catch(error){/* no guessed direction */}
    // Never reprice old or imported work using today's wage rules.
    if(o.quickProjectImportedCompleted||o.quickEntryDraft||o.historyMode||o._imported||o._importSource||o.historicalSource||o.tintwizProjectId||day(o.installationDoneAt)<'2026-12-01'){excludedHistorical++;continue;}
    try{
      const p=orderPSS(o);
      if(![p.film,p.installers,p.manager,p.total].every(Number.isFinite)||p.total<=0||Number(orderRevenue(o))<=0)continue;
      estimate.projects++;estimate.material+=p.film;estimate.labor+=p.installers;estimate.manager+=p.manager;estimate.other+=p.total-p.film-p.installers-p.manager;
    }catch(error){/* unknown */}
  }
  let payrollJournal=null;
  // Same business journal as ownerDynamics, just smaller date buckets.
  const duration=Math.round((new Date(to+'T00:00:00Z')-new Date(from+'T00:00:00Z'))/86400000)+1;
  const trendUnit=request.unit==='year'||duration>62?'month':request.unit==='month'||duration>14?'week':'day';
  const key=d=>{
    if(trendUnit==='month')return d.slice(0,7);
    if(trendUnit==='day')return d;
    const dt=new Date(d+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()-((dt.getUTCDay()+6)%7));return dt.toISOString().slice(0,10);
  };
  const journal=new Map();
  for(let cursor=new Date(from+'T00:00:00Z');cursor.toISOString().slice(0,10)<=to;cursor.setUTCDate(cursor.getUTCDate()+1)){
    const k=key(cursor.toISOString().slice(0,10));if(!journal.has(k))journal.set(k,{key:k,received:0,spent:0,records:0});
  }
  for(const t of financeAllRows()){
    const d=day(t.date);if(d<from||d>to||t.scope!=='business'||!['income','expense'].includes(t.type))continue;
    const amount=Number(t.amount)||0,row=journal.get(key(d));if(!row)continue;
    row[t.type==='income'?'received':'spent']+=amount;row.records++;
    if(t.type==='expense'&&t.category==='payroll')payrollJournal=(payrollJournal||0)+amount;
  }
  const overview=crmShellOverview(user,{period:'day',shift:0});
  return {active:overview.activeCount,owedTotal:overview.owedTotal??null,owedCount:overview.owedCount??null,installs:installed.length,serviceLines:[...serviceLines.values()].sort((a,b)=>b.lines-a.lines),costEstimate:estimate.projects?estimate:null,excludedHistorical,payrollJournal,journalTrend:[...journal.values()],trendUnit};
}
