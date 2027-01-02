# ROLANPRO CRM — Decision Log

## 2027-01-02 — Сохранение истории без дублирования

- Повтор запроса с тем же идентификатором формы и сотрудником возвращает созданный проект. Совпадение адреса, квартиры и клиента у открытых проектов требует явного выбора. У менеджера проверяются только его проекты.
- У проверенных выездов можно дописать недостающие события с сохранением старых. Порядок полей JSON не меняет идентичность события. Изменение сохранённого события требует новой сверки.
- Исторический план в черновике виден владельцу как черновик. Он не подтверждает выезд или работу.

## 2027-01-02 — Предварительная дата и текущие дела

- Для несогласованного выезда используем запись календаря с флагом `tentative`. Выбранный день хранится в той же задаче, время необязательно. Статус проекта, бригада, склад и оплата не меняются. Поддержана прежняя явная пометка «Предварительно ·» и `installationTentative` у исторических монтажей.
- Выезды на главной читаются из той же модели календаря, ожидание из карточки проекта, спорные оплаты из сверки балансов. Открытые КП в воронке сами по себе не означают начатую работу.

## 2027-01-02 — Прибыль и доступные деньги

- Дата завершения определяет выручку работ. Расходы по проекту уже включают комиссию, затраты на показы заменяют плановую рекламу ровно один раз. Постоянные расходы распределяются по календарным дням с сохранением суммы месяца. Резерв считают с положительной базы за выбранный период.
- Платежи и доступный остаток учитываются отдельно. Предстоящие доплаты не включаются в долг за выполненные работы. Равные ручные поступления обозначают необходимость сверки и сами по себе не дают основания отменять платёж.
- Стоимость лида Google рассчитывается только по обращениям Google Ads и формам Google. Органика, прямые и неизвестные каналы видны отдельно. При отсутствии источника данных показывается пропуск.

## 2027-01-02 — Данные проекта и документы

- Файлы на локальном диске CRM используют относительный подписанный переход. Расположение внутреннего процесса веб-сервера не должно попадать в ссылки сотрудников.
- PDF сохраняется при первой успешной отправке или постановке версии КП в очередь. Повторная отправка ссылки сохраняет архивный файл. Очередь не подтверждает доставку.
- Входящий платёж клиента, начисление монтажнику и банковская выплата существуют отдельно. В недельной ведомости учитываются сумма и период погашения, а также фактическая дата выплаты. Категория расхода и неподтверждённый перевод сами по себе не закрывают задолженность.

## 2027-01-01 — Единые рабочие экраны и доступ к данным

- Роль определяет доступ к данным и действиям внутри общего экрана. Старые ссылки открывают действующую карточку. Разделение доступа выполняется и на сервере.
- План визита и факт работы хранят разный смысл. Количество изделий учитывает повторы. Тип конструкции задаёт начальную схему одного проёма. Внесённые вручную размеры сохраняются при смене материала.
- Заказ-наряд и ТЗ содержат данные для работ. Общие заметки клиента и проекта могут включать цены и историю звонков, поэтому остаются в офисе. Указания для выезда заполняют в выделенных полях объекта.
- Альтернативы внутри КП и самостоятельные предложения по отдельным помещениям имеют разную область принятия. Скидка по площади включается явно. Принятый состав ограничивает работы и не удаляет исходный замер.

## 2026-12-31 — Measurement keypad in the existing measurer card (draft)

- Owner asked for the measuring panel to work with a physical keyboard-compatible distance meter as well as manual numeric entry. Use the existing assigned measurer's mobile measurement editor, not a second project or measurement store. Width → height → quantity → explicit row save; next existing pane stays the same row. Inch fractions are represented up to 1/16 without losing a stored value. Physical accuracy is a separate matter.
- A digital reading or manual keypad input is a draft until row save and remains unverified until the existing survey confirmation. Unsaved edits cannot be handed in as the previous value. HID handling uses text input and an enabled keyboard suffix, not an assertion about connected hardware. Existing owner/customer form, camera, role scope and verified measurement provenance remain canonical. Pending owner review/release.

## 2026-12-30 — A manager prices and films each КП, and one project may carry several КП

- Owner, 2026-12-30. After a smart-film measurement the client asked for a price for black smart film and for white smart film. The manager makes a second КП in the same project: the rooms and sizes are copied, and that КП has its own film, its own price and its own total. The client opens either link and sees the options side by side. Approving or signing one closes the others.
- The manager, not only the owner, changes the price per sq ft or per line, the film on a line, and a discount on that КП (a percent up to 50, or a dollar amount). The discount is its own line on the client КП. A film of the same direction may be sold even when the service links only some films. Linking a film to the service stays the owner's.
- A КП the client has signed, or a project the client has paid, stays locked. The window says why. Until then a sent КП can still be changed and published again on the same link.

## 2026-12-30 — Warehouse receipt offers every standard roll width, plus a saved custom width

- The «Принять рулон на склад» width list is the standard window, automotive, PPF and smart-film roll widths, each shown in metres and inches. 48″ and 1.22 m are one width. «Другая ширина…» accepts inches or metres. A custom width is stored in that CRM’s `settings.filmRolls.customWidths` and offered again, the same way a brand typed by hand is kept. Existing rolls keep the width number they were saved with; inches or metres are converted only when the width is read.

## 2026-12-30 — Calendar cards are filled with the visit colour

- Owner, 2026-12-30: «карточки в календаре должны быть цветными». On the computer week, the day and the month, each visit card is filled with its kind colour, the same colours as the counter chips: consultation blue, measurement amber, installation green, complaint red, task purple. Letters use the ink that reads at 5:1 or better. The phone week already used this fill. The light theme no longer paints those cards white.

## 2026-12-30 — The calendar shows project visits and tasks saved from «Создать задачу»

- Owner, 2026-12-30. The office calendar shows measurements, consultations, installations and the other scheduled project and lead visits, plus a task a person saved with «Создать задачу». That save stamps the task `source: "calendar"`. Any other task, including a missed call, a lead follow-up and a task from «Задачи», stays in «Задачи» and does not appear on the calendar. A new automatic task type stays off the calendar until it carries that stamp.

## 2026-12-30 — The orders map uses the classic Google roadmap

- Owner, 2026-12-30: «Сделай классический вид». The orders map on the owner home, the calendar, and the installer and measurer map uses the standard light Google roadmap. A saved Map ID or dark style is not applied. Pins stay coloured by visit kind, with a dark ring so they stay visible on the light tiles. Fit to Greater Los Angeles, re-geocoding, gestures, zoom, full screen, clusters and the district list stay as they are.

## 2026-12-29 — The calendar creates a task in the same «Задачи» store

- Owner and manager create a dated task from the office calendar. The form starts with a project or «Вне проекта», then the title, day, optional time, responsible person and colour. The record is the existing `db.tasks` task, with the existing `orderId` link. A linked task takes the project's service colour until another calendar colour is chosen. A task outside a project keeps the task colour. The same form edits the task from the calendar. There is no second task store.

## 2026-12-29 — The shared calendar is open to every office login; field logins see only their own visits

- Owner, 2026-12-29. A login that is only an installer, only a measurer, or only those field roles sees its own installs or measurements. Every other staff login, including a manager who also has a field flag and a role the CRM does not recognise, sees every measurement, install and consultation. A missing staff card does not hide the office calendar.

## 2026-12-29 — Staff notes stay on the existing comment and activity records

- A project note is the existing order comment: a timeline event with `key: "notes"`. A lead note is a row of the existing activity log, `lead.staff_note`. The lead's intake text in `Lead.notes` is unchanged. When a lead becomes a project, its notes are copied onto that project and marked «из лида». Notes are archived, not deleted. The owner and managers write; field roles read notes on their assigned projects. No client message is sent.

## 2026-12-29 — Measurement property type chooses the room names

- Owner, 2026-12-29. A measurement starts with «Резиденция» or «Коммерческое». The choice is stored on the measurement and can be changed later. A new measurement for a B2B client or a company defaults to commercial; otherwise residential. An existing measurement without a stored type stays residential and is not rewritten.
- This replaces, for the operating measurement, the older rule that site type is never inferred from B2B/B2C. New Order still asks for the site type itself.
- Room-name lists are owner settings, not a hard-coded catalog beyond the starting defaults. Commercial offices and meeting rooms number themselves. Facade windows may add a side and a floor.

## 2026-12-29 — A manager login sees the shared calendar even when the role or the staff card is written differently

- The office calendar is one schedule for the owner and every manager. A login whose role is stored as `manager`, `sales`, `office` or `Менеджер` is a manager. A login whose staff card is linked only while the calendar is opening still gets that card. Field roles stay on their own visits.

## 2026-12-29 — Dated tasks stand on the shared calendar

- The office calendar shows open tasks that have a date, next to consultations, measurements, installs and claims. A task without a date stays in «Задачи». The owner sees every such task. A manager sees his own tasks and the shared tasks that have no assignee. The same task is shown once. Field calendars stay as they were.

## 2026-12-28 — Where the film comes from is the owner's alone; its arrival day is for the manager

- Owner, 2026-12-28 (call). A parcel is followed by its tracking number, taken from the mail or given by the owner. A project is found by the project number the supplier writes. When it is not clear, only the owner is asked: «Меня будет спрашивать, потому что я отвечаю. Менеджер не должен видеть, откуда приходит плёнка».
- The shared CRM data holds only the state and the day of the film (`order.filmDelivery`). The supplier, order number, sum, tracking number, customs and places stay in the owner's tables and are removed on the server for everyone else.
- The shared mailbox stays shared: a manager sees suppliers' letters in «Почта» («инфо это общая почта, они должны видеть»), only UPS's own letters are the owner's. The rule stands in one file, `src/features/gmail/manager-mail.ts`.
- The day comes from UPS's own letters and its official tracking service. The CRM never reads the public tracking page: UPS forbids programs there.
- When UPS moves the day and the film misses the installation, the project's manager gets a task. The automatic apology to the client is a separate switch of the owner, off by default, at most one letter per planned installation day.

## 2026-12-28 — One «Сообщения» section for every channel (Owner)

- Owner, 2026-12-28 (voice): Messenger conversations must be visible in the CRM, in one place with WhatsApp and SMS, and files must be sendable from the conversation.
- There is one list with a channel icon on each row, not a button per channel. The client's window and the lead's card show the same conversations next to the touches.
- PostgreSQL keeps the conversation (`messenger_contacts`, `messenger_messages`, `messenger_reads`). The Facebook page token stays in the Worker; the CRM asks the Worker to send.
- A manager's answer from the CRM silences the bot for that customer for 12 hours. An answer typed in Facebook itself does not.

## 2026-12-28 — The measurer's visit: the client first, «Я на объекте», then the measurement

- Owner, 2026-12-28. A tap on a measurement in the calendar opens the project with the client's contacts, not the measurement window. «Я на объекте» comes before the measurement and does not wait for «Выехал». Only a separate button opens the window, and the window always leads back to the project.
- The stage «Замер» opens a card with the entered sizes; without sizes it offers «Добавить размеры».
- A booked visit is handed in only by a hand-in made after the booking. Sizes marked «со слов клиента», or a hand-in older than the last booking, never close it (`measurementHandedInAt`). Pay rules stay as they were.
- A visit booked without a name goes to the measurer while the team has exactly one. With several, the office chooses.

## 2026-12-28 — «Центр управления» is back as the place for outside services and their keys

- The owner asked for a separate owner-only section that manages only the outside services the company uses (Twilio, WhatsApp, Zadarma, Meta, Google Ads, Cloudflare, DigitalOcean, GitHub, Stripe and others) and the access of the assistants. It is not the CRM settings and not «Сервисы и агенты». The boards, the money figures, the server and the project map of the former screen do not return, and the three sections stay as they are.
- This changes the August 2026 decision to keep no keys on that page. A key is entered by the owner in the CRM form, checked by one read-only request to the service, and stored encrypted (AES-256-GCM, table `service_keys`). Only the last four characters are ever shown. A key never appears in the repository, the logs, an error, a chat or an answer of the assistants' connector. Passwords are still not stored.
- An assistant acts through the CRM server and never sees a key. Any change in a service, any spend and any message to a client still needs the owner's separate word. Keys that already stand on the server are shown as standing and are not replaced from the page. Banks and card issuers have no place here.

## 2026-12-28 — Metabase counts canonical CRM leads separately from ad credits

Use one pseudonymous row per lead with the CRM source, Pacific intake date, stage and verified outcome. Airbyte replaces the dedicated snapshot hourly so deletions, attribution corrections and sale retractions reach reporting even when the lead timestamp stays unchanged. Keep contact details, free text, click IDs and raw provider data in the CRM.

## 2026-12-28 — Owner home is the company pulse; manager home stays «Срочно сегодня»

- The owner asked for a KPI pulse on `/crm`. The owner sees period figures, break-even, funnel, missed manager work, low margin, the next 7–14 days, and the orders map. A manager still opens «Срочно сегодня». A missing source is shown as «нет данных», and ad CPL is shown only when ad spend rows exist.

## 2026-12-27 — Form fields have a clear border, tall height, and bold values

- Owner set the field look from his reference: 1px border (`#3f4f4b` or darker in the light theme, a visible light border in the dark theme), about 8px radius, solid field background, height 44–48px, bold value, bold label above the field, a clear chevron on selects, and secondary buttons outlined with the same border. `DESIGN.md` records this as the standard for every CRM form. This change applies it to the KP window inputs. Other forms follow in later changes.

## 2026-12-27 — KP «Состав» is one card per direction

- Owner picked the direction-card layout for the commercial proposal in both themes. Each direction is a bordered card with its own line table. The card header carries the direction name and subtotal on that direction’s tint, with the direction deep colour for the letters. The sticky total stays at the bottom of the window. The earlier review switch `?kpVariant=a|b|c` is gone. Prices and proposal logic stay the same.

## 2026-12-27 — DESIGN.md is the visual canon for every agent

- Owner asked for one written design rule that every AI working on this repo must follow. `DESIGN.md` records the already approved live look: light theme from PR #963 / release `v2026.12.25-2`, the existing dark `emerald` theme, solid neon strips, coloured status marks and cards, brand-green primary buttons, theme-aware modals, and the New Year logo snow without a hat.
- A new screen or modal follows `DESIGN.md` in both themes and uses the theme tokens. The KP window is the first modal brought onto that rule; other leftover blue or mint windows stay listed until their own change.
- `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/design.mdc` point every agent at `DESIGN.md`.

## 2026-12-26 — Private rates and historical recipient transfer evidence

The owner-only historical report can accept a private rate profile from the authenticated snapshot, without committing business rates to the repository. Material costs are based on reviewed roll measurements; installation is a single-dispatch scenario, not payroll accrual. Unknown extra expenses prevent a full margin. Recipient transfer evidence is a separate owner-only dataset with a unique reference, classification and source; bank funding is not an additional payment. Import does not change the primary workspace or trigger lifecycle effects.

## 2026-12-26 — Раскрой и смета по историческим монтажам

В проверяемой истории за 2026 год площадь стекла определяет базовую оплату монтажа. Стоимость плёнки считается по расходу рулона с припуском по калькулятору CRM. Отсутствующую площадь рулона нельзя заменить площадью стекла. Владелец уточнил закупку 14 mil до $2,50 за ft². Бригадная сдельная сумма делится между двумя исполнителями. Для Smart сохраняется минимум $400 каждому. Расчёт, отметка в заметке, назначение бригады и фактическая выплата имеют разные значения. Снимок не меняет зарплату, суммы договора и склад.

## 2026-12-25 — Выручка выполненных проектов и поступления

Для главной владельца, покрытия постоянных расходов и отчёта за период работа учитывается по фактическому монтажу или подписанию акта. Для закрытых заказов без обеих дат сохраняется запасная дата оплаты. Назначенный выезд и аванс по открытой смете сами по себе не закрывают работу. Поступления за период в обоих разделах берутся из одного финансового журнала. Это правила отображения, без пересчёта зарплат, изменения смет или создания операций.

## 2026-12-24 — Минимальная оплата Smart в исторической смете

По уточнению владельца минимум монтажа Smart составляет $400 на каждого монтажника. При равном делении сдельной суммы доплата равна разнице между $400 × число монтажников и $5 × площадь Smart в sq ft, если разница положительная. Доплата показывается отдельно. Для обычного заказа до 100 sq ft остаётся общий минимум $200 на бригаду. Сценарные суммы хранятся отдельно от фактических выплат. Неизвестные ставка и площадь не подменяются нулём.

## 2026-12-26 — A claim is added in the section «Рекламации», not on the project

- Owner, 2026-12-26. The project page and the entry card carry no claims block. A project with an open claim shows one line that leads to it in the section; a project without one shows nothing. «+ Рекламация» stands in the section and starts with a search for the project.
- The claim itself (statuses, act, SLA, roles, pay for the rework) is handled only in its card in the section. The claim data stays on the project as before.


## 2026-12-26 — An old TintWiz order is paid before this CRM

- Owner, 2026-12-26: the November orders are paid in full and the money of the older ones was received, except one client. A TintWiz import (`_importSource: 'wiz'`) finished before December 1, 2026 (Los Angeles) owes nothing, with or without an advance on record. One rule, `orderPaidBeforeCrm`; `orderDebt` and the server's receivables use it, a test keeps the two copies equal.
- No payment, date or method is invented and the orders are not rewritten, so income, profit and payroll of past months stay as they were. Such an order is not closed as «Оплачен».
- The owner returns a client who still owes with «Ещё должен» in «Ожидают оплаты» (`oldOrderStillOwed`). Client names never go into the code.

## 2026-12-26 — One period filter in every section, except the funnel

- Owner, 2026-12-26: «должен быть стандарт день неделя месяц год все… через стрелки… на всех уровнях кроме воронки». Every section with a period uses День, Неделя, Месяц, Год, Всё with arrows to the previous and next one. A new section takes `PeriodBar` (shell) or `crmPeriodBar` (working CRM) and adds no list or date inputs of its own.
- Borders are Los Angeles calendar days. The funnel gets its own filter later, on his word. The calendar keeps its own arrows. The installer's pay stays weekly.

## 2026-12-26 — A price is not a debt until the client agrees

- Owner, 2026-12-26. A client owes money only after they accepted the КП (status or online signature), paid an advance, or the installation is scheduled or done. A sent КП, a new project with a price and an estimate approved inside the company are not debts. Cancelled, lost, archived and unfinished historical projects owe nothing.
- One rule, `orderClientOwes`, decides it for every screen, total, board and message; `orderDebt` is zero without it. `src/features/owner/receivable.ts` is the server's copy, and a test keeps the two status lists equal. `orderAmountDue` stays the price minus the money received, for recording a payment before the client agrees.
- The current status decides, not a leftover acceptance date: a project moved back to the КП stage owes again only when its new КП is signed.

