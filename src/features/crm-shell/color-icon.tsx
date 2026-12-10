import type { LucideIcon } from "lucide-react";

const icons: Record<string, [string, string, string, string?]> = {
  home:["#78ccff","#225db5","M3 3h8v8H3zm10 0h8v5h-8zm0 7h8v11h-8zM3 13h8v8H3z","M4.5 5h5v4h-5zm10 7h5v2h-5z"],
  control:["#ae8cf4","#6c40a2","M12 2a10 10 0 1 0 10 10h-2a8 8 0 1 1-8-8z M12 6a6 6 0 1 0 6 6h-2a4 4 0 1 1-4-4z","M12 10a2 2 0 1 0 2 2l6-6-2-2z"],
  lead:["#5de1c4","#0c7966","M3 4h18l2 9v6a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-6z","M3.5 13h5l2 3h3l2-3h5l-1.5-7H5z"],
  mail:["#89c9ff","#2362b0","M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z","M3 6l9 7 9-7v3l-9 7-9-7z"],
  inbox:["#51dbc0","#146b79","M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-8l-5 4v-4H5a3 3 0 0 1-3-3z","M6 7h12v2H6zm0 4h8v2H6z"],
  bell:["#ffd467","#a65a11","M12 2a2 2 0 0 1 2 2v1c3 .9 5 3.3 5 7v3l2 3v1H3v-1l2-3v-3c0-3.7 2-6.1 5-7V4a2 2 0 0 1 2-2z","M9 20h6a3 3 0 0 1-6 0z M7 15h10v1H7z"],
  project:["#b6a2f9","#6742a2","M2 5a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z","M5 10h14v2H5zm0 5h8v2H5z"],
  calendar:["#a9d8ff","#2668af","M4 4h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z","M2 7h20v3H2zm5-6h2v6H7zm8 0h2v6h-2zM6 13h3v3H6zm5 0h3v3h-3zm5 0h3v3h-3z"],
  task:["#8cebb5","#166449","M3 4h18v17H3z","M7 12l3 3 7-7 1.5 1.5-8.5 8.5-4.5-4.5z"],
  people:["#80cfff","#3e66b6","M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 10a7 7 0 0 0-7 7v1h14v-1a7 7 0 0 0-7-7z","M17 5a3 3 0 0 1 0 6h-2l.5-1.4a5 5 0 0 0-.5-4.6zm-.5 8a5.5 5.5 0 0 1 5.5 5.5V21h-4v-1c0-2.7-.9-4.5-2.3-6.9z"],
  file:["#d0bbf7","#6c3fa0","M5 2h10l5 5v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z","M14 2v6h6zM7 11h10v2H7zm0 4h10v2H7z"],
  money:["#fde09b","#9c5c10","M2 6h20v13H2z","M8 12.5a4 4 0 1 0 8 0 4 4 0 0 0-8 0zM4 9h2v2H4zm14 5h2v2h-2z"],
  phone:["#98e9d3","#0b7868","M5 2h4l2 5-3 2a14 14 0 0 0 7 7l2-3 5 2v4a3 3 0 0 1-3 3C10 22 2 14 2 5a3 3 0 0 1 3-3z","M5 4h2l1 3-2 1zM17 16l3 1v2h-4z"],
  pin:["#f9a6b9","#9b3252","M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7z","M12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  tags:["#ffe09b","#9a5620","M2 3h10l10 10-9 9L2 11z","M7 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm3 7 4 4 5-5-1-1-4 4-3-3z"],
  chart:["#b2a5ff","#6349ad","M3 3h2v16h17v2H3zM8 12h3v5H8zm5-4h3v9h-3zm5-5h3v14h-3z","M18 3h3v14h-3z"],
  school:["#93ccff","#285b99","M1 8l11-5 11 5-11 5zM5 12l7 3 7-3v5c-4 4-10 4-14 0z","M21 10h2v8h-2zM5 15l7 3 7-3v2c-4 4-10 4-14 0z"],
  gift:["#f9b0e9","#9c3989","M2 9h20v5h-2v8H4v-8H2zM7 3c3 0 4 2 5 4 1-2 2-4 5-4a3 3 0 0 1 0 6H7a3 3 0 0 1 0-6z","M11 9h2v13h-2zM4 14h16v1H4z"],
  star:["#ffdb71","#a05a13","M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z","M12 5l1.5 4 4.5.6-3.3 3.1.7 4.2-3.4-2z"],
  settings:["#a2c5ec","#406391","M10 2h4l1 3 3 1 3-1 2 4-2 2v2l2 2-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-2v-2L1 9l2-4 3 1 3-1z","M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"],
  stock:["#f4c388","#9b562a","M2 6l10-4 10 4v13l-10 3-10-3z","M2 6l10 4 10-4v2l-9 3.6V22h-2V11.6L2 8z"],
};
const nav: Record<string,string> = {
  "/crm":"home","/legacy-crm/control-center":"control","/crm/leads":"lead","/mail":"mail","/crm/projects":"project",
  "/crm/calendar":"calendar","/crm/tasks":"task","/crm/clients":"people","/crm/inventory":"stock",
  "/crm/section/team":"people","/crm/section/proposals":"file","/crm/section/quickEntry":"task",
  "/crm/section/accounting":"money","/legacy-crm/bank":"money","/crm/section/payroll":"money",
  "/crm/section/paymentsdue":"money","/crm/section/ratesCosts":"file",
  "/crm/section/coldcalls":"phone","/crm/section/installerOps":"pin","/crm/section/servicePricing":"tags","/crm/section/reports":"chart",
  "/crm/section/academy":"school","/crm/section/referrals":"gift","/crm/section/reviews":"star","/crm/section/settings":"settings",
};
export function CrmColorIcon({ kind, href, fallback: Fallback, size = 20 }: { kind?: string; href?: string; fallback?: LucideIcon; size?: number }) {
  const key = kind ?? (href ? nav[href] : undefined);
  const icon = key ? icons[key] : undefined;
  if (!icon) return Fallback ? <Fallback aria-hidden="true" className="rp-ink-icon shrink-0" size={size}/> : null;
  const [base, detail, silhouette, inner] = icon;
  return <svg aria-hidden="true" className="rp-ink-icon shrink-0" data-color-icon={key} width={size} height={size} viewBox="0 0 24 24">
    <path d={silhouette} fill={base} stroke={detail} strokeWidth=".65" strokeLinejoin="round"/>
    {inner && <path d={inner} fill={detail}/>}
  </svg>;
}
