import { redirect } from "next/navigation";

import { BankFeeds } from "../../../components/bank-feeds";
import { getAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";
import { PERIOD_BAR_CSS } from "@/features/period-bar/period-bar-css";
import "../../../styles/living-glass.css";

export const dynamic = "force-dynamic";

/**
 * «Счета и карты» is a tab of «Деньги» in /crm. This address still draws the
 * feeds when the working CRM asks for them in its own overlay (?embed=1).
 */
export default async function LegacyCrmBankPage({ searchParams }: { searchParams?: Promise<{ embed?: string }> }) {
  const embed = searchParams ? (await searchParams).embed : undefined;
  if (embed !== "1") redirect("/crm/money?tab=accounts");
  const session = await getAppSession();
  if (!session) redirect("/login");
  if (session.preview || !session.roles.includes(ROLE_CODES.OWNER)) redirect("/legacy-crm");
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PERIOD_BAR_CSS }} />
      <BankFeeds />
    </>
  );
}
