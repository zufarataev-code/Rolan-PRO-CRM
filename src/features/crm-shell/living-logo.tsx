"use client";

import { useSyncExternalStore, type JSX } from "react";

import { livingLogoSeason, type HolidaySeason, type LivingLogoSeason } from "./living-logo-calendar";

const HOLIDAY_KEY = "rp-holiday-logo";
const HOLIDAY_EVENT = "rp-holiday-logo-change";

const snowflakes = [8, 22, 36, 51, 66, 80, 93];
const hearts = [10, 28, 47, 68, 86];
const leaves = [12, 31, 52, 73, 90];
const lights = [8, 22, 36, 50, 64, 78, 92];

function holidayPreviewFromLocation() {
  try {
    return new URLSearchParams(window.location.search).get("holiday");
  } catch {
    return null;
  }
}

function subscribeToCaliforniaDate(refresh: () => void) {
  const timer = window.setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("popstate", refresh);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("popstate", refresh);
  };
}

function subscribeToHolidayPreference(refresh: () => void) {
  window.addEventListener(HOLIDAY_EVENT, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(HOLIDAY_EVENT, refresh);
    window.removeEventListener("storage", refresh);
  };
}

const pendingSeason = (): LivingLogoSeason => "regular";

export function useLivingLogoSeason() {
  return useSyncExternalStore(
    subscribeToCaliforniaDate,
    () => livingLogoSeason(new Date(), holidayPreviewFromLocation()),
    pendingSeason,
  );
}

/** The person can turn the holiday mark off. It stays off on this browser. */
export function useHolidayLogoEnabled() {
  return useSyncExternalStore(
    subscribeToHolidayPreference,
    () => {
      try {
        return localStorage.getItem(HOLIDAY_KEY) !== "off";
      } catch {
        return true;
      }
    },
    () => true,
  );
}

export function setHolidayLogoEnabled(enabled: boolean) {
  try {
    localStorage.setItem(HOLIDAY_KEY, enabled ? "on" : "off");
  } catch {
    /* a private browser still hides it for this visit via the event */
  }
  window.dispatchEvent(new Event(HOLIDAY_EVENT));
}

function Flakes() {
  return (
    <span className="rp-living-logo__snow">
      {snowflakes.map((position, index) => (
        <span key={position} className="rp-living-logo__flake" style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.55}s` }} />
      ))}
    </span>
  );
}

function Hearts() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--hearts">
      {hearts.map((position, index) => (
        <svg key={position} className="rp-living-logo__heart" viewBox="0 0 16 14" style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.7}s` }}>
          <path d="M8 13S1.5 8.6 1.5 4.8C1.5 2.6 3.2 1 5.3 1c1.2 0 2.2.6 2.7 1.5C8.5 1.6 9.5 1 10.7 1 12.8 1 14.5 2.6 14.5 4.8 14.5 8.6 8 13 8 13Z" />
        </svg>
      ))}
    </span>
  );
}

function Navruz() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--navruz">
      <svg className="rp-living-logo__sun" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="4.2" />
        <path d="M12 2.4v2.4M12 19.2v2.4M2.4 12h2.4M19.2 12h2.4M5.1 5.1l1.7 1.7M17.2 17.2l1.7 1.7M18.9 5.1l-1.7 1.7M6.8 17.2l-1.7 1.7" />
      </svg>
      <svg className="rp-living-logo__sprout" viewBox="0 0 20 22">
        <path d="M10 21V9" />
        <path d="M10 12c-4-1-6-4-6-7 4 0 6 3 6 7Z" />
        <path d="M10 11c4-1 6-4 6-7-4 0-6 3-6 7Z" />
      </svg>
    </span>
  );
}

function Eggs() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--easter">
      <svg className="rp-living-logo__egg rp-living-logo__egg--a" viewBox="0 0 16 22">
        <path d="M8 1.4c3.6 0 6.4 5.2 6.4 10.2A6.4 6.4 0 0 1 1.6 11.6C1.6 6.6 4.4 1.4 8 1.4Z" />
        <path d="M4.2 11h7.6M4.8 14.4h6.4" />
      </svg>
      <svg className="rp-living-logo__egg rp-living-logo__egg--b" viewBox="0 0 16 22">
        <path d="M8 1.4c3.6 0 6.4 5.2 6.4 10.2A6.4 6.4 0 0 1 1.6 11.6C1.6 6.6 4.4 1.4 8 1.4Z" />
        <path d="M5 9.2h6M4.4 13h7.2" />
      </svg>
    </span>
  );
}

