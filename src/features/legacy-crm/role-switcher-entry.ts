/** Minimal cabinet switch on /legacy-crm. Does not change measurer or installer screens. */
export const ROLE_SWITCHER_ENTRY_HTML = `
<script>
(function () {
  if (window.__rolanproRoleSwitch) return;
  window.__rolanproRoleSwitch = true;
  var labels = { OWNER: "Владелец", MANAGER: "Менеджер", CONSULTANT: "Замерщик", INSTALLER: "Специалист по установке" };
  var legacyOf = { OWNER: "owner", MANAGER: "manager", CONSULTANT: "measurer", INSTALLER: "installer" };
  var codeOf = { owner: "OWNER", manager: "MANAGER", measurer: "CONSULTANT", installer: "INSTALLER" };
  function saveRole(role) {
    return fetch("/api/v1/auth/active-role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: role })
    }).then(function (response) { return response.json().then(function (payload) { return { ok: response.ok, payload: payload }; }); });
  }
  function place(held, active) {
    if (!held || held.length < 2 || document.getElementById("rp-role-switch")) return;
    var label = document.createElement("label");
    label.id = "rp-role-switch";
    // Keep the phone profile button free: the cabinet list sits above the dock, on the left.
    label.style.cssText = "position:fixed;z-index:40;left:12px;bottom:84px;display:inline-flex;align-items:center;gap:6px;font:600 13px/1.2 Manrope,sans-serif;color:#002e32";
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
      saveRole(select.value).then(function (result) {
        if (!result.ok || !result.payload || !result.payload.data || !result.payload.data.destination) return;
        location.assign(result.payload.data.destination);
      });
    });
    label.appendChild(select);
    document.body.appendChild(label);
  }
  function syncCabinet(active) {
    var legacy = legacyOf[active];
    if (!legacy || typeof getUser !== "function" || typeof cloudSelectRole !== "function" || typeof currentUser !== "function") return;
    var ids = typeof cloudAllowedLegacyIds !== "undefined" ? cloudAllowedLegacyIds : [];
    var card = ids.map(getUser).filter(function (item) { return item && item.role === legacy; })[0];
    var current = currentUser();
    if (card && (!current || current.id !== card.id)) cloudSelectRole(card.id);
  }
  function wrapSwitch() {
    if (window.__rolanproRoleSwitchWrapped || typeof window.cloudSwitchRole !== "function") return;
    window.__rolanproRoleSwitchWrapped = true;
    var original = window.cloudSwitchRole;
    window.cloudSwitchRole = function (userId) {
      var card = typeof getUser === "function" ? getUser(userId) : null;
      var role = card && codeOf[card.role];
      if (!role) { original(userId); return; }
      saveRole(role).then(function () { original(userId); }).catch(function () { original(userId); });
    };
  }
  function boot() {
    wrapSwitch();
    fetch("/api/v1/auth/me").then(function (response) { return response.json(); }).then(function (payload) {
      if (!payload || !payload.data || payload.data.preview) return;
      var user = payload.data.user || {};
      var active = user.activeRole || "";
      place(user.heldRoles || [], active);
      syncCabinet(active);
    }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  setInterval(boot, 800);
})();
</script>
`;
