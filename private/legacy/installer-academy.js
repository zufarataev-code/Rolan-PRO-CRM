function installerAcademyDefaults() {
  return {
    modules: [
      {
        id: 'prep',
        title: 'Подготовка к выезду',
        summary: 'Что взять, осмотр окон, фото «до», защита пола и мебели.',
        archived: false,
        steps: [
          { id: 'prep-1', title: 'Соберите то, что нужно на объекте', text: 'Возьмите инструмент и расходники из списка «Что взять» в карточке дня. Если чего-то нет, сообщите менеджеру до выезда.', illustration: 'tools', image: '/academy/installer/prep-1.webp' },
          { id: 'prep-2', title: 'Осмотрите окна', text: 'До работы посмотрите стекло, раму и доступ. Трещину, скол или мокрое уплотнение сфотографируйте и напишите менеджеру.', illustration: 'inspect', image: '/academy/installer/prep-2.webp' },
          { id: 'prep-3', title: 'Снимите фото «до»', text: 'Сфотографируйте каждую комнату до начала работ. Эти кадры остаются в карточке объекта.', illustration: 'photo', image: '/academy/installer/prep-3.webp' },
          { id: 'prep-4', title: 'Закройте пол и мебель', text: 'Постелите защиту там, где будете стоять и резать. Мокрый раствор не должен попасть на пол и мебель.', illustration: 'protect', image: '/academy/installer/prep-4.webp' },
        ],
        checklist: ['Инструмент и расходники на месте', 'Окна осмотрены, замечания переданы менеджеру', 'Фото «до» сняты по комнатам', 'Пол и мебель закрыты'],
        quiz: [
          { q: 'Что сделать, если на стекле трещина до начала монтажа?', options: ['Сфотографировать и сообщить менеджеру', 'Заклеить плёнкой и не говорить', 'Отказаться от всего объекта без записи'], correct: 0, explain: 'Повреждение до работы нужно зафиксировать, иначе его припишут монтажу.' },
          { q: 'Когда снимают фото «до»?', options: ['До начала работ, по комнатам', 'Только после сдачи', 'Только если клиент попросит'], correct: 0, explain: 'Фото «до» показывает состояние объекта до монтажа.' },
          { q: 'Зачем закрывать пол и мебель?', options: ['Чтобы раствор и обрезки не испачкали помещение', 'Чтобы плёнка лучше приклеилась', 'Это нужно только для smart-плёнки'], correct: 0, explain: 'Защита помещения — часть подготовки, не отдельная услуга.' },
        ],
      },
      {
        id: 'wash',
        title: 'Мойка и подготовка стекла',
        summary: 'Раствор, скребок, углы и уплотнители.',
        archived: false,
        steps: [
          { id: 'wash-1', title: 'Нанесите раствор', text: 'Смочите стекло монтажным раствором так, чтобы грязь отошла от поверхности. Сухое стекло не готовят.', illustration: 'wash', image: '/academy/installer/wash-1.webp' },
          { id: 'wash-2', title: 'Пройдите скребком', text: 'Скребком снимите налёт. Лезвие держите плашмя и ведите без рывков. Если лезвие цепляет, остановитесь и проверьте стекло.', illustration: 'scrape', image: '/academy/installer/wash-2.webp' },
          { id: 'wash-3', title: 'Вымойте углы и края', text: 'Грязь чаще остаётся в углах и у рамы. Пройдите край отдельно, иначе соринка останется под плёнкой.', illustration: 'corners', image: '/academy/installer/wash-3.webp' },
          { id: 'wash-4', title: 'Протрите уплотнители', text: 'Уплотнитель и штапик тоже должны быть чистыми: оттуда грязь смывается на уже вымытое стекло.', illustration: 'gasket', image: '/academy/installer/wash-4.webp' },
        ],
        checklist: ['Стекло вымыто раствором', 'Скребок прошёл без царапин', 'Углы и края чистые', 'Уплотнители протёрты'],
        quiz: [
          { q: 'Почему углы моют отдельно?', options: ['Там остаётся грязь, которая потом видна под плёнкой', 'Так стекло становится толще', 'Это нужно только на улице'], correct: 0, explain: 'Соринка у края после монтажа уже не убрать.' },
          { q: 'Что делать, если скребок цепляет стекло?', options: ['Остановиться и проверить поверхность', 'Нажать сильнее', 'Сразу клеить плёнку'], correct: 0, explain: 'Царапина от скребка остаётся на стекле.' },
          { q: 'Можно ли клеить плёнку на сухое немытое стекло?', options: ['Нет, стекло сначала готовят', 'Да, если плёнка тёмная', 'Да, если это защитная плёнка'], correct: 0, explain: 'Грязь под плёнкой не уходит после монтажа.' },
        ],
      },
      {
        id: 'cut',
        title: 'Замер и раскрой',
        summary: 'Зазор от рамы, направление рулона и экономия плёнки.',
        archived: false,
        steps: [
          { id: 'cut-1', title: 'Сверьте размер с карточкой', text: 'Перед раскроем сверьте окно с замером в заказе. Если размер не сходится, не режьте рулон и напишите менеджеру.', illustration: 'measure', image: '/academy/installer/cut-1.webp' },
          { id: 'cut-2', title: 'Оставьте зазор от рамы', text: 'Плёнку кроят меньше стекла, чтобы край не заходил на раму и уплотнитель. Точный зазор для этой плёнки задаёт владелец. TODO: владелец подтверждает зазор для каждой плёнки.', illustration: 'gap', image: '/academy/installer/cut-2.webp' },
          { id: 'cut-3', title: 'Смотрите направление рулона', text: 'У части плёнок есть направление. Режьте так, как указано на рулоне и в карточке услуги. Если маркировки нет, уточните у менеджера.', illustration: 'roll', image: '/academy/installer/cut-3.webp' },
          { id: 'cut-4', title: 'Кроите без лишнего остатка', text: 'Раскладывайте куски по ширине рулона так, чтобы не резать целое полотно ради узкой полосы. Обрезок подписывайте, если его ещё можно использовать.', illustration: 'nest', image: '/academy/installer/cut-4.webp' },
        ],
        checklist: ['Размер сверен с заказом', 'Зазор от рамы оставлен по правилу владельца', 'Направление рулона соблюдено', 'Раскрой не съел лишний материал'],
        quiz: [
          { q: 'Что сделать, если окно не совпало с замером?', options: ['Не резать рулон и сообщить менеджеру', 'Отрезать на глаз', 'Поставить плёнку с другого объекта'], correct: 0, explain: 'Неверный раскрой портит рулон.' },
          { q: 'Зачем оставляют зазор от рамы?', options: ['Чтобы край плёнки не заходил на раму и уплотнитель', 'Чтобы плёнка была темнее', 'Зазор нужен только для продажи'], correct: 0, explain: 'Край должен лечь на стекло, не на раму.' },
          { q: 'Откуда берут направление рулона?', options: ['С маркировки рулона и карточки услуги', 'Всегда режут поперёк', 'Направление не важно'], correct: 0, explain: 'Если маркировки нет, это уточняют, а не угадывают.' },
        ],
      },
      {
        id: 'safety',
        title: 'Защитная плёнка',
        summary: 'Монтаж и выгонка защитной плёнки.',
        archived: false,
        steps: [
          { id: 'safety-1', title: 'Проверьте, что это та плёнка', text: 'Сверьте рулон с услугой в заказе. Защитную плёнку не меняйте на другую без менеджера.', illustration: 'roll', image: '/academy/installer/safety-1.webp' },
          { id: 'safety-2', title: 'Посадите плёнку на мокрое стекло', text: 'Снимите лайнер и положите плёнку на стекло с раствором. Сдвиньте её в нужное положение, пока раствор позволяет.', illustration: 'place', image: '/academy/installer/safety-2.webp' },
          { id: 'safety-3', title: 'Выгоните раствор', text: 'Выгонкой ведите от центра к краям, с нажимом, без сухих полос. У края не рвите плёнку.', illustration: 'squeegee', image: '/academy/installer/safety-3.webp' },
          { id: 'safety-4', title: 'Проверьте край', text: 'Край должен лежать ровно, без захода на раму. Под плёнкой не должно остаться крупных карманов раствора.', illustration: 'edge', image: '/academy/installer/safety-4.webp' },
        ],
        checklist: ['Рулон совпал с услугой', 'Плёнка села на мокрое стекло', 'Раствор выгнан от центра к краям', 'Край ровный, без захода на раму'],
        quiz: [
          { q: 'Откуда начинают выгонку?', options: ['От центра к краям', 'От угла по кругу без раствора', 'Только сверху вниз на сухую'], correct: 0, explain: 'Так раствор и воздух уходят к краю.' },
          { q: 'Можно ли самому заменить защитную плёнку на другую?', options: ['Нет, замену согласует менеджер', 'Да, если рулон похож', 'Да, если клиент не смотрит'], correct: 0, explain: 'На объекте ставят плёнку из заказа.' },
          { q: 'Что проверить у края?', options: ['Край лежит на стекле и не заходит на раму', 'Край заходит на стену', 'Край можно не смотреть'], correct: 0, explain: 'Край на раме потом отходит.' },
        ],
      },
      {
        id: 'solar',
        title: 'Солнцезащитная плёнка',
        summary: 'Монтаж и риск термостресса на стеклопакетах.',
        archived: false,
        steps: [
          { id: 'solar-1', title: 'Сверьте плёнку и стекло', text: 'Ставьте только ту солнцезащитную плёнку, которая указана в заказе. Если стеклопакет или покрытие выглядят иначе, чем в карточке, остановитесь и напишите менеджеру.', illustration: 'inspect', image: '/academy/installer/solar-1.webp' },
          { id: 'solar-2', title: 'Помните про термостресс', text: 'На стеклопакете тёмная или не та плёнка может перегреть стекло. Не выбирайте плёнку сами. TODO: владелец подтверждает, какие стёкла и плёнки нельзя сочетать.', illustration: 'heat', image: '/academy/installer/solar-2.webp' },
          { id: 'solar-3', title: 'Смонтируйте и выгоните', text: 'Посадка и выгонка те же: мокрое стекло, центр, затем края. Следите, чтобы не осталось складок.', illustration: 'squeegee', image: '/academy/installer/solar-3.webp' },
          { id: 'solar-4', title: 'Осмотрите на просвет', text: 'После выгонки посмотрите стекло на просвет: полосы, складки и соринки видны сразу.', illustration: 'inspect', image: '/academy/installer/solar-4.webp' },
        ],
        checklist: ['Плёнка совпала с заказом', 'Сомнение по стеклу передано менеджеру', 'Выгонка без складок', 'Стекло осмотрено на просвет'],
        quiz: [
          { q: 'Что делать, если стеклопакет не похож на описание в заказе?', options: ['Остановиться и написать менеджеру', 'Поставить любую тёмную плёнку', 'Снять стеклопакет самому'], correct: 0, explain: 'Неверная плёнка на стеклопакете даёт риск для стекла.' },
          { q: 'Кто выбирает солнцезащитную плёнку?', options: ['Офис, в заказе', 'Монтажник на месте', 'Клиент уже после монтажа'], correct: 0, explain: 'Монтажник ставит согласованную плёнку.' },
          { q: 'Зачем смотреть стекло на просвет?', options: ['Чтобы увидеть складки, полосы и соринки', 'Чтобы измерить толщину стены', 'Это нужно только менеджеру'], correct: 0, explain: 'Дефект проще исправить до сдачи.' },
        ],
      },
      {
        id: 'smart',
        title: 'Smart-плёнка',
        summary: 'Монтаж плёнки, край, шина. Подключение делает электрик.',
        archived: false,
        steps: [
          { id: 'smart-1', title: 'Монтажник ставит только плёнку', text: 'На smart-объекте монтажник готовит стекло и ставит плёнку. Подключение питания, шины к сети и проверку электрики делает электрик. TODO: владелец подтверждает сухой или клеевой способ для текущей плёнки Mitsubishi.', illustration: 'smart', image: '/academy/installer/smart-1.webp' },
          { id: 'smart-2', title: 'Соберите край и шину', text: 'Край плёнки и шина должны лечь так, как указано в карточке объекта. Шлейф не перегибайте и не режьте. Если шины нет на объекте, остановитесь.', illustration: 'busbar', image: '/academy/installer/smart-2.webp' },
          { id: 'smart-3', title: 'Не подключайте питание сами', text: 'Не подавайте напряжение и не собирайте блок питания. После монтажа электрика плёнку включают и выключают вместе с ним или по его готовности.', illustration: 'power', image: '/academy/installer/smart-3.webp' },
          { id: 'smart-4', title: 'Проверьте включение', text: 'Когда электрик закончил, проверьте, что плёнка включается и выключается. Если участок не меняет состояние, не разбирайте электрику — сообщите менеджеру.', illustration: 'switch', image: '/academy/installer/smart-4.webp' },
        ],
        checklist: ['Стекло подготовлено и плёнка посажена', 'Край и шина на месте, шлейф не повреждён', 'Питание монтажник не подключал', 'Включение и выключение проверены после электрика'],
        quiz: [
          { q: 'Кто подключает smart-плёнку к питанию?', options: ['Электрик', 'Монтажник плёнки', 'Клиент'], correct: 0, explain: 'Монтажник отвечает за плёнку, электрик — за подключение.' },
          { q: 'Что делать, если шины нет на объекте?', options: ['Остановиться и сообщить менеджеру', 'Скрутить провода самому', 'Заклеить край скотчем и уехать'], correct: 0, explain: 'Без шины плёнку нельзя считать готовой.' },
          { q: 'Когда проверяют включение?', options: ['После того как электрик закончил подключение', 'До монтажа, на сухом стекле', 'Только через неделю'], correct: 0, explain: 'Проверка имеет смысл после подключения.' },
        ],
      },
      {
        id: 'finish',
        title: 'Финиш',
        summary: 'Пузыри, соринки, края, силикон и уборка.',
        archived: false,
        steps: [
          { id: 'finish-1', title: 'Найдите пузыри и соринки', text: 'Осмотрите каждое стекло. Мелкий пузырь от раствора может уйти при высыхании. Соринку и складку нужно показать менеджеру, если сами убрать нельзя.', illustration: 'inspect', image: '/academy/installer/finish-1.webp' },
          { id: 'finish-2', title: 'Проверьте края', text: 'Край не должен отходить и заходить на раму. Подрезанный край не оставляйте рваным.', illustration: 'edge', image: '/academy/installer/finish-2.webp' },
          { id: 'finish-3', title: 'Силикон — только если он ваш', text: 'Силикон делайте только если эта работа назначена вам, а не подрядчику. TODO: владелец подтверждает, где силикон входит в работу монтажника.', illustration: 'silicone', image: '/academy/installer/finish-3.webp' },
          { id: 'finish-4', title: 'Уберите объект', text: 'Снимите защиту пола, соберите обрезки и вытрите раствор. Инструмент не оставляйте у клиента.', illustration: 'clean', image: '/academy/installer/finish-4.webp' },
        ],
        checklist: ['Пузыри и соринки осмотрены', 'Края лежат ровно', 'Силикон сделан только если он назначен вам', 'Объект убран, инструмент собран'],
        quiz: [
          { q: 'Кто делает силикон, если в заказе он назначен подрядчику?', options: ['Подрядчик, не монтажник', 'Любой, кто уже на объекте', 'Клиент'], correct: 0, explain: 'Чужая работа не переходит монтажнику сама.' },
          { q: 'Что делать с рваным краем?', options: ['Поправить край до сдачи', 'Закрыть шторой', 'Не смотреть край'], correct: 0, explain: 'Край виден клиенту при сдаче.' },
          { q: 'Что увозят с объекта?', options: ['Обрезки, защиту и инструмент', 'Только пустой рулон', 'Ничего, уборка не нужна'], correct: 0, explain: 'После монтажа помещение оставляют чистым.' },
        ],
      },
      {
        id: 'handover',
        title: 'Фото «после» и сдача',
        summary: 'Фото по комнатам, окна, акт и «Закончить».',
        archived: false,
        steps: [
          { id: 'handover-1', title: 'Снимите фото «после» по комнатам', text: 'После работы сфотографируйте каждую комнату. Если в настройках владельца фото «после» обязательны, без них объект не закрывают.', illustration: 'photo', image: '/academy/installer/handover-1.webp' },
          { id: 'handover-2', title: 'Отметьте окна', text: 'В карточке объекта отметьте сделанные окна. Комнату можно отметить целиком, если все её окна готовы.', illustration: 'check' },
          { id: 'handover-3', title: 'Подпишите акт', text: 'Акт закрывает объект. Не отмечайте сдачу, пока окна и фото не готовы.', illustration: 'act', image: '/academy/installer/handover-3.webp' },
          { id: 'handover-4', title: 'Нажмите «Закончить»', text: 'Когда объект сдан, завершите его в CRM. «Завершить смену» нажимают только когда объектов дня больше нет.', illustration: 'done' },
        ],
        checklist: ['Фото «после» сняты по комнатам', 'Сделанные окна отмечены', 'Акт подписан', 'Объект завершён в CRM'],
        quiz: [
          { q: 'Где отмечают сделанные окна?', options: ['В карточке объекта в CRM', 'Только в блокноте', 'В сообщении клиенту'], correct: 0, explain: 'Отметка окон нужна для сдачи объекта.' },
          { q: 'Когда нажимают «Закончить»?', options: ['Когда этот объект сдан', 'В начале дня', 'Вместо фото'], correct: 0, explain: '«Закончить» закрывает объект, не всю смену.' },
          { q: 'Зачем фото «после» по комнатам?', options: ['Чтобы было видно результат каждой комнаты', 'Чтобы заменить замер', 'Они нужны только для рекламы'], correct: 0, explain: 'Сдача опирается на фото после работы.' },
        ],
      },
      {
        id: 'mistakes',
        title: 'Частые ошибки и безопасность',
        summary: 'Как не испортить монтаж. Лестница, нож и электрика.',
        archived: false,
        steps: [
          { id: 'mistakes-1', title: 'Не пропускайте мойку края', text: 'Грязный край и сухая посадка дают соринки и отслоение. Если сомневаетесь, вымойте стекло ещё раз.', illustration: 'corners', image: '/academy/installer/mistakes-1.webp' },
          { id: 'mistakes-2', title: 'Нож ведите от себя и от стекла рядом', text: 'Лезвие убирайте сразу после реза. Не ловите падающий нож. Обрезки складывайте отдельно.', illustration: 'knife', image: '/academy/installer/mistakes-2.webp' },
          { id: 'mistakes-3', title: 'Лестницу ставьте устойчиво', text: 'Не вставайте на верхнюю ступень и не тянитесь в сторону. Если до окна не достать безопасно, остановитесь и скажите менеджеру.', illustration: 'ladder', image: '/academy/installer/mistakes-3.webp' },
          { id: 'mistakes-4', title: 'Электрику не трогайте', text: 'Провода, блоки питания и щиток — работа электрика. Мокрый раствор не лейте на открытую электрику. TODO для владельца: подтвердить правило работы рядом с розетками.', illustration: 'power', image: '/academy/installer/mistakes-4.webp' },
        ],
        checklist: ['Край вымыт повторно, если была грязь', 'Нож закрыт после реза', 'Лестница стоит устойчиво', 'Электрику монтажник не подключал'],
        quiz: [
          { q: 'Что сделать, если до окна нельзя достать безопасно?', options: ['Остановиться и сообщить менеджеру', 'Встать на верхнюю ступень', 'Попросить клиента подержать лестницу и тянуться'], correct: 0, explain: 'Небезопасный доступ не продолжают.' },
          { q: 'Куда убирают лезвие после реза?', options: ['Сразу в безопасное положение', 'Оставляют открытым на подоконнике', 'Кладут в карман открытым'], correct: 0, explain: 'Открытое лезвие — частая травма.' },
          { q: 'Кто работает с питанием smart-плёнки?', options: ['Электрик', 'Монтажник, если плёнка уже висит', 'Любой, у кого мокрые руки'], correct: 0, explain: 'Мокрый монтаж и электрика не смешиваются.' },
        ],
      },
    ],
  };
}

