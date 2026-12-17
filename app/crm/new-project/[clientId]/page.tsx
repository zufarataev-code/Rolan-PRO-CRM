"use client";

import { use } from "react";

import { QuickProjectButton } from "@/features/crm-shell/quick-project-button";
import { PageHeader } from "@/features/crm-shell/ui";

/**
 * Owner, 2026-12-17 (voice): «нашёл клиента, повторного. Хочу создать проект. И у меня кнопка
 * редактировать проект. Зачем мне это?» — «Новый проект для этого клиента» opens the short form with
 * the client already chosen; after «Создать» the project opens on the choice of direction.
 */
export default function CrmNewProjectForClientPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = use(params);
  let id = "";
  try {
    id = decodeURIComponent(clientId);
  } catch {
    id = "";
  }
  return (
    <>
      <PageHeader title="Новый проект" />
      <QuickProjectButton initialOpen clientId={id} className="rp-create">Новый проект</QuickProjectButton>
    </>
  );
}
