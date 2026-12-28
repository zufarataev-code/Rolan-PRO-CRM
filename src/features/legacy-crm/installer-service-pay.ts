/** Owner rule: service pay = quantity × piece rate × complexity, split equally.
 * Complexity is 1.0 by default and 1.2 for French windows.
 * The live payroll keeps the current coefficients until the owner turns this rule on. */

export const FRENCH_WINDOW_TYPES = new Set(["french_window", "french_door_single", "french_door_double", "french_door"]);

export function installerComplexityCoefficient(french: boolean) {
  return french ? 1.2 : 1;
}

export function isFrenchWindowType(winType: string | undefined) {
  return FRENCH_WINDOW_TYPES.has(String(winType || ""));
}

export function installerServicePay(input: { qty: number; rate: number; french?: boolean; crew: number; contractor?: boolean }) {
  const qty = Math.max(0, Number(input.qty) || 0);
  const rate = Math.max(0, Number(input.rate) || 0);
  const crew = Math.max(1, Math.round(Number(input.crew) || 1));
  const coefficient = installerComplexityCoefficient(Boolean(input.french));
  if (input.contractor) return { qty, rate, coefficient, crew, total: 0, each: 0 };
  const total = Math.round(qty * rate * coefficient * 100) / 100;
  const each = Math.round((total / crew) * 100) / 100;
  return { qty, rate, coefficient, crew, total, each };
}