function installerAcademyCourse() {
  if (!db.settings.installerAcademy || !Array.isArray(db.settings.installerAcademy.modules)) {
    db.settings.installerAcademy = installerAcademyDefaults();
  }
  return db.settings.installerAcademy;
}

function installerAcademyModules() {
  return installerAcademyCourse().modules.filter(module => module && !module.archived);
}

function installerAcademyProgress() {
  const user = currentUser();
  if (!user) return {};
  if (!user.installerAcademyProgress || typeof user.installerAcademyProgress !== 'object') user.installerAcademyProgress = {};
  return user.installerAcademyProgress;
}

function installerAcademyModuleState(moduleId) {
  const progress = installerAcademyProgress();
  if (!progress[moduleId]) progress[moduleId] = { checks: {}, quiz: {}, step: 0 };
  return progress[moduleId];
}

function installerAcademyArt(kind) {
  const ink = '#E7FFF4';
  const mint = '#8FD0B4';
  const deep = '#0d3a32';
  const drawings = {
    tools: '<rect x="18" y="28" width="54" height="36" rx="6" fill="' + deep + '" stroke="' + mint + '"/><path d="M30 28v-8h30v8" stroke="' + mint + '" fill="none"/><rect x="86" y="34" width="10" height="40" rx="2" fill="' + mint + '"/><path d="M108 30l16 40" stroke="' + ink + '" stroke-width="4"/>',
    inspect: '<rect x="28" y="16" width="70" height="58" rx="4" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M40 30h46M40 44h30" stroke="' + ink + '"/><circle cx="96" cy="62" r="12" fill="none" stroke="' + mint + '" stroke-width="3"/>',
    photo: '<rect x="30" y="24" width="68" height="46" rx="6" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><circle cx="64" cy="47" r="12" fill="none" stroke="' + ink + '" stroke-width="3"/><rect x="78" y="18" width="16" height="8" rx="2" fill="' + mint + '"/>',
    protect: '<path d="M16 62h96" stroke="' + mint + '" stroke-width="6"/><rect x="34" y="22" width="60" height="36" fill="' + deep + '" stroke="' + mint + '"/><path d="M20 62l12-16h64l12 16" fill="none" stroke="' + ink + '"/>',
    wash: '<rect x="30" y="14" width="68" height="62" rx="4" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M42 28c10 8 10 16 0 24M64 26c10 8 10 18 0 26M84 30c8 7 8 14 0 22" stroke="' + ink + '" fill="none"/>',
    scrape: '<rect x="24" y="16" width="80" height="56" rx="4" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M36 58l52-28" stroke="' + ink + '" stroke-width="5"/><rect x="78" y="22" width="18" height="8" fill="' + mint + '"/>',
    corners: '<rect x="26" y="16" width="76" height="58" rx="3" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M26 30h16M26 16v16M86 16v16M86 30h16M26 60v14M40 74H26M102 60v14M88 74h14" stroke="' + ink + '" stroke-width="3"/>',
    gasket: '<rect x="34" y="14" width="60" height="62" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><rect x="26" y="14" width="8" height="62" fill="' + mint + '"/><rect x="94" y="14" width="8" height="62" fill="' + mint + '"/>',
    measure: '<rect x="22" y="18" width="84" height="54" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M22 78h84" stroke="' + ink + '"/><path d="M30 74v8M50 74v8M70 74v8M90 74v8" stroke="' + mint + '"/>',
    gap: '<rect x="18" y="14" width="92" height="62" fill="none" stroke="' + mint + '" stroke-width="4"/><rect x="30" y="26" width="68" height="38" fill="' + deep + '" stroke="' + ink + '"/>',
    roll: '<ellipse cx="40" cy="44" rx="16" ry="22" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M40 22h52v44H40" fill="' + deep + '" stroke="' + mint + '"/><path d="M56 36h28" stroke="' + ink + '"/>',
    nest: '<rect x="16" y="20" width="96" height="50" fill="' + deep + '" stroke="' + mint + '"/><rect x="22" y="26" width="40" height="38" fill="none" stroke="' + ink + '"/><rect x="66" y="26" width="18" height="38" fill="none" stroke="' + mint + '"/>',
    place: '<rect x="24" y="16" width="80" height="58" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><rect x="34" y="26" width="60" height="38" fill="none" stroke="' + ink + '" stroke-dasharray="4 3"/>',
    squeegee: '<rect x="20" y="16" width="88" height="58" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M36 30h40v10H36z" fill="' + mint + '"/><path d="M56 40v24" stroke="' + ink + '" stroke-width="4"/>',
    edge: '<rect x="22" y="16" width="84" height="58" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M30 62h68" stroke="' + ink + '" stroke-width="4"/>',
    heat: '<rect x="28" y="16" width="72" height="58" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M48 58c0-12 8-12 8-22M64 58c0-12 8-12 8-22M80 58c0-12 8-12 8-22" stroke="' + ink + '" fill="none"/>',
    smart: '<rect x="24" y="16" width="80" height="58" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M36 45h56" stroke="' + ink + '" stroke-width="3"/><circle cx="64" cy="45" r="6" fill="' + mint + '"/>',
    busbar: '<rect x="22" y="18" width="84" height="54" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><rect x="22" y="18" width="84" height="10" fill="' + mint + '"/><path d="M96 28v28" stroke="' + ink + '" stroke-width="3"/>',
    power: '<rect x="46" y="18" width="36" height="52" rx="4" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M64 30v16M56 54h16" stroke="' + ink + '" stroke-width="3"/><path d="M28 70h72" stroke="' + mint + '"/>',
    switch: '<rect x="40" y="16" width="48" height="58" rx="8" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><circle cx="64" cy="36" r="8" fill="' + mint + '"/><path d="M52 58h24" stroke="' + ink + '" stroke-width="3"/>',
    silicone: '<path d="M30 64c16-28 52-28 68 0" fill="none" stroke="' + mint + '" stroke-width="6"/><rect x="54" y="18" width="20" height="28" rx="3" fill="' + deep + '" stroke="' + ink + '"/>',
    clean: '<path d="M28 58h72l-8 16H36z" fill="' + deep + '" stroke="' + mint + '"/><path d="M40 58l8-28h32l8 28" fill="none" stroke="' + ink + '"/>',
    check: '<rect x="28" y="16" width="72" height="58" rx="6" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M44 46l12 12 28-28" fill="none" stroke="' + ink + '" stroke-width="5"/>',
    act: '<rect x="34" y="12" width="60" height="68" rx="4" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M46 30h36M46 42h36M46 54h22" stroke="' + ink + '"/><path d="M70 66c8 0 12-6 16-2" stroke="' + mint + '" fill="none"/>',
    done: '<circle cx="64" cy="44" r="26" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M50 44l10 10 20-22" fill="none" stroke="' + ink + '" stroke-width="5"/>',
    knife: '<path d="M28 60l48-36 10 8-46 38z" fill="' + deep + '" stroke="' + mint + '" stroke-width="3"/><path d="M78 28l16-8" stroke="' + ink + '" stroke-width="4"/>',
    ladder: '<path d="M40 16v60M88 16v60M40 28h48M40 44h48M40 60h48" stroke="' + mint + '" stroke-width="4"/><path d="M52 70h24" stroke="' + ink + '"/>',
  };
  const body = drawings[kind] || drawings.inspect;
  return '<svg class="installer-academy-art" viewBox="0 0 128 90" role="img" aria-hidden="true">' + body + '</svg>';
}

