/**
 * Future touch sources for the manager panel. The CRM already stores some
 * calls; phone/SMS/email touch counts and recordings are not a complete
 * per-manager ledger yet, so the screen shows «нет данных» and keeps this hook.
 */
export const MANAGER_OPS_FUTURE_HOOKS = {
  phoneTouches: { key: "phoneTouches", label: "Касания по телефону", available: false },
  smsTouches: { key: "smsTouches", label: "SMS", available: false },
  emailTouches: { key: "emailTouches", label: "Письма", available: false },
  callRecordings: { key: "callRecordings", label: "Записи звонков", available: false },
} as const;

export type ManagerOpsHookKey = keyof typeof MANAGER_OPS_FUTURE_HOOKS;

export function managerOpsHookValue(key: ManagerOpsHookKey, value: number | null | undefined) {
  if (!MANAGER_OPS_FUTURE_HOOKS[key].available) return { available: false as const, text: "нет данных" };
  if (value == null || !Number.isFinite(value)) return { available: false as const, text: "нет данных" };
  return { available: true as const, text: String(value), value };
}
