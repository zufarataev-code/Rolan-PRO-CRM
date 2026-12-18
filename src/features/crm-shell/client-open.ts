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
 * The edit window opens only once the frame stands on «Клиенты» AND is on screen: showing the frame re-reads
 * its address, and that closes any open window. A frame still parked on «Клиенты» from an earlier visit is not
 * ready yet (Codex review on #825: the second tap opened the window and the frame then closed it).
 */
export function clientEditorReady(win: ClientEditWindow, clientId: string) {
  return Boolean(win.frameElement?.closest(".rp-crm-working-section")?.classList.contains("is-shown"))
    && win.document.querySelector(".app-shell")?.getAttribute("data-view") === "clients"
    && typeof win.openClientContactProfile === "function"
    && Boolean(win.getClient?.(clientId));
}

/** A tap on one of the card's own controls (a link, a button, a field) is not a tap on the card. */
export function tapOpensCard(target: { closest(selector: string): unknown } | null, selectedText = "") {
  if (selectedText) return false;
  return !target?.closest("a, button, input, select, textarea, label, summary");
}

/** Whether a window of the working CRM (here, the client's «Паспорт клиента») is open. */
export function clientEditorOpen(win: ClientEditWindow) {
  return Boolean(win.document.querySelector(".modal-backdrop"));
}
