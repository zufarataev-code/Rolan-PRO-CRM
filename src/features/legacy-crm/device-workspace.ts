/** Apply to the assembled CRM so the overrides use the same device cache as the main script. */
export function withOptionalDeviceWorkspace(html: string): string {
  return html
    .replace(/localStorage\.setItem\('rolanpro_crm',\s*JSON\.stringify\(db\)\)/g, "cloudCacheWorkspaceOnDevice()")
    .replace("function cloudRememberDeviceView() {", `let cloudWorkspaceCacheWritten = false;
function cloudCacheWorkspaceOnDevice() {
  const snapshot = JSON.stringify(db);
  try {
    localStorage.setItem('rolanpro_crm', snapshot);
    cloudWorkspaceCacheWritten = true;
  } catch (error) {
    if (!ROLANPRO_CLOUD) throw error;
    cloudWorkspaceCacheWritten = false;
    // A previous copy must not be associated with the current sign-in.
    try { localStorage.removeItem(CLOUD_DEVICE_VIEW_STORE); } catch (_) {}
  }
}
function cloudRememberDeviceView() {
  if (!cloudWorkspaceCacheWritten) return;`)
    .replace("Связь прервалась — сохранено на устройстве, повторяем автоматически", "Связь прервалась — повторяем сохранение автоматически")
    .replace("Данные остались на устройстве. Обновите страницу, чтобы вернуться к сохранённой версии", "Обновите страницу, чтобы вернуться к сохранённой версии");
}