function installerAcademyGena() {
  return '<svg class="installer-academy-gena" viewBox="0 0 72 72" role="img" aria-label="Гена, помощник монтажа"><ellipse cx="36" cy="42" rx="20" ry="16" fill="#1f8a62"/><circle cx="48" cy="30" r="12" fill="#2eae78"/><circle cx="52" cy="28" r="2.4" fill="#04241c"/><path d="M20 40c-8 2-12 10-8 14" fill="none" stroke="#1f8a62" stroke-width="5"/><path d="M30 18h28l-4 8H34z" fill="#0d3a32" stroke="#8FD0B4"/><path d="M34 18c4-8 16-8 20 0" fill="#8FD0B4"/></svg>';
}

function renderInstallerAcademy() {
  const moduleId = state.installerAcademyModule || '';
  const module = installerAcademyModules().find(item => item.id === moduleId);
  if (module) return renderInstallerAcademyModule(module);
  const progress = installerAcademyProgress();
  return `<section class="installer-academy">
    <header class="installer-academy-hero">
      ${installerAcademyGena()}
      <div><h2>Курс монтажа</h2><p>Только работа на объекте: подготовка, монтаж, сдача. Продажи здесь нет.</p></div>
    </header>
    <div class="installer-academy-list">
      ${installerAcademyModules().map((item, index) => {
        const row = progress[item.id] || {};
        const done = row.quiz && row.quiz.done;
        return `<button type="button" class="installer-academy-card" onclick="installerAcademyOpen('${academyEsc(item.id)}')">
          <span class="installer-academy-index">${index + 1}</span>
          <span><b>${academyEsc(item.title)}</b><small>${academyEsc(item.summary || '')}</small></span>
          <span class="installer-academy-state">${done ? 'Пройден' : 'Открыть'}</span>
        </button>`;
      }).join('')}
    </div>
  </section>`;
}

