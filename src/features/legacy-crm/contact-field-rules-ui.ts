import {
  DEFAULT_BUSINESS_RULES,
  DEFAULT_REQUIRED_FIELDS,
  REQUIRED_FIELD_KEYS,
  REQUIRED_FIELD_STAGES,
} from "@/features/crm-shell/contact-field-rules";

const fieldLabels = { firstName: "Имя", lastName: "Фамилия", phone: "Телефон", email: "Email", address: "Адрес объекта" };
const stageLabels = { clientCreate: "При создании клиента", projectCreate: "При создании проекта", proposalSend: "Перед отправкой КП" };

export function withContactFieldRules(html: string) {
  const stageBlocks = REQUIRED_FIELD_STAGES.map((stage) => `
      <h4 class="font-semibold mt-3 mb-1">${stageLabels[stage]}</h4>
      ${REQUIRED_FIELD_KEYS.map((key) => `
      <label class="flex items-center gap-2 border rounded-lg p-3 mb-2">
        <input type="checkbox" style="width:18px;height:18px" \${requiredStageField('${stage}', '${key}') ? 'checked' : ''} onchange="setRequiredStageField('${stage}', '${key}', this.checked)">
        <span>${fieldLabels[key]}</span>
      </label>`).join("")}`).join("");
  let out = html
    .replace("function settingsSections() {", `
function ownerRulesSettings() {
  return db.settings && typeof db.settings === 'object' ? db.settings : (db.settings = {});
}
function requiredStageField(stage, field) {
  const defaults = ${JSON.stringify(DEFAULT_REQUIRED_FIELDS)};
  const saved = ownerRulesSettings().requiredFieldRules?.[stage]?.[field];
  const legacy = ownerRulesSettings().contactFieldRules || {};
  if (stage !== 'proposalSend' && (field === 'email' || field === 'lastName') && legacy[field] === true) return true;
  if (saved === true || saved === false) return saved;
  return defaults[stage]?.[field] === true;
}
function setRequiredStageField(stage, field, on) {
  if (currentUser()?.role !== 'owner') return;
  const settings = ownerRulesSettings();
  const before = requiredStageField(stage, field);
  settings.requiredFieldRules = settings.requiredFieldRules || {};
  settings.requiredFieldRules[stage] = { ...(settings.requiredFieldRules[stage] || {}), [field]: on === true };
  if (stage !== 'proposalSend' && (field === 'email' || field === 'lastName')) {
    settings.contactFieldRules = { ...(settings.contactFieldRules || {}), [field]: on === true };
  }
  settings.rulesAudit = [...(settings.rulesAudit || []), { at: new Date().toISOString(), by: currentUser()?.id || '', key: stage + '.' + field, from: String(before), to: String(on === true) }].slice(-100);
  save();
}
function businessRuleValue(key) {
  const defaults = ${JSON.stringify(DEFAULT_BUSINESS_RULES)};
  const saved = ownerRulesSettings().businessRules?.[key];
  return saved === undefined || saved === null || saved === '' ? defaults[key] : saved;
}
function setBusinessRuleValue(key, value) {
  if (currentUser()?.role !== 'owner') return;
  const settings = ownerRulesSettings();
  const before = businessRuleValue(key);
  settings.businessRules = { ...(settings.businessRules || {}), [key]: Number(value) };
  settings.rulesAudit = [...(settings.rulesAudit || []), { at: new Date().toISOString(), by: currentUser()?.id || '', key: 'business.' + key, from: String(before), to: String(value) }].slice(-100);
  save();
}
function setCalendarColor(key, value) {
  if (currentUser()?.role !== 'owner') return;
  const settings = ownerRulesSettings();
  const color = /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? String(value) : '';
  settings.calendarColors = { ...(settings.calendarColors || {}), [key]: color };
  save();
}
function automationRuleOn(key) {
  return ownerRulesSettings().businessRules?.automations?.[key] === true;
}
function setAutomationRule(key, on) {
  if (currentUser()?.role !== 'owner') return;
  const settings = ownerRulesSettings();
  const before = automationRuleOn(key);
  settings.businessRules = { ...(settings.businessRules || {}), automations: { ...((settings.businessRules || {}).automations || {}), [key]: on === true } };
  settings.rulesAudit = [...(settings.rulesAudit || []), { at: new Date().toISOString(), by: currentUser()?.id || '', key: 'automation.' + key, from: String(before), to: String(on === true) }].slice(-100);
  save();
}
function requiredClientField(field) {
  return requiredStageField('clientCreate', field) || requiredStageField('projectCreate', field);
}
function settingsSections() {`)
    .replace("    { key: 'import-mode', icon:", "    { key: 'contact-fields', icon: '📋', title: 'Обязательные поля и правила', description: 'Что обязательно у клиента и проекта, порог маржи, налог, аванс и новые автоматизации' },\n    { key: 'import-mode', icon:")
    .replace("    <div ${settingsPanelAttrs('import-mode')}>", `    <div \${settingsPanelAttrs('contact-fields')}>
      <h3 class="font-semibold mb-1">Обязательные поля и правила</h3>
      <p class="text-sm text-gray-600 mb-3">Пока владелец ничего не менял, действуют сегодняшние правила. Входящие лиды эти галочки не останавливают.</p>
      ${stageBlocks}
      <h4 class="font-semibold mt-4 mb-1">Правила расчёта</h4>
      <label class="block mb-2">Порог маржи, % <input class="input" type="number" inputmode="decimal" value="\${businessRuleValue('marginThresholdPercent')}" onchange="setBusinessRuleValue('marginThresholdPercent', this.value)"></label>
      <label class="block mb-2">Налог с прибыли, % <input class="input" type="number" inputmode="decimal" value="\${businessRuleValue('taxPercent')}" onchange="setBusinessRuleValue('taxPercent', this.value)"></label>
      <label class="block mb-2">Аванс по умолчанию, % <input class="input" type="number" inputmode="decimal" value="\${businessRuleValue('depositPercent')}" onchange="setBusinessRuleValue('depositPercent', this.value)"></label>
      <label class="block mb-2">Запас до монтажа, раб. дни <input class="input" type="number" inputmode="decimal" value="\${businessRuleValue('installBufferDays')}" onchange="setBusinessRuleValue('installBufferDays', this.value)"></label>
      <label class="block mb-2">Запас для смарт-плёнки, раб. дни <input class="input" type="number" inputmode="decimal" value="\${businessRuleValue('smartFilmBufferDays')}" onchange="setBusinessRuleValue('smartFilmBufferDays', this.value)"></label>
      <label class="block mb-2">Коэффициент французских окон <input class="input" type="number" inputmode="decimal" value="\${businessRuleValue('frenchComplexity')}" onchange="setBusinessRuleValue('frenchComplexity', this.value)"></label>
      <h4 class="font-semibold mt-4 mb-1">Цвета календаря</h4>
      <p class="text-sm text-gray-600 mb-2">Цвет карточки услуги на календаре. Пустое поле возвращает цвет по умолчанию.</p>
      \${[['electric','Электрика','#38bdf8'],['finish','Стройка и отделка','#c084fc'],['film','Монтаж плёнки','#22c55e'],['consultation','Консультация','#3b82f6'],['measure','Замер','#f5b82e'],['install','Монтаж','#22c55e'],['complaint','Рекламация','#ef4444']].map(([key, label, fallback]) => '<label class="flex items-center justify-between gap-2 border rounded-lg p-2 mb-2"><span>' + label + '</span><input type="color" value="' + ((ownerRulesSettings().calendarColors || {})[key] || fallback) + '" onchange="setCalendarColor(\\'' + key + '\\', this.value)"></label>').join('')}
      <h4 class="font-semibold mt-4 mb-1">Новые автоматизации</h4>
      <p class="text-sm text-gray-600 mb-2">По умолчанию выключены. Включение само ничего не отправляет клиенту.</p>
      \${[['materialReadiness','Трекер материала'],['marginFlag','Красный флаг маржи'],['payrollPieceRate','Сдельная оплата монтажа'],['bundleServices','Составные услуги'],['fixedCosts','Постоянные расходы в пульте'],['writeoffReversal','Возврат списания со склада'],['ownerPayrollInOutlook','Учитывать начисления владельца в прогнозе']].map(([key, label]) => '<label class="flex items-center gap-2 border rounded-lg p-3 mb-2"><input type="checkbox" style="width:18px;height:18px" ' + (automationRuleOn(key) ? 'checked' : '') + ' onchange="setAutomationRule(\\'' + key + '\\', this.checked)"><span>' + label + '</span></label>').join('')}
      <h4 class="font-semibold mt-4 mb-1">Журнал изменений</h4>
      <div class="text-sm">\${(ownerRulesSettings().rulesAudit || []).slice(-8).reverse().map(row => '<div>' + String(row.at || '').slice(0, 16).replace('T', ' ') + ' · ' + String(row.key || '') + ': ' + String(row.from || '') + ' → ' + String(row.to || '') + '</div>').join('') || 'Пока пусто'}</div>
    </div>
    <div \${settingsPanelAttrs('import-mode')}>`)
    .replace('<label>Email</label><input id="oc-email"', '<label>Email${requiredStageField("projectCreate", "email") ? " *" : ""}</label><input id="oc-email"')
    .replace('id="nc-email" type="email" placeholder="${T(\'email\')}"', 'id="nc-email" type="email" placeholder="${T(\'email\')}${requiredStageField(\'clientCreate\', \'email\') ? \' *\' : \'\'}"');
  for (const [name, stage] of [["createOrderClientFromOverlay", "projectCreate"], ["createClient", "clientCreate"]] as const) {
    const start = out.indexOf(`function ${name}() {`);
    if (start < 0) continue;
    const end = out.indexOf("\n}", start);
    const block = out.slice(start, end);
    const next = block.replace("  if (existing === false) return;", `  if (existing === false) return;
  if (!existing && requiredStageField('${stage}', 'email') && !email) { alert('Укажите email клиента.'); return; }
  if (!existing && requiredStageField('${stage}', 'lastName') && !identity.fields.lastName) { alert('Укажите фамилию клиента.'); return; }
  if (!existing && requiredStageField('${stage}', 'phone') && String(phone || '').replace(/\\D/g, '').length < 10) { alert('Укажите телефон клиента.'); return; }
  if (!existing && requiredStageField('${stage}', 'address') && !String(typeof address === 'string' ? address : (street || '')).trim()) { alert('Укажите адрес объекта.'); return; }`);
    out = out.slice(0, start) + next + out.slice(end);
  }
  return out;
}
