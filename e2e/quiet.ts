/** Font files sometimes stay open in CI and keep Playwright's networkidle waiting.
 * A quiet page is one whose other requests have finished. Layout and text checks
 * still run after this wait. */
export function isFontRequest(url: string) {
  return /\.(?:woff2?|ttf|otf)(?:\?|$)/i.test(url) || /fonts\.(?:googleapis|gstatic)\.com\//i.test(url);
}

type QuietPage = {
  on: (event: string, listener: (request: { url: () => string }) => void) => void;
  off: (event: string, listener: (request: { url: () => string }) => void) => void;
  goto: (url: string, options?: { waitUntil?: string; timeout?: number }) => Promise<unknown>;
  reload: (options?: { waitUntil?: string; timeout?: number }) => Promise<unknown>;
  waitForTimeout: (ms: number) => Promise<void>;
};

async function settle(page: QuietPage, pending: Map<{ url: () => string }, number>, timeout: number) {
  const started = Date.now();
  let idleSince = 0;
  while (Date.now() - started < timeout) {
    if (pending.size === 0) {
      if (!idleSince) idleSince = Date.now();
      if (Date.now() - idleSince >= 500) return;
    } else {
      idleSince = 0;
    }
    await page.waitForTimeout(50);
  }
  const unfinished = [...pending.entries()].map(([request, at]) => `${request.url()} ${Date.now() - at}ms`);
  throw new Error(`page never became quiet. unfinished=${JSON.stringify(unfinished)}`);
}

async function withQuiet(page: QuietPage, timeout: number, run: () => Promise<unknown>) {
  const pending = new Map<{ url: () => string }, number>();
  const onRequest = (request: { url: () => string }) => {
    if (!isFontRequest(request.url())) pending.set(request, Date.now());
  };
  const onDone = (request: { url: () => string }) => {
    pending.delete(request);
  };
  page.on("request", onRequest);
  page.on("requestfinished", onDone);
  page.on("requestfailed", onDone);
  try {
    await run();
    await settle(page, pending, timeout);
  } finally {
    page.off("request", onRequest);
    page.off("requestfinished", onDone);
    page.off("requestfailed", onDone);
  }
}

export function gotoQuiet(page: QuietPage, url: string, timeout = 30_000) {
  return withQuiet(page, timeout, () => page.goto(url, { waitUntil: "domcontentloaded", timeout }));
}

export function reloadQuiet(page: QuietPage, timeout = 30_000) {
  return withQuiet(page, timeout, () => page.reload({ waitUntil: "domcontentloaded", timeout }));
}
