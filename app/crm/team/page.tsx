"use client";

import { useState } from "react";

import { ContractorsDirectory } from "@/features/contractors/directory";
import { useCrmRole } from "@/features/crm-shell/shell";
import { PageHeader } from "@/features/crm-shell/ui";
import { WorkingFrame } from "@/features/crm-shell/working-frame";

export default function CrmTeamPage() {
  const role = useCrmRole();
  const [tab, setTab] = useState<"staff" | "offstaff">("staff");

  if (role !== "owner") {
    return <PageHeader title="Команда" sub="Этот раздел открыт только владельцу." />;
  }

  return (
    <div className="crm-team grid gap-4">
      <PageHeader title="Команда" sub="Штатные сотрудники и внештатные исполнители." />
      <div className="crm-team-tabs flex flex-wrap gap-2" role="tablist" aria-label="Команда">
        <button type="button" role="tab" aria-selected={tab === "staff"} className={tab === "staff" ? "is-on" : ""} onClick={() => setTab("staff")}>
          Штатные
        </button>
        <button type="button" role="tab" aria-selected={tab === "offstaff"} className={tab === "offstaff" ? "is-on" : ""} onClick={() => setTab("offstaff")}>
          Внештатные
        </button>
      </div>
      {tab === "staff" ? (
        <div className="crm-team-staff">
          <WorkingFrame src="/legacy-crm#/section/team" title="Штатные сотрудники" />
        </div>
      ) : (
        <ContractorsDirectory offstaff />
      )}
    </div>
  );
}
