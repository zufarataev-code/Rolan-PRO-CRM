import Link from "next/link";
import { redirect } from "next/navigation";

import { BankFeeds } from "../../../components/bank-feeds";
import { getAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";

export const dynamic = "force-dynamic";

/** «Счета и карты» inside the /crm shell. Owner only. */
export default async function CrmBankPage() {
  const session = await getAppSession();
  if (!session) redirect("/login");
  if (session.preview || !session.roles.includes(ROLE_CODES.OWNER)) redirect("/crm");
  return (
    <>
      <div className="px-4 pt-4"><Link className="underline" href="/crm/bank/financial-agent">Финансовый агент · разбор операций</Link></div>
      <BankFeeds />
    </>
  );
}