function renderInstallerAcademyModule(module) {
  const row = installerAcademyModuleState(module.id);
  const steps = Array.isArray(module.steps) ? module.steps : [];
  const phase = state.installerAcademyPhase || 'step';
  const stepIndex = Math.min(Math.max(0, Number(row.step) || 0), Math.max(0, steps.length - 1));
  const step = steps[stepIndex] || { title: '', text: '', illustration: 'inspect' };
  const image = step.image
    ? `<img class="installer-academy-photo" src="${academyEsc(step.image)}" alt="">`
    : installerAcademyArt(step.illustration || 'inspect');
  let body = '';
  if (phase === 'checklist') {
    body = `<div class="installer-academy-panel"><h3>Чеклист</h3>${(module.checklist || []).map((item, index) => `<label class="installer-academy-check"><input type="checkbox" ${row.checks && row.checks[index] ? 'checked' : ''} onchange="installerAcademyToggleCheck('${academyEsc(module.id)}', ${index}, this.checked)"> ${academyEsc(item)}</label>`).join('')}<button type="button" class="btn-primary" onclick="installerAcademySetPhase('quiz')">К вопросам</button></div>`;
  } else if (phase === 'quiz') {
    const quiz = Array.isArray(module.quiz) ? module.quiz.slice(0, 3) : [];
    const answers = (row.quiz && row.quiz.answers) || {};
    body = `<div class="installer-academy-panel"><h3>Проверка</h3>${quiz.map((item, index) => `<fieldset class="installer-academy-quiz"><legend>${index + 1}. ${academyEsc(item.q)}</legend>${(item.options || []).map((option, optionIndex) => `<label><input type="radio" name="quiz-${index}" ${Number(answers[index]) === optionIndex ? 'checked' : ''} onchange="installerAcademyAnswer('${academyEsc(module.id)}', ${index}, ${optionIndex})"> ${academyEsc(option)}</label>`).join('')}</fieldset>`).join('')}<button type="button" class="btn-primary" onclick="installerAcademyFinishQuiz('${academyEsc(module.id)}')">Проверить ответы</button>${row.quiz && row.quiz.done ? `<p class="installer-academy-score">Верно: ${Number(row.quiz.score) || 0} из ${quiz.length}</p>` : ''}</div>`;
  } else {
    body = `<div class="installer-academy-panel"><div class="installer-academy-step-label">Шаг ${stepIndex + 1} из ${steps.length}</div><h3>${academyEsc(step.title)}</h3>${image}<p>${academyEsc(step.text)}</p>${step.todo ? `<p class="installer-academy-todo">${academyEsc(step.todo)}</p>` : ''}<div class="installer-academy-nav"><button type="button" class="btn-ghost" onclick="installerAcademyStep(-1)" ${stepIndex === 0 ? 'disabled' : ''}>Назад</button><button type="button" class="btn-primary" onclick="installerAcademyStep(1)">${stepIndex >= steps.length - 1 ? 'К чеклисту' : 'Дальше'}</button></div></div>`;
  }
  return `<section class="installer-academy">
    <button type="button" class="btn-ghost" onclick="installerAcademyClose()">← Все модули</button>
    ${body.replace('<div class="installer-academy-panel">', `<div class="installer-academy-panel"><h2>${academyEsc(module.title)}</h2>`)}
  </section>`;
}

