import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("measurement completion routes the manager into project calculation", () => {
  // Owner, 2026-12-10: the manager types the client's sizes; the measurement module is the measurer's.
  assert.match(source, /'✓ Размеры от клиента внесены — рассчитать'/);
  assert.match(
    source,
    /function completeManagerMeasurement\(oid, backdateDay\)[\s\S]*changeStatus\(oid, 'measurement_done'\)/,
  );
  assert.match(
    source,
    /newStatus === 'measurement_done'[\s\S]*openProjectEstimateWorkspace\(orderId\)/,
  );
});

test("project calculation combines measured materials, services, expenses and margin", () => {
  assert.match(source, /function renderProjectEstimateWorkspace\(o\)/);
  assert.match(source, /1\. Замер и материалы/);
  assert.match(source, /2\. Услуги/);
  assert.match(source, /3\. Прямые расходы проекта/);
  assert.match(source, /Прибыль/);
  assert.match(source, /Маржа/);
  assert.match(source, /projectEstimateSnapshot/);
  assert.match(source, /Позиции проекта → единое КП/);
  assert.match(source, /function projectEstimateLineSnapshots\(o, \{ economics = false \} = \{\}\)/);
  assert.match(source, /function projectEstimateApprovalSnapshot\(o, approvedAt, canSeeInternalEconomics\)/);
  assert.match(source, /schemaVersion: 2/);
  assert.match(source, /lines: projectEstimateLineSnapshots\(o, \{ economics: canSeeInternalEconomics \}\)/);
  assert.match(source, /sharedExpenses:/);
});

