import { notFound } from "next/navigation";

import { PublicProposalPackage } from "@/components/public-proposal-package";
import { getActiveHolidayDecor } from "@/features/holidays/holiday-settings";
import { getPublicPaymentOptions } from "@/features/payments/public-options";
import { proposalSignatureRequired } from "@/features/proposals/approval-policy";
import { getPublicProposal } from "@/features/proposals/service";
import { isCrmEmployeeViewing } from "@/features/proposals/viewer";

type PageProps = {
  params: Promise<{
    accessToken: string;
  }>;
  searchParams: Promise<{ lang?: string; preview?: string }>;
};

export default async function PublicProposalPage({ params, searchParams }: PageProps) {
  const { accessToken } = await params;
  const { lang, preview } = await searchParams;
  // A manager checking the link from a signed-in browser is not the client.
  const employee = await isCrmEmployeeViewing();
  // Owner, 2026-12-20: «Как увидит клиент» in the CRM only shows the КП. The team (or the CRM's
  // preview frame, ?preview=team, which can only take buttons away) cannot approve, pay or move a visit.
  const staffPreview = employee || preview === "team";
  const [proposal, paymentOptions, holiday] = await Promise.all([
    // Rendering never counts as the client's visit (link previews render it too);
    // the page itself reports the view from the client's browser.
    getPublicProposal(accessToken),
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
        // Owner, 2026-12-17: «все коммерческие предложения только на английском
        // языке… проверка КП на русском может быть». The client always gets
        // English; Russian is only for a signed-in manager checking the KP.
        initialLanguage={employee && lang === "ru" ? "ru" : "en"}
        allowRussian={employee}
        reportView={!staffPreview}
        staffPreview={staffPreview}
        holiday={holiday}
        signatureRequired={proposalSignatureRequired()}
      />
    </main>
  );
}
