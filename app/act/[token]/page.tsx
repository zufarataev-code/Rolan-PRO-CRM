import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PublicActSign } from "@/components/public-act-sign";
import { orderIdFromActToken } from "@/features/acts/act-token";

import "../../visit/visit-brand.css";

type PageProps = { params: Promise<{ token: string }> };

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Certificate of completion · RolanPRO", robots: { index: false, follow: false } };

/** Brandbook signature element: three identical thin outlines offset into a stack. */
function SignatureStack() {
  const plane = (dy: number) => `0,${88 + dy} 150,${dy} 300,${88 + dy} 150,${176 + dy}`;
  return (
    <svg className="visit-brand-element" viewBox="-2 -2 304 274" aria-hidden="true" focusable="false">
      {[0, 46, 92].map(dy => (
        <polygon key={dy} points={plane(dy)} fill="none" stroke="#d2e3da" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

/**
 * The client's act link (Owner, 2026-12-20): «никто не может подписать акт, кроме
 * клиента». English only — the client reads it. The real logo, in its own off-white cell.
 */
export default async function ClientActPage({ params }: PageProps) {
  const { token } = await params;
  if (!orderIdFromActToken(token)) notFound();
  return (
    <main className="visit-brand">
      <div className="visit-brand-inner">
        <header className="visit-brand-hero" data-visit-brand>
          <div className="visit-brand-hero-text">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <span className="visit-brand-logo-cell" data-brand-logo="file"><img src="/brand/rolan-pro-logo-dark.svg" alt="Rolan PRO" /></span>
            <div className="visit-brand-tagline">Certificate of completion</div>
          </div>
          <SignatureStack />
        </header>
        <PublicActSign apiPath={`/api/public/acts/${encodeURIComponent(token)}`} />
        <div className="visit-brand-footer">Rolan PRO · Los Angeles</div>
      </div>
    </main>
  );
}
