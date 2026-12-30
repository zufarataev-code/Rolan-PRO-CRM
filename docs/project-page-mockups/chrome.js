(function () {
  const base = "../../public/brand";
  const groups = [
    ["Главное", [["Главная", "home"], ["Новые лиды", "leads"], ["Проекты", "projects", true], ["Звонки команды", "calls"]]],
    ["Продажи", [["Холодные звонки", "coldcalls"], ["КП", "proposals"], ["Клиенты", "clients"], ["Почта", "mail"], ["Выполненные проекты", "done"]]],
    ["Работа", [["Календарь", "calendar"], ["Рекламации", "claims"], ["Задачи", "tasks"], ["Склад", "inventory"], ["Подрядчики", "contractors"]]],
    ["Деньги", [["Деньги", "money"], ["Аналитика", "reports"], ["Зарплата", "payroll"], ["Ожидают оплаты", "due"]]],
    ["Компания", [["Команда", "team"], ["Настройки", "settings"], ["Центр управления", "control"]]],
  ];
  const nav = groups.map(([title, items]) => {
    const links = items.map(([name, icon, on]) =>
      `<a class="nav-link${on ? " is-on" : ""}" href="#"><img src="${base}/menu/${icon}.webp" alt="">${name}</a>`
    ).join("");
    return `<div class="nav-group">${title}</div>${links}`;
  }).join("");

  const side = `<aside class="side"><div class="side-head"><img src="${base}/rolan-pro-logo-dark.svg" alt="ROLAN PRO"></div><div class="side-scroll">${nav}</div></aside>`;
  const top = `<header class="top"><img class="top-logo" src="${base}/rolan-pro-logo-dark.svg" alt="ROLAN PRO"><div class="top-search">Поиск проекта, клиента, телефона</div><div class="top-chip">Светлая</div><div class="top-user">Зуфар · владелец</div></header>`;
  const dock = `<nav class="dock" aria-label="Быстрый переход">
    <a href="#"><img src="${base}/menu/home.webp" alt="">Главная</a>
    <a href="#"><img src="${base}/menu/leads.webp" alt="">Лиды</a>
    <a class="is-on" href="#"><img src="${base}/menu/projects.webp" alt="">Проекты</a>
    <a href="#"><img src="${base}/menu/calendar.webp" alt="">Календарь</a>
    <span>Меню</span>
  </nav>`;

  const page = document.getElementById("page");
  document.body.innerHTML = `<div class="app">${side}${top}<main class="main">${page.innerHTML}</main>${dock}</div>`;
})();
