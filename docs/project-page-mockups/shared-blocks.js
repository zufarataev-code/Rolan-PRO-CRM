window.RP = {
  stages: `
    <div class="stages" aria-label="Этапы проекта">
      <div class="stage done" style="--stage:#1f4bff"><i class="bar"></i><b>Новый</b><small>готово</small></div>
      <div class="stage skip" style="--stage:#00b8f0"><i class="bar"></i><b>Консультация</b><small>не нужен</small></div>
      <div class="stage done" style="--stage:#9628ff"><i class="bar"></i><b>Замер</b><small>6 окон · 146 sq ft</small></div>
      <div class="stage now" style="--stage:#ff8400"><i class="bar"></i><b>КП</b><small>сейчас · собрать</small></div>
      <div class="stage" style="--stage:#00cd5f"><i class="bar"></i><b>Монтаж</b><small>дата не назначена</small></div>
      <div class="stage" style="--stage:#485ce1"><i class="bar"></i><b>Акт</b><small>после монтажа</small></div>
      <div class="stage" style="--stage:#ff2f45"><i class="bar"></i><b>Оплата</b><small>$0 из $4,860</small></div>
      <div class="stage" style="--stage:#485ce1"><i class="bar"></i><b>Закрыто</b><small></small></div>
    </div>`,
  money: `
    <div class="money">
      <div><span>Сумма по строкам</span><b>$4,860.00</b></div>
      <div><span>Оплачено</span><b>$0.00</b></div>
      <div><span>К оплате</span><b>$4,860.00</b></div>
    </div>`,
  client: `
    <div class="kicker">Проект R-261228-418 · Данила</div>
    <h1>Марина Ковалёва</h1>
    <p class="muted" style="margin:.25rem 0 .55rem">1842 Oak Avenue, Los Angeles, CA 90026</p>
    <p style="margin:0 0 .55rem;font-weight:800">+1 (323) 555-0148</p>
    <div class="contacts">
      <a href="#">SMS</a><a href="#">WhatsApp</a><a href="#">Почта</a><a href="#">Карточка</a>
    </div>`,
  services: `
    <div class="svc">
      <div class="svc-row">
        <div><b><i class="dir" style="background:#d97706"></i>Солнцезащитная плёнка</b><div class="muted">Prestige 70 · гостиная и спальня · 6 окон · 146.4 sq ft</div></div>
        <div class="muted">точный замер · LiDAR</div>
        <div class="price">$3,660.00</div>
      </div>
      <div class="svc-row">
        <div><b><i class="dir" style="background:#0f766e"></i>Силикон по периметру</b><div class="muted">после монтажа плёнки · 1 объект</div></div>
        <div class="muted">без размеров</div>
        <div class="price">$1,200.00</div>
      </div>
      <div class="row" style="justify-content:space-between"><button class="btn-ghost" type="button">+ Направление / услуга</button><b>$4,860.00</b></div>
    </div>`,
  docs: `
    <div class="docs">
      <button class="btn-ghost" type="button">КП и документы</button>
      <button class="btn-ghost" type="button">Invoice</button>
      <button class="btn-ghost" type="button">Заказ-наряд</button>
      <button class="btn-ghost" type="button">ТЗ-лист</button>
      <button class="btn-ghost" type="button">Задание подрядчику</button>
      <span class="pill">Акт — после монтажа</span>
    </div>`,
  notes: `
    <div class="stack">
      <div class="note"><small>Данила · 28 дек, 16:40</small><div>Клиент просит Prestige 70, без зеркала. Парковка во дворе.</div></div>
      <div class="note"><small>Зуфар · 29 дек, 11:05 · из лида</small><div>Повторный клиент, прошлый объект закрыт в ноябре.</div></div>
      <div class="field"><label for="n">Новая заметка</label><textarea id="n" placeholder="Текст для сотрудников"></textarea></div>
      <button class="btn-ghost" type="button">Сохранить заметку</button>
    </div>`,
  deposit: `
    <div class="deposit-form">
      <div class="field"><label>Аванс уже получен? Сумма, $</label><input inputmode="decimal" placeholder="486.00"></div>
      <div class="field"><label>Способ</label><select><option>Zelle</option><option>Перевод</option><option>Чек</option></select></div>
      <button class="btn" type="button">Аванс получен</button>
    </div>`,
  gate: `
    <div class="gate">
      <div><span class="mark">✓</span>Услуги и замер добавлены</div>
      <div><span class="mark wait">2</span>КП собрано и принято клиентом</div>
      <div><span class="mark">3</span>Аванс получен</div>
      <div><span class="mark">✓</span>Точные размеры подтверждены</div>
    </div>`,
  expenses: `
    <div class="stack">
      <div class="row" style="justify-content:space-between"><span>Плёнка Prestige 70</span><b>$980.00</b></div>
      <div class="row" style="justify-content:space-between"><span>Монтаж, расчёт бригады</span><b>$640.00</b></div>
      <div class="row" style="justify-content:space-between"><span>Маржа</span><b>42%</b></div>
      <p class="muted" style="margin:0">Только владелец. Расходы проекта и маржа.</p>
    </div>`,
  extra: `
    <div class="row" style="justify-content:space-between">
      <b>Доплаты монтажникам</b>
      <button class="btn" type="button">+ Доплата монтажнику</button>
    </div>
    <p class="muted">Доплат пока нет. Назначает только владелец.</p>`,
  repeat: `
    <div class="note"><b>Повторный клиент</b><div class="muted">Прошлый проект R-261102-214 · закрыт · $3,140</div></div>`,
  tools: `
    <div class="toolbar">
      <button class="btn-ghost" type="button">← Проекты</button>
      <button class="btn-ghost" type="button">Обзор проекта</button>
      <button class="btn-ghost" type="button">+ Новый проект для этого клиента</button>
      <button class="btn-ghost" type="button">Редактировать</button>
      <button class="btn-ghost" type="button">История проекта</button>
    </div>`,
};
