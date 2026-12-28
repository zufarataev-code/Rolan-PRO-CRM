/**
 * A page that refreshes its list by itself can drop the connection while a
 * screenshot test is swapping the answer. The same drop has failed CI as
 * ECONNRESET and as "socket hang up". Retry once, then leave a closed page alone.
 */
export async function fetchRouted(route: {fetch: () => Promise<any>; abort: () => Promise<void>}) {
  const dropped = (error: unknown) => /ECONNRESET|ECONNREFUSED|socket hang up|Target page, context or browser has been closed|Request context disposed/i.test(String(error));
  try {
    return await route.fetch();
  } catch (error) {
    if (!dropped(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 400));
    try {
      return await route.fetch();
    } catch (again) {
      if (!dropped(again)) throw again;
      await route.abort().catch(() => undefined);
      return null;
    }
  }
}
