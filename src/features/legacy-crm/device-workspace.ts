/** Apply to the assembled CRM so the overrides use the same device cache as the main script. */
export function withOptionalDeviceWorkspace(html: string): string {
  return html
    .replace("Связь прервалась — сохранено на устройстве, повторяем автоматически", "Связь прервалась — повторяем сохранение автоматически")
    .replace("Данные остались на устройстве. Обновите страницу, чтобы вернуться к сохранённой версии", "Обновите страницу, чтобы вернуться к сохранённой версии");
}
