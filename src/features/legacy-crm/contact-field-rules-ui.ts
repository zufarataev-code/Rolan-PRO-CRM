import { CONTACT_RULE_FIELDS } from "@/features/crm-shell/contact-field-rules";

const fields = { email: "Email", lastName: "Фамилия" };

export function withContactFieldRules(html: string) {
  const settings = CONTACT_RULE_FIELDS.map(key => `
    <label class="flex items-center gap-2 border rounded-lg p-3 mb-2">
      <input type="checkbox" style="width:18px;height:18px" \${requiredClientField('${key}') ? 'checked' : ''} onchange="setRequiredClientField('${key}', this.checked)">
      <span>Требовать: ${fields[key]}</span>
    </label>`).join("");
  let out = html
    .replace("function settingsSections() {", `
function requiredClientField(field) {
  return db.settings?.contactFieldRules?.[field] === true;
}
function setRequiredClientField(field, on) {
  if (currentUser()?.role !== 'owner' || !${JSON.stringify(CONTACT_RULE_FIELDS)}.includes(field)) return;
  db.settings.contactFieldRules = { ...db.settings.contactFieldRules, [field]: on === true };
  save();
}
function settingsSections() {`)
    .replace("    { key: 'import-mode', icon:", "    { key: 'contact-fields', icon: '📋', title: 'Обязательные поля клиента', description: 'Настройте, что нужно при создании карточки клиента' },\n    { key: 'import-mode', icon:")
    .replace("    <div ${settingsPanelAttrs('import-mode')}>", `    <div \${settingsPanelAttrs('contact-fields')}>
      <h3 class="font-semibold mb-1">Обязательные поля клиента</h3>
      <p class="text-sm text-gray-600 mb-3">Правила для новых карточек. Существующие карточки, вход сотрудников и рассылки не меняются.</p>
      ${settings}
    </div>
    <div \${settingsPanelAttrs('import-mode')}>`)
    .replace('<label>Email</label><input id="oc-email"', '<label>Email${requiredClientField("email") ? " *" : ""}</label><input id="oc-email"')
    .replace('id="nc-email" type="email" placeholder="${T(\'email\')}"', 'id="nc-email" type="email" placeholder="${T(\'email\')}${requiredClientField(\'email\') ? \' *\' : \'\'}"');
  for (const name of ["createOrderClientFromOverlay", "createClient"]) {
    const start = out.indexOf(`function ${name}() {`);
    if (start < 0) continue;
    const end = out.indexOf("\n}", start);
    const block = out.slice(start, end);
    const next = block.replace("  if (existing === false) return;", `  if (existing === false) return;
  if (!existing && requiredClientField('email') && !email) { alert('Укажите email клиента.'); return; }
  if (!existing && requiredClientField('lastName') && !identity.fields.lastName) { alert('Укажите фамилию клиента.'); return; }`);
    out = out.slice(0, start) + next + out.slice(end);
  }
  return out;
}
