/** Installer tips. The whole amount goes to the installer. Nothing is sent to the client. */

export type TipFamily = "sun_decorative" | "protective" | "smart";

export type TipChoice = "preset" | "custom" | "none";

export type TipPreset = {
  family: TipFamily;
  /** The check this scale belongs to. A smaller check still offers the same buttons. */
  checkMinimumUsd: number;
  amounts: readonly number[];
  defaultAmount: number;
};

export const TIP_PRESETS: Record<TipFamily, TipPreset> = {
  sun_decorative: { family: "sun_decorative", checkMinimumUsd: 600, amounts: [50, 90, 120], defaultAmount: 90 },
  protective: { family: "protective", checkMinimumUsd: 1000, amounts: [100, 150, 200], defaultAmount: 150 },
  smart: { family: "smart", checkMinimumUsd: 2500, amounts: [150, 250, 375], defaultAmount: 250 },
};

const FAMILY_BY_CODE: Record<string, TipFamily> = {
  SOLAR: "sun_decorative",
  SUN: "sun_decorative",
  DECORATIVE: "sun_decorative",
  DECOR: "sun_decorative",
  PRIVACY: "sun_decorative",
  PROTECTIVE: "protective",
  SAFETY: "protective",
  SECURITY: "protective",
  SMART: "smart",
};

export function tipFamilyFromService(code: string | null | undefined): TipFamily | null {
  const key = String(code || "").trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (!key) return null;
  if (FAMILY_BY_CODE[key]) return FAMILY_BY_CODE[key];
  if (key.includes("SMART")) return "smart";
  if (key.includes("SAFETY") || key.includes("PROTECT") || key.includes("SECURITY")) return "protective";
  if (key.includes("SOLAR") || key.includes("DECOR") || key.includes("PRIVACY") || key.includes("SUN")) return "sun_decorative";
  return null;
}

export function tipPreset(family: TipFamily): TipPreset {
  return TIP_PRESETS[family];
}

/** 100% of a chosen tip is the installer's. A custom amount cannot be negative. "None" is zero. */
export function installerTipAmount(choice: TipChoice, family: TipFamily, customUsd?: number | null): number {
  if (choice === "none") return 0;
  if (choice === "custom") {
    const amount = Number(customUsd);
    if (!Number.isFinite(amount) || amount < 0) return 0;
    return Math.round(amount * 100) / 100;
  }
  return TIP_PRESETS[family].defaultAmount;
}

export function installerTipShare(amount: number): number {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}
