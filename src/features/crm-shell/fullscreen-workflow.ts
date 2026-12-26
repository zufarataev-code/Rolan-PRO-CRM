// Only substantial working dialogs enter focus mode. A confirmation, picker or
// tooltip keeps its ordinary size, including when opened from a working dialog.
export const LARGE_WORKFLOW_SELECTOR = [
  ".manager-measure-modal",
  ".measure-modal",
  ".project-sizes-modal",
  ".order-workspace-modal.order-workspace-modal-wide",
  ".order-workspace-modal.rp-dirwin",
].join(", ");
const DIALOG = `.modal-backdrop > :is(${LARGE_WORKFLOW_SELECTOR})`;
const BACKDROP = `.modal-backdrop:has(> :is(${LARGE_WORKFLOW_SELECTOR}))`;
const STYLE_ID = "rp-embedded-fullscreen-workflow";

// Reuse the actual dialog, its controls and scroll keys. Never move its DOM
// outside the iframe, re-render its fields, or manufacture new save actions.
export const FULLSCREEN_WORKFLOW_CSS = `
@media (min-width: 1024px) {
  html[data-rp-embed="1"] body ${BACKDROP} {
    position: fixed !important; inset: 0 !important;
    padding: 0 !important; margin: 0 !important;
    align-items: stretch !important; justify-content: stretch !important;
    animation: none !important;
  }
  html[data-rp-embed="1"] body ${DIALOG} {
    box-sizing: border-box !important;
    width: 100% !important; max-width: none !important;
    height: 100% !important; max-height: none !important;
    margin: 0 !important; border-radius: 0 !important;
    overflow: hidden !important;
    display: flex !important; flex-direction: column !important;
    min-height: 0 !important;
    animation: none !important; transform: none !important;
  }
  /* The direction workspace already has its own four-row grid and a footer. */
  html[data-rp-embed="1"] body ${DIALOG}.rp-dirwin {
    display: grid !important;
    grid-template-rows: auto auto minmax(0, 1fr) auto !important;
    grid-template-columns: minmax(0, 1fr) !important;
  }
  html[data-rp-embed="1"] body ${DIALOG} > :is(.manager-measure-body, .order-workspace-modal-body, .project-sizes-list, .measure-studio) {
    flex: 1 1 0 !important; min-height: 0 !important; max-height: none !important;
    min-width: 0 !important; overflow: auto !important;
    overscroll-behavior: contain !important;
  }
  html[data-rp-embed="1"] body ${DIALOG} > :is(.manager-measure-header, .order-workspace-modal-head, .project-sizes-head, .manager-measure-footer, .measure-head) {
    flex: 0 0 auto !important; min-width: 0 !important;
    padding: 8px 16px !important;
  }
  html[data-rp-embed="1"] body .manager-measure-modal > .manager-measure-header {
    max-height: min(38vh, 250px) !important;
    overflow: auto !important;
    overscroll-behavior: contain;
  }
  html[data-rp-embed="1"] body .manager-measure-header .manager-measure-titlebar {
    position: sticky !important; top: 0 !important; z-index: 2;
    background: inherit; padding-bottom: 4px;
  }
  html[data-rp-embed="1"] body .manager-measure-header .manager-measure-title {
    font-size: 18px !important; line-height: 1.2 !important;
  }
  html[data-rp-embed="1"] body .manager-measure-header :is(.manager-measure-overview, .manager-measure-services, .project-film-bar) {
    margin-block: 2px !important;
  }
  html[data-rp-embed="1"] body .manager-measure-header :is(.manager-measure-overview > summary, .project-film-bar) {
    padding-block: 3px !important;
  }
  html[data-rp-embed="1"] body .manager-measure-modal .manager-measure-workspace {
    grid-template-columns: clamp(190px, 17vw, 250px) minmax(0, 1fr) !important;
  }
  html[data-rp-embed="1"] body .manager-measure-modal :is(.manager-window-type-grid, .manager-add-type-grid) {
    flex-wrap: wrap !important;
    overflow-x: visible !important;
  }
  html[data-rp-embed="1"] body .manager-measure-modal :is(.manager-window-card-body, .manager-window-fields, .manager-room-focus, .manager-measure-main) {
    min-width: 0 !important;
  }
}
`;

/** Watch the visible frame only; a parked workflow never changes the shell. */
export function observeFullscreenWorkflow(frame: HTMLIFrameElement, changed: (active: boolean) => void) {
  let observer: MutationObserver | undefined;
  let raf = 0;
  let documentInFrame: Document | null = null;
  const probe = () => {
    raf = 0;
    changed(Boolean(documentInFrame && Array.from(documentInFrame.querySelectorAll(DIALOG)).some(dialog =>
      dialog.getClientRects().length > 0 && documentInFrame?.defaultView?.getComputedStyle(dialog).visibility !== "hidden")));
  };
  const schedule = () => {
    if (!raf) raf = window.requestAnimationFrame(probe);
  };
  const attach = () => {
    observer?.disconnect();
    documentInFrame = null;
    try {
      const doc = frame.contentDocument;
      if (!doc?.documentElement) {
        changed(false);
        return;
      }
      documentInFrame = doc;
      if (!doc.getElementById(STYLE_ID)) {
        const style = doc.createElement("style");
        style.id = STYLE_ID;
        style.textContent = FULLSCREEN_WORKFLOW_CSS;
        (doc.head || doc.documentElement).append(style);
      }
      observer = new MutationObserver(schedule);
      observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
      schedule();
    } catch {
      changed(false);
    }
  };
  frame.addEventListener("load", attach);
  attach();
  // As in WorkingSections, do not wait for every remote picture to finish:
  // the iframe may replace about:blank long before its full load event.
  const documentWatch = window.setInterval(() => {
    try {
      if (frame.contentDocument !== documentInFrame) attach();
    } catch {
      if (documentInFrame) attach();
    }
  }, 250);
  return () => {
    window.clearInterval(documentWatch);
    observer?.disconnect();
    frame.removeEventListener("load", attach);
    if (raf) window.cancelAnimationFrame(raf);
    changed(false);
  };
}
