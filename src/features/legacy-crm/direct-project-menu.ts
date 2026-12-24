import { crmNavFor, crmNavImage } from "@/features/crm-shell/nav";

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Owner, 2026-12-13: «снова подгружает старой версии… старый дизайн». The project card opened from /crm
 * (/legacy-crm?workspace=project) drew the working CRM's own old menu on the left («CRM Operating System»,
 * «Пульс бизнеса»…), so the card looked like a second CRM. On that page the left menu is now the /crm menu:
 * the same items, colour icons and addresses, «Проекты» marked as the open section.
 * Before leaving, the card's unsent changes get up to 6 s to reach the cloud, as on the card's other exits.
 */
export function directProjectMenuHtml(role: "owner" | "manager") {
  const items = crmNavFor(role)
    .flatMap((group) => group.items)
    .map((item) => {
      const image = crmNavImage(item);
      const active = item.href === "/crm/projects" ? " active" : "";
      const icon = image ? `<img src="${escapeHtml(image)}" alt="" width="22" height="22" style="display:block;width:22px;height:22px;object-fit:contain">` : "";
      return `<a class="nav-item${active}" href="${escapeHtml(item.href)}" title="${escapeHtml(item.title)}" style="text-decoration:none;color:inherit;"><span class="nav-icon">${icon}</span><span class="nav-label">${escapeHtml(item.title)}</span></a>`;
    })
    .join("");
  const menu = `<div data-rp-crm-menu="1">${items}</div>`;
  return `<script>window.__RP_CRM_MENU_HTML__ = ${JSON.stringify(menu).replace(/</g, "\\u003c")};
document.addEventListener('click', function (event) {
  var link = event.target && event.target.closest ? event.target.closest('[data-rp-crm-menu] a[href]') : null;
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  var target = link.getAttribute('href');
  document.documentElement.setAttribute('data-rp-boot', '1');
  var started = Date.now();
  (function go() {
    var busy = false;
    try { busy = typeof cloudHasPendingChanges === 'function' && !!cloudHasPendingChanges(); } catch (error) { busy = false; }
    if (busy && Date.now() - started < 6000) { setTimeout(go, 120); return; }
    window.location.assign(target);
  })();
}, true);
</script><style id="rolanpro-direct-project-menu">[data-rp-crm-menu] .nav-icon img{border-radius:0}html:has([data-rp-crm-menu]) .sidebar-brand-text .text-xs{display:none}</style>`;
}