## 2026-12-26 — Light theme: light cards on the sea-view photograph; dark theme unchanged

- Owner: «убрал фон со светлой темы, а должен быть мой вид окна, который был». The light theme shows the same sea-view photograph as before 25 Dec behind the page: `bg-ocean` in /crm (no dark veil, phone included) and `crm-panoramic-reference` with a light veil inside the working CRM. Cards, menus, panels and the sidebar stay light with dark text; there are no dark blocks in the light theme.
- Owner, same day: «в светлой теме обзор тёмный, что за бред». The project overview («Обзор проекта») is dark only in the dark theme; in the light theme it has white cards and the normal card's light stage buttons.
- The dark theme keeps the ocean photograph, dark sidebar, and dark cards, pixel for pixel.
- The measurer and installer phone chrome keeps its light bars with dark letters in the light theme.

Replaces «2026-12-25 — Light theme is a light interface; dark theme keeps the ocean photograph», which took the photograph away from the light theme.

## 2026-12-24 — PWI Phone получает отдельный узкий ключ, «Не звонить» хранится по номеру

- Предложено в PR `claude/pwi-phone-connection`, действует после слияния. PWI Phone ходит только в `/phone-crm/v1/*` со своим ключом `pwi_phone`; ключ ассистента там не подходит, а этот ключ не открывает `/api/v1`. Ответы — без обёртки `{data,meta,errors}`: формат задан опубликованным договором PWI Phone.
- «Не звонить» относится к номеру, а не к карточке: отметка на одной карточке видна на всех с тем же номером. Отметки холодной базы не копируются, проверка читает их вживую. Если CRM не может ответить полностью, она отвечает ошибкой, и телефон не звонит. Отметка отдельна от ответа STOP на SMS.
- Клиенты и лиды видны в телефоне всем его сотрудникам; компании холодной базы не показываются и участвуют только в проверке «Не звонить». Переписка из PWI Phone в CRM не передаётся.

## 2026-12-24 — История касаний отделена от запуска продаж и рекламных событий

- Историческая сверка из старой CRM и телефонии является доказательной записью, а не ручным изменением этапа. Импорт только владельцем после точного сопоставления и предпросмотра; сохранение отдельным историческим ActivityLog. Не вызываются функции отправок, начисления платежей и рекламной конверсии.
- Фактический рабочий этап и подтверждение продажи остаются каноническими. Любое несовпадение контакта/объекта и непроверенный результат звонка остаются явной неопределённостью. Следующий шаг из истории — рекомендация, не новая задача или запланированная отправка.

This file records durable decisions. Current activity, blockers, and next steps belong in `PROJECT_STATE.md`.

## 2026-12-25 — Money is shown in three sections and counted in one place

- Owner, 2026-12-25 («Собирай» on the pictures). «Главная» answers what to do today, «Деньги» what we have and who owes, «Аналитика» how the business does. «Центр управления», «Счета и карты» and the owner's «Отчёты» are no longer separate menu items; their old addresses redirect.
- One rule for each figure, wherever it is shown. Came in: every client payment by its own day. Owed: `orderClientOwes`, the CRM's one debt rule, the same projects as «Ожидают оплаты». Bank: each real account once, also when the bank is connected twice. Payroll: the sum of «Зарплата» for this week with the carry-over. Spent: bank operations without transfers between own accounts. Profit: jobs finished in the period (`earningsOrderDoneAt`: installed or act signed, never a planned visit) minus their costs, salaries, advertising and office from the bank; unsorted operations are named, not guessed.
- «Динамика» by months and all history (`/crm/analytics/dynamics`) opens from «Аналитика», not from the menu, and takes money in from the same rows.
- A new screen takes a money figure from the `money`, `analytics` or `overview` model of `crm-shell-models.js`; it does not count it again.

## 2026-12-26 — The phone week is the computer week of cards, seven columns at once

- Owner, 2026-12-20: «неделя то 7 дней 7 столбов и в каждом столбе количество карточек»; 2026-12-26 he turned down a week like the day view, day columns that scroll sideways, and a grid by the hour («у нас дизайн карточный»). On a phone the week is the computer week brought over: seven day columns Mon–Sun on screen at once, each with its day, weekday and count on top, holding the same glowing CRM cards (kind dot and name, time, client, neon line). Only sizes and the layout change; people and address stay on the full card. Every role gets the same week. Owner, same day: «фон должен быть полностью цветным» — the phone week's cards are filled with their kind's colour, letters in the ink that reads at 5:1 or better, and (his «неоновые») glowing like the main screen's neon tiles: a fill brightening to the top edge, a pale glowing rim, a halo of its colour and a white glowing bar; the computer week, day and month keep their glass for now.

## 2026-12-26 — Owner and manager calendar map and districts

- Owner, 2026-12-26. The owner and manager calendar shows a dark emerald orders map and a «Районы» block. Marker numbers match the day cards. Districts use real project addresses, default to 12 months, and hide revenue when the manager cannot see money. QA, META TEST, and the owner's and Galina's client cards stay out of the district totals. If Google Maps cannot load, the calendar shows «Карта временно недоступна» and keeps working. The installer calendar stays the owner's screen with only his installs, as shipped in #980.

## 2026-12-25 — Installer calendar shows only his installs, filtered by work type

- Owner, 2026-12-25. The installer calendar has no consultations, measures or claims. It shows only that installer's installs. The filters are «Все», «Силикон», «Электромонтаж» and «Плёнка», counted by job: a job with several work types counts in each. Owner and manager calendars keep the previous kind tiles and legend.

## 2026-12-25 — Installer dock «Неделя» becomes «Зарплата»

- Owner, 2026-12-25. The installer phone tab is «Зарплата», read-only and only his own pay. It uses the existing payroll count: services, доплаты, «Ожидает закрытия объекта» on its own line, «К выплате» without those waiting amounts, «Выплачено», «Остаток», and a weekly history. Client prices and margin stay hidden. Owner analytics are unchanged. The old «Неделя» address still opens this salary screen.

## 2026-12-25 — The calendar and the projects board do not use the period and stage panel

- Owner, 2026-12-25. `/crm/calendar` keeps only «День / Неделя / Месяц» and the tiles «Все / Консультации / Замеры / Монтажи / Рекламации». The projects period, stage and tag panel is not shown there, and leftover query values such as `?tags=` do not hide visits.
- Owner, 2026-12-25. The projects board «Доска» is the standard funnel: toolbar «Доска / Список», «Ожидают материал», «Новый проект», and the existing columns stay. The same panel is not shown on the board, and leftover period, stage or tag values do not hide cards. The panel stays on «Список». This replaces the 2026-12-24 rule that the board shared that filter.

## 2026-12-24 — Projects list, kanban and calendar share one period and stage filter

- Owner, 2026-12-24. `/crm/projects` no longer uses the fixed chips «Сегодня / Вчера / Эта неделя…». The period is День / Неделя / Месяц / Год / Всё время, with arrows that step by that unit and a «Сегодня» reset. A project still counts on the day it was made, measured or installed.
- The same period and the stage chips КП / Замер / Монтаж / Завершение stay when the person switches Список, Доска and `/crm/calendar`. The choice lives in the URL and in this browser. «Закрыт без замера» and the existing project tags remain filters.

## 2026-12-23 — Installer crew pay is equal unless the owner turns the senior percent on (Owner)

- Owner, 2026-12-23. A service is split equally among the staff on it. The old senior percent stays in settings and stays off until the owner turns it on. The owner can add a named extra payment on the project card; cash already handed over is marked paid so the weekly payroll does not pay it again.

## 2026-12-23 — A calendar visit is a large card; only services of one project share a compact card

- Owner, 2026-12-23. In the day, the week and the list under the month a visit is a large card: time, type, the whole client name, the people and the address. When one project has several services on the same day, they stand together in one frame with the project, a compact row for each. Different projects of the day are never joined. A month cell keeps its short lines. This replaces «The calendar week shows each event as one dense row» (2026-12-22).

## 2026-12-23 — Direct paid messaging attribution (#936)

Count a paid messaging lead once, only when the signed provider evidence belongs to its creation receipt. Reused contacts retain their original attribution and consent. Count projects through explicit lead links. A form summary, a later phone match and a conversation metric cannot establish another direct lead. The advertised WhatsApp Business App and the Twilio bot have separate inbound routes. Only the existing Twilio route can answer through that bot.

## 2026-12-23 — Installer pay is quantity times the service rate times 1.0 or 1.2, split among staff on that service (Owner)

- Owner, 2026-12-23. Works, Today, Week, payroll, and the weekly statement use one share: quantity × the service piece rate × 1.0, or 1.2 when the order is complex or the windows are French, divided by the staff installers on that service. A service done only by a hired contractor is not installer pay. The same film is not paid once from the windows and again from a matching service line. «К выплате» waits until the act is signed.

## 2026-12-23 — Installer phone cabinet is Сегодня, Работы, Неделя, Календарь, Ещё (Owner)

- Owner, 2026-12-23. The installer phone menu is those five items. «Рабочий день» opens Сегодня. «Аналитика» is the weekly statement. The calendar is the same `/crm/calendar` as the office, with «Мои монтажи» on. A team-wide calendar switch appears only when the installer can actually see a teammate's install. Client money and phones stay hidden.

## 2026-12-23 — Team shows staff and outside workers from the existing contractor directory (Owner)

- Owner, 2026-12-23. «Команда» has two tabs: «Штатные» and «Внештатные». Outside workers are the same contractor records as «Подрядчики», not a second list. «Подрядчики» stays in the menu.

## 2026-12-23 — A new employee can be added without an email, and the create form starts on installer (Owner)

- Owner, 2026-12-23: he needs to add installers and the CRM would not let him. Email on a new employee is optional. If it is left blank, the login is `staff-…@rolanpro.internal`. The create form starts with the installer role checked. The role on that form is labelled «Монтажник».

## 2026-12-23 — Project overview rings count each service

- Owner, 2026-12-23. The project overview keeps the stage ring and the payment ring. Each service has its own ring: done quantity against the planned quantity, in that service's unit. The ring colour is the calendar work colour. Incomplete window sizes are a hint on the service card, not a separate ring.

## 2026-12-23 — Office origin is the Agoura Hills office, and the Hampshire street is not used

- Owner, 2026-12-23. The office origin is `5320 Derry Ave Ste N, Agoura Hills, CA 91301`, editable in Settings. `615 Hampshire Road Westlake Village CA 91361` must not be shown or used for distance. If no precise office is configured, the fallback is that Agoura Hills office.

## 2026-12-23 — Calendar visits use the Los Angeles clock, and a lead visit is not a kanban project

- Owner, 2026-12-23. The kanban shows projects only. A consultation or measurement that still belongs to a lead stays off the kanban, is marked as a lead on the calendar, and opens that lead. A real project with a scheduled visit stays on the kanban.
- Visit times are the office clock in America/Los_Angeles. The calendar does not follow a phone set to UTC. Rewriting times already stored is a separate data repair and needs the owner's yes.

## 2026-12-22 — A manager is paid from the gross profit of closed projects, with a higher percent for a met sales plan (Owner)

- Owner, 2026-12-22. From January 1, 2027: a base salary independent of projects, a percent of gross profit, and a higher percent of the whole month's gross profit when the month's sales plan is met. Sales are counted over the same closed projects as the percent («Вот эту формулу и фиксируем»). This replaces the plan in gross profit named earlier the same day. The figures are in the terms form and the employee cards.
- A project is closed when the installation is done and the client has paid everything. It counts in the month of the later of the two dates. Projects in progress are shown as expected, never as earned.
- Terms carry a start month. Earlier months, and projects paid in them, keep the terms they had.
- Rework that is not the manager's fault does not lower the profit his percent is counted from. The profit of the project and of the company always includes every cost.
- Only the owner says whose mistake it was (default, a setting). A closed project whose film or labour cost is missing waits for the owner before a percent is accrued (default, a setting).
- Sold projects with a margin under 20% and discounts over 5% are shown to the owner only. Nothing is blocked. Installer pay stays hidden from managers.
- Terms are set for each manager separately (Owner, the same day): his own base, percents and sales plan, from a named month, and past months are not recalculated. A manager's terms can also carry a percent of the gross profit of another manager's closed projects. The company pays it on top: it is not taken from the other manager's percent and does not count toward the plan of the one who receives it. Names and amounts are kept in the CRM employee cards, not here: this repository is public.
- A manager receives only his own pay terms and numbers. The server removes other people's rates, salaries, bonuses and payouts from what it sends him, and only the owner records payouts.

## 2026-12-22 — Voice and photo measurement stays a draft until confirmed

- Owner, 2026-12-22. Dictation, typed notes, or a photo can propose measurement rows. Those rows stay a draft until a person confirms them. Existing windows are not overwritten. The switch ships off. The AI connector can create the same draft and cannot confirm it.

## 2026-12-22 — Installer geofence stays off until the owner turns it on

- Owner, 2026-12-22. Start and finish on a job are allowed only within the configured radius, default 1 mile, and the server repeats the check. The switch ships off. A manager or the owner can close a session outside the radius with a required reason. Hours are start to finish. Pay still waits until the act is signed.

## 2026-12-22 — Contractor analytics reads project costs only

- Owner, 2026-12-22. A contractor page lists works done: date, project, service, and amount, with paid and owed, for a week or a month. Hired pay stays a service cost and does not enter staff payroll.

## 2026-12-22 — A service executor can be staff or a hired contractor

- Owner, 2026-12-22. Each service keeps its date and one or two executors. Hired contractors are chosen in the same picker as staff, from the contractors directory, with an optional trade filter. Their pay stays a service cost and does not enter staff payroll. A contractor record has a name, company, phone, and trade; email is optional.

## 2026-12-22 — Dark modal tables keep light text

- Owner, 2026-12-22. In the dark theme, text in a modal table and on the employee payroll tiles is light (`#E8F5EF`, muted `#B9D3C8`) on the dark panel. A CI check fails when painted text on the payroll page or in the employee card is under 4.5:1.

## 2026-12-22 — AI assistants connect through one MCP address, off until the owner turns it on

- Owner, 2026-12-22. ChatGPT, Claude, and Grok Bot use ` /api/mcp`. ChatGPT and Claude sign in with OAuth 2.1, PKCE, and dynamic client registration; the owner approves with the CRM owner account. A CLI or bot can use a static bearer token. Tokens are stored hashed. The owner sees each client, its scopes, and the last use, and can revoke it. The switch starts off. The connector cannot message a client, move money, or delete records.

## 2026-12-22 — Payroll opens on the Los Angeles week

- Owner, 2026-12-22. Staff are paid weekly. The payroll page opens on Monday–Sunday in America/Los_Angeles. Each employee shows the amount due, the amount marked paid, and the unpaid balance from earlier weeks. The owner can mark a week paid and undo that mark. The mark is an audit record and does not move money.

## 2026-12-22 — The calendar week shows each event as one dense row

- Owner, 2026-12-22. A week event is one row of about 28–32px: a colour stripe for the type, the time, a short type label, and the client name. Crew appears only as initials. The address, full crew names and the type are in the hover tooltip. A tap opens the project and returns to the calendar. An empty day shows no placeholder. The filter tiles stay as they are.

## 2026-12-22 — KP automatic costs stay behind an off switch

- Owner, 2026-12-22. Film, installation payroll and small consumables can be shown as read-only lines on the КП, with one-off costs added by «+ Расход». The switch `settings.automations.kpCostAllocation` stays off, so the current cost boxes remain until the owner turns it on.
- The small-consumables rate is purchases of the last 3 months divided by sq ft installed in those 3 months. Silicone stays a material of its service. Under 50 installed sq ft the manual rate is used. These purchases are not written off on each project.
- The internal margin is price minus direct costs, minus 25% tax on a positive remainder. Under 20% is shown in red. The client never sees this block. Blocking a send stays with the separate margin switch.

## 2026-12-22 — A staff preview of a КП cannot approve, sign or pay for the client

- Owner, 2026-12-22. When a signed-in employee opens the client link, the page says «Предпросмотр — так увидит клиент». Approve, signature and payment stay visible and do nothing. The visit is not counted as the client opening the КП.
- The public approve, selection and payment requests from that staff session are refused and logged. Only the client, without a staff session, can approve from the link.
- The CRM action «Клиент уже согласен» stays a separate signed-in staff step. It is not the client page.
- The proposal footer phone stays (424) 325-0512.

## 2026-12-18 — The client approves a КП without signing; the deposit is 10% or 50%; an unpaid approval expires after 5 days; every КП carries its cost lines (Owner)

- Owner, 2026-12-18 (calls). The client page shows no signature; «Approve» goes straight to the deposit. The signature returns with `PROPOSAL_SIGNATURE_REQUIRED=true`.
- Reminders and annulment apply only to КП approved from 2026-12-18, midnight Los Angeles (`PROPOSAL_DEPOSIT_WAIT_SINCE`), so the first run after the release does not annul older approvals that may have been paid outside the CRM.
- A КП that owes nothing up front (project terms «after completion», deposit received or waived, or the КП made with «after completion» or financing) never waits for a deposit. Only the newest КП of a CRM project waits: a new version has its own deal, so «newest» is counted across the project's `legacy_order_id`.
- The manager picks a 10% or 50% deposit per КП, by agreement with the client; 50% is the default. A residential job still keeps the California ceiling (10% or $1 000, whichever is less).
- An approved КП without the deposit is tagged «Одобрено, ждёт аванс». It stays valid 5 days from the approval (a setting); the client gets reminders; then the КП is annulled and the manager gets a task to make a new one, because terms may change.
- Before a КП goes out the manager fills Доставка, Расходники, Парковка and Выезд (zero allowed; «Прочее» optional). They are internal project expenses, never shown to the client, and feed the project's cost price and profitability. No KPI is built on them.

## 2026-12-15 — Residential verified website phone inquiries

Sales-confirmed first inquiries and recovered missed calls share one original
lead transaction. Only newly signed Residential website-pool receipts with a
matching production click qualify. Keep raw CallRail reporting, form and
direct-ad acquisitions, proposal events and sales distinct. The new action
uses one click identifier without contact data, and respects the CRM's
existing delivery controls. An ambiguous result requires individual review.

## 2026-12-15 — After the contact, the existing direction window; the implementation stripe stays off the screen

- Owner, 2026-12-15. Creating a project saves the contact, then the project opens on the direction cards. A card opens that direction’s own window, the one the CRM already uses for its services. The short form does not keep a second service menu.
- The yellow «Режим внедрения» line is not shown. The mode is not turned off: checks, client messages and stock follow it until the owner switches it in «Настройки».
- New Year on the logo is snow falling over the letters. There is no cap. The existing «праздничный логотип» switch turns the snow off.
- A live project does not leave «Новый» until every service has a size (width, height and count, or a quantity already typed). The missing lines are named. A measurement visit stays optional and a later visit overwrites those numbers. «Проект задним числом» is the existing completed-project card and does not require sizes.

