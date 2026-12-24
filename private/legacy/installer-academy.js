function installerAcademyDefaults() {
  return {
    modules: [
      {
        id: 'prep',
        title: 'Приезд на объект',
        summary: 'Что взять, клиент впускает, осмотр с клиентом, укрыть пол и мебель.',
        archived: false,
        steps: [
          { id: 'prep-0', title: 'Что взять', text: 'До выезда возьмите инструмент и расходники из списка «Что взять» в карточке дня. Если чего-то нет, сообщите менеджеру.', illustration: 'tools', slug: 'prep-tools-and-supplies', image: '/academy/installer/prep-1.webp' },
          { id: 'prep-1', title: 'Клиент впускает', text: 'Старший монтажник связывается с клиентом, чтобы тот впустил бригаду.', illustration: 'inspect', slug: 'meet-client-door', image: '/academy/installer/meet-client-door.webp' },
          { id: 'prep-2', title: 'Осмотр с клиентом', text: 'Вместе с клиентом проходят весь объём и осматривают стёкла на сколы, трещины и царапины. Каждый дефект фотографируют и отмечают в CRM до начала работ.', illustration: 'photo', slug: 'walk-inspect-with-client', image: '/academy/installer/walk-inspect-with-client.webp' },
          { id: 'prep-3', title: 'Укрыть пол и мебель', text: 'Спрашивают разрешение клиента и укрывают укрывочной плёнкой полы и ближайшую мебель. Это защита от влаги.', illustration: 'protect', slug: 'cover-floor-and-furniture', image: '/academy/installer/cover-floor-and-furniture.webp' },
        ],
        checklist: ['Что взять — на месте', 'Клиент впустил', 'Осмотр с клиентом сделан, дефекты сфотографированы и отмечены в CRM', 'Пол и ближайшая мебель укрыты'],
        quiz: [
          { q: 'Кто связывается с клиентом, чтобы тот впустил?', options: ['Старший монтажник', 'Клиент сам звонит в офис', 'Электрик'], correct: 0, explain: 'Старший монтажник связывается с клиентом до входа.' },
          { q: 'Что делают с каждым сколом, трещиной или царапиной?', options: ['Фотографируют и отмечают в CRM до начала работ', 'Заклеивают плёнкой и не записывают', 'Говорят клиенту устно и начинают работу'], correct: 0, explain: 'Дефект до работы нужно зафиксировать в CRM.' },
          { q: 'Когда укрывают пол и мебель?', options: ['После разрешения клиента, до мокрых работ', 'После сдачи объекта', 'Только если клиент сам попросит плёнку'], correct: 0, explain: 'Укрывочная плёнка защищает от влаги.' },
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
        title: 'Сдача объекта',
        summary: 'Мусор, мойка, фото «после», сдача клиенту, акт и «Закончить».',
        archived: false,
        steps: [
          { id: 'handover-1', title: 'Убрать мусор', text: 'Уберите за собой мусор: обрезки, укрывочную плёнку и расходники.', illustration: 'clean', slug: 'final-cleanup-and-handover', image: '/academy/installer/final-cleanup-and-handover.webp' },
          { id: 'handover-2', title: 'Мойка', text: 'Вымойте стёкла и место работы после монтажа.', illustration: 'wash' },
          { id: 'handover-3', title: 'Фото «после»', text: 'Снимите фото «после». Если владелец включил обязательные фото после работы, без них объект не закрывают.', illustration: 'photo', slug: 'handover-photo-after', image: '/academy/installer/handover-1.webp' },
          { id: 'handover-4', title: 'Сдать работу клиенту', text: 'Покажите клиенту выполненную работу.', illustration: 'check', slug: 'final-cleanup-and-handover', image: '/academy/installer/final-cleanup-and-handover.webp' },
          { id: 'handover-5', title: 'Подписать акт в CRM', text: 'Подпишите акт в CRM. Акт закрывает объект.', illustration: 'act', slug: 'handover-sign-act-tablet', image: '/academy/installer/handover-3.webp' },
          { id: 'handover-6', title: 'Закончить', text: 'Нажмите «Закончить» в карточке дня. «Завершить смену» — только когда объектов дня больше нет.', illustration: 'done' },
        ],
        checklist: ['Мусор убран', 'Мойка сделана', 'Фото «после» сняты', 'Работа сдана клиенту', 'Акт подписан в CRM', 'Нажато «Закончить»'],
        quiz: [
          { q: 'С чего начинается сдача объекта?', options: ['Убрать за собой мусор', 'Сразу нажать «Закончить»', 'Уехать без фото'], correct: 0, explain: 'Сначала убирают мусор, потом моют и фотографируют.' },
          { q: 'Когда подписывают акт?', options: ['В CRM, после сдачи работы клиенту', 'До приезда на объект', 'Вместо фото «после»'], correct: 0, explain: 'Акт в CRM закрывает объект.' },
          { q: 'Когда нажимают «Закончить»?', options: ['После акта, когда объект сдан', 'В начале дня', 'Вместо мойки'], correct: 0, explain: '«Закончить» — последний шаг сдачи объекта.' },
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
  installerAcademyUpgradeDefaults(db.settings.installerAcademy);
  return db.settings.installerAcademy;
}

function installerAcademyUpgradeDefaults(course) {
  const fresh = installerAcademyDefaults().modules;
  (course.modules || []).forEach((module, index) => {
    const next = fresh.find(item => item.id === module.id);
    if (!next) return;
    if (module.id === 'prep' && (module.title === 'Подготовка к выезду' || !(module.steps || []).some(step => step.id === 'prep-0'))) course.modules[index] = next;
    if (module.id === 'handover' && (module.title === 'Фото «после» и сдача' || !(module.steps || []).some(step => step.id === 'handover-5'))) course.modules[index] = next;
  });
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
  const image = installerAcademyStepMedia(step);
  let body = '';
  if (phase === 'checklist') {
    body = `<div class="installer-academy-panel"><h3>Чеклист</h3>${(module.checklist || []).map((item, index) => `<label class="installer-academy-check"><input type="checkbox" ${row.checks && row.checks[index] ? 'checked' : ''} onchange="installerAcademyToggleCheck('${academyEsc(module.id)}', ${index}, this.checked)"> ${academyEsc(item)}</label>`).join('')}<button type="button" class="btn-primary" onclick="installerAcademySetPhase('quiz')">К вопросам</button></div>`;
  } else if (phase === 'quiz') {
    const quiz = Array.isArray(module.quiz) ? module.quiz.slice(0, 3) : [];
    const answers = (row.quiz && row.quiz.answers) || {};
    body = `<div class="installer-academy-panel"><h3>Проверка</h3>${quiz.map((item, index) => `<fieldset class="installer-academy-quiz"><legend>${index + 1}. ${academyEsc(item.q)}</legend>${(item.options || []).map((option, optionIndex) => `<label><input type="radio" name="quiz-${index}" ${Number(answers[index]) === optionIndex ? 'checked' : ''} onchange="installerAcademyAnswer('${academyEsc(module.id)}', ${index}, ${optionIndex})"> ${academyEsc(option)}</label>`).join('')}</fieldset>`).join('')}<button type="button" class="btn-primary" onclick="installerAcademyFinishQuiz('${academyEsc(module.id)}')">Проверить ответы</button>${row.quiz && row.quiz.done ? `<p class="installer-academy-score">Верно: ${Number(row.quiz.score) || 0} из ${quiz.length}</p>` : ''}</div>`;
  } else {
    body = `<div class="installer-academy-panel"><div class="installer-academy-step-label">Шаг ${module.id === 'prep' ? stepIndex : stepIndex + 1} из ${module.id === 'prep' ? steps.length - 1 : steps.length}</div><h3>${academyEsc(step.title)}</h3>${image}<p>${academyEsc(step.text)}</p>${step.todo ? `<p class="installer-academy-todo">${academyEsc(step.todo)}</p>` : ''}${currentUser()?.role === 'installer' ? installerAcademySubmitHtml(step) : ''}<div class="installer-academy-nav"><button type="button" class="btn-ghost" onclick="installerAcademyStep(-1)" ${stepIndex === 0 ? 'disabled' : ''}>Назад</button><button type="button" class="btn-primary" onclick="installerAcademyStep(1)">${stepIndex >= steps.length - 1 ? 'К чеклисту' : 'Дальше'}</button></div></div>`;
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
  const answered = quiz.every((item, index) => answers[index] !== undefined && answers[index] !== null && answers[index] !== '');
  if (!answered) {
    alert('Ответьте на все вопросы');
    return;
  }
  const score = quiz.reduce((sum, item, index) => sum + (Number(answers[index]) === Number(item.correct) ? 1 : 0), 0);
  row.quiz = { answers, score, done: score === quiz.length };
  save();
  render();
}

function installerAcademyEditor() {
  if (!state.installerAcademyEditor || typeof state.installerAcademyEditor !== 'object') {
    state.installerAcademyEditor = { module: null, step: null, advanced: false, preview: null };
  }
  return state.installerAcademyEditor;
}

function installerAcademyEditorCss() {
  return `<style id="installer-course-editor-style">
    html[data-rp-embed="1"] body:has(.installer-course-editor),
    html body:has(.installer-course-editor) { background: #002024 !important; }
    .installer-course-editor { max-width: 720px; margin: 0 auto; padding: 12px 12px 28px; color: #F7FFFB; font-family: "Wix Madefor Display", Inter, sans-serif; scroll-padding-top: 12px; background: #002024 !important; }
    .installer-course-editor .installer-course-head { margin: 8px 0 4px; padding: 12px; border-radius: 14px; background: #0d3a32 !important; color: #F7FFFB !important; }
    .installer-course-editor .installer-course-head h2, .installer-course-editor .installer-course-head p { color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; }
    .installer-course-editor .installer-course-head p { margin: 6px 0 0; }
    .installer-course-editor h2, .installer-course-editor h3 { margin: 0; color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; font-family: Unbounded, "Wix Madefor Display", sans-serif; font-weight: 500; }
    .installer-course-editor h2 { font-size: 22px; }
    .installer-course-editor h3 { font-size: 18px; }
    .installer-course-editor p, .installer-course-editor label, .installer-course-editor small { color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; }
    .installer-course-editor .installer-course-back { display: inline-flex; align-items: center; min-height: 44px; margin: 0 0 8px; padding: 0 10px; border: 0; border-radius: 10px; background: #0d3a32; color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; font: inherit; }
    .installer-course-card, .installer-course-step, .installer-course-editor .installer-course-panel { background: #145a4c !important; color: #F7FFFB !important; border: 1px solid #8FD0B4 !important; border-radius: 14px; }
    .installer-course-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; width: 100%; margin: 8px 0 0; padding: 12px; text-align: left; }
    .installer-course-card small { display: block; margin-top: 4px; color: #B8FFE0 !important; -webkit-text-fill-color: #B8FFE0 !important; }
    .installer-course-editor label { display: block; margin: 10px 0 4px; font-size: 14px; }
    html[data-rp-embed="1"] .installer-course-editor input,
    html[data-rp-embed="1"] .installer-course-editor textarea,
    html[data-rp-embed="1"] .installer-course-editor select,
    .installer-course-editor input, .installer-course-editor textarea, .installer-course-editor select { width: 100%; min-height: 44px; padding: 8px 10px; border: 1px solid #8FD0B4 !important; border-radius: 10px; background: #0d3a32 !important; color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; font: inherit; }
    .installer-course-editor textarea { min-height: 88px; }
    .installer-course-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .installer-course-editor button.installer-course-btn { min-height: 44px; padding: 0 12px; border: 1px solid #8FD0B4; border-radius: 10px; background: #0d3a32; color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; font: inherit; }
    .installer-course-editor button.installer-course-primary { background: #8FD0B4; color: #04241c !important; -webkit-text-fill-color: #04241c !important; border-color: #8FD0B4; }
    .installer-course-thumbs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .installer-course-thumb { position: relative; width: 96px; height: 96px; padding: 0; border: 1px solid #8FD0B4; border-radius: 10px; overflow: hidden; background: #0d3a32; }
    .installer-course-thumb img, .installer-course-thumb video { width: 96px; height: 96px; object-fit: cover; display: block; }
    .installer-course-play { display: grid; place-items: center; width: 96px; height: 96px; color: #F7FFFB; font-size: 28px; }
    .installer-course-thumb .installer-course-remove { position: absolute; top: 4px; right: 4px; width: 28px; height: 28px; min-height: 28px; padding: 0; border: 0; border-radius: 50%; background: #0d3a32; color: #F7FFFB !important; -webkit-text-fill-color: #F7FFFB !important; }
    .installer-course-preview { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 16px; background: rgb(0 16 18 / .86); }
    .installer-course-preview img, .installer-course-preview video { max-width: 100%; max-height: 80vh; }
    .installer-course-step { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 10px; align-items: center; width: 100%; margin-top: 8px; padding: 8px; text-align: left; }
    .installer-course-step img, .installer-course-step .installer-course-step-fallback { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; background: #0d3a32; }
    .installer-course-advanced { margin-top: 12px; }
  </style>`;
}

function installerAcademyIllustrationSrc(step) {
  if (step && step.image) return step.image;
  return installerAcademyManifestImage(step || {}) || '';
}

function installerAcademyThumb(src, kind, removeCall, previewCall) {
  if (!src && kind !== 'video') return '';
  const poster = previewCall.poster || '';
  const media = kind === 'video'
    ? (poster ? `<img src="${academyEsc(poster)}" alt="">` : '<span class="installer-course-play">▶</span>')
    : `<img src="${academyEsc(src)}" alt="">`;
  return `<div class="installer-course-thumb"><button type="button" class="installer-course-thumb" style="border:0;width:96px;height:96px" onclick="${previewCall.open}">${media}</button><button type="button" class="installer-course-remove" aria-label="Убрать" onclick="event.stopPropagation();${removeCall}">✕</button></div>`;
}

function installerAcademyPreviewHtml() {
  const preview = installerAcademyEditor().preview;
  if (!preview || !preview.url) return '';
  const body = preview.kind === 'video'
    ? `<video src="${academyEsc(preview.url)}" poster="${academyEsc(preview.poster || '')}" controls playsinline></video>`
    : `<img src="${academyEsc(preview.url)}" alt="">`;
  return `<div class="installer-course-preview" onclick="installerAcademyClosePreview()">${body}</div>`;
}

function installerAcademyOpenPreview(kind, url, poster) {
  installerAcademyEditor().preview = { kind, url, poster: poster || '' };
  render();
}

function installerAcademyClosePreview() {
  installerAcademyEditor().preview = null;
  render();
}

function renderInstallerAcademySettings() {
  installerAcademyEnsureManifest();
  const course = installerAcademyCourse();
  const ui = installerAcademyEditor();
  const moduleIndex = Number.isInteger(ui.module) ? ui.module : null;
  const stepIndex = Number.isInteger(ui.step) ? ui.step : null;
  const module = moduleIndex == null ? null : course.modules[moduleIndex];
  const step = module && stepIndex != null ? module.steps[stepIndex] : null;
  let body = '';
  if (module && step) {
    const illustration = installerAcademyIllustrationSrc(step);
    const photos = Array.isArray(step.photos) ? step.photos : [];
    body = `<button type="button" class="installer-course-back" onclick="installerAcademyEditorBack()">← Шаги</button>
      <h2>${academyEsc(step.title || 'Шаг')}</h2>
      <div class="installer-course-panel" style="padding:12px;margin-top:10px">
        <label>Название</label>
        <input value="${academyEsc(step.title || '')}" onchange="installerAcademyEditStep(${moduleIndex}, ${stepIndex}, 'title', this.value)">
        <label>Текст</label>
        <textarea onchange="installerAcademyEditStep(${moduleIndex}, ${stepIndex}, 'text', this.value)">${academyEsc(step.text || '')}</textarea>
        <label>Иллюстрация</label>
        <div class="installer-course-thumbs">
          ${illustration ? installerAcademyThumb(illustration, 'image', `installerAcademyClearIllustration(${moduleIndex},${stepIndex})`, { open: `installerAcademyOpenPreview('image','${academyEsc(illustration)}','')` }) : '<div class="installer-course-thumb"></div>'}
        </div>
        <div class="installer-course-actions">
          <button type="button" class="installer-course-btn" onclick="this.nextElementSibling.click()">Заменить</button>
          <input type="file" accept="image/*,.heic,.heif" hidden onchange="installerAcademyReplaceIllustration(${moduleIndex}, ${stepIndex}, this.files)">
          <button type="button" class="installer-course-btn" onclick="this.nextElementSibling.click()">+ Фото</button>
          <input type="file" accept="image/*,.heic,.heif" multiple hidden onchange="installerAcademyUploadMedia(${moduleIndex}, ${stepIndex}, 'photo', this.files)">
          <button type="button" class="installer-course-btn" onclick="this.nextElementSibling.click()">+ Видео</button>
          <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" hidden onchange="installerAcademyUploadMedia(${moduleIndex}, ${stepIndex}, 'video', this.files)">
        </div>
        <div class="installer-course-thumbs">
          ${photos.map((photo, photoIndex) => installerAcademyThumb(photo.url || photo, 'image', `installerAcademyRemovePhoto(${moduleIndex},${stepIndex},${photoIndex})`, { open: `installerAcademyOpenPreview('image','${academyEsc(photo.url || photo)}','')` })).join('')}
          ${step.video && step.video.url ? installerAcademyThumb(step.video.url, 'video', `installerAcademyRemoveVideo(${moduleIndex},${stepIndex})`, { open: `installerAcademyOpenPreview('video','${academyEsc(step.video.url)}','${academyEsc(step.video.poster || '')}')`, poster: step.video.poster || '' }) : ''}
        </div>
        <button type="button" class="installer-course-back installer-course-advanced" onclick="installerAcademyToggleAdvanced()">${ui.advanced ? 'Скрыть' : 'Для продвинутых'}</button>
        ${ui.advanced ? `<label>Ссылка на картинку</label><input value="${academyEsc(step.image || '')}" onchange="installerAcademyEditStep(${moduleIndex}, ${stepIndex}, 'image', this.value)">` : ''}
      </div>`;
  } else if (module) {
    body = `<button type="button" class="installer-course-back" onclick="installerAcademyEditorBack()">← Модули</button>
      <h2>${academyEsc(module.title || 'Модуль')}</h2>
      <div class="installer-course-panel" style="padding:12px;margin-top:10px">
        <label>Название модуля</label>
        <input value="${academyEsc(module.title || '')}" onchange="installerAcademyEditModule(${moduleIndex}, 'title', this.value)">
        <label>Коротко</label>
        <input value="${academyEsc(module.summary || '')}" onchange="installerAcademyEditModule(${moduleIndex}, 'summary', this.value)">
        <label><input type="checkbox" style="width:24px;min-height:24px" ${module.archived ? 'checked' : ''} onchange="installerAcademyEditModule(${moduleIndex}, 'archived', this.checked)"> В архиве, монтажнику не показывать</label>
      </div>
      ${(module.steps || []).map((item, index) => {
        const src = installerAcademyIllustrationSrc(item);
        return `<button type="button" class="installer-course-step" onclick="installerAcademyOpenEditorStep(${index})">${src ? `<img src="${academyEsc(src)}" alt="">` : '<span class="installer-course-step-fallback"></span>'}<span><b>${academyEsc(item.title || 'Шаг')}</b><small>${academyEsc(item.text || '')}</small></span></button>`;
      }).join('')}
      ${installerAcademyPendingHtml(module.id)}
      <div class="installer-course-panel" style="padding:12px;margin-top:10px">
        <label>Чеклист, по строке</label>
        <textarea onchange="installerAcademyEditChecklist(${moduleIndex}, this.value)">${academyEsc((module.checklist || []).join('\n'))}</textarea>
        ${(module.quiz || []).map((item, quizIndex) => `<label>Вопрос ${quizIndex + 1}</label><input value="${academyEsc(item.q)}" onchange="installerAcademyEditQuiz(${moduleIndex}, ${quizIndex}, 'q', this.value)">${(item.options || []).map((option, optionIndex) => `<label>Ответ ${optionIndex + 1}</label><input value="${academyEsc(option)}" onchange="installerAcademyEditQuiz(${moduleIndex}, ${quizIndex}, 'option', this.value, ${optionIndex})">`).join('')}<label>Верный ответ</label><select onchange="installerAcademyEditQuiz(${moduleIndex}, ${quizIndex}, 'correct', this.value)">${(item.options || []).map((option, optionIndex) => `<option value="${optionIndex}" ${Number(item.correct) === optionIndex ? 'selected' : ''}>${academyEsc(option)}</option>`).join('')}</select>`).join('')}
      </div>`;
  } else {
    body = `<button type="button" class="installer-course-back" onclick="closeSettingsSection()">← Все настройки</button>
      <div class="installer-course-head"><h2>Курс монтажа</h2>
      <p>Модуль, затем шаг. Фото и видео добавляются в шаге.</p></div>
      ${course.modules.map((item, index) => `<button type="button" class="installer-course-card" onclick="installerAcademyOpenEditorModule(${index})"><span><b>${academyEsc(item.title || 'Модуль')}</b><small>${academyEsc(item.summary || '')}${item.archived ? ' · в архиве' : ''}</small></span><span>${(item.steps || []).length}</span></button>`).join('')}
      <div class="installer-course-actions"><button type="button" class="installer-course-btn installer-course-primary" onclick="installerAcademyAddModule()">Добавить модуль</button></div>`;
  }
  return `${installerAcademyEditorCss()}<div class="installer-course-editor settings-detail">${body}</div>${installerAcademyPreviewHtml()}`;
}

function installerAcademyOpenEditorModule(index) {
  const ui = installerAcademyEditor();
  ui.module = index;
  ui.step = null;
  ui.advanced = false;
  render();
}

function installerAcademyOpenEditorStep(index) {
  installerAcademyEditor().step = index;
  installerAcademyEditor().advanced = false;
  render();
}

function installerAcademyEditorBack() {
  const ui = installerAcademyEditor();
  if (ui.step != null) ui.step = null;
  else ui.module = null;
  ui.advanced = false;
  render();
}

function installerAcademyToggleAdvanced() {
  installerAcademyEditor().advanced = !installerAcademyEditor().advanced;
  render();
}

function installerAcademyClearIllustration(moduleIndex, stepIndex) {
  const step = installerAcademyCourse().modules[moduleIndex]?.steps?.[stepIndex];
  if (!step) return;
  step.image = '';
  save();
  render();
}

function installerAcademyRemovePhoto(moduleIndex, stepIndex, photoIndex) {
  const step = installerAcademyCourse().modules[moduleIndex]?.steps?.[stepIndex];
  if (!step || !Array.isArray(step.photos)) return;
  step.photos.splice(photoIndex, 1);
  save();
  render();
}

function installerAcademyRemoveVideo(moduleIndex, stepIndex) {
  const step = installerAcademyCourse().modules[moduleIndex]?.steps?.[stepIndex];
  if (!step) return;
  step.video = null;
  save();
  render();
}

async function installerAcademyReplaceIllustration(moduleIndex, stepIndex, files) {
  const step = installerAcademyCourse().modules[moduleIndex]?.steps?.[stepIndex];
  const file = files && files[0];
  if (!step || !file) return;
  const body = new FormData();
  body.append('file', file, file.name || 'step.jpg');
  body.append('kind', 'photo');
  const response = await fetch('/api/v1/legacy-crm/academy-media', { method: 'POST', body, credentials: 'same-origin' });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    alert(payload?.errors?.[0]?.message || 'Не удалось заменить иллюстрацию');
    return;
  }
  step.image = payload.data.url;
  save();
  render();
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

function installerAcademyStepSlug(step) {
  if (step && typeof step.slug === 'string' && step.slug) return step.slug;
  const map = {
    'prep-0': 'prep-tools-and-supplies',
    'prep-1': 'meet-client-door',
    'prep-2': 'walk-inspect-with-client',
    'prep-3': 'cover-floor-and-furniture',
    'handover-1': 'final-cleanup-and-handover',
    'handover-3': 'handover-photo-after',
    'handover-4': 'final-cleanup-and-handover',
    'handover-5': 'handover-sign-act-tablet',
  };
  return map[step && step.id] || '';
}

function installerAcademyEnsureManifest() {
  if (window.__installerAcademyManifest || window.__installerAcademyManifestLoading) return;
  window.__installerAcademyManifestLoading = true;
  fetch('/academy/installer/manifest.json').then(response => response.ok ? response.json() : {}).then(data => {
    window.__installerAcademyManifest = data && typeof data === 'object' ? data : {};
    if (currentUser()?.role === 'installer' && state.view === 'academy') render();
  }).catch(() => { window.__installerAcademyManifest = {}; });
}

function installerAcademyManifestFile(value) {
  if (typeof value === 'string' && value) return value;
  if (value && typeof value.file === 'string' && value.file) return value.file;
  if (value && typeof value.image === 'string' && value.image) return value.image;
  return '';
}

function installerAcademyManifestImage(step) {
  const manifest = window.__installerAcademyManifest || {};
  const steps = manifest.steps || {};
  const slugs = manifest.slugs || {};
  const slug = installerAcademyStepSlug(step);
  if (slug && slugs[slug]) return installerAcademyManifestFile(slugs[slug]);
  const byId = installerAcademyManifestFile(steps[step && step.id]);
  if (byId) return byId;
  const entry = steps[step && step.id];
  if (entry && entry.slug && slugs[entry.slug]) return installerAcademyManifestFile(slugs[entry.slug]);
  return '';
}

function installerAcademyStepMedia(step) {
  installerAcademyEnsureManifest();
  const photos = Array.isArray(step.photos) ? step.photos : [];
  const video = step.video && step.video.url ? step.video : null;
  if (video || photos.length) {
    const videoHtml = video ? `<video class="installer-academy-video" controls playsinline preload="metadata" poster="${academyEsc(video.poster || '')}" src="${academyEsc(video.url)}"></video>` : '';
    const photoHtml = photos.map(photo => `<img class="installer-academy-photo" src="${academyEsc(photo.url || photo)}" alt="">`).join('');
    return videoHtml + photoHtml;
  }
  if (step.image) return `<img class="installer-academy-photo" src="${academyEsc(step.image)}" alt="">`;
  const manifestImage = installerAcademyManifestImage(step);
  if (manifestImage) return `<img class="installer-academy-photo" src="${academyEsc(manifestImage)}" alt="">`;
  return installerAcademyArt(step.illustration || 'inspect');
}

async function installerAcademyUploadMedia(moduleIndex, stepIndex, kind, files) {
  const step = installerAcademyCourse().modules[moduleIndex]?.steps?.[stepIndex];
  if (!step || !files || !files.length) return;
  for (const file of Array.from(files)) {
    const body = new FormData();
    body.append('file', file, file.name || (kind === 'video' ? 'step.mp4' : 'step.jpg'));
    body.append('kind', kind);
    const response = await fetch('/api/v1/legacy-crm/academy-media', { method: 'POST', body, credentials: 'same-origin' });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      alert(payload?.errors?.[0]?.message || 'Не удалось загрузить файл');
      return;
    }
    if (kind === 'photo') {
      step.photos = Array.isArray(step.photos) ? step.photos : [];
      step.photos.push({ url: payload.data.url, key: payload.data.key });
    } else {
      step.video = { url: payload.data.url, poster: payload.data.poster || '', key: payload.data.key };
    }
  }
  save();
  render();
}

function installerAcademySubmitHtml(step) {
  return `<div class="installer-academy-submit"><button type="button" class="btn-ghost" onclick="this.nextElementSibling.click()">Предложить фото</button><input type="file" accept="image/*,.heic,.heif" hidden onchange="installerAcademySubmitMedia('${academyEsc(step.id)}', 'photo', this.files)"><button type="button" class="btn-ghost" onclick="this.nextElementSibling.click()">Предложить видео</button><input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" hidden onchange="installerAcademySubmitMedia('${academyEsc(step.id)}', 'video', this.files)"></div>`;
}

async function installerAcademySubmitMedia(stepId, kind, files) {
  const file = files && files[0];
  const user = currentUser();
  if (!file || !user) return;
  const body = new FormData();
  body.append('file', file, file.name || 'step');
  body.append('kind', kind);
  const response = await fetch('/api/v1/legacy-crm/academy-media', { method: 'POST', body, credentials: 'same-origin' });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    alert(payload?.errors?.[0]?.message || 'Не удалось отправить файл');
    return;
  }
  user.installerAcademySubmissions = Array.isArray(user.installerAcademySubmissions) ? user.installerAcademySubmissions : [];
  user.installerAcademySubmissions.push({ id: 'sub-' + Date.now(), stepId, kind, url: payload.data.url, poster: payload.data.poster || '', status: 'pending' });
  save();
  alert('Отправлено владельцу на проверку');
}

function installerAcademyPendingHtml(moduleId) {
  const pending = (db.users || []).flatMap(user => (user.installerAcademySubmissions || []).filter(item => item.status === 'pending' && String(item.stepId || '').startsWith(moduleId)).map(item => ({ user, item })));
  if (!pending.length) return '';
  return `<div class="mt-3"><b>На проверке</b>${pending.map(({ user, item }) => `<div class="mt-2"><span>${academyEsc(user.name || '')} · ${academyEsc(item.stepId)}</span>${item.kind === 'video' ? `<video class="installer-academy-video" controls playsinline preload="metadata" poster="${academyEsc(item.poster || '')}" src="${academyEsc(item.url)}"></video>` : `<img class="installer-academy-photo" src="${academyEsc(item.url)}" alt="">`}<button type="button" class="btn-primary" onclick="installerAcademyApprove('${academyEsc(user.id)}','${academyEsc(item.id)}')">Принять</button></div>`).join('')}</div>`;
}

function installerAcademyApprove(userId, submissionId) {
  const user = (db.users || []).find(item => item.id === userId);
  const submission = (user?.installerAcademySubmissions || []).find(item => item.id === submissionId);
  if (!submission) return;
  const step = installerAcademyCourse().modules.flatMap(module => module.steps || []).find(item => item.id === submission.stepId);
  if (!step) return;
  if (submission.kind === 'video') step.video = { url: submission.url, poster: submission.poster || '' };
  else {
    step.photos = Array.isArray(step.photos) ? step.photos : [];
    step.photos.push({ url: submission.url });
  }
  submission.status = 'approved';
  save();
  render();
}

function installerSiteChecklistsOn() {
  return db.settings?.installerSiteChecklistsEnabled !== false;
}

function installerSiteChecklistHtml(order, kind) {
  if (!order || !installerSiteChecklistsOn()) return '';
  if (order.status !== 'installation_in_progress') return '';
  const arrival = kind === 'arrival';
  const items = arrival
    ? [['entered', 'Клиент впустил'], ['inspected', 'Осмотр с клиентом и фото дефектов'], ['covered', 'Укрыли пол и мебель']]
    : [['trash', 'Мусор убран'], ['wash', 'Мойка'], ['after', 'Фото «после»'], ['act', 'Акт подписан']];
  const saved = order[arrival ? 'installerArrivalChecks' : 'installerHandoverChecks'] || {};
  return `<div class="card installer-site-check"><b>${arrival ? 'Приезд на объект' : 'Сдача объекта'}</b>${items.map(([key, label]) => `<label class="installer-academy-check"><input type="checkbox" ${saved[key] ? 'checked' : ''} onchange="installerToggleSiteCheck('${order.id}','${kind}','${key}', this.checked)"><span>${label}</span></label>`).join('')}</div>`;
}

function installerToggleSiteCheck(orderId, kind, key, checked) {
  const order = getOrder(orderId);
  if (!order) return;
  const field = kind === 'arrival' ? 'installerArrivalChecks' : 'installerHandoverChecks';
  order[field] = { ...(order[field] || {}), [key]: !!checked };
  save();
  render();
}