test("manager prices the proposal without seeing owner-only project economics", () => {
  assert.match(source, /function orderUserCanSeeInternalEconomics\(order, user = currentUser\(\)\)/);
  assert.match(source, /user\.role === 'owner' && orderUserOwns\(order, user\)/);
  assert.match(source, /canSeeInternalEconomics \? '<th class="money">Себестоимость материала<\/th>' : ''/);
  assert.match(source, /canSeeInternalEconomics \? `<section class="project-estimate-section">[\s\S]*?3\. Прямые расходы проекта/);
  assert.match(source, /canSeeInternalEconomics \? `<div><label>Расстояние, км/);
  assert.doesNotMatch(source, /projectEstimateUpdateSetting\([^\n]+['"]marketing['"]/);
  assert.match(source, /Менеджер назначает только цену продажи, которая попадёт в КП/);
  assert.doesNotMatch(source, /orderClassicMode|Все поля \(старая форма\)/);
  assert.match(source, /canSeeInternalEconomics \? `<div class="project-estimate-quick-card"><span>Плёнка с отходом раскроя/);
});

test("hidden internal expenses do not block manager proposal readiness", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.doesNotMatch(readiness, /extraExpenses/);
  assert.match(readiness, /extraServices/);
  assert.match(readiness, /orderRevenue\(o\) <= 0/);
});

test("proposal generation is blocked until the calculation is approved", () => {
  assert.match(
    source,
    /function openProfessionalKP\(oid\)[\s\S]*if \(!projectEstimateIsApproved\(o\)\)/,
  );
  assert.match(
    source,
    /async function generatePremiumProposal\(orderId\)[\s\S]*if \(!projectEstimateIsApproved\(order\)\)/,
  );
  assert.match(source, /Подтвердить расчёт и сформировать КП/);
});

test("old quoted orders are migrated without losing proposal access", () => {
  assert.match(source, /if \(o\.projectEstimateApprovedAt === undefined\)/);
  assert.match(source, /const alreadyQuoted = !!o\.proposalSentAt \|\| !!o\.proposalAcceptedAt \|\| \[/);
  assert.match(source, /o\.proposalSentAt \|\| o\.proposalAcceptedAt \|\| o\.createdAt/);
});

test("field workers cannot open project economics", () => {
  assert.match(
    source,
    /if \(!orderUserCanSeeMoney\(o, currentUser\(\)\)\) \{ alert\('Расчёт проекта доступен только владельцу и назначенному менеджеру\.'/,
  );
  assert.match(source, /canSeeMoney \? renderOrderWorkspaceTile\(\{ orderId: o\.id, key: 'estimate'/);
});

test("manual formula expenses replace their automatic value and are not counted twice", () => {
  assert.match(
    source,
    /function orderManualExpensesTotal\(o\)[\s\S]*\.filter\(e => !\['gas','rent','consumables'\]\.includes\(e\.type\)\)/,
  );
  assert.match(source, /function orderRentExpense\(o\)[\s\S]*e\.type === 'rent'/);
  assert.match(source, /function orderConsumablesExpense\(o\)[\s\S]*orderExplicitExpense\(o, 'consumables'\)/);
  assert.match(source, /function orderExplicitExpense\(o, type\)[\s\S]*e\.type === type && !e\.auto/);
});

test("proposal readiness validates the actual window instead of its room wrapper", () => {
  assert.match(
    source,
    /windows\.some\(\(\{ win \}\) => windowActualAreaSqft\(win\) <= 0\)/,
  );
  assert.match(
    source,
    /windows\.some\(\(\{ win \}\) => !windowCatalog\(win\) && !win\.filmOnSite\)/,
  );
  assert.doesNotMatch(source, /windows\.some\(w => windowActualAreaSqft\(w\) <= 0\)/);
});

test("window and room removal checkboxes create an area-based calculated service", () => {
  assert.match(source, /function managerToggleWindowRemoval\(oid, rid, wid\)/);
  assert.match(source, /function managerSetWindowRemoval\(oid, rid, wid, enabled\)/);
  assert.match(source, /function managerSetRoomRemoval\(oid, rid, scopeKey, enabled\)/);
  assert.match(source, /Удаление плёнки со всех окон/);
  assert.match(source, /type="checkbox"[\s\S]*?managerSetWindowRemoval/);
  assert.match(source, /function orderRemovalAreaSqft\(o\)/);
  assert.match(source, /line\.price = Number\(\(area \* unitPrice\)\.toFixed\(2\)\)/);
  assert.match(source, /Требуется демонтаж старой плёнки\$\{windowRemovalRequired\(w\)/);
  assert.match(source, /Удалить окно/);
});

test("each room exposes a service-scoped film selector and shows its selected film", () => {
  assert.match(source, /Одна плёнка на всю комнату · \$\{academyEsc\(scope\.short\)\}/);
  assert.match(source, /managerApplyFilmToRoom\('\$\{oid\}','\$\{room\.id\}','\$\{item\.id\}'\)/);
  // Owner, 2026-11-10: «логично бренд — модель: Rolan PRO Magnitronic SP-05» — короткая подпись плёнки
  assert.match(source, /const roomFilm = roomCatalog \? catalogShortLabel\(roomCatalog\) : 'плёнка не выбрана'/);
  assert.match(source, /managerRoomFilmPickerHtml\(oid, r, selectedRoomCatalog, preferredCategory\)/);
});

test("manager can quote from customer dimensions but installation requires verified dimensions", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.doesNotMatch(readiness, /orderMeasurementVerificationIssues|windowMeasurementIsVerified/);
  assert.match(source, /measurementBasis: measureAllWindows\(o\)\.length \? \(orderMeasurementVerificationIssues\(o\)\.length \? 'CUSTOMER_PRELIMINARY' : 'SURVEYOR_VERIFIED'\) : projectOfferingLines\(o\)\.length \? 'SERVICE_QUANTITIES' : 'QUICK_LINE_ITEMS'/);
  assert.match(source, /По ним можно рассчитать проект и выпустить КП/);
  assert.match(source, /function orderStatusRequiresVerifiedMeasurements\(status\)/);
  assert.match(source, /'installation_scheduled','installation_accepted','installation_en_route','installation_in_progress'/);
  assert.match(source, /if \((?:!opts\.importing && )?!ensureVerifiedMeasurementsForStatus\(o, newStatus/);
});

test("a new project opens as its card, measurement is an action, and there is no quick-entry button", () => {
  const creator = source.match(/function createOrder\(nextStep = 'project'\) \{[\s\S]*?\n\}/)?.[0] || "";
  const passport = source.match(/function orderPassportActions\(o, ctx\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(source, /createOrder\('project'\)">Создать проект →/);
  assert.doesNotMatch(creator, /openManagerMeasureModal/);
  assert.match(creator, /openOrder\(o\.id\);\n\}/);
  assert.doesNotMatch(creator, /quickProjectLine: true/);
  assert.doesNotMatch(source, /title: 'Быстрый ввод проекта'[\s\S]*?onclick: `openQuickProjectEntry/);
  assert.match(passport, /const stage = !done\.measure[\s\S]*?!done\.estimate/);
  assert.match(passport, /disabled: !ctx\.canManage \|\| !\(ctx\.hasMeasurements \|\| !orderNeedsMeasurements\(o\)\)/);
});

test("accepted proposal can be planned before production; publishing still checks readiness", () => {
  const nextAction = source.match(/function orderPrimaryNextAction\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const scheduler = source.match(/function scheduleInstallationPrompt\(oid\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(source, /function projectProductionReadiness\(o, \{ requireReady = true \} = \{\}\)/);
  assert.match(source, /КП ещё не принято клиентом/);
  assert.doesNotMatch(source, /аванс ещё не получен/);
  assert.match(source, /недостаточно материала/);
  // UI stage 1 (a2): one step name for the whole sequence; the draft plan and production keep their handlers.
  assert.match(nextAction, /if \(!planned\) return \{ icon: '👷', title: 'Подготовить производство и назначить монтаж', sub: 'Шаг 1 из 2:[^\n]*onclick: `scheduleInstallationPrompt\('\$\{o\.id\}'\)`/);
  assert.match(nextAction, /return \{ icon: '🏭', title: 'Подготовить производство и назначить монтаж', sub: 'Шаг 2 из 2:[^\n]*onclick: `openProjectProductionWorkspace\('\$\{o\.id\}'\)`/);
  assert.doesNotMatch(nextAction, /title: 'Запланировать монтаж'/);
  // Only film to cut needs preparing; then the crew is planned in the card's service rows and confirmed there.
  assert.match(source, /function projectProductionPrepared\(o\) \{\n  return !!o\?\.productionReadyAt \|\| !measureAllWindows\(o\)\.length;\n\}/);
  assert.match(source, /function projectProposalAccepted\(o\) \{\n  return PROJECT_PROPOSAL_ACCEPTED_STATUSES\.includes\(o\?\.status\) && orderPaymentReadyForProduction\(o\);\n\}/);
  assert.match(nextAction, /o\.status === 'proposal_accepted' && !projectProductionPrepared\(o\)/);
  assert.match(source, /if \(requireReady && !projectProductionPrepared\(o\)\) issues\.push\('подготовка производства не подтверждена'\)/);
  // Every entry to installation reads the same rule: the schedule section, the stage bar, the dashboard and the readiness flags.
  assert.doesNotMatch(source, /disabled: !canManage \|\| !o\.productionReadyAt/);
  assert.match(source, /if \(o\.status === 'proposal_accepted' && !projectProductionPrepared\(o\)\) activeStep = 4;/);
  assert.match(source, /next: projectProductionPrepared\(o\) \? 'Назначить монтаж' : 'Подготовить производство'/);
  assert.match(source, /production: projectProductionPrepared\(o\),/);
  assert.match(source, /proposal: projectProposalAccepted\(o\),/);
  assert.match(source, /onclick: `scheduleInstallationPrompt\('\$\{o\.id\}'\)`, disabled: !done\.proposal/);
  assert.match(source, /disabled: !canManage \|\| !projectProposalAccepted\(o\)/);
  // The crew-and-date form opens straight from the next step (Owner, 2026-10-23).
  assert.match(nextAction, /title: 'Назначить монтаж'[^\n]*onclick: `scheduleInstallationPrompt\('\$\{o\.id\}'\)`/);
  assert.match(nextAction, /title: 'Подтвердить монтаж'[\s\S]*?onclick: `scheduleInstallationPrompt\('\$\{o\.id\}'\)`/);
  assert.match(source, /function confirmProjectProductionReady\(oid\)/);
  assert.match(source, /o\.productionReadyAt = new Date\(\)\.toISOString\(\)/);
  assert.ok(scheduler.indexOf('openInstallWindow') < scheduler.indexOf('ensureProductionReadyForInstallation'), 'draft planner opens before readiness checks');
  assert.match(source, /'Производство','stepInstallation'/);
});

test("historical project entry derives sqft price and records completed production", () => {
  const updater = source.match(/function projectEstimateUpdateQuickLine\(oid, lineId, field, value\) \{[\s\S]*?\n\}/)?.[0] || "";
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  const schedule = source.match(/function confirmScheduleInstallation\(oid\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(updater, /\['qty','unitPrice','price'\]\.includes\(field\)/);
  assert.match(source, /if \(changedField === 'price'\) line\.pricingMode = 'total'/);
  assert.match(renderer, /Цена за единицу появится автоматически/);
  assert.match(renderer, /projectEstimateUpdateQuickLine\('[^']+','[^']+','price',this\.value\)/);
  assert.doesNotMatch(renderer, /data-label="Исполнители"/);
  assert.doesNotMatch(renderer, /\+ Новый сотрудник/);
  assert.match(renderer, /Это перенос факта/);
  assert.match(renderer, /Только для переноса уже завершённого проекта из старой CRM/);
  assert.match(schedule, /line\.installerIds = \[\.\.\.assignment\.installerIds\]/);
  assert.match(schedule, /line\.startDate = projectQuickDateValue\(datetimeLocalValue\(assignment\.installationAt\)/);
  assert.match(source, /filter\(line => line\.unit === 'sqft' && \(line\.installerIds \|\| \[\]\)\.includes\(user\?\.id\)\)/);
  assert.match(source, /new Set\(line\.installerIds \|\| \[\]\)\.size/);
});

test("employee creation remains in Team and is not offered in quick commercial entry", () => {
  const submitter = source.match(/async function submitTeamMember\(quickOrderId = '', quickLineId = ''\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(source, /function openTeamMemberForm\(quickOrderId = '', quickLineId = ''\)/);
  assert.match(submitter, /legacyUserId = 'u_' \+ uid\(\)/);
  assert.match(submitter, /JSON\.stringify\(\{ fullName, email, password, roles, legacyUserId \}\)/);
  assert.match(source, /teamRoleCheckboxes\(\['INSTALLER'\]\)/);
  assert.match(source, /Почта для входа <span class="text-xs text-gray-500">необязательно<\/span>/);
  assert.match(submitter, /db\.users\.push\(/);
  assert.match(submitter, /line\.installerIds = \[\.\.\.new Set/);
  assert.match(submitter, /state\.quickTeamReturn = \{ orderId: quickOrderId/);
  assert.match(source, /function finishTeamPasswordResult\(\)/);
  assert.match(source, /return openQuickProjectEntry\(target\.orderId\)/);
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  assert.doesNotMatch(renderer, /openTeamMemberForm/);
});

test("quick service can create warehouse film with category, name and model", () => {
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  const saver = source.match(/function saveQuickProjectFilm\(oid, lineId, category\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(renderer, /\+ Добавить плёнку на склад/);
  assert.match(source, /id="qf-category"[^>]*placeholder="Зеркальная"/);
  assert.match(source, /id="qf-name"[^>]*placeholder="Prime"/);
  assert.match(source, /id="qf-model"[^>]*placeholder="NE2"/);
  assert.match(saver, /filmCategory, productName, modelCode/);
  assert.match(saver, /db\.settings\.catalog\.push\(catalog\)/);
  assert.match(saver, /addInventoryRoll\(/);
  assert.match(saver, /recordInventoryMovement\(/);
  assert.match(saver, /projectLine\.catalogId = catalog\.id/);
});

test("quick service adds stock supplies and includes their purchase cost", () => {
  const completionIssues = source.match(/function projectQuickCompletionIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const consumables = source.match(/function orderConsumablesExpense\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const newSupplyForm = source.match(/function openQuickProjectSupplyForm\(oid, lineId\) \{[\s\S]*?\n\}/)?.[0] || "";
  const newSupplySave = source.match(/function saveQuickProjectSupply\(oid, lineId\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(source, /function projectQuickAddSupply\(oid, lineId\)/);
  assert.match(source, /function openQuickProjectSupplyForm\(oid, lineId\)/);
  assert.match(source, /function saveQuickProjectSupply\(oid, lineId\)/);
  assert.match(source, /function projectQuickRequiredSupplies\(o, lines = projectQuickLines\(o\)\)/);
  assert.match(source, /demand\[item\.supplyId\] = \(demand\[item\.supplyId\] \|\| 0\) \+ \(Number\(item\.qty\) \|\| 0\)/);
  assert.match(source, /line\.supplyItems\.push\(/);
  assert.match(source, /costPerUnit/);
  assert.match(completionIssues, /есть незаполненный расходник услуги/);
  assert.match(completionIssues, /на складе недостаточно расходников/);
  assert.match(newSupplyForm, /projectHistoricalEntryLines\(o\)/, 'a quantity or fixed historical service can create a supply');
  assert.match(newSupplySave, /projectHistoricalEntryLines\(o\)/, 'the new supply is saved to a quantity or fixed historical service');
  assert.match(consumables, /projectHistoricalEntryLines\(o\)/, 'supplies of quantity and fixed historical services enter their cost');
  assert.match(consumables, /projectQuickSupplyCost\(o\)/);
});

test("owner can close a completed legacy project with its actual payment", () => {
  // The button handler reads the form and confirms; closeQuickProjectAsCompletedWith does the closing (shared with the one-screen quick entry).
  const closer = (source.match(/function closeQuickProjectAsCompleted\(oid\) \{[\s\S]*?\n\}/)?.[0] || "") + (source.match(/function closeQuickProjectAsCompletedWith\([\s\S]*?\n\}/)?.[0] || "");
  const completionIssues = source.match(/function projectQuickCompletionIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  assert.match(renderer, /Проверка и закрытие/);
  assert.match(renderer, /Оплачено клиентом/);
  assert.match(renderer, /Дата оплаты/);
  assert.match(renderer, /Способ оплаты/);
  assert.match(renderer, /Закрыть выполненный проект/);
  assert.match(completionIssues, /ignoredHistoricalStockIssues/);
  assert.match(completionIssues, /warehouseCatalogCostPerSqft\(line\.catalogId, o\?\.quickEntry === true\) <= 0/);
  assert.match(closer, /currentUser\(\)\?\.role !== 'owner'/);
  assert.match(closer, /o\.status = full \? 'completed' : 'act_signed'/);
  assert.match(closer, /o\.installationDoneAt = o\.installationDoneAt \|\| endAt/);
  assert.match(closer, /o\.paidAt = full \? paidAt : null/);
  assert.match(closer, /payments\.push\(/);
  assert.match(closer, /o\.projectEstimateSnapshot =/);
  assert.match(closer, /quickProjectImportedCompleted = true/);
  assert.doesNotMatch(closer, /autoNotifyClient|notifyStatusChange|autoDeductInventoryForOrder/);
});

test("quick entry records direct project expenses before historical closure", () => {
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  assert.match(source, /function projectQuickAddExpense\(oid, type = 'delivery'\)/);
  assert.match(source, /function projectQuickUpdateExpense\(oid, expenseId, field, value\)/);
  assert.match(source, /function projectQuickDeleteExpense\(oid, expenseId\)/);
  assert.match(source, /projectDirect: true/);
  assert.match(renderer, /Прямые расходы проекта/);
  assert.match(renderer, /\+ Добавить расход/);
  assert.match(renderer, /material_purchase/);
  assert.match(renderer, /subcontractor/);
  assert.match(renderer, /projectQuickUpdateExpense/);
});

test("quick project total remains the source while sqft changes", () => {
  const dateSource = source.match(/function projectQuickDateValue\(value\) \{[\s\S]*?\n\}/)?.[0] || "";
  const syncSource = source.match(/function projectEstimateSyncQuickLine\(line, changedField = ''\) \{[\s\S]*?\n\}/)?.[0] || "";
  const sync = new Function(`${dateSource}; ${syncSource}; return projectEstimateSyncQuickLine;`)() as (
    line: Record<string, unknown>,
    changedField?: string,
  ) => void;
  const importedLine: Record<string, unknown> = { qty: 200, price: 5000, unitPrice: 0 };
  sync(importedLine, "price");
  assert.equal(importedLine.unitPrice, 25);
  importedLine.qty = 250;
  sync(importedLine, "qty");
  assert.equal(importedLine.price, 5000);
  assert.equal(importedLine.unitPrice, 20);

  const existingUnitPriceLine: Record<string, unknown> = { qty: 100, price: 0, unitPrice: 12 };
  sync(existingUnitPriceLine);
  assert.equal(existingUnitPriceLine.price, 1200);
});

test("quick services keep legacy dates collapsed while normal scheduling sets the start date", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const completionIssues = source.match(/function projectQuickCompletionIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const updater = source.match(/function projectEstimateUpdateQuickLine\(oid, lineId, field, value\) \{[\s\S]*?\n\}/)?.[0] || "";
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  assert.match(source, /function projectQuickDateValue\(value\)/);
  assert.match(source, /function projectQuickDateRange\(o\)/);
  assert.doesNotMatch(readiness, /у каждой услуги нужны даты начала и окончания/);
  assert.doesNotMatch(readiness, /у каждой услуги нужен исполнитель/);
  assert.match(completionIssues, /укажите начало и конец проекта или дату работ у услуги/);
  assert.match(completionIssues, /projectQuickLineDates\(o, line\)/);
  assert.match(completionIssues, /окончание услуги не может быть раньше начала/);
  assert.match(updater, /\['startDate','endDate'\]\.includes\(field\)/);
  assert.match(updater, /Дата окончания услуги не может быть раньше даты начала/);
  assert.doesNotMatch(renderer, /data-label="Начало"/);
  assert.doesNotMatch(renderer, /data-label="Окончание"/);
  assert.match(renderer, /<label>Начало работ<\/label><input type="date"/);
  assert.match(renderer, /Только для переноса уже завершённого проекта из старой CRM/);
  assert.match(source, /line\.startDate = projectQuickDateValue\(datetimeLocalValue\(assignment\.installationAt\)/);
  assert.match(source, /quickRange\.endDate \|\| quickRange\.startDate/);
  assert.match(source, /Service period: \$\{servicePeriod\}/);
});

test("quick project lines use warehouse film and never accept manual material or labor cost", () => {
  const sync = source.match(/function projectEstimateSyncQuickLine\(line, changedField = ''\) \{[\s\S]*?\n\}/)?.[0] || "";
  const updater = source.match(/function projectEstimateUpdateQuickLine\(oid, lineId, field, value\) \{[\s\S]*?\n\}/)?.[0] || "";
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  assert.match(source, /function projectQuickLineCatalog\(serviceType, selectedCatalogId = '', offeringId = '', allowOutOfStock = false\)/);
  assert.match(source, /catalogCanBeSelected\(item, selectedCatalogId\)/);
  assert.match(source, /offering \? projectOfferingAllowsFilm\(offering, item, selectedCatalogId\) : serviceDirectionAllowsFilm\(category, item\)/);
  assert.match(source, /warehouseCatalogStockStats\(item\.id\)\.availableSqft > 0/);
  assert.match(renderer, /filmBrandPickerHtml/);
  assert.match(renderer, /Нет плёнки этой категории на складе/);
  assert.match(renderer, /Закупочная цена берётся из склада, оплата работ — из настроек зарплаты сотрудников/);
  assert.match(sync, /delete line\.unitCost/);
  assert.match(sync, /delete line\.cost/);
  assert.match(sync, /line\.unit = 'sqft'/);
  assert.doesNotMatch(updater, /unitCost/);
  assert.doesNotMatch(updater, /field === 'unit'/);
  assert.doesNotMatch(renderer, /Себестоимость \/ ед\./);
});

test("project estimate uses the canonical measurement basis", () => {
  const estimateStart = source.indexOf("function renderProjectEstimateWorkspace");
  const estimateEnd = source.indexOf("function openProjectEstimateWorkspace", estimateStart);
  const estimateRenderer = source.slice(estimateStart, estimateEnd);
  assert.doesNotMatch(estimateRenderer, /1\. Быстрый ввод проекта/);
  assert.doesNotMatch(estimateRenderer, /Плёнка со склада<\/th>/);
  assert.match(estimateRenderer, /Объём и расчёт/);
  assert.match(estimateRenderer, /Площадь каждой услуги считается по комнатам и окнам/);
  assert.match(estimateRenderer, /Добавить комнаты и окна/);
  assert.match(estimateRenderer, /Обязательная основа расчёта и КП/);
});

test("project add-on rows contain customer price only and labor comes from configured work rates", () => {
  const serviceUpdater = source.match(/function projectEstimateUpdateService\(oid, sid, field, value\) \{[\s\S]*?\n\}/)?.[0] || "";
  const estimateStart = source.indexOf("function renderProjectEstimateWorkspace");
  const estimateEnd = source.indexOf("function openProjectEstimateWorkspace", estimateStart);
  const estimateRenderer = source.slice(estimateStart, estimateEnd);
  assert.doesNotMatch(serviceUpdater, /field === 'cost'|['"]cost['"]/);
  assert.doesNotMatch(estimateRenderer, /projectEstimateUpdateService\([^\n]+,'cost'/);
  assert.match(source, /ratesByWorkType/);
  // Personal rates are gone (2026-10-24): every directory service pays its own rate.
  assert.doesNotMatch(source, /id="pc-work-\$\{type\}"/);
  assert.match(source, /Персональных ставок нет\./);
  assert.match(source, /function orderAdditionalWorkPayoutForUser\(o, user, installerCount = 1\)/);
  assert.match(source, /filmPayout \+ orderAdditionalWorkPayoutForUser/);
});

test("the Services reference owns installer pay while material stays in Warehouse", () => {
  const rendererStart = source.indexOf("function renderCanonicalServicePricing");
  const rendererEnd = source.indexOf("async function loadCanonicalInstallerOperations", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  assert.doesNotMatch(renderer, /cps-\$\{row\.service_type_id\}-material/);
  // Since 2026-10-24 the old calculator price list holds no installer rate: the
  // service directory is the only source, and the old list no longer rewrites it.
  assert.doesNotMatch(renderer, /cps-\$\{row\.service_type_id\}-installer/);
  assert.doesNotMatch(renderer, /cpa-\$\{row\.service_addon_id\}-cost/);
  assert.match(renderer, /return renderServiceOfferingsSection\(\);/);
  assert.match(source, /Оплата монтажнику, \$ \/ \$\{academyEsc\(per\)\}/);
  assert.doesNotMatch(source, /patch\.installation_cost_per_sqft = canonicalPricingValue/);
  assert.match(source, /if \(!syncLegacyInstallerServiceRate\.enabled\) return false;/);
});

test("each manager-entered window starts preliminary and can be explicitly verified", () => {
  assert.match(source, /measurementSource: 'CUSTOMER'/);
  assert.match(source, /function managerConfirmWindowMeasurement\(oid, rid, wid\)/);
  assert.match(source, /От клиента · подтвердить точные/);
  assert.match(source, /markWindowMeasurementVerified\(w\)/);
  assert.match(source, /markWindowMeasurementUnverified\(w\)[\s\S]*invalidateProjectEstimate/);
  assert.match(source, /measurementSource: 'SURVEYOR_VERIFIED'/);
});

test("project estimate becomes stacked labeled rows on a phone", () => {
  assert.match(source, /@media \(max-width: 840px\) \{[\s\S]*?\.project-estimate-table-wrap/);
  assert.match(source, /\.project-estimate-table-wrap \{[\s\S]*?overflow: visible !important/);
  assert.match(source, /\.project-estimate-table thead \{ display: none; \}/);
  assert.match(source, /\.project-estimate-table td::before \{[\s\S]*?content: attr\(data-label\)/);
  assert.match(source, /data-label="Помещение \/ окно"/);
  assert.match(source, /data-label="Цена клиенту"/);
  assert.match(source, /data-label="Комментарий"/);
  assert.match(source, /class="project-estimate-action"/);
  assert.match(source, /Удалить услугу/);
  assert.match(source, /Удалить расход/);
  assert.match(source, /\.project-estimate-footer > div:last-child \{[\s\S]*?grid-template-columns: 1fr/);
});

test("desktop project workspaces fit fields and refresh without rebuilding the whole CRM", () => {
  assert.match(source, /\.order-workspace-modal\.order-workspace-modal-wide[\s\S]*?max-width: 1520px/);
  assert.match(source, /@media \(min-width: 841px\)[\s\S]*?\.modal-content\.workspace-modal\.order-workspace-modal\.order-workspace-modal-wide[\s\S]*?max-width: 1520px/);
  assert.match(source, /project-estimate-table project-estimate-table--quick/);
  assert.match(source, /\.project-estimate-table--quick tr[\s\S]*?grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(source, /function refreshProjectWorkspaceBody\(oid, workspace, renderer, fallback\)/);
  assert.match(source, /body\.innerHTML = renderer\(o\)/);
  assert.match(source, /data-workspace="quick-project"/);
  assert.match(source, /data-workspace="project-estimate"/);
  assert.match(source, /save\(\); refreshQuickProjectEntry\(oid\)/);
  assert.match(source, /save\(\); refreshProjectEstimateWorkspace\(oid\)/);
});

test("proposal readiness does not require installation scheduling", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const completionIssues = source.match(/function projectQuickCompletionIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.doesNotMatch(readiness, /installerIds|startDate|endDate/);
  assert.match(completionIssues, /installerIds/);
  assert.match(completionIssues, /startDate/);
  assert.match(source, /Подтвердить расчёт и сформировать КП/);
});

test("proposal readiness reports exact missing commercial fields", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(readiness, /не выбран быстрый или подробный расчёт для всех услуг с размерами/);
  assert.match(readiness, /есть окна без размера/);
  assert.match(readiness, /не выбрана плёнка для всех окон/);
  assert.match(readiness, /сумма проекта равна нулю/);
  assert.doesNotMatch(readiness, /projectEstimateQuickLinesForBasis/);
});

test("fullscreen kanban fits all stages and cut sheets preserve readable scale", () => {
  assert.match(source, /\.kanban-fullscreen \.kanban-funnel[\s\S]*?grid-template-columns: repeat\(7, minmax\(220px, 1fr\)\)/);
  assert.match(source, /const minimumSegmentHeight = Math\.max\(1, run\.combos\.length\) \* 150/);
  assert.match(source, /Math\.min\(6000, Math\.max\(aspectHeight, minimumSegmentHeight\)\)/);
  assert.match(source, /нужны ширина и высота каждого стекла/);
  assert.doesNotMatch(source, /title: 'Лист раскроя'[\s\S]{0,220}disabled: !plan\.pieces/);
});

test("quick calculation lines belong to their service and enter the canonical proposal", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const revenue = source.match(/function orderExtraServicesRevenue\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const snapshot = source.match(/function premiumCanonicalSnapshot\(prop\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(source, /function projectEstimateQuickLinesForBasis\(o\)/);
  assert.match(source, /return projectActiveQuickLines\(o\)/);
  assert.doesNotMatch(readiness, /projectEstimateQuickLinesForBasis/);
  assert.match(readiness, /projectPendingSizedServices\(o\)\.length/);
  assert.match(revenue, /filter\(line => !line\.quickProjectLine \|\| projectQuickLineIsActive\(o, line\)\)/);
  assert.match(source, /const allowedQuickLines = new Set\(projectEstimateQuickLinesForBasis\(order\)\)/);
  assert.match(source, /line\.kind === 'quick' && !\(line\.sources \|\| \[\]\)\.some\(source => allowedQuickLines\.has\(source\)\)/);
  assert.match(source, /Все услуги входят в один итог проекта и одно КП/);
});

test("the canonical proposal is built from the same project service lines as the estimate", () => {
  const itemBuilder = source.match(/function projectProposalItemsFromEstimate\(order, prop, calc\) \{[\s\S]*?\n\}/)?.[0] || "";
  const snapshot = source.match(/function premiumCanonicalSnapshot\(prop\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(itemBuilder, /projectLines\(order\)\.forEach/);
  assert.match(itemBuilder, /measurement_snapshot: \{ windows: measurements \}/);
  assert.match(itemBuilder, /project_line_key: line\.key/);
  assert.match(itemBuilder, /line\.kind === 'included'/);
  assert.match(snapshot, /projectProposalItemsFromEstimate\(order, prop, calc\)/);
  assert.match(snapshot, /const billableItems = items\.filter/);
  assert.doesNotMatch(snapshot, /\(order\.measurements\?\.rooms \|\| \[\]\)\.forEach/);
});

test("proposal actions remain locked until the measured estimate is approved", () => {
  assert.match(source, /const proposalDisabled = !canManage \|\| !estimateApproved;/);
  assert.match(source, /title: 'Единое КП'[\s\S]*?disabled: !canManage \|\| !estimateApproved/);
  assert.match(source, /Показать, чего не хватает/);
  assert.match(source, /summary: workDocsOnly \? 'Без коммерческих сумм'[\s\S]*?'Откройте расчёт и проверьте итог'/);
  assert.doesNotMatch(source, /estimateApproved \? 'КП' : 'заблокировано'/);
  assert.doesNotMatch(
    source,
    /onclick="approveProjectEstimateAndOpenProposal\('\$\{o\.id\}'\)" \$\{issues\.length \? 'disabled' : ''\}/,
  );
});


test("historical quick import can retain a manual film but live proposals require catalog material", () => {
  const readiness = source.match(/function projectEstimateReadiness\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const updater = source.match(/function projectEstimateUpdateQuickLine\(oid, lineId, field, value\) \{[\s\S]*?\n\}/)?.[0] || "";
  const rendererStart = source.indexOf("function renderQuickProjectEntry");
  const rendererEnd = source.indexOf("function openQuickProjectEntry", rendererStart);
  const renderer = source.slice(rendererStart, rendererEnd);
  const completionIssues = source.match(/function projectQuickCompletionIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";

  assert.match(source, /function projectQuickManualFilmName\(line\)/);
  assert.match(readiness, /!windowCatalog\(win\)/);
  assert.match(updater, /field === 'manualFilmName'/);
  assert.match(updater, /line\.catalogId = ''/);
  assert.match(renderer, /Плёнки нет в списке/);
  assert.match(renderer, /Ручной ввод · не привязано к складу/);
  assert.match(renderer, /currentUser\(\)\?\.role === 'owner'[\s\S]*\+ Добавить плёнку на склад/);
  assert.match(completionIssues, /ручную плёнку нужно привязать к складу перед закрытием/);
  assert.match(source, /item_kind: line\.kind === 'quick' && materialNames\.length \? 'film' : 'service'/);
});

test("kanban cannot bypass the client-to-measurement-to-proposal-to-installation workflow", () => {
  const transition = source.match(/function orderWorkflowTransitionIssues\(o, newStatus\) \{[\s\S]*?\n\}/)?.[0] || "";
  const changeStatus = source.match(/function changeStatus\(orderId, newStatus, by, opts = \{\}\) \{[\s\S]*?\n\}/)?.[0] || "";
  const kanbanMove = source.match(/function kanbanMoveOrder\(orderId, targetStatus\) \{[\s\S]*?\n\}/)?.[0] || "";

  assert.match(transition, /newStatus === 'measurement_scheduled'/);
  assert.match(transition, /orderMeasurementCompletionIssues\(o\)/);
  assert.match(transition, /projectEstimateIsApproved\(o\)/);
  assert.match(transition, /publishedPremiumProposalForOrder\(o\.id\)/);
  assert.match(transition, /назначьте специалистов по установке/);
  assert.match(changeStatus, /ensureOrderWorkflowTransition\(o, newStatus/);
  assert.match(kanbanMove, /return changeStatus\(orderId, targetStatus/);
  assert.doesNotMatch(kanbanMove, /changeStatus\(orderId, targetStatus[^\n]+\n\s*return true/);
});

test("a manager can schedule from verified dimensions; on-site Solar facts warn while unsafe Smart facts block", () => {
  const readiness = source.match(/function orderMeasurementMissing\(o, \{ film = true, stage = false \} = \{\}\) \{[\s\S]*?\n\}/)?.[0] || "";
  const technical = source.match(/function orderTechnicalMeasurementIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const warnings = source.match(/function orderInstallationTechnicalWarnings\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const blockers = source.match(/function orderInstallationBlockingTechnicalIssues\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const completion = source.slice(source.indexOf("async function completeManagerMeasurement(oid, backdateDay)"), source.indexOf("function projectSyncServicesFromWindows"));
  const transitions = source.match(/function orderWorkflowTransitionIssues\(o, newStatus\) \{[\s\S]*?\n\}/)?.[0] || "";

  // Estimate/KP readiness: dimensions, quantity and warehouse film only.
  assert.match(readiness, /windowActualAreaSqft\(win\) <= 0/);
  assert.match(readiness, /!windowCatalog\(win\)/);
  assert.doesNotMatch(readiness, /managerSmartMeasurementIssues|managerSolarMeasurementIssues/);

  // The surveyor still owns every technical field, but Solar facts are warnings
  // in the work order while unsafe Smart topology remains a hard gate.
  assert.match(technical, /managerSolarMeasurementIssues\(o\)/);
  assert.match(technical, /managerSmartMeasurementIssues\(o\)/);
  assert.match(warnings, /managerSolarMeasurementIssues\(o\)/);
  assert.doesNotMatch(warnings, /managerSmartMeasurementIssues/);
  assert.match(blockers, /managerSmartMeasurementIssues\(o\)/);
  assert.doesNotMatch(blockers, /managerSolarMeasurementIssues/);
  assert.match(transitions, /newStatus === 'installation_scheduled'[\s\S]*orderInstallationBlockingTechnicalIssues\(o\)/);
  assert.doesNotMatch(transitions, /newStatus === 'installation_scheduled'[\s\S]*orderTechnicalMeasurementIssues\(o\)/);

  // The manager is told what the surveyor still has to confirm, without being blocked.
  assert.match(completion, /orderMeasurementCompletionIssues\(o\)/);
  assert.match(completion, /orderTechnicalMeasurementIssues\(o\)/);
  assert.match(completion, /До начала работ на объекте нужно уточнить/);

  // A refused installation schedule must not leave installers or dates on the order.
  const schedule = source.match(/function confirmScheduleInstallation\(oid\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.ok(schedule.indexOf("orderInstallationBlockingTechnicalIssues(o)") < schedule.indexOf("o.serviceSchedules = schedules"));
  assert.match(schedule, /o\.installerIds = previous\.installerIds/);
});

test("the work order exposes every unresolved Solar fact instead of silently hiding it", () => {
  const workOrder = source.match(/function renderWorkOrderHtml\(order, printMode = false\) \{[\s\S]*?\n\}/)?.[0] || "";
  const windows = source.match(/function renderWorkOrderWindows\(order, rows\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(workOrder, /orderInstallationTechnicalWarnings\(order\)/);
  assert.match(workOrder, /ОБЯЗАТЕЛЬНО УТОЧНИТЬ НА ОБЪЕКТЕ/);
  assert.match(windows, /Стекло:/);
  assert.match(windows, /Фасад:/);
  assert.match(windows, /Сторона монтажа:/);
  assert.match(windows, /Доступ:/);
  assert.match(windows, /НЕ УКАЗАНО/);
});

test("published proposals synchronize the order stage milestone", () => {
  const generator = source.match(/async function generatePremiumProposal\(orderId\) \{[\s\S]*?\n\}/)?.[0] || "";
  const sender = source.match(/async function premiumSendCanonicalProposal\(token, opts = \{\}\) \{[\s\S]*?\n\}/)?.[0] || "";
  // Publishing only makes the link (Owner's user test, 2026-10-23); sharing it marks the KP sent.
  const shared = source.match(/function premiumMarkProposalSent\(token, channel = ''\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.doesNotMatch(generator, /prop\.status = 'Sent'/);
  assert.match(generator, /prop\.publishedAt = new Date\(\)\.toISOString\(\)/);
  assert.match(shared, /order\.proposalSentAt = order\.proposalSentAt \|\| prop\.sentAt/);
  assert.match(sender, /order\.proposalSentAt = order\.proposalSentAt \|\| prop\.sentAt/);
});

test("solar measurement requires glass, facade, installation side and access complexity", () => {
  const readiness = source.match(/function managerSolarWindowGaps\(order, win\) \{[\s\S]*?\n\}/)?.[0] || "";
  const accessSync = source.match(/function managerSyncOrderComplexityFromWindows\(o\) \{[\s\S]*?\n\}/)?.[0] || "";

  assert.match(readiness, /укажите тип стекла/);
  assert.match(readiness, /укажите сторону фасада/);
  assert.match(readiness, /внутреннюю или наружную установку/);
  assert.match(readiness, /выберите доступ и высоту/);
  assert.match(source, /Маленькая лестница/);
  assert.match(source, /Большая лестница \/ выше 10 ft/);
  assert.match(source, /Леса \/ тура/);
  assert.match(source, /Подъёмник \/ scissor lift/);
  assert.match(accessSync, /o\.complexity = complexities/);
});

test("solar estimate exposes optimized film waste and warehouse consumption", () => {
  const estimateStart = source.indexOf("function renderProjectEstimateWorkspace");
  const estimateEnd = source.indexOf("function openProjectEstimateWorkspace", estimateStart);
  const estimate = source.slice(estimateStart, estimateEnd);
  assert.match(estimate, /Расход плёнки/);
  assert.match(estimate, /Отход раскроя/);
  assert.match(estimate, /filmPlan\.wastePct/);
  assert.match(estimate, /Плёнка с отходом раскроя/);
});

test("manager-approved payment after completion is explicit and auditable", () => {
  const production = source.match(/function projectProductionReadiness\(o, \{ requireReady = true \} = \{\}\) \{[\s\S]*?\n\}/)?.[0] || "";
  const calculator = source.match(/function premiumPaymentDue\(prop, calc\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(source, /function projectEstimateConfirmPostpay\(oid, confirmed\)/);
  assert.match(source, /paymentTermsConfirmedBy = confirmed \? state\.currentUserId/);
  assert.match(source, /function orderPaymentReadyForProduction\(o\)/);
  assert.match(source, /function projectProposalAccepted\(o\)[\s\S]{0,180}orderPaymentReadyForProduction\(o\)/);
  assert.match(production, /projectProposalAccepted\(o\)/);
  assert.match(calculator, /mode === 'after_completion'/);
  assert.match(source, /Pay After Completion/);
});

test("proposal includes technical solar facts and written change-order acceptance", () => {
  assert.match(source, /Façade:/);
  assert.match(source, /Access:/);
  assert.match(source, /Cutting waste/);
  assert.match(source, /PREMIUM_AGREEMENT_ITEMS/);
  assert.match(source, /change to price, material or scope must be documented and approved in writing/);
  assert.match(source, /PREMIUM_AGREEMENT_ITEMS\.every/);
});

test("residential premium proposal applies the California home-improvement deposit cap", () => {
  const proposal = source.match(/function premiumProposalCalc\(prop\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(proposal, /result\.deposit50 = premiumDepositFor\(order, result\.total\)/);
  // Round 10: the rule lives in premiumDepositFor (orderExpectedDeposit applies it to the approved amount).
  const calculator = (source.match(/function premiumDepositFor\(order, total\) \{[\s\S]*?\n\}/)?.[0] || "").replace(/\btotal\b/g, "result.total");
  assert.match(calculator, /orderSiteType\(order\) === 'RESIDENTIAL'/);
  assert.match(calculator, /Math\.min\(result\.total \* 0\.10, 1000\)/);
  // Company rule (2026-10-24): the same 10% / $1 000 from settings for every project.
  assert.match(calculator, /companyDepositFor\(result\.total\)/);
  assert.match(source, /Legal Deposit \(max 10% \/ \$1,000\)/);
});


test("accepted proposal can proceed to production and scheduling without deposit as a hard gate", () => {
  const paymentGate = source.match(/function orderPaymentReadyForProduction\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  const production = source.match(/function projectProductionReadiness\(o, \{ requireReady = true \} = \{\}\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(paymentGate, /proposalAcceptedAt|proposal_accepted/);
  assert.doesNotMatch(paymentGate, /depositReceived/);
  assert.doesNotMatch(production, /аванс ещё не получен/);
  assert.match(source, /после принятия КП; оплата контролируется отдельно/);
});

test("project card stores operational site access and parking details and work order exposes them", () => {
  assert.match(source, /function projectSiteInfo\(o, c = null\)/);
  assert.match(source, /function updateProjectSiteInfo\(oid, field, value\)/);
  assert.match(source, /'gateCode','parkingAvailable','customerParking','parkingInstructions','accessRestrictions','loadingInstructions','contactName','contactPhone','notes'/);
  assert.match(source, /title: 'Объект'/);
  assert.match(source, /Код ворот \/ доступа/);
  assert.match(source, /Парковка \/ где встать/);
  assert.match(source, /Охрана \/ HOA \/ разрешения/);
  assert.match(source, /Лифт \/ loading \/ service entrance/);
  assert.match(source, /projectSiteSummary\(order, client\)/);
});

test("owner service directory exposes manager min and max price corridor", () => {
  assert.match(source, /minPricePerUnit/);
  assert.match(source, /maxPricePerUnit/);
  assert.match(source, /Минимальная цена менеджера/);
  assert.match(source, /Максимальная цена менеджера/);
  assert.match(source, /Цена для клиента/);
  assert.match(source, /Сохранить цены и затраты/);
});
