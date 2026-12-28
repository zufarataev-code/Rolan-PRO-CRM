"use client";

import { useEffect, useState } from "react";

import { ClientProposalView } from "@/components/client-proposal-view";
import { PublicPaymentOptions } from "@/components/public-payment-options";
import { PublicVisitCard } from "@/components/public-visit-card";
import { PublicWarrantySummary } from "@/components/public-warranty-summary";
import type { HolidayDecor } from "@/features/holidays/holiday-calendar";
import { proposalDirections } from "@/features/proposals/service-showcase";

type Language = "en" | "ru";

export function PublicProposalPackage({
  proposal,
  paymentOptions,
  accessToken,
  initialLanguage = "en",
  holiday = null,
  allowRussian = false,
  signatureRequired = false,
  reportView = false,
  staffPreview = false,
}: {
  proposal: any;
  paymentOptions: any;
  accessToken: string;
  initialLanguage?: Language;
  holiday?: HolidayDecor | null;
  /** Only a signed-in CRM employee may switch the page to Russian to check it. */
  allowRussian?: boolean;
  /** Owner, 2026-12-18: no signature while the КП is reworked; «Approve» → deposit. */
  signatureRequired?: boolean;
  /** The page tells the CRM the client opened it; link previews never run this. */
  reportView?: boolean;
  /**
   * Owner, 2026-12-20: «Как увидит клиент» in the CRM is a look, not the client's steps: a signed-in
   * team member (or the CRM's preview frame) sees the page with approve, selection, visit and payment off.
   */
  staffPreview?: boolean;
}) {
  // Owner, 2026-12-17: everything the client sees is English only; the Russian
  // switch is for the manager's check and never shown to the client.
  const [language, setLanguage] = useState<Language>(allowRussian ? initialLanguage : "en");
  const [paymentRefreshKey, setPaymentRefreshKey] = useState(0);
  // Смарт-КП открывается демонстрацией во весь экран: переключатель языка
  // плавает поверх неё, а карточка визита идёт после предложения.
  const smartStory = proposalDirections(proposal?.items ?? [])[0] === "smart";

  // Owner's full test run, 2026-12-18: «Клиент открыл КП» came ~7 s after every
  // send, from link previews. The view counts only when a real browser shows the
  // page for a moment and the tab is visible.
  useEffect(() => {
    if (!reportView || proposal?.client_viewed_at) return;
    let sent = false;
    const report = () => {
      if (sent || document.visibilityState !== "visible") return;
      sent = true;
      fetch(`/api/public/proposals/${encodeURIComponent(accessToken)}/viewed`, { method: "POST", keepalive: true }).catch(() => undefined);
    };
    const timer = window.setTimeout(report, 1500);
    const onVisible = () => window.setTimeout(report, 1500);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reportView, accessToken, proposal?.client_viewed_at]);

  return (
    <>
      {allowRussian ? (
      <div
        aria-label="Proposal language"
        className="proposal-screen-only"
        style={{
          position: smartStory ? "fixed" : "sticky",
          top: 12,
          right: smartStory ? 12 : undefined,
          zIndex: 30,
          display: "flex",
          justifyContent: "flex-end",
          gap: 6,
          marginBottom: smartStory ? 0 : 10,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", gap: 6, padding: 6, borderRadius: 999, background: "white", boxShadow: "0 8px 30px rgba(15,23,42,.14)", pointerEvents: "auto" }}>
          <button type="button" onClick={() => setLanguage("ru")} aria-pressed={language === "ru"} style={{ borderRadius: 999, padding: "8px 14px", fontWeight: 700, background: language === "ru" ? "#002E32" : "transparent", color: language === "ru" ? "white" : "#0f172a" }}>
            Русский
          </button>
          <button type="button" onClick={() => setLanguage("en")} aria-pressed={language === "en"} style={{ borderRadius: 999, padding: "8px 14px", fontWeight: 700, background: language === "en" ? "#002E32" : "transparent", color: language === "en" ? "white" : "#0f172a" }}>
            English
          </button>
        </div>
      </div>
      ) : null}

      {staffPreview ? (
        <div className="proposal-staff-preview" role="status" data-staff-preview>
          Предпросмотр — так увидит клиент
        </div>
      ) : null}
      {smartStory ? null : <PublicVisitCard accessToken={accessToken} language={language} viewOnly={staffPreview} />}
      <ClientProposalView
        key={language}
        initialProposal={proposal}
        language={language}
        holiday={holiday}
        signatureRequired={signatureRequired}
        staffPreview={staffPreview}
        depositRequired={(paymentOptions.deposit?.base_amount ?? paymentOptions.suggested_base_amount) > 0}
        onAgreementSigned={() => {
          setPaymentRefreshKey((value) => value + 1);
          // Owner, 2026-10-25: «КП само по себе не позволяет произвести оплату» —
          // after signing the client is taken straight to the payment.
          setTimeout(() => document.getElementById("proposal-payment")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400);
        }}
      />
      {smartStory ? (
        <div className="proposal-screen-only">
          <PublicVisitCard accessToken={accessToken} language={language} viewOnly={staffPreview} />
        </div>
      ) : null}
      <div id="proposal-payment" className="proposal-screen-only">
        <PublicPaymentOptions
          accessToken={accessToken}
          initialData={paymentOptions}
          language={language}
          refreshKey={paymentRefreshKey}
          staffPreview={staffPreview}
        />
      </div>
      <div className="proposal-screen-only">
        <PublicWarrantySummary language={language} />
      </div>
    </>
  );
}