function installerAcademyOpen(moduleId) {
  state.installerAcademyModule = moduleId;
  state.installerAcademyPhase = 'step';
  render();
}

function installerAcademyClose() {
  state.installerAcademyModule = '';
  state.installerAcademyPhase = 'step';
  render();
}

function installerAcademySetPhase(phase) {
  state.installerAcademyPhase = phase;
  render();
}

function installerAcademyStep(delta) {
  const module = installerAcademyModules().find(item => item.id === state.installerAcademyModule);
  if (!module) return;
  const row = installerAcademyModuleState(module.id);
  const next = (Number(row.step) || 0) + delta;
  if (next >= (module.steps || []).length) {
    state.installerAcademyPhase = 'checklist';
  } else {
    row.step = Math.max(0, next);
  }
  save();
  render();
}

function installerAcademyToggleCheck(moduleId, index, checked) {
  const row = installerAcademyModuleState(moduleId);
  row.checks = row.checks || {};
  row.checks[index] = !!checked;
  save();
}

function installerAcademyAnswer(moduleId, index, optionIndex) {
  const row = installerAcademyModuleState(moduleId);
  row.quiz = row.quiz || {};
  row.quiz.answers = row.quiz.answers || {};
  row.quiz.answers[index] = optionIndex;
  save();
}

