"use client";

import { useEffect, useState } from "react";

import { ContractorsDirectory } from "@/features/contractors/directory";
import { useCrmRole } from "@/features/crm-shell/shell";
import { PageHeader } from "@/features/crm-shell/ui";

export default function CrmTeamPage() {
  const role = useCrmRole();
  const [tab, setTab] = useState<"staff" | "offstaff">("staff");

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.rpTeamTab = tab;
    window.dispatchEvent(new Event("rp-crm-team-tab"));
    return () => {
      delete root.dataset.rpTeamTab;
      window.dispatchEvent(new Event("rp-crm-team-tab"));
    };
  }, [tab]);

  if (role !== "owner") {
    return <PageHeader title="Команда" sub="Этот раздел открыт только владельцу." />;
  }

  return (
    <div className="crm-team grid gap-4" data-staff={tab === "staff" ? "1" : undefined}>
      <PageHeader title="Команда" sub="Штатные сотрудники и внештатные исполнители." />
      <div className="crm-team-tabs flex flex-wrap gap-2" role="tablist" aria-label="Команда">
        <button type="button" role="tab" aria-selected={tab === "staff"} className={tab === "staff" ? "is-on" : ""} onClick={() => setTab("staff")}>
          Штатные
        </button>
        <button type="button" role="tab" aria-selected={tab === "offstaff"} className={tab === "offstaff" ? "is-on" : ""} onClick={() => setTab("offstaff")}>
          Внештатные
        </button>
      </div>
      {tab === "offstaff" ? <ContractorsDirectory offstaff /> : null}
    </div>
  );
}
