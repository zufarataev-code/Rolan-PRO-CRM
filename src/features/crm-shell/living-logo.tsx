"use client";

import { useSyncExternalStore, type JSX } from "react";

import { livingLogoSeason, type HolidaySeason, type LivingLogoSeason } from "./living-logo-calendar";

const HOLIDAY_KEY = "rp-holiday-logo";
const HOLIDAY_EVENT = "rp-holiday-logo-change";

const snowflakes = [8, 22, 36, 51, 66, 80, 93];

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
      <span className="rp-living-logo__flake is-still" style={{ insetInlineStart: "12%", top: "4px" }} />
      <span className="rp-living-logo__flake is-still" style={{ insetInlineStart: "58%", top: "-6px" }} />
      <span className="rp-living-logo__flake is-still" style={{ insetInlineStart: "86%", top: "10px" }} />
    </span>
  );
}

function SnowCap() {
  return (
    <>
      <svg className="rp-living-logo__cap" viewBox="0 0 92 32" focusable="false">
        <path d="M2 24c6-12 12-14 18-8 5-10 14-12 22-4 7-11 18-10 26-2 7-7 16-5 22 4v10H2Z" fill="#f4fbff" stroke="#7aa8b8" strokeWidth="1.2" />
        <circle cx="16" cy="20" r="3.4" fill="#fff" stroke="#8eb4c2" strokeWidth="0.8" />
        <circle cx="42" cy="13" r="3.6" fill="#fff" stroke="#8eb4c2" strokeWidth="0.8" />
        <circle cx="70" cy="18" r="3.2" fill="#fff" stroke="#8eb4c2" strokeWidth="0.8" />
      </svg>
      <Flakes />
    </>
  );
}

function Hearts() {
  return (
    <svg className="rp-living-logo__badge" viewBox="0 0 28 24" focusable="false">
      <path d="M8 4c-3 0-5 2.4-5 5 0 5 5 8 11 12 6-4 11-7 11-12 0-2.6-2-5-5-5-2 0-3.4 1-4.2 2.2C15 5 13.6 4 11.6 4 10.2 4 9 4.6 8 4Z" fill="#e25b78" />
    </svg>
  );
}

function Clover() {
  return (
    <svg className="rp-living-logo__badge" viewBox="0 0 28 28" focusable="false">
      <circle cx="14" cy="8" r="5" fill="#3dae6a" />
      <circle cx="8" cy="15" r="5" fill="#2f9a5c" />
      <circle cx="20" cy="15" r="5" fill="#46c07a" />
      <path d="M14 14v10" stroke="#1f7a45" strokeWidth="2" />
    </svg>
  );
}

function Egg() {
  return (
    <svg className="rp-living-logo__badge" viewBox="0 0 24 28" focusable="false">
      <path d="M12 2c5 0 9 7 9 13a9 9 0 0 1-18 0C3 9 7 2 12 2Z" fill="#f4d27a" />
      <path d="M7 14h10M8 18h8" stroke="#d98b3a" strokeWidth="1.6" />
    </svg>
  );
}

function Flag() {
  return (
    <svg className="rp-living-logo__badge" viewBox="0 0 33 24" focusable="false">
      <rect x="1" y="2" width="31" height="20" rx="2" fill="#fff8f0" />
      <path d="M4 4h25M1 7h31M1 10h31M1 13h31M1 16h31M1 19h31" fill="none" stroke="#d83b49" strokeWidth="1.4" />
      <path d="M1 2h14v10H1Z" fill="#263f75" />
    </svg>
  );
}

function Pumpkin() {
  return (
    <svg className="rp-living-logo__badge" viewBox="0 0 28 24" focusable="false">
      <path d="M14 6c-1-4 3-5 4-4 0 2-1 3-2 4" stroke="#6ea85a" strokeWidth="1.6" fill="none" />
      <path d="M14 7C6 3 2 9 3 15c1 6 7 7 11 6 4 1 10 0 11-6 1-6-4-12-11-8Z" fill="#ff9c46" />
    </svg>
  );
}

function Leaf() {
  return (
    <svg className="rp-living-logo__badge" viewBox="0 0 28 24" focusable="false">
      <path d="M4 16c8-14 20-12 20-12S22 16 10 20c-2-2-4-3-6-4Z" fill="#d4722c" />
      <path d="M8 18c4-4 8-6 12-8" stroke="#8a3e12" strokeWidth="1.2" fill="none" />
    </svg>
  );
}

const MARK: Record<HolidaySeason, () => JSX.Element> = {
  newyear: SnowCap,
  valentine: Hearts,
  patrick: Clover,
  easter: Egg,
  memorial: Flag,
  independence: Flag,
  labor: Flag,
  halloween: Pumpkin,
  thanksgiving: Leaf,
};

export function LivingLogo({ season, variant = "on-light", enabled = true }: { season: LivingLogoSeason; variant?: "on-light" | "on-dark"; enabled?: boolean }) {
  const src = variant === "on-dark" ? "/brand/rolanpro-logo-on-dark.svg" : "/brand/rolan-pro-logo-dark.svg";
  const holiday = enabled && season !== "regular" ? season : null;
  const Mark = holiday ? MARK[holiday] : null;
  return (
    <span className={variant === "on-dark" ? "rp-living-logo rp-living-logo--on-dark" : "rp-living-logo"}>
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
