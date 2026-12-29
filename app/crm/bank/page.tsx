import { redirect } from "next/navigation";

/** «Счета и карты» became a tab of «Деньги» (owner, 2026-12-25). An old bookmark opens that tab. */
export default function CrmBankPage() {
  redirect("/crm/money?tab=accounts");
}