function installerAcademyFinishQuiz(moduleId) {
  const module = installerAcademyModules().find(item => item.id === moduleId);
  if (!module) return;
  const row = installerAcademyModuleState(moduleId);
  const quiz = (module.quiz || []).slice(0, 3);
  const answers = (row.quiz && row.quiz.answers) || {};
  const score = quiz.reduce((sum, item, index) => sum + (Number(answers[index]) === Number(item.correct) ? 1 : 0), 0);
  row.quiz = { answers, score, done: true };
  save();
  render();
}

function renderInstallerAcademySettings() {
  const course = installerAcademyCourse();
  return `<div class="max-w-2xl space-y-4 settings-detail">
    <div class="settings-detail-header">
      <button type="button" class="settings-detail-back" onclick="closeSettingsSection()">← Все настройки</button>
      <div class="settings-detail-title"><span class="settings-hub-icon" aria-hidden="true">🎓</span><div><h2>Академия монтажа</h2><p>Модули, шаги и картинки курса для специалистов по установке. Архив не удаляет модуль.</p></div></div>
    </div>
    ${course.modules.map((module, moduleIndex) => `<section class="card settings-section-panel">
      <label>Название модуля</label>
      <input value="${academyEsc(module.title)}" onchange="installerAcademyEditModule(${moduleIndex}, 'title', this.value)">
      <label>Коротко</label>
      <input value="${academyEsc(module.summary || '')}" onchange="installerAcademyEditModule(${moduleIndex}, 'summary', this.value)">
      <label><input type="checkbox" ${module.archived ? 'checked' : ''} onchange="installerAcademyEditModule(${moduleIndex}, 'archived', this.checked)"> В архиве, монтажнику не показывать</label>
      ${(module.steps || []).map((step, stepIndex) => `<div class="mt-3">
        <label>Шаг ${stepIndex + 1}</label>
        <input value="${academyEsc(step.title)}" onchange="installerAcademyEditStep(${moduleIndex}, ${stepIndex}, 'title', this.value)">
        <textarea rows="3" onchange="installerAcademyEditStep(${moduleIndex}, ${stepIndex}, 'text', this.value)">${academyEsc(step.text)}</textarea>
        <label>Картинка: ссылка или оставьте пустой для схемы</label>
        <input value="${academyEsc(step.image || '')}" onchange="installerAcademyEditStep(${moduleIndex}, ${stepIndex}, 'image', this.value)">
      </div>`).join('')}
      <label class="mt-3">Чеклист, по строке</label>
      <textarea rows="4" onchange="installerAcademyEditChecklist(${moduleIndex}, this.value)">${academyEsc((module.checklist || []).join('\n'))}</textarea>
      ${(module.quiz || []).map((item, quizIndex) => `<div class="mt-3"><label>Вопрос ${quizIndex + 1}</label><input value="${academyEsc(item.q)}" onchange="installerAcademyEditQuiz(${moduleIndex}, ${quizIndex}, this.value)"></div>`).join('')}
    </section>`).join('')}
    <button type="button" class="btn-primary" onclick="installerAcademyAddModule()">Добавить модуль</button>
  </div>`;
}