## 2026-12-15 — A new project asks for the contact, the type and the source; a permanent company can fill its own card

- Owner, 2026-12-15. The short form does not save until it has a first name, a last name, a phone, an email, a project address, B2B or B2C, and a source. Each missing field is named under that field.
- A permanent B2B client gets a link. The client opens it and types the company. That writes the same client card. It does not send mail or SMS, and it is not the full client portal. The portal people already open (`#/account/…`) stays the read-only chronology.
- A project made from a website request, a call or WhatsApp keeps that source. Older projects keep the source they already have.
- Owner, 2026-12-15: services are chosen as cards, direction then service then film, and the size and price are typed on that same form. A measurement visit is optional. The line is the existing quick line, not a second price list.

## 2026-12-15 — The office cluster is one compact row, and the sidebar has no light streaks

- Owner, 2026-12-15, from the live screen signed in as a manager. Weather, Los Angeles time, the workday, messages, the bell and the name sit on one row. On a computer the buttons are smaller so the row stays short. On a phone the row stays one line: the weather mark and degrees, the bell and the photo. The clock and the workday label stay off that phone row so it still fits.
- The diagonal light under the menu is not part of the sidebar. The menu background is the plain dark green.

## 2026-12-14 — The top bar shows the office weather, Los Angeles time, and the workday

- The shared /crm bar shows Agoura Hills weather in °F from Open-Meteo (no key, cached 15 minutes on the server; hidden if the request fails), the America/Los_Angeles clock, and the manager's day from 08:00 to 17:00 Pacific (`OFFICE_HOURS`). One weather request per visit. On a computer the full bar sits with the bell and the name. On a phone the one-row bar stays (menu, logo, search, bell, name); only the weather icon and degrees stay in that row.

## 2026-12-14 — A new project from /crm is the short form

- Owner, 2026-12-14, from the live iPhone: «Создать проект» hung and then opened the old intake window, and /crm/projects showed only the ocean photo. The short form (name, phone, address, source, service) opens in the shell and saves one project into the same workspace the working CRM uses. It does not open /legacy-crm and does not notify the client. The working CRM frame stays parked off the screen until a section or a project card needs it.

## 2026-12-14 — Release 1 shell is the ocean interior on the existing /crm frame

- Owner approved the December 13 redesign for implementation on the CRM that is already running. Release 1 changes the shared frame and the main screen only. Sections keep their actions and data; they pick up the frame (sidebar, top bar, background, type).
- One top bar replaces the per-screen strip «role · ROLANPRO / section / subtitle». Search, unread messages and the bell stay the working CRM's own counts and matches. The holiday mark follows the Los Angeles calendar (nearest holiday) and can be turned off on the device.
- The main screen does not invent figures. A margin column appears for the owner only when the existing order economics returns one. Directions are the real revenue split. Installs are the real dates. Reviews and Academy stay in the menu and leave the main screen.
- KP templates, integrations, the implementation-mode banner and phone numbers are unchanged. The release is one PR; rollback is not merging it, or the numbered rollback after a later merge.
- Owner, 2026-12-14, before deploy: one of each chrome control. A redrawn screen does not also link to the old copy of itself. The new-project form does not keep the old title strip or a second create button. The frame scrolls once (the page, or the embedded section), not the window and the menu together.
- Owner, 2026-12-14: one interface. Creating or opening a project stays on its /crm address inside the shell. Mail, the bank, and the control center open from the same menu without leaving it. The Plaid return address stays /legacy-crm/bank/oauth because that URL is registered with the bank. KP generation is unchanged; a canonical proposal editor opens in the same frame.

## 2026-12-11 — Every CRM update is a numbered release with one-step rollback

- Owner, 2026-12-10, as a standing rule. A release is a commit merged into `main` and deployed by the deploy workflow; it gets a number `vYYYY.MM.DD-N` (Los Angeles date) and a GitHub Release once the server confirms it serves that commit.
- The server keeps the last built releases (3 by default). Rollback switches to a kept release through the watcher and the port switch: no rebuild, no migrations, no database change. The commit production went back from is held until a newer commit reaches `main`; the fix goes forward through a new PR.
- Migrations stay additive (expand, then contract in a later release) so a rollback is safe. A rollback past a migration that drops, renames, retypes, or makes a column required stops unless forced. Restoring the database from the pre-migration backup is the owner's decision, never automatic.

## 2026-12-10 — Website service-text consent belongs to a request and phone

Store a signed receipt for the approved service SMS disclosure on the original website lead. The website grant applies to that request and number. General client communication permissions, marketing, automated calls, and advertising matching have independent purposes. An edit, duplicate or note cannot change the receipt. A new checkbox selection never overrides the sender’s recorded STOP. A separate pair of normalized phone hashes maintains the advertising exclusion through CRM contact deletion or merging.

## 2026-12-10 — The measurement module is the measurer's; everyone else types the client's sizes

- Owner, 2026-12-10. Replaces «one measurement window for every role» (Owner, 2026-10-24) in what people see: the code stays one window, but only the `measurer` role gets the module (steps, on-site fields, visit buttons, confirming exact sizes). A manager and the owner get the short form «Размеры от клиента».
- Who made the measurement is recorded on the project (`measurementBy`: `survey` | `client`) and payroll follows it: a measurer on «фикс за заказ» earns the measurement only when it was made on site. Projects measured before this decision are counted as before.

## 2026-12-10 — Automatic follow-up texts to a lead and their limits

- Owner's position (2026-12-10): leads from the website form and from Facebook lead forms left their number themselves and the forms carry the consent. In code the first SMS to a website lead follows the signed consent receipt of the request (the entry above); Facebook lead-form and Messenger leads are texted as before.
- Automatic texts to a lead keep these limits in code: 8:00–20:00 Los Angeles for follow-ups, at most 3 «missed call» texts per lead and not more than one in 20 hours, every follow-up carries «Reply STOP to opt out», and nothing automatic is sent after a STOP reply. A follow-up text goes only to a lead who already got the first SMS or texted us himself.
- A client's SMS reply that names a time is a consultation: the task goes to the first-contact person from «Ответ новому лиду» at exactly that time, and the client gets the time back.

## 2026-12-10 — The Telegram bot token lives on the server

- The team's bot token is entered once by the owner in CRM settings and stored encrypted in `telegram_settings`; it never reaches a browser. The working CRM sends Telegram messages through `/api/v1/telegram/send`, which writes only to chats linked to employee cards.
- An employee links himself in the bot with «Отправить мой номер»: the phone Telegram vouches for is matched to the phone in his CRM card. A forwarded contact or a group chat links nobody.

## 2026-11-29 — Production releases switch behind a port switch, not by stop-then-start

- nginx keeps proxying to port 3000, which is now held by `deploy/port-switch.mjs`; Next.js releases listen on 127.0.0.1:3001/3002. A new release must be healthy on its own port before traffic moves; the old one stops after a 10 s drain. No nginx change.
- The file `/home/runcloud/.rolanpro-crm-upstream-port` is the record of the active release port; without it the watcher falls back to the previous layout (release directly on 3000).
- Anything that needs the CRM process itself (diagnostics, health checks) should check the release port; port 3000 answers through the switch.

## 2026-11-19 — Facebook qualification and website click matching

The first new explicit qualification or first sent proposal now qualifies a lead once for Facebook. A proposal keeps its stage receipt and a sale still requires a verified positive value. Previously recorded proposals are not replayed. Website click matching uses the signed original acquisition, recorded advertising permission and the existing send-time consent check. Google uses its configured qualification rule.

## 2026-11-17 — Approved CRM CAPI activation after deployment acceptance

- The owner accepted the existing one-event Meta API receipt and persisted fixture `test_accepted` as sufficient provider validation for this activation if the exact row remains absent in Events Manager. Deployment checks must pass first; no additional synthetic event or live fixture replay is authorized.
- Normal delivery explicitly includes the two existing, never-attempted native-Meta queue entries and future eligible stage events. Preserve original event IDs/timestamps and all consent/source/value checks; no manual flush, historical replay, advertising-goal change or customer contact is implied.
- These later owner approvals govern the initial activation following PR #560. API acceptance still does not establish Meta matching, attribution, training eligibility or a counted ad conversion.

## 2026-11-17 — Lead classification and advertising feedback use verified outcomes

- Owner requested the lead lifecycle and explicitly included CRM-to-Meta CAPI delivery. Lead stages remain canonical PostgreSQL pipeline references. Managers may mark contact attempts, contact, qualification, disqualification, loss and spam; negative outcomes require a saved reason. Closed leads remain filterable with their history.
- Creating a project records `PROJECT_CREATED`, not qualification or a sale. Appointments and proposals retain their workflow evidence; converted requires the existing positive-value verified sale event. Retraction displays the lost outcome without deleting sale history. Manual changes cannot fabricate those automatic milestones or overwrite a recorded sale.
- Google keeps its existing configured qualification rule and separate upload/live gates; explicit `QUALIFIED` is an additional selectable rule. Meta captures stage history in its own durable outbox with stable IDs, original timestamps, consent checks and separate test/live acceptance. Negative stages never emit positive conversion events.
- Native instant-form feedback uses Meta's CRM payload and existing native lead ID. Ordinary website/phone CRM stage changes use `system_generated` with recorded advertising consent and hashed matching, without claiming another website submission or phone call. No advertising consent, provider success, training eligibility or ad goal is inferred from a lead label.
- This implementation is delivered through PR #557. Merge/release and Meta dataset/token activation remain separate reviewed steps; no production records or live advertising configuration are modified by this task.

## 2026-11-15 — Full legacy renders preserve the real viewport; transient saves retry

- The responsive application has two canonical scroll owners: `.app-content` on desktop/tablet and the document viewport on narrow mobile. Any full `render()` must capture and restore those owners through the shared render-continuity layer; feature buttons must not implement their own scroll patches.
- A temporary network failure or deployment restart is not a completed save. The browser retains the workspace, retries the same canonical server save with bounded backoff, retries immediately when connectivity returns, and blocks live pulls or release reloads until the server confirms it.
- Business data remains server-authoritative. The retry mechanism does not introduce another project store or bypass revision/conflict merging.

## 2026-11-15 — Automatic client notifications can be muted per Project

- While Rolan PRO operates two CRMs, one Project may explicitly set `clientNotificationsMuted=true` to prevent duplicate automatic customer communication.
- The flag belongs to the Project, not the Client. The same Client may have an ordinary Project with automation enabled and a transferred Project kept silent.
- The mute covers background status notices, scheduled consultation/measurement/installation notices, completion notices and follow-up rules across SMS/email. It does not suppress staff notifications or an explicit manual send by an authorized manager.
- Missing or `false` means the existing behavior: automatic notifications remain enabled. Every change is written to the Project timeline; no existing Project or Client record is rewritten.

## 2026-11-14 — Historical completed projects use service facts and one financial total

- A completed historical Project is one business container with many service rows. Each service row owns its offering, warehouse material/supplies, quantity, start/end dates and crew; Project start/end are the earliest service start and latest service end.
- Customer revenue has one source. In automatic mode it is the sum of service rows. When the known final Project total is entered manually, the system distributes it into the rows and derives their unit / sq-ft prices; it never keeps a disconnected second total.
- Installer payroll does not follow the customer price. It remains the service work rate × quantity × the Project complexity multiplier, divided by the assigned crew, plus the existing senior/minimum/travel rules. Warehouse material, direct expenses, payroll and profitability continue through canonical calculation functions after owner closure.
- A manager may save an unfinished historical draft. Only the owner closes it into warehouse/payroll/analytics; until then it is excluded from those financial rollups.

## 2026-11-15 — Measurement mode belongs to a service, not to the project

- One Project may mix calculation modes: each sized service chooses either **Quick** (film + total sqft + price/sqft) or **Detailed** (the existing Service → Room → Window measurement).
- A quick line is scoped by `offeringId`. Detailed windows suppress only the quick line of that same offering; a window from another service never removes it.
- `projectLines` remains the one commercial projection. The same active quick and detailed rows feed project revenue, warehouse material cost, installer pay, approved estimate and proposal. Do not create a second calculator or proposal total.
- Detailed film selection keeps the existing inheritance order: service default → room override → window override. Quick mode stores one film on its service line.
- Historical imported quick projects remain compatible. This decision requires no schema migration and does not rewrite existing projects.

## 2026-11-06 — Review public Meta form scope in Git

The approved Meta form IDs are public deployment configuration in
`.github/workflows/deploy-production.yml`. Version the four verified forms there
so the old protected form-list value cannot overwrite a runtime repair on deploy.
App secrets, verification token, Page access token and Page ID retain the existing
protected-setting flow. Future form additions and removals require a reviewed PR.

## 2026-11-05 — A service may link films of any catalog category

Owner decision (Zufar, 2026-11-05): the materials of a service are chosen from
the whole film catalog, not only from the service's own direction — frosted
film lives in the Decorative category and is sold under Privacy too. This
replaces the "same direction only" rule of 2026-10-26 for directory links on
both the legacy page and the server (`service-solutions.ts`). The direction
still defines the default pool: a service WITHOUT explicit links offers the
films of its own direction; a service WITH links offers exactly those, whatever
their category, and any linked film may be the default. The directory editor
lists the own category first and the rest under «Из других категорий».

## 2026-11-04 — Dedicated signed CallRail ingress

Use a dedicated Cloudflare Worker custom domain for CallRail callbacks so a
website-origin route cannot silently consume the POST. Forward original bytes
to the existing HMAC/company-authenticated CRM receiver, with the same fixed
host/path/body bounds and no caller-data logging or storage in the relay. A
scoped BIC exception may admit non-browser POSTs at that path; it never replaces
CRM authentication. Keep the apex handler only as a guarded compatibility path.

## 2026-11-04 — Dedicated Meta instant form delivery into canonical leads

- The user chose direct Meta → RolanPRO CRM delivery without Zapier and a separate app named **RolanPro Lead Sync**. Do not reuse PWI Ads MCP or the owner’s Messenger app for this connection.
- Receive signed, Page/form-scoped `leadgen` notifications; retrieve answers with a server-only Page token. Reuse PostgreSQL Lead, ActivityLog and the acquisition ledger with stable provider identity, transaction deduplication and the existing New Leads inbox. No parallel lead store or new CRM shell.
- Preserve original service answers and ad attribution. Form receipt alone creates no booking, qualification, SMS, conversion or advertising-consent grant. All campaigns stay paused while media is pending.

## 2026-11-01 — Project cashier treats the service as the film line and combines film + add-ons

- The visible project cascade is **direction → film line / primary service → compatible film and add-ons on one screen**. A generic intermediate shelf such as «Плёнка / Подготовка / Доступ» is not part of the business model.
- Size-free work such as silicone, access, removal and electrical work is not presented as a film line when that direction has sized film services. It appears beside the compatible film models as a selectable add-on. General work may still be sold alone under «Общее по объекту».
- Explicit service-to-film links remain authoritative. For historical empty links, the cashier may narrow an existing catalog family by the service name (for example `Magnetron` → Magnitronic Solar Prime SP-5%, SP-15%, SP-20%, SP-35%, SP-50%, SP-70%); it does not create another catalog, price, material or payroll formula.

## 2026-10-29 — Owner-authorized live uploads may stay enabled with an empty queue

- After access and destination preparation, the owner explicitly requested enabling uploads and completing the integration. An empty conversion queue alone is not a reason to keep authorized live delivery paused: the existing consent, attribution, milestone, destination and retry gates continue to govern future genuine events, with both environment and stored settings explicitly in live mode.
- Never fabricate enquiries, attribution, business milestones or conversion events to demonstrate delivery. Live enablement, natural worker activity, Google acceptance and Google matching are separate evidence states; record an unexercised provider path accurately while allowing genuine eligible events to arrive.
- This activation does not enable Customer Match or change campaign goals, budgets or bidding. The owner reviews real outcomes and stage deduplication separately before any bidding-goal change. Earlier implementation-only and paused snapshots remain dated history; this later explicit owner authorization governs the live-mode choice.

## 2026-10-29 — Website follow-ups stay on the original lead

- The owner requested complete quote delivery, including customer corrections and callback requests after the first website submission. Original POST identity and acquisition remain immutable. Signed PATCH follow-ups use stable event UUIDs and ordered per-submission revisions, with durable receipts in the existing ActivityLog; no second lead, project or money ledger is created.
- Contact changes are allowlisted; existing staff notes, consent, acquisition, assignment and pipeline stage are preserved. Customer history is projected separately into the existing role-scoped lead inbox and converted project card. A requested callback does not schedule an appointment or qualify a sale. Missing initial delivery and revision gaps retry; conflicting immutable events require review.
- Protocol and rollout order are documented in `docs/WEBSITE_LEAD_FOLLOWUPS.md`. This implementation is for normal PR review; it does not deploy or change production records/provider state.

## 2026-10-28 — Dynamic payroll settlement before ROI confirmation

- Earned commissions and unstaged per-square-foot obligations keep campaign ROI unknown until the OWNER separately reviews their settlement in the existing payroll module. The report does not introduce another pricing formula or editable payroll ledger. Its control reuses the active payroll calculator, refuses outstanding balances, and records only owner attestation metadata against current source facts. Later job, pay configuration or pricing changes invalidate that attestation and the cost review. Fixed-per-job obligations accrue directly from existing completion events and reconcile against the same worker's unstaged payments.

## 2026-10-26 — Google Ads acquisition, cash reporting and verified delivery

- Original account/campaign IDs and click IDs belong to the acquisition touchpoint; a project carries its canonical lead into the Deal. Another customer's/job's contact match or a later direct visit must not replace that source. Managers cannot replace an established lead or reuse a lead bound to another active/archived project. Owner-reviewed call-tracking evidence may supply a missing original project attribution.
- Campaign reports run on the server and separate accounts/currencies. The default acquisition cohort matches the script's previous 30 completed Pacific days. Its jobs' net receipts and actual direct costs accumulate afterwards; this is distinct from Google's conversion-date report and the signed/approved booked sale value uploaded for bidding.
- Profitability uses existing job receipts, warehouse issues, payroll and expenses. Direct-cost ROI remains unknown until work/cost facts are complete and the owner reviews completeness. A fingerprint of those facts invalidates the review after costs change. Ambiguous bank payments require an explicit link to an existing expense or designation as a separate cost. This adds audit metadata, not another editable money ledger. Overhead and taxes are excluded explicitly. Archived projects preserve their financial history; archiving alone never retracts a sale.
- The saved paid-without-online-proposal acceptance is a valid sale only with a paid deposit and approved positive amount. Stage labels alone never create a valueless sale. Repeated reconciliation and a later canonical Deal reuse the same business event; refunds/cancellations use immutable adjustments.
- Late configuration must reconcile delivery for already recorded corrections. A correction keeps its first saved delivery destination across retries and settings changes. Verified owner attribution may fill missing links on an existing outcome and retry never-submitted identifier suppression, without replacing original provenance or creating another sale.
- Google live delivery requires explicit false validation flags in both environment and database. Destination changes reset validation. Status-check failures back off the existing request instead of resending it, and cannot monopolize the queue. Unknown consent remains unknown; Customer Match retains its separate eligibility/terms gates.
- An explicit stored CRM upload setting takes precedence over the legacy environment upload fallback in every outbound worker. Owner pause must stop new queued uploads even when the environment upload flag is true; only absent settings use the fallback. In-flight requests are not recalled.
- This decision authorizes implementation for PR review only; it does not deploy, activate live conversion uploads, change bidding goals or grant provider access.

