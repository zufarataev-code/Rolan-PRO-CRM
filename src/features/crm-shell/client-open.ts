/**
 * Owner, 2026-12-18: «в поиске нашел клиента, а выбрать не могу. Чтобы что-то там поменять». A tap on a client
 * card opens that client's own edit window («Паспорт клиента»: name, phone, mail, channels) in the working
 * «Клиенты» section. Phone, mail, WhatsApp, the project links and «Новый проект» on the card keep their action.
 */
export type ClientEditWindow = {
  document: Document;
  frameElement: Element | null;
  openClientContactProfile?: (clientId: string) => void;
  getClient?: (clientId: string) => unknown;
};

/**
 * The edit window opens only once the frame stands on «Клиенты», is on screen AND has re-read its address since
 * the tap (`shownAfter` is the frame's re-read count at the tap): re-reading closes any open window. A frame
 * still parked on «Клиенты» from an earlier visit is not ready yet (Codex review on #825), and a window the
 * person closes on purpose stays closed (Codex review on #834: no blind second opening).
 */
export function clientEditorReady(win: ClientEditWindow, clientId: string, shownAfter = 0) {
  return Boolean(win.frameElement?.closest(".rp-crm-working-section")?.classList.contains("is-shown"))
    && Number(win.frameElement?.getAttribute("data-rp-shown") ?? 0) > shownAfter
    && win.document.querySelector(".app-shell")?.getAttribute("data-view") === "clients"
    && typeof win.openClientContactProfile === "function"
    && Boolean(win.getClient?.(clientId));
}

/** A tap on one of the card's own controls (a link, a button, a field) is not a tap on the card. */
export function tapOpensCard(target: { closest(selector: string): unknown } | null, selectedText = "") {
  if (selectedText) return false;
  return !target?.closest("a, button, input, select, textarea, label, summary");
}
