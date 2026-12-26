import { redirect } from "next/navigation";

/**
 * «Центр управления» left the menu (owner, 2026-12-25): its board of stages repeated the one of «Проекты», its money is
 * in «Деньги», and its services and agents are in «Настройки» → «Сервисы и агенты» (/crm/system).
 */
export default function CrmControlCenterPage() {
  redirect("/crm/projects");
}
