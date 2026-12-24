/**
 * What Google says when it refuses to show its map. Google draws «При загрузке Google Карт на этой
 * странице возникла проблема» over a grey map marked «For development purposes only» and writes the
 * reason only to the browser console (Owner, 2026-12-20, screenshot of the calendar on an iPhone).
 * The calendar reads that line, says the reason in Russian and shows the free map instead.
 */

/** The error code from Google's console line, e.g. «Google Maps JavaScript API error: BillingNotEnabledMapError». */
export function googleMapsErrorCode(text: string): string | null {
  const match = /Google Maps JavaScript API error:\s*([A-Za-z]+MapError)\b/.exec(text);
  return match ? match[1] : null;
}

const REASONS: Record<string, string> = {
  BillingNotEnabledMapError: "в Google Cloud у проекта этого ключа не включена оплата (Billing)",
  RefererNotAllowedMapError: "ключ не разрешён для адреса CRM (ограничение ключа по сайтам)",
  ApiNotActivatedMapError: "в Google Cloud не включён Maps JavaScript API",
  ApiProjectMapError: "проект Google Cloud этого ключа удалён или недоступен",
  InvalidKeyMapError: "ключ неверный",
  ExpiredKeyMapError: "ключ устарел",
  DeletedApiProjectMapError: "проект Google Cloud этого ключа удалён",
  OverQuotaMapError: "превышен лимит запросов к картам",
  AuthFailure: "Google не принял ключ",
  LoadFailed: "скрипт Google Maps не загрузился",
  NoKey: "на сервере CRM не задан ключ Google Maps",
};

export function googleMapsErrorReason(code: string) {
  return REASONS[code] ?? "Google не принял ключ";
}
