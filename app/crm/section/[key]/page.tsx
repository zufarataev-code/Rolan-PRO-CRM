"use client";

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";

import { crmSectionMoved, crmSectionSrc } from "@/features/crm-shell/nav";
import { QuickProjectButton } from "@/features/crm-shell/quick-project-button";
import { useCrmRole } from "@/features/crm-shell/shell";
import { PageHeader } from "@/features/crm-shell/ui";

/**
 * A section not redrawn yet. The frame itself (shell.tsx) shows the working
 * CRM's own screen for it; this page only answers for an address that is not
 * a section or is not open to this role.
 */
export default function CrmSectionPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = use(params);
  const router = useRouter();
  const role = useCrmRole();
  const moved = crmSectionMoved(key, role);
  useEffect(() => {
    if (moved) router.replace(moved.href);
  }, [moved, router]);
  if (moved) return <PageHeader title={moved.title} />;
  if (key === "newProject") {
    return (
      <>
        <PageHeader title="Новый проект" />
        <QuickProjectButton initialOpen className="rp-create">Новый проект</QuickProjectButton>
      </>
    );
  }
  const section = crmSectionSrc(key, role);
  if (!section) return <PageHeader title="Раздел недоступен" sub="Такого раздела нет или он открыт только владельцу." />;
  return null;
}
