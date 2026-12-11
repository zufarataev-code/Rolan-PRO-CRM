# Форма заявки для сайта (страница CRM `/lead-form`)

Форма живёт в CRM и вставляется на сайт рамкой. Поля формы и CRM не расходятся: что клиент выбрал в форме, то и приходит.

- Поля: услуга, тип объекта, имя, телефон, почта, ZIP, детали, **«When should we call you?»** (день и время по Лос-Анджелесу, Пн–Сб 8:00–17:30, или «As soon as possible»).
- Выбранное время → в «Задачах» задача «Консультация: позвонить … завтра в 10:00» на это время, клиенту SMS с этим временем, в заявке строка `Preferred call time`.
- Под кнопкой строка согласия на звонок и SMS; она же записывается в заявку.
- Метки рекламы (`utm_*`, `gclid`, `fbclid`) берутся из адреса страницы сайта — код ниже передаёт их в форму.
- `?theme=dark` — тёмная форма; `?service=smart|privacy|solar|safety|decorative|graffiti` — услуга выбрана заранее.

## Код для вставки на сайт

Вставить в блок «HTML» там, где должна стоять форма. `CRM` — адрес CRM.

```html
<div id="rolanpro-lead-form"></div>
<script>
(function () {
  var CRM = "https://rolanpro-crm.143-110-136-211.sslip.io";
  var box = document.getElementById("rolanpro-lead-form");
  var query = new URLSearchParams(location.search);
  query.set("page", location.href);
  // query.set("theme", "dark");     // тёмная форма
  // query.set("service", "smart");  // услуга выбрана заранее
  var frame = document.createElement("iframe");
  frame.src = CRM + "/lead-form?" + query.toString();
  frame.title = "Request a window film quote";
  frame.style.cssText = "width:100%;border:0;display:block;height:900px";
  box.appendChild(frame);
  window.addEventListener("message", function (event) {
    if (event.origin !== CRM || !event.data || event.data.type !== "rolanpro-lead-form") return;
    if (event.data.height) frame.style.height = event.data.height + "px";
    if (event.data.event === "submitted") {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: "rolanpro_lead_submitted" });
      if (window.fbq) window.fbq("track", "Lead");
    }
  });
})();
</script>
```

Форма сама сообщает странице свою высоту (рамка без прокрутки) и момент отправки заявки — по нему срабатывают счётчики рекламы сайта.
