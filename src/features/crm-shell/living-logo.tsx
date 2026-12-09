"use client";

import { useSyncExternalStore } from "react";

import { livingLogoSeason, type LivingLogoSeason } from "./living-logo-calendar";

const snowflakes = [12, 28, 41, 59, 74, 89];

function subscribeToCaliforniaDate(refresh: () => void) {
  const timer = window.setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}

const regularSeason = (): LivingLogoSeason => "regular";

export function useLivingLogoSeason() {
  return useSyncExternalStore(subscribeToCaliforniaDate, livingLogoSeason, regularSeason);
}

function WinterDecoration() {
  return (
    <>
      <svg className="rp-living-logo__hat" viewBox="0 0 48 36" focusable="false">
        <path d="M5 26Q8 9 21 5Q33 1 43 17L35 21Q29 12 25 17L23 28Z" fill="#d83b49" />
        <path d="M10 23Q18 8 31 8Q23 10 20 24Z" fill="#fa6370" />
        <rect x="3" y="24" width="28" height="8" rx="4" fill="#fff8f0" />
        <circle cx="42" cy="19" r="5" fill="#fff8f0" />
      </svg>
      <span className="rp-living-logo__snow">
        {snowflakes.map((position, index) => (
          <span
            key={position}
            className="rp-living-logo__flake"
            style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.8}s` }}
          />
        ))}
      </span>
    </>
  );
}

function HalloweenDecoration() {
  return (
    <>
      <svg className="rp-living-logo__web" viewBox="0 0 32 32" fill="none" stroke="currentColor" focusable="false">
        <path d="M1 1H31M1 1V31M1 1l24 24M1 1l11 28M1 1l28 11M1 9q6-2 8-8M1 17q12-3 16-16M1 25q18-4 24-24" />
      </svg>
      <svg className="rp-living-logo__pumpkin" viewBox="0 0 28 24" focusable="false">
        <path d="M13 7q0-4 4-5l2 2q-3 1-3 4" stroke="#80b56d" strokeWidth="2" fill="none" />
        <path d="M14 7C6 2 1 8 2 14c1 8 8 8 12 7 4 1 11 1 12-7 1-6-4-12-12-7Z" fill="#ff9c46" />
        <path d="M14 8c-3 0-5 3-5 7s2 6 5 6 5-3 5-6-2-7-5-7Z" fill="#f8792f" />
        <path d="m8 13 3-3 1 4Zm8 1 1-4 3 3Zm-7 2q6 2 11-1l-3 4h-5Z" fill="#341e17" />
      </svg>
    </>
  );
}

function IndependenceDecoration() {
  return (
    <svg className="rp-living-logo__flag" viewBox="0 0 33 24" focusable="false">
      <rect x="1" y="2" width="31" height="20" rx="3" fill="#fff8f0" />
      <path
        d="M4 3h25M1 6h31M1 9h31M1 12h31M1 15h31M1 18h31M4 21h25"
        fill="none"
        stroke="#d83b49"
        strokeWidth="1.5"
      />
      <path d="M4 2h13v10H1V5a3 3 0 0 1 3-3Z" fill="#263f75" />
      <path d="m6 4 .6 1.3 1.4.2-1 1 .2 1.4L6 7.2l-1.2.7.2-1.4-1-1 1.4-.2Zm6 0 .6 1.3 1.4.2-1 1 .2 1.4-1.2-.7-1.2.7.2-1.4-1-1 1.4-.2ZM9 7.5l.6 1.3 1.4.2-1 1 .2 1.4L9 10.7l-1.2.7.2-1.4-1-1 1.4-.2Z" fill="#fff8f0" />
    </svg>
  );
}

export function LivingLogo({ season }: { season: LivingLogoSeason }) {
  return (
    <span className="rp-living-logo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/rolanpro-logo-on-dark.svg" alt="ROLAN PRO" width={122} height={36} />
      {season !== "regular" && (
        <span className="rp-living-logo__decoration" aria-hidden="true">
          {season === "winter" && <WinterDecoration />}
          {season === "halloween" && <HalloweenDecoration />}
          {season === "independence" && <IndependenceDecoration />}
        </span>
      )}
    </span>
  );
}
