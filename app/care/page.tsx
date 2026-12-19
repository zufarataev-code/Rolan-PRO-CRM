import type { Metadata } from "next";

import { aftercareSections, aftercareTitle, normalizeAftercareFilms } from "@/features/aftercare/memo";

export const metadata: Metadata = {
  title: "Window film care | Rolan PRO",
  description: "How to care for newly installed window film: drying time, doors and cleaning.",
  robots: { index: false },
};

type PageProps = { searchParams: Promise<{ film?: string }> };

/**
 * The client's film care guide, linked from the SMS sent when an installation closes
 * (Owner, 2026-12-19). Public, English only, no client data: the link carries only the film types.
 */
export default async function FilmCarePage({ searchParams }: PageProps) {
  const { film } = await searchParams;
  const films = normalizeAftercareFilms(film);
  return (
    <main className="legal-page care-page">
      <section className="legal-card care-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="care-logo" src="/brand/rolan-pro-logo-dark.svg" alt="Rolan PRO" />
        <p className="legal-kicker">After your installation</p>
        <h1>{aftercareTitle(films)}</h1>
        {aftercareSections(films).map((section) => (
          <div key={section.title} data-care-section>
            <h2>{section.title}</h2>
            <ul>
              {section.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        ))}
        <p className="care-contact">
          Rolan PRO · Los Angeles · <a href="mailto:info@rolan-pro.com">info@rolan-pro.com</a>
        </p>
      </section>
    </main>
  );
}
