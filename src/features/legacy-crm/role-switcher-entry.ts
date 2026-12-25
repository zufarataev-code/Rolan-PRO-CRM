/** Minimal cabinet switch on /legacy-crm. Does not change measurer or installer screens. */
export const ROLE_SWITCHER_ENTRY_HTML = `
<script>
(function () {
  if (window.__rolanproRoleSwitch) return;
  window.__rolanproRoleSwitch = true;
  var labels = { OWNER: "Владелец", MANAGER: "Менеджер", CONSULTANT: "Замерщик", INSTALLER: "Специалист по установке" };
  function place(held, active) {
    if (!held || held.length < 2 || document.getElementById("rp-role-switch")) return;
    var host = document.body;
    var label = document.createElement("label");
    label.id = "rp-role-switch";
    label.style.cssText = "position:fixed;z-index:80;top:12px;right:12px;display:inline-flex;align-items:center;gap:6px;font:600 13px/1.2 Manrope,sans-serif;color:#002e32";
    var select = document.createElement("select");
    select.setAttribute("aria-label", "Кабинет");
    select.style.cssText = "min-height:44px;border:1px solid #d2e3da;border-radius:6px;padding:0 8px;background:#fff;color:#002e32";
    held.forEach(function (role) {
      var option = document.createElement("option");
      option.value = role;
      option.textContent = labels[role] || role;
      if (role === active) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener("change", function () {
      fetch("/api/v1/auth/active-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: select.value })
      }).then(function (response) { return response.json().then(function (payload) { return { ok: response.ok, payload: payload }; }); })
        .then(function (result) {
          if (!result.ok || !result.payload || !result.payload.data || !result.payload.data.destination) return;
          location.assign(result.payload.data.destination);
        });
    });
    label.appendChild(select);
    host.appendChild(label);
  }
  function boot() {
    fetch("/api/v1/auth/me").then(function (response) { return response.json(); }).then(function (payload) {
      if (!payload || !payload.data || payload.data.preview) return;
      var user = payload.data.user || {};
      place(user.heldRoles || [], user.activeRole || (user.roles && user.roles[0]) || "");
    }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  setInterval(function () {
    if (!document.getElementById("rp-role-switch")) boot();
  }, 800);
})();
</script>
`;
