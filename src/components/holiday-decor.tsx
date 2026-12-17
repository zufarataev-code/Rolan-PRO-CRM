import type { HolidayDecor, HolidayIcon } from "@/features/holidays/holiday-calendar";

/**
 * Holiday icons drawn in SVG (no image files, sharp on any screen and in the PDF).
 * Owner, 2026-12-08: «иконку красной шапочки… в зависимости от праздника должны менять иконки».
 */
export function HolidayIconSvg({ icon, className, title }: { icon: HolidayIcon; className?: string; title?: string }) {
  const common = { className, role: title ? "img" : undefined, "aria-label": title, "aria-hidden": title ? undefined : true } as const;
  switch (icon) {
    case "santa_hat":
      return (
        <svg viewBox="0 0 120 100" {...common}>
          <defs>
            <linearGradient id="rp-hat-red" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#F0474B" />
              <stop offset="0.55" stopColor="#D32F2F" />
              <stop offset="1" stopColor="#A31515" />
            </linearGradient>
            <linearGradient id="rp-hat-fur" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E3ECE8" />
            </linearGradient>
          </defs>
          {/* the hat: a soft cone whose tip flops over to the right */}
          <path d="M16 74 C 18 46, 34 18, 62 12 C 82 8, 98 16, 106 34 C 96 28, 86 28, 80 34 C 84 46, 88 60, 94 74 Z" fill="url(#rp-hat-red)" />
          <path d="M62 12 C 82 8, 98 16, 106 34 C 96 28, 86 28, 80 34 C 74 26, 68 18, 62 12 Z" fill="#000" opacity="0.12" />
          <path d="M30 70 C 32 50, 42 30, 58 20" fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="4" strokeLinecap="round" />
          {/* white fur brim */}
          <rect x="6" y="66" width="98" height="24" rx="12" fill="url(#rp-hat-fur)" />
          <path d="M14 72 h80" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.9" />
          {/* pompom */}
          <circle cx="106" cy="36" r="12" fill="url(#rp-hat-fur)" />
          <circle cx="102" cy="32" r="4" fill="#fff" />
        </svg>
      );
    case "heart":
      return (
        <svg viewBox="0 0 100 100" {...common}>
          <path d="M50 88 C 18 64, 6 46, 10 30 C 14 14, 36 8, 50 26 C 64 8, 86 14, 90 30 C 94 46, 82 64, 50 88 Z" fill="#E53950" />
          <path d="M26 30 C 28 22, 36 18, 42 22" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round" />
        </svg>
      );
    case "firework":
      return (
        <svg viewBox="0 0 100 100" {...common}>
          {Array.from({ length: 12 }, (_, index) => {
            const angle = (index * Math.PI) / 6;
            const color = ["#D7263D", "#FFFFFF", "#2E5EAA"][index % 3];
            return (
              <line
                key={index}
                x1={50 + Math.cos(angle) * 14}
                y1={50 + Math.sin(angle) * 14}
                x2={50 + Math.cos(angle) * 44}
                y2={50 + Math.sin(angle) * 44}
                stroke={color}
                strokeWidth="6"
                strokeLinecap="round"
              />
            );
          })}
          <circle cx="50" cy="50" r="8" fill="#F4C430" />
        </svg>
      );
    case "pumpkin":
      return (
        <svg viewBox="0 0 100 100" {...common}>
          <path d="M48 22 C 46 14, 50 8, 58 6" fill="none" stroke="#3B6E3A" strokeWidth="6" strokeLinecap="round" />
          <ellipse cx="30" cy="58" rx="22" ry="30" fill="#E8761C" />
          <ellipse cx="70" cy="58" rx="22" ry="30" fill="#E8761C" />
          <ellipse cx="50" cy="58" rx="22" ry="32" fill="#F28C28" />
          <path d="M38 52 l6 -8 l6 8 Z M56 52 l6 -8 l6 8 Z M36 68 q14 10 28 0 q-6 4 -14 4 q-8 0 -14 -4 Z" fill="#5A2A05" />
        </svg>
      );
    case "autumn_leaf":
      return (
        <svg viewBox="0 0 100 100" {...common}>
          <path d="M50 8 L58 30 L80 22 L72 44 L92 50 L72 58 L80 80 L58 70 L50 92 L42 70 L20 80 L28 58 L8 50 L28 44 L20 22 L42 30 Z" fill="#D9682B" />
          <path d="M50 30 V 96" stroke="#8A3B12" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
  }
}

/** The holiday icon sitting on the company logo (the hat goes on the «R» of ROLAN). */
export function HolidayLogoAccent({ holiday }: { holiday: HolidayDecor }) {
  return <HolidayIconSvg icon={holiday.icon} className={`holiday-logo-accent holiday-logo-accent--${holiday.icon}`} />;
}

/** A small greeting chip, e.g. «🎄 С наступающим Новым годом!». */
export function HolidayGreetingChip({ holiday, language }: { holiday: HolidayDecor; language: "en" | "ru" }) {
  return (
    <div className="holiday-greeting-chip" role="note">
      <HolidayIconSvg icon={holiday.icon} className="holiday-greeting-chip__icon" />
      <span>{language === "ru" ? holiday.greetingRu : holiday.greetingEn}</span>
    </div>
  );
}
