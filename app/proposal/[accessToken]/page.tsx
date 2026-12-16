import { notFound } from "next/navigation";

import { PublicProposalPackage } from "@/components/public-proposal-package";
import { getActiveHolidayDecor } from "@/features/holidays/holiday-settings";
import { getPublicPaymentOptions } from "@/features/payments/public-options";
import { getPublicProposal } from "@/features/proposals/service";
import { isCrmEmployeeViewing } from "@/features/proposals/viewer";

type PageProps = {
  params: Promise<{
    accessToken: string;
  }>;
  searchParams: Promise<{ lang?: string }>;
};

export default async function PublicProposalPage({ params, searchParams }: PageProps) {
  const { accessToken } = await params;
  const { lang } = await searchParams;
  // A manager checking the link from a signed-in browser is not the client.
  const employee = await isCrmEmployeeViewing();
  const [proposal, paymentOptions, holiday] = await Promise.all([
    getPublicProposal(accessToken, { countAsClientView: !employee }),
    getPublicPaymentOptions(accessToken),
    getActiveHolidayDecor(),
  ]);

  if (!proposal || !paymentOptions) {
    notFound();
  }

  return (
    <main className="landing-shell proposal-page-shell">
      <PublicProposalPackage
        proposal={{ ...proposal, access_token: accessToken }}
        paymentOptions={paymentOptions}
        accessToken={accessToken}
        initialLanguage={lang === "ru" ? "ru" : "en"}
        holiday={holiday}
      />
    </main>
  );
}
