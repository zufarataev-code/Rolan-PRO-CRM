"use client";

import { useSyncExternalStore, type JSX } from "react";

import { livingLogoSeason, type HolidaySeason, type LivingLogoSeason } from "./living-logo-calendar";

const HOLIDAY_KEY = "rp-holiday-logo";
const HOLIDAY_EVENT = "rp-holiday-logo-change";

const snowflakes = [8, 22, 36, 51, 66, 80, 93];
const drift = [10, 28, 47, 66, 84];

function subscribeToCaliforniaDate(refresh: () => void) {
  const timer = window.setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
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
  return useSyncExternalStore(subscribeToCaliforniaDate, livingLogoSeason, pendingSeason);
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
    <span className="rp-living-logo__drift is-hearts">
      {drift.map((position, index) => (
        <svg key={position} className="rp-living-logo__bit" viewBox="0 0 16 14" style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.7}s`, top: `${(index % 3) * 8}px` }}>
          <path d="M8 13S1 8.4 1 4.6 3.4 1 5.4 1C6.6 1 7.5 1.7 8 2.6 8.5 1.7 9.4 1 10.6 1 12.6 1 15 2.4 15 4.6 15 8.4 8 13 8 13Z" fill="#e25b78" />
        </svg>
      ))}
    </span>
  );
}

function Navruz() {
  return (
    <svg className="rp-living-logo__badge is-navruz" viewBox="0 0 28 28" focusable="false" width="32" height="32">
      <circle className="rp-living-logo__sun" cx="20" cy="8" r="4.2" fill="#f0c14a" />
      <path className="rp-living-logo__sprout" d="M13 24c0-7 1-11 1-14" stroke="#2f8a4a" strokeWidth="1.8" fill="none" />
      <path className="rp-living-logo__sprout" d="M14 16c-5-1-7-5-6-8 4 1 6 4 6 8Z" fill="#3dae6a" />
      <path className="rp-living-logo__sprout" d="M14 15c5-1 7-5 6-8-4 1-6 4-6 8Z" fill="#46c07a" />
    </svg>
  );
}

function Eggs() {
  return (
    <span className="rp-living-logo__eggs">
      <svg className="rp-living-logo__egg" viewBox="0 0 16 20" focusable="false">
        <path d="M8 1.4c3.4 0 6.2 4.6 6.2 9.1A6.2 6.2 0 0 1 1.8 10.5C1.8 6 4.6 1.4 8 1.4Z" fill="#f4d27a" />
        <path d="M4.2 10h7.6M4.8 13h6.4" stroke="#d98b3a" strokeWidth="1.2" />
      </svg>
      <svg className="rp-living-logo__egg is-late" viewBox="0 0 16 20" focusable="false">
        <path d="M8 1.4c3.4 0 6.2 4.6 6.2 9.1A6.2 6.2 0 0 1 1.8 10.5C1.8 6 4.6 1.4 8 1.4Z" fill="#f7e3a4" />
        <path d="M4.2 10h7.6" stroke="#c97a32" strokeWidth="1.2" />
      </svg>
    </span>
  );
}

function Flag({ wave }: { wave?: boolean }) {
  return (
    <svg className={`rp-living-logo__badge is-flag${wave ? " is-wave" : ""}`} viewBox="0 0 33 24" focusable="false">
      <rect x="1" y="2" width="31" height="20" rx="2" fill="#fff8f0" />
      <path d="M4 4h25M1 7h31M1 10h31M1 13h31M1 16h31M1 19h31" fill="none" stroke="#d83b49" strokeWidth="1.4" />
      <path d="M1 2h14v10H1Z" fill="#263f75" />
    </svg>
  );
}

function Fireworks() {
  return (
    <span className="rp-living-logo__sparks">
      <svg className="rp-living-logo__burst" viewBox="0 0 28 28" focusable="false">
        <circle cx="14" cy="14" r="2.2" fill="#f0c14a" />
        <path d="M14 3v5M14 20v5M3 14h5M20 14h5M6.2 6.2l3.4 3.4M18.4 18.4l3.4 3.4M21.8 6.2l-3.4 3.4M9.6 18.4l-3.4 3.4" stroke="#f0c14a" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <i key={index} className="rp-living-logo__spark" style={{ animationDelay: `${-index * 0.28}s`, ["--spark" as string]: `${index * 60}deg` }} />
      ))}
    </span>
  );
}

function Pumpkin() {
  return (
    <svg className="rp-living-logo__badge is-pumpkin" viewBox="0 0 28 24" focusable="false">
      <path d="M14 6c-1-4 3-5 4-4 0 2-1 3-2 4" stroke="#6ea85a" strokeWidth="1.6" fill="none" />
      <path d="M14 7C6 3 2 9 3 15c1 6 7 7 11 6 4 1 10 0 11-6 1-6-4-12-11-8Z" fill="#ff9c46" />
    </svg>
  );
}

function Leaves() {
  return (
    <span className="rp-living-logo__drift is-leaves">
      {drift.map((position, index) => (
        <svg key={position} className="rp-living-logo__bit" viewBox="0 0 16 14" style={{ insetInlineStart: `${position}%`, animationDelay: `${-index * 0.65}s`, top: `${(index % 3) * 8}px` }}>
          <path d="M2 10c5-9 12-8 12-8S13 10 5 13c-1-1-2-2-3-3Z" fill={index % 2 ? "#d4722c" : "#c45a1c"} />
        </svg>
      ))}
    </span>
  );
}

function Lights() {
  return (
    <span className="rp-living-logo__lights">
      {["#e24b4b", "#f0c14a", "#3dae6a", "#4d8fe0", "#e24b4b", "#f0c14a"].map((color, index) => (
        <i key={`${color}-${index}`} className="rp-living-logo__light" style={{ insetInlineStart: `${8 + index * 16}%`, background: color, animationDelay: `${-index * 0.22}s` }} />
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
  memorial: () => <Flag wave />,
  independence: Fireworks,
  halloween: Pumpkin,
  thanksgiving: Leaves,
};

export function LivingLogo({ season, variant = "on-light", enabled = true }: { season: LivingLogoSeason; variant?: "on-light" | "on-dark"; enabled?: boolean }) {
  const src = variant === "on-dark" ? "/brand/rolanpro-logo-on-dark.svg" : "/brand/rolan-pro-logo-dark.svg";
  const holiday = enabled && season !== "regular" ? season : null;
  const Mark = holiday ? MARK[holiday] : null;
  return (
    <span className={variant === "on-dark" ? "rp-living-logo rp-living-logo--on-dark" : "rp-living-logo"} data-season={holiday ?? "regular"}>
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
