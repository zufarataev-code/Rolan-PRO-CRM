"use client";
import Link from "next/link";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import type { HistoricalSource, Order, Person, History } from "@/features/client-history/economics";
import { HistoricalSourceEvidence } from "@/features/client-history/source-evidence";
import "@/features/client-history/report.css";
export default function ProjectHistoryPage() {
  const project = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("project") || "";
  const {data,error,loading}=useCrmData<{project:{row:Order;source:HistoricalSource;person:Person;asOf:string;projectScope?:History["projectScope"]}|null}>(
    "/api/v1/crm-ui/clients/history?view=project&project_id="+encodeURIComponent(project)
  );
  if(!data)return loading?<LoadingBlock/>:<LoadError message={error}/>;
  if(!data.project)return <p>Подтверждённой исходной истории по этой карточке пока нет. Нужна точная сверка ID TintWiz.</p>;
  const {row,source,person,asOf,projectScope}=data.project;
  // This read-only view never renders a save or upload control and cannot
  // overwrite the full owner report.
  const single:History={version:1,asOf,projectScope,clients:{[person.id]:person},rows:[row],bank:[],receipts:[],sourceEvidence:[source]};
  return <div className="rph"><Link href={"/crm/projects/"+encodeURIComponent(project)}>← Рабочая карточка</Link><HistoricalSourceEvidence data={single} project={project}/></div>;
}
