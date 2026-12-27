import type { History } from "./economics";

/** Only a currently verified exact source-ID match. Neither name nor address nor
 * a stale CRM ID can link private historical amounts to the wrong working card. */
export function historicalProject(data:History, workspace:unknown, projectId:string) {
  if (!workspace || typeof workspace!=="object" || Array.isArray(workspace) || !/^[a-z0-9_-]{1,50}$/i.test(projectId))return null;
  const primary=workspace as Record<string,unknown>;
  const all=[...(Array.isArray(primary.orders)?primary.orders:[]),...(Array.isArray(primary.archivedOrders)?primary.archivedOrders:[])];
  const matches=all.filter(o=>o&&typeof o==="object"&&o.id===projectId);
  if(matches.length!==1)return null;
  const actual=String(matches[0]._wizCode??"");
  if(!/^\d{1,22}$/.test(actual))return null;
  const rows=data.rows.filter(r=>r.crm===projectId&&r.internal===actual);
  if(rows.length!==1)return null;
  const row=rows[0],matchesSource=(data.sourceEvidence??[]).filter(e=>e.code===row.id&&e.internal===actual);
  if(matchesSource.length!==1)return null;
  return {row,source:matchesSource[0],person:data.clients[row.c],asOf:data.asOf,projectScope:data.projectScope};
}