## 2026-10-25 — Service email needs an opt-out, not opt-in consent

- Automatic client emails about the job (measurement booked, KP, payment, installation) go to every client with an email address unless the client asked not to get them (`emailOptOut`). Before this, a default-off «Согласие на Email» checkbox silently skipped 30 of 32 emails.
- SMS still requires recorded consent (`smsConsent === true`).
- Client forms show «Не присылать письма» instead of «Согласие на Email». The old `emailConsent` field is left in records but no longer gates sending.

## 2026-09-30 — Client identity, correspondence, objects, and portal access are separate concerns

- A client card represents one person or company. B2C stores first/last name; B2B additionally stores company, company type, representative, and job title.
- Legal and mailing/correspondence addresses belong to the account. Project/service addresses belong to the client's reusable address book; one account may have multiple objects and one primary object.
- A company is not automatically a permanent partner. Partnership remains an explicit relationship choice.
- A client or partner cabinet is optional. Owner or Manager must create access deliberately; the link carries a high-entropy per-client token and can be reissued or revoked. A client ID alone never grants cabinet access.
- Cabinet chronology is a read-only projection of the existing Project/order timeline. It is not a second history store and must never expose internal material cost, payroll, profit, margin, or company accounting.

## 2026-08-24 — One cross-device source of truth

- GitHub repository `zufarataev-code/Rolan-PRO-CRM` is the shared project source.
- `main` is the only canonical code branch and the only production deployment source.
- `PROJECT_STATE.md` is the required live handoff for devices, chats, agents, and contributors.
- Chat history, agent memory, browser state, and unpushed local branches are not authoritative.
- Every task uses a short-lived branch and records its exact handoff in `PROJECT_STATE.md`.

## 2026-08-24 — One CRM data source

- PostgreSQL is the only target source of CRM business data.
- Browser/local storage may be used only as a disposable cache, never as an independent record store.
- Legacy `LegacyWorkspace.payload` data must be mapped and migrated before legacy write paths are disabled.
- Existing customer and order data must be preserved and verified during migration.

## 2026-08-24 — One operational workflow

- Canonical lifecycle: `Deal -> Consultation / Survey -> Measurement -> Proposal -> Agreement / Deposit -> Project`.
- There will be one active editor for measurement, one for proposals, and one Project record.
- Public/print proposal views are outputs from the canonical proposal record, not separate proposal engines.
- Legacy duplicates become read-only before removal.

## 2026-08-24 — Financial visibility

- Surveyors and installers must not see project totals, selling prices, costs, margins, commissions, or other financial data.
- Authorization must be enforced by server responses, not only by hiding interface elements.

## 2026-09-01 — Credential-bound sessions and one-time password recovery

- Authenticated sessions are bound to the user's current canonical email and a one-way fingerprint of the current password hash.
- Changing the user's password or login email invalidates every previously issued session automatically.
- An authenticated password change issues exactly one fresh session for the new credentials so the employee can continue working without preserving older sessions.
- Password-reset links are bound to the current user ID, email, and password hash and are consumed with an atomic compare-and-swap database update.
- Concurrent reuse of one reset link must have at most one successful password change; all later or racing attempts fail as already used/invalid.
- These rules were introduced by security hotfix PR #99 after the post-merge review of PR #98 identified session-revocation and concurrent-token-consumption P1 findings.

## 2026-09-01 — One canonical service price list and role-safe planning

- PostgreSQL `ServiceType` and `ServiceAddon` records are the only canonical price list for calculator and proposal flows; the legacy CRM links to this editor instead of creating another pricing store.
- Owners and managers may add services and change customer-facing prices. Only owners may view or change material costs, installer rates, block costs, company overhead, target profit, and margin assumptions.
- Break-even is a planning forecast, not cash truth. It is calculated from monthly overhead, average catalog contribution margin, average deal value, and lead-to-deal conversion.
- The manager receives actionable revenue, deal, and lead targets without receiving internal cost fields. The owner dashboard receives the full financial signal.

## 2026-09-02 — Installer daily operations and explicit work tracking

- The installer application is a role-specific workspace inside the canonical Rolan PRO CRM, not a second CRM or a downloadable HTML file.
- PostgreSQL stores installer shifts, work minutes, mileage, job-linked payroll accruals, and work-location history.
- Payroll accrues when an installer job is completed, using the job's sqft, saved installer rate, and complexity multiplier. Accrued and paid remain separate states.
- Precise location tracking is explicit and work-bound: the installer enables it when starting a shift, it stops when the shift ends, and the interface states that the app must remain open. Hidden continuous off-shift tracking is not permitted.
- Installers may see only their own work history and own payroll accruals. Owners and managers may see current team work status and the last consented work location; customer prices and company margin remain hidden from installers.

## 2026-09-02 — One owner/manager interface

- This decision supersedes the UI-routing part of `One canonical service price list and role-safe planning`: the canonical PostgreSQL price list remains unchanged, but owner and manager pricing no longer opens a separate modern shell.
- `/legacy-crm` is the single owner/manager operating interface while legacy business records are being migrated. Canonical PostgreSQL modules must open as sections inside that interface, not appear as a second CRM.
- `Услуги и цены` and `Монтажники сейчас` render inside `/legacy-crm`. Old direct modern-shell URLs redirect to the matching section of the main CRM so bookmarks do not break.
- Removing a duplicate interface must not delete canonical PostgreSQL pricing, payroll, installer, or planning data.

## 2026-09-02 — One CRM interface for every employee role

- This decision extends and supersedes the role scope of `One owner/manager interface`: `/legacy-crm` is the single visible Rolan PRO CRM namespace for owner, manager, surveyor, and installer.
- Surveyors work at `/legacy-crm/survey`; installers work at `/legacy-crm/installer`. Old `/survey` and `/installer` links are compatibility redirects and must not present another CRM shell.
- One interface does not mean one unrestricted payload. Owner/manager may load the legacy operating workspace; field-role pages continue to read only their assigned PostgreSQL records through server-enforced role filters.
- Surveyors and installers keep their focused mobile workspaces and must not receive customer prices, company costs, margins, or the complete legacy workspace payload.
- All role workspaces use the same Rolan PRO identity and primary CRM visual language so an employee never appears to enter a different product.
- Implemented and released by PR #110 (`codex/one-crm-all-roles`).

## 2026-09-02 — Voice input belongs to the future agent

- The standalone floating `Голосовой ввод` control is removed from the legacy CRM and every modern employee page.
- Voice interaction may return only as part of the unified CRM agent, with a clear workflow and permissions, not as an unrelated global microphone button.
- This does not remove Google Voice telephony, call history, or the customer-facing Smart-film `Voice Control` service; those are separate business capabilities.
- Implemented and released by PR #112 (`codex/remove-voice-button`).

## 2026-09-02 — Field roles use the actual CRM shell, not a look-alike

- This decision supersedes the route/UI part of `One CRM interface for every employee role`: putting a second React shell under an address beginning with `/legacy-crm` does not make it the same CRM.
- Owner, manager, surveyor, and installer all enter the actual `/legacy-crm` document. The separate surveyor and installer page trees and their role shells are removed; every old nested employee URL is only a compatibility redirect to `/legacy-crm`.
- Field roles receive a server-generated subset of the legacy workspace containing only explicitly assigned orders, their linked clients, and operational reference data. Customer prices, payments, costs, margin, company finance, unrelated customers, and other employees' compensation are removed before the response leaves the server.
- Field saves may merge only operational order fields such as measurements, status, technical notes, photos, checklists, and installation timestamps. They cannot overwrite assignments, customer price, payment data, or the full workspace.
- Canonical PostgreSQL work-session, mileage, opt-in location, and installer payroll history stay available as the `Рабочий день` section inside the real CRM; removing the duplicate interface does not remove those records or capabilities.

## 2026-09-04 — Sales closes before the operational project is launched

- This decision refines and supersedes the old mixed sales/operations lifecycle. A lead/deal remains a sales object while the customer is being estimated, surveyed, quoted, followed up, or nurtured. Operational project statuses do not continue the sales pipeline.
- The fast service calculator is a sales tool. Saving a quick estimate does not create a `Project` and does not assign a project number. A manager explicitly converts an estimate/survey into a Proposal when it is time to send a formal quote.
- The canonical sales close condition is BOTH: the client has signed the Agreement AND the required Deposit has been recorded as paid. At that point the Deal becomes `CLOSED_WON` and the manager receives the explicit next action `Запустить проект`.
- Creating a `Project` is an explicit operational launch after the sale is closed. Only this action creates the `PRJ-...` project number. Customers who are still thinking remain in sales/nurture statuses and retain follow-up tasks instead of appearing in Projects.
- One Project may contain multiple operational phases. Each phase has its own planned date range, client-confirmation state, services/positions, crew, and one or more installers. A single Project is not limited to one installation date or one service date.
- The public customer package is one canonical Proposal output, not separate document engines. The client receives one link/package containing the commercial proposal, agreement/signature flow, approved warranty terms, and payment instructions.
- Preferred payment methods are Zelle and bank transfer with no processor fee. If the client deliberately chooses the online payment-system option, the server applies the configured processing fee (initial business setting: 3.5%) and shows the fee and resulting total before payment. The browser may not calculate or override this fee.
- Bank account and Zelle details are operational secrets/configuration and must never be committed to Git. They are supplied from protected server configuration/settings.
- Existing/historical projects may be imported through an owner-only migration/history path, but the normal manager workflow cannot bypass the signed-agreement + paid-deposit launch gate.

## 2026-09-05 — No secondary CRM shell and onboarding-only app install

- This decision reinforces `One owner/manager interface` and `Field roles use the actual CRM shell, not a look-alike`: `/legacy-crm` is the only visible CRM shell for owner, manager, consultant, and installer.
- `/owner/*` and `/manager/*` are compatibility URLs only. They must redirect to `/legacy-crm` and may not render a separate navigation/header that looks like another CRM.
- Historical modern pages and their server/API logic may remain temporarily during migration, but `OwnerShell` and `ManagerShell` are non-visual compatibility wrappers and must not create a second product surface.
- The canonical `/legacy-crm` response must not inject floating shortcuts that send users to a secondary owner/manager shell.
- PWA registration remains global so the service worker can function, but there is no persistent `Установить Rolan PRO` button inside CRM.
- App installation is offered only as a one-time onboarding step after a successful first login on a browser where the offer has not already been handled. Accepting or dismissing the offer marks it seen so it does not keep covering the CRM.

## 2026-09-12 — Canonical Project constructor and auditable Solar measurements

- This decision extends `One CRM data source`, `One operational workflow`, and `Field roles use the actual CRM shell`: the Project constructor is a section of the existing `/legacy-crm` document backed only by relational PostgreSQL APIs, not a second shell or browser-storage editor.
- Customer classification (`B2B`/`B2C`) and physical site type (`RESIDENTIAL`/`COMMERCIAL`) are independent facts. One Project may contain multiple service positions; each position may define its default film.
- Solar rooms, openings, and cells are the structured view of canonical Measurement records. Opening/cell identity and technical details live in versioned constructor metadata, while project-position ownership, author, source/status, and revision links are relational and constrained.
- Measurement provenance is explicit: customer data is `CUSTOMER` + `UNVERIFIED`; a surveyor record is `SURVEYOR_VERIFIED` + `VERIFIED`. Revisions append records instead of overwriting measurements, and unverified customer data may never supersede a verified measurement.
- Effective film resolves in this order: cell override, opening override, room override, service default. Solar compatibility is advisory (`OK`, `REVIEW`, `NOT_RECOMMENDED`) and must be derived from canonical FilmCatalog compatibility fields; the browser cannot declare compatibility itself.
- Owners and assigned managers may configure the Project and services. Assigned surveyors may read only their scoped projects and create verified measurements; server responses must not expose project finance to them.
- Implemented for review by PR #169 (`codex/issue-164-project-constructor`), which supersedes the foundation PR #161. Production deployment remains a separate, reviewed release action.

## 2026-09-12 — Film identity is Category → Name → Model

- A film is not presented or stored as one concatenated `brand — model` choice. Its business identity is three separate catalog dimensions: film category/appearance (for example `Зеркальная`), product name/line (for example `Prime`), and exact model code (for example `NE2`).
- The service direction (`Solar`, `Smart`, `Safety`, or `Decorative`) remains a separate filter and must not be mislabeled as the film category.
- Order creation, order parameters, the Solar service default, and room/opening/cell overrides use cascading Category → Name → Model selectors but persist one exact catalog ID plus the applicable display snapshots. Existing orders and catalog IDs remain valid.
- Legacy catalog records are extended in place with `filmCategory`, `productName`, and `modelCode`; no second material list is created. Canonical PostgreSQL uses the corresponding FilmCatalog appearance/category, model name, and model code fields.
- Obvious selectors must not be surrounded by instructional paragraphs. The New Order screen uses compact service cards and short field labels; explanatory copy is shown only for an actionable warning or validation failure.
- New Order requires an explicit physical site type. This value is never inferred from B2B/B2C, controls the room/location presets in legacy measurement entry, and is propagated through the canonical Proposal into the launched Project.
- Added to PR #169 after review of the New Order screen. Production deployment remains a separate action.

## 2026-09-13 — Film selection is scoped per service

- This decision refines `Film identity is Category → Name → Model`: a multi-service order never uses one shared film choice and never exposes the complete film catalog in a service picker.
- New Order renders one independent film card for every selected service: Solar sees only Solar catalog records, Smart only Smart, Safety only Safety, and Decorative only Decorative.
- Within each service card, film identity remains `Серия / категория → Название → Модель`. The order stores one exact existing catalog ID and display snapshot per service in `materialsByService`; no duplicate film catalog is created.
- The first selected service remains the legacy primary service only for backward compatibility. Measurement defaults resolve from the active service's saved film, so a multi-service Project cannot accidentally inherit another service's material.
- Added to PR #169 after New Order review. Production deployment remains a separate reviewed release action.

## 2026-09-14 — Incoming lead intent is not the project service list

- This decision refines `Film selection is scoped per service`: New Order records exactly one immutable incoming service — the offer or problem that caused the customer to contact Rolan PRO.
- A project's operational service list is separate and mutable. A manager may add Smart, Solar, Safety, or Decorative work without rewriting the incoming service or creating another order/project.
- Marketing statistics count the lead once under its captured source and incoming service. Cross-sold services and their revenue remain part of the same project and are measured separately; they do not reclassify the original Google Ads intent.
- The legacy order keeps an intake snapshot for the current operating workflow. When the sale launches a canonical Project, PostgreSQL stores `lead_source` and the relational `lead_intent_service_type_id`; Project positions continue to represent the services actually sold.
- Google Ads conversion delivery must use the original click/campaign attribution and stable conversion events. This change preserves the required service identity but does not claim to upload offline conversions to Google Ads.
- Added to PR #169. Production deployment remains a separate reviewed release action.

## 2026-09-14 — Site type owns the measurement-space vocabulary

- This decision refines `Canonical Project constructor and auditable Solar measurements`: `RESIDENTIAL` and `COMMERCIAL` are not display tags; they select two separate measurement structures.
- Residential projects use home-room templates and room terminology. Commercial projects use office/commercial-zone templates and matching terminology. Neither list is inferred from B2B/B2C, and a template from one structure is rejected for the other by the backend.
- The first site type may be assigned to an imported Project whose type is missing. Once a typed Project contains measurements, switching its site type is rejected to prevent mixed room/office history.
- Added to PR #169. Production deployment remains a separate reviewed release action.

## 2026-09-15 — Smart film, power supply, and controls are separate catalog dimensions

- This decision refines `Film identity is Category → Name → Model`: the selected Smart film remains a FilmCatalog record, while its Rolan Control power supply is a Smart service add-on and Wi-Fi/multi-zone/voice/ecosystem/wall-switch choices are control options. None of those components may be concatenated into one material name.
- The confirmed Smart film lines are Rolan PRO MS (Mitsubishi), Rolan PRO AR (Arshi · China), and the decorative variable-pattern DEC-SMART line. Exact models are stored independently and the picker remains scoped to Smart only.
- Unknown commercial prices, specifications, the two unnamed members of the stated eight-model power-supply range, and any unnamed third manufacturer must remain unset. Catalog maintenance may add them only after their exact identity is confirmed; the implementation must not infer plausible wattages or names.
- Existing generic Smart placeholder records are retained for historical references but archived from new-order selection. This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Office glass partitions are commercial openings

- This decision refines `Site type owns the measurement-space vocabulary`: an office glass partition is a first-class `glass_partition` opening in a Commercial space, not an ordinary window and not a room type.
- It uses the same canonical measurement facts as other glass openings—overall dimensions, cells/panes, glass construction and treatment, removal, provenance, and film inheritance—but is not offered for Residential Projects.
- Existing records remain valid. This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Film removal is selected at the measured opening

- This decision refines `Canonical Project constructor and auditable Solar measurements`: removal is an attribute of each measured window/opening or its individual cells, not a second measurement list and not an ambiguous global checkbox.
- The room/office checkbox is a bulk editing control over those same opening attributes for the currently selected service. It does not store a separate room-level removal charge, and individual openings may still be changed afterward.
- Selecting removal contributes that opening's measured sqft to the project's removal service calculation. The window-removal action and the destructive delete-window action must remain visually and semantically distinct.
- Proposal readiness must validate the effective positive dimensions of the actual window record. A zero or stale legacy `actualWidth`/`actualHeight` cannot override newly entered positive planned dimensions and falsely block the proposal.
- This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Customer dimensions may price a proposal but may not release production

- This decision refines `Canonical Project constructor and auditable Solar measurements`: `CUSTOMER / UNVERIFIED` dimensions are valid commercial inputs for calculating and issuing a proposal. They must remain visibly preliminary and retain their provenance.
- Closing the sale does not silently convert customer dimensions into exact dimensions. Before installation can be scheduled or any production status can begin, every active opening must have positive `SURVEYOR_VERIFIED / VERIFIED` dimensions.
- Changing width, height, or quantity invalidates the prior verification and the saved estimate until it is reviewed again. Existing completed or in-production legacy records are preserved through an idempotent compatibility migration.
- This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Manager calculates the customer offer; owner controls internal economics