function installerAcademyEditModule(index, key, value) {
  const module = installerAcademyCourse().modules[index];
  if (!module) return;
  module[key] = value;
  save();
}

function installerAcademyEditStep(moduleIndex, stepIndex, key, value) {
  const step = installerAcademyCourse().modules[moduleIndex]?.steps?.[stepIndex];
  if (!step) return;
  step[key] = value;
  save();
}

function installerAcademyEditChecklist(moduleIndex, value) {
  const module = installerAcademyCourse().modules[moduleIndex];
  if (!module) return;
  module.checklist = String(value || '').split('\n').map(line => line.trim()).filter(Boolean);
  save();
}

function installerAcademyEditQuiz(moduleIndex, quizIndex, value) {
  const item = installerAcademyCourse().modules[moduleIndex]?.quiz?.[quizIndex];
  if (!item) return;
  item.q = value;
  save();
}

function installerAcademyAddModule() {
  installerAcademyCourse().modules.push({
    id: 'module-' + Date.now(),
    title: 'Новый модуль',
    summary: '',
    archived: false,
    steps: [{ id: 'step-1', title: 'Новый шаг', text: '', illustration: 'inspect', image: '' }],
    checklist: ['Пункт чеклиста'],
    quiz: [
      { q: 'Вопрос 1', options: ['Да', 'Нет'], correct: 0, explain: '' },
      { q: 'Вопрос 2', options: ['Да', 'Нет'], correct: 0, explain: '' },
      { q: 'Вопрос 3', options: ['Да', 'Нет'], correct: 0, explain: '' },
    ],
  });
  save();
  render();
}
