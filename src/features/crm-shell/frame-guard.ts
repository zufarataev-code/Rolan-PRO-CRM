/**
 * One window, never a CRM inside the CRM (owner, 2026-12-07: «с планшета при
 * каждом входе в личный кабинет он дублировал окна»).
 *
 * The new interface /crm keeps the working CRM (/legacy-crm) in a frame, and
 * the agent panel opens another one. When the session ends while /crm is still
 * on the screen (an iPad wakes the installed app with the page kept in memory),
 * the working CRM in the frame goes to /login: the server redirects a page load
 * without a session, and the working CRM itself calls location.assign('/login')
 * on a 401. The sign-in form then opened INSIDE the frame, under the menu of the
 * new interface, and after signing in there the frame went on to /crm: a whole
 * second CRM, menu and all, inside the first one.
 *
 * Only the pages that this chain lands on take the whole window: the sign-in and
 * password pages and the shells that sign-in leads to (/crm, /manager). Pages
 * the CRM shows in a frame on purpose stay in their frame: the proposal preview
 * in the proposal wizard (/proposal/...), and «Сотрудники», «Счета и карты» and
 * the calculator (/legacy-crm/team|bank|calculator?embed=1). Anything opened
 * with embed=1 stays too. A frame on another site (a proposal shown on the
 * company website) cannot be read and is left alone.
 */
export const WHOLE_WINDOW_PATH = /^\/(login|forgot-password|change-password|crm|manager)(\/|$)/;

export const FRAME_GUARD_SCRIPT = `(() => {
  try {
    if (window.top === window.self) return;
    if (!${WHOLE_WINDOW_PATH}.test(window.location.pathname)) return;
    if (/[?&]embed=1(&|$)/.test(window.location.search)) return;
    const top = window.top;
    if (!top || top.location.origin !== window.location.origin) return;
    document.documentElement.style.visibility = 'hidden';
    top.location.replace(window.location.href);
  } catch (error) { /* a frame on another site: stay */ }
})();`;