- The Project calculation is the required source for the Proposal. A manager may edit measured quantity, selected material, sale price, customer-facing add-ons, and the final customer amount.
- Material purchase cost, payroll, marketing, direct expenses, production cost, profit, and margin are internal company economics visible and editable only by the owner. They must not appear as manager Project fields or block the manager from preparing a complete Proposal.
- Project material cost is calculated from the cut plan and the actual purchase cost of suitable warehouse lots. The catalog `costPerSqft` is only a fallback when a lot has no recorded cost or stock is short. Installer and operating rates come from owner-managed reference settings; managers never re-enter them in a Project. Marketing attribution belongs to lead-source reporting and is not a manual Project estimate input.
- Scheduling follows one dispatch model: a work event belongs to the existing Project, carries its visit type, exact time, responsible employee(s), customer and object address, and is rendered simultaneously in the weekly time grid and on the map. Calendar cards and map pins are two views of the same event, never copied jobs or a second scheduling store. The interaction model is based on the proven calendar-plus-map workflow studied in TintWiz, while Rolan PRO keeps its own UI, data and implementation.
- This is a permission boundary inside the same Project, not a separate estimate, order, accounting Project, or duplicated storage record.
- This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Order and Project are one lifecycle record

- This decision supersedes the record-creation boundary in `Sales closes before the operational project is launched`. A customer job is not converted into a second Project after the sale; accepting the Proposal and receiving the deposit change the stage of the same record.
- `Project` is the canonical database entity and `Заказ` is its user-facing name in the CRM. Measurements, service positions, Proposal, agreement, payments, scheduling, installation, payroll links, and history belong to that one record.
- A Lead/Deal may exist before a real customer job is opened, but the normal workflow may not create parallel Order and Project records or separate browser-storage and PostgreSQL versions of the same job.
- The existing legacy `orders` and modern `Project` split is migration debt, not the target architecture. It must be consolidated with stable ID mapping and data preservation before the duplicate navigation and launch path are removed.

## 2026-09-15 — One visible Projects workspace

- This decision refines the navigation portion of `Order and Project are one lifecycle record`: owner and manager see one `Проекты` entry, one project funnel, one creation action, and one project card from intake through completion. A separate `Заказы` menu is not allowed.
- `Проект` is the visible lifecycle term in the main CRM. `Заказ-наряд` remains the correct name for the installation work document; technical `orders` keys and historical `R-...` identifiers remain compatibility details until the data migration is complete.
- The PostgreSQL measurement constructor is exposed as `Проверенные замеры` inside the Projects workspace, not as another competing Projects/Orders navigation item.
- This UI consolidation does not claim that legacy `db.orders` has already been migrated into relational `Project`. Stable ID mapping and the single PostgreSQL write path remain required before the compatibility store can be removed.
- Implemented for review in PR #172. Production deployment remains a separate action.

## 2026-09-15 — Dispatch Calendar uses the configured Google map

- This decision refines the calendar/map portion of `Manager calculates the customer offer; owner controls internal economics`: the visible dispatch map in `/legacy-crm` uses Google Maps as its primary map provider.
- The browser key is supplied by protected server environment configuration and must be restricted in Google Cloud by the production domains and required Maps APIs. It is not Project data and must not be persisted in the legacy CRM payload or committed to Git.
- Calendar cards, Google map markers, filters, addresses, and route geometry remain views of the existing Project events and geocache. Changing the map provider does not create another calendar, route store, shell, or customer-job entity.
- Leaflet remains a resilience fallback only when Google Maps is unavailable. This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Calendar is a scheduling surface, not a dashboard

- This decision refines `Manager calculates the customer offer; owner controls internal economics`: the Calendar must prioritize time, availability, assignee, customer, address, and route. Revenue summaries and repeated appointment-type KPI cards do not belong above the schedule.
- Day and Week share one model: a chronological time grid beside the map. Day has one daily timeline; Week has seven day columns. Month is for date scanning and may reveal the map only on request.
- Appointment type and employee are filters over the same Project events. They must not create separate consultation, survey, installation, or complaint boards and must not duplicate those events into another store.
- The interaction model intentionally follows the proven TintWiz scheduler principles documented by TintWiz: side-by-side calendar/map, appointment and team-member filters, and scheduling an assignee against an existing Project. Rolan PRO retains its own UI, terminology, permissions, Project model, and implementation.
- Implemented for review in PR #172. Production deployment remains a separate action.

## 2026-09-15 — Measurement editing preserves operator position

- The legacy manager measurement workspace may rebuild its HTML to keep totals, film, and removal calculations current, but those rebuilds must preserve the active room, focused field, vertical position, and horizontal service/room strip positions.
- The measurement modal uses explicit keyed scroll restoration, so browser scroll anchoring is disabled within that modal to prevent a second competing adjustment after render.
- This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-15 — Project calculation uses labeled mobile rows

- Wide estimate tables remain tables on desktop, but on phone widths each data row becomes a compact labeled record. Horizontal table scrolling is not an acceptable primary interaction for setting prices or internal expenses.
- Every mobile field retains its business label, destructive actions use complete phrases, and the proposal confirmation action remains reachable without horizontal overflow.
- This correction is implemented in PR #172 and does not authorize an automatic production deployment.

## 2026-09-16 — Project gross profit and management net profit are distinct

- This decision refines `Manager calculates the customer offer; owner controls internal economics`: the same Project calculation owns the fast operational input and the owner profitability view. It must not create a parallel financial Project, manual material list, or duplicate payroll record.
- Project gross profit is customer revenue minus direct material from warehouse lots, employee labor from the team reference, billable-service cost, and explicit direct Project expenses. Recurring monthly OpEx is not a direct Project cost and is shown only as a separate management allocation.
- Active fixed business OpEx is divided equally across the revenue-bearing Projects in the Project's operating month. This answers the owner's planning question without presenting a planned expense as an actual paid cash transaction.
- California income/franchise tax is a configurable planning reserve, not tax filing output. The default C corporation profile uses 8.84%, the S corporation option uses 1.5%, and the annual minimum reserve is $800. Actual entity treatment, federal tax, deductions, and paid amounts remain the accountant's and accounting module's responsibility.
- Installer cost and payroll share one source: the employee pay configuration by service category. Before assignment, the category reference rate is retained as a labor reserve so an incomplete staffing decision cannot falsely inflate Project profit.
- Implemented for review in PR #172. Production deployment remains a separate action.

## 2026-09-16 — Break-even uses fixed company obligations and the same Project margin

- This decision refines `Project gross profit and management net profit are distinct`: the break-even numerator is active fixed business OpEx only. Personal plans, variable Project expenses, and tax planning reserves must not be mixed into fixed company burn.
- Recurring expense settings and the Money workspace edit the same `db.opex` plan records. Adding a planned obligation does not create an actual cash transaction; real payment is recorded separately in Money.
- Break-even uses the margin of completed Projects when that history exists. Before then, the CRM may show a clearly preliminary result from calculated revenue-bearing Projects so the owner can start operating without a fake zero or invented benchmark.
- Fast intake remains a continuation of the same Project: after client, site type, incoming service, and manager are selected, the primary action opens the existing site-specific measurement workspace. A draft is a state of that Project, not another entity.
- Implemented in PR #172 for the production release requested by the owner.

## 2026-09-16 — Quick Project intake is line-item pricing before measurement

- This decision supersedes the final `Fast intake` paragraph in `Break-even uses fixed company obligations and the same Project margin`. The primary New Project action must not force the manager into rooms, windows, or dimensions.
- A manager first enters simple commercial lines inside the same Project: service, catalog position, quantity, unit, and sale price per unit. Each Project may contain multiple service directions, and every film picker is filtered to that line's service category while reusing the existing FilmCatalog Category → Name → Model identity.
- Line totals are derived as quantity × unit price. Catalog cost is an owner-only preliminary internal value. Detailed room/opening measurements later provide production truth; they remain required before technical sheets, cutting, and installation, but not before preliminary calculation or Proposal.
- Quick lines are a compatibility projection of Project service positions, not another Order, estimate, material catalog, or browser-storage root. The public Proposal preserves each line rather than collapsing the Project into one anonymous service total.
- Implemented on `codex/quick-project-line-items` in PR #173. Production deployment is a separate release step.

## 2026-09-16 — Fixed salaries and revenue-based costs use different bases

- Owner compensation of $3,000/month and surveyor compensation of $4,000/month are fixed company payroll obligations. They belong to the monthly break-even pool and are allocated across the month's revenue-bearing Projects; they are not charged in full to every Project.
- The assigned manager earns 5% of the Project's gross customer revenue. Advertising planning reserves 10% of that same gross revenue. Both are variable direct Project costs and reduce gross margin before fixed-cost allocation.
- The advertising percentage replaces the old seeded daily advertising plan. Keeping both active would double count marketing, so compatibility migration deactivates the old plan while preserving it for history.
- Managers do not enter payroll or advertising manually in Project calculation. Owner controls this model in `Настройки → Постоянные расходы и безубыточность`; individual employee cards reuse the same compensation values.
- Implemented in PR #173. Production deployment remains a separate action.

## 2026-09-16 — Warehouse and Payroll are the only quick-Project cost sources

- This decision supersedes the sentence `Catalog cost is an owner-only preliminary internal value` in `Quick Project intake is line-item pricing before measurement`. A Project service row must never ask a manager or owner to re-enter material cost or installation price.
- The row owns only customer-facing commercial input: service direction, an existing in-stock FilmCatalog item, quantity/unit, and sale price. The selectable film list is the intersection of the service category and current Warehouse roll balances.
- Preliminary material COGS is derived from actual Warehouse lot receipts: remaining roll value divided by remaining priced area, multiplied by the Project sqft and the catalog waste factor. Missing purchase price or insufficient priced stock blocks calculation approval instead of silently substituting a manually entered line cost.
- Installer labor is derived from the assigned employee's Payroll configuration by film category. Before assignment, the owner-managed category defaults are the reserve. These references are edited in Warehouse purchasing and employee Salary settings, not inside each Project.
- Quick entry is an estimate and does not reserve or issue stock. Actual roll deduction remains tied to production/installation flow and measured cutting data. No parallel inventory, payroll, catalog, or Project entity is permitted.
- Implemented in PR #173. Production deployment remains a separate action.

## 2026-09-16 — Quick Project Entry is a separate workflow window

**Supersedes:** the PR #173 presentation that placed quick line entry as section 1 inside the full Project estimate.

- `Быстрый ввод проекта` is a separate compact modal for service, Warehouse film, sqft, and customer sale price. It updates the same Project and then hands off to `Расчёт проекта` for review, internal economics, and Proposal approval.

### 2026-09-27 — superseded: quick entry is not a live project workflow

- The decision above is retained as history but no longer governs new Projects. A parallel quick-entry path allowed a Proposal to be prepared without the rooms, openings, dimensions, and material selection required by the operating workflow.
- The only live Project path is now: client and property → service → measurement → estimate and Proposal → client acceptance and deposit → production preparation (verified dimensions, cut plan, material and stock) → installation → act and payment.
- New Projects no longer create quick lines or expose a quick-entry button. Historical quick-entry records remain stored and readable only for compatibility; they are not accepted as the basis of a new estimate or Proposal.
- The `Услуги` reference owns customer prices only. It must not ask for material cost, installer cost, or add-on cost. Warehouse purchase lots own film cost; employee Payroll cards own installation and additional-work rates; Project expenses own one-off delivery, purchases, helpers, and subcontractors.
- This separation is presentation and responsibility ownership, not a new business entity. One Project remains the customer job from intake through Proposal, installation, payment, and completion.
- Implemented in PR #173. Production deployment is not authorized by this decision.

## 2026-09-16 — Services own the default installer rate

**Supersedes:** the same-day statement that `Услуги` owns customer prices only and all labor rates belong exclusively to employee Payroll cards.

- Each film service has one owner-editable `Монтажнику / sqft` value using the existing canonical `installation_cost_per_sqft` field.
- That service rate is the default installer accrual for quick and measured Project quantities. Employee Payroll category/base rates are optional individual overrides, not duplicated mandatory setup.
- Film purchase cost remains owned by Warehouse lots. Additional-work rates remain in employee Payroll, and one-off purchases/helpers/subcontractors remain Project expenses.
- Implemented in PR #173. Production deployment remains a separate authorized action.

## 2026-09-16 — Imported quick Projects use total sale price as the input

**Supersedes:** the quick-entry presentation in `Quick Project intake is line-item pricing before measurement`, where sale price per unit was the primary input.

- The old CRM export may contain only service, total sqft, and the customer-facing total for a Project service. Quick Project Entry therefore accepts the service total and derives sale price per sqft as `total / sqft`.
- Existing quick lines that were entered by price per sqft remain compatible. Once an operator enters the total, that total remains the commercial source while sqft changes recalculate the derived unit price.
- Installers are assigned in the same compact window at Project level. Their accrual is still calculated from service/employee reference rates and sqft; managers do not type labor cost into the Project.
- Every quick service row owns its own required start and end dates. The end cannot precede the start; the latest service end supplies the management reporting month when no actual Project installation date exists.
- Multiple service rows still belong to one Project and feed the existing revenue, Warehouse material cost, payroll, margin, Proposal, and management-profit calculations. No import-only Project or parallel calculator is created.
- Implemented on `codex/quick-project-total-and-installers`; production deployment remains a separate release action.

## 2026-09-17 — Quick Project operations belong to each service row

**Supersedes:** the same-window rule above that assigned installers only at Project level.

- Each quick service row owns its required installers, start/end dates, Warehouse film, sqft, customer total, and optional Warehouse supplies. The Project-level installer list is only a compatibility union of those row assignments.
- Installer accrual is calculated only from the sqft of services assigned to that employee. If several installers share one service, that service's accrual is divided among them; unrelated service rows do not affect their pay.
- The owner can create an installer from a service row. Creation writes the canonical server account and its linked legacy card together, assigns that card to the current service, and returns to Quick Project Entry after the one-time password is recorded.
- A missing film can be created inline only with its service direction, brand, film category, product name, model, actual roll dimensions, and purchase cost. The same action creates a FilmCatalog item and a Warehouse receipt; it does not create a second film list.
- Supplies can be selected from Warehouse or created inline with unit, stock quantity, and purchase cost. Their used quantity contributes to Project profitability, while actual stock issue remains a later Warehouse operation, consistent with film stock behavior.
- Implemented in PR #174. Production deployment remains a separate authorized action.

## 2026-09-17 — Completed legacy jobs close inside Quick Project Entry

- A completed job from the former CRM does not need fabricated room/window dimensions or a replay of every live funnel transition. The owner can close it directly from Quick Project Entry after entering its actual services, film, sqft, sale totals, dates, installers, supplies, and direct expenses.
- Closing records full payment, installation start/end, act/payment/completion milestones, the approved estimate snapshot, payroll, PSS, fixed-expense/tax allocation, and management profit on the same Project.
- Historical closure requires purchase-cost references but does not require today's Warehouse balance to cover material already consumed in the past and does not issue today's stock. This exception applies only to the explicit completed-import action; active Project approval keeps its normal stock sufficiency checks.
- Historical closure never sends automatic client messages. It is an owner-only accounting import action and is marked in the Project audit trail.
- Implemented in PR #174. Production deployment remains separate until explicitly authorized.

## 2026-09-23 — Managers may use a manual film label before warehouse mapping

- Quick Project Entry may accept a manager-entered film name when the required film is not yet available in the Warehouse-backed catalog.
- A manual film label belongs only to that Project service line; it does not create a FilmCatalog item, a Warehouse roll, purchase cost, or inventory movement.
- Selecting a real Warehouse film clears the manual label. A manually entered film is still published to the customer Proposal as a film line.
- Final historical closure is blocked until a manual film is mapped to a real Warehouse/catalog item, so project profitability cannot silently treat unknown material cost as zero.
- Creating a new film and Warehouse receipt from Quick Project Entry remains an owner action.
- Implemented for review on `codex/reset-projects-manual-film`.

## 2026-09-23 — One-time reset removes Projects but preserves sales and reference data

- The owner authorized a one-time reset of Project data. The reset removes relational Projects and dependent execution records plus the legacy `orders` array.
- Leads, clients, deals, proposals, consultations, users, catalog, services/pricing, and Warehouse/reference data are preserved.
- Project-linked installer work sessions are removed; independent employee shifts remain.
- Shared lead/deal calendar history and consultations are preserved with their Project link detached rather than deleted.
- The migration is transactional and aborts if protected sales/reference row counts change or Project postconditions fail.
- Implemented for review on `codex/reset-projects-manual-film`.

## 2026-09-24 — Google Ads learns only from verified CRM outcomes

Amended by the 2026-10-26 decision above: verified paid offline acceptance also qualifies as a sale; original lead attribution is preserved and live delivery requires both explicit validation gates.

- CRM sends server-side first-party conversion events through Google Data Manager; no Google credential, OAuth token, or customer identifier is stored in browser code.
- `CONSULTATION_SCHEDULED` is the recommended Qualified Lead milestone for Rolan PRO. A confirmed consultation may create this signal from a Lead before a Deal exists; a bot statement without a PostgreSQL consultation never qualifies.
- Converted Lead remains the canonical `CLOSED_WON` outcome and uses the CRM sale value only after the signed-agreement and paid-deposit gate.
- Every event uses a stable transaction ID, a durable outbox, explicit consent handling, retry-safe delivery, and asynchronous request-status confirmation. HTTP acceptance alone is not recorded as final Google success.
- Live uploads require owner configuration plus separate environment gates. Automated processing uses a dedicated server-to-server bearer secret of at least 32 characters and returns no customer PII or credentials.
- Implemented for review in PR #140; deployment and live activation remain separate steps.

## 2026-09-24 — One calculation basis and semantic workspace sizes

- A Project calculation has one active commercial basis at a time. Verified or preliminary room/window measurements take precedence over compatibility quick-entry drafts; when measurements exist, stale quick lines do not contribute revenue, costs, readiness checks, or Proposal positions.
- Quick-entry stock and purchase-cost checks remain blocking when quick entry is the active basis. This preserves Warehouse-backed profitability and does not weaken the active-Project inventory rule.
- Dialog width is chosen by workflow density, not by incidental CSS order. Compact forms keep the generic dialog size, intake uses the wide size, and measurement/project workspaces use the full desktop workspace size while retaining the existing mobile full-screen behavior.
- A Proposal action remains available to an authorized owner/manager before approval so it can route to the calculation and explain the exact missing data. Approval and publishing still require a valid calculation.
- Employee creation must surface the canonical API error and must never create an account if any requested role is absent from the server role directory.
- Implemented on `fix/legacy-crm-workspace-architecture`; production deployment remains a separate release action.