function MemorialFlag() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--memorial">
      <svg className="rp-living-logo__flag" viewBox="0 0 33 24">
        <rect x="1" y="2" width="31" height="20" rx="2" />
        <path className="rp-living-logo__flag-stripe" d="M4 4h25M1 7h31M1 10h31M1 13h31M1 16h31M1 19h31" />
        <path className="rp-living-logo__flag-canton" d="M1 2h14v10H1Z" />
      </svg>
      <svg className="rp-living-logo__poppy" viewBox="0 0 16 16">
        <circle cx="8" cy="8" r="5.4" />
        <circle className="rp-living-logo__poppy-heart" cx="8" cy="8" r="1.8" />
      </svg>
    </span>
  );
}

function Fireworks() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--july">
      <span className="rp-living-logo__burst rp-living-logo__burst--a" />
      <span className="rp-living-logo__burst rp-living-logo__burst--b" />
      <span className="rp-living-logo__burst rp-living-logo__burst--c" />
    </span>
  );
}

function Halloween() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--halloween">
      <svg className="rp-living-logo__pumpkin" viewBox="0 0 28 24">
        <path className="rp-living-logo__stem" d="M14 6c-1-4 3-5 4-4 0 2-1 3-2 4" />
        <path className="rp-living-logo__gourd" d="M14 7C6 3 2 9 3 15c1 6 7 7 11 6 4 1 10 0 11-6 1-6-4-12-11-8Z" />
        <path className="rp-living-logo__face" d="M9 13.2 11 15l-2 1.6M19 13.2 17 15l2 1.6M10.5 18.2c1.2 1 5.8 1 7 0" />
      </svg>
      <svg className="rp-living-logo__bat" viewBox="0 0 28 12">
        <path d="M14 7c-2-4-6-5-12-3 3 1 4 3 4 5 2-2 4-2 6-1 1 2 2 3 2 3s1-1 2-3c2-1 4-1 6 1 0-2 1-4 4-5-6-2-10-1-12 3Z" />
      </svg>
    </span>
  );
}

function Leaves() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--leaves">
      {leaves.map((position, index) => (
        <svg key={position} className="rp-living-logo__leaf" viewBox="0 0 16 14" style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.8}s` }}>
          <path d="M2 10c5-9 12-8 12-8S13 11 6 13c-1.4-1.2-2.6-2-4-3Z" />
        </svg>
      ))}
    </span>
  );
}

function Lights() {
  return (
    <span className="rp-living-logo__fx rp-living-logo__fx--christmas">
      <svg className="rp-living-logo__star" viewBox="0 0 16 16">
        <path d="M8 1.2 9.7 6h5.1L10.8 8.9 12.4 14 8 11.1 3.6 14l1.6-5.1L1.2 6h5.1Z" />
      </svg>
      {lights.map((position, index) => (
        <span
          key={position}
          className={`rp-living-logo__bulb rp-living-logo__bulb--${index % 3}`}
          style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.28}s` }}
        />
      ))}
    </span>
  );
}

const MARK: Record<HolidaySeason, () => JSX.Element> = {
  newyear: Flakes,
  christmas: Lights,
  valentine: Hearts,
  navruz: Navruz,
  easter: Eggs,
  memorial: MemorialFlag,
  independence: Fireworks,
  halloween: Halloween,
  thanksgiving: Leaves,
};

export function LivingLogo({ season, variant = "on-light", enabled = true }: { season: LivingLogoSeason; variant?: "on-light" | "on-dark"; enabled?: boolean }) {
  const src = variant === "on-dark" ? "/brand/rolanpro-logo-on-dark.svg" : "/brand/rolan-pro-logo-dark.svg";
  const holiday = enabled && season !== "regular" ? season : null;
  const Mark = holiday ? MARK[holiday] : null;
  return (
    <span
      className={variant === "on-dark" ? "rp-living-logo rp-living-logo--on-dark" : "rp-living-logo"}
      data-holiday={holiday ?? "regular"}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="ROLAN PRO" width={122} height={36} />
      {Mark ? (
        <span className="rp-living-logo__decoration" aria-hidden="true">
          <Mark />
        </span>
      ) : null}
    </span>
  );
}
