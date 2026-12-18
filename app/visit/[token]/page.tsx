import { existsSync } from "node:fs";
import path from "node:path";

import { notFound } from "next/navigation";

import { PublicVisitCard } from "@/components/public-visit-card";
import { isCrmEmployeeViewing } from "@/features/proposals/viewer";
import { orderIdFromVisitToken } from "@/features/visits/visit-token";

import "../visit-brand.css";

type PageProps = { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> };

export const dynamic = "force-dynamic";

// The new 2026 logo for a dark background. Drop the designer's file here and the
// page shows it instead of the lettered wordmark; nothing else needs to change.
const LOGO_FILE = "brand/rolanpro-logo-on-dark.svg";
const hasLogo = () => existsSync(path.join(process.cwd(), "public", LOGO_FILE));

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

/** The client's link from a visit notification (Owner, 2026-11-27): who comes, when, and «Перенести». */
export default async function ClientVisitPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const { lang } = await searchParams;
  if (!orderIdFromVisitToken(token)) notFound();
  // Owner, 2026-12-17: everything the client sees is English only; Russian is
  // left for a signed-in manager checking the page.
  const ru = lang === "ru" && (await isCrmEmployeeViewing());
  return (
    <main className="visit-brand">
      <div className="visit-brand-inner">
        <header className="visit-brand-hero" data-visit-brand>
          <div className="visit-brand-hero-text">
            {hasLogo()
              // eslint-disable-next-line @next/next/no-img-element
              ? <span className="visit-brand-logo" data-brand-logo="file"><img src={`/${LOGO_FILE}`} alt="Rolan PRO" /></span>
              : <span className="visit-brand-logo" data-brand-logo="text" aria-label="Rolan PRO"><b>ROLAN</b><span>PRO</span></span>}
            <div className="visit-brand-tagline">{ru ? "Плёнки для стекла: умные, солнцезащитные, защитные" : "Smart, solar and safety window film"}</div>
          </div>
          <SignatureStack />
        </header>
        <PublicVisitCard accessToken={token} apiPath={`/api/public/visits/${encodeURIComponent(token)}`} language={ru ? "ru" : "en"} standalone />
        <div className="visit-brand-footer">Rolan PRO · Los Angeles</div>
      </div>
    </main>
  );
}