## 2026-09-25 — The standard owner kanban fits all stages on a wide workstation

**Supersedes:** the standard Projects-board presentation that always used seven fixed 296px columns and horizontal scrolling.

- At a 1920px owner workstation, the normal Projects view must show all seven canonical stages at once. A hidden sixth or seventh stage is not an acceptable default when enough screen width exists.
- At 1800px and wider, the board uses seven equal `minmax(0, 1fr)` tracks inside the available CRM content area. Cards, labels, fields, and actions are allowed to wrap inside their own stage, but the board itself does not extend beyond the workspace.
- On smaller desktops and phones, preserving a readable stage width is more important than squeezing seven unusable columns together. Those layouts remain an explicit horizontal stage scroller.
- All dialogs and shared form controls retain a zero intrinsic minimum width so long values cannot force an otherwise responsive workspace beyond its container.
- Implemented on `fix/full-crm-visual-architecture-audit`; the PR and production verification are recorded in `PROJECT_STATE.md`.

## 2026-09-25 — Proposal entry and installation scheduling are separate stages

**Supersedes:** the 2026-09-17 rule that active quick-entry service rows require installers and work dates before Proposal preparation.

- Quick Project Entry is a compact commercial form: service, Warehouse film, total sqft, and total customer price. It derives price per sqft and must not ask for a crew or installation dates before the customer accepts the Proposal.
- Proposal readiness reports the exact missing commercial fields. A selected film with zero sqft and zero customer price is reported as missing sqft and price, not as a generic missing-film error.
- The crew and installation date are selected through the existing `Монтаж` action after Proposal acceptance. That scheduling action copies the selected crew and start date to quick service rows so canonical installer payroll remains service-based.
- Per-service dates, installers, supplies, and direct historical closure remain available only inside a collapsed owner-only section for importing already completed work from the old CRM.
- Implemented on `fix/quick-entry-proposal-workflow`; the PR and production verification are recorded in `PROJECT_STATE.md`.

## 2026-09-26 — Mobile and desktop have functional parity

- A phone layout is not a separate or reduced CRM. Every role must receive the same authorized business functions, actions, and records on phone and desktop; only presentation, navigation density, and interaction layout may differ.
- `/legacy-crm` remains the one visible CRM document. Mobile shortcuts call the same existing `selectAppView()` routes and `renderView()` modules used by desktop.
- The mobile bottom dock contains only frequent role-specific shortcuts. `Ещё` opens the complete existing sidebar so no authorized module, Settings entry, profile context, or logout action is lost on a phone.
- Responsive adapters may stack fields, convert tables into labeled rows, preserve touch targets, apply safe areas, and center focused inputs above the keyboard. They may not replace the full application with a smaller API-specific shell.
- This decision supersedes the dedicated reduced mobile shell previously introduced for PR #248. The correction was later fast-forwarded to `main` with owner authorization and released as recorded in `PROJECT_STATE.md`.

## 2026-09-26 — Phone and email identify an existing client account

- A normalized phone number or normalized email may belong to only one client card. Formatting differences in a US phone number, email letter case, and Gmail dot or `+alias` variations do not create a new identity.
- Client creation, Lead conversion, Project creation, proposal publication, CSV import, and legacy workspace writes must reuse the existing client card when either identity matches. A contact edit that would collide with another card is rejected.
- The Project keeps its own job address and commercial snapshot. Reusing a client must not overwrite established account details merely because a new Project or Lead supplied a different display value.
- PostgreSQL creation paths serialize writes by normalized identity before checking and creating. The legacy workspace performs the same identity check in the browser and rejects newly introduced duplicate pairs on the server.
- Existing historical duplicate pairs are not silently merged or deleted. They remain readable until a separately reviewed merge workflow resolves their linked Projects, Deals, communications, and audit history.

## 2026-09-26 — Supplier purchasing extends the existing Warehouse workflow

- Supplier cards, manufacturer catalog links, Warehouse stock, reorder thresholds, and purchase requests remain fields of the existing canonical legacy CRM payload while that Warehouse module is active. A second supplier/procurement schema or browser-only store is not permitted.
- Manufacturer catalog seeds contain only products and characteristics confirmed by an official manufacturer source. Stable internal IDs are allowed for CRM linking, but unknown dealer SKU, purchase price, warranty, payment terms, and lead time stay empty until Rolan PRO receives them directly.
- Low stock may create a purchase-request draft automatically, but it may never contact a supplier automatically. One active general-stock request per item/vendor suppresses duplicates; receipt or cancellation allows a later reorder draft.
- Sending a supplier request is an explicit Owner/Manager action through the authenticated Resend procurement channel on the separate sending subdomain, never the client Google Workspace mailbox. The purchase-request ID is the provider idempotency key, and a draft becomes requested only after confirmed API success. When no official email is published, CRM opens the official contact path and preserves the unsent draft.
- Field roles do not receive vendor, inventory-cost, or purchase-request data. Phone and desktop use the same procurement records and actions, with only responsive presentation differences under the mobile parity decision.
- Implemented on `codex/supplier-catalog-procurement` in PR #253; release state is recorded in `PROJECT_STATE.md`. Production deployment remains a separate owner-authorized action.

## 2026-09-26 — Field measurement is one cloud workspace with phone and tablet presentations

**Supersedes:** the standalone `measurer_v2_5.html` launch through a developer Mac `file://` path.

- Every surveyor measurement entry point opens the assigned Project inside the canonical `/legacy-crm` document. A production device must never depend on a local desktop file, browser-to-browser JSON handoff, or a second copy of the Project.
- The same role-authorized measurement data and actions are used on every device. Surveyors continue to see technical data without prices, margin, payments, payroll, or internal economics.
- Phone is a full-screen single-column field flow with touch-sized controls and a persistent save action. Tablet is a two-column workspace with the active input sheet beside drawing, existing windows, photos, standards, and service-specific checks.
- Address, client, Project number, and active film direction stay visible in the measurement header so measurements cannot be entered into the wrong job.
- Historical v2.5 JSON conversion helpers may remain temporarily for old exports, but they are not a live measurement path and must not be presented as the normal surveyor workflow.
- Implemented on `codex/surveyor-phone-tablet-measurement`; release still requires PR review and deployment from `main`.

## 2026-09-29 — CRM core consolidation: legacy freeze, staged migration, end-to-end gate

Approved by the Owner on 2026-09-29. Reinforces the 2026-08-24 "One CRM data source" and "One operational workflow" decisions, which were recorded but not enforced.

Evidence (clean local build of `main` at `2b4003d`, 2026-09-29):

- Nearly all operating CRM data (clients, orders, proposals, tasks, employees, photos) lives in one `LegacyWorkspace.payload` JSON row shared by every user. Concurrent saves overwrite each other; the row grows with every photo.
- Employees exist twice: as PostgreSQL `User` records and as a separate list inside the legacy payload. A valid manager login opened `/legacy-crm` with "Доступ не настроен".
- The database cannot be rebuilt from scratch: migrations `20260824153000_reset_owner_password_recovery` and `20260824154500_rotate_owner_recovery_password` require one existing production owner row. `prisma db push` from `schema.prisma` also fails the seed because `proposal_code_sequence` exists only in raw migrations. Restore from backup is therefore unverifiable.
- `prisma/seed.ts` upserts Safety Film field configs with `where: SAFETY_FILM` but `create: SMART_FILM`, which fails on a clean database and may have attached safety-film fields to Smart Film.
- Legacy bootstrap depends on a backup file in the Owner's local `~/Downloads`.
- 422/422 unit tests and TypeScript pass; no test exercises a project end-to-end against a real database, so none of the above is caught.

Decision:

1. **Legacy freeze.** No new features, fields, or modules in `LegacyWorkspace.payload` or the legacy HTML. Only data-loss and security fixes are allowed there.
2. **Staged migration along the canonical lifecycle.** Order: Lead → Consultation/Survey → Measurement → Proposal → Agreement/Deposit → Project → Installation → Closeout/Payment. Each stage moves to relational PostgreSQL records, is verified, then its legacy write path becomes read-only. Existing records are migrated, never deleted.
3. **One employee directory.** PostgreSQL `User` + roles is the only employee list. The legacy list is derived, never edited.
4. **Server-only calculations.** Totals, margins, payouts and taxes are computed by the backend once; interfaces display them.
5. **Clean-build and end-to-end gate.** CI must build an empty database from migrations, run the seed, and run an end-to-end test of every migrated lifecycle stage. A stage is not done until this gate is green.
6. **File storage.** Photos and documents go to object storage (`AttachmentFile`, Cloudflare R2 target), never into JSON payloads or base64 in the database.
7. **Role-specific mobile screens** for surveyor, installer and manager are built on migrated stages, not as a shrunken desktop.
8. **Open PR triage.** Open PRs that extend legacy-only behavior are closed or reduced to data-loss/security fixes.

Execution is tracked as TASK-009 in `zufarataev-code/rolanpro-ai-system`. Builder: Codex. Reviewer: Claude. Production deploys and data migrations require explicit Owner approval.

## 2026-09-30 — Exception to the legacy freeze for urgent operational features

Owner decision in chat on 2026-09-30 (chosen over waiting for the relational installation/payment stage). Amends item 1 of "2026-09-29 — CRM core consolidation".

- Allowed in `LegacyWorkspace.payload` / the legacy HTML until the installation and payment stage moves to PostgreSQL: manager KP confirmation (PR #271), the installer rate directory and pay rules (PRs #272, #273), installation roles/groups, team-lead pay and job distribution (PRs #275–#277).
- Each such feature keeps server-side authority where it already exists (roles, groups, rates and approvals live in PostgreSQL; the legacy payload only mirrors them) and is listed for migration in the installation/payment stage.
- Everything else remains frozen as decided on 2026-09-29.

## 2026-10-01 — Exception to the legacy freeze: installer analytics and client identity fields

Owner decision in chat on 2026-10-01 (asked whether to wait for the relational stages, chose to build now). Amends item 1 of "2026-09-29 — CRM core consolidation", like the 2026-09-30 exception.

- Allowed in the legacy HTML until their stages move to PostgreSQL: the installer «Аналитика по объектам» view (PR #282; it reads legacy orders, the only place installation data exists today) and the client identity fields — B2C first/last name; B2B company, company type, representative and job title; explicit «Постоянный партнёр» (PR #284; mirrored in the PostgreSQL `leads` / `clients` columns).
- Migration: the analytics moves with the installation and payment stage (relational installer jobs and payroll accruals); client identity moves with the lead/client stage.
- Everything else remains frozen as decided on 2026-09-29.

## 2026-10-01 — Exception to the legacy freeze: a manually written film is fixed in the project and ordered

Owner request in chat on 2026-10-01: a manager must be able to write in a film that is not in the warehouse list; «это должно фиксироваться в рамках проекта обязательно, чтобы потом можно было закупить и сделать приход, чтобы проект правильно посчитался». Solar films have subtypes (зеркальная, керамическая, магнетронная, фотохромная, другая).

- Allowed in the legacy HTML until the warehouse/purchasing stage moves to PostgreSQL: «Плёнки нет в списке → Вписать плёнку вручную и заказать» in the quick project editor (PR for this exception). It creates a catalog film «ожидает закупки» on the project line and a draft project purchase request; the existing receipt flow brings the real roll cost into the project.
- Same exception (Owner request in chat, 2026-10-01): the «Принять рулон на склад» form has category, solar type, brand, model, vendor, lot, width, length, purchase price, date and location; a film missing from the list is typed in and added to the catalog; every roll gets a readable unique code (RP-YYMM-NNNN, also its QR code); the purchase price per sq ft is shown and stored, and the project material cost uses it.
- Migration: moves with the warehouse/purchasing stage (relational catalog, purchase requests and receipts).

## Changing a decision

## 2026-09-30 — Surveyor mobile navigation is organized around field work

- The Surveyor's frequent mobile destinations are `Сегодня`, `Календарь`, `Мои задачи`, and `Замеры`; `Ещё` continues to expose every other role-authorized module from the canonical sidebar.
- `Сегодня` is a presentation of assigned canonical Projects and existing operational actions, not a new job store. `Мои задачи` is the shared task module, and Calendar reuses the canonical dispatch events, filters, schedule, and map.
- The phone presentation may prioritize the next visit, route, touch actions, and a schedule/map switch. Tablet and desktop keep the same records and commands with roomier layouts. Role authorization and financial redaction do not change.
- Implemented for review on `codex/surveyor-mobile-v4`; deployment remains a separate owner-authorized action.

Do not silently overwrite an earlier decision. Add a new dated section that names the superseded decision, explains why it changed, and links the implementing PR.

## 2026-10-01 — Installation job titles (Owner)

- The word «монтажник» is not used anywhere in the CRM, the installer app, client messages or documents: the Owner considers it low-status.
- A regular installer is **«Специалист по установке»** (EN: Installer).
- The senior role that distributes jobs within a group is **«Руководитель отдела монтажа»**; it replaces «Руководитель монтажной группы» and «Главный специалист по установке» used in earlier drafts (PR #275–#277).
- Internal codes stay `INSTALLER` / `installer`; only user-visible text changes. New screens and PRs use these titles from the start.
- Scope: everything a person sees — CRM screens, the installer app and its demos, seed/provisioning data, client SMS/e-mail and documents. Historical internal engineering notes (`.agents/`, audit and prompt documents) are not rewritten.

## 2026-10-03 — Owner-defined solutions inside directions, with service scheduling

Owner clarified and authorized implementation in chat: choose the project direction, then add its concrete solutions/services, each with linked materials, its own customer price, specialist and date. The owner will create actual solutions; do not seed invented commercial products or prices.

- Apply to the operating legacy project and its existing measured/quick scope now. This is an explicit narrow exception to the 2026-09-29 legacy freeze for this requested workflow; the relational migration remains separate and must not hold the usable service UI hostage.
- Reuse the catalogue work from #295, adapted onto current main without importing its older warehouse/dependency chain. Solutions belong to a direction; their `filmIds` permit one film in several solutions. Owner edits the definitions, manager selects them. Server protects definitions and internal rates.
- Measured windows and existing quick lines snapshot their selected solution name, customer price and installation rate. Changing the catalogue must not rewrite old estimates. Materials for a solution are explicit; an empty material selection is not permission to use arbitrary film.
- Service groups are projections of the current scope: measured windows grouped by solution, or existing quick lines when there are no measurements, plus additional-work lines. Assignments live in `order.serviceSchedules`, with project crew/date derived summaries. A service has its own date and crew; calendar events use that crew. No duplicate charge is created for a measured service.
- Installation readiness, deposit/proposal and verified-measurement gates remain. This does not implement separate per-service completion, weekly payroll summaries, relational migration or automatic bank transfers.
- Branch `codex/service-solutions-live`, based on current main `4b5463c`. Supersedes the one-film/one-solution and automatically seeded examples in the unmerged #295 proposal.
## 2026-10-02 — Project overhead by revenue; ad budget from last month's revenue (Owner)

Owner decision in chat on 2026-10-02 («давай» to the proposed order). Amends item 1 of "2026-09-29 — CRM core consolidation", like the 2026-09-30 and 2026-10-01 exceptions: the change is in the legacy project economics because that is where project profit is calculated today.

- The advertising budget of a month is `marketingPct` (10%) of the previous month's revenue: $100 000 in September → $10 000 for October. With no revenue in the previous month (the first month in the CRM), the budget is estimated from the month's own revenue and the screen says so.
- The month's fixed costs and its advertising budget are shared between that month's projects in proportion to their revenue (not equally). A project without a price carries no share. The project month is `projectProfitDate` (installation date, then project dates, then proposal and creation dates).
- The project's ad share stays in the direct costs (`orderPSS.marketing`), so every margin in the CRM keeps meaning "after advertising"; the fixed-cost share and the tax reserve stay in the net-profit block.
- Supersedes: equal split of fixed costs (`fixedPool / projectCount`) and the flat «Рекламный резерв» of 10% of each project's revenue.
- Migration: moves with the payment stage, together with the monthly money report and the bank feeds (real ad spend can then replace the budget).
## 2026-10-02 — Projects are deleted into an archive, by the owner only (Owner)

2026-10-26 financial-history exception: Google Ads reporting and outcome reconciliation include archived jobs; archiving alone does not remove their financial history or retract a sale.

Owner decision in chat on 2026-10-02: «удаление проектов только у меня как у админа — удалять в архив, чтобы потом можно было восстановить». Amends item 1 of "2026-09-29 — CRM core consolidation" like the earlier exceptions: projects live in the legacy payload today.

- Only the owner deletes and restores projects. A deleted project is never erased: it moves from `orders` to `archivedOrders` with all its data and `archive {at, by, reason, cancelledRequestIds}`.
- In the archive a project takes no part in lists, calendar, money, warehouse or analytics (all read `orders`). Its draft purchase requests are cancelled and become drafts again on restore; requests already sent stay with purchasing.
- The server enforces it on every owner/manager save (`enforceProjectArchive`): an archived project is never also in `orders`; a non-owner cannot change the archive or drop a project from `orders`. Field roles never receive the archive.
- Project numbers count archived projects, so numbers are never reused.
- Migration: moves with the project stage to PostgreSQL as a soft-delete column.

## 2026-10-04 — The owner's design canvas becomes the CRM look (Owner)

Owner decision in chat on 2026-10-04: «сделай дизайн для нашей CRM и мобильной версии… да, переноси дизайн в CRM нашу», after reviewing the canvas «CRM RolanPRO — экраны» (Claude Design, 21 screens). Amends item 1 of "2026-09-29 — CRM core consolidation" like the earlier exceptions: the screens people use are the legacy CRM today.

- Step 1 (this change): one visual layer for every screen and role — `src/features/legacy-crm/design-theme.ts`, injected by `/legacy-crm` after the legacy and Tailwind styles: Montserrat / Manrope / IBM Plex Mono, the navy gradient sidebar with the blue gradient active item, the light blue-grey ground, white 8 px cards with a soft shadow, gradient primary buttons, calm inputs, 4 px chips, softer dialogs. Stroke icons replace emoji in the menu and the phone dock. The owner/manager phone dock is «Сегодня · Лиды · [+] · Проекты · Календарь»; «+» opens «Создать» (project, client, leads, task, roll receipt, purchase request); all sections stay behind ☰.
- Layout is unchanged in this step; the canvas screens (Сегодня, Воронка, Карточка заказа, Календарь, Склад, Деньги, phone screens) follow one by one, each on top of the current structure (including the Precision Workbench «Сегодня»).
- Migration: the theme module is plain CSS and moves with the UI to the relational screens unchanged.


## 2026-10-04 — Selected mobile «Пульс бизнеса» presentation

The owner selected mobile design variant 2 and explicitly requested implementation in the existing CRM. On `codex/pulse-business-mobile`, OWNER/MANAGER home becomes a period-based business overview with square controls, cyan chart, colored metric indicators and authentic ROLANPRO wordmark. Phone shortcuts are Обзор / Продажи / Задачи / Ещё; Продажи routes to the existing projects lifecycle. The complete role navigation and operating workbench remain available. Phone projects default to the existing card list, with optional kanban and collapsible advanced filters. Field-role presentation is preserved.

The monetary tile is explicitly «Стоимость оплаченных проектов», aggregating existing `orderRevenue` for role-visible projects with `paidAt` in the selected period. It is not bank receipts or a replacement P&L. No synthetic growth, profit, conversion or plan figures are introduced. This presentation does not change financial formulas, record storage, permissions or APIs.

Release review: #305 (CRM 2.0 shell) and #306 (numbers home) are unmerged alternative canvas designs, not dependencies of the selected mobile variant. The owner instructed continuation after reviewing #307. Release only #307; keep those alternative PRs open for later reconciliation against the new main. #307 merged as eff1c4f4da5138f04f71290bb9233462f9f56b63 on 2026-10-04.


## 2026-10-04 — Project intake: direction → service → building → measurement → proposal

Owner explicitly restated the hierarchy. The existing primary-service ids represent directions; concrete services come from `settings.serviceOfferings` within a direction. New project intake starts with no preselected direction, selects an active concrete offering, then building type, then required contact/management details, and opens the existing measurement workflow. Changing direction clears the selected offering and building; inactive or foreign-direction offerings cannot be saved. No starter services are invented when a direction has none.

The chosen offering id/name is stored with the new project and passed into new measurement windows through the same `applyWindowOffering` assignment used by the existing solution picker. Proposal projections already consume window offering id/name. Existing projects and their measurements are not rewritten; later project additions remain available.

Owner sidebar labels the dashboard «Пульс бизнеса»; `#/overview` explicitly opens it. Shared HTML mobile project rows also receive square styling. The owner reported not seeing the new design, but no authenticated production session or user URL was supplied. Isolated cloud-boot rendering with mocked owner APIs confirmed the actual HTML transformation shows the pulse dashboard; the report's root cause remains unconfirmed.

## 2026-10-05 — Multiple project offerings, film categories and owner role testing

Owner clarified that a project can include several concrete services, including several within the same direction. Intake keeps one primary direction/offering for original enquiry attribution and allows additional active offerings grouped by direction. Project `offeringIds` and `serviceTypes` preserve the selection; new measurement lines inherit the first selected active offering matching their scope. Existing line-level offering selection remains available for subsequent services and the existing measurement/estimate formulas remain authoritative. Films cannot be assigned across scope categories, even if an offering contains a stale cross-category film link.

Owner requested all role workspaces during testing to inspect calculations. Reuse the server-authenticated, read-only employee preview; add explicit selection of one role actually assigned to an active employee. Only the real owner can enumerate/start previews. Owner targets remain prohibited, existing two-part preview cookies remain supported, and all existing write/integration restrictions remain enforced. Switching back reloads the owner session. No synthetic employees, passwords or production record changes are introduced.

Desktop project period/status/manager/date filters form a horizontal panel with wrapping when space is limited; phone advanced filters stay collapsible. Month calendar keeps seven weekday columns for every role and is excluded from generic mobile stacking.

## 2026-10-05 — Five directions; services priced per sq ft or without sizes (Owner)

Owner request in chat on 2026-10-05: «у нас есть 5 направлений… нет приватная; в каждом направлении свои услуги… у каждой услуги свои цены и свой материал… на какие-то услуги размеры обязательны, а на какие-то нет… у каждой услуги может быть свой исполнитель». Answers: privacy films move out of decorative into the new direction; units without sizes — per piece, per zone, a fixed sum and the owner's own unit; the executor is chosen in the project only.

- Directions: Смарт, Солнцезащитная, Защитная, Декоративная, **Приватная** (`privacy_film`, catalog category `privacy`, code `PRIVACY_FILM`, measurement scope, colour, warehouse category). `canonicalCatalogCategory` no longer maps privacy to decorative; frost stays decorative.
- A service (`settings.serviceOfferings`) has `unit`: `sqft` (needs measured windows; material = linked warehouse films) or `piece` / `zone` / `fixed` / `custom` with `unitLabel` (no sizes; material = `materialCostPerUnit`). `pricePerSqft` and `installerRatePerSqft` keep their names and hold the per-unit customer price and installer pay. Services saved before are per sq ft.
- In a project a service without sizes is a line in `extraServices` (`type: 'offering'`, `offeringId`, `unit`, `qty`, `unitPrice`, `price = qty × unitPrice`); the server snapshots `offeringInstallerRate` and `offeringMaterialCost` like window rates. Installer pay = qty × the service rate, split among that service's crew; material = qty × cost. Managers see neither the rate nor the material cost.
- A project whose services are all without sizes skips measurement: intake says «Создать проект», and «нет окон с размерами» / «не внесены помещения и размеры» apply only when `orderNeedsMeasurements` (a per-sq-ft service, windows, or a project from before services).
- The executor of each service is chosen in the project when scheduling (already per service via `serviceSchedules`).
- Postgres `service_types` gets DECORATIVE_FILM and PRIVACY_FILM so published proposal lines keep their direction.


## 2026-10-05 — Project is a multi-service container; site operations persist; accepted proposal may schedule before payment (Owner)

Owner confirmed in chat that a Project is the container for the whole customer job, not one service. It may contain services from several directions; each service keeps its own material, customer price, specialist and installation date. The service directory supplies the default customer price plus an owner-defined manager corridor (minimum/maximum); a manager may override the project price only inside that corridor. Historical project snapshots are not rewritten by later directory edits.

Operational object details are first-class project data: gate/access code, parking availability, customer-provided parking, parking instructions, HOA/security/permit restrictions, loading/elevator/service entrance, on-site contact/phone and special notes. They are visible in the Project card and flow into the Work Order / installer instructions.

This decision refines the 2026-09-04 sales-close gate for current operations: after the Proposal is accepted and the estimate/technical requirements are satisfied, payment/deposit remains tracked but is not a hard blocker for production preparation or installation scheduling. Projects intentionally sold as post-pay must continue operationally. Proposal acceptance remains required. Payment status stays auditable and final closeout/payment rules remain separate.

Solar measurement must continue to collect glass type and façade/orientation for recommendation/compatibility. Smart control packages will not be invented until the owner confirms the actual components and wiring standards.

## 2026-10-07 — Project intake starts from services; package components; per-linear-foot work (Owner)

Owner clarified that creating a Project must not begin with a direction or force the measurement screen. The intake lists active services from every direction together; the first selected service remains the immutable incoming-request attribution, while all selected services belong to the same Project. Creating it opens the Project card. Measurement stays an available Project action and is required only by services that need measured windows.

- A service may include size-free services from the directory at no customer charge, one level deep. An included component is stored as its own operational line with quantity, material, installer pay, crew and date, but customer price `$0`. It follows its parent into and out of the Project and cannot be removed independently. Removing a component from the directory package later does not rewrite an existing Project.
- Unit `lft` means linear foot. Its default quantity is the sum of the measured pane perimeters multiplied by pane quantity. A manager may enter a manual quantity and can return it to the calculated window perimeter.
- The Project estimate can add any active service. A per-square-foot service is assigned to unassigned measured windows of its direction; other units become quantity lines.
- Included `$0` lines do not block estimate readiness and do not appear as separate chargeable Proposal lines. Server validation enforces valid components, one-level packages, corridor pricing and the parent/component relationship.
- The service directory remains owner-created. This change does not seed A1/A2/A3, silicone or any Smart hardware package. Smart components and wiring packages remain out of scope until confirmed by the owner.
- Editing a package updates its summary in place and preserves the reference-directory scroll position. The calendar continues using the unified CRM design released in PR #316.

## 2026-10-08 — One role-safe Rolan PRO agent, represented by the approved mascot (Owner)

The existing CRM assistant becomes the single Rolan PRO agent instead of adding a second chat. Its first release is a deterministic, explainable operating pulse: it reads only records already authorized for the signed-in role, identifies overdue work, customer debt, missing next actions, upcoming field work and bank-review needs, and offers a direct next step.

- The approved Rolan PRO mascot is the agent's visual entry point. It does not imply a separate data source or a second automation system.
- Hard calculations, permissions and workflow gates remain normal backend/application rules. AI explains and recommends; it does not replace authoritative finance, payroll, tax, inventory or project calculations.
- A suggested task is created only after an Owner/Manager confirmation, is deduplicated by an agent key, and records `source: rolan_agent`. Payments, tax positions, customer sends, destructive changes and personnel decisions are never autonomous.
- Field roles receive only assigned operational work. Revenue, client debt, bank review and company economics remain hidden from Surveyors and Installers. The conversational context uses `visibleOrdersForUser` / `visibleClientsForUser` and omits money for field roles.
- Financial learning continues through the existing bank categorization rules: the Owner confirms a merchant once and may use «Запомнить». The agent surfaces the review queue but does not silently convert uncertain transactions into deductible expenses.
- Future phases may add persisted insight history, scheduled daily delivery and more approved safe-write actions. They must reuse the existing Operations Agent HMAC/idempotency layer rather than create an unrestricted automation path.

## 2026-10-08 — The project is one list of lines; proposal add-ons come from the directory (Owner)

Owner reviewed the «проект — контейнер» scheme in chat on 2026-10-08 and said «да давай делай» to the two remaining gaps: one list of project lines, and no add-on prices written in code.

- `projectLines(o)` is the one list of a project's lines. It reads the stored work without migrating it: one line per service group of `projectServiceGroups` (the windows of one service together; every other `extraServices` row on its own, quick lines only before measurement), so a line and its schedule share the id `serviceSchedules` already uses. Each line carries its kind (`windows`, `quantity`, `included`, `quick`, `work`), quantity and unit, customer price, material, reference installer pay (the same rates as payroll), specialist and date. The prices add up to `orderRevenue` and the pay to the reference `orderInstallerPayoutBreakdown`; tests hold both.
- The project card gets one «Услуги проекта» tile with that list (prices for money roles; material and installer pay only with internal economics), «+ Услуга в проект» and «Исполнители и даты». The work order, the technical sheet and production preparation list every line — not only the size-free ones — with its own specialist and date, without prices; work documents open once the project has any line.
- The in-CRM proposal page no longer offers `PREMIUM_EXTRA_SERVICES` (renamed `LEGACY_PROPOSAL_EXTRAS`). The client never saw them (the public proposal page does not render them), and when selected they changed the KP total and the Stripe amount without reaching revenue, payroll or the work order. An extra is a directory service added to the project. A proposal that already selected an old add-on keeps its total and can only remove it.
- The customer price per sq ft for removing old film is the owner's setting `settings.removalPricePerSqft` in «Услуги и цены» ($2.50 until set; the server lets only the owner change it). It prices new automatic removal lines; saved lines keep their price.
- Not in this change: moving the stored work into one entity (that belongs to the PostgreSQL core migration), client-selectable optional services on the public proposal page with sync back into the project, and calendar colours by work type.

## 2026-10-09 — The CRM Claude key is server-only

- The Anthropic API key is a protected production environment secret. It must never be stored in `LegacyWorkspace.payload`, browser `localStorage`, rendered in Settings, committed to Git, or sent back to a client.
- Owner and Manager CRM sessions call the same-origin authenticated `/api/v1/ai/claude` gateway. The server validates a bounded message payload, restricts models to the approved allowlist, adds the secret, and calls Anthropic.
- Historical browser-stored AI keys are removed during legacy payload normalization and server sanitization. This supersedes the former direct-browser Anthropic integration and its `anthropic-dangerous-direct-browser-access` header.
- Creating a key does not activate production. Funding the provider account, configuring the production secret, merging, deploying from `main`, and running an authenticated smoke test remain separate owner-authorized release actions.
- Implemented for review on `codex/secure-anthropic-crm-agent` in PR #322; production deployment remains a separate owner-authorized action.

## 2026-10-09 — Live CRM voice uses WebRTC and ephemeral browser credentials (Owner)

The Owner asked for a real spoken conversation with the Rolan PRO agent, not speech-to-text in the message box. The phone browser therefore connects to OpenAI Realtime over WebRTC after an explicit user tap grants microphone access.

- `OPENAI_API_KEY` remains a server-only production secret. The browser receives only a short-lived Realtime client secret minted by an authenticated same-origin route.
- The initial voice release is available to Owner and Manager. It receives the same bounded, role-aware CRM context used for explanations and cannot silently execute writes, payments, customer sends or destructive actions.
- The UI must work as a full-screen phone conversation, remain above the mobile dock, respect iOS safe areas, show connection/microphone state, allow mute/end, expose a transcript and release microphone resources when closed.
- A future tool-enabled voice agent must reuse protected application actions and explicit confirmation gates; it must not receive direct database credentials or an unrestricted write channel.

## 2026-10-09 — Production voice uses the existing protected GitHub OpenAI secret

- The CRM voice gateway reads `OPENAI_API_KEY` only from the server environment. The standard key never enters legacy workspace data, browser storage, client JavaScript, or Git.
- Production deployment synchronizes the existing repository secret into the canonical mode-`600` production environment over SSH stdin before a verified release is built and started.
- A missing or malformed key fails the deployment step instead of publishing a voice interface that can only return `voice_not_configured`.
- Realtime clients still receive only a short-lived client secret issued by the authenticated CRM server route.

## 2026-10-09 — The project card is one working screen: services in rows, specialist and date in production (Owner)

Owner in chat on 2026-10-09: «я просил сделать карточку проекта, где мы в рамках одного проекта будем добавлять услуги и назначать исполнителей… сейчас невозможно сделать — всё разбросано». After a market review (Jobber, Housecall Pro, ServiceTitan keep a job on one page: services → schedule → money) and a mockup, the owner set the rule: «когда мы делаем производство, то мы добавляем исполнителей — появляются поля, а пока для просчёта просто услуги».

- The project card shows «Услуги проекта» inline, under the passport and the next step (the separate tile is gone). Rows come from `projectLines`; per-sq-ft services the project chose but no window carries yet are listed as «ждёт замера» with «внести замер».
- While the project is priced, a row edits its quantity (quantity, per-foot and included services; per-sq-ft rows take the measured area) and its price (per sq ft for the windows of a service, per unit for a quantity service only inside the owner's manager range, the total for other work rows). Rows are added with «+ Услуга в проект» and removed in the row. Card edits reuse the estimate edits and re-render the card instead of opening the estimate.
- From «КП принято» on (production), every row also has its specialist (field specialists only) and date. The first plan on the card writes the current assignment of every line, so no line loses its old crew. The project crew and first date follow the rows; a quick line keeps its own crew for pay. Rows without a specialist or date are highlighted; «График» lists who works when; «Подтвердить монтаж» moves the project to «Монтаж назначен» through the usual measurement, technical and production checks.
- A plan made at «КП принято» is a draft: the project crew and date (`installerIds`, `installationAt` — what the client portal, notifications and the field crew read), quick-line crews and the calendar follow the rows only once installation is scheduled. «Подтвердить монтаж» publishes the plan; a refused status keeps it a draft. A service still «ждёт замера» blocks the confirmation.
- Plans change only while the work is ahead or under way (`proposal_accepted` … `installation_in_progress`); a finished project shows its crew and dates read-only. After «Монтаж назначен» a planned service may change its specialist or date but not lose them.
- Every way into installation (the card, the schedule window, the kanban) needs a specialist and a date for every service and no service waiting for its measurement (`ensureProjectServicesPlanned` in `changeStatus`); an older project planned as a whole keeps its crew and date, written per service. The row price of windows is the base rate per sq ft; the complexity coefficient stays on top.
- Server: a saved plan may miss its specialist or its date while it is being planned; entering installation needs a complete plan covering every service of the project (not for a new project created as scheduled by an import); a complete plan of a scheduled project stays complete; a closed project's plan is frozen; the project crew and date are derived from the plan only in scheduled statuses.

## 2026-10-10 — A project's next step follows its services (Owner)

Owner in chat on 2026-10-10, after the market review (Tint Wiz, simPRO, ServiceTitan, Odoo — https://claude.ai/artifact/Q2iMamFEYqQDFcJJVyyj57): the project should not be pushed to a measurement because of one fixed stage chain; he chose the hybrid path (own ERP core on the market's «project → services → visits» model; accounting, payroll and store bought) and said «да» to its first step.

- Before the proposal (`new`, `consultation_scheduled`, `measurement_scheduled`), «Следующий правильный шаг» reads the services: a project without services asks to add them; a project whose measurement is settled (no chosen service needs sizes, or every one has them — `orderMeasurementCompletionIssues` is empty) goes to «Рассчитать проект», then «Сформировать КП»; otherwise the usual consultation and measurement steps apply.
- The stage bar shows consultation and measurement as «не нужен» when the services need no sizes, and the current step moves to the proposal for a settled project.
- The kanban «→» (and the next stage shown on the card) skips consultation and measurement for a settled project and goes to the proposal; the usual checks open the estimate if it is not approved yet.
- «Полевой замер» offers the directions of the project's chosen services only (a project without chosen services still offers every direction).
- Not in this step: per-service lifecycle statuses and visits as entities (the core model in PostgreSQL), lead conversion with a service picker (a lead project now asks for services on its card).

## 2026-10-10 — Each service of a project has its own progress (Owner)

Owner in chat on 2026-10-10 («ты когда доделаешь логику с проектом»), continuing the hybrid ERP plan: a project's services are done on different days by different crews, so the project must know which of them are done.

- `o.serviceProgress[serviceKey]` — `{ status: 'in_progress' | 'done', startedAt, startedBy, doneAt, doneBy }` per service line (the same keys as `serviceSchedules`); no entry means planned. It is marked once installation is scheduled.
- The owner/manager marks any service on the project card («Ход работ» column: Начать / Выполнено / Вернуть в работу). A field specialist marks only their own services, on their workspace («Мои услуги») or with «Мои услуги выполнены»; they cannot reopen a done service. Each mark adds a timeline event (`service_started`, `service_done`, `service_reopened`), not shown to the client.
- The project follows its services: `installation_in_progress` once one starts, `installation_done` once all are done, dated by the last service. The usual checks (verified measurements, complete plans) still apply. Closing an installation by hand finishes the services still open.
- Server: progress only in scheduled statuses or when closing from them; entries must be valid and belong to a current service; a closed project's progress is frozen; a field specialist's save changes only the progress of services whose crew includes them and cannot reopen a done one.
- Plans and progress are compared with sorted keys (jsonb reorders object keys).
- Not in this step: pay accrual per service (payroll still uses the project's completion).

## 2026-10-11 — The project is priced and planned from its card, step by step (Owner)

Owner in chat on 2026-10-11: «как мне по новой логике считать проект?» and «сделай правильную логику чтобы я мог уже запустить срм». The next step of the project card now follows our funnel (call → measurement → invoice), without detours:

- Before the proposal (new, consultation, measurement): add services → if a service is priced per sq ft and has no sizes, «Назначить замер» (no consultation step; a measurement already booked keeps «Контроль замера») → «Расчёт готов → КП», which approves the card's numbers and publishes the КП in one action (the old estimate window stays available but is no longer required).
- After the КП is accepted: «Подготовить производство» only when there are windows with film to cut; then «Назначить исполнителей» (crew and date in each service row) and «Подтвердить монтаж» from the card.
- Production readiness requires the confirmed preparation only for projects with windows.

## 2026-10-11 — Assigned managers record direct project expenses

- Owner explicitly requested that the manager record rental, parking, delivery and subcontractor expenses within the project.
- The owner or project's assigned manager may enter those direct expenses and attach each to the project or an existing service/work line. Attachment does not create another expense or duplicate its cost.
- Planned and actual costs are separate states; marking an expense actual does not claim that it has been paid.
- This authorizes direct expense entry without expanding access to owner-only company P&L, margins, salary settings or material purchase-cost references.
- Production crew/date planning is allowed only after accepted Proposal, including partially filled drafts submitted to the state API.

## 2026-10-11 — A service can have several production stages

- Owner authorized implementation in the active CRM: commercial service composition and client approval precede production assignment.
- Each stage has dates, an internal crew and responsible specialist, optional external contractor firms, and an optional predecessor. A service/project remains open until all required work is done; financial settlement remains separate.
- Stage shares partition the service piecework budget and sum to 100%. Contractor invoices remain direct Project expenses, separate from employee payroll. Existing salary/fixed-per-job policies retain their current accrual rule.
- Completion creates a server-calculated payroll snapshot; completed assignments, amounts and work scope are historical records. Stage payroll is included in its completion week and identified by stage on payment, preventing duplicate payment at overall close.
- An assigned manager can record the client's approval of additional scope; unapproved additions remain pending and cannot be dispatched or increase committed revenue.
- This owner request authorizes these operational additions within the active legacy workspace until the separately tracked relational installation/payroll migration is ready. No parallel CRM, warehouse or payroll store is created.

## 2026-10-17 — The approved project estimate is the source of the Proposal (Owner)

Owner clarified that everything entered in a multi-service Project must participate in one calculation and that the client Proposal must be formed from that calculation, not rebuilt as a separate document.

- `projectLines(o)` remains the single commercial scope. The estimate shows that same list first: one row per service, its material/model, quantity, client price and, for the Owner, material cost, installer reserve and direct line margin. Shared Project expenses stay separate and reduce final Project profit instead of being distributed arbitrarily between services.
- Estimate approval stores a versioned `schemaVersion: 2` snapshot with every service line, measurements, materials, client price, service schedule identity and role-safe economics. It also stores payment terms and, for the Owner, shared direct expenses and profitability allocations.
- Canonical Proposal items are generated from the same `projectLines` list. Measured windows of one service become one customer line with its total square feet and an attached window-level technical snapshot; quantity services and included package components remain separate lines. Included `$0` work is visible in scope but can never receive a residual price during discount/tax allocation.
- Customer-facing line titles and descriptions are English. Internal cost, installer pay and shared expenses never enter the customer payload.
- Changing the Project after approval continues to invalidate the approved snapshot and requires a new estimate confirmation / Proposal version.

## 2026-10-18 — Project card groups work by direction; costs keep plan and fact (Owner)

Owner required the active CRM to behave as a real multi-service ERP project: one client and object can contain several directions, each direction several services, and each service its own dates, crew, status and cost scope. Choosing a service must not redirect the manager into measurement automatically.

- The existing `projectLines(o)` list remains the single commercial scope and Proposal source. The Project card only groups those same lines into direction cards; it does not create parallel orders or duplicate calculations.
- Every direction card shows its services, customer total, direct material/labor reserve, scoped expense plan/fact and earliest planned date. A service is still the unit of measurement, price, comment, stage, specialist, date and progress.
- Direct Project expenses use one counted amount: planned before actual is known, actual after it is entered. They may be scoped to the whole Project, a direction or one service; scoping is analytical and never creates a second expense.
- Context recommendations use only active services from the Owner's directory and require an explicit manager action. Smart zones/power/electrician, protective attachment/silicone and a missing measurement are suggestions, never automatic additions.
- Service order is saved on the Project and is reused by calculation and Proposal snapshots. Changing scope after approval continues to invalidate the estimate/Proposal version.

## 2026-10-19 — Entity colours have one code-level source of truth

- A film direction, add-on service or stock state must keep the same colour and icon in every CRM workspace. Individual screens must not introduce their own competing palettes.
- `src/features/legacy-crm/entity-tokens.ts` owns the tokens. The active legacy workspace consumes the same table through injected CSS custom properties and `window.RP_ENTITY` before its script executes.
- Unknown or historical values render with the neutral fallback. Changing a canonical token must update every consumer through this shared source rather than by editing each screen separately.

## 2026-10-25 — Smart equipment is calculated per room through the existing project cashier

Owner clarified the Smart Film installation model: a physical panel/window is one independently measured zone, while power and control equipment belong to the room, not to each window.

- Smart windows remain the source of measured area and physical zone quantity.
- A room has one power block by default. Its capacity is selected from the room's total Smart Film load with a 20% reserve; capacity and customer price come from the existing Services/Price Book directory.
- The room explicitly chooses either one command for every window or independent multi-zone control. Multi-zone equipment is added only for the second mode.
- Zone connection, room power block, multi-zone control and electrician work reuse the existing `projectLines` cashier model. They are not calculated or stored in a second Smart-only calculator.
- Proposal, project total, payroll/work scope and work order continue to read the same cashier rows. Missing or zero-price Price Book entries block Proposal readiness instead of inventing a price.
- Silicone and other optional additions stay normal manually selected cashier services; they are not forced once per window.

## 2026-10-26 — Rolan PRO has exactly four customer-facing directions (Owner)

Owner corrected the service architecture: the business has exactly four directions — Solar, Smart, Protective and Decorative. Privacy is not a fifth business direction.

- New projects, measurements and the «Услуги и цены» landing screen show exactly those four directions.
- Frosted, mirror and other privacy solutions are services/material variants inside Decorative. Decorative services may therefore link both `decorative` and historical `privacy` catalogue materials.
- General object work remains a project/service add-on and is not presented as a fifth film direction.
- Historical `privacy` / `privacy_film` records, production codes and warehouse categories remain readable for compatibility; no customer, project, stock or payroll history is deleted or silently rewritten.
- New records created through an old privacy entry point are canonicalized to Decorative, so the fifth direction cannot return through legacy UI paths.

## 2026-10-26 — Customer price, manager corridor and service cost are separate concepts (Owner)

Owner rejected the ambiguous one-row form where list price, minimum, maximum, installer pay and material cost looked like interchangeable numbers. The Price Book must make the commercial rule and internal economics visually and logically distinct.

- `pricePerSqft` is the list/default customer price used when a service enters a Project and Proposal.
- `minPricePerUnit` and `maxPricePerUnit` are the manager's permitted customer-price corridor, not manager compensation.
- `installerRatePerSqft` is internal installer pay; `materialCostPerUnit` is internal material/equipment unit cost for services without measured warehouse film. These values remain Owner-only.
- Financial price fields are edited and saved as one set so intermediate partial values do not create an accidental invalid configuration.
- For a size-free service, the minimum customer price cannot be below known direct unit cost (material/equipment plus installer pay). The list price must stay inside any configured manager corridor.
- For measured film, actual material cost continues to come from the selected warehouse lot and project consumption. The directory may preview labor margin, but it must say that film cost is still pending instead of presenting incomplete margin as final profit.
- The project, Proposal, warehouse and payroll keep using the existing authoritative fields and formulas; this editor does not create a second calculator.

## 2026-10-26 — Manager may schedule installation with unresolved on-site Solar facts (Owner)

Owner clarified that a manager has the dimensions needed to plan the calendar, but often cannot know the glass type, facade orientation, inside/outside application side or access method before the field visit. Those facts must not make the installation button a dead end.

- Accepted Proposal, approved estimate, exact verified dimensions, prepared material, at least one service date and its installation crew remain required before the Project enters `installation_scheduled`.
- Missing Solar glass type, facade orientation, application side and access/height are warnings, not calendar blockers. The manager may assign each service its own crew and dates.
- Every unresolved Solar fact is shown in the assignment window and printed prominently in the work order. Each affected opening says `НЕ УКАЗАНО`; the surveyor or crew lead must verify and record it before film installation starts.
- A surveyor completing an on-site measurement is still responsible for these technical fields.
- Smart zone integrity and controller over-capacity remain hard engineering blockers; a manager cannot waive them.
- This changes no price, Proposal, stock, payroll or Project identity. The work order remains an output of the same Project rather than a parallel record.

## 2026-10-26 — Installation planning and publication are separate steps (Owner)

Owner requires the manager to reserve an installer and dates as soon as the client accepts the Proposal. Production preparation and remaining field verification must not erase or prevent that operational plan.

- An accepted Proposal unlocks the per-service installation planner. Each Project service keeps its own crew, start and end time.
- Saving a service assignment creates an internal draft only. It does not publish a customer appointment, add a live calendar visit or move the Project to `installation_scheduled`.
- The planner lists all unresolved readiness items and preserves the saved assignment while the manager completes production, stock, exact-measurement and Smart engineering checks.
- Final publication remains strict: the existing readiness checks must pass before dates reach the calendar/work order and before the Project enters the installation stage.
- This is one Project and one service plan throughout; no parallel order, duplicate calendar record or second financial calculation is created.

## 2026-10-28 — A service owns one reusable default material selection (Owner)

Owner requires the material attached in «Услуги и цены» to remain saved and to stop forcing the manager to repeat the same selection in every new Project.

- Linked films define which materials are allowed for the service. One of those linked films may be marked as the service default.
- Linking the first film makes it the default automatically. If an older service has exactly one active linked film, the CRM treats it as the default without rewriting historical data.
- A new Project line starts with the service default film. The manager may override it for that Project without changing the directory default.
- Saving a material link or default must use confirmed server persistence and show a visible saved/error state; a browser-only selection is not considered saved.
- The server must reject a default film that is not linked to the same service or belongs to an incompatible direction.

## 2026-11-03 — Historical intake is one Project with many service facts (Owner)

This decision supersedes the one-row/one-order presentation of the November quick-entry prototype. It does not restore Quick Entry as a path for new live Projects.

- «Выполненные проекты» first creates one historical Project header: client, object, source, manager and surveyor. It then opens the existing canonical Project import editor instead of immediately marking the job complete.
- One historical Project may contain any number of service rows. Every row owns its direction/service, material, quantity, customer total, start/end dates, installers and supplies. Shared direct expenses remain Project-level facts.
- The employee directory is the only source of people. An active Owner may be selected as the surveyor without creating a duplicate employee card; Rinat, Nurik and future installers appear after they are added as active installers with a payroll scheme.
- Completion remains Owner-only. The Owner reviews all rows and records the actual amount paid. A fully paid Project becomes `completed`; a completed job with an outstanding balance becomes `act_signed` and stays visible in receivables.
- Historical completion does not send retroactive client notices and does not issue today's Warehouse stock. Revenue, material cost, supplies, direct expenses, payroll, debt and margin continue through the existing Project/PSS/payroll formulas; no second calculator or import entity is created.
- Draft creation is not a financial event. Payroll, profitability and monthly completed-job analytics begin only after the Owner closes the historical Project.

## 2026-11-03 — Privacy Film is a fifth customer-facing direction (Owner)

This decision supersedes the 2026-10-26 four-direction grouping. Rolan PRO has five customer-facing film directions in CRM: Smart, Solar, Protective, Decorative and **Privacy Film**.

- `privacy_film` is a first-class direction with catalog category `privacy`, production code `PRIVACY_FILM`, its own colour token, measurement scope, Services/Price Book workspace, Project tile, estimate grouping and Proposal lines.
- Privacy services may use only Privacy catalog materials. Decorative services may use only Decorative catalog materials; the UI does not mix the two directories.
- Existing records created during the temporary period when Privacy was grouped under Decorative remain readable and writable. The server accepts an unchanged saved cross-category link, but it cannot be extended with another incompatible material.
- «Общее по объекту» remains an internal size-free service bucket and does not count as a film direction.
- No Project, warehouse, payroll or Proposal history is deleted or silently rewritten.

## 2026-11-08 — Claude and Codex coordinate through open PRs, the conflict radar and cross-review (Owner)

Owner requires Claude and Codex to work as one team: same repository and projects, no redoing or blocking each other's work.

- An open PR from a `claude/…` or `codex/…` branch is the claim on a task; work without an open PR is not visible to the other agent.
- The conflict radar labels open PRs that edit the same files (`conflict-risk`). Hot files (legacy CRM HTML, Prisma schema, package files) are changed in turn: the PR ready first merges, the other rebases and re-verifies.
- Agents never push to, close or rewrite each other's branches; issues go into the other agent's PR. Each PR is reviewed by the other agent.
- The architectural hard rule in `.agents/PROTOCOL.md` stays; only the owner grants per-task exceptions, and a post-hoc Codex review is still required.
- The owner sees active, overlapping, stale and owner-blocked work in `/legacy-crm/control-center` → «Агенты».

## 2026-11-22 — Направление из заявки удаляется из проекта как любое другое

Owner, Zakaz #908: «удалил направление, а оно сидит в замерах». Прежнее правило «входящую заявку нельзя убрать из её проекта» отменено. Направление, у которого в проекте не осталось услуги, окна и строки работ, уходит из проекта и из замера; если оно было главным, главным становится следующее используемое. Единственное направление проекта и главное направление закрытого проекта остаются. `leadIntentServiceType` не меняется — это история заявки.

## 2026-12-07 — Claude and ChatGPT reach the CRM through one MCP connector with owner-made keys (Owner)

Owner: «давай так сделаем, чтобы тебе CRM была доступна… ты просто даёшь ему информацию, и он загружает»; «поставь… чтобы ты подключился и талисман… GPT».

- One MCP endpoint `/api/mcp/<key>` inside the app serves Claude and ChatGPT. Each assistant has its own revocable key (`integration_api_keys`, integrations `claude` / `chatgpt`), made by the Owner in «Настройки → Интеграции»; no environment secret is needed.
- Every tool call goes through `handleOperationsAgentAction` (allowlist, receipts, idempotency). Writes are off per key until the Owner ticks «Разрешить запись».
- Reads come from the CRM workspace the team actually uses (projects, clients, cold-call base) and website leads. The only write is adding companies to the cold-call base with the browser's own CSV rule; status, calls, tags and assignee are never changed.
- No deletes, payments, client messages, price or payroll changes, and no generic SQL through the gateway.
- The in-CRM mascot uses the same actions with the signed-in user's rights and writes only after that user's «Да» (follow-up PR).

## 2026-12-14 — One recovered phone inquiry per original CRM lead

Treat a callback as history on the original missed CallRail lead. Count a real
conversation once from the existing staff Reached outcome, including a return
call outside CallRail. Keep attempts, confirmed contacts, qualification and
sales separate. Use the original signed acquisition for website reporting.
The aggregate is for reconciliation. CallRail retains ownership of the initial
phone import, and the CRM keeps its existing verified Google milestones.

## 2026-12-17 — A service's min/max price is a marker for the owner, never a block (Owner)

- Owner, 2026-12-17: the manager enters the project sum; the CRM works out the price per unit from the size. The service minimum does not stop a sale below it; it marks how far below the manager sold, and the owner sees that in «Отчёты» → «Ниже минимума · по менеджерам». The maximum is a reference too.
- The owner's own directory checks stay (min ≤ max, list price inside min/max, min not below direct cost).
- A deposit already received on a running project is entered in the card as a normal payment marked «Аванс»; there is no separate deposit field.

## 2026-12-18 — The owner can delete a project and its contact for good (Owner)

- Owner, 2026-12-18 (voice): deleted projects should be removed completely, not archived, so the same phone and email can be used again to test new orders from different roles. Amends "2026-10-02 — Projects are deleted into an archive": a project archived the usual way is still never erased.
- Only the owner, only through `POST /api/v1/legacy-crm/project-purge`, never through a browser save. Managers keep delete-to-archive.
- The contact goes with the project when it has no other projects; otherwise the owner chooses this project only, or the contact with all its projects. The dialog says it cannot be undone.
- Money records (`finance`), payroll, warehouse movements, vendor requests already sent, mail and ad clicks are kept; only their link to the project or contact goes.
- Every permanent delete writes `project.purged` to the activity log: who, when, project numbers, counts. No client name, phone or email.
- Deleted ids stay in `purgedRecords` so an open tab cannot bring them back, and a deleted project's number is never reused.

## 2026-12-18 — Several КП options for one project; the client approves one (Owner)

- Owner, 2026-12-18 (voice): one project can have several commercial proposals, e.g. the whole house with a good discount and the house without the facade (less footage, higher rate). The manager makes an option from the КП by removing rooms; footage and price recalculate.
- An option is its own proposal row with its own link, grouped by `variant_group` (the main КП's id). Its deal is the main КП's deal; the deal value follows the main КП until the client chooses.
- The client approves one option. Approval or signature locks the group and marks the others `superseded`; a superseded option cannot be sent, approved or signed again.
- In the legacy CRM an option is a proposal with `variantOf`, `variantLabel` and `priceCoef` (0.5–2, film price only). It becomes the project's КП only once the client picks it.


## 2026-12-26 — Owner analytics sources stay separate
- A monthly dashboard must distinguish CRM ledger transactions, value of completed work, archived TintWiz project-date invoice/recorded payment, and actual posted bank movements. None are added to one another. An incomplete historical cost or payroll reconciliation must not be represented as net profit, and ambiguous duplicate accounts are excluded rather than totaled.

### 2026-12-28 — Measurement dispatch opens the project first
- Calendar taps open the actual project for the user's role, where the site contact and visit buttons «Прибыл» / «Закончил» are immediately available. The measurement form has a direct return to that project without changing workflow status.
- Physical checkout timestamps the end of the visit; it does not substitute for submitting dimensions. Existing on-site measurement validation and the separation between client-provided dimensions and surveyor work remain unchanged.
- Owner, 2026-12-28 (same day): the arrival button is «Я на объекте», stands before the measurement and never requires «Выехал». The stage «Замер» opens a card with the entered sizes, or «Добавить размеры» when there are none; the measurement window opens only from an explicit button, for every role.
