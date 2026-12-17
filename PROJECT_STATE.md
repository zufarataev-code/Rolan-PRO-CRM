# ROLANPRO CRM — Current Project State

## 2026-12-17 — КП по солнцезащитной, декоративной и защитной плёнке по схеме смарт-КП, одна кнопка отправки, клиенту только английский (Claude)

- Ветка `claude/project-thread-g3j6kd` от `00559d6`. Владелец (голосом, 2026-12-17): солнцезащитное КП тем же порядком, что смарт-КП; «две кнопки: отправить и отправить. Зачем это дубль?»; «все коммерческие предложения только на английском языке… рабочее поле на русском может быть. И проверка КП на русском может быть». Миграций нет. Сливать только по «сливай».
- Если главное направление КП — солнцезащитная плёнка (`proposalDirections(items)[0] === "solar"`), публичная страница КП идёт так: 1) фото комнаты во весь экран с ползунком «без плёнки / с плёнкой» и кнопкой-солнцем, без «Согласовать»; 2) боль: жара, блики, выгорание, счета (фото до/после); 3) о чём не знают: UV, приватность днём (честно, что вечером при свете внутри не работает), вид сохраняется, проверка типа стекла, экономия, монтаж за день; 4) услуги с ценой у строки, выбор плёнки, опции переключателем, чертежи окон по замеру, «Ознакомиться с технической частью»; 5) итог, одобрить → подписать → оплатить. Форма согласования, сохранение выбора и оплата — прежние. Смарт-КП не менялось, кроме того, что название помещения теперь переводится (как у остального КП).
- PDF «Скачать презентацию» у солнцезащитного КП: обложка, боль, плюсы, стоимость по 8 строк с итогом, задняя обложка.
- Фото `public/proposal/solar/` — затонированные версии уже лежащих в репозитории фотореалистичных рендеров. Без процентов, долларовой экономии и срока гарантии: гарантия «зависит от выбранной плёнки, срок в договоре» (не подтверждён).
- Окно КП в CRM: шаг мастера «Отправка» (был «Отправить»), кнопка просмотра «Всё верно — к отправке →»; отправляет только «Отправить клиенту».
- Английский для клиента: ссылка КП открывается клиенту только на английском, переключатель языка и `?lang=ru` работают только у вошедшего в CRM сотрудника; страница визита так же; SMS всегда английское; в SMS и теме письма кириллическое название КП заменяется на «Your ROLANPRO proposal…»; подпись чертежа окна (aria-label) тоже переводится.
- Та же схема для декоративной и защитной плёнки (владелец 2026-12-17: «по этой логике по всем услугам и внедри в срм»): общая схема `src/features/proposals/film-story.ts`, тексты и фото `decorative-story.ts` (переговорная, ванная, кабинет; зеркальная плёнка честно «вечером не работает»; логотип, снимается, 1 день) и `safety-story.ts` (взлом через стекло, осколки; «держит после удара», крепление к раме, честно «не бронестекло»). Страница одна — `solar-proposal-story.tsx` с пропсом `story` (`FilmProposalStory`/`FilmPrintDeck`), иконка по направлению. `ClientProposalView` выбирает историю по `proposalDirections(items)[0]`: solar, decorative, safety; смарт — как было. Новые фото `public/proposal/safety/glass-*.jpg` — кадры из тех же фото витрины; у декоративной матовое стекло ванной и кабинета — кадры смарт-КП в выключенном виде. Тест `film-story.test.ts`.
- Отложено словами владельца («approval ничего не меняй»): запрет сотруднику нажимать Approve/Sign/Pay за клиента в КП, открытом из CRM. Черновик не в этом PR.
- Проверки: `npm test` 2090/2090, `tsc --noEmit` чисто, `npm run build` прошёл. Браузерного скриншота нет (Chromium в контейнере не скачивается); превью статической разметкой страницы владельцу отдано отдельно.

## 2026-12-17 — Минимум цены услуги — маркер, а не запрет; «Аванс получен» в карточке (Claude)

- Ветка `claude/project-thread-pt20lv` от `00559d6`. Владелец 2026-12-17 (звонок): «минимум — это не запрет… маркер, насколько меньше продал менеджер, чтобы я видел статистику»; «менеджер мог пометить, что аванс получен, и в строке он просто пишет сумму»; «Все, давай, сливай, делай». Миграций нет.
- Запрет по min/max услуги снят везде, где он стоял для менеджера: сервер (`prepareServiceSolutions`), быстрая форма оболочки (`fastOrderPriceError` теперь отклоняет только отрицательную/нечисловую цену), строка карточки, окно направления, окно проекта (сумма → цена за ед.), старый `projectCardSetPrice`, ручной итог проекта. Максимум тоже стал ориентиром. Подсказка у цены: «ориентир: минимум $X». В справочнике услуг пояснение «Ориентир, не запрет».
- Цена за sq ft из суммы: окно проекта и быстрые строки уже считали её из суммы, теперь сумма ниже минимума сохраняется; в результате строки «Это ниже минимума $X…, владелец увидит это в статистике».
- Статистика: `projectBelowMinimumLines(o)` (недобор = (минимум − цена за ед.) × кол-во) и блок «Ниже минимума · по менеджерам» в «Отчётах» владельца: по менеджерам число проектов и недобор, ниже 15 последних проектов со строками.
- Аванс по уже запущенным проектам: в карточке проекта (владелец или ответственный менеджер, проект не закрыт, не «задним числом», не на шаге «КП принято», где аванс уже спрашивает следующий шаг) строка «Аванс уже получен? Впишите сумму» + способ + «Аванс получен». Записывается обычным платежом (`addOrderPayment`, заметка «Аванс») и `markOrderDepositReceived`, без нового поля.
- Проверки: `npm test` 2047/2047, `tsc --noEmit` чисто, `next build` проходит. Новый тест `below-minimum-and-deposit.test.ts`; старые тесты коридора переписаны под новое правило.


## 2026-12-17 — Один фильтр «День · Неделя · Месяц» на всех списках CRM (Claude)

- Слова владельца 2026-12-17 (звонок): «у нас везде должны быть фильтра. День, неделя, месяц. Везде, везде. Будь это проекты, будь это счета». Ветка `claude/project-thread-lq9psn` от `00559d6` (после PR 778). Сливать только по его «сливай». Миграций нет.
- Общий фильтр: `src/features/crm-shell/period.ts` (+ `period.test.ts`) и `period-filter.tsx` (хук `useCrmPeriod` и панель `CrmPeriodFilter`): Сегодня · Вчера · Эта неделя · Прошлая неделя · Этот месяц · Прошлый месяц · Всё время, с числом на кнопке и полосой дней для недели и месяца. Границы в часовом поясе того, кто смотрит; голая дата `YYYY-MM-DD` — этот же день. Выбор хранится в браузере по ключу `rp-crm-period:<экран>`.
- Где и по какой дате: лиды — когда пришёл (логика PR 778 перенесена в общий файл); проекты — дата создания (`createdAt` добавлен в карточку `crmShellCard`); клиенты — дата добавления (или первого проекта); задачи — срок, выполненные — день выполнения; склад, вкладка «Движения» — дата движения (сервер отдаёт до 400 последних, было 30); «Счета и карты» — кнопки периода, сервер принимает `from`/`to` (`dayRange` в `chronology.ts`), выбор месяца по-прежнему работает.
- В рабочей CRM: общий помощник `crmListPeriodBar` / `crmListPeriodRows` (тот же ключ хранения). «Ожидают оплаты» — по дате создания проекта, «Реестр КП» — по дате отправки (у черновика — создания). В «Деньгах» к месяцам добавлены Сегодня, Вчера, Эта и Прошлая неделя.
- Не тронуто: календарь (там уже неделя/месяц), Зарплата (уже неделя/месяц), Отчёты, Холодные звонки, Почта. PR 658 (фильтр месяца у проектов, Codex) этим перекрыт.
- Проверка: `npm test` 2051 зелёных, `npm run typecheck`, `npm run build` прошли; тесты периода прогнаны в поясах Лос-Анджелеса, Ташкента и UTC. Вид в браузере не проверен.
## 2026-12-17 — Умный поиск адреса, «Добавить услуги проекта», без «Смарт» по умолчанию, плёнка на весь проект, расстояние (Claude)

- Ветка `claude/project-thread-3vyopc` от `00559d6`. PR #784, владелец сказал «Давай» 17.12; выкладка отдельным номерным релизом (docs/RELEASES.md). Миграций нет.
- Адрес: с 14.12 «Новый проект» — короткая React-форма (#766) с простым полем, старый поиск остался в старой форме. Теперь одна умная строка с бесплатными подсказками (Photon → Nominatim CA → Nominatim US, ближе к LA выше, от 3 символов), выбор раскладывается в Street, Apt/Suite, City, State, ZIP; поля можно править, хранятся отдельно (`addressStreet/Unit/City/State/Zip`, у клиента в `addresses[]`). Так же — юр. адрес, адрес объекта и почтовый. Код: `src/features/crm-shell/address-suggest.ts`, `address-input.tsx`.
- Старые проекты: `prisma/seed.ts` при выкладке вызывает `backfillAddressParts` (`src/features/legacy-crm/backfill-address-parts.ts`) — заполняет только пустые поля из строки адреса, строку не трогает, пишет с проверкой ревизии; строки без города/штата/ZIP не трогает.
- «Добавить услуги проекта» на карточке ничего не делала: кнопка прокручивала к блоку `[data-project-card-services]`, которого на обзоре нет, а в новом /crm кнопка «следующий шаг» просто открывала карточку. Теперь открывает выбор направления/услуги (`projectOpenAddServices`), из /crm — `/crm/projects/<id>/services`.
- «Смарт» по умолчанию: новая быстрая строка брала `o.serviceTypes[0] || o.serviceType || 'smart_film'`, а у проектов из короткой формы `serviceType` пустой; синхронизация ещё и записывала `smart_film` в проект. Теперь направления нет, пока менеджер не выберет; сохранение без направления не проходит («не выбрано направление» / «выберите направление»). Данные уже созданных проектов не менялись — список проектов 16–17.12 для проверки в отчёте PR.
- Плёнка на весь проект: `o.projectFilmByScope[направление]`, выбор в замере, в окне направления и в карточке ввода. Подставляется во все окна и строки направления без плёнки или с прежней плёнкой проекта, и в новые окна/строки; плёнка, выбранная вручную на окне или помещении (`filmFrom: 'manual'`), не перезаписывается. Снятие плёнки проекта окна не очищает.
- Расстояние: считалось только при смене адреса в карточке ввода; новые проекты из короткой формы его не запускали, а неудачный поиск в кэше (`{notFound:true}`) считался найденным и давал пустое расстояние. Теперь считается при открытии проекта (обзор, расчёт, карточка ввода) раз на адрес, с запасным бесплатным Photon; ручное расстояние не перезаписывается; на обзоре видно «N миль от офиса».
- Следующий шаг (не делали): статистика по районам/ZIP.
- Проверки: `npx tsc --noEmit` — ок; `npm test` — 2057/2057; синтаксис legacy-скриптов — ок. В браузере не проверено; внешние сервисы поиска из контейнера закрыты (403), поиск проверен тестами с подменой ответа.

## 2026-12-17 — «Проекты → Список»: строки не растягиваются, теги читаются, список не рисует всё сразу (Claude)

- Ветка `claude/project-thread-bs7roo` от `00559d6`. Владелец (iPad, голосом): «страница проекта полностью не прогружается… видны искривления», «выбрал режим список, и у меня не прогружаются проекты». На его скриншоте шапка и каждая строка таблицы по ~300 px, на экране два проекта.
- Причина кривизны: у `.rp-crm` стоит `overflow-wrap: anywhere` (с релиза Living Glass 2026-12-08), таблица сжимала «Следующий шаг» до одной буквы, текст шёл буква на строку. Таблица теперь `[overflow-wrap:normal]`, заголовки в одну строку, у «Клиент · адрес», «Тег» и «Следующий шаг» минимальная ширина, следующий шаг и имя клиента — максимум 2 строки; на узком экране таблица листается вбок.
- Почему «не прогружаются»: с 2026-12-14 («Keep every project on the new board») список и доска получают все закрытые проекты, и список рисовал их все сразу, каждый со своим редактором тегов. Теперь сначала 60 строк, следующие подгружаются при прокрутке или по «Показать ещё · N». Поиск ищет по всем.
- Теги: на тёмной (emerald) таблице «Не дозвонился» был тёмным текстом на тёмной полупрозрачной заливке. `tagChipStyle` теперь даёт светлую заливку цвета тега (смесь с белым, 92 % непрозрачности), рамку цвета тега и текст, затемнённый до контраста 4.5:1 на светлом и тёмном фоне. Квадратные и цветные, как просил владелец 2026-12-13.
- Скорость сервера замерена локально на 400 проектах: `/api/v1/crm-ui/projects` 0.2–0.4 с (первый раз 1.9 с, сборка скрипта), 112 КБ. Узкое место не сервер, а отрисовка в браузере и рабочая CRM в скрытой рамке (1.4 МБ + весь workspace). Рамку в этом PR не трогал.
- Тесты: `tag-colour.test.ts` (контраст всех стандартных тегов), `project-list-layout.test.ts`; e2e `crm-shell.browser.ts` получил вид iPad 1180×820 и проверку высоты строк списка (шапка ≤ 60 px, строки ≤ 120 px), у тестового проекта два тега. `npm test` 2046/2046, `tsc` чисто. Браузера локально нет, вид проверяет CI по скриншотам. Миграций нет.

## 2026-12-16 — КП по смарт-плёнке в продающем порядке + PDF-презентация (Claude)

- Ветка `claude/project-thread-izwzn6` от `cb04174`. Владелец сказал «Сливай КП» 2026-12-16 вечером (LA); слито в `main` и выходит релизом. Миграций нет.
- Владелец одобрил макет 2026-12-16 и попросил PDF как премиальную презентацию с фото («мы продукт будущего»). Если главное направление КП — смарт-плёнка (`proposalDirections(items)[0] === "smart"`), публичная страница КП идёт так: 1) только демонстрация во весь экран, фото стекла и кнопка вкл/выкл, без «Согласовать»; 2) боль клиента «проблема → как решаем»; 3) плюсы, о которых не знают; 4) услуги с ценой у каждой строки, выбор цвета плёнки и опции переключателем, кнопка «Ознакомиться с технической частью» (чертёж по замеру, схема подключения, характеристики, 3 визита); 5) итог, одобрить → подписать → оплатить. Форма согласования, сохранение выбора и оплата — прежние. Остальные направления не менялись.
- «Скачать презентацию (PDF)» печатает отдельный документ Letter без полей: обложка с фото, боль, плюсы, ваша плёнка, стоимость выбранных строк, технические листы по помещениям, задняя обложка с контактами.
- Выбор цвета и опций сохраняется сам через секунду после нажатия, без подписи. Стоимость в PDF делится на листы по 8 строк, итог всегда на последнем. Характеристики плёнок (как на обычной странице КП) видны у строк и в PDF.
- Новые файлы: `src/components/smart-proposal-story.tsx`, `src/features/proposals/smart-story.ts` (+ тест), `app/proposal-smart-story.css`, фото `public/proposal/smart/`. Технический блок вынесен в `SmartTechnicalPart` в `proposal-service-showcase.tsx`.
- Не обещаем неподтверждённое: процент UV, потребление, 48 В. Экран для проектора и удержание осколков остаются формулировками, которые стоит подтвердить у производителя.
- Проверка: локально `node_modules` нет, установка зависимостей требует «да» владельца, поэтому тесты, typecheck и сборку проверяет CI на PR. Вид в браузере не проверен.

## 2026-12-16 — «Выполненный проект»: расходы у каждой услуги и кнопка «Добавить проект» (Claude)

- Ветка `claude/project-thread-i1mvcq` от `cb04174`. Владелец: «у каждой услуги есть свой расход… возможности ввести расходы нет», «после ввода нужна кнопка „добавить проект“», «раздел выполненные работы не работает».
- У услуги без плёнки (блок питания и т.п.) вместо пустого «Плёнка: без плёнки» — поле «Закупка / материал, $». Под каждой услугой блок «Расходы этой услуги» (+ электрик, доставка, наёмный специалист…). Это обычные прямые расходы проекта с `serviceId` услуги (`line:<id>` / `offering:<id>` / `direction:<id>`), поэтому себестоимость, маржа и отчёты по услугам считают их без новой формулы. Раздел 4 теперь только для расходов на весь объект; при удалении услуги её расходы уходят вместе с ней.
- Внизу черновика одна кнопка «✓ Добавить проект» и строка «что осталось заполнить». Владелец: закрывает проект тем же `closeQuickProjectAsCompletedWith`, но сначала ждёт подтверждения сервера; если сервер не принял — черновик возвращается, ничего не посчитано. Менеджер: кнопка передаёт заполненный проект владельцу (`historySubmittedAt`), в списке он с меткой «ждёт владельца» и наверху. Сервер по-прежнему даёт закрыть проект с деньгами только владельцу.
- Что было сломано: в черновике сервер возвращает `paid` / `paidAt` / даты монтажа к старым значениям, поэтому оплата и дата окончания пропадали после обновления (без «Режима наладки» сохранение ещё и отклонялось). Теперь черновик хранит их в `historyPaid`, `historyPaidDate`, `projectEndedAt`, а «Добавить проект» делает из них оплату и даты. У замерщика не было поля «Дата замера», хотя без неё проект не закрывался — добавлено. «Итог проекта» вручную у менеджера заблокирован (сервер это отклонял).
- Вторая часть (экран согласован владельцем 2026-12-16: «эту логику реализуй в текущем дизайне»), в тех же стилях карточки:
  - Клиент: имя, фамилия, email, телефон, B2C/B2B (у B2B — компания), тип недвижимости (`order.siteType`), «Откуда пришёл» (`client.source`, те же значения, что в карточке клиента). `client.name` собирается из имени/фамилии или компании, чтобы списки и отчёты показывали его как раньше.
  - Адрес — тот же умный поиск, что в карточке клиента (Google Places или бесплатный OpenStreetMap): выбранная подсказка сохраняется один раз вместе с улицей/городом/штатом/ZIP и пересчитывает расстояние; текст без подсказки тоже сохраняется. Почему поиск «перестал работать» в других местах, здесь не проверялось.
  - «Монтажники на весь проект»: одна отметка ставит монтажника на все услуги; у каждой услуги остаются свои монтажники и своя дата.
  - Под плёночной услугой — сколько этой плёнки на складе. Если не хватает, видно сколько, и что при «Добавить проект» создаётся заявка на закупку, а после прихода задним числом плёнка списывается (уже существующий путь `historyIssueFilm` → `historyIssueFilmShortage`).
  - Менеджер нажал «Добавить проект» → каждому владельцу уведомление «Внести расходы: <номер>» со ссылкой на карточку; у владельца такие проекты стоят отдельным списком «Внести расходы · N» над черновиками, в карточке подсказка, кто и когда передал.
- Третья часть (по скриншоту владельца с боевой страницы 2026-12-16): все даты в карточке открывают календарь по клику, у них границы 2015…следующий год, и год вроде 0002 (недопечатанный) не сохраняется — поле подсвечивается и при выходе возвращает сохранённую дату. Расстояние от офиса считается только для адреса из подсказок или вписанного с ZIP; для текста вроде «CA west 615» вместо миль подсказка «выберите адрес из подсказок».
- Не вошло: «не на каждое окно, а на помещение» — ждёт ответа владельца, что именно ставится на помещение.
- Не исправлено здесь: после закрытия списание плёнки со склада меняет `_inventory*`, а сервер принимает это только в «Режиме наладки» (так же у старых путей «Готово»). Миграций нет.
- Проверки: тесты карточки ввода (history-entry-card, history-section, done-issues-film, quick-entry) — 69 проходят (в том числе 5 новых на вторую часть и 2 на даты и расстояние); весь `npm test` — те же 59 падений, что и на `main` без изменений (окружение: prisma/внешние сервисы). Владелец сказал «выкладывай» 2026-12-16 14:16Z.

## 2026-12-16 — Цветная метка источника лида (Cursor)

- Ветка `cursor/crm-lead-source-f1e5`, после хотфикса и #763. Владелец сказал выкладывать лиды.
- На каждом новом лиде метка источника: Meta (FB/IG), Google Ads, форма Google, сайт, звонок CallRail, WhatsApp, Telegram, почта, Yelp, реферал, органика, неизвестно. Правила смотрят UTM, click id, referrer, канал и CallRail. Сайт CRM принимает эти поля, если их прислали; сайт rolan-pro.com не менялся.
- ИИ-классификация неизвестных выключена (`lead_source_settings.ai_enabled` = false). Менеджер меняет метку одним выбором; кто и когда — в `source_tag_by` / `source_tag_at`. Исходные признаки остаются в `source_raw`.
- Метка видна в «Новых лидах», фильтр по источнику, отчёт 7/30/90, и переносится на проект при «Создать проект». Срок SLA на карточке проекта остаётся.
- Миграция только добавляет колонки и таблицу настройки. Скрипт `scripts/backfill-lead-sources.ts` по умолчанию ничего не пишет. На боевую базу его не запускать, и не с `--write`.
- Перед выкладкой: `/home/runcloud/backups/crm-db/rolanpro-<UTC>-<sha>.dump`. Откат: Actions → Rollback production. Старый код новые колонки не читает.

## 2026-12-16 — Лиды отдельно от проектов (Cursor)

- Ветка `cursor/crm-leads-sla-f1e5`, поверх хотфикса «Новые лиды». Владелец сказал выкладывать лиды.
- Разогрев лида (день 1 / 3 / 7) больше не уходит по проекту в статусе «new». Как только из лида создан проект, эта цепочка стоит. На экране «Новые лиды» звонок, «Новый лид» и «Создать проект» остаются. На карточках проектов — срок SLA от даты создания.
- Новая автоматическая отправка не включалась. Миграций нет. Перед выкладкой: копия `/home/runcloud/backups/crm-db/rolanpro-<UTC>-<sha>.dump`. Откат: Actions → Rollback production.

## 2026-12-16 — «Новые лиды» в меню и кнопка «Новый лид» (Cursor)

- Ветка `cursor/crm-lead-nav-f1e5`. На живой CRM пункт был во второй группе меню и его не было в телефонной полосе (Главная / Проекты / Календарь / Меню). Кнопка «+» создавала проект, а плитка «Лиды» только открывала список. Создать лид с экрана было нечем.
- «Новые лиды» стоит в группе «Главное» у владельца и менеджера и в телефонной полосе (подпись «Лиды»). «Новый лид» в верхней полосе и в «+» рабочей CRM пишет в существующий `POST /api/v1/leads`. Новых колонок нет.
- Часы Лос-Анджелеса в верхней полосе заполняются после открытия страницы, чтобы минута между сервером и телефоном не ломала страницу.
- Дальше, отдельным «да» владельца на лиды: #763, затем #771. Деньги (#761, #762, #764, #765) не выкладываются.

## 2026-12-15 — Verified Residential website calls

- Codex on `codex/residential-phone-20261215` from `110ffd00`. CallRail's combined import can include repeats. Sales may also reach a missed caller on an ordinary phone. Evaluate the first inquiry once, using the original website tracking pool, exact Google account and Residential campaign, click evidence and the staff outcome. Check shared identities, overlapping forms, direct ad lines, invalid outcomes and consent before any bidding handoff.
- [PR #770](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/770) adds a separate Google click-only outcome for new signed Residential calls. A current staff Reached mark starts a 24-hour settlement period. The owner recovery endpoint reports exclusions and delivery separately. No database migration. See docs/CALLRAIL.md for rollback, including the queued-row check before reverting.
- Review caught a gap for clients held only in the legacy workspace. A regression with three conflicting client histories admitted four answered records before the fix and one after. Active and archived project links now participate at both eligibility checks. An ordinary conversion of the original lead into its own client still qualifies. The test also covers a client added before dispatch and the exact 24-hour boundary. CI on the previous head does not qualify the correction.
- Local Node 24 passed 1,992 tests, typecheck, production build and three CallRail end-to-end checks with PostgreSQL 17 and intercepted Google transport. The parallel reconciliation test caught an upsert race and passed after serialization. Verify the exact CI run and numbered release separately. The dedicated secondary action was created. Check the Ads ledger for actual campaign assignment and verify the first genuine call, click and Google receipt before claiming attribution. No live fixtures.

## 2026-12-15 — Sizes before launch, incoming messages for managers, snow without a cap (Cursor)

- Same branch `cursor/manager-create-and-chrome-136e`, PR #766. Not merged and not deployed. No database migration.
- A live project stays at «Новый» until every service has sizes (width, height and count, or a quantity). The screen names what is missing. A measurement visit is still optional; a later visit overwrites those sizes. «Проект задним числом» uses the existing completed-project card and does not require sizes.
- Incoming SMS or WhatsApp with no project yet is shown to managers, and they get the in-app notice. A WhatsApp or SMS reply also queues a phone push when push is turned on. Provider webhooks stay public. If messages still do not arrive, the server needs `APP_URL` or `TWILIO_WEBHOOK_BASE_URL` equal to `https://rolanpro-crm.143-110-136-211.sslip.io`, and Twilio’s inbound webhook must be `POST` to `/api/webhooks/twilio/inbound`. Those values are not in this repository.
- Deploy: a merge to `main` runs CI. When CI succeeds, «Deploy production» builds the release and the server at 143.110.136.211 switches to it. This PR is not merged.
- The permanent-company link collects company fields. A full client portal is not in this PR.
- Not touched: production data, secrets, live integrations, deploy.

## 2026-12-15 — Compact project card, direction cards after create, snow without a cap (Cursor)

- Same branch `cursor/manager-create-and-chrome-136e`, PR #766. Not merged and not deployed.
- After «Создать» the project opens on large direction cards. Each card opens that direction’s existing window (its services, film and sizes). An empty project no longer offers only the small «+ Направление / услуга». A project that already has a direction keeps that small button for adding another one.
- The client block, the «Проекты / имя» row and «Редактировать проект» are shorter, so the work area starts higher.
- The yellow «Режим внедрения» stripe is hidden. The mode is still on: stage checks are skipped, clients get no messages, and closing an old project does not take film from stock. The owner switches it in «Настройки».
- New Year on the logo is falling snow only. The white cap over «ROLAN» is gone. «Выключить праздничный логотип» in the menu still turns the snow off on this browser.
- A manager’s typed price is refused when it is outside that service’s minimum and maximum. A size missing a side is not saved as 1 sq ft. A service marked without film keeps that mark.
- Not touched: production data, secrets, live integrations, deploy. No database migration.

## 2026-12-15 — A manager can create a project; plain sidebar; one header row (Cursor)

- Branch `cursor/manager-create-and-chrome-136e`. Not merged and not deployed. The owner approves the merge.
- Creating a project: the short form saved it onto the first linked employee card. When that card was not the manager card (an older installer card listed first), the project was not the manager's, so it did not appear for them and the page misbehaved. It is now saved on the card of their role, the same card the shell already uses. A missing complexity number no longer crashes the new-project window or the project card. The form does not save until name, surname, phone, email, project address, client type and source are filled, and it shows the missing field under that field. A permanent company gets a link (`/company-intake/…`) the client opens to type company details onto the same card. No new database table: the link lives on the client in the existing workspace. Mail and SMS are not sent. A website lead, a call and a WhatsApp message now keep their own source on a new project, and the name, phone, email and address from that first contact stay on the card. The summary on the right of the form lists each fact on its own line. Choosing an existing client fills email, mailing address, WhatsApp, Telegram, Instagram, type, relationship and source from that card. WhatsApp becomes the phone number when that number already has a WhatsApp chat and the card has no separate WhatsApp number. The manager can still change any of those fields. Services on that same form are large cards: a direction, then the service from the price list, then the film, then width, height, how many and the price. A manager can sell without a measurement visit. The size is stored as the existing quick line (`measurementBy: client`). The old project window is unchanged.
- The light streaks and glow at the bottom of the left menu are removed. The green “saved” notice no longer sits under the chameleon.
- Weather, time, messages, the bell and the name are one compact row on a computer. On a phone they stay one row, with only the weather mark and degrees beside the bell and the photo.
- Not touched: production data, secrets, live integrations, deploy.

## 2026-12-14 — CallRail missed-call recovery

- Codex [PR #760](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/760) on `codex/paid-call-recovery-20261214`, from `f556145c`. Signed outbound receipts add attempts to an unambiguous original missed inquiry. The existing manager Reached tag confirms one contact even from a regular phone. Owner-only 90-day aggregate in `/api/v1/integrations/callrail/recovery`. No migration or new advertising sender.
- Local Node 24 with GNU utilities passed 1,971 tests, typecheck, production build and both signed CallRail tests through local Next.js and disposable PostgreSQL 17. Claude reviewed the contact and attribution rules. No live test leads, calls or ad uploads.
- Check exact CI, numbered release and Outbound Post-Call configuration in the PR. See docs/CALLRAIL.md for reversal and live verification. Confirm the first real callback, native tracker identifier and staff mark before relying on provider counts. Never resend an existing CallRail conversion.

## 2026-12-14 — Release 1.1: погода, время и рабочий день в верхней полосе (Cursor)

- Ветка `cursor/crm-release-1-1-bar-f1e5`, поверх `main` после телефонной оболочки. Владелец сказал выкладывать.
- В общей верхней полосе /crm: погода Agoura Hills (°F, Open-Meteo, без ключа, ответ сервера 15 минут; если не ответил — блок скрыт), часы America/Los_Angeles, полоса рабочего дня 8:00–17:00. На компьютере полоса целиком рядом с колокольчиком. На телефоне остаётся одна строка (меню, логотип, поиск, колокольчик, имя); в ней только значок погоды и градусы.
- Не тронуто: интеграции, исходящие клиентам, миграции.

## 2026-12-14 — Телефонная оболочка и общий вид разделов (Cursor)

- Задача: на телефоне одна верхняя строка, поиск иконкой, тема и обновление в меню, «+» над вкладками, полный лист нового проекта, общий изумрудный вид у каждого раздела и у кабинетов монтажника и замерщика.
- Выложено релизом v2026.12.14-3, коммит `767b8410`. Резервная копия базы: `/home/runcloud/backups/crm-db/rolanpro-20261214T132556Z-767b8410b0f5bfa7b4cfb18a39bfd73df011b9e9.dump`. Проверка снаружи: /login 200, /api/health ok. Раннер GitHub до публичной страницы не достучался; сервер при этом уже работал на этом коммите.
- Перед этим #758 выложен как v2026.12.14-2, коммит `3bc0fd37`, копия `/home/runcloud/backups/crm-db/rolanpro-20261214T123246Z-3bc0fd3737d14890787cd24804720cd509ff3543.dump`. /login 200, /api/health ok.

## 2026-12-14 — Release 1: единая оболочка и главная (Cursor)

- Задача: утверждённый редизайн Release 1 на существующей CRM, без новой системы и без выкладки. Ветка `cursor/crm-release-1-shell-f1e5`. PR открыт, в `main` не слито.
- Оболочка `/crm`: фон `public/brand/bg-ocean-interior-4k.jpg` без размытия, тёмная изумрудная панель с цветными иконками и неоновыми прожилками, квадратные карточки, шрифты Unbounded и Wix Madefor Display, мята `#8FD0B4`. Верхняя полоса «роль · ROLANPRO / раздел / подзаголовок» убрана и в `/crm`, и внутри встроенной рабочей CRM (`embed-frame.ts` прячет её `.app-topbar`).
- Общий верх: «+» действие экрана, поиск рабочей CRM (`crmGlobalSearchHits`), сообщения и колокольчик со счётчиками, фото или инициалы, имя и роль. Праздничный логотип сам выбирает ближайший праздник (сейчас снег); выключается в меню сотрудника; `prefers-reduced-motion` останавливает снег.
- Главная: живые KPI, воронка, приоритеты, «С кого получить деньги», направления по реальной сумме, монтажи на 7 дней. Полосы «Отзывы» и «Академия» на главной нет (пункты меню на месте). Маржа в приоритетах только у владельца и только если экономика заказа её уже считает. Пустой виджет не заполняется выдуманными числами.
- Не тронуто: интеграции, КП и его шаблоны, телефон (424) 325-0512, миграции, деплой. Откат: закрыть PR или не сливать его. «Режим внедрения» по-прежнему в содержании рабочей CRM.
- У каждого экрана /crm есть h1 с названием, скрытый из вёрстки (класс `rp-screen-title`), чтобы полоса заголовка не вернулась, а проверка «есть заголовок» и чтение с экрана остались. Пустой экран отзывов говорит «Пока нет отзывов от клиентов.», иначе во встроенной странице без своей шапки не остаётся текста.
- Визуальная полировка по скринам владельца (тот же PR, до выкладки): стекло карточек изумруднее и с неоновой кромкой, светящиеся кольца KPI и полосы воронки, ярче иконки и прожилки, градиент у главной кнопки, снег на логотипе виден. Колонки проектов получили ту же кромку.
- Правка по ревью: на телефоне встроенный раздел сдвигается на измеренную высоту шапки; поиск повторяется, пока рабочая CRM не ответит; язык RU/EN идёт через `crmToggleUiLanguage`, потому что `state` снаружи страницы не виден.
- Проверка на этой ветке: `npm test` 1954/1954, `npm run typecheck`, `npm run build`. Локально на пустой базе с демо-рабочим пространством CRM (не боевые данные, исходящие почта/SMS не включены): вошёл менеджером и владельцем, открылись Главная, Проекты, Лиды, Клиенты, Календарь, Склад, Задачи и разделы рабочей CRM из меню (холодные звонки, КП, выполненные, монтажники, услуги, зарплата, отчёты, академия, рефералы, отзывы). Полосы «роль · ROLANPRO / раздел» нет. Снимки до/после — в отчёте PR. В `main` не слито, на сервер не выкладывалось.
- До выкладки: на экране одна оболочка. «Прежний экран» убран с Лидов, Календаря, Клиентов, Задач и Склада (у Склада действие «Приход, списание, заявка» остаётся одно, в верхней полосе). У «Нового проекта» нет второй белой шапки и нет второй кнопки «+» над формой. Встроенный раздел не получает ещё одну кнопку «+ Создать проект» сверху: «+» экрана — тот, что у самого раздела. Второй поиск в холодных звонках и в реестре КП скрыт, поиск один — в верхней полосе. Страница не скроллится вместе с меню: скролл один, у содержимого.
- Создание и открытие проекта больше не уводит на отдельную страницу /legacy-crm. Почта, счета и центр управления открываются из того же меню. Фон оболочки — WebP 1280 на телефоне и 2560 на компьютере (исходный JPEG 838 КБ на телефоне не грузится). Рабочая CRM на главной стартует после первого экрана, а не вместе с ним.

## 2026-12-13 — Карточка проекта без старого меню; теги квадратные и полупрозрачные (Claude)

- Владелец: «снова подгружает старой версии… старый дизайн». Проверено в браузере менеджера: проект из /crm открывается страницей /legacy-crm?workspace=project, и слева было старое меню рабочей CRM («CRM Operating System», «Пульс бизнеса»). Теперь там меню /crm: те же пункты, цветные иконки и адреса, «Проекты» отмечены. Уход по меню ждёт до 6 с, пока правки карточки уйдут в облако. Файлы: `src/features/legacy-crm/direct-project-menu.ts`, `app/legacy-crm/route.ts`, строка меню в `private/legacy/rolanpro-crm-cloud.html`.
- Владелец: «теги… квадратными и прозрачными цветными». Тег — квадратная плашка: заливка цветом тега на 22 %, рамка этим цветом, текст темнее. Список проектов, плитка проекта, рабочая CRM (`tag-colour.ts`). PR 747 (сплошная заливка) этим заменяется.
- Не сделано: сама карточка всё ещё грузится ~5 с (разбор страницы рабочей CRM в 4 МБ) — отдельный шаг.
- Проверка: `npm test` 1937/1937, `npm run typecheck`. В браузере после выкладки не проверено.
## 2026-12-13 — Сообщения и колокольчик сверху: цветные объёмные иконки, заметный счётчик (Claude)

- Owner, 2026-12-13: «ты забыл про иконку сообщений сверху и уведомления». Branch `claude/project-thread-xls956`.
- `public/brand/menu/messages.webp` и `bell.webp` (72 px) — Microsoft Fluent Emoji 3D «Speech balloon» и «Bell», MIT, как меню #746. Верх /crm (`src/features/crm-shell/unread-bell.tsx`): вместо серых линейных значков эти картинки 26 px, кнопки 44 px, при непрочитанных кнопка с красной рамкой и фоном, счётчик крупнее и с обводкой. Верх рабочей CRM: эмодзи 💬 и 🔔 заменены теми же картинками (`.topbar-3d-icon`); внутри /crm он по-прежнему скрыт, адреса и onclick не менялись.
- Проверка: тест в `unread-bell.test.ts`; весь `npm test` (1932), `npm run typecheck`, `npm run build`. В браузере не проверено (нет браузера в среде).
- Следующий шаг: слияние по слову владельца «сливай», выкладка релизом с откатом.

## 2026-12-13 — «Как увидит» открывается в полном размере (Claude)

- Владелец: предпросмотр КП в CRM был маленьким окошком телефона, «ничего не понятно».
- Шаг «Как увидит» теперь открывает окно КП широким (до 1320px), страницу клиента — во всю ширину.
- Переключатель «Компьютер / Телефон» (по умолчанию компьютер, выбор запоминается) и кнопка «На весь экран» (Esc или «Свернуть» — обратно).
- Код: private/legacy/production-stages.js (proposalWizardPreviewHtml и соседние), стили в private/legacy/rolanpro-crm-cloud.html, тест src/features/legacy-crm/kp-preview-full.test.ts.

## 2026-12-13 — В КП заменена шапка, главная кнопка зовёт нажать (Claude)

- Владелец 13 дек: после релиза КП открывалось со старой шапкой (синее небо, «Window film proposal prepared for»). Причина: PR 738 добавил блок направления под старую шапку, а саму шапку не заменил. Сервер работал на нужном коммите.
- Теперь `ProposalCover` (src/components/proposal-service-showcase.tsx) — шапка КП: фото направления на всю ширину с «до / после», настоящий логотип в светлой ячейке, заголовок направления, кому и адрес, сумма, вкладки направлений. Без направления — та же шапка с общим заголовком.
- Главная кнопка «Согласовать КП →» (после подписи «Перейти к оплате →») ведёт к блоку согласования `#proposal-approve`, пульсирует мятным кольцом; кнопка «Согласовать КП» тоже. Анимация выключается при prefers-reduced-motion.
- Цвета страницы КП переведены с синего на брендбук (изумруд и мята) через переменные `--rp-*` в app/proposal-premium.css; переключатель языка тоже.
- Окно «Как увидит» в /legacy-crm показывает эту же страницу /proposal/[token], отдельного шаблона там нет.

## 2026-12-12 — Направления плёнки в CRM показаны настоящими фото, а не значками (Claude)

- Owner, 2026-12-12: «иконки в СРМ сделай реалистичным»; правило 10 дек — только фотореалистичные изображения. Branch `claude/project-thread-xls956`.
- Пять фото направлений `public/brand/directions/{solar,protective,smart,decorative,privacy}.jpg` (640×400) — кадры из фото, которые уже есть в репозитории (`public/proposal/services/*-after.jpg`, `smart-how-on/off.jpg`, `public/landing/hero-window-film.jpg`); ничего не нарисовано. Путь к фото — поле `photo` в `DIRECTIONS` (`src/features/legacy-crm/entity-tokens.ts`).
- Прежняя CRM: помощники `rpDirPhotoSrc`, `rpDirPhoto`, `rpDirCover`. Фото вместо эмодзи: карточки направлений в «Добавить услугу» (касса), «Услуги и цены» (плитки и заголовки), выбор направления в замере и заголовки замера, метки направления в замере, Академия (фильтры, карточки, уроки). «Общее по объекту» (🧰) фото не имеет — остаётся значок.
- Остались значками нарочно: меню слева, кнопки, маленькие цветные метки направлений в списках и календаре (фото 14 px не читается), схемы типов окон и замера (это чертежи).
- Проверка: новый тест в `entity-tokens.test.ts`; весь `npm test` (1904), `npm run typecheck`, `npm run build` — зелёные. Вид в браузере не снят (нет браузера в среде).
- Следующий шаг: слияние по слову владельца «сливай»; выкладка одним релизом вместе с новым КП (#738).

## 2026-12-12 — Правки, сделанные прямо на сервере, сохранены в ветке и сняты с живой CRM (Claude)

- Выкладка PR #738 встала: в папке кода на сервере были три коммита, которых нет в GitHub (`50235ec0` единый интерфейс проекта и контактов, `09e62387` цветные теги и пиктограммы, `e3468426` назначение работы из календаря; автор «ROLANPRO Release»). Сторож уже выложил их, живая CRM работала на `e3468426`.
- С ними не проходит проверка CI «Clean database build and end-to-end gate»: проект снова открывается во второй рамке (`duplicate workspace frame`, «one direct working card is required») — против правила «одна CRM» (задача №1 с 8 дек).
- Решение: коммиты сливаются в main как предки (чтобы сервер шёл `git merge --ff-only`), но их изменения в этом же PR сняты; дерево кода = main после #738. Сами правки целиком лежат в ветке `server-copy-2026-12-12` и возвращаются отдельным PR после проверки (сначала выяснить у автора, что и зачем).
- Новый ручной workflow «Repair production checkout» (только чтение на сервере): показывает, что есть только на сервере, и публикует это веткой `server-copy-<дата>`.
- Правило прежнее: код на сервере не правится и не коммитится руками, только PR → main → релиз (docs/RELEASES.md).

## 2026-12-12 — КП клиента по направлениям: смарт, солнцезащитная, декоративная, защитная (Claude)

- Owner, 2026-12-12: «Реализуй кп СРМ для каждого направления». Образец — демо «RolanPRO — КП по услугам» от 10 декабря. Branch `claude/project-thread-o12mfo`. Второй системы КП нет: доработана страница клиента `/proposal/[token]` (`ClientProposalView`).
- Направление позиции — по `service_type.service_code` (SMART/SOLAR/SAFETY/DECORATIVE, PRIVACY → декоративная), у старых без кода — по названию; считаются плёночные позиции (строка без направления, которой прежняя CRM ставит SOLAR_FILM, лишнюю вкладку не даёт). Несколько направлений — вкладки, главное (по сумме) первым. Код: `src/features/proposals/service-showcase.ts` (данные и расчёты), `src/components/proposal-service-showcase.tsx` (экран), стили `app/proposal-services.css`.
- У каждого направления: фото до/после (фотореалистичные, `public/proposal/services/`, правило 10 дек), заголовок, подзаголовок, три факта, свои три шага в блоке «Что происходит после согласования». Если направления нет (только снятие плёнки и т. п.) — прежний блок «Рекомендуемое решение» и прежние 4 шага.
- Смарт сверх того: «как работает» (2 фото), 6 преимуществ, технические данные — только подтверждённые строки (`SMART_SPECS`, `confirmed: false` клиент не видит: светопропускание, матовость, 48 В, 6 Вт/м², время переключения, UV, срок службы, гарантия, температура), ссылка на паспорт по цвету плёнки (страница паспортов, не внутри КП; адрес в одном месте `SMART_PASSPORT_BASE`), стандартный чертёж SG-1 по каждому помещению (стёкла с размерами в дюймах, схема A–D, блок по 6 Вт/м² + 20 %, штамп с настоящим логотипом `public/brand/rolan-pro-logo-dark.svg`) и легенда четырёх схем.
- Прежняя CRM (`projectProposalItemsFromEstimate`): в снимок замера каждого смарт-стекла добавлено `smart: {control_mode, control, power_supply_model}` (у остальных `null`). У КП, опубликованных раньше, схема угадывается по позициям (Multi-Zone → мультизона, Wi-Fi/Lutron/голос → Wi-Fi).
- Задел под параллельную задачу (спецификация генерации чертежа и паспорта): чертёж собирает одна функция `smartDrawingSvg(plan)`, план — `smartRoomPlans(items)`; паспорт — `smartPassportLinks`. Заменяются в одном месте.
- Проверка: `src/features/proposals/service-showcase.test.ts` (10 тестов), весь `npm test` (1899), `npm run typecheck`, `npm run build` — зелёные; страница отрендерена на тестовых данных (EN/RU, одно и два направления, без направления). Как выглядит в браузере и на телефоне — не проверено (нет браузера в среде). Печать/PDF КП не менялась (новый блок в печать не идёт).
- Пересечения: PR #695 правит `client-proposal-view.tsx` и `proposal-premium.css` в других местах; PR #732 — чертёж для цеха в прежней CRM, параллельно. Слияние — только по слову владельца «сливай», выкладка — релизом с откатом.

## 2026-12-11 — Первый номерной релиз вышел, но страница релиза на GitHub не создалась: исправление (Claude)

- Owner, 2026-12-10 21:10 LA: «Обнови релиз» (ответ на «Сливать 731?»). PR #731 слит в 21:29 LA, сервер работает на `681d361`, номер `v2026.12.10-1` записан на сервере (`.rolanpro-crm-release-versions`); CRM отвечает (проверено через API CRM).
- Сбой: шаг «Publish the numbered release» упал с `Invalid previous_tag parameter`. Пока релизов нет, `gh api releases/latest` отвечает 404 и печатает тело ошибки в stdout, а шаг принял его за прошлый тег. Создать релиз вручную из сессии Claude GitHub не дал.
- Исправлено в `deploy-production.yml`: прошлый тег берётся, только если это настоящий номер `vГГГГ.ММ.ДД-N`; номер нового релиза учитывает и номера, уже записанные на сервере (иначе следующая выкладка в тот же день снова получила бы `-1`); повторный запуск берёт номер коммита и с сервера.
- Тесты: `src/features/core/deploy-release-number.test.ts` (5: первый релиз без прошлого тега, список изменений от прошлого, сервер не на том коммите, номер с учётом сервера и тегов, повторный запуск). Без исправления падают два.
- Проверка `/login` с раннеров GitHub опять не дождалась ответа (21:47–21:55 LA, как и в 20:06–20:14), хотя релиз активен; к этому PR не относится.

## 2026-12-11 — Каждое обновление CRM — релиз с номером и откатом в один шаг (Claude)

- Owner, 2026-12-10, как правило: «СРМ обновляй как все программы — релизы, чтобы можно было откатиться при проблемах в новой версии»; «и кодексу скажи, и GPT». Branch `claude/project-thread-fw9a7w`. Описание схемы: `docs/RELEASES.md`; правило записано в `AGENTS.md` и `.agents/PROTOCOL.md`.
- Что было: сервер собирал каждую версию в `/home/runcloud/rolanpro-crm-releases/<коммит>`, но `clean_old_releases` сразу удалял все, кроме текущей; вернуться можно было только новым коммитом с полной сборкой. Номеров версий и релизов на GitHub не было.
- Номер: `deploy-production.yml` выбирает `vГГГГ.ММ.ДД-N` (дата LA; повторный запуск для того же коммита берёт его прежний номер), пишет пару «коммит → номер» на сервер (`.rolanpro-crm-release-versions`), а после того как сервер подтвердил, что работает этот коммит, публикует GitHub Release со списком изменений (generate-notes от прошлого релиза) и подсказкой про откат. Шаг «Wait for server deployment» не менялся (кроме `id`), проверка `/login` осталась как была.
- Хранение: сторож (`deploy/watch-production.sh`) держит текущий релиз и два последних прошлых (`ROLANPRO_KEEP_RELEASES`, по умолчанию 3, минимум 2) и пишет историю включений (`.rolanpro-crm-release-history`).
- Откат: кнопка GitHub → Actions → «Rollback production» (`.github/workflows/rollback-production.yml`; пустое поле — предыдущий релиз, номер, коммит или `list`; галочка force) или `deploy/rollback.sh` на сервере. Скрипт пишет запрос сторожу; сторож запускает сохранённый релиз рядом, проверяет `/api/health`, переводит трафик через `port-switch.mjs` и останавливает текущий — без сборки и без миграций. Коммит, с которого откатились, «заморожен» (`.rolanpro-crm-hold`) и не выкатывается снова; следующий коммит в `main` снимает заморозку. Повторный откат уходит ещё на релиз назад: без номера берётся только релиз, выпущенный раньше текущего и не тот, с которого уже откатывались (вперёд никогда).
- База: перед откатом `rollback.sh` сравнивает миграции; удаление/переименование таблицы или столбца, `SET NOT NULL`, смена типа, обязательный столбец без значения по умолчанию останавливают откат (с `--force` — идёт дальше). Сравниваются миграции текущего релиза и все, что сервер когда-либо запускал (сторож копирует каждую перед запуском в `.rolanpro-crm-applied-migrations`); сторож повторяет проверку прямо перед переключением (запрос `<коммит>` или `<коммит> force`). Данные не трогаются; восстановления базы из резервной копии автоматически нет.
- Проверка: `src/features/core/watch-production-releases.test.ts` (19 тестов: сколько релизов хранится, запрос отката, заморозка и её снятие, несохранённый и больной релиз, выбор предыдущего, по номеру и коммиту, проверка миграций (в том числе запущенных раньше и повторная проверка сторожем), откат никогда не идёт вперёд, сквозной откат под нагрузкой с настоящим `port-switch.mjs` — ни одного неудачного запроса). На живом сервере не проверено.
- Ограничения: сразу после слияния на сервере есть только текущая сборка — первый откат станет возможен после следующего релиза. PR #698 (сборка в GitHub Actions) правит те же два файла в других местах; кто сливается вторым, подтягивает `main`.
- GPT: заметка с правилом — в папке Google Drive «RolanPRO — источник правды».

## 2026-12-10 — Бот в Messenger: узнаёт рекламу, на «позвоните мне» всегда отвечает «да» (Claude)

- Owner, 2026-12-10: «давай обновим бота на ФБ». Branch `claude/messenger-bot-20261210`. Внесены два его правила, которых в коде не было: 27 ноя — «бот должен определять, с какой рекламы пришёл клиент; если с рекламы смарта — сразу говорит про смарт»; 26 ноя — «если клиент просит позвонить, бот никогда не говорит „не могу“».
- Реклама (`integrations/facebook-messenger-worker/src/booking.ts`): `readAdReferral()` читает `referral` из события Messenger (само событие, первое сообщение, кнопка «Get started»): `ad_id`, заголовок объявления, `ref`. `applyAdReferral()` запоминает рекламу в данных лида и берёт из неё услугу (`detectServiceType` по заголовку и `ref`), если клиент сам услугу не назвал. В подсказке ассистенту: «клиент пришёл с рекламы «…», услуга известна — говори о ней с первого ответа и не спрашивай, какая плёнка нужна». Событие «открыл чат с рекламы» без текста только запоминается, бот молчит до первого сообщения. Нажатие «Get started» теперь получает ответ.
- В CRM уходит `ad_id`, `ad_title`, `ad_ref` (`facebook-messenger-core.ts`): в заметке лида строка `Ad: …` (как у лидов из мгновенной формы Meta), источник лида записывается через `persistLeadAttribution` (facebook / paid_social / заголовок объявления).
- Звонок: ассистент возвращает `wantsCall`; на просьбу позвонить бот отвечает «Of course! Our colleague will call you during business hours (Mon–Sat, 8 AM–6 PM Pacific)» и спрашивает номер и время; если время названо сразу и номер есть — подтверждает. В правилах разговора (`knowledge.ts`, общие с ботом WhatsApp): никогда не говорить «не могу позвонить».
- Исправлено попутно: ответ «818-555-0100, завтра в 10» на вопрос «номер и время?» — номер теперь попадает в лид (`splitPhoneAndTime`), а не теряется; без имени или номера бот не обещает звонок, а доспрашивает; время уходит в CRM полем `callback_time` при любой передаче лида.
- Тесты: `src/features/integrations/facebook-messenger-worker.test.ts` (+2). `wrangler deploy --dry-run` собирается. **Воркер выкладывается отдельно** (`npx wrangler deploy` из `integrations/facebook-messenger-worker`, нужен вход в Cloudflare под info@rolan-pro.com) — слияние в main бота не обновляет. Не выложено.
- Ревью Codex (2 замечания P2), исправлено в той же ветке 2026-12-10: (1) «позвоните завтра в 10, номер …» без имени — бот больше не отвечает «менеджер позвонит», пока лид не может попасть в CRM: время сохраняется, бот спрашивает имя, время уходит в CRM с полным лидом; (2) реклама из первого сообщения не теряется, когда второе сообщение пришло отдельным вебхуком в окне склейки (`BurstItem.ad`). Два теста с подменёнными KV, ассистентом и CRM прогоняют воркер целиком; на старом коде оба падают.

## 2026-12-10 — Signed website service-text consent

PR #725 (`codex/website-service-sms`) adds request-scoped proof for voluntary quote/contact service texts. An HMAC-authenticated CREATE persists the exact disclosure, version, original phone, source path and original acceptance time in the lead transaction. Duplicate CREATE and subsequent edits cannot grant or transfer permission. Existing customer-wide consent stays independent. The office can see the accepted number and date in Leads.

The program uses the configured Twilio sender and existing welcome settings. The customer-care confirmation identifies Rolan Pro, message frequency, rates, STOP and HELP. A recorded inbound SMS STOP for the sender suppresses a new welcome. The reviewed sender was confirmed approved for CUSTOMER_CARE by the website release owner. Google and Meta matching exclude the service number even when ad consent is independently granted. Rollback of the app can leave the additive receipt table intact.

Local verification used a disposable PostgreSQL 17 database and intercepted Twilio. Production activation follows the protected CI and deployment workflow. Align the website release to the live CRM version before enabling the new checkbox.

This file is the canonical live handoff for every device, chat, agent, and contributor.

## 2026-12-13 — Тёмная тема: текст на светлых блоках снова виден (Claude)

- Owner, 2026-12-13: «на светлом фоне в некоторых окнах белые буквы, они не видны» + снимок карточки проекта («КП и документы», «Состав проекта», «Расходы проекта», плашка пользователя сверху). Branch `claude/window-text-readable-20261213`.
- Причина: в тёмной теме цвет текста — светлый, а часть блоков рабочей CRM остаётся со своим светлым фоном. Решение в `src/features/legacy-crm/living-glass.ts`: список `LIGHT_BOXES` (142 класса) + `LIGHT_UTILITIES` (`.bg-<цвет>-50/100`) → внутри таких блоков цвета текста возвращаются к тёмным. Новый светлый блок — добавить класс в `LIGHT_BOXES`.
- Это заплатка, а не единый стиль: блоки остались светлыми на тёмном фоне. Единый шаблон карточки — отдельная задача.
- Тест: `living-glass-light-boxes.test.ts` (2). В браузере не проверено.

## 2026-12-12 — Меню /crm: цветные объёмные иконки (Claude)

- Owner, 2026-12-12: «сделай иконки меню реалистичными, цветными». Branch `claude/menu-icons-3d-20261212`.
- 25 файлов `public/brand/menu/<имя>.webp` (72 px, всего ~48 КБ) — Microsoft Fluent Emoji 3D, лицензия MIT, текст лицензии рядом (`fluent-emoji-LICENSE.txt`). Соответствие пункт → файл: `NAV_IMAGES` и `crmNavImage` в `src/features/crm-shell/nav.ts`. Рисует `NavIcon` в `shell.tsx` (меню 22 px, нижняя панель телефона 26 px); у пункта без картинки остаётся линейный значок lucide.
- Не тронуто: меню рабочей CRM (его видно только внутри карточки проекта) и кабинеты замерщика и монтажника — там прежние значки. Для Codex: `shell.tsx` и `nav.ts` правятся и в #723 — при обновлении #723 оставить `NavIcon` и `crmNavImage`.
- Тест: `nav-icons.test.ts` (2). В браузере не проверено.

## 2026-12-12 — Из карточки проекта возвращаемся в тот же интерфейс /crm (Claude)

- Owner, 2026-12-12: «я вошёл в проект с одного интерфейса, а вернулся в другой … у нас две CRM живут … срочно исправить вместе с Кодексом, сообща, не путайте». Branch `claude/card-returns-to-crm-20261212`.
- Причина: карточка проекта — единственный экран, который открывает рабочую CRM напрямую (`/crm/projects/<id>` → `/legacy-crm?workspace=project#/order/<id>`, single-entry там выключен). «← Проекты», пункт меню или закрытие карточки оставляли человека внутри рабочей CRM с её собственным меню.
- Исправление: `directProjectExitHtml` (`src/features/legacy-crm/single-entry.ts`), ставится в `<head>` только для прямой карточки у владельца и менеджера. Адрес карточки остаётся; любой другой адрес (`hashchange`) или экран меню без адреса (`history.replaceState` + `state.view`) уводит на тот же экран `/crm` по правилу `singleEntryTarget`. Перед уходом страница ждёт идущее сохранение (`cloudHasPendingChanges`, до 6 с) и скрыта (`data-rp-boot`).
- Для Codex: пока эта ветка не слита, не трогать `single-entry.ts`, строку `headUi` в `app/legacy-crm/route.ts` и `working-ui-address.ts`. Следующий шаг по «одной CRM» — отдельной задачей, см. issue с меткой в заголовке «Одна CRM: кто что делает».
- Тесты: `single-entry.test.ts` (+2). В браузере и на живой CRM не проверено.
## 2026-12-12 — «Клиент открыл КП» и «Клиент принял КП»: ещё и Telegram, и почта (Claude)

- Owner, 2026-12-12: «после того как клиент посмотрел, менеджер получает уведомление в бот Telegram, на почту и пуш, что клиент посмотрел / дал апрув». Branch `claude/project-thread-yj6bpt` (PR #684: колокольчик и пуш на первое открытие уже были в ней).
- Добавлено: `src/features/proposals/staff-notice.ts` (+ `staff-notice-core.ts`) — тем же людям (менеджер сделки или автор КП, все владельцы) уходит сообщение в Telegram-бот (`sendTelegramToUsers`, только тем, кто привязал чат) и письмо с ящика компании (`sendPrimaryGmail`) со ссылкой на карточку. Вызывается из `notifyProposalViewed` (первое открытие) и после `signPublicAgreement` (`notifyProposalSigned`). Ошибки канала не мешают клиенту открыть и подписать КП. Денег в текстах нет.
- Условия на живой CRM: Telegram — нужен токен бота в настройках и привязанный чат сотрудника; почта — подключённый Gmail. Без них канал молча пропускается. На живой CRM не проверено.
- Тест: `staff-notice.test.ts` (3).
## 2026-12-12 — КП: одна кнопка «Отправить клиенту», и в окне видно, ушло или нет (Claude)

- Owner, 2026-12-12: «нажимаю кнопку и не понимаю, ушло оно или нет … „Клиент согласен“ убери, эта логика устарела … просто кнопка „Отправить“ после проверки и пусть написано „Отправлено“». Branch `claude/kp-send-clear-20261212`.
- Шаг «Отправить» окна КП (`proposalWizardHtml`, `private/legacy/production-stages.js`): вместо четырёх строк-каналов (WhatsApp и SMS открывали чужое приложение, а CRM сразу писала «отправлено») — блок «Кому», одна кнопка «Отправить клиенту» и ответ в окне. Кнопка зовёт серверную отправку `POST /api/v1/proposals/<id>/send` (почта, а по телефону — WhatsApp или SMS через Twilio), пока идёт — «Отправляем…», потом «✓ Отправлено · время · какими каналами» или «Не отправлено · причина». Повторное нажатие во время отправки ничего не делает. Телефона без email теперь достаточно (`premiumSendCanonicalProposal(token, { quiet, anyContact })`).
- Убрано из окна КП: «🤝 Клиент уже согласен» и ссылки wa.me / sms:. Остались мелкими ссылками «Скопировать ссылку» (пишет «Ссылка скопирована») и «Все настройки КП» (была пустой светлой плашкой — текст не читался).
- Не тронуто: кнопка «Отметить КП принятым» на карточке проекта (тот же `projectAcceptProposalOffline`) — владелец назвал устаревшей кнопку в окне КП; про карточку нужен его ответ.
- Уведомления «клиент открыл / принял» — PR #684.
- Тесты: `kp-send-step.test.ts` (3), правки в `kp-agreed-offline.test.ts`, `direction-windows.test.ts`. В браузере и на живой CRM не проверено.

## 2026-12-11 — Имя бывшего замерщика больше не возвращается в кабинетах (Claude)

- Owner, 2026-12-11: «и отовсюду слово Алан — он везде меня преследует, его нет давно уже». Branch `claude/remove-alan-20261211`.
- Причина: в рабочей CRM (`private/legacy/rolanpro-crm-cloud.html`, блоки «REAL TEAM AUTO-RENAME» и `_teamCompensationModel20260916`) одноразовая миграция переименовывала встроенные карточки (`u_m1` → «Данилла», `u_z1` → «Зуфар» → «Алан», `u_i1` → «Ринат») и ставила оклады. Флаги «уже сделано» хранятся в состоянии, но `createFieldWorkspace` их замерщику и монтажнику не отдаёт, поэтому в их кабинетах миграция шла при каждой загрузке: замерщик `u_z1` там звался «Алан», и это имя писалось в историю проектов («Алан принял замер…», «Замерщик на объекте: Алан»). На живой базе найдено 18 таких записей (11 в проектах, 7 в архиве), последняя — 2026-12-11 04:54 UTC, все от `u_z1`. Карточки с этим именем в состоянии нет.
- Исправление: оба блока работают только в офлайн-файле (`!ROLANPRO_CLOUD`); имя убрано из `CORE_LOGIN_ACCESS`; при загрузке записи истории с этим именем показывают имя карточки, которая сделала шаг (или «Замерщик», если карточки нет). В тестовых данных имя заменено.
- Тест: `src/features/legacy-crm/former-employee-name.test.ts` (3; на прежней странице падают). На живой CRM не проверено. Записи истории исправляются в памяти при загрузке; в базе они перезапишутся при следующем сохранении проекта.
## 2026-12-11 — Прежний вид рабочей CRM больше нельзя включить (Claude)

- Owner, 2026-12-11: «удали старый дизайн из кода». Branch `claude/remove-old-look-20261211`.
- Убраны оба пути к прежнему виду: переключатель «Прежний стиль / Новый стиль» под «Выйти» (`INTERFACE_LAYER_SCRIPT`, `window.rolanproToggleStyle`, ключи `rp_style_panorama_v1` и `rp_style` на устройстве стираются) и адрес `/legacy-crm?classic=1` (`single-entry.ts`, метка `rolanpro-classic` в вкладке стирается). Атрибуты `data-rp-style="classic"` и `data-rp-classic-entry` больше никто не ставит.
- Не тронуто намеренно: префиксы селекторов `html:not([data-rp-style="classic"])` в слоях нового вида — их снятие меняет вес правил и порядок каскада. Ссылки «Прежний экран» на новых страницах `/crm` (лиды, календарь, клиенты, задачи, склад) оставлены: там действия, которых на новом экране ещё нет.
- Что остаётся «старым дизайном» в коде и почему не удалено этим шагом: базовая таблица стилей рабочей CRM (~330 КБ в `private/legacy/rolanpro-crm-cloud.html`) и классы Tailwind в её шаблонах. Новый вид — три слоя поверх (`design-theme.ts`, `pulse-theme.ts`, `interface-layer.ts`) плюс `living-glass.ts`. Убрать базу можно только вместе с переводом экранов на новый шаблон (#578) — это задача «одна CRM», по экрану за раз, с проверкой глазами. Вспышку прежнего вида при загрузке закрывает PR #715.
- Тесты: `interface-layer.test.ts`, `single-entry.test.ts` переписаны под новое правило. В браузере не проверено.

## 2026-12-10 — Полоса «Режим наладки» убрана со всех экранов (Claude)

- Owner, 2026-12-10 (скриншот карточки проекта R-261210-455): «сверху написано „ограничения сняты“ — убери это, они видят всё; оставь где-нибудь у меня как у овнера, это мешает». Branch `claude/setup-banner-20261210`.
- `crmImportBannerHtml()` (`private/legacy/production-stages.js`) больше не рисует жёлтую полосу режима наладки ни у кого. Сам режим не менялся и остаётся включённым: владелец включает и выключает его в «Настройках» (`crmImportModePanelHtml`, там же видно его состояние). Полоса «Режим внедрения» (клиентам ничего не уходит, склад не списывается) осталась.
- Тест: `src/features/legacy-crm/setup-mode-banner.test.ts`. На живой CRM не проверено.
- Тем же сообщением владелец поменял правило заявок: проект создаётся не сразу, а после согласия клиента; из «Новых лидов» открывается карточка клиента; в заявке нужен тег рекламы, направление — из рекламы. Это НЕ сделано: решение отправлено владельцу, ждёт его подтверждения (сейчас в main проекты из заявок создаются сами, `autoCreateDirectionProjects`, Owner 2026-11-12).

## 2026-12-10 — Замер: у замерщика модуль, у менеджера и владельца «Размеры от клиента» (Claude)

- Owner, 2026-12-10 (скриншот окна «ЗАМЕР ОБЪЕКТА · R-261210-456», открытого владельцем): «эта карточка открывается у менеджера, у овнера, а она должна открываться у замерщика. Менеджер из своей панели нажимает „внести размеры“ — у него своя форма: размеры от клиента, а полноценный модуль замера открывается у замерщика. Исходя из этого идёт начисление зарплаты». Branch `claude/measure-roles-20261210`.
- Окно замера осталось одним куском кода (`renderManagerMeasureModal`), но у него два лица. `measureClientSizesForm()` (`private/legacy/production-stages.js`): роль `measurer` — модуль замера как был (шаги, поля объекта, «Выехал» / «Я на объекте», подтверждение точных размеров, «Закончил — сдать замер»); любая другая роль — короткая форма «РАЗМЕРЫ ОТ КЛИЕНТА»: помещения, окна, размер, количество, строка «Размеры со слов клиента… точный замер делает замерщик: <имя | не назначен>» с кнопкой «Назначить / Изменить выезд замерщика», кнопка «✓ Размеры от клиента внесены — рассчитать». В короткой форме нет шагов, строки «Поля», блока Plaud, вариантов плёнки на объекте, кнопок выезда и подтверждения точных размеров (у окна метка «От клиента» / «✓ Замерил замерщик»).
- Кто сделал замер, записывается при завершении: `order.measurementBy` = `survey` (замерщик сдал, `measureMarkSurvey`) или `client` (менеджер внёс со слов клиента, `measureMarkClientSizes`, событие истории `client_sizes_entered`). Если на объекте уже нажато «начал замер», завершение менеджером закрывает выезд как раньше и не помечает размеры клиентскими.
- Зарплата: замерщику со схемой «фикс за заказ» замер начисляется по `orderMeasurerSurveyAt(o)` — не начисляется за размеры со слов клиента, пока замерщик сам не закончил выезд или не подтвердил точные размеры. Проекты без `measurementBy` (всё, что было до этой правки) считаются как раньше.
- Проверка: `src/features/legacy-crm/measure-roles.test.ts` (5 тестов), обновлены 4 прежних теста под новое правило; окно отрисовано на демо-данных за владельца, менеджера и замерщика — лица верные. В этой песочнице `npm test` даёт 40 падений и на чистом `main` (не скачивается движок Prisma), новых падений правка не добавляет. На живой CRM не проверено — после выкладки открыть замер владельцем и замерщиком.
- Не сделано: права владельца и менеджера нажимать «Я на объекте» в других местах (`measureVisitCanAct`) не менялись.

## 2026-12-10 — Касания по новому лиду: первое SMS спрашивает время, ответ со временем ставит консультацию, «Не дозвонились» пишет клиенту само (Claude)

- Owner, 2026-12-10: «это заявка, новый лид, там ещё ничего нет — только начинаются касания: первое касание автоматическое SMS с приветствием, если есть номер телефона в заявке; если почта — то на почту; и спрашивать в SMS, в какое время вам можно позвонить завтра, если заявка пришла в нерабочее время». Branch `claude/lead-first-touch-20261210`.
- Что было в живой CRM (проверено 10 дек через коннектор): автоответ есть с 8 дек (`sendLeadFirstTouch`), но лид с сайта Andrii Kaprii (10 дек 00:52, только телефон) не получил ничего — основная форма rolan-pro.com (WordPress, вне этого репозитория) не передаёт согласие на SMS, маршрут сайта отправлял `smsConsent: false`, а почты в заявке нет. С 8 дек ушло одно приветственное SMS — лиду из Messenger. Текст «What time tomorrow is best…» существовал в `buildLeadWelcomeSms`, но для сайта и Lead Ads не использовался.
- Сделано: `leadWelcomeSmsBody()` (`src/features/sales/lead-first-touch-core.ts`) — стандартное первое SMS: в рабочее время «manager will call you shortly… Prefer a specific time? Just reply here», вне его «Our office is closed… What time tomorrow / today / Monday is best… Just reply with a time»; свой текст владельца из «Настроек» заменяет стандартный как есть. Им пользуются и отправка, и предпросмотр в «Настройках». `/api/v1/integrations/website/leads` принимает `sms_consent: true` от формы сайта — тогда приветствие уходит по SMS; без него, как раньше, только письмо.
- Тесты: `src/features/sales/lead-first-touch.test.ts` (2 новых). В песочнице тест «the night task…» падает и на чистом main (Prisma не генерируется).
- Owner, 2026-12-10, вторым сообщением: «если клиент отвечает „позвоните мне завтра в 10“ — это значит консультация, и ставится задача менеджеру, кто на первичке… если клиент не ответил на звонок, система пишет как человек… мы не должны клиента отпускать… система напоминает менеджеру позвонить или написать повторно, и если написать, то пишет автоматически». И про согласие: «у нас она есть уже в форме и на сайте… тем лидам, которые пришли с номером, можно смело писать, так как они сами оставили, и в FB-формах всё есть».
- Ответ со временем: `parseLeadCallbackTime()` (core) читает время из ответа клиента по Лос-Анджелесу («tomorrow at 10», «3pm», «after 5», «Thursday at noon», «tomorrow morning», «завтра в 10»); число без am/pm — время только рядом с «at/after» или днём в сообщении о звонке, «12 windows» и «in 2 hours» временем не считаются; обещаем звонок только на 7:00–21:00. `handleLeadSmsReply()` при найденном времени ставит в «Задачи» задачу `lead_callback_task` «Консультация: позвонить … завтра в 10:00» на это время ответственному из «Настроек» (видят все менеджеры), шлёт клиенту подтверждение «Great, Anna! We'll call you tomorrow at 10:00 AM», пишет в историю лида `lead.callback_task` и колокольчик. Новое время от клиента двигает открытую задачу, а не плодит вторую. Без времени — прежний колокольчик.
- «Не дозвонились»: PATCH `/api/v1/leads/[leadId]` при смене отметки дозвона на `NOT_REACHED` зовёт `handleLeadMissedCall()` — клиенту SMS «We just tried to reach you… No worries if you were busy. What time works best for a quick call? Just reply here. Reply STOP to opt out» и менеджеру задача `lead_missed_call_task` «Перезвонить» через 2 часа (после 18:00 и в воскресенье — на 8:00 следующего рабочего дня). Ограничения SMS: только 8:00–20:00 LA, не чаще раза в 20 часов, не больше 3 на лида (`LEAD_MISSED_CALL_SMS_LIMIT`), никогда после ответа STOP; причина, почему SMS не ушло, написана в задаче. Ответ клиента на это SMS обрабатывается так же, как ответ на приветствие.
- Согласие: первое SMS лиду с сайта идёт по подписанной расписке согласия из заявки (PR #725, `smsConsent: receipt !== null`) — своё правило «писать всем, кто оставил номер» из этой ветки убрано при слиянии с main. Сообщения «не дозвонились» и подтверждение времени уходят тем лидам, кому уже ушло первое SMS или кто сам ответил по SMS. Бот Messenger: `notifyLeadCallbackRequest()` — время звонка от клиента ставит ту же задачу «Консультация» (не распознано — «Перезвонить» на ближайшее рабочее время).
- Owner, 2026-12-10, третьим сообщением: «сгенерируй форму из CRM, чтобы внедрить её на сайт: клиент написал время для звонка, а CRM не передала это, а заявка пришла». Сделано: страница CRM `/lead-form` (`app/lead-form/*`) — форма заявки для вставки на сайт рамкой, с полем «When should we call you?» (день + получасовые слоты Пн–Сб 8:00–17:30 по Лос-Анджелесу, `leadCallTimeOptions()`), строкой согласия на звонок и SMS под кнопкой, ловушкой для ботов, светлой и тёмной темой; шлёт в `/api/public/site-leads` с `consentSource: "website_form"` и `callTime`. Код вставки и описание — `docs/SITE_LEAD_FORM.md`.
- Время из формы: `leadCallTimeFromForm()` принимает только то, что форма сама предлагает; `sendLeadFirstTouch({ callTime })` вместо задачи «Связаться с новым лидом» ставит «Консультация: позвонить … завтра в 10:00» на это время, первое SMS возвращает клиенту время (`buildLeadCallTimeSms`), в заявке строка `Preferred call time`, в истории `lead.callback_task`. Для нынешней формы сайта (подписанный маршрут) и для формы без поля: время берётся из текста заявки, только если текст просит позвонить (`leadCallTimeFromMessage`), и из нового необязательного поля `preferred_call_time`.
- Тесты: `src/features/sales/lead-first-touch.test.ts` (+8: разбор времени, тексты, часы, STOP, слоты формы, время из текста, проводка), `src/features/leads/site-lead-notes.test.ts` (+1). Форма открыта в браузере отдельной сборкой компонента (светлая, тёмная, телефон): слоты строятся, заявка уходит с `callTime: "2026-12-11T10:00"`, экран «Thank you» показывает время. Целиком в приложении страница не открывалась (в песочнице Prisma не генерируется); серверная часть на живой базе не проверена.
- Не сделано: цепочка удержания по дням (1/3/7/14, затем раз в месяц), трекер касаний в карточке клиента, повторная отметка «Не дозвонились» без смены отметки (вторая попытка не фиксируется). На главной rolan-pro.com (копия от 9 дек) строки согласия у трёх форм не видно — владелец говорит, что она есть; проверить на живой странице.

## 2026-12-10 — Telegram-бот уведомлений: токен на сервере, сотрудник привязывается кнопкой (Claude)

- Owner, 2026-12-10: «нам нужно подключить сейчас бота Telegram для уведомлений». Branch `claude/telegram-bot-20261210`.
- Что было: рабочая CRM держала токен бота в своих настройках и слала в Telegram прямо из браузера, а сервер при каждом сохранении стирает этот токен (`sanitizeLegacyPayload`) — то есть в Telegram не уходило ничего; Chat ID сотрудников вписывались руками.
- Сделано: модель `TelegramSettings` + миграция `20261211010000_telegram_settings`; `src/features/telegram/service.ts` — токен хранится зашифрованным (тот же конверт, что у ключа Stripe; `TELEGRAM_BOT_TOKEN` на сервере главнее), при сохранении проверяется у Telegram (`getMe`) и ставится вебхук `/api/webhooks/telegram` с секретом. Маршруты: `PUT/DELETE /api/v1/settings/telegram` (только владелец), `GET /api/v1/telegram/status` (вся команда), `POST /api/v1/telegram/send` (сообщение только в чат, привязанный к карточке сотрудника).
- Привязка сотрудника: в боте «Start» → кнопка «📱 Отправить мой номер»; Telegram подтверждает, что номер его собственный, сервер находит активные карточки с этим телефоном и сам вписывает Chat ID (`linkTelegramChat`, с проверкой ревизии). Нет такого номера — бот говорит вписать телефон в карточку и показывает Chat ID.
- Рабочая CRM (`private/legacy/rolanpro-crm-cloud.html`): `sendTelegram()` шлёт через сервер; «бот подключён» берётся с сервера (`telegramConnected()`), а не из токена в браузере; панель «Настройки → Telegram»: статус, поле токена (не показывается обратно), «Подключить бота», «Отключить бота», подсказка для сотрудников со ссылкой на бота. Все прежние уведомления (статус проекта, «принял замер», напоминание о задаче, КП подтверждено) идут тем же путём.
- Лиды: `notify()` в `src/features/sales/lead-first-touch.ts` дублирует уведомление в Telegram ответственному за первичку, всем менеджерам и владельцу (`notifyLeadTeamTelegram`).
- Тесты: `src/features/telegram/core.test.ts` (6). На живом сервере не проверено: нужен токен бота от владельца.
## 2026-12-10 — Внутри /crm старый интерфейс больше не мелькает (Claude)

- Owner, 2026-12-10 (звонок): «бывает подгружается старый … на всех периодически, на всех это выкидывает».
- Причина: рабочая CRM в рамке `/crm` при загрузке сразу рисует свою копию, сохранённую на устройстве (`cloudShowDeviceView`), а признак «я внутри /crm» (`data-rp-embed`), скрытие её меню и новый вид добавлялись только в самом конце страницы (~3 МБ). Пока конец страницы не дошёл, на экране было старое меню, старая нижняя панель и прежний вид. Рамка перезагружается при каждом новом релизе (`cloudApplyNewRelease`), при «Назад» и на медленной связи — отсюда «периодически, на всех экранах».
- Исправление: `EMBED_FRAME_HEAD_HTML` в `src/features/legacy-crm/embed-frame.ts` идёт в `<head>` (`app/legacy-crm/route.ts`, сразу после single entry). Внутри `/crm` он с первой строки ставит `data-rp-embed`, прячет меню теми же правилами и не показывает страницу, пока она не прочитана целиком с новым видом (`DOMContentLoaded`, страховка 10 с). Открытая напрямую `/legacy-crm` не меняется.
- Owner, 2026-12-11: «новый дизайн наложил поверх старого … при открытии карты подгружается старый дизайн, а потом новый — убери срочно». Карточка проекта открывает рабочую CRM напрямую (`/crm/projects/<id>` → `/legacy-crm?workspace=project`, `working-ui-address.ts`), а прежняя правка прятала страницу только внутри рамки `/crm`. Теперь страница скрыта до конца чтения в обоих случаях: атрибут `data-rp-boot` (вместо `data-rp-embed-boot`) ставится первой строкой `<head>` всегда, снимается на `DOMContentLoaded` (страховка 10 с); пока скрыта — фон нового вида (светлый `#EDF3EF`, для изумрудной темы `#0c362f`). Причина прежняя: три слоя нового вида (design-theme, pulse-theme, interface-layer) добавляются в конец страницы ~3 МБ. Слои в `<head>` не переносились — это меняет порядок каскада со старыми стилями. В браузере не проверено (в облачной сессии нет браузера), на живой CRM не проверено.
- Тесты: `src/features/legacy-crm/embed-frame.test.ts` (два новых), обновлены закреплённые строки `headUi` в `single-entry`, `instant-open`, `theme-preference`.

## 2026-12-09 — Номера проектов больше не повторяются (Claude)

- Живая CRM 9 дек: два разных проекта (Luc Maranto и Emily Kopp) получили один номер R-261209-448, у Eva Sobesky два проекта с R-261203-414. Причина: номер был «количество проектов + 1», после удалённого или слитого проекта он повторялся; одна ветка создания вообще не считала архив.
- `projectNumberSequence()` в `private/legacy/rolanpro-crm-cloud.html` теперь берёт наибольший номер среди рабочих и архивных проектов + 1 (не меньше прежнего), и все три места создания проекта берут номер из него.
- Тест: `src/features/legacy-crm/project-archive.test.ts` («a new project number follows the highest one in use, never repeats»).
- Уже выданные повторные номера и пустые дубли в базе этим не меняются.

## 2026-12-09 — Одна CRM: агент и «Удалить в архив» без второй копии, сервер быстрее (Claude)

- Owner, 2026-12-09: «Сливай и делай дальше». PR 706 (одна карточка проекта) влит. Этот шаг ничего не удаляет из данных и не трогает мёртвые экраны /manager и /owner. Branch `claude/project-thread-t94w20`.
- Агент Rolan PRO: маскот на экранах нового интерфейса больше не грузит вторую копию старой CRM в боковую панель. Он ведёт на свой адрес `/crm/agent`, где оболочка (`crmAgentFrame`) показывает агента той же одной рабочей CRM. При уходе в раздел агент в рамке закрывается (`embed-frame.ts`). Если агент сам открывает задачи или заказ, показывается этот экран, а не пустая страница.
- «Удалить в архив» в списке проектов: окно архива открывается поверх карточки самого проекта в одной рабочей CRM (`/crm/projects/<id>`), а не в третьей копии CRM в боковой панели. После архивации карточка возвращает к списку.
- Сервер: ответ движка (`runCrmEngine`) хранится 15 секунд, до 50 ответов. Ключ — хеш данных, сотрудника, вопроса и часового пояса. Изменение данных или другой сотрудник дают новый расчёт. Раньше каждый запрос заново загружал весь скрипт старой CRM (около 4 МБ).
- Тесты: `src/features/crm-shell/one-crm.test.ts`, новый тест кэша в `engine.test.ts`, обновлены `ai-agent`, `one-project-card`, `project-tags`, e2e `crm-shell.browser.ts`. Локально прогнаны затронутые unit-тесты без полной установки зависимостей; typecheck, build и e2e — в CI на PR.
- Дальше по плану: мёртвые экраны (только с «да» владельца), затем одна база по таблицам, ключи сервисов на сервер, один вход.

## 2026-12-09 — Одна карточка проекта, без «карточки в карточке» (Claude)

- Owner, 2026-12-08: «карточка в карточке — недопустимо»; «в карточке клиента нажимаю „КП“ — открывается другая карточка клиента, где снова выбор КП». Требует одну CRM. Branch `claude/project-thread-t94w20`.
- `/crm/projects/<id>` больше не рисует свою копию проекта (кольца, линия этапов, «следующий шаг») с рабочей карточкой в боковой панели поверх. Оболочка (`shell.tsx`, `crmProjectFrame`) показывает по этому адресу саму рабочую карточку проекта в той же одной рабочей CRM, что уже запущена за кадром: открывается сразу, без второй загрузки старой CRM. Каждый этап, включая «КП», открывает своё окно прямо в карточке.
- Над карточкой во встроенном режиме скрыты второй поиск и второй «+ Проект» (`embed-frame.ts`, только для `data-view="orderDetails"`).
- Один проект — один адрес: проект, открытый внутри рабочей CRM (из клиента, календаря, лида), переводит адрес на `/crm/projects/<id>`; «← Проекты» в карточке возвращает к списку. Сообщение `rp-crm-navigate`, оболочка принимает только адрес внутри `/crm` (`crmNavigateTarget`).
- «Создать проект» из лида: больше не открывает вторую старую CRM в боковой панели — конверсия идёт в той же одной рабочей CRM (раздел лидов), новый проект открывается по своему адресу.
- Переход оболочки между разделами меняет адрес внутри рамки заменой, а не новой записью истории (`working-frame.tsx`).
- Тесты: `src/features/crm-shell/one-project-card.test.ts`, обновлены `stage-line-opens`, `plain-project-edit`, e2e `crm-shell.browser.ts`. Локально зависимости не ставились — проверка в CI на PR. Живая CRM не проверена.
- Дальше по задаче: обзор, где старая CRM пишет мимо PostgreSQL и что грузится при старте; план свести всё в одну CRM.

## 2026-12-02 — Одинаковые названия разделов в боковом и нижнем меню (Claude)

- Аудит 2026-11-17: на телефоне нижнее меню называло разделы по-своему («Обзор» вместо «Пульс бизнеса», «Продажи» вместо «Проекты»; у замерщика сбоку «Главная», снизу «Сегодня»; «Мои замеры»/«Замеры», «Мои задачи»/«Работы» для одного экрана).
- Branch `claude/project-thread-npw261`, based on `origin/main` `64552c5` (после #617).
- `renderAppShell()` (`private/legacy/rolanpro-crm-cloud.html`): нижнее меню больше не хранит своих названий — `mobileNavShortcuts` перечисляет разделы и берёт подпись из бокового меню той же роли. Замерщик: «Сегодня», «Замеры», «Календарь», «Мои задачи». Монтажник: «Сегодня», «Работы», «Рабочий день», «Календарь», «Мои задачи». Владелец и менеджер: «Пульс бизнеса», «Проекты», «Задачи». Дизайн, иконки и порядок не менялись.
- Кнопка «←» в карточке проекта тоже по названию раздела: монтажник «← Работы» (было «Мои задачи» — теперь это другой раздел), замерщик «← Замеры». Так же кнопка «← Работы» в рабочем экране монтажника (`renderInstallerTechnicalWorkspace`, замечание Codex) и «📐 Замеры» на экране «Нет доступа к этому заказу» у замерщика.
- Проверка: `nav-names.test.ts` (новый), обновлены `mobile-parity.test.ts`, `surveyor-mobile-v4.test.ts`; `npx tsc --noEmit` чисто; `npm test` 1534/1534. На живой CRM не проверено.

## 2026-12-09 — Living Glass для рабочей CRM

- Ветка `codex/living-glass-crm`, [черновик PR #702](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/702). Обновлены оболочка, главная, проекты, лиды и календарь. Общий стиль применяется к адресам рабочих разделов во встроенной CRM, включая КП, заказы, производство в карточке проекта, финансы, аналитику, маркетинговые настройки, AI, сообщения и уведомления. Отдельные страницы почты, команды, банка и центра управления подключены к той же теме. Праздничная версия логотипа следует календарю Калифорнии.
- На изолированной базе прошли 1 797 тестов, TypeScript, production build и 25 HTTP E2E. Проверены авторизованные страницы на 390, 834 и 1440 px. По скриншотам уточнены сетка воронки для iPad и прозрачность canvas вложенных разделов. Ветка в `main` не влита и на рабочий сервер не выкладывалась.
- Утверждённые изображения из исходного чата отсутствуют. Для проверки ветки используется существующая фотография `public/landing/hero-window-film.jpg`. После получения оригиналов нужно сверить компоновку и фон, затем повторить проверку после штатного деплоя из `main` с авторизованной сессией.
- Для следующей задачи воспроизведён сбой открытия сообщений при переполненном локальном хранилище в изолированном тесте. Требуется подтвердить причину на рабочей CRM. Изменения авторизации и исправление сбоя в этот PR не входят.

## 2026-12-07 — Пуш «Клиент открыл КП» и список КП с просмотрами в шлюзе ИИ (Claude)

- Owner, 2026-12-07 (голосом): «как посмотреть, КП просмотрено или нет… сделай, что нужно»; «вот просто периодически тогда проверяй».
- Branch `claude/project-thread-yj6bpt`, based on `origin/main` `a9a886b`.
- Первый просмотр клиентом (`getPublicProposal`): отметка `client_viewed_at` ставится условным `updateMany … client_viewed_at: null` — только запрос, который её реально поставил, шлёт уведомление (две вкладки разом не дают двух). После транзакции создаются строки `notifications` `proposal.viewed` («Клиент открыл КП», «Клиент · PRC-… · название КП», без сумм) менеджеру сделки (нет менеджера — тому, кто сделал КП) и каждому владельцу; `kickPushCycle()`. Ошибка уведомления ловится и не ломает страницу клиента. Повторные просмотры молчат.
- Рабочая CRM (`/legacy-crm`): колокольчик 🔔 читает `payload.notifications` в `legacy_workspaces`, поэтому то же уведомление дописывается туда (`addProposalViewedToWorkspace`, под `FOR UPDATE`, `revision+1`): менеджеру проекта, менеджеру КП по `legacy_user_ids` и активным владельцам, ссылка `#/order/<id>`; повтор не дублирует. Замечание Codex P2 на PR 684.
- Пуш: `proposal.viewed` добавлен в `PG_TYPE_KINDS` (`kind: proposal_viewed`, без добавления владельцев — у каждого своя строка), ссылка `/legacy-crm`.
- Сотрудник, открывший ссылку КП в браузере, где вошёл в CRM (`isCrmEmployeeViewing` → `getAppSession`), не считается клиентом: просмотр не отмечается, уведомления нет. Так проверка ссылки менеджером больше не съедает первый просмотр клиента.
- Шлюз ИИ: новое чтение `list_proposals` (MCP-инструмент и действие Operations Agent): КП, клиент, менеджер, сумма, когда отправлено, открыл ли клиент и когда; фильтры `viewed=yes|no`, текст, `sent_since`, `include_drafts`. Ключ менеджера видит только свои КП. Ничего не пишет.
- Входящие SMS/WhatsApp (значок 💬) шлюз читает через `list_client_messages` из PR 687, отдельный инструмент не нужен.
- Проверка: `viewed-notice.test.ts` (8) + весь `npm test` 1775/1775, `tsc --noEmit` чисто, `next build` проходит. Живая CRM не проверялась.
- Следующий шаг: слить по слову владельца «сливай».

## 2026-12-08 — Праздничное оформление КП: сейчас шапка Санты (Claude)

- Owner, 2026-12-08 (звонок): «во всех наших коммерческих предложениях… в зависимости от праздника должны менять иконки… сейчас… добавить иконку красной шапочки».
- Branch `claude/project-thread-efi5js`, based on `origin/main` `a5aba7f`.
- `src/features/holidays/holiday-calendar.ts` — календарь по времени Лос-Анджелеса: Новый год/Рождество 1 дек–7 янв (шапка Санты), Валентин 7–14 фев, 4 июля 28 июн–4 июл, Хэллоуин 24–31 окт, День благодарения (неделя до 4-го четверга ноября + пятница). Иконки — SVG в `src/components/holiday-decor.tsx`.
- Страница КП клиента `/proposal/[token]` и её PDF: иконка на логотипе, в шапке плашка «С наступающим Новым годом!» / «Happy Holidays!». Письмо с КП: строка «🎄 Happy Holidays from Rolan PRO!» перед подписью. SMS КП не трогали (эмодзи удорожают SMS).
- Переключатель: Настройки → «🎄 Праздничное оформление» (`settings.holidayDecor = { enabled, disabled[] }`), по умолчанию включено.
- Автоответ новому лиду (PR 693 слит, `main` подтянут в эту ветку): в письмо-автоответ над подписью «Rolan PRO Window Film» встаёт строка «🎄 Happy Holidays from Rolan PRO!» (`withHolidayLine` в `lead-first-touch-core.ts`; свой текст без подписи — строка в конце). SMS-автоответ без эмодзи: иначе UCS-2 и дороже. Тот же выключатель «Праздничное оформление».
- Проверка: `npm test` pass, `tsc --noEmit` ok, `next build` ok. На живой CRM не проверено.

## 2026-12-09 — Редактирование аванса и английская версия КП

- Ветка `codex/proposal-deposit-and-english`, PR #701. В КП на шаге «Как увидит» владелец или ответственный менеджер вводит сумму аванса в долларах, включая $0. В черновике меняется только аванс. Для уже отправленного предложения CRM готовит новую ссылку, которую менеджер отправляет отдельно. Подписанные предложения заблокированы.
- Английское КП и его печатная версия переводят стандартные названия услуг Smart Film, используют сохранённый английский текст и показывают английскую подпись, если у позиции есть только русское описание. Добавлены проверки редактирования аванса и обеих языковых версий на сохранённых данных.
- Публикация через стандартный CI и деплой из `main`. После деплоя проверить поле аванса на живом неоплаченном черновике при очередном обычном использовании.

## 2026-12-08 — Google Ads consented outcomes for website leads

[PR #700](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/700), branch `codex/consented-offline-leads`, adds Google-only reconciliation for a recent proposal or paid sale tied to one canonical lead with usable contact and effective advertising-data consent. It preserves the existing stage and deduplication rules. Verify the exact production revision and use the next genuine eligible outcome to check Google’s match diagnostics. Customer records and the account-level diagnostic counts are kept outside Git. The final candidate passed all 129 Google Ads unit tests, TypeScript and a production build locally. The repository runs full Linux CI and clean-database end-to-end tests on the PR and main.

- Production eligibility was checked read-only. The new path still requires a genuine shared proposal or paid acceptance before it can be verified through Google’s match diagnostics.
- WordPress production [MR !2](https://gitlab.taila64eb.ts.net/rolanpro/rolan-pro-production/-/merge_requests/2) includes the deployment and rollback receipt for Gmail alias normalization. The live site served GTM version 11 with the consent-gated Google Ads user-provided data tag on successful leads.
- Verified the existing CallRail account connection, enhanced-conversion setting and call-duration filter separately. No synthetic conversion was sent.

## 2026-12-08 — Сборка CRM переехала в GitHub; сервер берёт готовую версию (Claude)

- Owner, 2026-12-08: «Почему приложение на телефоне не открывается» (сервер 2 ядра, нагрузка 4.5 во время `next build` релиза 816b532); на вопрос «Писать PR, чтобы CRM собиралась в GitHub?» — «Да, пиши».
- Branch `claude/project-thread-7ojsej`, based on `origin/main` `816b532`.
- `deploy-production.yml`: новые задания `release-env` (по SSH читает версию Node на сервере и строки `NEXT_PUBLIC_*` из env-файла — они и так уходят в браузер) и `build` (без секретов: `npm ci`, `prisma generate`, `next build`, архив `.next` без `cache`/`trace` + `ROLANPRO_COMMIT` + sha256). Задание `deploy` скачивает архив и до шага «Advance production» кладёт его на сервер в `/home/runcloud/rolanpro-crm-prebuilt/<sha>.tar.gz` (+ `.sha256`), проверяя контрольную сумму на сервере. Эти два шага `continue-on-error`; `deploy` идёт и при упавшей сборке в GitHub.
- `watch-production.sh`: `use_prebuilt_release` распаковывает архив вместо `npm run build`, если сумма совпала, есть `BUILD_ID` и `ROLANPRO_COMMIT` = sha; иначе — прежняя сборка на сервере. `npm ci`, `prisma generate`, бэкап, миграции, seed и переключение портов без паузы остаются на сервере. Использованный архив и архивы старше 2 суток удаляются.
- Проверка: `npm test` 1792 pass (новый `watch-production-prebuilt.test.ts`: архив используется; нет архива / неверная сумма / другой коммит → сборка на сервере; в задании `build` нет секретов; загрузка до «Advance production»). Сам выкат на сервер проверится первым релизом после слияния (в логе watcher: «Using release … built by GitHub»).

## 2026-12-08 — Новый лид: автоответ клиенту и задача менеджеру (Claude)

- Owner, 2026-12-08 (голосом): «Лид прошёл — ответ „спасибо, что написали, мы завтра с вами свяжемся“ и послать задачу менеджеру, это автоматически должно быть»; «Лид на почте».
- Branch `claude/project-thread-3ku436`, based on `origin/main` `a5aba7f`.
- `sendLeadFirstTouch` теперь для каждого нового лида (сайт rolan-pro.com, форма CRM `/api/public/site-leads`, форма Facebook; Messenger — как раньше): письмо клиенту с подключённой почты компании (если есть email), SMS через Twilio (только при согласии на SMS; внешняя форма сайта согласия не собирает — там только письмо), и задача «Связаться с новым лидом» в `db.tasks` (в рабочее время — через 15 минут, иначе 8:00 следующего рабочего утра; задачу видят все активные менеджеры, ответственный — выбранный, иначе первый менеджер, иначе владелец). Каждый шаг один раз на лид (ActivityLog).
- Тексты и выключатели — `db.settings.leadAutoReply`, карточка «📩 Ответ новому лиду и задача менеджеру» в Настройки → Автосвязь с клиентами; пустое поле = стандартный текст; `{name}`, `{when}` (shortly / this morning / tomorrow / on Monday), `{phone}` (по умолчанию (424) 325-0512 — так сказал владелец 2026-12-08; этот же номер теперь в КП, SMS с КП, лендинге и форме; страницы privacy, terms и sms-consent пока с 622-1735 — они привязаны к регистрации SMS в Twilio). GET `/api/v1/settings/lead-auto-reply` (только владелец): тексты, пример, с какой почты и номера уходит.
- Не сделано: звонки CallRail и WhatsApp-бот — без автоответа.
- Проверка: `npm test` 1786 pass, `tsc --noEmit` чисто, `next build` ок. Живая CRM не проверена.

## 2026-12-07 — Шлюз ИИ: команда, задачи и постановка задачи сотруднику (Claude)

- Owner, 2026-12-07 16:31: «настрой шлюз нашего агента CRM, чтобы ты и GPT могли ими управлять».
- Branch `claude/gateway-tasks-20261207`, based on `origin/main` `00c9038`.
- Понято так: Claude и ChatGPT через шлюз управляют работой команды задачами. Новые инструменты: `list_crm_team` (чтение), `list_crm_tasks` (чтение: открытые/просроченные/выполненные), `add_crm_task` (запись, только при «Разрешить запись»): задача в `db.tasks` рабочего пространства с проверкой `revision`, с пометкой «Поставил Claude/ChatGPT через шлюз CRM»; та же задача тому же человеку на то же время не дублируется; ключ одного менеджера ставит задачи только себе. Закрывать, менять и удалять задачи шлюз не умеет.
- Встроенный агент CRM (панель с маскотом) — это чат в браузере, внешнего входа у него нет; шлюз даёт внешним ассистентам те же данные и постановку задач напрямую.
- Проверка: operations-agent + mcp — 33 pass; типы — CI.
## 2026-12-07 — Без дублей: один колокольчик, в меню нет «Прежний интерфейс» и кнопки пушей (Claude)

- Owner, 2026-12-07 16:14: «ты всё дублируешь… в настройках их теперь два [колокольчика]… зачем „Прежний интерфейс“, „Проверить пуш“ — эти иконки на CRM для чего, если они не имеют отношения к CRM как к функционалу… у нас две CRM живут, они наложены друг на друга, и это тормозит работу».
- Branch `claude/no-duplicates-20261207`, based on `origin/main` `2f48945`.
- Причина дубля: PR 686 поставил 🔔 и 💬 в рамку `/crm` на всех экранах, а разделы, которые ещё показываются рабочей CRM внутри рамки (Настройки и др.), рисовали свои 🔔 и 💬 в верхней полосе.
- Исправление: `EMBED_FRAME_CSS` прячет 🔔 и 💬 рабочей CRM, когда она показана внутри `/crm` (открытая напрямую — без изменений). Из меню `/crm` (компьютер и телефон) убраны «Прежний интерфейс» и кнопка пушей; пуши на телефон включаются на экране «Уведомления» (карточка `renderPushCard`), прежний вид по-прежнему открывается адресом `/legacy-crm?classic=1`. Файл `push-toggle.tsx` оставлен, но больше нигде не используется.
- НЕ решено (главная претензия владельца): в `/crm` по-прежнему живут две CRM — новая рамка и рабочая CRM во фрейме для неперерисованных разделов. Это отдельная большая работа: перерисовать оставшиеся разделы и убрать фрейм.
- Проверка: single-entry, crm-shell, embed-frame — pass. e2e `crm-shell.browser.ts` обновлён (кнопки «Прежний интерфейс» быть не должно) — прогон на CI.
## 2026-12-07 — Шлюз ИИ: текст и разбор звонка Zadarma (Claude)

- Owner, 2026-12-07 15:25: «подключи Zadarma, чтобы агент мог слушать записи… давай это сделаем».
- Branch `claude/gateway-call-review-20261207`, based on `origin/main` `e58cec6`.
- Ассистент не слышит аудио — он читает расшифровку. Два инструмента шлюза: `get_call_review` (чтение: текст звонка и разбор, если уже сделаны) и `transcribe_call` (запись: расшифровать запись и сделать разбор через тот же `analyzeZadarmaCall`, что кнопка «Разобрать звонок»; тратит баланс OpenAI/Anthropic сервера один раз на звонок; виден только при «Разрешить запись» у ключа). Оба закрыты для ключа одного менеджера.
- Проверка: operations-agent + mcp — 29 pass. Типы проверяет CI (локально нет Prisma client).

## 2026-12-07 — Главная: вместо зелёной полосы — «С кого получить деньги» (Claude)

- Owner, 2026-12-07 (звонок): «что за зелёная чёрточка на главном экране, большая на пол-экрана… замени её на что-нибудь полезное».
- Branch `claude/home-money-20261207`, based on `origin/main` `e58cec6`.
- Причина: блок «Оплаченные проекты за месяц» рисовал столбики по неделям с оплатой; при одной оплате за месяц это один столбик во всю ширину карточки.
- Исправление: `/crm` → карточка «Деньги за месяц» сохраняет сумму месяца, а вместо графика — список «С кого получить деньги»: согласованные проекты (КП принято … акт подписан) с неоплаченным остатком, сначала те, где монтаж уже сделан, затем по размеру долга; до 6 строк, каждая открывает проект. Данные — `owed`, `owedTotal`, `owedCount` в `crmShellOverview`.
- Проверка: crm-shell тесты — 38 pass. Живая CRM не проверена.
## 2026-12-07 — Шлюз ИИ читает сервисы компании: статусы, звонки, сообщения, банк (Claude)

- Owner, 2026-12-07 (звонок): «ко всем сервисам, которые мы привлекаем в работе проекта, у тебя должен быть доступ — OpenAI, ключи, Twilio, карты BMO, Chase… я ехал в машине, а ты не могла получить доступ к Zadarma». Пароли и паспорта в CRM не храним (сказано владельцу): ключи остаются на сервере, ассистент читает данные через шлюз.
- Branch `claude/gateway-services-20261207`, based on `origin/main` `a9a886b`. По слову владельца — без Codex-сборщика, напрямую.
- Новые read-действия Operations Agent и инструменты MCP: `list_services` (снимок «Центра управления»), `list_calls` (Zadarma), `list_client_messages` (Twilio SMS/WhatsApp), `bank_summary` (Plaid: счета и операции). Код — `src/lib/operations-agent/services-read.ts`. Только чтение; ключ с `cold_scope` (один менеджер) получает `forbidden`.
- Чтобы шлюз заработал у Claude, владелец один раз нажимает «Подключить» в «Настройки → Интеграции → Шлюз для Claude и ChatGPT» и добавляет адрес как свой коннектор в claude.ai (docs/CLAUDE_MCP_CONNECTOR.md). На 7 дек это не сделано — поэтому доступа с телефона не было.
- Проверка: operations-agent + mcp тесты — 28 pass. Локально `tsc` эти файлы не проверяет (Prisma client не генерируется без engine) — типы проверяет CI.

## 2026-12-07 — Колокольчик и сообщения клиентов на всех экранах /crm (Claude)

- Owner, 2026-12-07 (звонок): «ты сделала пуш-уведомления, но когда рабочие сидят с компьютера, ты убрала колокольчик и сообщения сверху. Как они должны читать сообщения? Где?»
- Branch `claude/bell-messages-20261207`, based on `origin/main` `a9a886b`.
- **Причина:** не пуши. После единого входа (#663) офис работает в `/crm`, а 🔔 и 💬 были только в верхней полосе рабочей CRM, которую перерисованные экраны (Главная, Проекты, Лиды, Календарь…) не показывают. В оболочке `/crm` остался только выключатель пушей.
- Исправление: `UnreadBell` (`src/features/crm-shell/unread-bell.tsx`) — 💬 «Сообщения клиентов» и 🔔 «Уведомления» со счётчиками непрочитанного: на компьютере в шапке бокового меню рядом с логотипом, на телефоне в верхней полосе. Счётчики читаются из рабочей CRM, открытой за экранами (`crmUnreadCounts()`, раз в 4 с). Нажатие открывает `/crm/section/inbox` (`#/inbox` → окно входящих SMS/WhatsApp) и `/crm/section/notifications` (`#/notifications` → список уведомлений, отмечает прочитанным — как прежний колокольчик).
- Проверка: `unread-bell.test.ts` (2 новых); legacy-crm + crm-shell — 1195 pass, 1 fail тот же, что на `main` в этой среде (`film-variants`, Prisma engine). Живая CRM и `next build` локально не проверены.

## 2026-12-07 — Холодные звонки: «База», теги звонков, статистика, записи Zadarma и разбор звонка по-русски (Claude)

- Owner, 2026-12-07 (голосом): в «Холодных звонках» сделать «Базу», которую Claude обновляет; менеджер обзванивает, у каждого звонка тег (горячий, холодный…), владелец смотрит статистику; Zadarma — чтобы анализировать записи. «Я английский не знаю, мне твоя помощь нужна» — разбор звонка на русском. «Код тебе самой напишу» — Claude пишет сам (#678).
- Branch `claude/project-thread-4il69x`, based on `origin/main` `8dd21ae`.
- `/crm/section/coldcalls` → вкладки **База · Звонки · Статистика**.
  - База: «⬆️ Загрузить список» (CSV; та же компания по последним 10 цифрам телефона, иначе по названию+городу — заполняются только пустые поля, статус/звонки/теги/ответственный не трогаются; итог «добавлено/обновлено/пропущено»), фильтр по тегу, «⭐ Топ-5» сверху, способ связи «Звонок / Личный визит / Письмо» (телефон не обязателен для визита и письма, кнопки «📍 Отметить визит» / «✉️ Отметить письмо»).
  - Теги: `db.settings.coldCallTags` (по умолчанию Горячий/Тёплый/Холодный), меняет только владелец («🏷 Теги звонков»). Для результатов «перезвонить / думает / интерес / замер / не интересно» тег обязателен. В истории хранится `tagId` и `tagLabel`.
  - Ручной результат и звонок Zadarma на тот же номер в пределах 30 минут склеиваются в один (в обе стороны: при сохранении результата и при синхронизации). Менеджер звонка Zadarma определяется по внутреннему номеру.
  - Звонки: таблица за период, фильтр по менеджеру, выгрузка CSV, ▶ запись, «🧠 Разбор» (только владелец). Менеджер видит только свои звонки.
  - Статистика: сегодня / 7 / 30 дней / свои даты; звонки, дозвон, минуты, по тегам, замеры, переведены в B2B; таблицы по менеджерам и по дням.
- Сервер: `GET /api/v1/integrations/zadarma/recording/[pbxCallId]` (владелец и менеджер; временная ссылка Zadarma `/v1/pbx/record/request/`, CRM запись не хранит). `GET|POST /api/v1/integrations/zadarma/analyze/[pbxCallId]` (только владелец): запись → текст (OpenAI `whisper-1`, `OPENAI_API_KEY`) → разбор Claude (`ANTHROPIC_API_KEY`, по умолчанию `claude-sonnet-4-6`) на русском: кратко, ошибки менеджера, что хорошо, тег, следующий шаг, оценка 1–10. Результат хранится в `zadarma_calls` (миграция `20261207190000_zadarma_call_analysis`: `transcript`, `analysis`, `analyzed_at`), повторный просмотр бесплатный. Список звонков отдаётся без расшифровки.
- Не проверено: есть ли на сервере ключи Zadarma и настроен ли webhook в кабинете Zadarma — владелец проверяет сам. Расшифровка через OpenAI платная (около $0.006 за минуту записи). Живая CRM, `tsc` и `next build` в этой среде не запускались (нет node_modules) — проверит CI.
- Проверка: новые тесты `cold-calls`, `zadarma-ui`, `call-analysis-core` (4), `service.test` (запись) проходят; остальные падения legacy-crm те же 46, что на `main` в этой среде (нет tsx/typescript). Ручной прогон экранов в изолированном окружении: тег обязателен, склейка с Zadarma, вкладки, топ-5 сверху, сохранение тегов; импорт `cold-base.csv`: 29 добавлено, 1 обновлено, 0 пропущено.
- Следующий шаг: после слияния и деплоя загрузить базу из 30 компаний через «⬆️ Загрузить список».

## 2026-12-06 (вечер) — Тег в списке проектов открывал старую CRM; «Новый проект» вёл на канбан (Claude)

- Owner, 2026-12-06 19:35–19:38: «у менеджера… список, есть тег, нажал на тег — у меня открывается страница старой версии»; «в проектах жму „Новый проект“ — он меня кидает на канбан, где я снова должен нажать „Новый проект“, я уже писал, чтобы ты исправил»; «CRM грузится долго из-за дублей».
- Branch `claude/tags-new-project-20261206`, based on `origin/main` `8475481`.
- **Причина 1:** «тег» в `/crm/projects` → «Список» открывал боковую панель со ВТОРОЙ копией рабочей CRM (`/legacy-crm#/section/orders`, ~3 МБ) и ждал, пока в ней появится окно «Теги клиента». Человек видел старый канбан, пока она грузилась.
- Исправление: теги выбираются в маленьком окне прямо у проекта (`TagChips`, Radix Popover): список тегов, свой тег, «Сохраняется сразу». Сохраняет новая функция `projectTagsSet(oid, ids, newLabel)` (`production-stages.js`) в рабочей CRM, которая уже открыта за новыми экранами (`runInWorkingCrm` в `working-frame.tsx` ждёт её запуска до 30 с и подтверждает сохранение сервером). Вторая копия CRM для тегов больше не грузится. Модель проектов отдаёт `tagIds` у карточки и `tagList` у доски.
- **Причина 2:** кнопка «Новый проект» была ссылкой на `/crm/section/orders` — канбан рабочей CRM. Теперь `/crm/section/newProject` → адрес `#/new-project` рабочей CRM: `parseHash` открывает раздел проектов и сразу `openOrderModal()` (только владелец и менеджер).
- Замечание Codex к PR 674 (P2) исправлено: тег ставится только после загрузки данных сервера (`cloudWorkspaceReady()`), а не в копии с устройства, которую `cloudBoot` потом заменяет.
- Не сделано: панель «Удалить в архив» (владелец) и «Рабочая карточка» проекта по-прежнему грузят вторую копию рабочей CRM — это остаётся источником медленной загрузки; PR 668 («новые экраны открываются сразу») не слит.
- Проверка: `project-tags.test.ts` (11, из них 3 новых); legacy-crm + crm-shell + bank — 1050 pass, 3 fail те же, что на `main` в этой среде (Prisma engine не скачивается: `film-variants`, два теста bank); `tsc` по изменённым файлам чисто. Сборка `next build` и живая CRM не проверены.

## 2026-12-06 — Менеджер не мог открыть ни один проект; шкала этапов, пустой канбан, поиск адреса (Claude)

- Owner, 2026-12-06 09:07–09:14: «мой менеджер не может в проекте сделать ничего… у него кнопки не работают, он не может создать проект»; «шкала-воронка: если он жмёт на консультацию — значит, он должен провалиться и назначить или поменять консультацию, и так по всей воронке»; «у нас две кнопки „создать проект“»; «быстрый поиск ищет по всей Америке… должен по Калифорнии, сначала ЛА и окрестности, чтобы быстро реагировал».
- Branch `claude/stage-line-opens-20261206`, based on `origin/main` `f0ec31f`.
- **Причина (воспроизведено на живой CRM под менеджером Danil):** при открытии любой карточки проекта — `ReferenceError: PROJECT_EDIT_LOCKED_STATUSES is not defined`. Константа объявлена вверху `project-cabinet.js`, а страница собирается только из ФУНКЦИЙ модульных файлов (`composeProductionHtml`), поэтому до браузера она не доезжала. У владельца условие обрывается раньше, у менеджера — исключение, карточка не открывается. «Создать проект» при этом проект создавал, но экран не менялся: за 40 секунд (09:14:01–09:14:41) создан 21 пустой проект R-261206-420…440 (клиент «Zufar», $0, менеджер Danil).
- Исправление: `PROJECT_EDIT_LOCKED_STATUSES` и `PROJECT_EDIT_GRANT_HOURS` объявлены в `rolanpro-crm-cloud.html`. `module-constants.test.ts` — страж: любая константа модульного файла должна быть объявлена и в странице с тем же значением; проверяется и собранная страница (`stitchLegacyPage`).
- Шкала этапов на `/crm/projects/<id>`: этап — кнопка (`CrmStage.open` из `crmShellStages`); нажатие открывает рабочую карточку и нажимает в ней этот же этап (окно консультации, замера, КП, производства, монтажа, акта, оплаты).
- Канбан: если фильтр или период скрыл все проекты — жёлтая полоса «Проекты скрыты фильтром… всего проектов: N» и кнопка «Показать все проекты» (на скрине менеджера стоял период «День» — 0 проектов). Кнопка «+ Новый проект» в панели канбана убрана — остаётся «+ Проект» в верхней строке (обе вызывали `openOrderModal`).
- Поиск адреса (`addressSuggestSearch`): Google — `locationBias` 80 км вокруг центра карты, Калифорния первой; без Google — Photon внутри рамки Калифорнии, ближайшие к офису первыми, затем Nominatim в Калифорнии и только потом по всей стране; ответы запоминаются, задержка ввода 280 → 160 мс.
- Проверка: `module-constants.test.ts` (2), `stage-line-opens.test.ts` (5); тесты интерфейса ниже. На живой CRM исправление не проверено (проверена причина).
- Не сделано: 21 пустой проект R-261206-420…440 не тронут — ждёт решения владельца (в архив).

## 2026-12-04 — Зарплата: гарантированный минимум, бонус сверх сделки, карточка с неделями и PDF (Claude)

- Owner, 2026-12-03 (пункты 9 и 10 списка `crm-problems-dec3.md`): «Гарантированный минимум + сделка: Ренат $5000/мес (~$1154/нед), младший монтажник $4500/мес (~$1038/нед); формула мес×12/52. Если сделка за неделю меньше — доплата компании до минимума, больше — платим сделку. Ручной бонус владельца, виден в кабинете сотрудника отдельной строкой «бонус сверх сделки»»; карточка сотрудника «по неделям футы, услуги, выплаты, пробег на каждый объект (в одну сторону от офиса), хронология… выгрузка PDF».
- «Команда → 💰» (`openUserPayConfig`): для сдельных типов (за sq ft, фикс за заказ, % с выручки) поля «Гарантированный минимум в месяц» и «Действует с недели» (`payConfig.guaranteedMonthly`, `guaranteedSince`). Неделя = месяц × 12 / 52.
- Расчёт (`production-stages.js`): `calcUserPayoutForPeriod` в обоих выходах передаёт итог в `payrollAddExtras` (исторический блок не тронут). Неделя пн–вс относится к периоду, где её воскресенье; доплата = минимум − сделка за неделю, начисляется после воскресенья (идущая неделя — «предварительно», не платится). Недели до «Действует с» не считаются. Счёт по одному проекту или копии списка доплат не получает.
- Бонус: `db.payrollBonuses` `{id,userId,amount,date,note,createdBy,createdAt}`; кнопка «🎁 Бонус» в «Зарплате» и в карточке сотрудника, «✕» убирает невыплаченный. Сервер (`state/route.ts`) сохраняет бонусы только от владельца, остальные сохранения их не меняют.
- Выплата (`markPayoutPaid`): доплата и бонус оплачиваются по своему `accrualId` (`wkmin:<user>:<понедельник>`, `bonus:<id>`), без записи в проект; день оклада сверяется без них (`payrollPaidForPeriod(..., { skipExtras })`). В финансах это расход «payroll», как и остальная зарплата.
- Кабинет монтажника: свои бонусы приходят в `createFieldWorkspace` (`payrollBonuses`, только свои; полевое сохранение их не пишет). «Мои выплаты» — блок «Гарантированный минимум и бонусы» (недели, по сделке, доплата; строки «Бонус сверх сделки»), на главной — плитка бонуса за месяц. Кабинет считает по той же сделке, что монтажник видит у себя; платится то, что посчитано в «Зарплате» у владельца.
- Карточка сотрудника: мили в одну сторону от офиса до каждого объекта (было туда и обратно), таблица «По неделям» (объекты, sq ft, работы, мили, начислено, выплачено), «Хронология выплат», доплата и бонус в «Начислено», «📄 PDF» (`employeeCardPdf` → `rpOpenPrintableDocument`, одна страница для владельца и сотрудника).
- «Эта/прошлая неделя» в «Зарплате» в воскресенье показывала следующую неделю — теперь неделя пн–вс, как в карточке.
- Тесты: `payroll-guaranteed-minimum.test.ts` (новый), обновлены `employee-card.test.ts`, `field-workspace.test.ts`. legacy-crm + crm-shell + bank 1050 pass, остальные 521 pass, `tsc` чисто. Branch `claude/project-thread-wn34t9` (PR 670). На живой CRM не проверено.

## 2026-12-04 — Банк: хронология по BMO и Chase и приход оплат в проекты (Claude)

- Owner, 2026-12-04: «интегрированы карты бизнес-счет. Это Бима и Chase Bank… сделать хронологию платежей по этим двум счетам, и сделать приход в CRM. Я тебя просил об этом неоднократно» (пункт 12 списка).
- «Счета и карты» (`components/bank-feeds.tsx`, `/legacy-crm/bank`): фильтр по счёту (кнопки BMO / Chase), «Только приход / Только расход», месяц; «Пришло / Ушло» за выбор (по всем страницам); у выбранного счёта — остаток после каждой операции, рассчитанный назад от текущего баланса банка (`src/features/bank/chronology.ts`, операции «в обработке» без остатка). `bankOverview` и `/api/v1/finance/bank/overview` принимают `account`, `direction`, `month`. Пункт «Счета и карты» в меню /crm («Деньги», только владелец).
- Приход: `/api/v1/finance/bank/income` (только владелец) отдаёт поступления за 180 дней, кроме выплат Stripe, переводов между своими счетами и того, что владелец пометил «Прочий доход». В старой CRM «Деньги → Обзор» — блок «🏦 Приход из банка — разнести по проектам»: к каждому поступлению подобран проект (клиент сообщил об оплате из КП, ровно остаток, аванс, имя клиента в платеже); уверенное совпадение выбрано заранее, но записывает только кнопка «Записать оплату».
- «Записать оплату» = оплата проекта (`addOrderPayment`) датой банка, на счёт CRM с теми же последними 4 цифрами, `bankTransactionId`, `confirmed:true`; закрывает «клиент сообщил об оплате», отмечает аванс, а в банке операция становится «Оплата клиента · Оплата проекта N». В `db.finance.transactions` ничего не пишется — деньги клиента считаются один раз, в проекте. Одна банковская операция в проект дважды не записывается. «Не оплата клиента» убирает её из списка («Прочий доход» в банке).
- Тесты `src/features/bank/chronology.test.ts`, `src/features/legacy-crm/bank-income.test.ts`, меню в `engine.test.ts`. legacy-crm + crm-shell + bank 1041 pass, остальное 521 pass, `tsc` чисто. Миграции базы нет. Branch `claude/project-thread-wn34t9` (PR 670). На живой CRM не проверено.

## 2026-12-04 — «Готово» списывает плёнку со склада и заказывает недостающую (Claude)

- Owner, 2026-12-04: «я жму готово, карточка должна сразу учитывать все параметры расхода… зарплата монтажника, зарплата менеджера и расход материала по данной плёнке. Если этой плёнки нету на складе, должно в склад приходить информация, чтобы я это приход делал… исходя даты монтажа» (пункты 11/14 списка).
- Зарплата монтажника и менеджера уже считалась с закрытого проекта (`calcUserPayoutForPeriod`, `historicalProjectInstallerAccruals`) — не менялось. Списания плёнки при «Готово» не было: `autoDeductInventoryForOrder` срабатывает только в воронке и знает только окна с размерами.
- `historyIssueFilm(o, endDate)` (production-stages.js): плёнка каждой услуги (`historyFilmUse`: раскрой или sq ft + запас) списывается с рулонов датой монтажа; стоимость — по цене партии. Чего на складе нет — черновик закупки на этот проект (`createManualFilmDraft`, «нужно к» = дата монтажа), а в прибыли эта плёнка идёт по закупочной цене. Один раз на проект (`_historyFilmIssuedAt`, `_inventoryDeducted`).
- Вызывается из «✓ Готово», «Выполнен, но оплачен не весь», «Сохранить как выполненный» (черновик), закрытия в быстром вводе (после подтверждения сервера) и закрытия исторического проекта. Когда приходит рулон по такому черновику, `historyIssueFilmShortage` списывает его на проект датой монтажа.
- Уже закрытые проекты не трогаются. Тест `done-issues-film.test.ts`; legacy-crm + crm-shell 1022 pass, `tsc` чисто. Branch `claude/project-thread-wn34t9` (PR 670). На живой CRM не проверено.

## 2026-12-04 — «Редактировать» проект без воронки и без уведомлений клиенту (Claude)

- Owner, 2026-12-04: «Я открываю проект, нажимаю кнопку „Редактировать“. И редактирую без воронки… метраж, из которого будет начисляться зарплата, расходные составляющие… редактирование через воронки идут, и миллион уведомлений повторно приходит клиенту» (пункт 13 списка). Заменяет решение 22 ноября («Редактировать проект» = рабочая карточка с воронкой).
- Новый адрес `#/order/<id>/edit` в старой CRM открывает любой проект в карточке ввода (`renderHistoryEntryCard`): без этапов и «следующего шага». Пока она открыта, клиенту ничего не уходит (`projectClientAutoNotificationsMuted`), а правка метража/цены не переоткрывает расчёт и КП (`invalidateProjectEstimate`). «Полная карточка» и «Закрыть» выходят из этого режима.
- «✏️ Редактировать проект» в старой карточке (`projectEditStart`) ведёт туда же; проверка замка и прав осталась.
- Новый интерфейс: на странице проекта главная кнопка «Редактировать» (видна тем, кто видит деньги), «Рабочая карточка» — вторая. `legacyProjectEditHref` в `format.ts`.
- Заодно: проекты, выведенные из воронки (`historyMode`) или импортированные из TintWiz (`_imported`), по умолчанию тоже молчат для клиента, как быстрый ввод; владелец может включить уведомления вручную. Раньше смена этапа такого проекта через «Полную карточку» слала сообщения.
- Branch `claude/project-thread-wn34t9` (PR 670). Тесты: `plain-project-edit.test.ts` (новый), обновлены `project-editor-window.test.ts`, `history-entry-card.test.ts`; legacy-crm + crm-shell 1018 pass, остальные 531 pass, `tsc` чисто. На живой CRM не проверено.

## 2026-12-04 — «Центр управления» снова в меню (Claude)

- Owner, 2026-12-03 (звонок): «ты убрал панель контроля, она исчезла»; пункт 2 списка — панель всех проектов не перенесена.
- Причина: страница `/legacy-crm/control-center` (проекты по этапам, монтажи на неделю, кто должен, сервисы, агенты) жива, но ссылка была только в боковом меню старой CRM, которое владелец больше не видит после единого входа (#663).
- `src/features/crm-shell/nav.ts`: «Главное» → «Центр управления» (только владелец). Кнопка «← В CRM» на странице ведёт в `/crm`, «все в CRM» — в `/crm/projects`.
- Branch `claude/project-thread-wn34t9` (PR 670, вместе с «Почтой» и картой). Тест в `engine.test.ts`; crm-shell + gmail 37 pass, control-center 30 pass, `tsc` чисто. На живой CRM не проверено.

## 2026-11-28 — «Почта» в меню нового интерфейса и Google-карта в новом «Календаре» (Claude)

- Owner, 2026-11-28 12:19 (голосом): «у нас была интегрирована Google карта и Google почта в CRM — куда это делось?»
- Причина: ничего не удалено. Gmail (`/mail`, `GmailConnection`, `/api/v1/integrations/gmail/*`) и ключ Google Maps (`GOOGLE_MAPS_BROWSER_API_KEY`, передаётся в `/legacy-crm`) на месте. С переходом владельца и менеджеров в `/crm` (#567–#609, #601) пропали входы: в меню `/crm` нет «Почты» (на `/mail` вела только кнопка в старых «Настройках → Почта и переписка»; ссылки почты вели на `/owner`, `/manager`, которые теперь перенаправляют на `/crm`), а новый «Календарь» (#571) нарисован без карты — карта и маршрут остались только в «Прежнем экране» и в `/manager/calendar`, куда больше не попасть.
- Branch `claude/project-thread-ih6zac` (82a6255); перенесено на `origin/main` 7157255 в `claude/project-thread-wn34t9` 4 дек 2026.
- Меню `/crm` → «Продажи» → «Почта» (`/mail`) для владельца и менеджеров. В почте логотип и «Вернуться в CRM» ведут на `/crm`, «Настройки» — на `/crm/section/settings` (владелец) или `/crm`.
- Новый «Календарь»: кнопка «Карта» (по умолчанию открыта, выбор запоминается в браузере), переключатель «Вся неделя / месяц — выбранный день», точки по времени с цветом события, офис ★, окно точки «Открыть проект» / «Навигация», кнопка «Маршрут: <день>» — ссылка Google Maps от офиса через адреса дня по времени (до 9 остановок, как в рабочем календаре). На компьютере день для карты выбирается по заголовку колонки недели.
- Координаты: `crmShellCalendar` отдаёт `lat`/`lon` из `db.geocache` (то, что уже нашла карта рабочего календаря) и `map` (центр `defaultMapCenter`, `officeAddress`); сервер добавляет `map.key` из `getEnv().googleMapsApiKey`. Недостающие адреса ищутся в браузере через Google Geocoder, при отказе ключа — через бесплатный OpenStreetMap (как рабочий календарь), и кешируются в `localStorage`. Без ключа на сервере карта показывает пояснение, маршрут дня всё равно работает.
- Тесты: `engine.test.ts` 12/12 (новый — координаты из geocache и центр карты), `calendar-route.test.ts` 3/3, `gmail/navigation.test.ts` под `/crm`. Прогон локально без `node_modules` (Node strip-types, заглушка иконок); typecheck и сборку проверяет CI. На живых данных карта не проверена: живой ключ Google Maps и подключение Gmail на сервере отсюда не видны.

## 2026-11-28 — Страница визита клиента: телефон специалиста, перенос/отмена только до выезда, «Выехал на замер» (Claude)

- Owner, 2026-11-28 14:52 (голосом): по ссылке из уведомления «бригада выехала» клиент видит, кто едет — фото, имя и телефон; до выезда может сам перенести или отменить, когда ребята уже едут — только через менеджера; для замера/консультации та же логика.
- Branch `claude/project-thread-k40lfw`, based on `origin/main` 82a6255.
- Было (после #638): ссылка была только в уведомлении «визит назначен»; в «Бригада выехала» ссылки нет; телефона на странице нет; «Перенести/Отменить» висели и когда бригада уже в пути; у замерщика нет шага «Выехал».
- `client-visit-core.ts`: `visitLock` — `en_route` (монтаж в `installation_en_route`/`in_progress`, у замера `measureVisit.enRouteAt` или `startedAt`), `started` (время визита наступило); `visitContact` — менеджер проекта, без телефона → владелец; у бригады в `crew` есть `phone`. `applyVisitChange` отказывает `en_route`, запрос в проект не попадает.
- `public-visit-card.tsx`: телефон у каждого специалиста (tel:), после выезда вместо кнопок «Бригада уже выехала… только через менеджера» + кнопка «Позвонить {менеджер}».
- Legacy: `autoNotifyClient` при `installation_en_route` дописывает ссылку визита в SMS и письмо; `production-stages.js` — `measureVisitDepart` («🚗 Выехал на замер»: отметка, менеджеру уведомление, клиенту ссылка), кнопка в карточке замерщика и в полосе замера; «Начал» больше не стирает время выезда.
- Перенос/отмена по-прежнему запрос менеджеру (он подтверждает в CRM, `resolveClientScheduleRequest`) — бригаду и календарь двигает только офис.
- Тесты: `client-visit.test.ts` +3, `visit-token.test.ts` (телефон), `measure-visit.test.ts` проходит; страница CRM собирается и все её скрипты разбираются. Полный `npm test`, `tsc`, `next build` — в CI PR.
- Owner, 2026-11-29 (PR #651): страницу визита оформить по брендбуку 2026 и поменять лого. `app/visit/visit-brand.css`: изумрудная шапка с фирменным элементом (три контура, уходят за край, не за текстом), off-white фон, Unbounded в заголовках, Wix Madefor Display в тексте (шрифты OFL в `public/fonts/brand/`). Карточка берёт цвета из `--visit-*` с прежними значениями по умолчанию, поэтому страница КП не меняется. Логотип: `public/brand/rolanpro-logo-on-dark.svg` — светлая версия лого брендбука 2026 (тот же файл, что `rolan-pro-logo-dark.svg` из #661, тёмно-изумрудные части перекрашены в белый, мятные оставлены) для изумрудной шапки; если файла нет, страница показывает надпись ROLAN PRO.

## 2026-12-03 — Карточка сотрудника в «Зарплате» (Claude)

- Owner, 2026-12-03 17:22: «чтобы я мог открывать по каждому сотруднику карточку и в ней видел в разрезе месяца, недели и года зарплату, где и сколько часов он отработал, сколько миль он проезжал, сколько объектов он сделал, сколько и какой плёнки он поклеил… на основании этого я смогу вывести продуктивность».
- Branch `claude/employee-card-20261203`, based on `origin/main` `c120ed8`.
- `private/legacy/production-stages.js`: `employeeCardRange`, `employeeWorkStats`, `openEmployeeCard`. Карточка (только владелец): период Неделя/Месяц/Год со стрелками; плитки «Начислено / выплачено / осталось», «Объектов», «Поклеено sq ft», «Миль», «Часов на объектах» (+ sq ft в час и $ в час); «Какая плёнка» (sq ft по моделям); «Где работал» (дата, проект, адрес, работа, sq ft, часы, мили); «За что начислено».
- Откуда данные: услуги проектов, где сотрудник отмечен монтажником (`projectLines`), метраж делится на бригаду; мили = расстояние от офиса × 2 × число дней выезда (расчёт по адресу, не GPS); замеры по `measurerId`, проекты менеджера по `managerId`.
- Часы CRM не вела. В карточке ввода новый блок «Часы на объекте» по каждому монтажнику проекта (`o.laborHours[userId]`, `historySetLaborHours`). Объекты без часов показываются как «не внесены», а не как 0.
- «Зарплата»: владелец видит карточку каждого сотрудника, и без начислений за период; кнопка «📊 Карточка»; «✓ Выплачено» переименована в «✓ Отметить выплату» и скрыта при нуле.
- Проверка: `employee-card.test.ts` (3 теста, расчёт на примерах); тесты интерфейса ниже. На живой CRM не проверено.
- Не сделано: бонус, удержание и правка начисления (нужна связка с выплатами и P&L); учёт часов и миль с телефона монтажника (GPS).

## 2026-12-02 — Карточка клиента: свои проекты открываются из карточки (Claude)

- Owner, 2026-12-02 10:33 (скрин: клиент Josh, «Проекты 306»): «нашёл, хочу отредактировать, вижу карточку, но не могу провалиться в проект».
- Branch `claude/client-card-projects-20261202`, based on `origin/main` `83667ef`.
- `renderClients()` (`private/legacy/rolanpro-crm-cloud.html`): счётчик «Проекты» показывал число ВСЕХ проектов CRM (`orders.length`) — теперь проекты этого клиента. В карточке список «Проекты клиента» (номер, дата, этап, сумма; первые 5, остальные под «Ещё N»), каждая строка открывает проект через `openOrder`. Кнопка «✏️ Изменить» открывает паспорт клиента (`openClientContactProfile`).
- «Просрочен монтаж» (Owner, 10:38, Zakaz #903 на этапе «Замер выполнен»: «пишет, что монтаж просрочен»): `orderKanbanUrgency()` ставил метку любому незакрытому проекту с прошедшей датой монтажа. Теперь «Просрочен монтаж» и «Ближайший монтаж» — только на этапах монтажа (`installation_scheduled` … `installation_in_progress`). Метка идёт и в канбан, и в `/crm` (через `crm-shell-models.js`).
- Воронка выключается, «Готово» = смонтировано и оплачено (Owner, 10:57: «я же просил — отключи воронку. Если готово, я жму — значит, всё получилось: и монтаж состоялся, и клиент оплатил»):
  - в карточке проекта у владельца кнопка «⚡ Уже выполнен — без воронки» (`historyTakeOutOfFunnel`, флаг `historyMode`) — проект дальше открывается карточкой ввода;
  - в карточке ввода главная кнопка «✓ Готово: смонтировано и оплачено» (`historyFinish`): монтаж выполнен, оплата до полной суммы, статус «выполнен», без вопросов и обязательных полей. «Выполнен, но оплачен не весь» — прежние `historyCloseDraft`/`historyMarkDone` ссылкой рядом; прежняя «Готово» названа «Закрыть».
- Проверка: `client-card-projects.test.ts` (3 теста); `node --import tsx --test src/features/legacy-crm/*.test.ts src/features/crm-shell/*.test.ts*` — 970 pass, 1 fail (film-variants, только локально); `node --check` основного скрипта. На живой CRM не проверено.

## 2026-12-02 — Один вход: /legacy-crm для владельца и менеджера открывает /crm (Claude)

- Owner, 2026-12-02 07:01–07:06: «мы не так давно реализовывали всё, и дизайн в том числе, а сейчас куда делось всё… у нас две сущности или что… сливай». Он открыл рабочую CRM по адресу `/legacy-crm` и увидел прежнее оформление; оформление по брендбуку (#661) есть только в `/crm`. Данные одни, два адреса выглядели как две системы.
- Branch `claude/single-entry-crm-20261202`, based on `origin/main` `2ede5e6`.
- `src/features/legacy-crm/single-entry.ts`: владелец или менеджер, открывший `/legacy-crm` отдельной страницей, попадает на тот же экран `/crm` (`#/order/<id>` → `/crm/projects/<id>`, `#/section/<key>` → свой экран или `/crm/section/<key>`, «Услуги и цены», «Монтажники сейчас»). Скрипт стоит первым в `<head>`.
- Не меняется: рабочая CRM внутри рамки `/crm` (iframe) не трогается; замерщик и монтажник остаются в `/legacy-crm`; при «просмотре как сотрудник» перехода нет; адрес, которого в `/crm` нет, остаётся в рабочей CRM.
- «Прежний интерфейс» в меню `/crm` теперь ведёт на `/legacy-crm?classic=1` и держит прежний вид до закрытия вкладки.
- Проверка: `single-entry.test.ts` (4 теста: адреса, iframe, «Прежний интерфейс», роли); `node --import tsx --test src/features/legacy-crm/*.test.ts src/features/crm-shell/*.test.ts*` — 965 pass, 1 fail (film-variants, только локально, как раньше). На живой CRM не проверено.
- Удаление проекта (Owner, 2026-12-02 07:13: «ты снова убрал возможность удалять проект… я просил повесить кнопку»): новый список «Выполненных проектов» (#662) оставил ✕ только у пустых черновиков, в карточке ввода удаления не было. Теперь `historyDeleteProject()`: 🗑 в каждой строке списка и «🗑 Удалить проект» внизу карточки ввода, только владельцу; пустой черновик удаляется сразу, остальное уходит в архив прежним окном. Тест в `history-section.test.ts`. В карточке проекта (⋯ → «Удалить в архив») и в списке `/crm/projects` удаление было и осталось.
- Дальше (не начато): импортные проекты TintWiz убрать из канбана в «Выполненные проекты»; журнал изменений суммы/статуса/оплаты в проекте; списание склада для услуг без размеров (+25%) и годовой итог.

## 2026-12-01 — «Выполненные проекты» открывают утверждённую карточку ввода

- Owner: «а где наша карточка ввода выполненных проектов… что-то это не то» — раздел показывал старую длинную форму.
- `renderQuickEntry()` теперь: кнопка «+ Новый выполненный проект» (черновик + карточка ввода прямо на странице), черновики и проекты месяца списком — клик открывает ту же карточку.
- В карточке нового проекта — поля «Клиент» и «Телефон»; оплата: способ и счёт; «✓ Сохранить как выполненный» закрывает черновик тем же `closeQuickProjectAsCompletedWith` (проверки `projectQuickCompletionIssues`). Пустой черновик можно удалить.
- Старая форма сохранена как `renderQuickEntryLegacy()` (тесты переведены), в меню не выводится.
- Проверка: `node --import tsx --test src/features/legacy-crm/*.test.ts src/features/crm-shell/*.test.ts*` — 960 pass, 1 fail (film-variants, только локально).

## 2026-11-30 — Режим наладки снимает все блокировки менеджера (Claude)

- Owner, 2026-11-30 19:52: «Почему он новые проекты не может заводить? Вот он добавил контакт… он же менеджер. Убери все блокировки, пока мы тестируем CRM-систему».
- Branch `claude/project-thread-csbmhc`, based on `origin/main` (45570d7, после слияния #656).
- Найдено: менеджер видел в выборе клиента только клиентов своих проектов (`visibleClientsForUser`). Контакт, который он только что добавил, без проекта не находился при создании проекта.
- Пока включён режим наладки (`settings.testingMode.on`), теперь:
  - менеджер видит и открывает все проекты, чужие тоже, и меняет их (`orderUserOwns`), вносит замеры в любой проект;
  - в выборе клиента — все клиенты, новые контакты без проекта тоже (`visibleClientsForUser`);
  - сервер не отклоняет сохранение с повторным телефоном или почтой (`duplicate_client`);
  - менеджер видит все заявки, чужие тоже, и берёт любую, даже зарезервированную другим (`/api/v1/leads`, `/claim`); проект всё равно записывается на него. Этап и «Спам / дубль» у чужой заявки тоже работают; сам по себе браузер чужие заявки в проекты не превращает (автосоздание по Messenger только свои и общие). Переключатель сервер читает из базы (`src/features/legacy-crm/testing-mode.ts`).
  - Остаются: вход, роли (замерщик и монтажник видят только свои проекты), переключать режим может только владелец, внутренняя экономика владельца скрыта. Архивные плёнки в выборе не появляются — это каталог владельца, не блокировка.
- Включён ли режим сейчас, из кода не видно (он в базе). По записи выше владелец включил его 2026-11-29 15:45 UTC; если сохранения менеджера отклонялись проверкой итога (#656), режим, скорее всего, был выключен — проверить переключатель в CRM.
- Тесты: `testing-mode.test.ts` (поведение `orderUserOwns`/`visibleClientsForUser` в обоих режимах + серверные правила), обновлены `client-identity-fields.test.ts`, `client-deduplication.test.ts`. Локально без `node_modules`: legacy-crm набор — те же падения, что и на main (только окружение), новых нет.
- Дальше: слить PR, включить режим наладки, менеджеру обновить страницу.

## 2026-11-30 — Оболочка /crm: лёгкий слой брендбука (лес за меню, линии, логотип) без смены дизайна (Claude)

- Owner, 2026-11-30 20:46–20:49: «не меняй дизайн, который есть… за боковой панелью фон, допустим лес, и линии; архитектуру не трогай, она понятная. Не очень тёмные тона, иначе в левом меню теряются названия; иконки должны остаться». PR #660 (новая главная) закрыт без слияния.
- Branch `claude/shell-brand-touch`, based on `origin/main`. Страницы и меню не меняются.
- `.rp-side-brand` (боковое меню на компьютере): туманный лес с обложки брендбука (`public/brand/side-forest.jpg`) под светлым слоем off-white 78–90%, тёмный текст и иконки как были; внизу три контурные плоскости брендбука с прозрачностью 35%.
- `.rp-main-brand` (рабочая область, ≥1024px): тонкие вертикальные изумрудные линии-переплёты (7% прозрачности) и три плоскости в правом нижнем углу — видны только в просветах между белыми карточками.
- Логотип в меню — тёмная версия из брендбука 2026 (`public/brand/rolan-pro-logo-dark.svg`) вместо старого PNG.

## 2026-11-30 — Одна карточка ввода для выполненных / импортных / задним числом проектов (Claude)

- Owner, 2026-11-30 18:22: «когда вносим задним числом или редактируем проект — открывается карточка ввода, в одной карточке меняем или удаляем: направление, плёнку, метраж (размеры — если есть; если нет — ставим, что нет, и считаем как есть), исполнителей, расходы по проекту… Этапы воронки — только при создании нового проекта. Карточка перегружена, много шума».
- Branch `claude/history-entry-card`, based on `origin/main`.
- `projectIsHistory(o)`: выполненный статус, `quickEntry`, `_imported` (TintWiz) или закрытый перенос. Такой проект на странице проекта (`renderOrderDetails`) открывается сразу карточкой ввода `renderHistoryEntryCard` (через `renderQuickProjectEntry`, workspace `quick-project`, поэтому все существующие сеттеры её обновляют). «Полная карточка» в подвале открывает старую при необходимости.
- В карточке: итог проекта; услуги одной таблицей — по размерам (плёнка на все окна услуги, метраж из размеров, ссылка «размеры», цена) и «без размеров» (направление, услуга, плёнка, метраж, цена, ✕); «+ Услуга без размеров»; дата работ, менеджер, замерщик, монтажники чипами; расходы проекта (владелец); оплата и остаток; «✓ Отметить выполненным» / «Закрыть с оплатой» (старая форма переноса, `openQuickProjectEntry(oid, true)`).
- Правки истории не открывают воронку заново: `invalidateProjectEstimate` пропускает history-проекты; `projectSetLinePrice(..., { history: true })` и `projectSetTotal(..., { force: true })` работают и у закрытых проектов (владелец/менеджер).
- Тесты: `history-entry-card.test.ts` 4/4; legacy-crm + crm-shell 953/954.
- Owner, 2026-11-30 19:03–19:14, утверждён лист: адрес объекта (`historySetAddress`) и расстояние от офиса Westlake Village само (`historyComputeDistance`: геокод OpenStreetMap офиса и объекта, прямая × 1.25 → `distanceKm`, мили и ~время в карточке); начало и конец проекта (`projectStartedAt`, `installationDoneAt`); у каждой услуги свои поля — направление, услуга, плёнка, метраж (по размерам — только чтение; без размеров — вручную), цена, дата работ и монтажники (`o.serviceSchedules`, `historySchedule` сначала копирует текущий план всех услуг); «Плёнка уйдёт»: по раскрою или метраж + запас.
- Запас плёнки для услуг без размеров — `quickFilmAllowanceFactor()` = 1 + `pricingDefaults.quickFilmAllowancePct` (по умолчанию 25%, поле «Запас плёнки без размеров, %» в «Ставках и расходах»); заменяет снятый с карточки плёнки `wastePct` в списании, себестоимости и проверке склада быстрых строк.
- Тесты: `history-entry-card.test.ts` 6/6, `project-lines.test.ts` (запас 25%).

## 2026-11-30 — Менеджер снова может сохранять: уборка импорта TintWiz только у владельца (Claude)

- Owner, 2026-11-30 18:31: «Почему менеджер не может создать проект? Какие у него блокады и почему».
- Branch `claude/project-thread-csbmhc`, based on `origin/main` (d4b61f0).
- Причина (вероятная, живую базу не видно): `wizImportCleanupAll` из #654 запускался и в браузере менеджера. Он убирает `manualProjectTotal`/`manualProjectTotalBase` и вызывает `projectSetTotal(..., { force: true })`. Сервер (`prepareServiceSolutions`) отклоняет сохранение менеджера, в котором поменялся ручной итог: «Итог проекта вручную может менять только владелец». CRM сохраняет всё разом, поэтому у менеджера не сохранялось ничего, новый проект тоже. Проверка обходится только при включённом режиме наладки.
- Исправление: `wizImportCleanupAll` работает только у владельца. Его браузер сам уберёт заглушки при следующем сохранении.
- Тест: `wiz-import-cleanup.test.ts` — у менеджера уборка не запускается, итог не меняется. Локально `npm test` не запускался (нет `node_modules`, установка не согласована); логика проверена прямым запуском блока в `node:vm`, `node --check` проходит.
- Связано: PR 617 (отказ по одному проекту не держит остальные) снимает этот класс блокировок целиком; ждёт слияния.

## 2026-11-29 — Обновление CRM без паузы: переключатель порта (Claude)

- Owner, 2026-11-29 18:06, на предложение «сначала убрать паузу при смене версии»: «Давай все делай по очереди». Причина: RunCloud 502 (connection refused на 172.17.0.1:3000) 26 нояб 23:02 и 27 нояб 22:51 PT, через минуты после слияний — сторож (#543) гасил старую версию до старта новой, до ~1,5 мин без ответа.
- Branch `claude/project-thread-xyg6pz`, based on `origin/main`.
- `deploy/port-switch.mjs` (Node без зависимостей) держит порт 3000 для nginx и пересылает каждое соединение на порт активной версии из `/home/runcloud/.rolanpro-crm-upstream-port` (3001 или 3002). Пока версия перезапускается, соединение ждёт до 15 с вместо мгновенного 502.
- `deploy/watch-production.sh`: новая версия стартует на свободном порту рядом со старой (`-H 127.0.0.1`), проходит /api/health, файл порта переписывается, через 10 с старая гасится. Не прошла проверку — старая продолжает работать (раньше CRM оставалась без версии до отката). Переключатель под присмотром сторожа, передаётся при перезапуске сторожа. Если переключатель не стартует — прежняя схема (версия сама на 3000).
- Первый деплой после слияния один раз переводит CRM за переключатель: пауза ~1 с (в тесте ~0,1 с). nginx не менялся.
- Во время смены две версии Next.js работают одновременно до ~1 мин (память дроплета).
- Тесты: `watch-production-port-switch.test.ts` (настоящий переключатель + два деплоя под нагрузкой: второй — 0 ошибок), `watch-production-supervision.test.ts`; весь `npm test` 1482/1482, `tsc` чисто.
- Следующий шаг: сборка в GitHub Actions вместо сервера (#541 п.3), отдельным PR.

## 2026-11-29 — Проект задним числом: без КП и без сообщений клиенту (Claude)

- Owner, 2026-11-29 07:27: «если ввожу задним числом проект, система снова предлагает КП и отправить клиенту — мы клиенту отправляем повторно, этого не должно быть; если делаем задним числом — уведомления точно не должны отправляться».
- Branch `claude/backdated-no-client-messages`, based on `origin/main`.
- `projectClientAutoNotificationsMuted`: проект задним числом (`quickEntry` / `quickProjectImportedCompleted`) молчит по умолчанию — статусы, события, завершение, отзывы клиенту автоматически не уходят; владелец может включить для проекта (`clientNotificationsMuted: false`). Ручная отправка остаётся.
- `notifyClientEventScheduled` теперь тоже спрашивает `projectClientAutoNotificationsAllowed` (раньше смотрел только режим внедрения).
- `orderPrimaryNextAction`: у незакрытого проекта задним числом следующий шаг — «Проект задним числом: дозаполнить и закрыть» (`openQuickProjectEntry`) вместо «Сформировать / Отправить КП».
- Тесты: `project-client-notifications.test.ts`; legacy-crm + crm-shell 944/945 (film-variants — только локально).
- Owner, 2026-11-29 07:37, Zakaz #900: «не понимаю логику — нужно пополнить, хотя на складе хватало». `filmPlanUsageByCatalog` пишет `minWidths` — раскрой, положенный на 72″, но шириной ≤ 60″, может взять свободный 60″ рулон; `filmPlanInventoryStatus` считает по ним. В окне «Подготовка производства» видно, какой ширины не хватает («рулон 72″ — нужно 10.6 м, есть 0»): стекло 66″ у SP 70 действительно требует 72″.
- Owner, 2026-11-29 07:40–07:41: импорт TintWiz — «зачем третья услуга „импорт Wiz“, я добавил направление, размеры, услуги; по итогу вывожу точные данные». `wizImportCleanup` (production-stages.js, из `save()`): как только у Wiz-проекта есть настоящая услуга, строка-заглушка и окно «Импорт» уходят, а настоящие строки получают цену TintWiz (`_wizPrice`) через `projectSetTotal(..., { force: true })` — даже у закрытого проекта. Один раз (`_wizPlaceholderCleared`), только у владельца/менеджера.
- «Убрать все подтверждения»: режим наладки (`settings.testingMode.on`) включён владельцем 2026-11-29 15:45 UTC.
- Тесты: `film-stock-by-width.test.ts`, `wiz-import-cleanup.test.ts`; legacy-crm + crm-shell 948/949.

## 2026-11-29 — Замер: лишняя услуга убирается ✕; снятие плёнки = услуга «Film Removal» с метражом; ровные строки в окне направления (Claude)

- Owner, 2026-11-29 06:25–06:27, Zakaz #903 (Josh): «случайно добавил Frost… окна для неё нет, система блокирует — добавь размеры, и нет возможности удалить»; «смещение экрана» (строки услуг в окне направления сплющены); «поставил галочку удалить со всех окон — автоматически должна добавляться услуга удаление и метраж подтягиваться с размеров».
- Branch `claude/remove-empty-service`, based on `origin/main`.
- Замер, строка «Конкретная услуга новых окон»: у каждой услуги счётчик окон; у услуги без окон — ✕ (`managerRemoveOffering` → `projectForgetOffering`). Услугу с окнами не убрать (подсказка). Блок «Добавьте размеры для выбранных услуг» теперь говорит про ✕.
- `syncOrderWindowRemovalService` + `projectRemovalOffering`: строка снятия берёт название и цену услуги снятия из «Услуг и цен» (Film Removal, предпочтительно своего направления), метраж — из отмеченных окон; та же услуга, добавленная вручную без окон, больше не ждёт размеров. Без такой услуги — как раньше (общее, $2.50 по умолчанию).
- CSS `.rp-dirwin-body > * { flex-shrink: 0 }` — строки длинного списка не сжимаются, окно прокручивается.
- Тесты: `remove-empty-service.test.ts` 3/3, `project-total-removal.test.ts` 17/17; legacy-crm + crm-shell 943/944 (film-variants — только локально).

## 2026-11-28 — Теги клиента: доводка PR 647 и тег в списке нового /crm (Claude)

- Owner, 2026-11-28 14:57 (voice): «в самих проектах нужны теги… в списке проектов напротив каждого тег… не дозвонился», под них — 15 касаний.
- Branch `claude/project-thread-bzc4du`, PR 649 (PR 647 merged into main 2026-11-29; main merged into this branch).
- Fixed both Codex P1 findings on PR 647: the tag CSS had cut the `.text-safe, .card, .table-row td, .kanban-card` wrapping rule (every legacy card would turn `inline-flex`); measurers and installers now only see tags (`projectTagsEditable`), and `settings.projectTags` reaches the field workspace so they see names, not ids.
- Defaults: Горячий, Не дозвонился, Перезвонить, Ждём ответа, Думает, Дорого, Отложил, Отказ, VIP.
- `/crm/projects` «Список»: column «Тег» with chips and «тег / изменить», which opens the working CRM's own «Теги клиента» window in a side panel (same pattern as «Удалить в архив»).
- Verified: `project-tags.test.ts` 9/9 (node --experimental-strip-types). Not run: full test suite, typecheck, build (no node_modules here) — CI on the PR will run them.
- Overlaps: PR 618 edits the same `ProjectList` in `app/crm/projects/page.tsx` (phone cards); whoever merges second rebases.

## 2026-11-28 — CRM открывается мгновенно: последние данные с устройства сразу, свежие догружаются (Claude)

- Owner, 2026-11-28 14:54: «сделай так, чтобы у нас CRM мгновенно открывалось… ты знаешь, как это сделать, я тебе доверяю».
- Branch `claude/crm-instant-open`, on top of `claude/project-thread-gpmu7s` (PR 648); PR not opened yet, waits for the owner's yes.
- Device copy: the CRM already wrote `db` to `localStorage['rolanpro_crm']` but never read it in cloud mode. Now `cloudBoot()` first shows that copy (`cloudShowDeviceView`) and only then asks the server. While the copy is on screen `#app` is `inert` and a capture listener swallows taps/typing, so nothing is edited on stale data; status line says «Обновляем данные…». When `state` arrives, the CRM redraws on the server data and unlocks (`cloudLeaveDeviceView`). No copy → same as before.
- Whose copy: `rolanpro_crm_view` keeps the sign-in key (`window.__ROLANPRO_DEVICE_VIEW__`, sha256 of user id + roles + legacy user ids + preview/own, set by `/legacy-crm` in `<head>` so it exists before `cloudBoot`), the CRM user and the time. Another sign-in, a copy older than 14 days or a user missing from the copy → not shown. Only the owner, or a manager without the installer role, gets a key: a field employee's workspace (and an installer's rates) depends on today's assignments, which an old copy can't know (Codex P1 on PR 650). The copy stays locked until the server's data is drawn (`renderNow()` then `cloudLeaveDeviceView()`, Codex P2). «Выйти» in the old CRM and in `/crm` removes both keys (before this the whole workspace stayed in the browser after logout).
- `/api/v1/legacy-crm/state` GET: `ETag` + `Cache-Control: private, no-cache` (`json-etag.ts`); unchanged workspace → 304 without body. Only for the browser's own request (pathname check); crm-shell / field-measure call the handler server-side and still get the body. The 4 state fetches in the HTML use `cache: 'no-cache'` (revalidate) instead of `no-store`; `/version` stays `no-store`.
- `page-cache.ts`: `legacyPageForSession(page, injectedUi, headUi)` — `headUi` goes right after `<head>`, before the CRM script; included in the ETag.
- Found, not fixed: `window.__ROLANPRO_RELEASE__` is injected before `</body>`, after `cloudBoot()` has read it, so `cloudLiveUpdate.release` is `''` and «reload on new release» never fires. Could move to `headUi` in a later change.
- Still not done: `/api/v1/crm-ui/*` re-reads the workspace and re-runs the CRM script in a VM on every call; saving still PUTs the whole workspace.
- Tests: `instant-open.test.ts` 5/5. Full suite 1467/1467, `tsc` and `next build` pass.

## 2026-11-28 — Рабочая CRM открывается быстрее: страница собирается один раз, браузер её запоминает (Claude)

- Owner, 2026-11-28 12:18: «почему наша CRM очень долго грузится? как сделать, чтобы она моментально грузилась?»
- Branch `claude/project-thread-gpmu7s`, based on `origin/main` 82a6255.
- Причина №1 (замерено): `/legacy-crm` на каждом открытии читал 4 файла (~3.5 МБ) и сшивал их `composeProductionHtml` — ~480 функций, каждая ищется регуляркой по файлу 2.9 МБ: ~1.9 с CPU на быстрой машине, больше на дроплете. Всё это время единственный процесс Node.js никому не отвечает. `/crm` открывает `/legacy-crm` в скрытом окне, так что это платит каждый вход владельца и менеджера.
- `src/features/legacy-crm/page-cache.ts`: страница сшивается один раз на релиз (ключ — размер и время изменения файлов), держится в памяти; повторное открытие ~0.3 мс. Прогрев через 20 с после старта (`instrumentation.ts`).
- Ответ `/legacy-crm`: `Cache-Control: private, no-cache` + `ETag` (страница + добавки этой сессии) вместо `no-store`; если браузер уже держит ту же страницу — 304 без тела (вместо ~870 КБ gzip / 3.4 МБ). Проверка входа и ролей идёт до 304. Страница, поднятая кнопкой «Назад» из кэша, сразу перезагружается (`BACK_FORWARD_RELOAD_HTML`).
- Не тронуто, следующий шаг: данные — весь workspace одним JSON (`/api/v1/legacy-crm/state`) на каждое открытие и после каждой чужой правки; каждый вызов `/api/v1/crm-ui/*` заново читает весь workspace и гоняет скрипт CRM в VM; 3 МБ кода внутри HTML браузер разбирает заново при каждом открытии. Красный деплой 19:03: с GitHub порт 443 сервера не открывается вовсе (tcp=0), а изнутри сервер отвечает за 0.02 с (Server diagnose 28 нояб) — это сеть/фаервол, не скорость CRM.
- Тесты: `page-cache.test.ts` 4/4; `mobile-parity.test.ts` читает и page-cache.ts. Полный набор 1461/1461, `tsc` и `next build` проходят.

## 2026-11-28 — Приход рулона больше не блокируется старой услугой; модель плёнки редактируется целиком; склад — карточки или список (Claude)

- Owner, 2026-11-28 16:39, /crm/section/inventory, Grand Span GS 70, рулон RP-2611-0023: «Не сохранено: Основной материал должен быть закреплён за услугой» — «не могу сделать приход… плёнку нельзя отредактировать… добавь в виде списка режим для компактности».
- Branch `claude/warehouse-receipt-fix`, based on `origin/main`.
- `prepareServiceSolutions` (service-solutions.ts): услуги проверялись при каждом сохранении, и одна старая запись (основной материал не в списке материалов услуги или плёнки уже нет в каталоге) отклоняла любое сохранение CRM, включая приход рулона. Теперь сервер чинит запись: материалы вне каталога выпадают из услуги, основной материал добавляется в её список (или сбрасывается, если плёнки нет / услуга «без плёнки»). Не-массив `filmIds` по-прежнему отклоняется.
- `openCatalogSpecModal` → «Изменить модель плёнки»: название, бренд, код, линейка, состав, VLT/TSER/UV/ИК/отражение/SHGC/толщина, гарантия, ширины рулона, описание. Закупки, ставки монтажнику и отхода там нет. Кнопка «✎ Изменить» на каждой карточке.
- `renderFilmCategoryModels`: переключатель «▦ Карточки / ☰ Список» (`filmModelsView`, запоминается в браузере `rp.filmModelsView`); в списке — название, характеристики, цена, остаток и кнопки ✎ / Фото / + Рулон / →.
- Тесты: `service-units.test.ts` (самопочинка вместо отказа), `rolanpro-approved-catalog.test.ts` 8/8; legacy-crm + crm-shell 935/936 (film-variants — только локально, как и раньше).
## 2026-11-28 — Теги клиента у проектов: в списке, на карточках, в фильтре (Claude)

- Owner, 2026-11-27 21:33: «у проектов должны быть теги… в списке проектов напротив каждого — тег, и возможность менять, чтобы понимать, на какой стадии клиент»; 2026-11-28 09:40 «давай».
- Branch `claude/project-tags`, based on `origin/main`.
- `o.statusTags` (отдельно от служебных `o.tags` направлений) и общий список `settings.projectTags` (по умолчанию: Горячий, Думает, Ждём ответа, Не отвечает, Перезвонить, Дорого, VIP; свой тег добавляется из окна).
- `projectTagsHtml` / `openProjectTags` / `toggleProjectTag` / `addProjectTag` (production-stages.js): чипы и кнопка «🏷 тег» в строке списка проектов, на карточке канбана и в шапке кабинета проекта; фильтр «Тег клиента» в фильтрах проектов. В новом /crm теги видны на карточках проектов (`crm-shell-models.js` → `tags`).
- Тест: `project-tags.test.ts`.

## 2026-11-28 — Карточка плёнки без закупки, ставки монтажнику и отхода (Claude)

- Owner, 2026-11-28 06:59 (и уже 2026-11-13): в «Новая модель плёнки» убрать цену закупки (она приходит с рулоном при приходе), ставку монтажнику (она из направления) и отход (система считает после размеров); «один источник правды, ты обещал убрать».
- Branch `claude/film-model-fields`, based on `origin/main`.
- «Новая модель плёнки»: полей «Закупка», «Ставка монтажнику», «Отход» больше нет; новая модель сохраняется с `costPerSqft: null`, `installerRatePerSqft: null`, `wastePct: 0`. В таблице каталога в настройках сняты колонки закупки и отхода.
- Тест: `film-card-fields.test.ts`.

## 2026-11-28 — Каталог Rolan PRO = утверждённый список; каталог плёнки на складе по брендбуку 2026, фото и цена у каждой модели (Claude)

- Owner, 2026-11-28 07:19, файл `RolanPRO_catalog.xlsx`: «это утверждённый каталог; всё остальное, чего нет в списке, удали, чтобы не путаться; напротив каждой модели кнопка — добавить фото или карточку плёнки, внести прайс». Уточнил: смарт — Smart Prime Imperial 80, 85, 95; у других поставщиков ничего не менять; декоративная — 30 моделей (Dec-1…Dec-30).
- Branch `claude/rolanpro-approved-catalog-20261128`, based on `origin/main`. Legacy workspace catalog only (`db.settings.catalog`); серверная таблица `FilmCatalog` не тронута.
- `ROLAN_PRO_APPROVED_FILMS` (56 моделей): Solar Prime Magnitronic SP 05/15/35/50/70, Grand Span GS 50/70, Prime Silver 05/15/25/35/50/60 (приватная, «также в» солнцезащитной), Chalk White, Frosted Cloud, Noir Mirror NM-05/15/25, Safety Saf-4/8/12/14/16 mil, Prime Decoration Dec-1…Dec-30, Smart Prime Imperial 80/85/95. В файле линия записана «Solar Prime Majetronic» — в каталоге оставлено написание бренда Magnitronic (как на коробке образца); ждёт подтверждения владельца.
- `applyRolanProApprovedCatalog(db)` — один раз (`db._rolanProApprovedCatalog20261128`, в нём счётчики и список убранных в архив): модели списка, которые уже были (SP, Silver 5/15/35/50/60, Safety 4/8/12 mil), сохраняют id, цену, остатки и фото — меняются только названия. Остальные плёнки Rolan PRO (включая «RolanPRO», «Rolan PRO MS/AR», «Magnitronic», «Custom», без бренда) удаляются; плёнка с рулонами на складе или стоящая в проекте/КП/заявке уходит в архив. Услуги, продававшие удалённую плёнку, получают утверждённые плёнки той же полки. Johnson, Madico, архив других брендов, силикон и «Удаление старой плёнки» не затронуты.
- `ensureMagnitronicSolarPrimeSeries` / `ensureRolanSmartCatalog` после применения списка больше не вызываются; `archiveRetiredRolanProSeeds` на каждой загрузке прячет стартовые плёнки, если их вернула вкладка со старым кодом.
- `catalogModelIsBare`: код модели из одних цифр («05», «80») показывается вместе с названием линии.
- Owner, 2026-11-28 10:17, брендбук `GUIDELINE · ROLAN PRO 2026` (PDF): «вот гайдлайн… довести нашу CRM; то, что ты сделал, — очень косой вариант». Первый экран на брендбуке — каталог плёнки на складе; остальные экраны CRM переводятся на те же токены отдельными задачами (цвета в legacy зашиты напрямую: `#2563eb` ×109, `#0f172a` ×116).
- Токены брендбука в `:root`: `--rp-charcoal #3C3C3B` (только текст), `--rp-emerald-deep #002e32`, `--rp-emerald #004d4f`, `--rp-mint #d2e3da`, `--rp-offwhite #F7F8F9`; шрифты `--rp-font-head` Unbounded (только заголовки, не меньше 18 px) и `--rp-font-body` Wix Madefor Display (Google Fonts, рядом с Inter). Классы `.rpb-*` действуют только внутри `.rpb`.
- `renderFilmCategoryModels`: вместо таблицы — тёмное изумрудное поле с названием категории и поиском, производители, затем сетка карточек по линиям (Prime Silver, Noir Mirror…); в карточке фото (или знак «три плоскости» и «Добавить фото»), модель, цена клиенту, остаток; «Фото и цена» открывает карточку плёнки, «Рулоны →» — склад модели. На телефоне две колонки, кнопки 44 px.
- `openFilmCardModal` (production-stages.js) в том же стиле: цена клиенту $/sq ft (`retailPerSqft`, меняет только владелец), «Фото плёнки», «Карточка плёнки» (фото или PDF) в `item.media` через `crmAddMediaFiles` (scope `film-<id>`); без хранилища — уменьшенная картинка в данных CRM. `filmCardButtonHtml` — та же кнопка в «Все плёнки» и на странице модели.
- Codex review P1 исправлен: `crmUploadMedia` возвращает свой `kind` (image/video) — группа `photo`/`card` теперь ставится после него, исходный тип в `fileKind`.
- Удалённые строки каталога целиком сохраняются в `db._rolanProApprovedCatalog20261128.removedItems` — автокопий базы нет, вернуть можно оттуда.
- Тесты: `rolanpro-approved-catalog.test.ts` 7/7, `warehouse-procurement.test.ts` под новый текст; полный набор — 1221 из 1263, те же 42 падения, что и на `main` (Prisma client в облачном контейнере), новых нет. Экран и окно отрисованы в headless Chrome на тестовых данных (390 и 1280 px); на живых данных в CRM не проверено, шрифты брендбука в контейнере не грузились (виден запасной Inter).
## 2026-11-28 — Окно в замере: любая услуга своего направления, не только уже выбранная в проекте (Claude)

- Owner, 2026-11-28 06:05, Zakaz #903 (Josh): в «Приватной» на объекте две плёнки на разных окнах; на первом окне выбрал Black Silver, на втором выбрать другую уже нельзя — в «Услуга / решение» одна строка.
- Branch `claude/window-service-options`, based on `origin/main`.
- `projectWindowSolutionHtml`: список — все услуги за sq ft направления из «Услуги и цены»; услуги проекта первыми, остальные с пометкой «· добавить в проект». `projectSetWindowSolution` больше не отклоняет услугу, которой ещё нет в проекте; она добавляется в проект (как и раньше при первом выборе).
- Тесты: `window-any-service.test.ts`; `service-units.test.ts` под новое правило.
## 2026-11-28 — Проекты: ◀ ▶ по дню/неделе/месяцу/году; поиск не теряет фокус (Claude)

- Owner, 2026-11-28 05:49: «стоит "День" — должна быть стрелка вперёд и назад, чтобы менять день: вчерашний, завтрашний, позавчерашний»; 05:52: «в поиск вбиваю имя — после каждой буквы меня выбрасывает».
- Branch `claude/projects-search-period`, based on `origin/main`.
- `renderOrdersPeriodToggle`: ◀ ▶ (`shiftOrdersPeriod`, `ordersPeriodShifted`) сдвигают даты на день, неделю, целый месяц или год, режим остаётся; подпись периода показывает даты, если это уже не «этот».
- Поиск проектов: `id="orders-search"`; `captureRenderPosition` возвращает фокус и курсор и полям без id — по placeholder.
- Тест: `orders-period-arrows.test.ts`.
## 2026-11-28 — Канбан проектов: равные колонки, карточки одна под другой (Claude)

- Owner, 2026-11-28 05:46–05:47: «архитектуру сделать нормальной… как у всех в мире CRM»; на скрине «Неделя» колонка «Новые» заняла пол-экрана, остальные стадии сжаты; «в разрезе дня смотрится приятно, дальше — пипец».
- Branch `claude/kanban-columns`, based on `origin/main`.
- Снято правило 2026-11-22 (`ordersKanbanCompactColumns`: занятая стадия забирает ширину, карточки внутри в несколько столбцов). Теперь компактный вид — семь равных колонок (`minmax(168px, 1fr)`, при узком экране — прокрутка вбок), карточки идут вниз, колонка прокручивается.
- Тест: `kanban-compact-board.test.ts` обновлён.
## 2026-11-28 — Быстрый калькулятор в шаблоне CRM: смарт — зоны и блоки обязательно, защитная — силикон, доп. услуги (Claude)

- Owner, 2026-11-28 05:45: «калькулятор я просил переделать в единый шаблон с CRM; по смарту нет зон и блока — это обязательно в расчёте; силикон в защитных плёнках; и доп. услуги».
- Branch `claude/quick-calc`, based on `origin/main`.
- `openQuickCalculator` (production-stages.js): модалка CRM на каталоге «Услуги и цены» — направление → плёнка → sq ft → цена (подсветка ниже минимума) → сложность; смарт: «Зон (стёкол)» и «Блоков питания» обязательны (цены услуг «Подключение зоны», «Установка Блока Питания»), «Мультизонное управление»; защитная: силикон, по умолчанию площадь плёнки; доп. услуги направления (без размеров) с количеством; итог и «Скопировать расчёт».
- `app/legacy-crm/route.ts`: пункт меню «Калькулятор» открывает этот калькулятор вместо старого (Prisma-прайс без зон и блоков). Старая страница `/legacy-crm/calculator` остаётся по прямой ссылке.
- Тест: `quick-calculator.test.ts`.

## 2026-11-26 — #578 шаг 4: экран «Склад» на новом шаблоне (Claude)

- Owner: «Да всю СРМ» (#578), по экрану за PR: Клиенты (#606) → Задачи (#609) → Склад → Сотрудники → Услуги и цены.
- Branch `claude/project-thread-6klayb`, restarted from `origin/main` `b4ea2fb` after #609 merged.
- `/crm/inventory`: модель `crmShellInventory` в `private/legacy/crm-shell-models.js` читает склад функциями рабочей CRM (`inventorySummary`, `warehouseNeedItems`, `lowStockItems`, `warehouseCatalogStockStats`, `PURCHASE_STATUS`): стоимость остатков, что закупить, закупки в работе, плёнка по направлениям, расходники, инструмент, 30 последних движений. Только чтение; приход, списание, заявки, QR и поставщики остаются на `/crm/section/inventory`.
- Видят владелец и менеджер, как и рабочий «Склад» (те же цифры, что менеджер уже видит там).
- Проверки: `engine.test.ts` +1, `npx tsc --noEmit` чисто, `npm test` 1413/1413; e2e открывает `/crm/inventory`. На живой CRM не проверено.
- 2026-11-28 (same PR): owner «В СРМ в новый интерфейс нет мобильной версии снова заезжать за экран» — `.rp-crm` grid columns `minmax(0,1fr)` + text wrap, phone card lists for projects «Список» and lead sources, «Прежний экран» buttons wrap; e2e checks every owner section, project page, working card and agent at 390/375 px with long seeded data.
- Next: «Сотрудники».

## 2026-11-27 — Агент Rolan PRO снова на всех экранах нового интерфейса /crm (Claude)

- Owner, 2026-11-27 21:37: «из CRM удалили нашего ИИ, который должен быть у всех, ты забыл про это?» — с #601 владелец и менеджеры входят в /crm, а там на перерисованных экранах (Главная, Проекты, Лиды, Календарь, Клиенты, Задачи) кнопки агента не было.
- Branch `claude/crm-ai-agent`, based on `origin/main`.
- `src/features/crm-shell/ai-agent.tsx`: кнопка-талисман справа внизу, панель с тем же агентом рабочей CRM (`/legacy-crm#/ai`); на разделах, показанных во фрейме, остаётся их собственная кнопка.
- Рабочая CRM: `#/ai` открывает агента; во фрейме /crm (`embed-frame.ts`, `data-rp-embed-ai`) видна только панель агента.
- Тест: `src/features/crm-shell/ai-agent.test.ts`.
## 2026-11-27 — Менеджер: склад — только плёнка в наличии, зарплата — только своя, без «Команды» (Claude)

- Owner, 2026-11-27 21:30–21:31: «у менеджера доступ к складу частичный — плёнка, что в наличии; за закупку отвечаю я»; «к зарплате — только к своей»; «доступ к команде тоже не нужен».
- Branch `claude/manager-film-stock`, based on `origin/main`.
- `renderManagerFilmStock`: менеджер в «Склад» видит одну таблицу — плёнка, рулоны, ширина, остаток (м и sq ft), без цен, закупок, приходов, поставщиков.
- `renderPayroll`: менеджер видит только свою строку.
- «Команда»: только владелец — в старом меню, в `crmSectionOpenAllowed` и в новом меню `/crm` (`nav.ts`, ownerOnly).
- Пока только экран: данные зарплаты и склада менеджеру по-прежнему приходят с сервера; урезать их на сервере — отдельный шаг.
- Тест: `manager-limited-access.test.ts`.
## 2026-11-27 — Ссылка клиенту в уведомлении о визите: кто приедет (фото, имя), когда, «Перенести» (Claude)

- Owner, 2026-11-27 20:26: «клиент получает уведомление, переходит по ссылке — ничего не происходит; должен увидеть карточку сотрудника, кто к нему едет, с фото — Зуфар или Ринат, и если захочет поменять время — такая возможность».
- Branch `claude/client-visit-page`, based on `origin/main`.
- Причина: ссылка в уведомлении вела на КП (`clientPortalUrl`), а до КП её нет — клиент получал «ответьте менеджеру».
- `src/features/visits/visit-token.ts`: ссылка `/visit/<id>.<подпись>` (HMAC от `AUTH_SECRET`), работает без КП и без входа.
- `app/visit/[token]` + `app/api/public/visits/[token]`: тот же `PublicVisitCard`, что на странице КП, плюс блок «Кто к вам приедет» (`visitCrewFromPayload`: замерщик на замер, бригада на монтаж; только имя, роль и фото, доступное без входа). Перенос/отмена — существующий `applyVisitChange` (запрос менеджеру).
- `notifyClientEventScheduled` берёт ссылку у `/api/v1/legacy-crm/visit-link` и ставит её в письмо и SMS.
- Тест: `src/features/visits/visit-token.test.ts`.
## 2026-11-27 — Календарь монтажника: без цен в названиях услуг, один выезд — одна карточка (Claude)

- Owner, 2026-11-27 20:41: у монтажника в календаре «Электромонтажа 300 · день 1» — «300 в день они не должны видеть»; монтаж R-261126-178 12.11 показан четыре раза (7 планов услуг на одно время и одну бригаду).
- Branch `claude/installer-calendar`, based on `origin/main` `01bce52`.
- `calendarServiceName`: для всех, кроме владельца и менеджера, из названия услуги убираются числа-цены («Электромонтжа  300» → «Электромонтжа», «Smart 95» → «Smart»; «SP-35%» не трогается).
- `calendarMergeSameVisit`: услуги одного проекта в одно время с одной бригадой — одна карточка, названия через «·».
- Тесты: `installer-calendar.test.ts`; `install-window.test.ts` под новую строку.

## 2026-11-27 — Режим наладки: все ограничения сняты на время тестов; замок исторических проектов убран (Claude)

- Owner, 2026-11-27 20:08–20:14: замерщик Алан и менеджер не могут сохранить — «Не сохранено: Завершённый исторический проект может исправлять только владелец»; «пока мы тестируем — сними все ограничения, все; потом добавим понятный блокер с запросом на редактирование».
- Branch `claude/remove-historical-lock`, based on `origin/main` `aac88c5`.
- `prepareServiceSolutions`: убраны три запрета исторических (перенесённых) проектов — «только назначенный менеджер», «менеджера меняет только владелец», «завершённый исправляет только владелец». Складская себестоимость по-прежнему считается системой.
- «Режим наладки» (`settings.testingMode`, включает и выключает только владелец: Настройки → Режим внедрения): сервер не отклоняет сохранения проверками согласований, этапов, услуг, расходов, Google Ads и лида; в браузере закрытые проекты открыты менеджеру, этапы без проверок (как режим внедрения, для всех ролей). Вход, роли и видимость денег не меняются.
- Записано на потом (Owner, 2026-11-27 20:14): замерщик сам замер не назначает — назначает менеджер или клиент через форму со свободными окнами по графику.
- Тесты: `testing-mode.test.ts`, `project-card.test.ts` под снятые запреты.

## 2026-11-27 — Отклонённая правка одного проекта больше не блокирует сохранение остальных (Claude)

- Owner, 2026-11-27, на объекте R-261127-179 (Daniel): окна не сохраняются — «Завершённый исторический проект может исправлять только владелец»; «Давай поправь код, чтобы этого больше не было. Невозможно работать так.»
- Причина (по коду, на живой CRM не проверено): CRM сохраняет всё рабочее пространство разом. Отклонённая правка закрытого переноса R-261122-165 осталась на телефоне и уходила с каждым сохранением, поэтому отказ по 165 блокировал и новый проект 179.
- Branch `claude/project-thread-npw261` (вместе с #548), merged `origin/main` `01bce52` (после #636).
- `src/features/legacy-crm/refused-project.ts` + `app/api/v1/legacy-crm/state/route.ts`: при отказе проверки сервер пробует каждый изменённый проект отдельно и называет первый отклонённый (`meta.refused_project_id/number`, номер в начале сообщения). Если причина вне проектов (справочник и т. п.), ничего не называется — отказ как раньше. 403 «нужна проверка владельца» и «защищённый исходный лид» тоже называют проект.
- `private/legacy/production-stages.js` (`cloudPersist`, `projectSetAsideRefused`, `projectShowSetAside`): названная правка откладывается (локальная копия проекта возвращается к серверной, текст правки хранится в `rolanpro_crm_set_aside`, до 20 штук), остальное сохраняется сразу. Окно «НЕ СОХРАНЕНО» называет проект, причину и показывает размеры текстом; кнопки «Скопировать» и «Сбросить». Повторный отказ по тому же проекту идёт по старому пути.
- Запрет замера в закрытом переносе для не владельца из этого PR убран после #636 (Owner: «пока тестируем — сними все ограничения»). Отказы в режиме наладки не возникают; вне его правило «называть отклонённый проект» работает как описано.
- Новый активный проект сегодня не становится историческим: такие проекты заводит только форма владельца «Выполненные проекты», а исторические флаги от не владельца сервер не принимает (уже было). Был ли 179 сам переносом — на живой CRM не проверено; новое окно назовёт настоящий проект.
- Тесты: `refused-project.test.ts` (зависшая правка по A + новый замер по B), `refused-project-client.test.ts`.

## 2026-11-26 — «Назначить монтаж» на карточке до назначения бригады; оплаченный быстрый проект не стоит на «Новый» (Claude)

- Owner, 2026-11-17: аудит CRM, «Да, в таком порядке» — сначала сохранение у менеджера (#547, слит 2026-11-26), затем кнопка монтажа (#548).
- Branch `claude/project-thread-npw261`, based on `origin/main` `ded1a31`. Closes #548.
- `private/legacy/production-stages.js`: кнопка «Назначить монтаж» в карточке проекта видна до назначения бригады, а не только после принятого КП; оплаченный проект без КП получает шаг «Оплачено → к монтажу» (`projectPaidWithoutProposalAction`) вместо «Назначить консультацию». Видят только владелец и менеджер (`orderUserCanSeeMoney`), права замерщика/монтажника не менялись.
- `src/features/legacy-crm/production-stages.ts`: `productionStages`, который пришёл не списком, снова отклоняется, даже если раньше этапов не было (замечание Codex к #547).
- Тесты: `paid-to-install.test.ts`, `production-stages.test.ts`. Проверено: `npm run typecheck`, `npm test` 1415/1415, `npm run build`.
- Next: после слияния — PR с одинаковыми названиями разделов в боковом и нижнем меню (ветка готова локально).

## 2026-11-17 — CRM больше не остаётся лежать: сторож перезапускает Next.js и проверяет здоровье (Claude, issue #541, PR pending)

- Owner: CRM падает почти каждый день, лиды получают 502. RunCloud 7–16 ноября: 9 тревог «connect() failed (111) to upstream 172.17.0.1:3000» — Next.js не слушал порт, база жива. 4 падения совпали с деплоем (сборка на живом сервере), 5 — между деплоями.
- Root causes in `deploy/watch-production.sh`: одна неудачная попытка перезапуска оставляла `child_pid=""`, и сторож больше никогда не перезапускал CRM до следующего коммита; пока шла 10–15-минутная сборка, сторож вообще не следил; проверялся только PID, зависший процесс считался живым; при падении первого старта сторож выходил, и supervisord после нескольких быстрых выходов сдавался; неудачная сборка повторялась каждые 15 с; причина смерти процесса нигде не писалась.
- Branch `claude/project-thread-xyg6pz`:
  - `supervise_next` каждые 5 с: мёртвый процесс перезапускается без ограничения попыток с паузами 5/15/30/60/120 с, перед стартом освобождается порт 3000; живой, но 3 раза подряд не ответивший процесс (раз в 15 с) перезапускается; 503 «база недоступна» Next.js не перезапускает;
  - долгие шаги сборки (`npm ci`, `prisma generate`, `next build`) идут через `run_guarded` в фоне с `nice`/`ionice`, а сторож всё это время продолжает следить за живым релизом;
  - `next start` получает `--max-old-space-size=1024` (переопределяется `ROLANPRO_NEXT_MAX_OLD_SPACE_MB`), чтобы падал и перезапускался Node, а не OOM-killer выбирал жертву;
  - в лог пишутся код выхода/сигнал, RSS зависшего процесса и память сервера; неудачный деплой повторяется через 5 минут, а не каждые 15 с; сторож больше не выходит при неудачном старте;
  - новый публичный `GET /api/health` (`SELECT 1`, 200/503, без данных), сторож проверяет по нему; `server-diagnose` показывает лог сторожа CRM по имени, OOM-строки ядра, swap и память next-server.
  - не сделано здесь: сборка в GitHub Actions вместо сервера (пункт 3 issue #541) — следующим PR.
- Verification: full unit suite **1208/1208** (new: `watch-production-supervision.test.ts` drives the real script functions — restart with backoff, restart of an unresponsive process, 503 without restart, supervision during a build; `health.test.ts`; public-path test), `tsc --noEmit` clean, `bash -n` clean, production build clean (`/api/health` is a dynamic route), `git diff --check` clean.
- Safety: на сервере ничего не менялось; изменения вступают в силу после слияния обычным деплоем (сторож перезапускает сам себя при изменении скрипта).

## 2026-11-23 — Замерщик вносит размеры в проект из «Выполненных проектов» (Claude)

- Owner, 2026-11-23 10:16, скриншот с объекта: замерщик ввёл Single hung 43×93 ×2, сохранение отклонено — «Не сохранено: Исторический проект может менять только назначенный менеджер».
- Причина: проект заведён через «Выполненные проекты» (`quickEntry`). `prepareServiceSolutions` пускал к фактам такого проекта только владельца и назначенного менеджера; `measurements` входит в `historicalProjectFacts`, а замерщик менеджером не является — его сохранение отклонялось целиком.
- Branch `claude/measurer-historical-save`, based on `origin/main` `742d3db`.
- `prepareServiceSolutions(..., fieldSave)`: полевое сохранение (`!isPrivileged` в `app/api/v1/legacy-crm/state/route.ts`) уже урезано `mergeFieldWorkspace` до своих проектов и рабочих полей (размеры, фото, заметки, отметки этапов), поэтому правило «только назначенный менеджер» к нему не применяется. Не изменено: менеджер-коллега по-прежнему получает отказ; завершённый перенос исправляет только владелец; складская себестоимость — только система.
- Тест: `project-card.test.ts` (+2 проверки). Локально: связанные тесты 30/30; полный `npm test` 1167/1204 — те же 37 падений, что и на `main` без правки (в этой среде не генерируется Prisma client); CI проверит полностью.
- Не проверено на живой CRM. Если учётная запись замерщика одновременно менеджер, сохранение идёт привилегированным путём и эта правка его не покрывает.

## 2026-11-25 — Пуш-уведомления на телефон, бесплатно (Claude)

- Owner, 2026-11-23: «Как в СРМ сделать пуш уведомления?», «Да, заводи» (#602). 2026-11-25, Codex так и не сделал: «Сразу, сразу … выкладывай».
- Branch `claude/project-thread-mw1zkw`, based on `origin/main` `742d3db`, then merged main after #615 (`bdd910d`). Closes #602.
- `src/features/push/`: `web-push.ts` (шифрование RFC 8291 + подпись VAPID на `node:crypto`, без пакетов; только адреса FCM/Apple/Mozilla/Windows), `events.ts` (кто и что получает, без сумм у монтажников/замерщиков), `dispatcher.ts` (очередь `push_deliveries`, цикл раз в 30 с из `instrumentation.ts`), `config.ts`.
- Старая CRM: PUT `legacy-crm/state` после сохранения сравнивает заказы до/после (`pushAfterLegacySave`, не ждёт и не роняет сохранение). Новая CRM: цикл смотрит `notifications` и `leads` за 15 минут.
- Миграция `20261125190000_web_push`: `push_subscriptions`, `push_deliveries`.
- UI: карточка в 🔔 старой CRM, `PushToggle` в меню `/crm`; `public/push-client.js`, `public/sw.js` (push + notificationclick).
- На сервере ключей пока нет — пуши выключены, CRM работает как раньше. Включение: `docs/WEB_PUSH.md`, нужен отдельный «да» владельца.
- Права замерщика/менеджера на заказы не трогал (блокировка в другом потоке).
- Тесты: `src/features/push/*.test.ts`, `src/features/push/public-sw-push.test.ts`.

## 2026-11-25 — CRM ставится на телефон как приложение: iPhone и Android (Claude)

- Owner, 2026-11-25 19:08 (голосом): «Мы не можем установить приложение, как приложение на телефон»; 19:09 «Сразу выкладывай» — код пишет Claude.
- Причины (по коду): на телефоне в рабочей CRM `/legacy-crm` кнопка «⬇ Установить» скрыта (`.topbar-actions > .btn-ghost` и вся панель у замерщика/монтажника); у страницы первым стоял встроенный `data:`-манифест, Chrome брал его, и установка не предлагалась; иконка iPhone была SVG (iOS кладёт вместо неё скриншот); разовое окно установки новой оболочки на `/legacy-crm` не работало вовсе (это отдельный HTML), а после «Не сейчас» больше не появлялось нигде.
- Branch `claude/project-thread-mf7lnn`, based on `origin/main` `742d3db`.
- `public/pwa-install.js` — один помощник на обе части CRM: регистрирует единственный `/sw.js`, держит запрос установки Chrome, на телефоне без установленной CRM показывает карточку «Rolan PRO на экран телефона» с шагами под телефон и браузер (Safari; Chrome на iPhone и ссылки из Telegram/WhatsApp — «Скопировать ссылку» и открыть в Safari/Chrome; Android — родной запрос Chrome или меню ⋮). «Не сейчас» скрывает на 3 дня. Не показывается клиентам (`/proposal`), внутри фреймов CRM, в установленном приложении и на компьютере.
- `/legacy-crm`: один манифест `/manifest.webmanifest`, PNG `apple-touch-icon`, `installRolanProApp` открывает те же шаги. Новая оболочка: «Установить на телефон» в меню, на экране входа — «Установить CRM на телефон».
- Манифест: `id`, иконка 512 для `any` и отдельно `maskable`. Корневой layout: статус-бар iPhone `default` (верхняя панель не уходит под часы), `apple-mobile-web-app-capable`.
- Иконки `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` были обрезаны ещё с 7 сентября (PNG не открывались — Chrome не видел нужных иконок, iPhone не брал свою); заменены целыми PNG со знаком Rolan PRO из `landing/rolan-logo.webp` на белом фоне (знак внутри безопасной зоны maskable). Тест проверяет, что файлы целые.
- `public/sw.js`: картинка, которой нет, больше не мешает воркеру установиться. Пуш-обработчики класть сюда же — второй воркер не заводить (согласовано с задачей пуш-уведомлений).
- Тесты: `src/features/legacy-crm/pwa-install.test.ts` (поведение скрипта в vm под UA iPhone/Android/Telegram/компьютер). Проверено: `npm run typecheck`, `npm test` 1378/1378, `next build`, локальный `next start` — манифест, мета-теги и скрипт отдаются.
- Next: после слияния проверить на сервере манифест/`/pwa-install.js`, затем установку на телефоне Зуфара.

- Карточка установки не мешает работе: касание в любом другом месте страницы закрывает её до следующего визита; в автоматическом браузере тестов (navigator.webdriver) она не показывается — e2e-проверка #592 на 390px упиралась в карточку.

## 2026-11-23 — Файлы CRM на диске сервера: WhatsApp-вложения и фото работают без платного хранилища (Claude)

- Owner, 2026-11-23 07:33: «по WhatsApp также не могу отправлять файлы, я писал об этом».
- Причина (проверено в его браузере): `/api/v1/files/upload-url` → 503 `storage_not_configured` — на сервере нет ключей DigitalOcean Spaces, файл не доходит до Twilio. В журнале нет ни одного исходящего WhatsApp с вложением. Новых платных сервисов владелец не хочет.
- Branch `claude/local-file-storage`, based on `origin/main`.
- `src/lib/storage/local.ts`: без Spaces файлы пишутся на диск сервера (`LOCAL_MEDIA_DIR` или `~/rolanpro-crm-media`, вне папок релизов), до 200 МБ на файл; ссылки подписаны HMAC от `AUTH_SECRET`, PUT 15 мин / GET 1 ч, ключ не выходит из папки.
- `app/api/public/files` (PUT/GET по подписи), `upload-url` и `files/view` переключаются на диск, `sendWhatsApp` отдаёт Twilio абсолютную подписанную ссылку (`TWILIO_WEBHOOK_BASE_URL`/`APP_URL`). Пульт владельца: «Файлы хранятся на диске сервера». Если ключи Spaces появятся — всё снова идёт в Spaces.
- Отдельно: ручные WhatsApp 22.11 «привет» — Twilio 63016 (вне 24-часового окна клиента нужен утверждённый шаблон).
- Тесты: `src/lib/storage/local.test.ts`; `whatsapp-files.test.ts` под новую строку.
## 2026-11-23 — Зарплата: стрелки ◀ ▶ по периодам (Claude)

- Owner, 2026-11-23 07:22: «когда выбираем период в разделе зарплаты — день, неделя, месяц — нужна стрелка вперёд и назад, чтобы перемещала неделю назад либо вперёд».
- Branch `claude/payroll-period-arrows`, based on `origin/main`.
- `renderPayroll`: ◀ / ▶ вокруг выбора периода, `state.payrollShift`; `payrollShiftedRange` сдвигает на длину периода (день, 7 дней, целый месяц, длина своего периода). Новый пункт «День». Смена периода сбрасывает сдвиг, «↺ к текущему» возвращает.
- Тест: `payroll-period-arrows.test.ts`.
## 2026-11-23 — Один «Итог проекта» в расчёте КП и в карточке; старые согласования не обнуляют сумму (Claude)

- Owner, 2026-11-23 06:49/07:07, Zakaz #908: в «Расчёт проекта перед КП» нет возможности написать сумму и откорректировать; «сумма проекта равна нулю»; непонятно, как выйти — «Сохранить черновик».
- Branch `claude/edit-total`, based on `origin/main` `bfcf23a`.
- Снято поле из #608 (`projectEstimateSetTotal` в html, «Итого по проекту» в разделе 5) — второй механизм рядом с уже существующим ручным итогом (2026-11-13, `projectSetTotal`). Теперь везде один: `projectTotalEditHtml` внизу окна расчёта (`projectEstimateSetTotal`/`ResetTotal` = `projectSetTotal`/`projectResetTotal` + обновление окна) и в «Услугах проекта» кабинета.
- `projectScopeApprovalsGateMoney`: согласования объёма (`serviceScopeApprovals`) отсекают услуги из выручки и итога только когда проект в производстве (`projectCardInProduction`). У #908 они остались с прошлого принятого КП, проект вернулся на замер — карточка показывала $2 079, расчёт $0.
- Кнопка «Сохранить черновик» в окне расчёта → «Закрыть (всё сохранено)»: окно сохраняет само.
- Тесты: `project-total-removal.test.ts` (+2, статус производства в тесте согласований); `project-total-price.test.ts` удалён вместе с дублем.

## 2026-11-22 — API-ключ CRM для бота-ассистента (Claude)

- Owner, 2026-11-22 21:34: «дай API ключ нашей CRM, если нет — сделай»; 21:55 «для бота-ассистента»; на вопрос о правах — «полный доступ», бот во внешнем сервисе.
- Branch `claude/assistant-api-key`, based on `origin/main` `5ed748a`.
- `api-keys.ts`: интеграция `assistant` (тот же механизм, что `google_ads`: ключ `rpk_…` показан один раз, в базе только SHA-256, новый ключ отключает старый).
- `getRealRequestSession`: без cookie сессии запрос с `Authorization: Bearer rpk_…` активного ключа `assistant` работает как владелец, выпустивший ключ (только активный пользователь с ролью OWNER). `middleware.ts` пропускает такой Bearer только на `/api/v1` — проверку делает сервер.
- Ключом нельзя создать, посмотреть или отключить ключи (`integration-keys` → 403).
- Настройки → Интеграции: «🤖 API-ключ для бота-ассистента» — создать / новый / отключить, когда бот обращался последний раз.
- Тест: `src/lib/auth/assistant-key.test.ts`.

## 2026-11-22 — Итого проекта вводится вручную, цена за sqft считается сама (Claude)

- Owner, 2026-11-22 21:16, Zakaz #908: «мне нужна сумма итого, где я могу редактировать сумму, и она автоматически высчитывает цену за sqft… сделай это».
- Тот же branch `claude/release-direction` (PR #608).
- «Расчёт проекта перед КП» → раздел «Параметры»: поле «Итого по проекту, $» рядом с «Цена продажи / sqft». `projectEstimateSetTotal`: услуги без плёнки остаются как есть, остаток делится на площадь окон с учётом коэффициента сложности (`projectRevenueAtFlatPrice` считает через тот же `orderRevenue`, с фильтром утверждённых направлений); у окон снимаются личные цены, ставится одна `priceOverridePerSqft` (4 знака, итог сходится до цента). Итого меньше услуг или проект без окон — отказ с объяснением.
- Тест: `project-total-price.test.ts`.

## 2026-11-22 — Отказ убрать направление называет причину (Claude)

- Owner, 2026-11-22 20:56, Zakaz #908: ✕ у «Приватная · 0» в замере отвечает «ещё используется в проекте: сначала уберите её услуги и окна», хотя окон и услуг приватной не видно; «найди это сам».
- Branch `claude/release-direction`, based on `origin/main` `6d075b7` (#605).
- `projectDirectionHolders(o, direction)`: что именно держит направление — окна по комнатам, услуга, строка сметы, «главная услуга закрытого проекта»; отказ в `managerRemoveMeasureScope` перечисляет это вместо общей фразы.
- `projectDirectionsInUse`: строка работ без своего направления больше не держит главное (раньше подставлялось `main`, и главное нельзя было убрать, пока в смете есть любая общая строка).
- Живые данные #908 прочитать не удалось: окно alert блокировало вкладку. Причина отказа на #908 будет видна из нового текста.

## 2026-11-22 — Удалённое направление уходит из замера, главное тоже (Claude)

- Owner, 2026-11-22 20:20, Zakaz #908: «удалил направление, а оно сидит в замерах», «пока не добавлю размеры — не смогу КП сделать»; 20:21 «делай» — прямое поручение без предварительного решения Codex, проверка Codex в PR, мердж владельцем.
- Branch `claude/remove-main-direction`, based on `origin/main` `856e6f2`.
- Причина (проверено на сохранённых данных #908): `serviceType: privacy_film`, `serviceTypes: [privacy_film, decorative_film]`, а услуг, окон и строк приватной нет. Главное направление нельзя было убрать ни одним путём (`o.offeringId === offeringId → return`, `stillUsed` считал `o.serviceType` занятым, у главной услуги не было «Убрать»), а `orderMeasureScopes` всегда ставит его первым.
- `projectReleaseDirection(o, direction)` (legacy HTML): направление без выбранной услуги, окна и строки работ уходит из `serviceTypes`; если оно главное — главным становится следующее используемое (`serviceType`, `serviceCategory`, `measureScope`, тег; `serviceWorkflow` — только если был заполнен). Единственное направление проекта и главное у закрытого проекта остаются.
- `projectForgetOffering(o, offeringId)`: услуга уходит из `offeringIds`/`offeringId` вместе с материалом (`offeringCatalogIds`, `orderBuilder.offeringCatalogIds`) — иначе сервер отвечал «Материал проекта должен быть привязан к выбранной услуге». Через неё идут все пути удаления: `projectCardRemovePending`, `projectDirectionRemoveLine`, `projectEditorRemove`.
- Окна, переехавшие на услугу другого направления (`projectAddOfferingLine`, `saveOfferingWindows`), освобождают прежнее направление.
- В замере у пустой вкладки услуги — «✕» (`measureScopeRemovable`, `managerRemoveMeasureScope`; владелец и менеджер): так чинятся уже сохранённые проекты, включая #908. Автоматической миграции нет: пустое главное направление у нового проекта из заявки — нормальное состояние.
- Verification: `remove-main-direction.test.ts` 6/6 (реальные функции страницы в vm); обновлены `project-card.test.ts`, `service-cashier.test.ts`, `project-shared-windows.test.ts`; legacy-crm + crm-shell 879/880 (film-variants — Prisma, падает и на main); скрипты компилируются. Логика прогнана в браузере на копии #908 без сохранения: приватная ушла, главным стала декоративная, вкладка в замере одна. Экран в браузере после деплоя не смотрел.
- Ревью Codex (#605, два P2) учтено: удалённая штучная/быстрая строка уносит услугу без оставшихся строк из `offeringIds` и освобождает направление (`projectForgetRemovedLines` в `projectCardDeleteService` и `projectEditorRemove`); штучная услуга без строки сама направление не держит; `orderBuilder.offeringId/offeringIds` чистятся, чтобы удалённая услуга не вернулась через `makeManagerWindow`. Тесты 9/9, legacy-crm + crm-shell 882/883.
- Not done: несохранённые правки #908 на iPad владельца остаются на устройстве до обновления страницы.

## 2026-11-22 — Окна общие для проекта; «Редактировать проект» = рабочая карточка; видно, что добавилось (Claude)

- Owner, 2026-11-22 19:13–19:24: «добавил услугу — в карточке не отобразилась»; «удалил приватную, внёс размеры в декоративную — расчёт просит размеры, в карточке декоративной их нет»; «тысяча сущностей»; «кнопка „Редактировать проект“ → карточка проекта, где все услуги, удаление, добавление и вход в каждую услугу для размеров; система сама вносит изменения». Прямое поручение; мердж владельцем.
- Branch `claude/shared-windows`, based on `origin/main` `450f726`.
- Окна принадлежат проекту, а не направлению: `projectAddOfferingLine` ставит плёночную услугу на свободные окна своего направления, а если их нет — на все окна без плёночной услуги (окна после удалённой приватной уходят в декоративную, `measureScope` переносится). `offeringWindowCandidates` предлагает окна своего направления + все окна без услуги; `saveOfferingWindows` переносит `measureScope`.
- После кассы услуг — уведомление внизу (`projectNotice`): «Добавлено: «X» — окон: N, $…» или «добавлена, но окон с размерами нет — внесите размеры»; услуга сразу раскрыта в карточке (`serviceCashierAnnounce`, в try/catch).
- «✏️ Редактировать проект» (`projectEditStart`) открывает рабочую карточку (минуя «Кабинет», `state.projectCabinetBypass`), а не отдельное окно. У оконной услуги вместо «Замер · N окон» — кнопка «📐 N окон · изменить размеры».
- Verification: `project-shared-windows.test.ts` 4/4; `project-editor-window.test.ts` обновлён; legacy-crm без Prisma — 858 зелёных (film-variants — Prisma, падает и на main); скрипты компилируются.
- Not done: защита от затирания из старой вкладки (сохранение устаревших данных поверх новых) — следующий шаг.
## 2026-11-22 — WhatsApp: фото и PDF в обе стороны прямо в CRM (Claude)

- Owner, 2026-11-22 19:31: «как сделать, чтобы можно было по WhatsApp в CRM обмениваться файлами». Прямое поручение; мердж владельцем.
- Branch `claude/whatsapp-files`, based on `origin/main` `450f726`.
- Входящие: `recordIncomingSms` сохраняет `MediaUrl0..9` (только `https://api.twilio.com/…`) в `raw_payload.media`; staff-only прокси `GET /api/v1/integrations/twilio/media?sid=&i=` забирает файл у Twilio серверными ключами. `listSmsMessages` отдаёт `media: [{contentType,url}]` без ссылок Twilio.
- Исходящие: `sendWhatsApp({ media: [{key,contentType}] })` — ключи хранилища (Spaces, `/api/v1/files/upload-url`, scope `whatsapp`), Twilio получает подписанные GET-ссылки на 1 ч; текст может быть пустым, если есть файл. API `/integrations/twilio/messages` принимает `media`.
- Legacy: фото показываются в переписке («Диалог с клиентом», лента WhatsApp, «Входящие»), PDF/видео — ссылкой; кнопка «📎 Файл» в обоих окнах WhatsApp (текст из поля — подпись). Бот на «[фото/файл]» благодарит и передаёт замерщику.
- Verification: `whatsapp-files.test.ts` (импорт service требует Prisma — CI), `whatsapp-bot.test.ts`, `legacy-sms-ui.test.ts` зелёные; скрипты компилируются.
- Not done: пуш-уведомления на телефон о новом WhatsApp (сейчас — колокольчик и 💬 в CRM).

## 2026-11-22 — Карточка проекта: слева клиент, справа услуги одной строкой с «Изменить» и 🗑 (Claude)

- Owner, 2026-11-22 12:57–12:58: «слева карточка клиента — почта, телефон, имя и адрес проекта; справа услуги и вся логика; выбираем услугу и проваливаемся в неё для редактирования»; «не могу удалить ту или иную услугу, редактировать — непонятно как»; «делай давай». Прямое поручение; проверка Codex — в PR, мердж владельцем.
- Branch `claude/project-two-column`, based on `claude/project-thread-6klayb` (#591, свёрнутые услуги) — чтобы не столкнуться; сливать после #591 или вместо него.
- Слева (`renderProjectCommandHeader`): под адресом `projectCommandContactsHtml` — 📞 телефон (tel:), 💬 WhatsApp (`openClientConversation(...,'whatsapp')`), ✉️ почта (mailto:), «Изменить» (`openClientContactProfile`).
- Справа (`renderProjectCardServices`): свёрнутая услуга — одна строка: название · объём · исполнитель · дата, цена, «✏️ Изменить ›» и 🗑. Материал и плитки фактов — только у открытой услуги; кнопка открытой — «← Все услуги». 🗑 = `projectCardRemoveLine` → `projectEditorRemove` (те же права и подтверждение, что в окне «Редактировать проект»; выполненную услугу удаляет только владелец). Владелец редактирует закрытый проект прямо в карточке. `projectEditorSaved` переоткрывает окно редактора, только если правка пришла из него.
- Owner, 14:25: «в „Редактировать проект“ нажал на услугу — должна открыться сама услуга; маленькую кнопку „в замере“ не найти». В окне редактора название услуги — кнопка «✏️ Изменить ›» (`projectEditorOpenService`): окно закрывается, открывается рабочая карточка (обходит «Кабинет» для этого проекта, `state.projectCabinetBypass`), услуга раскрыта и прокручена в центр. У оконных услуг — заметная кнопка «📐 Окна и размеры» вместо мелкой ссылки.
- Verification: новый `project-card-client-column.test.ts` 3/3, `project-editor-window.test.ts` (+ тест 🗑 без окна), `project-layout-577.test.ts` обновлён; все тесты legacy-crm без Prisma зелёные (film-variants падает и на main — нужен Prisma); скрипты компилируются. Визуально в браузере не смотрел — e2e высоты карточки в CI.
- Next action: ревью/мердж; владелец смотрит карточку на 1920 после жёсткого обновления (Cmd+Shift+R).

## 2026-11-22 — Окно «Редактировать проект» и ускорение карточки (Claude)

- Owner, 2026-11-22 09:42: «давай» — замерить и убрать тормоза; 09:45: «„Редактировать проект“ должен открываться в новом окне в нормальном виде, где в составе я могу добавлять, удалять и изменять услуги». Прямое поручение; проверка Codex — в PR, мердж владельцем.
- Branch `claude/crm-speed`, based on `origin/main` `131efa7`. Файлы: `rolanpro-crm-cloud.html`, `project-cabinet.js`, тесты.
- Замер на рабочей CRM (Mac владельца, 60 проектов, база 1,7 МБ): все разделы перерисовываются за 1–23 мс, кроме карточки проекта — 75–90 мс. Профиль: `calcFilmPlan` вызывался 7 раз за кадр (сумма, ПСС, маржа…) = 82 мс. Теперь план плёнки считается один раз на проект за кадр (`__filmPlanRenderCache`, WeakMap только внутри `renderNow`, вне кадра — всегда свежий расчёт). Загрузка страницы ~5,3 с (HTML 3,3 МБ, `state` 470 КБ) — отдельная задача.
- «✏️ Редактировать проект» (над рабочей карточкой у владельца и менеджера, и в кабинете) открывает окно: клиент (переход в карточку клиента), состав — у каждой услуги количество (для штучных и быстрых строк), сумма клиенту, «✕ удалить»; «+ Добавить услугу» — касса (`openServiceCashier(oid,'editor')`, возврат в окно). Владелец может править и закрытый проект (предупреждение: пересчитаются долг, зарплата, списание); менеджер — только открытый или с разрешением владельца, выполненную услугу не удаляет, цена — в коридоре мин–макс (ревью Codex). Услуга по площади после выбора окон возвращает в окно. Площадь окон меняется в замере (ссылка из окна).
- Verification: `project-editor-window.test.ts` 3/3, `render-film-plan-cache.test.ts` 2/2, обновлены `direction-windows`, `project-cabinet`; все тесты legacy-crm/crm-shell без Prisma зелёные; полный прогон — CI. Окно в браузере не смотрел.
- Next action: ревью Codex, мердж владельцем, замер карточки после выкладки.
## 2026-11-22 — Ответ новому WhatsApp-клиенту прямо из «Входящих» (Claude)

- Owner, 2026-11-22 11:13–11:19: хочет вести 424 с телефона; приложение WhatsApp Business на API-номере невозможно (coexistence только для номеров из приложения, Twilio его не предлагает) → «делай как правильно»: CRM на телефоне как приложение. Прямое поручение; проверка Codex — в PR, мердж владельцем.
- Branch `claude/whatsapp-inbox-reply`, based on `origin/main` after #596.
- «Входящие»: менеджеры видят WhatsApp без проекта (новые лиды из рекламы), кнопка «💬 Открыть переписку и ответить» открывает ленту по номеру (клиент / 🤖 бот / менеджер) с полем ответа через `sendWhatsAppViaTwilio`; лента обновляется при синхронизации (15 с). Уведомление о новом WhatsApp без проекта получают все активные менеджеры. `listSmsMessages` отдаёт `kind` (бот помечен `whatsapp_bot`).
- Enter отправляет сообщение в «Диалоге с клиентом» и в ленте WhatsApp, Shift+Enter — новая строка (Owner, 12:59: «с Enter не отправляет»).
- Verification: `whatsapp-bot.test.ts` 8/8, `legacy-sms-ui.test.ts`; inline-скрипты legacy компилируются.
- Next action: ревью/мердж; затем настоящие пуш-уведомления на телефон (Web Push: VAPID-ключи, подписка, обработчик в `sw.js`).

## 2026-11-22 — WhatsApp-бот: номер (424) 325-0512 в Twilio, лиды и авто-ответ в CRM (Claude)

- Owner, 2026-11-22 10:05–10:49: «заявка из рекламы приходит — нужно бота подключить к WhatsApp и WhatsApp интегрировать в CRM», номер — (424) 325-0512, «начинай». Прямое поручение; проверка Codex — в PR, мердж владельцем.
- Сделано вне репозитория (владелец смотрел): номер +1 424 325-0512 зарегистрирован WhatsApp-отправителем в Twilio (Direct Customer), статус Online; WABA в портфолио Rolan Pro Business Portfolio (1641640146557596), Messaging Account 1888337325631526, sender `XE801a65be338508797c178c5adcb5344e`. Вебхуки отправителя: входящие → `/api/webhooks/twilio/inbound` (POST), статусы → `/api/webhooks/twilio/status`. Отображаемое имя пока «Rolan Pro Business Portfolio» — сменить на «Rolan PRO» в WhatsApp Manager.
- Branch `claude/whatsapp-bot`, based on `origin/main` `131efa7`.
- Входящий WhatsApp (`handleInboundWhatsApp`, `src/features/sales/whatsapp-bot.ts`): лид по телефону находится или создаётся (`source = whatsapp`, имя из профиля WhatsApp, NEW_LEAD, менеджер по умолчанию, `onLeadCreated`), менеджеру — уведомление «💬 WhatsApp: …» на каждое сообщение. Бот отвечает через Anthropic тем же знанием, что Messenger (вынесено в `integrations/facebook-messenger-worker/src/knowledge.ts`, Worker импортирует его без изменения поведения) плюс правила канала: телефон не спрашивать, время не подтверждать, `handoff` → уведомление «Подключитесь к WhatsApp» с собранными фактами. Бот молчит 12 ч после ответа живого человека; несколько сообщений подряд — один ответ после последнего (2,5 с); повтор MessageSid игнорируется. Выключатель `WHATSAPP_BOT_ENABLED=false`. Twilio получает 200 сразу (обработка не блокирует вебхук).
- `sendWhatsApp` принимает `rawPayload` (бот пишет `kind: whatsapp_bot`). Legacy: источник лида «🟢 WhatsApp» в «Новых лидах». Deploy: шаг «Sync WhatsApp sender number» пишет `TWILIO_WHATSAPP_FROM=+14243250512` в env сервера (не секрет).
- Verification: `whatsapp-bot.test.ts` 6/6, `facebook-messenger-worker.test.ts` (читает index.ts + knowledge.ts), `facebook-messenger.test.ts`, `legacy-sms-ui.test.ts` — 39/39; Worker собирается esbuild. Полный typecheck/тесты с Prisma — CI (движок Prisma недоступен локально).
- Not done: ответ менеджера из «Входящих» на WhatsApp нового лида без проекта (сейчас только читать; после конвертации лида в проект — «Диалог с клиентом»); реклама → WhatsApp; Worker Messenger с исправлением #488 всё ещё не выложен (wrangler на Mac владельца разлогинен).
- Next action: CI + ревью Codex → мердж владельцем → автодеплой; тест: написать на +1 424 325-0512.

## 2026-11-22 — Оплата при переносе на счёт, без колец поверх карточки, неделя на одном экране (Claude)

- Owner, 2026-11-22 09:06–09:09: «новый дизайн поверх старого — зачем?» → «давай» (шаг 1: убрать наложение); «вносим проекты задним числом — нужно подтверждение оплаты, чтобы попадало в баланс на счёт и правильно считалась прибыль»; «CRM не должна тормозить»; «в рамках недели не вижу все заказы — уходят за горизонт». Прямое поручение; проверка Codex — в PR, мердж владельцем.
- Branch `claude/historical-payments`, based on `origin/main` `9ba4c9f`. Файлы: `rolanpro-crm-cloud.html`, `production-stages.js`, `project-cabinet.js`, тесты.
- Быстрый ввод: поля «Куда пришли деньги» (счета из «Учёта», без «Не распределено») и «Деньги получены — подтверждаю». Закрыть проект с оплатой > 0 без подтверждения и счёта нельзя (подсказка: «Оплачено» 0 — закроется с долгом). Платёж хранит `accountId`, `confirmed`, `confirmedBy/At`; счёт запоминается для следующего ввода. Прямые расходы переноса становятся оплаченными (`actual`, `paidAt`, `accountId`) только при закрытии проекта — черновик остаётся планом; перенесённая «Оплата из старой CRM» тоже получает выбранный счёт (ревью Codex). Окно «Закрыть выполненный проект» у черновика и обычное «Отметить оплату» тоже спрашивают счёт.
- Учёт: платёж со счётом попадает доходом на этот счёт (`sys_order_payment_<id>`), остаток оплаты без счёта — как раньше в «Не распределено»; оплаченный расход со счётом — расходом этого счёта. Старые проекты без счёта не меняются.
- Карточка проекта владельца: над рабочей карточкой больше нет второго набора колец и тура — одна ссылка «Обзор проекта · кольца и тур» (ничего не считается при открытии карточки — быстрее).
- Доска, компактный вид: стадия с проектами забирает ширину пустых стадий (`ordersKanbanCompactColumns`), её карточки раскладываются в несколько колонок внутри (`repeat(auto-fill, minmax(180px, 1fr))`); статусный чип в компактной карточке скрыт (стадия = колонка), предупреждение о сроке монтажа осталось в строке денег (ревью Codex). 13 проектов недели на 1920 px — в два ряда.
- Verification: `historical-payment-account.test.ts` 4/4, `kanban-compact-board.test.ts` 5/5, обновлены `project-cabinet`, `accounting`, `quick-entry-panel`, `project-card`; все тесты legacy-crm/crm-shell/projects без Prisma зелёные; полный прогон — CI. Визуально в браузере не смотрел.
- Next action: ревью Codex, мердж владельцем; затем перенос правки в новую карточку по блокам (клиент, адрес, услуги → замер → КП → оплата).

## 2026-11-22 — Доска «Проекты» на один экран и «Редактировать проект» с запросом менеджера (Claude)

- Owner, 2026-11-22 07:44: «карточки растянуты, не вижу всех — в одном окне все карточки, сверху фильтр день/неделя/месяц и режим на весь экран»; 07:46–07:49: «в понятной карточке нужна кнопка „Редактировать“, а у менеджера — запрос на редактирование, без меня он не может редактировать». Прямое поручение владельца; проверка Codex — в PR, мердж владельцем.
- Branch `claude/projects-board-compact`, based on `origin/main` `b8d2e80`. Меняются `rolanpro-crm-cloud.html` (доска проектов, CSS, проверка прав в карточке) и `project-cabinet.js`; данных и миграций нет.
- Доска: по умолчанию «Компактно» — у карточки номер, клиент, статус, одна строка «сумма · sqft · долг» и кнопки «Этап / открыть / дальше»; все 7 стадий в одну строку. «Подробно» возвращает прежние карточки; выбор запоминается на устройстве (`rp.ordersKanbanDensity`). Над доской липкая панель: период (день/неделя/месяц/год/все), вид карточек, «Весь экран» (настоящий полноэкранный режим браузера, Esc закрывает). Большие плитки KPI в режиме канбана убраны — долг добавлен в строку итогов; блок фильтров в канбане свёрнут.
- Карточка: в «Кабинете проекта» кнопка «✏️ Редактировать проект» открывает рабочую карточку (вместо «Обычная карточка»). Менеджер на закрытом проекте (акт, оплата, готово, отзыв) видит карточку только для чтения и кнопку «Запросить редактирование» (причина, уведомление владельцу). Владелец над карточкой видит запрос: «Разрешить на 24 ч» / «Отклонить»; менеджеру приходит уведомление. Запросы и доступ лежат в проекте (`editRequests`, `editAccess`), записи в истории.
- Замок: карточка без кнопок правки (canManage) и проверка `projectEditBlocked` в каждом действии, которое меняет проект (этап, оплата, аванс, замер, расчёт, касса, команда, даты, производство, фото, объект, счёт, доска). Сервер правки менеджера по закрытому проекту пока не отклоняет. Отмена окна причины запрос не отправляет (ревью Codex).
- Verification: `kanban-compact-board.test.ts` 4/4, `project-edit-request.test.ts` 4/4, `kanban-drag.test.ts` 7/7, все тесты `legacy-crm` и `crm-shell` без Prisma зелёные. Полный `npm test`/typecheck локально не прошли из-за недоступного движка Prisma — проверит CI. Визуально в браузере не просмотрено.
- Next action: ревью Codex, мердж владельцем, владелец смотрит доску на своём мониторе.

## 2026-11-21 — #577 follow-up: свёрнутые услуги, карточка на один экран 1920 (Claude)

- PR 590 (#577) слит владельцем («Да, сливай PR 590», 09:50 UTC) → main `b8d2e80`.
- Продолжение по просьбе: если в проекте две и больше услуги, строки услуг в «Составе проекта» по умолчанию свёрнуты; «Настроить ›» открывает одну, повторное нажатие («Свернуть ‹») закрывает. Проект с одной услугой открывает её сразу, как раньше. Во время монтажа у свёрнутой строки остаётся «Ход работ» (Начать / Выполнено).
- Меняется только вид: `projectCardSelectLine`, новая `projectCardExpandedLine` (HTML), `renderProjectCardServices` (production-stages.js), CSS `.project-service-progress-inline`. «Выбрана услуга» в боковой панели по-прежнему берёт `projectCardChosenLine`.
- e2e: карточка с двумя услугами на 1920 должна помещаться в 1080 по высоте.
- Next: Codex review, владелец мерджит.

## 2026-11-21 — #577: окно «Новый проект» и карточка проекта на один экран (Claude)

- Owner, 2026-11-21 08:08: «Да, пиши сам» — #577 пишет Claude, проверяет Codex, мерджит владелец.
- Branch `claude/project-thread-6klayb`, based on `origin/main` `7cc8ed9`. Меняется только вид: `rolanpro-crm-cloud.html` (разметка окна и CSS), `production-stages.js` (блок направлений в карточке, «Следующий шаг», подписи переноса), `mobile-workspace.ts`. Логика создания, номер, поиск клиента, сохранение, уведомления и списание плёнки не менялись; данных и миграций нет.
- «Новый проект»: от 1280 px окно `min(1440px, 96vw)` в две колонки — слева «Клиент и контакт» и «Объект», справа «Услуги проекта» и ответственный (до выбора объекта справа подсказка). На телефоне одна колонка. Тип объекта — компактный переключатель, «+ Услуга» — маленькая кнопка.
- Карточка: пять больших плиток направлений заменены одной маленькой кнопкой «+ Направление / услуга» (выбор направления → окно направления). Если проект создан из заявки, первым стоит направление заявки с пометкой «из заявки · источник». Большой полосы «Следующий шаг: Добавить услуги проекта» нет; остальные шаги — одна строка до 44 px. От 1600 px карточка в две колонки: слева шапка, суммы, компактные этапы, следующий шаг, документы; справа «Состав проекта».
- Перенос выполненного проекта: «Кол-во, шт.» для услуги с фиксированной суммой, «Материал не нужен, только работа».
- Телефон: `body { overflow-x: clip }`, поля не шире своей ячейки, дети сеток могут сжиматься.
- Проверка в браузере: `e2e/project-intake-layout.browser.ts` в CI открывает настоящую CRM на 1920, 1440, 390 и 375 px, проверяет две колонки, отсутствие сдвига вбок (окно, карточка, лиды, календарь, замер) и сохраняет скриншоты.
- Конфликт возможен с открытыми PR #550, #539, #544 (тоже карточка проекта).
- Next action: ревью Codex, мердж владельцем.

## 2026-11-21 — #587: перенос выполненного проекта в одно окно (Claude)

- Owner, 2026-11-21 07:05: «Что это снова за хуйня» (проект Christus R-261030-141 не сохранился); 07:11: «Да, пиши сам» — исправление пишет Claude, проверяет Codex, мерджит владелец. Codex Builder дважды не смог применить правку.
- Branch `claude/project-thread-6klayb`, based on `origin/main` `616b7ec`. Только `private/legacy/production-stages.js` и тесты; сервер не менялся.
- Закрытие владельцем: сначала подтверждённо сохраняется черновик (`cloudPersistConfirmed`), потом отдельным сохранением проект закрывается. Если сервер не принял закрытие — возвращается сохранённая версия, проект остаётся черновиком в «Не завершён перенос». Повторный клик во время сохранения игнорируется.
- Новый клиент: под именем всегда видна кнопка «+ Создать нового клиента «имя»». Если похожих клиентов нет, карточка создаётся без лишнего клика; если есть — CRM останавливает и просит выбрать.
- «удалить» у черновика открывает архив проекта (функции `quickEntryRemove` раньше не было).
- Пустое количество у услуги без площади (электрика) считается 1; поле подписано «Кол-во, …». Услуга, которая не попала в сумму, называется в итоге с причиной.
- Итог: «Налог (резерв)», «Прибыль проекта», отдельно «Доля постоянных расходов месяца» с основанием; пока в месяце меньше трёх проектов, эта цифра бледная и помечена как неточная.
- Даты проекта можно менять: начало и конец сдвигают даты соответствующих услуг.
- Verification: `historical-entry-587.test.ts` 7/7, весь `npm test` и `npm run typecheck` зелёные.
- Не проверено до выкладки: закрытие на production (требует настоящего сохранения на сервере).
- Next action: ревью Codex, мердж владельцем, затем владелец повторно вносит Christus.

## 2026-11-19 — Facebook qualification and website click matching

- Branch `codex/lead-qualification-matching`. A new explicit qualification or first sent proposal records one Facebook qualification per lead. Both lead screens explain skipped deliveries. Genuine, consented website clicks can match subsequent stage events.
- CRM PR #572. Code head `760a554` passed 1,260 unit tests, typecheck, production build, clean migration, schema drift check and 25 disposable PostgreSQL end-to-end tests. Both lead screens showed the consent reason at 390 and 1440 px. Independent Claude re-review found no release blocker.
- Production website MR !1 in `rolanpro/rolan-pro-production` is merged. The live signed sender matched the file on main at `45a1e64`. Rollback is on the production host at `/home/runcloud/rolanpro-site-crm-click.hZZwgrmU/rollback.sh`.
- CRM releases from main after both CI jobs pass. Verify the active release, the existing Messenger skip reason and the live CAPI queue. A new Meta qualification or click match requires genuine traffic.

## 2026-11-18 — `/crm/calendar`: «Календарь» в новом шаблоне (Claude)

- Owner, 2026-11-18 01:21: «Давай» — на «следующий по плану — календарь». Прямое поручение владельца; проверка Codex — в PR.
- Branch `claude/crm-calendar-screen-20261118`, based on `origin/main` `c471500`.
- События считает рабочий календарь: новая модель `calendar` (`crm-shell-models.js` → `calItemsInRange`, `calendarEventsForOrder`, `calendarEventPeople`, адрес через `orderAddress`), `GET /api/v1/crm-ui/calendar?from=&to=` (диапазон не больше 62 дней, дни — по часовому поясу устройства). Записи на консультацию из лидов сервер берёт из существующего `GET /api/v1/consultations` и передаёт в расчёт (`canonicalConsultations`), как это делает рабочая CRM.
- `/crm/calendar` (`app/crm/calendar/page.tsx`, дни — `calendar.ts`): «Неделя» (на компьютере семь колонок, на телефоне полоса дней и список выбранного дня) и «Месяц» (сетка с событиями, список выбранного дня); фильтр по типу события; событие ведёт на страницу проекта.
- Экран только показывает. Назначение и перенос консультаций, замеров и монтажей, карта, фильтр по сотруднику и статистика по районам — на прежнем экране (кнопка «Прежний экран», `/crm/section/calendar`).
- Пункт меню и кнопка нижней панели «Календарь» ведут на `/crm/calendar`. Legacy HTML не менялся.
- `use-crm-data.ts`: адрес запроса может уже содержать параметры.
- Verification: `calendar.test.ts` 3/3, `engine.test.ts` 9/9 (время события в поясе устройства, консультация из лида, обрезка длинного диапазона); экран просмотрен в локальном `next dev` на демо-данных (1440 и 390 px, неделя и месяц).
- Не проверено до выкладки: на реальных данных production.
- Next action: клиенты и задачи в новом шаблоне; назначение событий прямо из нового календаря.

## 2026-11-18 — `/crm/leads`: «Новые лиды» в новом шаблоне (Claude)

- Owner, 2026-11-18 00:17: «Давай» — на «перерисовываю разделы по одному, начну с "Новых лидов"». Прямое поручение владельца; проверка Codex — в PR.
- Branch `claude/crm-leads-screen-20261118`, based on `origin/main` `b9f8f82`.
- `/crm/leads` (`app/crm/leads/page.tsx`): те же записи, что на рабочем экране — `GET /api/v1/leads`; раскладка как в `canonicalMessengerLeadRows` (`src/features/crm-shell/leads.ts`). Фильтр-чипы «Активные / этапы / Закрытые», поиск, звонок и почта, история этапов.
- Смена этапа — тем же `PATCH /api/v1/leads/<id>` с `expected_status_codes` и причиной для отказа/потери/спама; правила сервера не менялись.
- «Создать проект» не переписан: в боковой панели открывается рабочая CRM и вызывается её `convertLead(id)` (подбор клиента, номер проекта, резерв лида, подтверждённое сохранение); панель перед закрытием ждёт сохранения.
- «Открыть проект» / «Проект в архиве» — по новой модели `leadLinks` (`crm-shell-models.js`, `/api/v1/crm-ui/lead-links`): какие лиды уже имеют проект.
- Пункт меню «Новые лиды» ведёт на `/crm/leads`; прежний экран остаётся по кнопке «Прежний экран» (`/crm/section/leads`). На новом экране нет: недавних звонков CallRail, статуса Meta CAPI, статусов отправки в Facebook/Google, уточнений клиента с сайта, записи на консультацию и лидов внешнего сервера заявок — это по-прежнему на прежнем экране.
- По замечаниям Codex: (1) рабочая CRM теперь всегда запущена в скрытом фрейме каркаса на любом экране `/crm` (стартует через 2,5 с после открытия), чтобы её фоновые обязанности — автосоздание проектов из рекламных лидов, доведение закрытых проектов, живое обновление — работали и тогда, когда открыты только новые экраны; (2) `/crm/leads` сам обновляет список раз в 10 секунд, пока вкладка видна (`useCrmData({ pollMs })`).
- Legacy HTML не менялся.
- Verification: `leads.test.ts` 3/3, `engine.test.ts` 8/8; экран просмотрен в локальном `next dev` на примерных лидах (1440 и 390 px).
- Не проверено до выкладки: «Создать проект» из панели на production (создаёт настоящий проект — проверяет владелец на реальном лиде).
- Next action: календарь и клиенты в новом шаблоне.

## 2026-11-18 — `/crm`: все разделы и рабочая карточка открываются внутри нового каркаса (Claude)

- Owner, 2026-11-17 23:36: «Ок давай» — на план «действия проекта в новом шаблоне, затем остальные разделы». Прямое поручение владельца; проверка Codex — в PR.
- Branch `claude/crm-project-actions-20261118`, based on `origin/main` `80c5667`.
- Решение: действия не переписываются. Серверный расчёт (`engine.ts`) годится для чтения, но не для действий: `changeStatus` и закрытие услуг в рабочей CRM шлют уведомления и списывают плёнку из браузера. Поэтому рабочая CRM показывается внутри нового каркаса, а её собственная логика остаётся единственной.
- `src/features/legacy-crm/embed-frame.ts` (вставляется в `/legacy-crm` перед слоем интерфейса): если страница открыта во фрейме внутри `/crm`, ставит `<html data-rp-embed="1">` и прячет своё меню, телефонную панель, шапку телефона, кнопку меню, плашку пользователя, «Сменить» и «Проверка ролей». Открытая напрямую рабочая CRM не меняется.
- `/crm/section/<key>` — любой раздел меню открывается внутри нового каркаса (`WorkingSection`); внешних переходов в меню и нижней панели больше нет. Права прежние: `crmSectionSrc` (денежные разделы и настройки — только владелец) плюс проверка `crmSectionOpenAllowed` в самой CRM.
- Страница проекта: «Рабочая карточка», «Сделать сейчас» и «Добавить фото» открывают рабочую карточку в боковой панели поверх страницы; после закрытия панели данные страницы перечитываются.
- По замечанию Codex (правка могла потеряться, если закрыть фрейм раньше отложенного на 700 мс сохранения): разделы живут в одном постоянном фрейме каркаса (`WorkingSections` — показывается/скрывается, между разделами меняется только адрес после `#`); панель карточки перед закрытием вызывает `cloudPersistConfirmed()` рабочей CRM и ждёт подтверждения сервера.
- Legacy HTML не менялся.
- Verification: `embed-frame.test.ts` 2/2, `engine.test.ts` 7/7, `visual-architecture`/`interface-layer` без изменений; режим «внутри каркаса» просмотрен в локально поднятой legacy-странице на демо-данных (1180 и 390 px).
- Не проверено до выкладки: вложенная страница в самом production (`X-Frame-Options: SAMEORIGIN` это разрешает).
- Next action: перерисовывать разделы в новом шаблоне по одному (лиды, календарь, клиенты); действия проекта — по мере переноса логики на сервер.

## 2026-11-18 — Сборка на сервере: проверка типов только в CI (Claude)

- Причина: релиз `4415a28` (PR #567, новый интерфейс `/crm` + основа shadcn/ui) не собрался на production-сервере: `next build` на шаге «Linting and checking validity of types» упал с `JavaScript heap out of memory` при лимите 1 ГБ из `deploy/watch-production.sh`; сервер повторял сборку по кругу (нагрузка ~5). Активным оставался прежний релиз `7b93fb5` — CRM работала, новый интерфейс не появился.
- Branch `claude/server-build-memory-20261118`, based on `origin/main` `4415a28`. `next.config.ts`: `typescript.ignoreBuildErrors: true` — `next build` только компилирует; типы по-прежнему проверяет CI отдельным шагом `npm run typecheck` перед любым деплоем. Лимит памяти сборки на сервере не менялся.
- Verification: CI PR; после merge — read-only `server-diagnose` (активный релиз, локальный ответ приложения).
- Next action: если сборка снова не уложится в 1 ГБ — решать на уровне сервера (сборка вне production-машины), не поднимая лимит вслепую.

## 2026-11-17 (ночь) — Новый интерфейс `/crm`: один шаблон админки, цифры из расчётов рабочей CRM (Claude)

- Owner, 2026-11-17 21:40: «сделал дизайн — интерфейс остался неизменным… все экраны между собой разные, каждый открывается по-своему, нет единого архитектурного решения… возьми единый шаблон, реализуй… мне нравится дашборд и логика ведения проекта». План (каркас → главная → воронка → проект → остальные разделы по одному, старая CRM работает, ничего не удаляется) владелец подтвердил: «да». Прямое поручение владельца; проверка Codex — в PR.
- Branch `claude/crm-unified-shell-20261117`, based on `origin/main` `7b93fb5`; включает основу shadcn/ui из открытого PR #555 (merge ветки `claude/field-measure-screen-20261117`).
- Новый адрес `/crm` (владелец и менеджер): общий каркас `src/features/crm-shell/shell.tsx` — меню слева на компьютере; на телефоне верхняя панель, нижняя панель из четырёх кнопок и выезжающее меню. Экраны: «Главная» (`/crm`), «Проекты» — воронка (`/crm/projects`, на телефоне этапы чипами, по одному этапу на экран), проект (`/crm/projects/<id>`: кольца, девять этапов, следующий шаг, услуги, тур по фото). Стили только под `.rp-crm` (`app/crm/crm.css`).
- Второй копии расчётов нет. `src/features/crm-shell/engine.ts` загружает на сервере тот же скрипт рабочей CRM (legacy HTML + production-stages + project-cabinet + owner-board) в `node:vm` без браузера, отдаёт ему рабочее пространство, которое этому сотруднику вернул `GET /api/v1/legacy-crm/state` (те же роли и скрытие), и вызывает `private/legacy/crm-shell-models.js`: `ownerBoardModel`, `ORDER_KANBAN_FUNNEL`, `orderKanbanRevenue`, `orderPrimaryNextAction`, `renderOrderCleanProgress`, `projectCabinetModel`. Из расчёта ничего не сохраняется (`save` заглушён, сеть не отвечает). Часовой пояс устройства передаётся в запросе и действует только на время синхронного расчёта.
- API только чтение: `/api/v1/crm-ui/overview`, `/projects`, `/projects/<id>`; правило RBAC для `/api/v1/crm-ui` — OWNER, MANAGER. Без карточки сотрудника офисной роли — 409 `no_card`.
- Экраны `/crm` пока только показывают. Все действия проекта (услуги, замер, КП, монтаж, оплата, фото и точки тура) — в рабочей карточке, кнопки ведут в `/legacy-crm#/order/<id>`. Перетаскивания карточек в воронке нет.
- Остальные разделы в новом меню открываются в рабочей CRM. Для этого в legacy HTML добавлен адрес `#/section/<ключ>` (`parseHash` + `crmSectionOpenAllowed`: только владелец и менеджер, «Ставки и расходы», «Ожидают оплаты», «Деньги», «Настройки» — только владелец). Других правок legacy HTML нет.
- В рабочей CRM у владельца и менеджера под «Выйти» появилась ссылка «Новый интерфейс» (`interface-layer.ts`). Рабочая CRM остаётся входом по умолчанию.
- Добавлены `src/components/ui/sheet.tsx` (написан вручную в форме shadcn: реестр из песочницы недоступен) и `public/landing/rolanpro-logo-dark.png`.
- По замечаниям Codex в PR #567: адрес проекта берётся через `orderAddress(o, client)` (у клиента может быть несколько адресов); в списки «что сделать» и «монтажи» попадают только проекты, стоящие в этапах воронки до «Закрыто». Число «в работе» на кольцах — как у «Пульта владельца» (`ownerBoardModel`), не менялось.
- Verification: `engine.test.ts` 7/7 (числа, колонки, девять этапов, отказ без карточки, неизменность данных и часового пояса, соответствие меню списку разрешённых разделов); `interface-layer.test.ts` 4/4; экраны просмотрены глазами в локальном `next dev` на демо-данных, посчитанных этим же движком (1440 и 390 px).
- Не проверено: на реальных данных production; время расчёта на реальном объёме рабочего пространства; полный `tsc` и `next build` локально (в песочнице не генерируется Prisma Client) — их проверяет CI.
- Next action: владелец открывает `/crm` и смотрит главную, воронку и проект; дальше — действия проекта в новом шаблоне и перенос разделов по одному (лиды, календарь, клиенты).

## 2026-11-17 (ночь) — Кабинет проекта работает по логике рабочей карточки (Claude)

- Owner, 2026-11-17 21:02: «логику проекта сделай». В кабинете этапы считались отдельно (шесть этапов моего вывода) и расходились с карточкой: карточка показывала «Монтаж — сейчас», кабинет — «Аванс — ждём». Прямое поручение владельца; проверка Codex — после, в PR.
- Branch `claude/cabinet-project-logic-20261117`, based on `origin/main` `0628b29`.
- `private/legacy/project-cabinet.js`: собственный расчёт этапов удалён. Кабинет показывает линию этапов рабочей карточки — вывод `renderOrderCleanProgress(o)` — и только считает в ней пройденные шаги для кольца («5 из 9»). Нажатие на этап открывает то же окно, что в карточке.
- Окна, которые собираются из DOM карточки (`projectCardOpenWorkspace`: клиент, монтаж, оплата, история), из полного кабинета открываются через `projectCabinetOpenWorkspace()`: кабинет переключается на рабочую карточку (`renderNow()`) и открывает окно там.
- Legacy HTML не менялся.
- Verification: `project-cabinet.test.ts` 4/4; в локально поднятой legacy-странице на демо-данных: в кабинете девять кнопок этапов, клик по «Оплата» открывает окно оплаты проекта.
- Не проверено: на реальных данных production.
- Next action: владелец проверяет этапы на своём проекте; дальше — те же блоки для менеджера.

## 2026-11-17 (вечер) — Кольца и тур кабинета на рабочей карточке проекта владельца (Claude)

- Owner, 2026-11-17 вечер: открыл проект в production и не увидел кабинета и тура — ждал, что карточка проекта уже выглядит как пример, а не прячется за кнопкой «проба». Прямое поручение владельца; проверка Codex — после, в PR.
- Branch `claude/cabinet-default-20261117`, based on `origin/main` `f6709f2`.
- Первая попытка — открывать кабинет вместо карточки по умолчанию — провалила «Clean database build and end-to-end gate» («Project card did not render the selected service»): кабинет не умеет того, что умеет рабочая карточка (состав, замер, КП). Вывод: кабинет не заменяет карточку, а встаёт над ней.
- `private/legacy/project-cabinet.js`: `projectCabinetEntryBar()` у владельца теперь рисует над рабочей карточкой четыре кольца кабинета и тур по объекту (раскрыт, если в проекте есть фото; иначе свёрнут под кнопкой). Рабочая карточка ниже не тронута. «Весь кабинет» открывает полный вид на устройстве, как раньше «проба».
- В полном кабинете появилась «← Проекты»; в туре без фото — «Добавить фото» (существующий `addOrderPhoto()`), с фото — «+ Фото».
- Legacy HTML не менялся. У остальных ролей без изменений.
- Verification: `project-cabinet.test.ts` 4/4; глазами внутри локально поднятой legacy-страницы на демо-данных (1280 и 390 px).
- Не проверено: на реальных данных production. Показа плёнки на стекле и сгенерированных комнат из демо в CRM нет.
- Next action: владелец открывает проект; дальше — показ плёнки на фото (нужна разметка стекла) и те же блоки для менеджера.

## 2026-11-17 — Production CAPI activation receipt (Codex)

- Follow-up PR #564, branch `codex/capi-activation-receipt-20261117`, reuses `/Volumes/Documents_SSDR0/CodexClaudeProjects/RolanPro/CRM-capi-onboarding-20261117`. Documentation only; runtime delivery remains the existing scheduler and protected operator sync. Final PR receipts record review, CI and worktree cleanup.
- PR #562 merged as `00a1eda7d6dfeec7aebe88651ffc686b2ab69156` after 1,238 local tests, TypeScript, production build, exact-head CI `44208639311` and independent Claude `NO_FINDINGS`. The diagnostics preserve HTTP failure exits, TLS validation and request/attempt bounds.
- Current release `227dd079f91c2d59c493403ff683af56ba084dc3` passed main CI `44210435081` and normal deployment `44211974647`, job `134492337316`. Its external HEAD `/login` returned HTTP 200 with valid TLS in 0.126712 seconds at 2026-11-18 00:57:15 UTC.
- After that pass, the owning CRM Infisical `prod /meta-capi` flag (version 2, literal `true`) was synced with the published pinned SSH helper and only `rolanpro-crm-app:rolanpro-crm-app_0` was restarted. Actual process readback at 00:58:48 UTC: configured/enabled, mode `live`, dataset `865337699151965`, token present, Test Events empty. Startup configuration remains mode 0600; the token was neither regenerated nor published.
- Transition correction: a concurrent main release briefly adopted the initially staged true flag before the intended reload. Both genuine entries still had zero attempts. Startup and actual process were restored to disabled at 00:55:34 UTC, then enabled only after the exact current-release pass above. No synthetic event or manual process/replay call was made.
- The normal ten-minute scheduler delivered both original entries at 2026-11-18 01:08:30 UTC: `Lead` and `ProposalSent` each persisted `accepted`, attempt count 1, live `accepted_at`, no Test Events receipt and no error. Independent readback preserved both original event times. Aggregate queue: accepted 2, pending 0, errors 0. This establishes Meta API acceptance, not Events Manager visibility, matching, attribution or training eligibility.
- The separate TCP incident remains with PR #543, comment `6965646960`: a failed runner resolved DNS quickly but timed out before TCP/TLS; a bounded SYN-only trace showed inbound SYN and outbound SYN-ACK. No DNS/TLS root cause, firewall change or gate waiver is claimed. Superseded run `44209836427` attempt 1 was cancelled after 14 observed timeouts; its only retry correctly rejected the obsolete SHA after main advanced. Current-release deployment above passed without changing the gate.
- Temporary pinned operator credentials and the read-only status helper were removed after independent acceptance verification. Sanitized receipt: `capi-live-delivery-verified-20261117.json` and `.md` in the existing private visualization/evidence folder; bounded review logs remain in `/private/tmp/rolanpro-capi-onboarding-20261117`. The fixture container/volume were removed and Docker restored to stopped. Next cleanup after PR #564 merges: remove the clean owned task worktree; preserve the primary checkout, other branches and rollback material. Remaining external verification: Events Manager visibility and any attribution/training outcome.

## 2026-11-17 — Единый слой интерфейса на всю CRM по примеру «Кабинет проекта» (Claude)

- Owner, 2026-11-17: «то дизайнерское и интерфейсное решение [пример «Кабинет проекта»] должно быть реализовано в нашей CRM … без изменения нашей логики … всё в едином слое». Отдельные пробные экраны и перекраска цветов (#556, #558, #561) — не то, что он просил. Прямое поручение владельца; проверка Codex — после, в PR.
- Branch `claude/interface-layer-20261117`, based on `origin/main` `5c478e7`.
- Новый `src/features/legacy-crm/interface-layer.ts` заменяет `green-style.ts` (удалён вместе с тестом): один слой CSS на все вкладки и все роли, подключён последним в `injectedUi` после темы холста и темы «Пульс». Legacy HTML не менялся.
- Что даёт слой: светлый зеленоватый фон; белые скруглённые карточки с мягкой тенью; светлое «стеклянное» меню с зелёной меткой активного пункта; стеклянная верхняя панель с заголовком страницы засечным шрифтом; зелёный градиент основных кнопок; скруглённые поля, переключатели и чипы; единая шкала скруглений для блоков всех экранов; телефонная шапка и нижняя панель в тех же тонах.
- Только оформление: разделы, расчёты, статусы, роли и сетки раскладки не менялись, ничего не скрыто (кроме декоративных полос старого меню). Цвета со смыслом (чипы статусов, направления, цветовой код сущностей) оставлены; перекрашен только сплошной фирменный синий (`bg-blue-600/700`, `border-blue-500/600`).
- Слой включён по умолчанию у всех. «Прежний стиль» под кнопкой «Выйти» в меню ставит `<html data-rp-style="classic">` на этом устройстве (`localStorage rp_style`) и выключает слой целиком; кнопка стиля из верхней панели убрана.
- Это отменяет решение владельца от 2 окт («блоки почти квадратные») его же решением от 17 нояб: в примере, который он выбрал, блоки скруглённые.
- Verification: `interface-layer.test.ts` 4/4 (слой подключён последним; ничего не скрывает и не трогает сетки; каждое правило выключается «Прежним стилем», смысловые оттенки не тронуты; переключатель в меню, выбор на устройстве), вместе с `design-theme.test.ts` 8/8. Глазами: legacy-страница поднята локально на демо-данных (Tailwind собран из исходника, CDN закрыты) — «Пульс», проекты, карточка проекта, новый проект, календарь, клиенты, склад, лиды, настройки на 1280 px; «Пульс», проекты, карточка проекта, клиенты, экраны монтажника и замерщика на 390 px; переключение на прежний стиль.
- Не проверено: на реальных данных production; шрифт Cormorant Garamond и иконки в локальном просмотре не грузились. Известно и не тронуто: на ширине около 1280 px кнопка «+ проект» в верхней панели наезжает на поиск — так было и в прежнем стиле.
- Внешняя проверка выкладки с GitHub падает четвёртую выкладку подряд при здоровом сервере (#558, #559, #561): доступность снаружи подтверждает владелец.
- Next action: проверка Codex; владелец смотрит вкладки и присылает экраны, где слой лёг плохо; затем адаптация раскладок под телефон экран за экраном.
## 2026-11-17 — Deployment reachability and approved CAPI activation (Codex)

- Owner approved production CAPI after deployment checks pass using the accepted single Test Events API receipt even if the Events Manager row remains absent, and explicitly included the two queued first deliveries plus future eligible events. No additional synthetic event or manual replay is authorized.
- Task branch `codex/capi-release-probe-20261117`, based on main `5c478e7`, reuses task worktree `/Volumes/Documents_SSDR0/CodexClaudeProjects/RolanPro/CRM-capi-onboarding-20261117`. Scope: external deployment-probe diagnosis, approved activation documentation and scoped runtime enablement after the gate passes.
- Deploy `44203130731` activated `6317cf2` but failed all twenty external HEAD `/login` requests after their twenty-second deadlines. Operator HEAD and GET each return 200 with valid TLS in under 0.3 seconds. The current logs hide curl errors/phase timing, so they do not establish DNS, TCP, TLS or HTTP as the root cause. Uploads remain off while this is diagnosed.
- Only the `From the internet` step in `server-diagnose.yml` is claimed for transport diagnosis; PR #543 retains watcher, Snapshot, health endpoint and its surrounding functions. Existing GitHub-hosted runner authority is preserved; no fleet settings, customer records, event timestamps or advertising goals are changed.
- The owner supplied Cloud GitHub connection `55bf4695-a967-480d-98e7-71ce12020608` in RolanPro Org `2318df53-f8ea-479e-a1b0-1832554eed1f`. This is separate from the earlier self-hosted connection. Current Cloud browser identity is confirmed but lacks `read on app-connections`; no role grant or app reinstall was attempted. Existing scoped Infisical and pinned RunCloud delivery remains available.
- Diagnostic run `44207264058` on Ubuntu 24.04 and matching-deployment-image run `44207849916` on Ubuntu 26.04 both returned 200 for default HEAD, IPv4 HEAD, pinned HEAD, pinned HTTP/1.1 HEAD and pinned GET, with valid TLS. The failure did not reproduce on a fresh runner; old logs cannot establish its DNS/TCP/TLS phase. No Ubuntu/TLS/DNS defect is claimed from this evidence. One normal failed-job retry was requested for latest-main deploy `44205244025` because current diagnostics pass and its expected SHA still matches main.
- PR #562 now records transport timing and curl errors in the existing deployment gate, preserving its HTTP failure exit, TLS verification, twenty attempts and twenty-second request deadline. Its regression executes failure and success paths and proves printed diagnostic output cannot waive a failed gate. The manual diagnostic also retains fixed, bounded probes and no credentials/body output. Initial local suite 1,237, TypeScript/build and independent Claude review passed; the final probe-output regression and exact-head CI/review are recorded in the PR.
- Next: require a successful normal latest-main deployment, finish #562 review/CI and release, then enable through scoped Infisical + pinned canonical runtime sync and the normal watcher restart. Verify the running mode/dataset/test-code exclusion and wait for normal ten-minute scheduler receipts; no process endpoint or manual replay will be used.

## 2026-11-17 — «Пульт владельца»: пробный главный экран на живых данных (Claude)

- Owner, 2026-11-17: «заливай в нашу CRM эту админку» — пульт из демо «Кабинет проекта» (кольца, выручка, направления, воронка). Прямое поручение владельца; проверка Codex — после, в PR.
- Branch `claude/owner-board-20261117`, based on `origin/main` `6317cf2`.
- Новый модуль `private/legacy/owner-board.js` (только функции, третий проход `composeProductionHtml()` в `app/legacy-crm/route.ts`). В `rolanpro-crm-cloud.html` изменена одна строка — ветка `case 'dashboard'` в `renderView()`; `renderManagerDashboard()` и «Пульс бизнеса» не тронуты.
- Вид включает сам владелец кнопкой «Пульт владельца (проба)» над «Пульсом бизнеса»; выбор хранится на устройстве (`localStorage rp_owner_board`). Остальные роли вид не видят.
- Пульт только читает: `visibleOrdersForUser()`, `orderKanbanRevenue()`, `orderPaidTotal()`, `projectLines()`, `projectServiceProgress()`, `pulseBusinessSnapshot()`, `ORDER_KANBAN_FUNNEL`. Записей нет; карточка воронки открывает проект, перенос между этапами остаётся в «Проектах».
- Verification: `owner-board.test.ts` 2/2 (вид только у владельца и «Пульс» без изменений; суммы, этапы и направления из рабочих функций, записей нет), вместе с `project-cabinet`, `visual-architecture`, `pulse-dashboard`, `order-visibility`, `production-ui` 34/34; собранный inline-скрипт legacy проходит `node --check`; вёрстка на подставных данных на 1280 и 390 px.
- Не проверено: на реальных данных production пульт не открывался. Выкладка #558 закончилась ошибкой внешней проверки при здоровом сервере (см. запись «Зелёный стиль»); доступность снаружи подтверждает владелец.
- Next action: проверка Codex; владелец включает пульт и сверяет цифры с «Пульсом бизнеса» и канбаном.
## 2026-11-17 — CRM CAPI vault, protected runtime sync and isolated provider QA (Codex, PR #560)

- Branch `codex/capi-vault-runtime-20261117`, task worktree `/Volumes/Documents_SSDR0/CodexClaudeProjects/RolanPro/CRM-capi-onboarding-20261117`; current main #559 is merged into this branch. No lead-inbox/UI functions are changed here.
- Dedicated self-hosted Infisical project **RolanPRO CRM**, `f63ecb45-8d12-4f8f-b2bb-4bb004b3aed1`, owns production `/meta-capi`: dataset `865337699151965`, one newly issued dedicated CRM CAPI token and uploads `false`. The temporary Test Events code is saved only in `staging /meta-capi`. No website credential is replaced.
- RunCloud cannot reach the private Infisical host. The existing authorized operator reads the three exact production keys and uses `deploy/meta-capi-env.sh` over the existing pinned SSH path. There is no new server vault credential or IAM grant. The script validates before transmission, runs as `runcloud`, preserves unrelated configuration, retains a unique mode-0600 rollback copy, atomically replaces the canonical environment and explicitly clears the Test Events setting. Refresh remains a scoped operator sync followed by the normal main-only release/watcher start; no GitHub settings or native secret sync changed.
- Disabled settings were copied into `/home/runcloud/.rolanpro-crm.env.production.local` and independently read back: correct dataset, token present, uploads false, Test Events blank, mode 0600. Existing runtime/watcher source was retained. Runtime adoption is verified separately after release.
- Exactly **one** synthetic `QualifiedLead` submission used a fixture-only PostgreSQL 17 database, real enqueue/lease/sender code and the staging Test Events code. Meta returned `events_received=1`; the fixture persisted `test_accepted`, attempt count 1 and no live `accepted_at`. Event `crm-lead-4d945535-8e1e-4874-9972-b6ec097f68aa-QualifiedLead`, 2026-11-17 23:34:43 UTC. No customer database or native Meta lead ID was used, and no retry/live replay is authorized. Events Manager has not independently displayed that exact ID; live activation remains held until that verification, without another test submission.
- Local verification after integrating #559: 1,234 offline tests, TypeScript and production build passed. Independent Claude review `d95fdd8d-c751-4d74-8276-7c4b837ab5b4` found a false-positive invalid-input test, fixed by providing the SSH capture and asserting it was never created. That stronger test exposed macOS Bash 3.2 ignoring errexit for these compound guards; explicit failure exits now enforce validation on both clients. Focused regression/typecheck and final published-head CI/review receipts are maintained in PR #560. The runtime script itself had no review finding.
- Private task resources/evidence: `/private/tmp/rolanpro-capi-onboarding-20261117`, one-attempt ledger and sanitized provider receipt. Docker Desktop started from stopped; owned fixture container `747fd1f1063a4cbf00e722070c71597f63daa9657c382d43547ade222e35256a`, name `rolanpro-capi-qa-20261117`, loopback port 55438. Remove the fixture and temporary operator credentials after preserving the sanitized receipt; restore Docker's initial state when no unrelated workload appeared. Serena resident session `869ce2e4` retains its normal broker idle lifecycle. Next: final review/CI, authorized merge, verify the deployed runtime remains configured and disabled; independent Meta UI receipt is the live-activation prerequisite.

## 2026-11-17 — Per-lead Facebook and Google delivery receipts (Codex)

- PR #559, branch `codex/lead-delivery-status`, extends the lead inbox shipped in #557. The change reads existing delivery records for each visible lead. Inbox ownership covers `canonicalMessengerLeadRows`, `renderLeadsView` and the delivery display. Google and Meta senders keep their existing configuration.
- Verification on this branch: 1,233 offline tests, TypeScript and the production build passed. The response exposes event name, status and update time per platform. The disposable E2E gate checks the manager response and the real inbox at 390 and 1440 px. Exact review, CI and production results belong to PR #559. CallRail integration owns credentials and runtime wiring in #560.

## 2026-11-17 — Lead lifecycle and advertising outcome stages (Codex, PR #557)

- Owner requested qualified, disqualified, converted and the remaining lead stages needed for Google CPA and Facebook CAPI. Task branch: `codex/lead-lifecycle-stages-20261117`, based on main `1cfd5a1`.
- Implemented canonical stages/contact attempts/contacted/qualified/disqualified/lost/spam, stage filters and reason history in the existing inbox. Appointments/proposals and positive-value converted outcomes retain their evidence gates; creating a project now records `PROJECT_CREATED`. Lead PATCH uses compare-and-set, role/manager scope, atomic audit/event capture and reason validation. Google settings can select explicit `QUALIFIED` without changing the existing stored qualification or upload settings.
- Legacy functions claimed: `canonicalMessengerLeadRows`, `renderLeadsView`, `setCanonicalLeadStatus`, and lead-stage controls only. Other active project/measurement/notification PRs retain their ownership. Backup: `/tmp/rolanpro-lead-stages-20261117/rolanpro-crm-cloud.html.before`.
- Owner explicitly included Facebook CAPI delivery. Separate `meta_capi_outbox` + migration captures raw native receipt, contact/negative/workflow history, one qualified milestone per lead and verified sale feedback. Original IDs/timestamps, consent, redacted errors, leases, bounded retry, seven-day expiry, retraction suppression and separate test/live receipts are preserved. The Meta scheduler reconciles legacy outcomes independently of Google upload pause. Owner status/process endpoints and inbox delivery summary expose no contact payloads or credentials. See `docs/META_CAPI.md`.
- Verification after merging current main `b633044`: **1232/1232** offline tests, TypeScript and production build pass; changed inline scripts parse and `git diff --check` passes. Actual lead-render controls verified at 390 and 1440 px, with 44 px selects, active/all filtering, full-width mobile details and no horizontal overflow. CI `44178208998` passed both jobs on review-fix head `f2ec14d`, including disposable API/concurrency/project-recovery and phone/desktop browser gates. The final queue-recovery patch requires fresh CI; terminal exact-head CI and cross-review evidence are maintained in PR #557.
- Cross-review: the first broad Claude run timed out without a result; scoped Claude Opus5.5 review `a536b657-9e07-4317-8464-2c148091ecac` identified three correctness fixes, all implemented with regressions: reopening uses neutral `LeadReopened` rather than another standard Lead, unlinked/null legacy attribution cannot borrow another project's click, and unvalued/zero sales do not become Lost. Independent agent review also caught/fixed the signed website provider shape and archived-project duplicate creation. Claims now check persisted active+archived links, completion requires a saved project, and interrupted saves complete their existing reservation directly. Before first send, CAPI applies positive restatements and durably snapshots the outgoing value; financial changes after any prior attempt require operator review. Final focused Claude verification follows the published patch.
- Follow-up Claude review `07e95849-ee40-4cc7-aa30-8a4e337a419c` confirmed those correctness repairs and found the remaining outage-recovery issue. Queue recovery now preserves authentication failures as retryable, shares a one-hour pause across the queue, stops batches on rate limits, and replaces the eight-attempt limit with capped backoff and elapsed-time safety. Nullable `first_attempt_at` preserves the 48-hour uncertain-submission boundary; confirmed auth rejection never resets an earlier uncertain/test window or consumes a new one. Seven-day event expiry remains enforced. The owner summary exposes pause time without customer payloads.
- Read-only provider discovery found Rolan Pro account `act_1110920322882721` and pixel `865337699151965` (Rolan Pro 05/07). No CAPI token was read/issued, no provider event was submitted, and no live settings changed. The current Infisical identity exposes no owning CRM vault; vault/runtime mapping and dataset-scoped token are release prerequisites, followed by authorized Meta Test Events verification and explicit live activation. HTTP acceptance will not establish ad attribution/training.
- Task-owned evidence/backup/finite command logs: `/tmp/rolanpro-lead-stages-20261117`; temporary fixture server port 8274 and browser tab are closed, and screenshots/logs are preserved outside Git. No worktree was created; the original checkout and normal project dependencies/build output remain available. Serena session `3cfa3430` used a resident broker snapshot with no active language server; no session-shutdown tool is exposed, so its existing idle lifecycle is retained. Next: read the terminal final-head review/CI in PR #557, then owner release review; production is unchanged.
- Follow-up to the owner's missing Facebook lead report: authenticated read-only production checks verified today's native-form intake, its saved Project and a separate Messenger intake. The deployed inbox hides `CONTACTED` after automatic project creation; this PR's stage/all filters restore visibility. Two Projects also shared one canonical lead: the reservation query allowed two tabs of the same user to claim it before either saved. New reservations now require a free/expired claim; same-user manual stage changes and direct completion of an already-saved Project retain their existing access. Disposable HTTP regressions cover simultaneous same-login claims, release/retry, expiry and saved/archived recovery. Local full suite **1232/1232** and production build pass; follow-up TypeScript, independent Claude review and exact-head CI receipts are recorded in PR #557. Existing customer records were not merged, deleted or replayed; separate provider submissions remain distinct. Additional task-owned Serena resident session `56f78567` follows the broker's idle lifecycle; private evidence remains in the existing task directory.
- Automated PR review also found that the inbox's existing-Project button bypassed completion recovery. Pending open-stage leads now retry their existing reservation before opening the saved Project, while already-transitioned leads open directly. Recovery checks the saved link before any client matching or new reservation. The executable inbox regression follows the actual rendered button through completion and verifies exactly one Project remains. Independent Claude reviews and final-head checks cover this follow-up; production remains unchanged.

## 2026-11-17 — «Зелёный стиль»: необязательный слой оформления на всю CRM (Claude)

- Owner, 2026-11-17: «этот стиль реализуй в нашей CRM, только не сноси у нас ничего»; следом — адаптировать интерфейс под телефон, дальше экран за экраном. Прямое поручение владельца; проверка Codex — после, в PR.
- Branch `claude/green-style-20261117`, based on `origin/main` `1cfd5a1d` (после #556 «Кабинет проекта», который слит и выложен 17 нояб).
- Новый `src/features/legacy-crm/green-style.ts`: слой CSS, который действует только при `<html data-rp-style="green">`, и кнопка «Зелёный стиль / Синий стиль» в верхней панели. Подключён последним в `injectedUi` (`app/legacy-crm/route.ts`). Legacy HTML не менялся.
- Слой перекрашивает фирменные токены темы холста (`design-theme.ts`): тёмно-зелёное меню, светло-зелёный фон, зелёный градиент активного пункта и основных кнопок, фокус полей, календарь, нижняя панель телефона. Ничего не удаляет и не скрывает.
- Цвета со смыслом не тронуты: статусы, направления, цветовой код сущностей и Tailwind-утилиты остаются прежними.
- Выбор хранится на устройстве (`localStorage rp_style`), по умолчанию выключено; у остальных сотрудников CRM выглядит как раньше, пока они сами не нажмут кнопку.
- Verification: `green-style.test.ts` 3/3 (слой подключён после темы и ничего не скрывает; каждое правило действует только при включённом стиле; переключатель хранит выбор и не размножается при перерисовке), вместе с `design-theme.test.ts` и `before-paint.test.ts` 11/11. Полный набор, typecheck и build — CI.
- Не проверено: глазами на экранах CRM стиль не смотрели (в среде Claude закрыты CDN и нет базы). На телефоне у замерщика и монтажника `.topbar-actions` скрыт, кнопки переключения там нет.
- Next action: владелец включает стиль и присылает экраны, где цвет лёг плохо; затем адаптация под телефон экран за экраном, начиная с карточки проекта.

## 2026-11-17 — «Кабинет проекта»: пробный вид карточки Project у владельца (Claude)

- Owner, 2026-11-17: после демо «Кабинет проекта» (этапы, кольца прогресса, услуги, тур по фото) — «делай всё в CRM», только модуль проекта, остальное не трогать, посмотреть на живых данных. Прямое поручение владельца на эту задачу; проверка Codex — после, в PR.
- Branch `claude/project-cabinet-20261117`, based on `origin/main` `5f7b3f6b`.
- Новый модуль `private/legacy/project-cabinet.js` (только функции, собирается тем же `composeProductionHtml()` вторым проходом в `app/legacy-crm/route.ts`). В `rolanpro-crm-cloud.html` изменено одно место — `renderOrderDetails()`: кнопка входа над обычной карточкой и ветка в кабинет.
- Вид включает сам владелец кнопкой «Кабинет проекта (проба)»; выбор хранится на устройстве (`localStorage rp_project_cabinet`), в рабочую область не пишется. Остальные роли вид не видят, обычная карточка не менялась.
- Кабинет не считает сам: услуги — `projectLines()` и `projectServiceProgress()`, сумма и оплата — `orderRevenue()` / `orderPaidTotal()`, следующий шаг — `orderPrimaryNextAction()`, отметка услуги — существующий `projectSetServiceProgress()` с его правами и проверками.
- Тур по объекту: фото проекта (`order.photos`), список окон, точки на фото. Точка — новое необязательное поле `photo.marks[] = { id, roomId, windowId, x, y }` (проценты); ставит владелец или менеджер, одна точка на окно на фото. Это единственная запись, которую делает кабинет сам.
- Verification: `project-cabinet.test.ts` 4/4 (вид только у владельца; этапы, услуги, окна и деньги из рабочих функций; без доступа к деньгам сумм нет; точка на фото), вместе с `production-ui.test.ts` и `html-shell.test.ts` 25/25; собранный inline-скрипт legacy проходит `node --check`; вёрстка проверена на подставных данных на 1280 и 390 px. Полный набор, typecheck и production build в среде Claude не запускались (нет зависимостей) — их проверяет CI.
- Не проверено: на реальных данных production кабинет не открывался.
- Пересечение: `rolanpro-crm-cloud.html` правят #550, #544, #539 — здесь три строки в `renderOrderDetails()`.
- Next action: проверка Codex, затем владелец включает вид на своём проекте и говорит, что переносить дальше (замерщик, касса, КП).
## 2026-11-17 — Первый React-экран на shadcn/ui: «Замеры» для замерщика, только просмотр (Claude)

- Owner: интерфейс CRM должен стать простым и быстрым; после трёх примеров вне CRM владелец сказал «делай модуль». Первый модуль — экран замерщика, отдельной страницей, без правок legacy.
- Branch `claude/field-measure-screen-20261117`, based on `origin/main` `5f7b3f6`. Legacy HTML, Prisma schema and the state endpoint are not edited.
  - `/field/measure` — список проектов вокруг замера (назначенный визит первым), `/field/measure/[orderId]` — клиент, адрес, маршрут, звонок, помещения и окна, площадь по услугам, что ещё без размеров. Кнопка открывает тот же проект в рабочей CRM (`/legacy-crm#/order/<id>`).
  - **Только чтение.** Ввод размеров и «Сдать замер» остаются в legacy: там панели, типы окон, привязка к услуге и `changeStatus()` с уведомлениями — их перенос идёт следующим шагом с тестами, а не вслепую.
  - `GET /api/v1/field/measure` и `/api/v1/field/measure/[orderId]` читают рабочее пространство через существующий `GET /api/v1/legacy-crm/state` (те же роли, назначения и скрытие денег), а телефону отдают несколько килобайт вместо всего workspace.
  - Площадь повторяет legacy `windowActualAreaSqft()` (фактические размеры → сохранённые панели → количество); правило закреплено тестом.
  - Основа для следующих экранов: Tailwind v4 + компоненты shadcn/ui (`src/components/ui`, `components.json`, `postcss.config.mjs`). Стили подключены только в `app/field/field.css` с `important` и переменными внутри `.rp-field`, поэтому остальные страницы CRM не меняются. Компоненты взяты из репозитория shadcn-ui/ui (`new-york-v4`): CLI недоступен из среды Claude.
  - Доступ: владелец, менеджер, замерщик (`/field`, `/api/v1/field` в `rbac.ts`).
- Verification: `src/features/field-measure/view.test.ts` 3/3; экраны проверены в `next dev` на ширине телефона 390 px с подставными данными — без ошибок в консоли и без горизонтальной прокрутки, страница входа выглядит как раньше. Локально полный набор: 1026 pass / 33 fail, все 33 — `@prisma/client did not initialize` (движок Prisma недоступен в среде Claude); typecheck и production build по той же причине проверяет CI.
- Not verified: на реальных данных production экран не открывался. Пересечение: `package.json`/`package-lock.json` (hot files); #554 (skill shadcn для Codex) и #553 (legacy-замер) этих файлов не трогают.
- Next action: владелец открывает `/field/measure` на телефоне после merge и решает, переносить ли ввод размеров; затем узкий `POST` для размеров одного окна вместо записи всего workspace (#542, #549).

## 2026-11-15 — Ручной итог владельца сохраняется на сервере

- Branch: `codex/manual-project-total-save-20261115`, based on `origin/main` `6b3fa9cf`.
- Root cause: the Project card deliberately let the Owner move a manual total outside the manager price corridor, but `prepareServiceSolutions()` applied that manager-only min/max rule to the Owner again during `PUT /api/v1/legacy-crm/state`. The browser therefore changed the total locally while the server rejected the same authorized prices.
- Fix: only the authenticated Owner can use or persist the manual-project-total controls. Managers see the total but cannot edit it as one value; both the ordinary Project card and historical quick-entry screen enforce this in the UI, action functions and server validation. Manager line-price corridors remain enforced for ordinary per-service price edits. Non-negative price validation and every other service/project validation remain unchanged. Coverage includes quantity services and measured-window rates.
- Production incident confirmed on Project `R-261115-117`: the Owner's saved total produced a `Magnetron` rate below the manager floor and the server returned the real rule «Цена “Magnetron” ниже разрешённого минимума 10.00». The generic red status hid that reason and looked like an outage. This branch now shows the exact rejected business rule while retaining the local snapshot; the Owner bypass above is the actual persistence fix.
- Verification after the Owner-only follow-up: focused manual-total/service/quick-entry suite **73/73**, full suite **1198/1198**, `pnpm typecheck`, production build (139 static pages), and `git diff --check` pass. No production data or deployment changed.
- Next action: independent review, then merge/release through the protected `main` workflow; production deployment remains a separate Owner-approved action.

## 2026-11-15 — Project card keeps its place and retries an interrupted save (Codex, PR #536)

- Owner, iPad: adding another Project expense jumps the card to the top; during the same session CRM showed «Нет связи — изменения сохранены локально».
- Confirmed root causes in the shared legacy shell:
  - desktop/tablet scroll lives on `.app-content`, while the central render-continuity layer watched `.app-main`, which never scrolls; therefore a full `render()` rebuilt the page and restored the wrong element;
  - a transient server restart left the workspace only in the browser because `cloudPersist()` showed the offline warning but did not schedule a retry.
- Branch `codex/project-scroll-sync-reliability-20261115`:
  - `.app-content`, the real desktop/tablet viewport, is now the canonical keyed scroller restored by the existing central render-continuity layer; the document viewport remains the mobile source. Adding a Project expense or any other full render therefore returns to the same position without a feature-specific patch;
  - transient save failures retry the same canonical PUT with 1–30 second bounded backoff and retry immediately when the browser returns online/visible/focused;
  - pending retry state blocks remote pulls and automatic release reloads, so the browser cannot replace the unsaved workspace before the server confirms it; success clears the retry state and shows «Сохранено».
- Verification: legacy inline script and `production-stages.js` syntax clean; full unit suite **1197/1197**; `tsc --noEmit`, production build (139 pages) and `git diff --check` clean.
- Safety: this branch changes no production Project. Publication still requires owner confirmation after review and verification.

## 2026-11-15 — Project-level mute for automatic client notifications (Codex, PR #535)

- Owner: while Rolan PRO is operating two CRMs, a newly created Project must be able to stay silent so the client does not receive duplicate automatic SMS/email notifications.
- Branch `codex/project-client-notification-mute-20261115`, legacy CRM only:
  - the **«Не уведомлять клиента автоматически»** checkbox is available when a Project is created and remains visible/editable in its card for the owner and assigned manager;
  - the Project flag suppresses automatic customer status, schedule, completion and follow-up messages through one common guard; staff notifications and explicit manual sends remain available;
  - every change is written to the Project timeline with the employee and time; after notifications are re-enabled, reminders missed during the silent period are not replayed retroactively;
  - the missing flag keeps the existing behavior (automatic notifications enabled), so current Projects are unchanged.
- Verification: focused client-notification and Project flow suite **43/43**; full unit suite **1196/1196**; `tsc --noEmit`, legacy inline script syntax, `git diff --check` and production build all pass. GitHub Test/typecheck/build, bridge and conflict radar are green; the clean-database end-to-end gate is still running.
- Safety: no production message or customer record was touched. PR is not merged or published until the owner explicitly authorizes publication.

## 2026-11-15 — Выполненный проект: выбор существующего клиента без дублей (Codex, PR #533)

- Owner: при вводе имени в «Внести выполненный проект» CRM не искала существующий контакт и позволяла создать его ещё раз.
- Root cause: `quickEntryFindOrCreateClient()` проверял совпадения только по телефону, а поле клиента было обычным текстовым input без выбора карточки CRM.
- Branch `codex/quick-entry-client-dedup-20261115`, existing client directory only:
  - поле клиента ищет видимые контакты тем же `searchClientsFuzzy()`, что обычное создание Project: имя, фамилия, компания, должность, телефон, email и адрес;
  - существующий клиент выбирается явной карточкой; телефон, адрес, тип объекта и источник подставляются в форму, а Project сохраняет его `clientId` вместо создания новой карточки;
  - новый контакт появляется только после отдельного действия «Создать нового клиента»; при совпадении телефона сохраняется прежняя защита от дублей и конфликтов;
  - на телефоне поиск и выбранная карточка занимают одну колонку, без горизонтального выхода формы.
- Verification: full unit suite **1191/1191**, `node --check`, `git diff --check`, `tsc --noEmit` and production build (139 pages) pass. Build emitted a non-fatal local cache warning because the disk was nearly full, but compilation and page generation completed successfully.
- Safety: no production contacts or projects were changed during development. Publication and read-only production browser verification follow the normal main-only release.

## 2026-11-15 — Выполненный проект: утверждённая единая карточка готова к публикации (Codex, PR #513)

- Owner: в разделе переноса выполненных проектов нужен один понятный экран: клиент и источник, менеджер, начало/конец проекта, несколько услуг; у каждой услуги — свой материал склада, период работ и исполнители; CRM должна показать выручку, материалы, зарплату, расходы и прибыль. Сумма клиенту вводится либо автоматически из услуг, либо известным итогом проекта; коэффициент сложности должен отражаться в зарплате.
- Branch `codex/completed-project-card-v2-20261114`, legacy CRM only (`production-stages.js`, quick-entry CSS, focused tests):
  - в каждой строке услуги теперь два факта — начало и окончание; проект получает минимальное начало и максимальное окончание, а закрытие и начисления остаются в канонической исторической модели;
  - появился явный переключатель **«Авто · сумма из услуг / Итог проекта вручную»**. Ручной итог пропорционально переписывает суммы строк и их цену за sq ft / единицу, то есть второго несвязанного итога нет; менеджера по-прежнему ограничивает ценовой коридор, владелец может утвердить исключение;
  - экран приведён к согласованному макету **«Внести выполненный проект»**: 1) проект и клиент, 2) способ ввода суммы, 3) услуги, 4) прямые расходы; справа закреплён единый итог проекта;
  - у владельца две разные операции: **«Сохранить черновик»** ничего не проводит, **«Закрыть выполненный проект»** запускает существующие проверки и каноническое закрытие; менеджер может сохранить только черновик;
  - живой итог справа больше не использует отдельную примерную формулу: временный Project считается через те же `orderPSS()` и `projectProfitability()`, что рабочая карточка; отдельно видны клиентская сумма, оплата, материалы, зарплата, менеджер, расходы, валовая прибыль, резерв и расчётная чистая;
  - предварительная строка зарплаты монтажников показывает тот же коэффициент сложности плёночных работ, который применяет итоговый payroll; после закрытия склад, зарплата, расходы и прибыль проводятся существующим `closeQuickProjectAsCompletedWith()`.
- Visual: `rolanpro-completed-project-v2.html` plus desktop/mobile screenshots in the Codex visualizations folder.
- Verification: focused quick-entry suite **26/26**; full unit suite **1190/1190**; `tsc --noEmit`, `node --check`, `git diff --check` and production build clean (139 pages). The first parallel build hit a full local disk; only generated `.next` cache was removed, then the sequential build passed.
- Safety: production data, warehouse movements, payroll payments and customer messages were not touched during development. Owner explicitly authorized publication; normal main-only release and production browser verification follow PR merge.

## 2026-11-15 — Показ пароля при вводе на входе, смене и сбросе пароля (Claude, PR #531, issue #525 п.1)

- Owner: вводит пароль вслепую; сменил пароль на компьютере и не смог войти на iPad. Причина по коду: сессия привязана к отпечатку пароля, смена пароля намеренно разлогинивает остальные устройства, а новый пароль (12+ символов) вводился без возможности его увидеть. Owner дал исключение «давай делай» после двух непринятых сборок Codex Builder (ветка `codex/password-visibility-20261115` не компилируется, не сливать).
- Branch `claude/password-visibility-20261115`. Новый общий `components/auth-password-field.tsx` (кнопка-глаз, `aria-label`/`aria-pressed`, зона нажатия 48×48, `autoCapitalize="none"`, `autoCorrect="off"`); подключён во всех пяти полях `auth-login-form.tsx`, `auth-reset-password-form.tsx`, `change-password-form.tsx`; `autoComplete`, `minLength`, `required` не менялись. Ошибка входа 401/403 теперь по-русски с подсказкой про старый сохранённый пароль. Сервер, сессии и API не тронуты.
- Verification: `tsc --noEmit` без ошибок в изменённых файлах (остальные ошибки окружения — Prisma client в облачной сессии не генерируется); формы собраны esbuild и проверены в Chrome через Playwright на 820 px и 390 px: тип поля переключается password ↔ text, значение сохраняется, второе поле не затрагивается, ошибок страницы нет. Полный unit-набор, production build и живой iPad не проверялись.
- Next: проверка Codex в PR, слияние владельцем. П.2 задачи #525 (вход по Face ID / passkey) — отдельным PR после переезда на `crm.rolanpro.com`.

## 2026-11-15 — Публикация не должна ложно падать во время прогрева CRM (Codex, PR pending)

- Release `2946dfda8484d9724df1b32140a0975380d1da8d` с исправлением deep-link действительно стал активным на production, но workflow ещё шесть минут проверял корневой адрес во время холодного запуска Next.js и завершился красным. Через минуту тот же production отвечал, а браузерная проверка уже открывала правильную карточку Project. Красный статус описывал прогрев сайта, а не отсутствие публикации.
- Branch `codex/fix-production-health-check-20261115`, deployment workflow only. После подтверждения active-release проверка обращается напрямую к публичной `/login` через лёгкий HEAD-запрос и допускает до 20 повторов с тем же ограниченным интервалом. Несовпадение release SHA по-прежнему остаётся блокирующей ошибкой.
- Проверка: production release `2946dfd` прочитан браузером; сценарий `Project → Выполненные проекты → тот же Project URL` прошёл, hash очищается при выходе и Project `Josh` снова открывается. Targeted deploy-health suite **3/3**, full suite **1188/1188**, workflow YAML, production `/login` probe и `git diff --check` проходят. Production workflow изменится только после review и main-only merge.

## 2026-11-15 — Deep-link карточки больше не остаётся за другим разделом (Codex, PR #527, published)

- Owner showed a production screen whose address was `#/order/om97ff0k1` while the visible module was «Выполненные проекты». Root cause: generic `selectAppView()` navigation changed only `state.view` and kept the previous deep-link hash. Returning to the same Project URL then emitted no `hashchange`, so the browser stayed on the wrong module even though the address claimed to be the Project card.
- Branch `codex/fix-stale-project-route-20261115`, existing legacy router only. Every generic top-level section now removes an incompatible deep-link with `history.replaceState`, preserving the canonical path and query. Canonical hashed sections (`#/service-pricing`, `#/projects`, `#/installer-operations`) keep their existing explicit routes.
- Added a regression that starts on `#/order/order_1`, opens «Выполненные проекты» and verifies both the visible view and URL become route-free. Opening the Project link afterwards therefore produces a real route transition.
- Verification: focused route/project/script suite **29/29**; full suite **1188/1188**; `pnpm typecheck`, production build (139 static pages) and `git diff --check` pass. PR #527 merged as `2946dfda8484d9724df1b32140a0975380d1da8d`; active-release and production browser verification passed on 2026-11-15.

## 2026-11-15 — Карточка проекта показывает весь расчёт услуги (Codex, PR pending)

- Owner: после PR #524 выбор быстрого/подробного расчёта жил только внутри окна направления, поэтому основная карточка проекта выглядела по-старому и не объясняла, из чего сложился проект.
- Branch `codex/project-card-service-workbench-20261115`, existing project card only; no second calculator, service directory, payroll or proposal source.
- Every service row now visibly shows status, material, calculation mode, volume and unit rate, client amount, assignee and installation date. The full rows stay on the main card before and after proposal acceptance instead of collapsing to a name-and-total shortcut.
- A pending sized service offers **«⚡ Быстро · общая площадь»** and **«▦ Подробно · комнаты и окна»** directly on the main card. For an existing sized line, «Настроить» opens that service's calculation editor inline in the same card. Quick mode keeps film + total sqft + price/sqft + total; detailed mode keeps the existing room/window measurement.
- Mobile layout at <=680 px uses two-column fact cards, stacks the calculation choice buttons and keeps the service action visible without hiding material, calculation, crew or date.
- Verification: full unit suite **1187/1187**, `tsc --noEmit` clean and production build clean after regenerating the local Prisma client; `node --check` and `git diff --check` clean. The existing production project was inspected read-only; the new UI is not in production until this PR is merged and the normal main-only release completes.

## 2026-11-15 — Project Calculator P0: быстрый и подробный расчёт по каждой услуге (Codex, PR #524)

- Owner: один Project может включать несколько плёночных услуг; для каждой услуги менеджер отдельно выбирает быстрый расчёт по общей площади или подробный замер по комнатам и окнам. Все услуги должны одновременно входить в расчёт проекта, материалы, зарплату и одно КП.
- Branch `codex/project-calculator-p0-20261115`, existing legacy CRM only; no parallel calculator, project, proposal, material or payroll store.
- Root cause fixed: a measured window used to suppress every `quickProjectLine` in the project. Quick lines are now service-scoped through `offeringMeasurementModes`; detailed windows replace only the quick line of the same offering. Mixed projects (for example Solar quick + Smart detailed) retain both services in `projectLines`, `orderRevenue`, material cost, installer pay, estimate snapshot and proposal.
- The direction window now asks per sized service: «Быстро · общая площадь» or «Подробно · комнаты и окна». Quick mode edits film, total sqft, price/sqft and client total in the same service card. Detailed mode reuses the existing Room → Window measurement editor and its service/room/window film inheritance.
- Project calculation shows combined detailed + quick footage and blocks approval only while a sized service has neither mode. Mobile layout at <=640 px stacks the quick service fields without horizontal scrolling.
- Compatibility: old historical quick imports remain active; legacy pre-mode quick rows retain their old behavior. No schema migration or production data rewrite.
- Verification: full unit suite **1187/1187**, `tsc --noEmit` clean, production build clean; GitHub CI `Test, typecheck, and build`, clean-database end-to-end gate, conflict radar and bridge all passed. Added mixed Solar quick + Smart detailed coverage for totals, material cost, installer pay and same-service replacement. Visual QA passed at 375, 390 and 430 px without horizontal clipping.
- Owner authorized publication on 2026-11-15. PR #524 is the reviewed release candidate; production publication proceeds from `main` only.

## 2026-11-13 — Ввод не слетает, снятие плёнки в «Общем», итог проекта вручную, бригада на весь проект (Claude, PR #512)

- Owner (iPad, evening of 2026-11-13): «заполняю данные — происходит обновление, и данные удаляются»; «снятие плёнки почему-то определилось как солнцезащитная — это услуга универсальная, спутник всех направлений… цена за sq ft и общая»; «внизу должно быть общее поле сумма, и её можно поменять»; «нужна возможность выбрать исполнителей на весь проект».
- Branch `claude/project-total-removal-live-update`, legacy CRM only (`rolanpro-crm-cloud.html`, `production-stages.js`):
  - **Typed data survives background redraws.** The page is rebuilt through `innerHTML`, so every render nobody asked for (5-minute mail poll, Zadarma/Twilio sync, lead polls, the 30 s remote pull) wiped values typed but not yet committed. New `renderBackground()` waits (retry every 3 s) while `userIsEnteringData()` — focus in a field with input in the last 20 s, or `formUnsavedFieldCount() > 0` within 5 minutes of the last keystroke; the data is already merged, only the redraw is postponed. Those callers now use it (`fetchCanonicalLeads` only for timer calls, `options.background`). `cloudUserIsBusy()` also counts unsaved fields and the open cashier layer, so a new release never reloads over them.
  - **Old film removal** (`syncOrderWindowRemovalService`): the auto row carries `serviceType: 'general_works'` and `projectLines` sends legacy rows there too, so it sits in «Общее по объекту», not in a phantom «Солнцезащитная». The row is `unitPriced` (work counted by area with its own rate): card and «Цена» step show and edit **$ / sq ft**, the sum follows the area, list price = `removalPricePerSqft()`, «вручную / ↺ прайс» work. Before, the «Сумма» field was overwritten by the next window sync. In the install window it is no longer labelled «Монтаж плёнки».
  - **Card lines show the rate**: «50 sq ft × $9.00 / sq ft · $450» (`projectLineRateText`).
  - **Editable project total** in the card footer (`projectTotalEditHtml`, `projectSetTotal`, `projectResetTotal`; stored only as the marker `o.manualProjectTotal`): a typed total moves every priced line by the same share — there is no second number beside the lines, so proposal, invoice and payroll read the same prices; the cents remainder goes to the largest window line. The price corridor binds managers, not the owner. «↺ вернуть цены» restores the prices from before the manual total (`o.manualProjectTotalBase`: every window's own rate and every row's price, custom work included; windows of one service keep their own rates; services awaiting scope approval are not touched — Codex review). Quick-entry rows are repriced too while the project has no measured windows (P2). Closed projects and roles without money keep the plain total.
  - **«👷 Исполнители на весь проект»** in «Назначить монтаж» (`installWholeProjectKey()` = `'*'`): one crew, date and note for every service not done yet, pre-filled from the first planned one; shown when 2+ services are open; each service can still be changed on its own.
- Verification: new `project-total-removal.test.ts` 13/13 (vm); `manual-price`, `service-progress`, `live-updates` updated and green; full suite — no failure that is not also on `main` in this sandbox (37 environment failures: no generated Prisma client). Browser check on a composed page with a mocked workspace API (Chrome, 1024×1366): removal lands in «Общее по объекту» and adds no measurement tab; rate arrows change the sum and survive a resize; total 711 → 1000 lands exactly and resets; a typed field survives a background render, a remote pull and a new release, which reloads only after the field is committed; whole-project assignment writes all three services.
- Not covered: nothing was tested on production data or on a physical iPad; a tab that iPadOS itself discards in the background still reloads (in-memory form state is not persisted); the manual total is not locked — adding windows changes it by their price.

## 2026-11-13 — Три производителя + линейка Rolan PRO из прайса (Claude, PR pending)

- Owner (price list PDF, 39 rows): «загрузи этот список; Джонсон, Мадико, Ролан ПРО — остальное удали, оставь как базу, чтобы могли достать; при выборе бренда подтягивается его список; по умолчанию Rolan PRO; приватная — это зеркальные плёнки, у каждой категории свои».
- Branch `claude/film-brands-rolanpro-list-20261113`, legacy CRM only (`rolanpro-crm-cloud.html`, `production-stages.js`):
  - `ROLAN_PRO_HOUSE_FILMS` → 83 catalog models under brand «Rolan PRO», one per shade (`film_rolanpro_*`), loaded once (`db._rolanProHouseCatalogV1`); existing fields are never overwritten. Shelves: privacy = mirror films (sputter, dual reflective, silver; «также в» solar) + blackout/whiteout; solar = nano-ceramic, carbon, dyed; protective = safety 2–12 mil, tinted safety, anti-graffiti; decorative = frost/matte («также в» privacy), interior, colour series. `filmCategory` holds the film category inside the direction. Roll sizes go to `rollWidthsIn`; the list price per roll is kept only as `supplierRolls` (shown to the owner in the model card) — purchase cost still comes from the warehouse receipt, retail/cost/installer fields stay empty. Supplier card: the existing NEXFIL vendor (warehouse/procurement only). VLT / IR are the supplier's nominal values (`specSource`).
  - `archiveNonCoreFilmBrands` runs once (`db._filmBrandCleanup20261113`, stores the result): every film whose manufacturer is not Rolan PRO (incl. Magnitronic, Rolan PRO MS/AR, unbranded/«Custom»), Johnson or Madico is archived, not deleted. Left in work and listed for the owner: films with rolls on the warehouse, linked to a service, used in a project, or added by hand. Non-film rows (removal, washing, silicone) are untouched.
  - Manufacturer switch (`filmBrandActive` / `filmBrandChipsHtml`): cashier film step, «Плёнка из общего списка» and «Склад → Все плёнки» open on Rolan PRO (or the manufacturer of the already chosen film), chips Rolan PRO / Johnson / Madico / Все; inside a manufacturer the cashier groups films by film category; a search looks through all manufacturers. With one manufacturer in the list no switch is shown.
  - «Склад → Все плёнки»: owner gets «🗄 Архив · N» (restore one film or a whole manufacturer) and «В архив» per film. Warehouse category shelves no longer list archived models unless rolls remain.
  - A bare shade/thickness model («20%», «4 mil») is labelled with its product name (cashier card, short label).
  - Follow-up the same day (owner, photo of «Склад → Плёнка → Солнцезащитная»: «и где тут фильтр по производителю, я же просил»): the same switch now sits on every warehouse category shelf (`renderFilmCategoryModels`, shares `state.inventoryFilmBrand` with «Все плёнки»); opens on Rolan PRO, search looks through all manufacturers. Test added to `film-brand-catalog.test.ts` (7/7).
- Verification: new `film-brand-catalog.test.ts` 6/6 (vm), `service-cashier.test.ts` 17/17 (new manufacturer test), legacy inline script and `production-stages.js` pass `node --check`; a vm simulation of a fresh database gives 83 added / 151 archived / live brands Rolan PRO, Johnson, Madico. Full suite in the cloud container: no new failures against `main` (the same 37 Prisma-client failures as before — engines cannot be downloaded there; CI runs the full build).
- Not covered: retail prices for the new models (services carry prices), technical passports, server `FilmCatalog` table (legacy workspace catalog only). Open question for the owner: the new models keep the names from the price list (Lux IR80, OnyVa IR90, Centurion…) — rename if clients must see other names.

## 2026-11-13 — Общий список плёнок + категории на складе (Claude, PR pending)

- Owner: «нужен общий список плёнок по категориям; у услуги (Black Silver) свой список — не могу выбрать из общего; нужна кнопка «выбрать плёнку из общего списка», а на складе — распределять плёнку между категориями».
- Branch `claude/film-general-list-20261113`: the window film select (manager and measurer) has «📚 Выбрать из общего списка…» — every catalog film grouped by category with search; a film of the window's category (main or «также в») goes straight onto the window even if the service links other films (shown as «· из общего списка»); a film of another direction moves the window when a service there sells it; otherwise the owner/manager adds the film to this category in one tap, a field user is asked to call the manager. Warehouse → Плёнка: «📚 Все плёнки · категории» — one list with the main category select and «+ Категория» chips (`extraCategories`), also on each model page; owner/manager only. Services without linked films now also offer films whose «также в» includes their direction.
- Codex review #509: a film whose «также в» is the window's category is treated as its own direction in the normal select too (no move, no rejection).
- Verification: full unit suite **1164/1164** (new `film-general-list.test.ts` 5/5), `tsc --noEmit` clean.

## 2026-11-12 — Плёнка у каждого окна + «клиент выберет на месте» (Claude, PR pending)

- Owner: «клиенты говорят: приезжайте с плёнкой, на месте выберем — сейчас не можем сформировать КП и внести размеры, система просит плёнку»; «на разных окнах может быть разная плёнка — на одном матовую, на другом Black Silver».
- Branch `claude/film-per-window-onsite-20261112` (`production-stages.js`): the window's film select also lists films of other directions (the window moves to that direction with a matching sized service, the measurer follows it) and «🎨 Клиент выберет на месте». The assigned measurer gets a price-free «Плёнка этого окна» select. On-site windows count as complete for the measurement; the measurement window asks for 2–3 films «которые везём» (★ recommended prices the KP; variants apply only to on-site windows); accepting the KP does not lock the on-site choice; badge «🎨 Плёнку выберут на месте · везём N» opens the chooser — the manager records the client's pick, windows get the film and the estimate is re-approved (timeline `film_chosen_on_site`). `proposal_sent` asks for the variants when an on-site window has no film.
- Codex review #508: changing the recommended film moves only on-site windows; a measurer's change invalidates (never re-approves) the estimate; a film of another direction moves a window only into a service that sells it (otherwise it is not offered); publishing the KP itself refuses an on-site choice with fewer than 2 films.
- Verification: full unit suite **1159/1159** (new `film-per-window.test.ts` 5/5, two string assertions updated), `tsc --noEmit` clean.

## 2026-11-12 — Plaud без платного Zapier: записи через почту (Claude, PR pending)

- Owner: «Zapier платный, не хочу постоянно платить, когда можно иначе — за диктофон уже плачу».
- Branch `claude/plaud-email-free-20261112`: recordings e-mailed to `info+plaud@rolan-pro.com` (Plaud app «Share → e-mail», or a free two-step Zapier zap Plaud → Gmail) are pulled from the connected Gmail (`fetchPlaudEmails`, query `newer_than:14d to:<alias>`, plain-text attachments = transcript) at most once a minute when a measurement window loads recordings, imported once (`gmail-<id>`) through the same matching. The webhook stays as an option. Control center hint shows the address.
- Codex review #507: pages through every matching message (skipping already-imported ids) and reads text attachments both by attachmentId and inline `body.data`.
- Verification: full unit suite **1154/1154**, `tsc --noEmit` clean.

## 2026-11-12 — Диктофон Plaud: разговор с клиентом заполняет проект (Claude, PR pending)

- Owner: pays for the Plaud AI dictaphone and wants it integrated — AI listens to the client conversation and fills the project.
- Branch `claude/plaud-transcripts-20261112`: `POST /api/webhooks/plaud` (Zapier «Transcript & Summary Ready» → bearer `PLAUD_WEBHOOK_SECRET`) stores each recording once in `activity_log` (`integration.plaud.recording`) and links it to a project only when unambiguous (project number in the title → client phone with one open project → the one project whose measurer pressed «Начал» at that time). `GET/PATCH /api/v1/plaud/recordings` for staff. The measurement window shows «🎙 Диктофон Plaud» (summary, full text, «Привязать сюда» for unmatched recordings) and «✨ Заполнить проект из разговора»: AI extracts only what was said; wishes/budget/timing go to the project note + timeline, dictated sizes become windows marked «сверить размер», after the manager confirms. Control center: «Диктофон Plaud» row. Docs: `docs/PLAUD.md`. Codex review #506: field employees (consultant/installer) read only recordings of projects in their field workspace and cannot relink; the unmatched inbox is owner/manager only; the block re-reads recordings once a minute so a late transcript appears without a reload.
- Verification: full unit suite **1152/1152** (new `plaud.test.ts` 9/9 incl. vm runs of the AI plan parser/apply), `tsc --noEmit` clean.
- To go live: Codex sets `PLAUD_WEBHOOK_SECRET` on the server; the owner creates the Zap (Plaud trigger → Webhooks POST) with the same secret. California all-party consent: ask the client before recording.

## 2026-11-12 — Замерщик: «Начал / Закончил» с учётом времени, кнопки под большой палец (Claude, PR pending)

- Owner: on arrival the measurer taps «Начал» and the system counts time (like TintWiz); when done — «Закончил»; the phone screen must work with one hand.
- Branch `claude/measure-visit-timer-20261112`: `production-stages.js` adds `o.measureVisit` (startedAt/By, finishedAt/By, minutes). «▶ Я на объекте — начал» is the measurer's primary card action for `measurement_scheduled` (opens the measurement window) and the first button of the measurement footer; only the assigned measurer, a manager or the owner can start; a second tap never restarts the clock. Starting accepts the task, writes `measure_visit_started` to the timeline and sends the manager an in-app notice. While on site the footer shows «⏱ На объекте с 10:32 · 14 мин» (refreshed every 30 s while the window is open). Every hand-in path (measurer «✓ Закончил — сдать замер», manager «Замер готов», old studio finish) stamps the end and writes «Замер закончен · на объекте N мин» to the timeline. On phones the footer stays sticky at the bottom with 52 px buttons.
- Verification: full unit suite **1142/1142** (new `measure-visit.test.ts` 4/4 incl. vm runs; the measurement-window assertion updated for the new label), `tsc --noEmit` clean, `node --check` both legacy scripts.

## 2026-11-12 — Касса: «Клиент выберет» с выбором позиций (Claude, PR pending)

- Owner (screenshot of the cashier «Плёнка и допы»): besides «Уточнить на замере» the manager needs «клиент выберет» and must be able to choose which films the client will choose from.
- Branch `claude/cashier-client-chooses-20261112`: the film step shows «Уточнить на замере», then «Клиент выберет» (when the service has ≥ 2 films). In «Клиент выберет» mode the film cards become toggles marked ★ / B / C (max 3, first = recommended); «Добавить в проект» stays disabled until 2 are marked. Intake: stored as `state._newOrderFilmVariants` → `o.filmVariants` + `filmChoicePending` on create; the service row says «клиент выберет: A / B / C». Existing project: written straight to `o.filmVariants`. Opening the KP wizard puts the recommended film on measured windows without a film (`projectFilmVariantsEnsureWindows`), so the KP variants from #503 work without extra clicks.
- Verification: full unit suite **1138/1138** (film-variants 7/7; mobile-flow grid assertion updated for the new card order), `tsc --noEmit` clean, `node --check` both legacy scripts.

## 2026-11-12 — «Клиент выбирает плёнку»: 2–3 варианта плёнки в КП (Claude, PR pending)

- Owner: clients are often offered several films with different light transmission and decide later; this must be a visible stage, and the measurement is saved without a final film.
- Branch `claude/film-variants-kp-20261112`:
  - `production-stages.js` (functions only): «Варианты плёнки — клиент выбирает» block in the KP wizard compose step. The manager marks up to 3 films (candidates = films allowed by the measured windows' services, else the project's film category). The first is recommended: it goes onto windows still without a film, so estimate/revenue/production stay on real numbers. `projectFilmVariantsApply` replaces the KP film lines of those windows with one line per variant (`dynamic_fields.choice_group = film_variant`, catalog id, VLT, window ids), recommended pre-selected at the approved estimate price; alternatives follow the KP's client-product rule scaled by the same factor. `premiumApplyClientOptions` («Забрать выбор клиента», also run quietly on proposal refresh) now calls `projectApplyClientFilmChoice`: the chosen film goes onto the same windows, the estimate is re-approved, a timeline entry is written. Status badges «🎨 Клиент выбирает плёнку» / «📐 Плёнку выберет замерщик» next to every order status badge.
  - Server: `publishLegacyProposal` keeps exactly one selected line per choice group and counts it in the scope total; `updatePublicProposalSelections` enforces one-of per group after the client's update (the line just picked wins; unticking the last brings back the first) and names the chosen alternative in the manager notification.
  - Client KP page: choice-group lines render as radio buttons «Выбрать этот вариант».
- Codex review #503: manager can change the recommended film until the client decides («☆ рекомендовать»: windows on the old recommended film move to the new one, estimate re-approved). Per-variant client comments not added — the KP page already has the client message field for that.
- Verification: full unit suite **1137/1137** (new `film-variants.test.ts` 6/6 incl. vm runs of the pricing and the client-choice sync; one existing assertion updated for the scope total), `tsc --noEmit` clean, `node --check` for both legacy scripts.
- Not covered by this PR: a separate pipeline status (the stage is a badge on top of `proposal_sent`); automatic pull of the client's choice without opening the project (the manager notification says to press «Забрать выбор клиента»).

## 2026-11-12 — Проект из лида с направлением, плёнку выбирает замерщик (Claude, PR pending)

- Owner: a manager cannot know the film when creating a project — today the cashier forces direction → line → film. A lead from an ad (e.g. solar) must become a project with that direction automatically; consultation and measurement follow; the measurer picks the film on site. Next steps agreed (separate PRs): «Клиент выбирает плёнку» stage with 2–3 film options in the proposal; one-hand measurer screen with «Начал / Закончил» timing; AI voice recorder (with explicit client consent — California all-party consent) and spoken sizes; native iPhone LiDAR app later.
- Branch `claude/lead-direction-projects-20261112`, legacy CRM only:
  - `leadServiceDirectionId` reads the service answer from the lead notes (Meta form answer, Messenger/website `Service:` line; the explicit service line wins over the campaign name) → smart / protective / privacy / decorative / solar. `convertLeadOnce` now stamps `serviceType`, `serviceTypes`, `leadIntentServiceType/Label`, workflow, direction tag and `filmChoicePending: true` (previously every lead project was a bare `serviceType: 'film'`).
  - `autoCreateDirectionProjects` (owner/manager tab, every 60 s + 4 s after load): canonical `NEW_LEAD`, unclaimed, from Meta form / Messenger / website, with a phone, a recognised direction and at most one matching client → project created silently through the existing claim → save → confirm → close path (one project per lead even with several tabs; rollback on failed save). Anything ambiguous stays in «Новые лиды».
  - New-project form: the cashier offers «Уточнить на замере — только направление» at the line step (intake only, not for general works). The project is created with the direction and `filmChoicePending: true`, without `offeringId` — the same shape lead projects already had.
- Verification: full unit suite **1131/1131** (new `lead-direction-projects.test.ts` 4/4, one existing creation test updated for the intended direction-only path), `tsc --noEmit` clean, legacy inline script passes `node --check`.

## 2026-11-10 — Verify automatic Meta intake with optional email (Codex, PR #501)

- Task branch `codex/meta-delivery-coverage-20261110`, based on `37980fb`. The owner asks how a submission without email can be proven to arrive automatically.
- PRs #499 and #500 are merged and active in production with the six approved forms. Their CI, TypeScript, build and independent reviews passed. Both deployment workflows failed their final external HTTPS probe despite direct release/process/HTTPS checks passing.
- Existing delivery is signed Meta `leadgen` webhook → provider retrieval → canonical PostgreSQL lead and receipt → existing first touch. There is no Meta polling/backfill scheduler or durable transport queue. The control center reports configuration and received lead age/count, which cannot detect a webhook that never arrived.
- Guarded disposable-database coverage now exercises the signed receiver and importer for omitted, blank, empty-array and unanswered email. Provider calls are mocked and welcome SMS is disabled. Concurrent callbacks and a signed committed retry retain one lead/receipt/attribution/manager notification, preserve staff notes and consent, and create no conversions. A tampered body fails before Graph or lead creation. Fixture cleanup includes notifications.
- Both CI jobs passed for initial head `8c40d5e`, including 1127 offline tests, TypeScript, production builds and all 23 disposable-database lifecycle tests. Independent Claude review found a fixture notification assertion/cleanup gap, corrected in the follow-up. The final published head requires fresh CI and independent review before merge.
- Automatic production transport was independently verified on active release `37980fb`. One approved synthetic regular lead with valid email was created at 21:59:25 UTC and its canonical receipt committed at 21:59:30.599 UTC without manual replay. Name/phone/email/ZIP/service and provider timestamp matched, with one lead/receipt/touchpoint/notification, UNKNOWN consent, marketing ineligible, and zero conversions/consultations. The app is Published and its Page `leadgen` callback points to the existing CRM route.
- Evidence remains distinct. The weekend synthetic enquiry was created before #500 and recovered by signed replay after the unanswered `inbox_url` parser repair. Its earlier callback failures were observed by time, without per-event body logs. An independent native regular preview submission with populated email remains read-only and has no exact CRM row; its missing delivery cause is unknown. Blank-email API encodings were rejected before creation. The owner confirmed native iPhone Continue with blank email, and the full email-free persistence path passes the disposable fixture; live automatic receipt of an actual blank-email enquiry remains unobserved. The two approved synthetic creations are now consumed.
- At 22:05:47 UTC, a complete read of both final forms returned two regular submissions and one weekend submission, with zero genuine blank-email enquiries containing a phone. No further test creation is authorized by the consumed two-lead budget.
- Next actions: finish final-head review/CI and safe merge. Automatic transport is verified for one synthetic enquiry with email on `37980fb`; email-free persistence is verified with provider fixtures in the disposable database. The earlier replayed weekend enquiry and missing native preview row remain transport discrepancies with the limits above. No new runtime scheduler is included. Preserve the existing owner submission read-only and keep private lead IDs/contact evidence outside Git.

## 2026-11-10 — Unanswered Meta system fields (Codex, PR #500)

- Branch `codex/meta-unanswered-system-fields-20261110`, based on merged PR #499 (`24c0085`).
- Live verification found a Meta test lead with the system field `{ name: "inbox_url" }` and no `values` property. The exact provider shape fails the current parser with `invalid_fields`; the synthetic enquiry has no CRM record yet.
- Narrow fix: optional `email` and `inbox_url` may omit their answer. Required/other fields, duplicates, non-array answers and multiple answers retain strict validation. Regression and disposable E2E fixtures include the unanswered system field.
- Verification on code commit `8cc9b4b`: 1127 offline tests, TypeScript, production build and both CI jobs passed. Independent Claude Opus5.5 review returned `NO_FINDINGS` (session `c1e0b5d6-b536-4a07-b2ee-2e2717af5a7a`). The final handoff-only commit must complete CI before merge.
- The campaigns chat holds ad assignment and owns form/UI validation. Meta's API rejects question `optional`/`is_optional` fields, while saved form previews and the test renderer disagree about blank email. This parser repair does not prove customer-facing optional-email behavior.
- Next actions: independent review and CI, safe merge/deployment, then process the exact existing approved test lead and verify CRM mapping, consent and conversion counts. Test creation stays within the two approved submissions; production/test records remain outside Git.

## 2026-11-10 — Existing Meta forms with optional email (Codex, PR #499)

- Branch: `codex/meta-contact-preferences-20261110`, based on `efb5e9d`.
- Final owner scope: restore each pre-today form, including its original service choices and required name/phone/ZIP; only email becomes optional. Earlier preference, two-field and nameless proposals are superseded. All related SMS/Worker/name changes were removed from the final diff.
- Minimum intake fix: treat an empty optional-email values array as absent email, alongside existing omitted/blank handling. Other empty fields, duplicate fields, non-array values and multiple answers retain strict validation. Existing provider deduplication, consent, SMS and CallRail CAPI behavior remain.
- Coordination: PR #493 owns Messenger handoff and has no remaining code overlap. The campaigns chat owns form publication/ad assignment and the two approved synthetic submissions; none were submitted here.
- Verified final forms: regular `2548967978927243` (19:54:40 UTC) and weekend `2566162043862965` (19:57:27 UTC). Live Graph comparison confirms each original service key/label/options unchanged; native contacts are ordered `full_name`, `zip_code`, `phone_number`, `email`, then Meta's system `inbox_url`. The campaigns chat verified name/ZIP/phone required and email optional in the builder. Both final IDs join the four existing IDs; all interim IDs are excluded.
- Verification: 1126 offline tests, TypeScript and production build pass. Exact code commit `e6e7412` passed both CI jobs, including clean-database E2E and desktop/mobile gates. Independent Claude Opus5.5 review: `NO_FINDINGS` (session `2ed829e8-3648-4947-a23f-5938738850fa`). Optional-email tests preserve name/phone/ZIP/service; E2E disables welcome SMS. The final configuration commit must also pass CI before merge.
- Release path: reviewed PR #499 → successful main CI → automatic production deployment → active-release/process/HTTPS/Meta-route readback → campaigns chat's two approved synthetic tests and final ad assignment. No deployment or live lead receipt is claimed by this pre-merge entry.

## 2026-11-08 — Центр управления: проекты, деньги, агенты + правила совместной работы Claude и Codex (Claude, PR pending)

- Owner: control from the phone — project cards and money inside the CRM control center; Claude and Codex must work together, see the same projects, not redo or block each other but complement each other.
- Done on `claude/control-center-ops-agents-20261108`:
  - `src/features/owner/control-center-ops.ts` — read-only summary of the working CRM (`LegacyWorkspace.payload.orders` + `clients`): active projects by five stages with cards (client, №, status, install date, total/balance, deep link `/legacy-crm#/order/<id>`), installs in the next 7 days, receivables, money received in 30 days, top debtors. Amount comes **only** from the approved estimate `projectEstimateSnapshot.revenue`; accepted projects without one are counted separately («долг не посчитан»), never guessed. Cancelled orders and unconfirmed historical drafts are excluded, same rule as the CRM.
  - `getControlCenterOps()` in `control-center.ts` selects only `payload->'orders'` and `payload->'clients'`, 5 s timeout, 60 s cache — the page does not load the whole workspace on each refresh.
  - `src/features/owner/control-center-agents.ts` — «Агенты: кто что делает»: open PRs grouped by branch prefix (Claude / Codex / others), stale after 14 days, `conflict-risk` and `owner` labels; GitHub REST, 5 min cache, optional `GITHUB_READ_TOKEN`; keeps the last good picture if GitHub is down.
  - Page `/owner/control-center`: money tiles, stage board (horizontal swipe on phone), installs/debtors lists, agents block; existing service statuses and project map unchanged.
  - `.github/workflows/agent-conflict-radar.yml` + `scripts/agents/conflict-radar.mjs` — on PR updates and every 6 h: finds open PRs editing the same files, sets/removes `conflict-risk`, leaves one updatable comment on the triggering PR (🔴 hot files: legacy CRM HTML, Prisma schema, package files). `PROJECT_STATE.md`/`DECISIONS.md` overlaps ignored. Read-only on code, no merging or blocking.
  - `.agents/PROTOCOL.md` → «Совместная работа без столкновений» (open PR = claim, check before starting, hot files in turn, never touch another agent's branch, cross-review, stale PR handling); exceptions to the hard rule come only from the owner and still require Codex review after. `AGENTS.md` summary added.
- Finding (dry run of the radar on 2026-11-08): 52 open PRs, 34 without movement > 30 days; 15 of 18 active PRs edit `private/legacy/rolanpro-crm-cloud.html` — this single file is the main collision point between agents.
- Verification: new tests `control-center-ops.test.ts` 5/5 (incl. Stripe and per-service dates), `agents/conflict-radar.test.ts` 4/4, existing `control-center.test.ts` 6/6; `tsc --noEmit` shows no errors in changed files (Prisma client cannot be generated in the cloud container — engines download 403; CI runs the full build).
- Codex review (PR #491) found 4 issues, all fixed in the same branch: automatic Stripe receipts (in `o.paid`/`o.stripe`, not in `o.payments`) now count in paid and «получено за 30 дней»; upcoming installs use per-service `serviceSchedules` (project date only for older projects; a multi-day service under way counts from today); radar removes `conflict-risk` from PRs that went stale and keeps the explanatory comment on every overlapping PR, not only the triggering one.
- Second review round: radar also runs when a PR closes (partner freed at once); staleness is measured by the head commit date and marked with a `stale` label (14 days, same as the control center) — the radar's own labels/comments bump `updated_at`, so `updated_at` is only a fallback before the radar's first run.
- Third review round: «Монтажи на неделю» lists only confirmed installation statuses (draft plans on `proposal_accepted` stay hidden, as in the CRM calendar); the day boundary is midnight in Los Angeles even on a UTC server; staleness is commit-date only, also for the PR that triggered the run.
- Fourth review round: older orders with only `o.paid` + `paidAt` count in «получено за 30 дней»; LA midnight uses the offset at midnight (correct on DST switch days); a PR that goes stale gets its live conflict comment replaced with a stale notice.
- Fifth review round: an unrelated earlier card payment of the same amount no longer hides a later Stripe receipt (superseded in round 8); when GitHub fails, the agents block keeps the last rows but says they are not live and shows their time.
- Sixth review round: same for project/money numbers — on a database error the last snapshot stays but the page shows «Цифры по проектам не живые» with its time.
- Seventh review round: a missing `primary` workspace row is an error («Рабочая CRM не найдена в базе»), not zero projects and $0.
- Eighth review round: unrecorded Stripe = what `o.paid` holds above the itemized lines (capped by the Stripe amount) — the CRM's own books instead of an amount/date guess; the radar checks every stale PR's comment, so a failed update is retried.
- Next: re-review and merge; owner decision on closing the 34 stale PRs (list in control center «Агенты»).

## 2026-11-07 — Хранилище фото и видео в оригинале (DigitalOcean Spaces) + резервные копии (Claude, PR pending)

- Owner: photos and videos cannot be uploaded to projects; quality must stay original so the files can feed the content factory; do not disrupt working processes. Cause found in code: legacy order photos were base64 inside the order JSON with a 2 MB limit and image-only input.
- Done in DigitalOcean with owner approval: bucket `rolanpro-media` (sfo3, CDN, $5/mo, private listing, CORS for the CRM origin); weekly automated droplet backups enabled for `sf` (Sunday 0:00–4:00 PT, 28-day retention, $3.60/mo). Droplet is 2 GB / 60 GB SFO2 — resize to 4 GB planned at night.
- Code on `claude/media-storage-20261107`: `src/lib/storage/spaces.ts` (SigV4 presign verified against the AWS reference example, safe keys), routes `/api/v1/files/{config,upload-url,view}`; legacy order/window photo inputs upload originals directly (photos + video) with a progress line, keep a small preview in the order, play video and download the original in the lightbox, AI size reading uses the original. Falls back to the old behaviour until `SPACES_ACCESS_KEY` / `SPACES_SECRET_KEY` are set (see `docs/MEDIA_STORAGE.md`). Control center now checks the bucket live and shows backups as enabled.
- Verification: full unit suite **1108/1108**, `tsc --noEmit` clean, legacy inline script passes `node --check`. Blocker: the bucket access key must be created and placed in server env by the owner or Codex (Claude does not type secrets into fields).

## 2026-11-07 — Центр управления владельца `/owner/control-center` (Claude, PR pending)

- Owner: one control center inside CRM for the whole RolanPRO ecosystem — every service with a live works/broken status, links, responsible person, project map, reachable from any device; must not slow the CRM.
- Done on `claude/control-center-20261107`: `src/features/owner/control-center-core.ts` holds the registry (20 services in 6 groups + 8 projects; names, links, owners, statuses only — no secrets) and pure status helpers. `control-center.ts` runs live server-side checks in parallel with a 5 s timeout each and a 30 s cache: server disk/memory/load (`statfs`, `os`), PostgreSQL latency, release SHA, Meta form intake (config + last lead / 7-day count), Messenger worker liveness (expects 403 without verify token) + last chat lead, welcome SMS last success/failure, Twilio 7-day delivery share, Gmail connection/sync error, env presence for Zadarma, marketing email, Stripe, Zelle, Google Ads, AI keys, and HTTP pings of rolan-pro.com and the legal pages. Manual entries record known gaps: no automatic DB backups; photos stored inside order data with a 2 MB limit and no video upload.
- Page `app/owner/control-center/page.tsx` (owner-only, mobile-first, auto-refresh every 60 s): totals, "что требует внимания", grouped service cards, project map. Owner-only "Центр управления" link added to the `/legacy-crm` sidebar. **Moved to `/legacy-crm/control-center` on 2026-11-08** — every `/owner/*` path is redirected to `/legacy-crm` by `canonicalRolePath`, so the first route was unreachable.
- Verification: full unit suite **1106/1106**, `tsc --noEmit` clean. Next: file storage (DigitalOcean Spaces with direct uploads) — needs the owner logged into DigitalOcean.

## 2026-11-07 — Лид из рекламы: бот не переспрашивает, SMS «спасибо за интерес», ночной сценарий (Claude, PR pending)

- Owner showed a live Messenger chat (lead from a Meta instant form, commercial, 9 windows, old film peeling): the bot ignored the form data that Meta posts into the chat, sent two first replies, asked the same questions twice, and ended with «I couldn't load an available time». Owner: the form already discloses AI, so the bot must not announce it; a new lead with a phone must get a "thank you for your interest" SMS; at night the SMS should politely ask when a manager may call.
- Worker (`integrations/facebook-messenger-worker`): `parseLeadFormMessage` reads the instant-form summary (name, phone, email, ZIP, service, property) into lead state; ZIP now satisfies the area requirement for booking. Every model call gets a non-overridable `CONVERSATION_RULES` block and a "facts already collected — never ask again" block. Rules: do not volunteer being AI, answer honestly if asked directly, never claim to be human; acknowledge specifics; ask for photos on replacement jobs; ZIP/area mismatch → ask the street address once; book in 2–3 messages; never mention systems or errors. Same-delivery messages are merged per sender and separate deliveries within 2.5 s are debounced through KV, so the customer gets one reply. Photo attachments are no longer dropped. Every former «couldn't load» path (no slots, CRM error, assistant error, booking error) now saves the lead and asks when to call; the reply is captured as `callback_time` and sent to CRM. After a booking the bot asks for the street address (if missing) and photos.
- CRM: new `src/features/sales/lead-first-touch*.ts`. New Meta form leads and new Messenger leads with a phone get one welcome SMS (idempotent via `lead.welcome_sms` activity). Office hours Mon–Sat 8:00–18:00 PT → "manager will call you shortly from (424) 325-0512"; after hours → "office is closed, what time tomorrow/today/Monday is best to call?"; Messenger variant promises nothing the bot is arranging. Every message ends with "Reply STOP to opt out". Meta form leads also create a manager notification ("позвонить сейчас" / "нерабочее время"). Inbound SMS replies from a recently welcomed lead create a `lead.sms_reply` activity and a manager notification. Messenger `callback_time` creates a "Перезвонить" notification. Failed SMS never rolls back a lead; it logs and notifies the manager. Kill switch: `LEAD_WELCOME_SMS_ENABLED=false`.
- Verification: full unit suite **1100/1100**, `tsc --noEmit` clean (Prisma client generated with `--no-engine` in the cloud container; production build not run locally because Prisma engines cannot be downloaded here — CI runs it).
- Not done / blockers: (1) the Worker is a separate Cloudflare release (`npx wrangler deploy` from `integrations/facebook-messenger-worker`) — merging does not update the live bot; (2) SMS delivery depends on the Twilio sender being verified (toll-free/10DLC) — check the first `lead.welcome_sms` activity in production; (3) the root cause of the live «couldn't load» (slots/CRM error) still needs the Worker logs (Cloudflare → rolanpro-bot → Observability) — the customer no longer sees it either way.

## 2026-11-07 — Деплой врал про ошибку: проверка доступности без повторов (Claude, PR pending)

- «Deploy production» падал 20 раз подряд с последнего успешного прогона 2026-11-05T02:44Z, всегда на шаге «Wait for server deployment». Разбор логов: шаг сначала сверяет SHA в `/home/runcloud/.rolanpro-crm-active-release` и только при совпадении делает контрольный запрос. В логе `curl: (28) Connection timed out after 15002 milliseconds`, exit 28 — то есть релиз уже был активен на сервере, а упала единственная проверка доступности. Код доезжал, индикатор был красным, и «деплой упал» перестало что-либо значить.
- Done on `claude/deploy-health-retry` (`.github/workflows/deploy-production.yml`): после совпадения SHA шаг печатает, что релиз активен, затем проверяет доступность до 12 раз с `--max-time 30` и паузой 15 с (до 6 минут на прогрев холодного Next.js). Два исхода теперь различаются текстом: «релиз активен, но сайт не отвечает — код задеплоен, разбираться с доступностью» против «релиз так и не стал активным».
- Verification: `deploy-health-check.test.ts` 3/3 (новый), `meta-lead-ads-deploy.test.ts` 1/1, YAML парсится. Правка только в workflow и тесте, кода приложения не касается. Next: ревью и merge; отдельно остаётся выяснить, почему сайт не отвечает за 15 с после перезапуска — нужен доступ на сервер.

## 2026-11-07 — Почта удалённого сотрудника: объяснить, а не отшивать (Claude, PR pending)

- Owner: «удаляю сотрудника, потом завожу нового с той же почтой — CRM пишет, что сотрудник с такой почтой есть, но я же его удалил». Удаление архивирует аккаунт вместе с историей работ (см. `safe-delete.test.ts`), поэтому почта остаётся занятой — поведение верное, а сообщение об этом молчало.
- Done on `claude/team-archived-email-hint` (`src/features/team/service.ts`): `emailTakenMessage(existing)` — обе проверки почты (`createTeamMember` и смена почты в `updateTeamMember`) читают `is_active` и называют сотрудника по имени. Для отключённого: «занята сотрудником «X»: он отключён и лежит в архиве вместе со своей историей работ… Восстановите его в разделе «Архив сотрудников» или заведите нового с другой почтой». Раздел «Архив сотрудников» с восстановлением уже существует, UI не менялся — `app/api/v1/team/route.ts` отдаёт `error.message` как есть.
- Verification: `archived-email.test.ts` 3/3 (новый) и `safe-delete.test.ts` 4/4. Полный прогон в облачном контейнере 931/962 — 31 падение одинаковые, `@prisma/client did not initialize`: `prisma generate` не проходит, `binaries.prisma.sh` недоступен из контейнера. Падают файлы, которых правка не касается (google-ads, gmail, zadarma, twilio). `npm run typecheck` по той же причине даёт «implicitly any» в `operations-agent` и `reference/pricing` — не в изменённых файлах. Next: прогнать полный набор и сборку там, где Prisma ставится, затем ревью и merge.

## 2026-11-06 — Preserve the approved Meta form list across deployments

- Task owner: Codex, branch `codex/meta-form-allowlist-20261106`, based on `origin/main` `6804d210240296ee751586a0daf2b7208015bd3e`. The owner requested a PR after the deployed protected setting was found to contain only the oldest form.
- The deployment workflow now versions the four approved public form IDs: `1126644350232479`, `1805660454094850`, `2227922148076022`, `1330965225736016` (weekend Quote + Chat). The app credentials and Page ID use the existing protected settings. Counting only those four settings preserves the all-absent skip and partial-config rejection.
- The regression failed against the old workflow and passes with this fix. It runs the generated remote script against a disposable local environment file, verifies all four saved IDs, preserves unrelated configuration, checks mode 0600, and retains the secret-quoting checks. Full unit suite **1084/1084**, TypeScript, production build and `git diff --check` passed locally.
- Runtime was separately repaired and verified earlier with these four IDs. This branch's deployment fix awaits PR review, published-head CI, merge and deployment. Full weekend-form import still requires a genuine enquiry. Next: review this PR, then follow the separately authorized release workflow and verify the deployed form list.

## 2026-11-07 — КП клиента: оплата картой — одна главная кнопка (Claude, PR pending)

- Live check of #479 in the browser pane: the payment block is now readable. Remaining snag — after choosing the card the card showed a big «Selected» button and the actual way into Stripe as a small «Continue to secure payment» link beside it.
- Done on `claude/proposal-card-pay-button`: when the card method is selected and a Stripe link exists, the «Selected» button is hidden and the link becomes the main navy button «Pay $X by card →» / «Оплатить $X картой →» (`.proposal-pay-link`). Zelle and bank transfer unchanged.
- Note: the browser pane showed the old CSS after deploy until a cache-busting reload — clients who opened the proposal earlier may need a refresh.
- Verification: `public-payment-styles.test.ts` 2/2; `tsc --noEmit` clean for the component.

## 2026-11-06 — КП клиента: блок оплаты был почти невидим (Claude, PR pending)

- Owner asked to see the proposal the way the client sees it. In the built-in browser the «Payment» and «Warranty» sections after the document rendered as pale text and unstyled buttons: `PublicPaymentOptions` / `PublicWarrantySummary` use `proposal-section`, `proposal-section-kicker`, `proposal-payment-section` classes that no stylesheet defined, so they inherited the landing page's light `--ink` on the light `#f2f5f7` shell.
- Done on `claude/proposal-payment-visible` (`app/proposal-premium.css`): the sections get the document's width, ink, kicker, headings and muted copy; option cards are white paper with the document border; buttons are the blue `accent-button` style, disabled ones grey with `cursor: not-allowed`; warranty lists inherit ink.
- Verification: `public-payment-styles.test.ts`; live check in the browser pane after deploy.

## 2026-11-06 — Быстрый ввод: прямые расходы проекта, подпись старшего (Claude, PR pending)

- Owner (screenshot): the senior's 10 % was not in the crew payout — because nobody was marked senior; and the one-screen form had no place for project expenses («аренда, доставка и ещё что-нибудь — списываем прямо в этот проект, так точнее»).
- Done on `claude/quick-entry-project-expenses`: form model `expenses[]` (`QUICK_ENTRY_EXPENSE_TYPES`: rent, delivery, gas, equipment, other; `quickEntryAddExpense/RemoveExpense/ExpensesTotal`, read via `qe-x{j}-type/label/amount`); block «Расходы проекта» under the services with quick «+ аренда / + доставка / + бензин / + оборудование / + другое»; the bill shows «Расходы проекта» and the preview margin subtracts them; `quickEntryCommit` writes them to `o.extraExpenses` as `projectDirect` (an explicit rent replaces the complexity default via `orderRentExpense`, gas via its own function, the rest through `orderManualExpensesTotal` — no double count); the crew line says «⭐ старшему +N %» when a senior is in the crew; «Как считает CRM» gained the row. `quickEntryLineCalc` already applied `installerSeniorFactor` — the owner's $750 case simply had no senior.
- Verification: `quick-entry-panel.test.ts` 24/24 (+1), supply-norms and no-film suites green; `node --check` both legacy files.

## 2026-11-06 — «Старший монтажник» как видимая роль (Claude, PR pending)

- Owner: «у нас нет роли старшего монтажника — как система поймёт, кто есть кто». The senior flag existed but nothing showed it.
- Done on `claude/senior-installer-role`: `teamIsSeniorInstaller`, `teamRoleName`, `installerPickLabel`; the team card role select has «Старший монтажник · +N % к доле» (`installer_senior` → role `installer` + `installerLevel: 'senior'`, server still gets INSTALLER); the new-member form has an «INSTALLER_SENIOR» checkbox mapped the same way (`collectTeamRoles` / `collectTeamSenior`); the team list shows «⭐ Имя» and the role name under it; crew pickers (quick entry, project crew, service schedule, assign modal) show ⭐ before the senior's name. Replaces the separate checkbox from PR #476. Pay formula unchanged: equal share + pct of it (owner confirmed 500 → 250/275).
- Verification: `staff-sms-notifications.test.ts`, `quick-entry-panel.test.ts` 26/26; `node --check` both legacy files.

## 2026-11-06 — «Старший монтажник» в карточке сотрудника (Claude, PR pending)

- Owner: «у нас нет роли старшего монтажника, которому 10 % начисляют от монтажного фонда». The role exists (`installerLevel: 'senior'`, `seniorInstallerBonusPct` 10 in «Ставки и расходы», `installerSeniorFactor` = own equal share + pct of it, 1000 → 500/550 per the owner's 2026-10-24 decision) but was invisible in «Команда»; nobody is marked senior on production.
- Done on `claude/senior-installer-in-team-card`: the owner's installer card shows «Старший монтажник · +N % к его доле» (`tm-edit-senior`), saved by `submitTeamMemberEdit`. Formula unchanged — the owner is asked whether the bonus is 10 % of his share (550) or of the whole installation fund (600).
- Verification: `staff-sms-notifications.test.ts` 3/3; HTML scripts `node --check`.

## 2026-11-06 — SMS-уведомления сотрудникам на телефон из карточки (Claude, PR pending)

- Owner: «у каждого сотрудника должна быть форма — телефонный номер в карточке, на него он будет получать уведомления; сейчас этого нет». The phone field already existed in the team card; notifications went only in-app and to Telegram (chat ID, which most staff lack).
- Done on `claude/staff-sms-notifications`: team card — «SMS-уведомления на этот номер» switch (`u.notifySms`, default on); `notifyStatusChange` — after in-app/Telegram, an SMS pass through the existing `sendSmsViaTwilio` (`POST /api/v1/integrations/twilio/messages`) to every recipient (manager, measurer, installers, owners) with a phone and the switch on, excluding the actor; `Promise.allSettled` in the background, result as timeline `sms_staff_sent` / `sms_staff_failed`; `options.skipSms` for callers that must not send.
- Requires Twilio env on the server (`TWILIO_ACCOUNT_SID`, token or API key, `TWILIO_FROM_NUMBER` or messaging service) — the route already exists for client SMS; without it the SMS pass records «не ушло» and nothing else changes.
- Verification: `staff-sms-notifications.test.ts` 2/2, `legacy-sms-ui.test.ts`, project-card/erp-integrity/estimate-workflow/service-progress 110/110; HTML scripts `node --check`.

## 2026-11-06 — Карточка проекта: один вход в замер, нижние секции убраны (Claude, PR pending)

- Owner: «сверху логика воронки кнопками сделана — зачем снизу дублировать, уберём»; and «Назначить замер» on top vs «Внести размеры» below confused the measurement step.
- Done on `claude/measure-one-entry`: `scheduleMeasurementPrompt` is the one measurement entry with two paths — «📐 Выезд замерщика» (the form) and «📏 Внести размеры сейчас» (→ `openManagerMeasureModal`); the next-step card says «Замер: выезд замерщика или размеры сейчас»; the stage button «Замер» opens the prompt until there are windows or a booked visit, then the measurement window. `projectFeedHtml` no longer renders the «Замер / Материалы / КП и оплата / Монтаж / Документы и история» sections; the feed is stage buttons → «Следующий шаг» + «До монтажа» → «Состав проекта» → document chips (incl. Invoice for money roles) → mobile receipt. `renderOrderCleanProgress` puts each step's summary on the button's second line (`metas`: consultation date; windows · sq ft or visit date; KP status; installation date; act signed; paid of total).
- Verification: `project-stages.test.ts`, `project-feed.test.ts` 11/11; `node --check` both legacy files; full `npm test` 905 pass / 36 env failures.

## 2026-11-06 — Карточка проекта: яркие этапы, компактный «Следующий шаг» и «Состав» (Claude, PR pending)

- Owner (screenshot): stage buttons looked pale/translucent; below them the old layout stayed — a full-width blue «Назначить замер» band, then «До монтажа», then a loose «Состав проекта».
- Done on `claude/project-card-color-compact` (CSS + one markup wrap): `.order-clean-stage-btn` — next = 10 % tint of its colour, done = 22 % tint with a dense border, current = fully filled with white text, disabled buttons keep colour; `.project-feed-top` grid puts «Следующий шаг» (compact row, 44 px action card, readable sub-line) and the collapsed «До монтажа» (`<details>`, ≤260 px, full width when opened) side by side, stacked on phones; `.project-feed-services` tightened — cashier map, direction tile, service rows and footer paddings reduced.
- Verification: `project-feed.test.ts`, `project-stages.test.ts` 10/10; `node --check` both legacy files.

## 2026-11-06 — Живое обновление замирало после первого сохранения (Claude, PR pending)

- Found while changing the tax profile on production: `cloudScheduleSave` never cleared `cloudSaveTimer` after the debounce fired, so `cloudHasPendingChanges()` stayed true for the rest of the session and `cloudCheckForUpdates` (#469) treated the tab as busy forever — no remote pulls, no release reload after the first save.
- Done on `claude/live-update-timer-fix`: the timer callback nulls the handle before `cloudPersist()`; `cloudPersistConfirmed` nulls it after `clearTimeout`. Test added to `live-updates.test.ts`.
- Verification: `live-updates.test.ts` 5/5; HTML scripts `node --check`.

## 2026-11-06 — Услуга по площади без плёнки: силикон, мойка, удаление (Claude, PR pending)

- Owner: «сделать 5 проектов с реальными данными и посмотреть, как сработают формулы». Dry run on production data in an in-memory sandbox (save disabled): five historical projects through the real `quickEntryNewOrder` → `quickEntryBuildLine` → `closeQuickProjectAsCompletedWith` → `orderPSS` → `projectProfitability` path. Film ×(1+waste), per-sq-ft installer pay from the service rate, 5 % manager commission, hired specialist as a direct expense, trims/delivery as manual expenses, fixed pool share by revenue and the tax reserve all came out as expected by hand.
- Found: a per-sq-ft service that is not a film («Силикон» $3/sq ft with a hired siliconist at $2/sq ft) could not be closed — `projectQuickCompletionIssues` demanded a film for every `unit === 'sqft'` line («не выбрана плёнка» / «ручную плёнку нужно привязать к складу»), and such a service was locked to one direction.
- Done on `claude/no-film-area-services`: offering flag `noFilm` (editor checkbox «Без плёнки — работа по площади (силикон, мойка, удаление плёнки)» under «Как считается»); `serviceOfferingNoFilm`, `projectLineUsesFilm`; quick-entry form shows «без плёнки · работа по площади» instead of the film select, commit and completion checks skip the film for such lines, the line carries `noFilm: true`; the project card material cell, cashier material card and measurement window check skip the film too; `serviceOfferingDirections` / «Также предлагать в направлениях» allow a no-film area service in any direction; `serviceOfferingPricingMetrics` treats its direct cost as complete (supplies + installer). Server: `noFilm` must be boolean, only with `unit: 'sqft'`, no `filmIds`; directions allowed for it.
- Verification: `no-film-area-service.test.ts` 3/3; `node --check` both legacy files; full `npm test` 902 pass / 36 env failures (baseline on main 900 / 38, DB/network suites).

## 2026-11-05 — Живое обновление CRM на телефонах + аудит экономики (Claude, PR pending)

- Owner: «когда мы вносим изменения, у сотрудников всё должно обновляться автоматически, без перебоев и зависов»; «проверь всю логику: цена → себестоимость (монтаж, материал, прямые расходы) → прибыль → минус налоги и постоянные → чистая прибыль месяца, чтобы не было кассового разрыва».
- Found: (1) the shared workspace was loaded once at boot — another employee's change reached an open tab only on reload or when the tab's own save hit a 409; a new code release reached a standalone PWA only on reload. (2) The default «Реклама» opex plan (category `marketing`) sat in `companyFixedMonthlyBurn` while every project already carries `orderAdAllocation` (marketingPct of last month's revenue) — advertising counted twice in net profit. (3) The tax reserve used only California 8.84 % / $800 — no federal corporate tax.
- Done on `claude/live-updates`: `src/features/legacy-crm/release.ts` (`currentReleaseId`: release dir sha on production, start stamp in dev); `GET /api/v1/legacy-crm/version` → `{ release, revision }` with no payload read; the served page carries `window.__ROLANPRO_RELEASE__`; the page polls every 30 s and on visibility/focus/online — a higher revision is merged with `mergeCloudWorkspaceSnapshots` and re-rendered in place (only when no unsaved local changes and no modal), a new release reloads the page only when the user is quiet (no modal, not typing 20 s, nothing unsaved; retried every 15 s). `companyFixedMonthlyBurn` excludes category `marketing`; `projectProfitTaxProfile` gets `federalRatePct` (21 for C_CORP, 0 for S_CORP), the reserve = profit before tax × (CA + federal) not below the annual minimum; fields in the project estimate and in «Общие ставки компании».
- Verification: `live-updates.test.ts` 4/4; project-profitability, overhead-by-revenue, service-rates green; HTML scripts `node --check`; full `npm test` 900 pass / 35 env failures as on main.

## 2026-11-05 — Склад: форма «Новая модель», полки, пустые записи; карточка проекта: этапы-кнопки (Claude, PR pending)

- Owner: «+ Добавить модель» silently created a blank catalog row (a dozen nameless «Приватная» rows on production); frost must sit on the Decorative and Privacy shelves; the project card header must be compact — the stage bar as a row of coloured buttons, each opening its own step window.
- Done on `claude/warehouse-model-form`: `addCatalogItem` → `openNewCatalogItemModal` (category, brand with datalist, name*, code, vendor, retail/cost/installer rate/waste, «также показывать в категориях» → `extraCategories`), `createCatalogItemFromModal` (duplicate warning). `catalogExtraCategories / catalogItemInCategory`: `catalogByCategory`, the warehouse category screen and «Принять рулон» suggestions (own category first, then the rest of the catalog) honour extra shelves. `blankCatalogItems / removeBlankCatalogItems`: owner button «Удалить пустые · N» on a category screen — only rows with no name, no rolls and no links from services/projects. Project card: `renderOrderCleanProgress` renders 9 stage buttons (`.order-clean-stage-btn`, states done/current/next/skipped, `--stage` colour), click opens the step (client, consultation prompt, measurement, proposal wizard, production workspace, schedule/installation prompt, act signature, payment, history) per role; `projectCardGateChecklist` is a collapsed `<details>` «До монтажа осталось · N шагов».
- Verification: `node --check` both files; project-stages, client-identity-fields, roll-receipt, reference-directory-stability green (ids renamed to `ncat-*` to keep the client-form guard); full `npm test` 896 pass / 35 env failures as on main.

## 2026-11-05 — Материалы услуги из любой категории каталога (Claude, PR pending)

- Owner: in «Услуги и цены» the material list of a service showed only films of its own category; frost (Decorative) must be linkable to a Privacy service. Decision recorded in DECISIONS.md (2026-11-05).
- Done on `claude/service-cross-category-films`: legacy page — `serviceOfferingDefaultFilmId`, `serviceOfferingAllowedFilmIds`, `toggleServiceOfferingFilm`, `setServiceOfferingDefaultFilm` accept any non-archived film; `projectOfferingAllowsFilm` = linked films (any category) or, without links, the own direction; the editor lists own-category films first and others under a collapsible «Из других категорий · N». Server `service-solutions.ts` — `filmMatchesDirection` accepts linked films, `filmAllowedForProject` = linked or own direction, default material only has to be linked. Tests rewritten to the new rule (service-solutions, service-solutions-policy, service-units).
- Verification: `node --check` HTML scripts; the three suites 44/44; full `npm test` 896 pass / 35 env failures as on main.

## 2026-11-05 — Расходники услуги: норма со склада на единицу (Claude, PR pending)

- Owner: «плёнка к услуге привязана — правильно; силикон к услуге „Силикон“ привязать нельзя; у каждой услуги должны быть свои расходники». A service now carries `supplies: [{ id, supplyId, qtyPerUnit }]` (warehouse supply + norm per service unit).
- Done on `claude/service-supply-norms` in `private/legacy/rolanpro-crm-cloud.html`: helpers `serviceOfferingSupplies / HasSupplies / SupplyCostPerUnit / SupplyItemsFor`, owner actions `add/update/removeServiceOfferingSupply`, editor block «Расходники со склада · норма на <unit>» inside «Состав услуги» (sized and size-free services alike). When norms exist they replace the hand-typed `materialCostPerUnit`: `serviceOfferingMaterialCost` (no snapshot → norm), `projectOfferingLine` snapshot, `serviceOfferingPricingMetrics`, and the price book shows the computed figure. Film-service lines get auto supply rows (`auto: true`) on offering/qty change in `projectEstimateUpdateQuickLine` and in the one-screen quick entry (`quickEntrySetLine`, `quickEntryBuildLine` keeps the flag); manual rows are never touched. Size-free services keep their cost through `serviceOfferingMaterialCost` so nothing is counted twice.
- Verification: `node --check` both files (HTML inline scripts extracted); new `service-supply-norms.test.ts` 4/4; quick-entry, project-estimate-workflow, service-units green; full `npm test` 896 pass / 35 env failures as on main.
- Next: owner sets norms in «Услуги и цены» (e.g. Силикон → туба/lft); add «Удаление старой плёнки» and «Мойка» services with prices; the warehouse «+ Добавить модель» form and multi-category films remain open.

## 2026-11-05 — Быстрый ввод в одно окно поверх исторической модели PR #458 (Claude, PR pending)

- Context: PR #458 (Codex, merged 2026-11-05 05:23Z) replaced the one-screen panel from PR #460 with «header → draft → project editor». The owner asked for the one-window flow back («одно окно»): services with «+ услуга», each with its own date, crew or hired specialist, and warehouse supplies.
- Done on `claude/quick-entry-one-screen`: `renderQuickEntry` is the one-screen form again (header incl. surveyor + actual survey date, service cards, project bill, month table grouped by project and expandable to services, right column with «Как считает CRM» and «Проверка формул»). `quickEntryCommit` builds the order with the shared `quickEntryNewOrder` skeleton (extracted from `quickEntryCreateDraft`, which stays as the «только черновик без услуг» path), one line per service via `quickEntryBuildLine` (film services → `quickProjectLine` with catalog film; size-free → `projectOfferingLine`), hired specialist → `subcontractor` direct expense with `lineId`, then runs `projectQuickCompletionIssues` and closes through `closeQuickProjectAsCompletedWith` — the closing body extracted from `closeQuickProjectAsCompleted` (the button handler now reads the form, confirms and calls it). A manager saves a draft; only the owner closes. `projectQuickCompletionIssues` accepts a line whose only executor is a hired specialist (`subcontractor` expense with that `lineId`).
- Verification: `node --check` production-stages.js and the extracted inline scripts of the HTML; `quick-entry-panel.test.ts` 23/23 (new one-screen test added, draft/editor tests kept); `project-estimate-workflow.test.ts` 48/48 (closer test reads both halves); full `npm test` 892 pass / 35 fail — the same 35 environment failures as untouched main.
- Next: merge, deploy, enter a real multi-service project on production; then «расходники к услуге» (service supply norms in «Услуги и цены»).

## 2026-11-04 — Быстрый ввод: проект из нескольких услуг (Claude, PR #460)

- Task owner: Claude, branch `claude/quick-entry-multi-service`, PR #460, rebased on `origin/main` `2c39c72`. Owner request (2026-11-04): the existing `⚡ Быстрый ввод` section (PR #450) must take one project with any number of services via «+ Добавить услугу»; each service carries its own work date, its own installers (or a hired specialist with a fixed amount), its own supplies from the warehouse; the project total, payroll and margin are assembled from the lines. Visual approved on the Design canvas «Карточка проекта RolanPRO — варианты», artboard QUICK-2.
- Implemented only in `private/legacy/production-stages.js` (quickEntry* functions) and `.qe-*` CSS in `private/legacy/rolanpro-crm-cloud.html`. Form state is `form.lines[]` (`quickEntryNewLine`, `quickEntryAddLine/RemoveLine/SetLine`, `quickEntryAddSupply/RemoveSupply`); `quickEntryCommit` writes one project with one `quickProjectLine` per service (`startDate/endDate/installerIds/supplyItems` — the fields the project card and payroll already read), package parts once per service, a hired specialist as a `subcontractor` direct expense, `serviceTypes` = all directions, `createdAt` = first date, close date = last date. `quickEntryLineCalc` previews a line through `installerRateForQuickLine`, `installerSeniorFactor`, `warehouseCatalogCostPerSqft` and supply `costPerUnit`; the committed figures still come only from `orderPSS` / `calcUserPayoutForPeriod`. Month table groups by project and expands to lines; right column adds «Как считает CRM» and «Проверка формул» (counts from `quickEntryEconomics` flags). Site complexity stays one per project (that is what rent/retail coefficients read).
- Verification: `quick-entry-panel.test.ts` rewritten for the multi-line model (6 tests pass); `node --check` on production-stages.js; full `npm test` 847 pass / 35 fail — the same 35 environment-dependent failures as on untouched main (no database/Prisma in this sandbox). Browser check of the live section is still pending after merge.
- Next: owner merges, deploy from main, open `/legacy-crm#/quickEntry`, enter one multi-service project and compare the table/payroll with expectations; then review the flagged formulas.

## 2026-11-04 — CallRail webhook call identifier compatibility (in progress)

- Task owner: Codex, branch `codex/callrail-webhook-identifiers-20261104`, based on verified `origin/main` and active production release `76312df` (merged PR #462).
- The genuine completed-call callback was authenticated and rejected as `invalid_call`: protected diagnostics show `id: undefined`, with a string start/duration and boolean answered flag. No caller values were logged. The provider webhook does not supply the API `id` field expected by the normalizer.
- Accept the fixed call-identifier fields `call_id` or `resource_id` when API `id` is absent, with the same identifier validation and company-scoped durable receipt key. Preserve API-id precedence. Add failing-before-fix alias tests and a signed disposable E2E fixture that deduplicates across field aliases. Type-only diagnostics include the two fixed alias names so a remaining mismatch can be distinguished without exposing values. All 1,022 unit tests, TypeScript and production build pass; independent Claude CLI review reports NO_FINDINGS. Published-head CI, release and genuine acceptance remain pending; the diagnostic has not yet proved which alias this callback supplies.
- PR #462 passed branch CI 41954205998 and merged-main CI 41954729494. Release 41955073538 has the known final health-curl timeout, but active SHA and a deliberately incomplete signed probe independently prove the new protected diagnostic is running. Staging MR !50 remains deployed, noindex, with no external tracking loader or generated Critical CSS.

## 2026-11-04 — Safe CallRail rejection diagnosis (in progress)

- Task owner: Codex, branch `codex/callrail-rejection-diagnostics-20261104`, based on verified `origin/main` and active production release `68826e5` (merged PR #461).
- The provider-supported update of the original genuine completed call reached the dedicated Cloudflare Worker at 02:03 UTC and received 400. Security Events showed no callback block; Worker analytics showed forwarding. CRM receipt remains unconfirmed. The timeline API exposed `answered: null`, while the saved legacy update returned `answered: false`, so PR #461 is not proven to explain the remaining rejection.
- Add only a signed-request rejection reason and fixed field types to protected application logs; malformed JSON records byte count. No caller values, body, URL/query, headers or signature are logged. Authentication and all intake/qualification rules remain unchanged. All 1,021 unit tests, TypeScript and production build pass; independent Claude CLI review reports NO_FINDINGS. Published-head CI, release and genuine recovery remain pending.
- Redesign MR !50 merged at `cf00230` after exact-head CI 2536 passed, then the two marketing files were deployed from that merged ref with a guarded baseline and backup `/home/runcloud/backups/rolan-pro/20261105T015510Z-callrail-cf00230`. Origin and public edge verify noindex, no external tracking loader, and no generated Critical CSS.
- PR #461 passed published CI 41951264405 and merged-main CI 41951791127. Release workflow 41952155580 failed only its final external health curl (exit 28); pinned SSH independently verified the active release, matching normalizer source hash and login 200, and non-record-creating signed probes reached CRM with 400 through both direct and dedicated endpoints. Do not rerun deployment blindly.

## 2026-11-04 — Completed CallRail calls with unknown answer status (in progress)

- Task owner: Codex, branch `codex/callrail-null-answer-20261104`, based on verified `origin/main` and active production release `ad81373` (merged PR #459).
- A read-only inspection of CallRail's genuine missed-call record found `state: completed`, integer duration, and `answered: null`. The receiver rejected this shape. Accept explicit null while preserving it as unknown; missing/malformed answer status and incomplete duration remain rejected. No caller data is committed.
- Adds a failing-before-fix normalization regression and changes the existing signed disposable E2E intake fixture to cover nullable answer status, stored metadata, deduplication, manager triage, enrichment without qualification, and later real proposal/sale gates. All 1,020 unit tests, TypeScript and production build pass; independent Claude CLI review reports no blocking findings. Published-head disposable CI, release and genuine delivery remain pending.
- Live CRM remains configured for proposal-sent qualification, uploads enabled and automatic ten-minute delivery; its queue is empty. Post-Call only uses the dedicated Worker hostname. No genuine call receipt or Google matching is claimed. CallRail does not retry failed callbacks; do not assume earlier failed calls will reappear without a provider-supported completed-call update or reconciliation.

## 2026-11-04 — Dedicated CallRail ingress hostname (in progress)

- Task owner: Codex, PR #459, branch `codex/callrail-dedicated-ingress-20261104`, based on verified main `c01029e` (merged PR #456). That release is active; the deployment workflow's final curl timed out, but read-only diagnose run 41943209710 independently confirmed the active release and local app, and public login returned 200. Do not blindly rerun deployments after that workflow symptom.
- Missed/provider-spam inbound calls are retained for manager review, with existing CLOSED_LOST dismissal, no qualification from contact enrichment, and actual proposal-sent qualification with PHONE source. PR #456 passed 1,019 unit tests, TypeScript/build, disposable DB/API/browser CI 41941543412, merged-main CI 41942214311, final Claude CLI review and current automatic Codex review without unresolved findings.
- Production website MR !49 is deployed. Source hashes, one loader, three swapped tel links, original-number fallback, and fresh reviewed JS/default-on configuration at origin and edge were verified. The installed page-cache CLI queued its purge; the reviewed immediate plugin API cleared the disk cache. Redesign MR !50 still awaits remaining exact-head CI; staging remains noindex, tracking off and Critical CSS off.
- Genuine CallRail delivery is **not confirmed**. The original missed call is genuine and its callback was confirmed by the owner. CallRail's signing key matches receiver authentication; valid non-record-creating probes get 400 and unsigned probes 401. A concrete Cloudflare BIC 1010 block and query-route gap were fixed, but genuine provider POSTs still reached WordPress 404s. This branch permits one dedicated Worker custom domain to remove that origin fallback; no credential, data-model, acquisition or campaign change.
- Dedicated-host source verification: 1,019 unit tests, TypeScript and production build pass locally; Claude CLI found no concrete code blockers. Published-head CI remains required.
- Website cache operation: after checking the site/zone, `SPC\Modules\Cache_Controller::purge_all(true, false, true, $error)` immediately purged disk/edge content; the ordinary 5.3.9 CLI command had only queued it. Saved opt-outs/GPC remain honored.
- No fabricated Google click, enquiry, consent, qualification or sale. Temporary Call Modified recovery was removed while preparing this change. Next: final checks/review, bind the dedicated hostname from merged code, verify TLS/401/400, change Post-Call only, and verify a genuine signed call in CRM before any completion claim.

## 2026-11-04 handoff — Privacy direction + reliable Services entry (PR #458)

- Task owner: Codex, PR [#458](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/458), branch `codex/historical-project-entry-20261103`, rebased onto current `origin/main` `ad81373`. The already-merged quick-entry/direction work was dropped during the rebase, while the historical-project intake and Privacy work were replayed cleanly; the newer CallRail work from main remains intact.
- `privacy_film` is a first-class fifth direction across the service directory, project cashier, measurement, proposal, warehouse/category mapping and calculations. It remains visible even with zero configured services; opening it shows its own empty workspace instead of folding it into Decorative.
- `selectAppView('servicePricing')` now opens «Услуги и цены» immediately, clears any stale modal/direction editor and renders even when `file://` or a repeated `#/service-pricing` hash emits no `hashchange` event.
- Runtime regressions cover the direct menu entry, five direction cards and opening an empty Privacy workspace. Review follow-up preserves both explicit and project-selected Privacy materials saved during the temporary four-direction period without permitting a different cross-direction material, keeps every accessible unfinished historical draft reachable regardless of age, locks manager-created imports to that manager, permits an unknown or cleared surveyor, restricts later manager reassignment and import-marker closure to the owner, defaults an unpaid import to $0 rather than full payment, excludes unfinished imports from every financial rollup, live-project funnel and client cabinet, rejects status/KP/measurement bypasses in both browser and server until owner closure, stamps imported survey completion so fixed-per-job surveyor payroll accrues, lets imports use a fully consumed historical roll's recorded purchase cost without changing today's warehouse or procurement, keeps imports out of the client proposal flow, requires a concrete directory service on every imported line, explicitly authorizes only an owner's persisted-draft-to-closed historical transition without global import mode, exposes historical production facts to managers while keeping financial closure owner-only, accrues each imported service in its own completion period, and materializes packaged work (for example included silicone) with the parent service's actual crew/date so labor and material cannot disappear from project economics.
- Latest local verification: full `pnpm test` **1038/1038**, `pnpm build` (134 routes), `pnpm typecheck`, and `git diff --check`. The Owner explicitly confirmed «публикуй» on 2026-11-04; PR-head CI/re-review, merge and production verification are the remaining release gates.

## 2026-11-04 — CallRail genuine-call delivery repair (in progress)

- Task owner: Codex, PR #456, branch `codex/callrail-provider-id-20261104`, includes current `origin/main` `ada1a7c`; preserves independently merged Meta intake and inbox actions.
- A genuine owner-authorized missed call appears in CallRail as Direct; the owner confirmed the sales rep called back and had been busy. Provider Webhooks is active but records one delivery failure. The read-only production ingress diagnostic ran successfully on this branch and found no matching provider request. CRM receipt is not proved, and the original transport failure cause is unknown. Do not change the numeric legacy webhook company ID based on generic COM API IDs.
- Adds a minimal fixed-destination Cloudflare relay at `https://rolan-pro.com/integrations/callrail`, retaining original signed bytes and CRM HMAC/company authentication. Body is bounded to 128 KiB, headers are isolated, redirects are not followed, and caller data is neither stored nor logged. No new dependency, secret, schema or campaign change. Deployment/rollback: `integrations/callrail-worker/README.md`.
- Owner clarification: missed inbound calls must enter New Leads for manager triage; CallRail-marked spam is now retained with a visible warning, not silently discarded. Existing manager dismissal remains CLOSED_LOST, contact enrichment does not qualify, and actual proposal sent remains the qualification milestone. Focused and disposable E2E regressions cover missed/spam intake, enrichment, later proposal and dismiss/new-call handling. Focused tests pass; the full 1,018 unit tests, TypeScript and production build pass. Exact-head disposable database/API/browser CI is in progress.
- Previous relay verification: four focused relay tests, 1,016 full unit tests and TypeScript pass. Claude CLI Opus 5.5 found no code blockers. Published-head disposable database/API/browser CI and final review remain pending. Relay is not deployed and provider Post-Call URL is unchanged.
- Production website MR !49 passed its exact-head checks and merged at `8766bfc`; reviewed source rollout is underway. Redesign MR !50 still awaits runner capacity; tracking/Critical CSS remain off on staging. Existing managed loader, number/tel swapping and blocked-provider fallback were independently verified earlier; GTM v10 pauses only the old Google forwarding initializer.
- Next: finish CI/review; deploy relay from merged main, verify unsigned 401 and signed incomplete 400 without creating records, update only provider Post-Call URL, and follow a genuine signed call into CRM. Do not manufacture clicks, enquiries, consent, qualification or sales. Google matching still requires actual paid acquisition and later genuine business milestones.

## 2026-11-04 — Meta official test delivery verified; inbox actions fix in progress

- Task owner: Codex, branch `codex/meta-inbox-actions-20261104`, based on current main `4ac9fe1`. The user explicitly requested a test through Meta’s tools after the initial no-op callback verification.
- Scope: create one clearly identified synthetic test lead for approved form `1126644350232479`, observe provider delivery and the existing CRM inbox, and keep all campaigns paused. No customer outreach, booking, qualification or conversion. Test data must not be represented as a genuine enquiry.
- Meta’s official testing-tool preview created the named synthetic test entry; its RTU table reports Success for RolanPro Lead Sync, and the record appeared in the active CRM New Leads inbox with contact, ZIP and service preserved. The test exposed the UI actions branch admitting only website/CallRail sources, so Meta rows lacked Create Project/Dismiss. Added Meta to that existing guard and a rendered-action regression. The regression failed before the fix and passes after it; it also retains website/CallRail actions and the separate Messenger consultation flow. Full CI/typecheck/build and release are pending. No schema, dependency, booking, stage, claim API, contact or conversion change.

## 2026-11-04 — Direct Meta Lead Ads intake (live configuration verified)

- Task owner: Codex, PR [#455](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/455), branch `codex/meta-lead-ads-20261104`, based on latest `origin/main` `2d48a72`.
- Scope: direct signed Meta Lead Ads webhook into canonical NEW_LEAD inbox, with Page/form scope, provider attribution and retry deduplication. User chose direct CRM delivery instead of Zapier. No production test leads or conversions; all seven Meta campaigns remain paused.
- Implemented signed 128-KiB-bounded webhook, scoped Graph retrieval, transaction/unique-ID deduplication, original answers/attribution and the existing inbox source mapping. No schema/dependency change. Deployment can sync all five protected settings atomically; absent settings retain current runtime config. Runbook: `docs/META_LEAD_ADS.md`.
- Verification: 1,011 full unit tests passed, new deployment-secret quoting/partial-config test passed, production build passed, form-allowlist mutation was caught. Final TypeScript readback passed; published-head CI [41910340455](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/41910340455) passed for `20f6c8d`, including migrations, concurrent Meta delivery against the disposable database, full API/lifecycle and existing desktop/phone checks. Local Docker daemon is unavailable; no production test data was written. Independent read-only review found no code blockers for this fixed single-select form.
- Provider: separate **RolanPro Lead Sync** app `1727591805631700` created in verified Rolan Pro portfolio after explicit Terms approval. All six approved permissions and Rolan&PRO Page access are verified. Quote form `1126644350232479` and five single-value questions verified through Graph. All five production secrets have been set through protected GitHub environment input. Page token is valid for this exact app/Page, with no fixed token expiry but a Meta data-access window through 2027-02-02 20:52 UTC. App publication is verified after refresh. PR #455 merged as `4ac9fe1`; main CI [41913720194](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/41913720194) passed. Meta verified the live CRM callback and independently lists this app on Rolan&PRO with only `leadgen` subscribed. Live unsigned POST returned 401; a signed empty batch returned 200/received 0 with no enquiry.
- Release [41914289581](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/41914289581) synced all protected settings and advanced main, but both attempts failed their external HTTPS health probe (curl timeout after detecting active SHA). Read-only [diagnosis 41914949437](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/41914949437) confirmed active `4ac9fe19fb9a01dee8a4c22cd7f988f4e337c3d7`; public receiver signature checks and Meta callback verification succeeded. Do not describe that workflow as green; the receiver itself is independently verified live. No unrelated infrastructure change.
- Final Meta readback: all seven campaigns PAUSED at USD 50/day; 42 service ad sets and copy drafts remain paused with empty media. Next: add owner-supplied media and follow a genuine form enquiry through the office inbox when the owner later activates ads; do not fabricate leads/conversions. Revalidate Meta access before 2027-02-02. Historical Zapier destination remains unverified/unchanged; this integration is direct. Do not reuse MCP or owner Messenger app.

## 2026-11-04 — CallRail website calls (in progress)

- Task owner: Codex, PR [#454](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/454), branch `codex/callrail-crm-20261104`, based on `654de8a`.
- Added signed/company-scoped Post-Call intake, retry/concurrency receipts, caller matching, New Leads and project call history. Original source/consent/stage remain intact; proposal/sale outcomes retain PHONE source. See `docs/CALLRAIL.md`.
- CallRail trial website pool and native Ads connection are configured. Website loader, CRM receiver deployment, signed provider delivery and Google matching remain separate rollout gates. No genuine call or qualification/sale has yet been verified by this branch.
- At `37d7df5`, 1,005 unit tests, TypeScript, build, clean-database migrations, API/lifecycle and desktop/phone browser CI [41891291419](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/41891291419) passed. Claude CLI Opus 5.5 re-reviewed the caller/ambiguity/history/attribution fixes and found no remaining code blockers. A later automated PR review identified synchronous proposal/payment producers creating immutable OTHER-source events; the shared conversion helper now derives PHONE from acquisition for all producers, with unit and real producer E2E regressions. That final delta requires its own CI and Claude readback before release.
- Native CallRail Phone Call action `7889855964` and existing CRM Qualified/Converted actions remain Secondary, independently confirmed through Ads API. Enhanced conversions, text and form imports in CallRail are off. Website MR [!49](https://gitlab.taila64eb.ts.net/pwi/rolan-pro/-/merge_requests/49) implements the owner's default-on tracking policy and storage/DOM-ready checks; it does not establish website deployment. Next: complete final source checks, deploy the receiver, prove signed validation without creating an enquiry, then enable Post-Call and follow a genuine call and later actual proposal/sale. No receiver release or Google acceptance claim yet.

## 2026-11-03 handoff — search privacy, CI runner pin, server diagnose (PRs #446, #448)

- #446: `X-Robots-Tag: noindex` on every response (`next.config.ts`), `app/robots.ts` disallows all, root metadata noindex. CI pinned to `ubuntu-24.04` (Playwright has no Chromium for ubuntu-latest = 26.04).
- #448: manual read-only workflow `Server diagnose` (load, memory, ports, app/nginx local + external response, watcher log).
- Finding: the droplet has 2 GB RAM; each release runs `npm ci` + build on the server, swap fills, HTTPS stops answering for a few minutes → «Wait for server deployment» times out although the release activates. Recommendation to the owner: 4 GB droplet or build in CI. Production verified serving `cab0f8b`.

## 2026-11-01 handoff — film line → models + add-ons in one cashier screen (PR #444)

- Owner corrected the approved visual: `Magnetron`/Magnitronic is the line/category, while SP-5%, SP-15%, SP-20%, SP-35%, SP-50% and SP-70% are the selectable films. Silicone must sit beside those film cards, not behind another step.
- Branch `codex/project-service-cascade-20261101` now uses three steps: direction → film line / primary service → one combined film-and-add-ons grid. Size-free work is hidden from the film-line shelf when sized services exist, but remains available as add-ons or standalone under «Общее по объекту». Historical `Magnetron` rows with no film links infer the existing Magnitronic family for display; explicit links still win.
- Existing offering, catalog and project IDs continue through the same commit path, so measurement, proposal, warehouse, payroll and project totals keep their current calculations. Verification is green: `pnpm test` (**992/992**), `pnpm typecheck`, `pnpm build`, and `git diff --check`. CI and release are pending. Production has not changed.

## 2026-11-01 handoff — client link → proposal page, visit reschedule/cancel (PR #441)

- Cause: `clientPortalUrl` built `/legacy-crm#/client/<id>` (staff-only) → clients hit the employee login, could not pay or move a visit.
- Now `clientPortalUrl` = the order's published proposal URL (or empty). Proposal page shows `PublicVisitCard` (next consultation/measurement/confirmed installation) with «Перенести / Отменить» → `POST /api/public/proposals/[token]/visit` → legacy order `clientRequests` + timeline + notifications (FOR UPDATE, revision+1). Manager resolves in the CRM as before.
- Logic `src/features/proposals/client-visit-core.ts`, test `client-visit.test.ts`. Deployed `4c11c83`.
- Open: the account cabinet `#/account/…` is still inside `/legacy-crm` (same login problem); clients without a published KP get no link. Owner's payment complaint still needs the specific project.

## 2026-10-30 handoff — installer pay rules (PR #439)

- Owner: rates per service, × complexity for film, silicone «$1.5/ft или $200/день — что больше», equal split + senior 10%, $200 crew minimum per visit, road $20/h each beyond 30 miles.
- production-stages.js: `installerPayRules` (`db.settings.installerPayRules`, defaults 200/30/20), `installerComplexityFactor`, `installerWorkLinePay` (offering `installerDayMinimum` × service days), `installerVisitExtras` (top-up + `installerTravel`), `projectTravelRefresh` (Nominatim + OSRM → `o.travel {miles, minutes, hours?}`, on opening the install window), `installTravelHtml`, `ratesPayRulesHtml`. `orderInstallerPayoutForUser` adds top-up/road except for stage scopes (`_stageScope`).
- Server: `installerDayMinimum` is owner-only; installers get `installerPayRules`/`seniorInstallerBonusPct`.
- Test: `installer-pay-rules.test.ts`. Deployed `5f0703c`. Owner still enters the actual rates (smart 5, protective 3, solar 2.5, zone 50, block 400, silicone 1.5 + day 200, Danil 5%).

## 2026-10-29 — Google Ads live delivery and website receiver deployed

- Task owner: Codex; documentation-only PR [#438](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/438), branch `codex/google-ads-live-handoff-20261029`, based on verified `main` `9dd1ef36a0b5d9c4d57a9a256e4fa66c896e4113`. PR [#437](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/437) is merged and its signed, ordered website follow-up receiver is deployed at that commit. The receipt migration and both unique indexes were independently verified in production; signed empty PATCH returned `400 invalid_submission_id` without creating data.
- Verification: 980/980 unit tests, TypeScript, 131-route production build, empty-database migrations/no drift, guarded PostgreSQL/API replay/concurrency/B2B cases, and authenticated 390/1440px inbox/project/follow-up browser checks passed. Feature-head [CI 40948900310](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/40948900310), merged-main [CI 40950701658](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/40950701658), and automatic production [deployment 40951179639](https://github.com/zufarataev-code/Rolan-PRO-CRM/actions/runs/40951179639) succeeded. Final independent Claude Opus 5.5 review found no blockers; automatic Codex review completed without findings. Every available page of comments, reviews, inline comments and review threads was checked before merge; no unresolved findings remained.
- Live readback at **2026-10-29 22:22 UTC**: active release `9dd1ef3`, public/local health `200`, actual Next process flags `GOOGLE_ADS_AUTO_SYNC=on`, `GOOGLE_ADS_UPLOAD_ENABLED=true`, `GOOGLE_ADS_VALIDATE_ONLY=false`; database `upload_enabled=true`, `validate_only=false`. Customer Match remains off. Destination account `6421176143`, Qualified/Converted actions `7877132314` / `7877145046`, and owner-selected qualification `PROPOSAL_SENT` are preserved. These live settings supersede earlier paused/unconfigured snapshots below.
- The same read-only audit found five website leads, **zero acquisition touchpoints, zero conversion events and empty conversion/adjustment/Customer Match outboxes**. Natural Google-related SQL activity was observed on a database socket owned by the running Next process at 22:13:57 UTC, consistent with its ten-minute scheduler; no sync/legacy-reconciliation failures or unexpected restarts appeared in the log window since this release. There is no persisted success heartbeat. Uploads stay enabled while awaiting a genuine eligible event; Google acceptance and matching remain unverified. No enquiry, attribution, milestone or conversion was fabricated, and no worker run was forced.
- The separate WordPress component is tracked by [redesign MR !45](https://gitlab.taila64eb.ts.net/pwi/rolan-pro/-/merge_requests/45) and [production MR !46](https://gitlab.taila64eb.ts.net/pwi/rolan-pro/-/merge_requests/46). Consult their live heads, checks and deployment evidence for publisher rollout status. This CRM receiver is ready for the compatible publisher; the links do not assert a website release.
- Next action: verify the first genuine attributed qualification/sale through the existing outbox diagnostics and Google matching results. Review campaign goals, stage deduplication and bidding separately with the owner; enabling uploads does not prove Google acceptance or authorize a bidding change. This follow-up edits documentation only; its own required PR CI/review and any subsequent automatic main deployment are separate from the application release verified above.

## 2026-10-29 — Website quote corrections and callback follow-ups

- Historical implementation/review snapshot; the merged, deployed and live-mode status is recorded above.
- Task owner: Codex, PR [#437](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/437), branch `codex/website-quote-followups-20261029`, from released main `5199c42`. Initial quote POST already imports and displays submitted context. This follow-up adds signed PATCH to the same website endpoint for later contact corrections, quote edits and callback requests on that original lead.
- ActivityLog stores immutable event/revision receipts and observed contact before-images; a narrow expression-index migration enforces uniqueness. Ordered replay and payload conflicts are explicit. No acquisition, consent, staff note, assignment, status, appointment or sale is changed. Office-only history appears in the canonical New Leads inbox and converted project card through the scoped leads API; polling updates its own history slot without replacing editable project fields.
- Protocol agreed with the separate WordPress redesign implementation; see `docs/WEBSITE_LEAD_FOLLOWUPS.md`. Deploy this receiver before enabling the website PATCH publisher. No production deployment or runtime/provider/customer-data mutation by this branch.
- Local verification: 980/980 unit tests, TypeScript and production build (131 routes) pass; focused validator/rendering checks and diff checks pass. Guarded PostgreSQL/API and authenticated 390/1440px browser cases are added to required CI; their fresh published-head result and final independent review remain required before release. Claude Opus 5.5 found a conditional B2B name issue; the fix preserves company identity while correcting the representative and adds distinct-event race/name regressions. Live-mode copy now distinguishes enabled delivery from provider acceptance and a separate owner bidding decision. The Mac internal data volume ran out of temporary-log space; this task's disposable temp/log files moved to the external workspace without deleting unrelated files.

## Start here

Before doing any work:

1. Fetch the latest GitHub state.
2. Read this entire file and `DECISIONS.md`.
3. Check open pull requests and active branches.
4. Work from the latest `origin/main` on one dedicated branch.
5. Do not rely on a previous chat's memory or local browser storage.

## 2026-10-28 follow-up — payroll completeness in campaign ROI

- Final review also excludes unused quoted quantity components and film-issue prerequisites from excluded directions, while retaining recorded actual purchases, expenses and labor. The home direction from the existing service directory takes precedence over a line's selling scope; general works and historical Privacy aliases retain their existing behavior. An installer-only commission configuration is blocked explicitly because the active payroll only accrues manager commission; it cannot be attested as zero through that producer.
- A broader Claude review also identified earned commission and unstaged per-square-foot obligations without immutable stage amounts. ROI remains unknown until a separate OWNER settlement attestation uses the existing payroll calculator to verify full payment. The server accepts no money total, retains optimistic revision/fingerprint protection and invalidates the attestation after source changes. Manager state writes cannot change it. Archive review uses the same calculator with an optional isolated order list, without changing ordinary payroll calls. Local verification: 975/975 unit tests, TypeScript and production build pass. The guarded PostgreSQL/API regression passed on prior head `9bfd670`; the latest cost-scope changes require fresh exact-head CI and final independent Claude review.
- PR #418 also accrues fixed installer/measurer job pay at the existing installation/measurement completion event, matching active payroll even for inactive staff. Partial and final payments offset the same unstaged obligation; paid and unpaid costs are retained on cancelled jobs. Changed pay inputs invalidate owner cost confirmation. No new ledger, schema or dependency.
- Regression tests exercise the active payroll producer, zero stage snapshots, no/partial/full payment, rate changes, measurer cancellation and unearned/unassigned work. Local verification: 970/970 unit tests, TypeScript and production build pass. Independent read-only Claude review found no blockers; exact-head CI and deployment remain pending. This branch is not deployed.

## 2026-10-26 handoff — complete Google Ads attribution, campaign ROI and delivery

- PR [#418](https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/418) contains the integration and owner runbook; use its current checks for the published revision's CI result.
- Branch `codex/google-ads-roi-integration-20261026`, includes verified `origin/main` `2e8eec0f4fd10c0185f9c2e29a5e71fe1ddd4738` through merge `db4c593`. This is the owner-maintained GitHub CRM repository, separate from the RolanPro WordPress project; portable identity is recorded in `PROJECT.md`.
- Extends the existing script costs/Data Manager/outboxes: stable customer/campaign and legacy-order attribution; canonical-lead preservation; CRM landing capture and independent ad-measurement consent; owner-reviewed form/phone evidence; server acquisition-cohort reporting with net job receipts, per-currency ROAS and reviewed direct-cost ROI.
- Verified manual paid acceptance now reaches the existing conversion outbox. Qualifications no longer fire merely on proposal-link publication. Lead/deal qualification identity is shared; original IDs are retained. Refunds/cancellations create immutable corrections, whose uploads wait for the original conversion to be confirmed.
- Fixes the effective live-mode gate, scope-specific OAuth caching, paid-touchpoint selection, destination-change validation reset, stale click handling and fair, bounded request-status polling. Existing CRM cost keys remain usable.
- Independent Claude audit and reviews reported no blocking correctness/security issues. Review fixes cover reassigned-project publishing, canonical-lead protection, archive preservation, explicit bank/expense reconciliation, decimal cost input, MCC reporting and corrections without a click touchpoint. Cost review intentionally remains conservative for lost jobs and source-record edits.
- Local verification: full unit suite 923/923, guarded PostgreSQL E2E 15/15, TypeScript and production build pass after the review follow-up. Both new E2E regressions reproduced the automatic review findings against the previous compiled build, then passed against the fixes. Initial injected private-JS syntax, empty-database migrations and zero schema drift passed; use the PR's current CI for the published revision's complete migration/E2E/browser result. Desktop and 390px phone report/review flows were checked with disposable data. The E2E also covers overlapping imports, original-lead preservation, 670% → 570% ROI after a refund, a further no-touchpoint restatement, manager authorization and simultaneous sale-event deduplication. No fixture was sent to Google.
- Production, the WordPress site, Google campaign/bidding settings and live-upload activation are unchanged. Next action: review the PR/CI, then separately approve merge/deployment, website capture and Google credentials/actions, validate-only checks and a small live acceptance test. See `docs/GOOGLE_ADS_CRM_INTEGRATION.md` for the full owner/developer handoff.
- Readiness audit on 2026-10-26: #418 extends merged CRM PRs #140, #397 and #401; it is not a complete live rollout by itself. The separate website draft #1 must be updated/ported through its current authoritative GitLab workflow. Live Ads reads confirmed auto-tagging enabled, no offline CRM conversion actions, empty account-level tracking, and campaign UTMs that omit the explicit numeric account/campaign fields required by the ROI report. Campaign goals still select forms and Google calls. Complete website capture/replay, destination/actions/goals configuration, deployment and actual Google matching/revenue/refund acceptance before calling the integration ready.
- The readiness follow-up also fixes all three outbound workers so an explicit CRM pause overrides the legacy environment upload flag. The new offline regression exercises each actual worker, proves paused rows are not claimed and no network call occurs, and preserves environment fallback only when the stored flag is absent. The ten-minute native worker, optional external scheduler and rollback instructions are now distinguished in the runbook.
- Automatic review follow-up addresses correction delivery missing after configuration and late campaign binding of an existing sale. Bounded reconciliation covers native and external processing; serialized retries keep the original correction destination. Verified late binding fills missing links and only requeues never-submitted identifier suppression, preserving original sale identity/value and prior acquisition evidence. Both cases now have real PostgreSQL regressions.
- Review follow-up on 2026-10-27 fixes the two P2 comments on review `5661521129`: payroll matches payments against the same worker/stage obligation while retaining fixed/unstaged payouts; removing the last erroneous refund appends one restoring restatement without changing the original sale or unrelated manual corrections. Terminal retractions now take precedence even when backdated, in both legacy reconciliation and booked-value ROAS. The new PostgreSQL regression reproduced the previous `900.00` instead of `0.00` report, then passed against the fix. Local verification on the current main merge: 945/945 unit tests, 15/15 guarded PostgreSQL E2E, TypeScript and production build; empty migrations and zero application-schema drift also pass. Claude Opus 5.5 independently approved the payroll/refund fixes. No fixtures were uploaded to Google. The runbook now uses current Cloud-project access requirements and explicitly requires owner-reviewed campaign goals/deduplication; deployment, website implementation and live Google acceptance remain outstanding.
- A fresh automated review of `da402b8` found project material purchases hidden by the warehouse-deducted flag. The follow-up reconciles each purchase: priced, warning-free roll-issue IDs prove stock receipts already costed through consumption; actual-expense links and explicit separate purchases retain equipment costs; unknown overlaps require owner review through the existing picker. Reviewed warehouse coverage shares one material allowance, with excess retained; every invoice/link fact stays in the review fingerprint. The real PostgreSQL regression reproduced hidden purchases (`230.00` instead of conservative `380.00`) on the preceding build, then verified reviewed costs `280.00`, ROI `620%` and refund-adjusted ROI `520%` on the fix. Latest local checks pass: 950/950 unit tests, 15/15 guarded PostgreSQL E2E, TypeScript, production build and served legacy-JS checks. The prior head's CI run `40542793191` passed both jobs; its slow browser-tool installation was an Ubuntu mirror delay, not an application failure. Use the current PR checks for this follow-up's remote result.
- Google account preparation on 2026-10-27: the owner's authorized Chrome UI changes added account/campaign attribution fields without replacing tracking templates or custom parameters. Google Ads actions `7877132314` (Qualified Lead, One, no value, 90 days) and `7877145046` (Converted Lead, Every, CRM event value with USD zero default, 90 days) were created as secondary actions with account-default goals off and no campaign adoption. Existing bidding goals and budgets remain unchanged. The owner explicitly confirmed Google's customer-data attestation; enhanced conversions for leads uses the existing GTM path.
- At the last server inspection on 2026-10-27, production CRM was `main` `2e8eec0`; its Google Ads settings and encrypted credential rows are absent, and uploads remain disabled/validate-only. The deployed legacy Save button hardcodes upload enablement, so it was not used to enter the new IDs. The follow-up replaces raw-key textarea entry with an owner-only JSON file picker, bounded to 64 KiB and cleared after success/failure; key contents are never rendered or copied into workspace/browser storage. Ordinary ID saves omit upload/validation flags, and the server omits those mode columns from UPDATE unless explicitly supplied or a changed destination requires validation, so a concurrent pause/reset is preserved. Separate Pause / Enable validation controls remain the only ordinary mode changes. Local verification passes: 962/962 unit tests, including 12 served-handler/settings-service regressions for file validation, secret-safe errors, stale tabs and concurrent mode changes, plus TypeScript, production build and diff checks. Independent Claude review found no release blocker or data-safety regression; its message/handoff clarifications were addressed. The final Claude documentation/copy review is also clean. Publication and exact-head CI are next; no CRM deployment, credential import or outbound processing was performed for this follow-up.
- On 2026-10-28 the Cloud IAM page for project `rolanpro` independently confirms `andriikaprii@gmail.com` has Browser, Service Account Admin, Service Account Key Admin and Service Usage Admin. The owner requested complete integration and revoked yesterday's pause. Refresh the expired local Cloud CLI login, publish the held reviewed UI/settings follow-up, merge current main and verify exact-head CI/reviews before the CRM release. Credential import and controlled provider validation remain pending; existing campaign bidding goals and budgets stay unchanged.

- New review of `548e70d` on 2026-10-28 found that actual WhatsApp/SMS/copy-link proposal sharing records `premium_proposal_sent`, which legacy qualification did not recognize. The bounded fix recognizes that saved fact while continuing to exclude link publication. Its regression fails against the prior code and passes with the fix, proving one stable event/outbox across repeated reconciliation and ordinary sharing. The owner selected `PROPOSAL_SENT` as the qualification rule. Publish this reviewed follow-up and recheck exact-head CI before release.

- Review follow-up on 2026-10-28 includes quantity-service component costs and project-linked variable vehicle/rental expenses. Component snapshots use the existing service-directory fallback; missing/invalid costs block confirmation and changes invalidate the review. Film and component payments have separate explicit material allowances in the existing owner expense picker/API; payment excess remains cost, roll receipts cannot override an explicit component choice, and cancelled/lost quotes retain sunk actual costs without charging unused quoted components. The new unit regressions reproduced both omissions before the fix. Current focused tests pass; a guarded PostgreSQL owner/API regression was added and must pass CI. Independent Claude follow-up found no concrete blocker. No release or provider upload has occurred for this follow-up.

## Last verified state

- Verified: 2026-08-25
- Canonical repository: `zufarataev-code/Rolan-PRO-CRM`
- Canonical code branch: `main`
- Verified `origin/main` commit: `3086998` (`Merge pull request #23 from zufarataev-code/codex/rotate-owner-temp-password`)
- Production status: deploy run #16 succeeded for `3086998`; login page and owner access were verified
- Current phase: security stabilization, data consolidation, and removal of duplicate CRM workflows

> Live repository state has advanced significantly since this old verified snapshot. Always re-check `main`, PRs, and Actions before acting. A current task update is recorded below.

## 2026-10-28 handoff — project composition shows only used directions (PR #435)

- Owner: «в составе проекта убрать ненужные окна по направлениям — лишний шум; изменить состав через кнопку».
- `projectCashierMapHtml` (production-stages.js) renders tiles only for directions in the project (`count-N` grid); missing ones are chips behind «+ Добавить направление» (`projectCashierToggleAdd`, `state.projectCashierAdding[oid]`). Empty project shows chips at once.
- Test: `project-cashier-card.test.ts`. Deployed `3d4d8c8`.

## 2026-10-26 handoff — opened project reads as the cashier (branch `claude/project-card-cashier`)

- Owner, 2026-10-26: «раздел проект очень запутан — сделать понятным, как касса; не ломать всё, а слетать плавно». Prototype he tested: Artifact «Проект · касса RolanPRO».
- The card no longer repeats the funnel as numbered technical blocks. Generic «Визиты» is removed: the measurement date belongs to «Замер», while per-service dates and installers stay in «Монтаж». Client/object data is one compact context strip with explicit «Клиент» and «Объект» edit actions, not a workflow stage. Visible modules are now: «Состав проекта» → «Замер» → conditional «Материалы» → «КП и оплата» → «Монтаж» → «Документы и история». The duplicate «Последние события» card below the feed is removed.
- Inside «Состав проекта», `projectCashierMapHtml` renders the four customer-facing direction tiles (Smart, Solar, Protective, Decorative): a direction in the project is filled with its `rpDir` colour and shows services · windows · sum; one not in the project is a tinted «+ добавить» tile. Either tap opens `openProjectDirectionWindow(oid, key, 'services')` — the picker modal between the tile and the window is no longer used from the card. The three duplicate buttons (Замер / Расчёт / Заказ-наряд) under the map are gone; the facts row (rooms · windows · sq ft) stays.
- «Замер» section: rooms are tiles (`.project-room-tile`) — name, windows, sq ft, chip «базовый» (any `win.quickMeasure`) or «полный ✓»; a tap and «+ Помещение» open the same `measureAction` window.
- Receipt `projectFeedCheckHtml` is mobile-only (≤720px): total, line count, «без замера» count, and one button — «Собрать КП» / «Открыть КП» / «Монтаж» once the KP is signed. Desktop already has totals in the hero, so the receipt is hidden there.
- Fixed the production composer crash: `production-stages.js` is function-only, therefore the four-direction order is local to `projectCashierMapHtml` instead of a lost top-level constant.
- Not touched: direction window, measurement windows, KP wizard, work order, data model. No state changes.
- Verification: focused project/card tests 16/16; full suite 912/912; `npm run typecheck`; production `npm run build` (129 routes); `git diff --check`. The protected database E2E was not run locally because no disposable PostgreSQL was provisioned; CI owns that gate. Production is unchanged; PR review, merge and deployment still require the owner's explicit confirmation.

## 2026-10-26 handoff — card gate-checklist + owner install override, client block removed (branch `claude/project-card-gate-checklist`)

- Owner, tested on prod, frustrated: project card confusing with «тысяча повторяющихся сущностей», and «не могу начать монтаж, вечно что-то блокирует». He asked for an expert redesign, approved a mock-up first (Artifact «Карточка проекта RolanPRO»), and gave three decisions: (1) монтаж — show a checklist «что осталось» + owner «Начать монтаж всё равно»; (2) дубли — fewer sections; (3) approach — mock-up then code.
- This branch stacks on `claude/project-card-cashier` (PR #426, the card «Simplify into one working flow») and adds the two approved deltas the simplify did not cover:
  - **Removed the «Клиент и объект» block** from `projectFeedHtml` (Owner: client + site address live in the client card, address is already in the header — «зачем лишний шум»). The client name in `renderProjectCommandHeader` is now a button linking to the client card (`.project-command-client`). Site contact on the object is a later layer: default = client, overridable when creating a замер/монтаж, shown to the field specialist in the work order.
  - **«До монтажа» checklist** (`projectCardGateChecklist` / `projectInstallGateSteps`): four real steps — услуги+замер, КП принято, аванс, точные размеры — with «осталось N из M». Shown for money roles, above «Состав», only before installation/closed and while something is unfinished. For the owner it carries **«Начать монтаж всё равно»** → `projectForceInstallation`: owner-only, confirm, sets `o.installationForced` + timeline `installation_forced`, then `scheduleInstallationPrompt`. Both gates (`ensureVerifiedMeasurementsForStatus`, `ensureProductionReadyForInstallation`) honour the flag; once forced the button becomes a risk note.
- Verification: focused feed/cashier/gate/production-ui tests pass (`install-gate-checklist.test.ts` new; `project-feed.test.ts` updated for the removed block + header client link); full suite 825 pass / 25 fail — same env-dependent set (google-ads, gmail, twilio, plaid, installer-operations). Build and a prod phone look pending; merge/deploy after the owner's review and after PR #426.
- Still open (next layers the owner approved): site-contact field on замер/монтаж + work order; collapsible groups if he still wants fewer visible sections.

## 2026-10-26 handoff — cashier material step is no longer a dead end (branch `claude/cashier-material-forward`)

- Owner tested on prod and reported: on «Новый проект → Касса услуг → Материал» a picked material seemed to vanish, there was no save button, the window had no way forward, and «where you need to add and save, there is nothing».
- Root cause: in `serviceCashierHtml` the footer only showed «Добавить в проект», and only on the `addons` step (`canCommit`). On the `material` step the only way forward was tapping a specific film card or the «уточним на замере» link — which, in fold mode (>8 films), sits at the top and scrolls out of view. So a chosen film never reached the commit step and the step read as a trap.
- Fix: the footer now always carries a forward action. On `material` it shows «Далее →» (carrying the chosen `catalogId`) or «Далее — уточним на замере →» when none is picked, both calling `serviceCashierPick('material', c.catalogId || '')`; on `addons` it still commits with «Добавить в проект». One edit in `serviceCashierHtml` (`private/legacy/rolanpro-crm-cloud.html`); the top/bottom skip link and every pick path are unchanged.
- Verified persistence of the other add paths while here: `addCatalogItem`, warehouse film-link and the measurement/estimate film-link (`offering.filmIds`) all call `save()` — no lost-write bug found there.
- Verification: cashier/mobile/measure tests 24/24 (`service-cashier.test.ts` asserts the forward button on the material step); full suite unchanged vs main (env-dependent failures only). Build and a prod phone look still pending; merge/deploy after the owner's review.

## 2026-10-26 handoff — all five directions stay visible in the project cashier

- Branch `codex/four-directions-visible`, based on `main` `ac274c7` after PR #412.
- The new-project and existing-project cashier now always shows the five customer-facing film directions: Smart, Solar, Protective, Decorative and Privacy. A direction no longer disappears because its Price Book has zero active services.
- Opening an empty direction shows an explicit message to add and complete a service in «Услуги и цены». No placeholder service or price is invented. «Общее по объекту» remains an additional card only when it has a sellable service.
- Verification: focused cashier/directory/intake tests 21/21, full suite 899/899, `npm run typecheck`, production `npm run build` (129 routes), and `git diff --check` pass.

## 2026-10-26 handoff — exactly four service directions

- Branch `codex/four-service-directions`, based on `origin/main` `a4e34a2`.
- Customer-facing CRM now has exactly four directions: Solar, Smart, Protective and Decorative. Privacy is no longer rendered or created as a fifth direction.
- Frosted/mirror/privacy catalogue items remain valid product variants inside Decorative. The shared direction matcher lets Decorative services use both `decorative` and historical `privacy` materials without changing stock records.
- Old `privacy` / `privacy_film` projects remain readable, while new services coming through a legacy privacy entry point are saved as Decorative. Historical production, payroll and warehouse codes are preserved.
- New-project, measurement, cashier, Proposal-option and Services/Price Book flows use the same canonical four-direction mapping.
- Verification: full suite 895/895, `npm run typecheck`, production `npm run build`, and `git diff --check` pass. Production is unchanged; merge/deploy still require the Owner's explicit confirmation after PR review and CI.

## 2026-10-27 handoff — Codex PR #424 released (owner's yes)

- Merged `5b36859`, deployed. Checked on top of #431 locally: full suite unchanged; harness flow «Запланировать монтаж» → plan saved as draft → «Подготовить производство» → «Подтвердить монтаж» → installation_scheduled.
- Harness scripts that click «Подготовить производство» right after the deposit must follow the next action now (plan first).

## 2026-10-27 handoff — one measurement window + «Режим внедрения» (PR #431)

- Merged `d796c45`, deployed. Separate quick measurement window removed (supersedes #419's quick window; `projectAcceptClientSizes` stays).
- Measurement window: «Поля:» chips (`measureFieldsBarHtml`, per user in localStorage) hide direction / glass & access / notes & photos / Smart zone via `mm-hide-*` classes; measurer default all, others basics.
- Import mode `db.settings.importMode.on` (owner only; Settings «Режим внедрения», banner while on): `changeStatus` skips all stage guards, stock deduction and notifications; measurement completion and estimate readiness never block; server `prepareServiceSolutions` skips its stage checks while stored on (a manager cannot flip the flag).
- Tests: quick-measure.test.ts (rewritten), import-mode-server.test.ts.

## 2026-10-27 handoff — «Клиент уже согласен» (PR #429)

- Merged `addba35`, deployed. KP wizard send step: «🤝 Клиент уже согласен» → `projectAcceptProposalOffline` marks a published KP Sent (timeline «согласовано напрямую») and moves the project to `proposal_accepted`.
- Cause: a formed but unsent KP kept the project at «Замер»; «КП принято» needed `proposal_sent`.

## 2026-10-26 handoff — glass quantity, several rolls per receipt, multi-zone as block type (PR #423)

- Merged `687b9fa`, deployed. Also merged #421 (archived employees' salary mirrors hidden from cost lists).
- Quick measure: each glass row has «шт.» (`win.qty`/`actualQty`); totals and zones count pieces.
- Warehouse `confirmAddRoll`: «Количество рулонов» (1–50) → N rolls, each with its own `reserveRollCode`, movement and expense; guarded by `state.rollReceiptSaving`.
- Smart: multi-zone is a power block type. `smartCashierDesiredLines` adds `multi` («Блок питания мультизона») instead of the ordinary block for multi rooms; no separate multi service. Quick block question: Обычный / Мультизона / Не нужен.
- Open with owner: where Alan still appears (screenshot asked); proposal to measure and clean the legacy JSON state (awaiting yes).

## 2026-10-26 handoff — two-level measurement (PR #419)

- Merged `4c2f03e`, deployed (prod not re-checked in Chrome from this session). Mock-up: canvas boards 15–18.
- `openManagerMeasureModal` routes by `measureEntryMode`: manager → quick, measurer → full, owner → chooser on an empty project (`setMeasureMode(oid,'full'|'quick')`).
- Quick window `quickMeasureHtml` (production-stages.js): rooms, glass W×H, per-room socket (Smart → electrician) and old-film removal, Smart questions (control, block, glass) in `o.quickAnswers`, «Попадёт в КП» with «Создать услугу». Windows carry `quickMeasure: true`, sizes unverified.
- Client sizes no longer block production/scheduling: `projectAcceptClientSizes` sets `clientSizesAcceptedAt` (one confirm); «Внести точные размеры» next action is the measurer's only.
- Smart: electrician/power services first in the install window.
- Fix: renders called `serviceOfferingCanEdit()` (alerts non-owners) — plain role check now.
- Harness scripts must call `setMeasureMode(id,'full')` for the full window. Tests: `quick-measure.test.ts`.

## 2026-10-26 handoff — Smart made simple (PR #416)

- Merged `69389f6`, deployed (prod not re-checked in Chrome from this session).
- Root cause of «не могу создать проект» for Smart: `projectEstimateReadiness` included `smartCashierIssues`, and the electrician was on by default, so a missing «Подключение зоны» / «Электрические работы» stopped every Smart estimate/KP. Removed from readiness.
- Electrician default off; new room flag `powerBlockNeeded` (default off) gates the power-block line; zones stay automatic (1 panel = 1 zone).
- `managerSmartRoomFieldsHtml` override in `production-stages.js`: three toggles + «Попадёт в КП»; missing service → price + «Создать услугу» (`smartCreateOffering`).
- Existing rooms that already stored `electricianNeeded: true` keep it; untick in the room card.
- Tests: `smart-simple.test.ts`.

## 2026-10-26 handoff — manual price on the price sheet + pre-send KP summary (PR #410)

- Merged `28b4c03`, deployed; prod loads `projectSetLinePrice` / `proposalWizardSummaryHtml`.
- Direction window «Цена»: per-line unit price input, list price shown, «вручную» badge and «↺ прайс». One setter `projectSetLinePrice` (also behind `projectCardSetPrice`); owner min/max corridor still enforced.
- Server `service-solutions.ts`: typed unit price accepted on a saved quantity line with honest type/flags; new lines and flag tampering keep the directory price.
- KP wizard «Как увидит» starts with «Проверьте перед отправкой»: client contacts, lines with unit prices, total, deposit, terms.
- Tests: `manual-price.test.ts`; service-units and project-card tests updated to the owner's new rule.

## 2026-10-26 handoff — date and time required for every booking (PR #408)

- Merged `ae13250`, deployed; prod loads `scheduleReadDateTime` / `installDateTimeHtml`.
- Consultation and measurement modals: separate date + time fields with time chips (`scheduleDateTimeHtml` / `scheduleReadDateTime` in `production-stages.js`); nothing saved without both.
- `changeStatus` to consultation_scheduled / measurement_scheduled without a time opens the booking (`opts.skipScheduleGuard` bypasses).
- Install window: start/end as date + time (`installDraftPart`); duration chips no longer guess 9:00.
- Tests: `schedule-time-required.test.ts`.

## 2026-10-25 handoff — «Ставки и расходы»: one source of truth (PR #406)

- Merged `f998e20`, deployed. Owner-only view `ratesCosts` (sidebar 🧾, Settings «company-costs» and «pricing» lead here), code in `production-stages.js` (`renderRatesCosts`, `syncTeamSalaryPlans`).
- Homes: pay → employee `payConfig`; per-unit installer rate/material → `serviceOfferings` (same fields as «Услуги и цены»); fixed/variable payments → `db.opex`; percentages, fuel, consumables, helper → `pricingDefaults`.
- Salaries mirrored into fixed costs as `opx_salary_<userId>` (`autoFrom: 'team'`) on every owner `save()`; legacy `opx_owner_salary` / `opx_measurer_salary` retired (`retiredBy: 'team'`, not deleted). Prod dry-run on a copy: monthly fixed $10,119.99 before and after.
- Tests: `rates-costs.test.ts`.

## 2026-10-25 handoff — «Назначить монтаж» window by service (PR #403)

- Merged `f96b683`, deployed; prod loads `openInstallWindow` / `installStripesHtml`.
- «Назначить монтаж» opens its own cashier-style window: services in order, each with installers, start/end, quick spans, note. One service can be scheduled now, others later. Entering installation needs ≥1 planned service, closing needs all (client + `service-solutions.ts`).
- Calendar: a multi-day service shows on every day («Ceramic · день 1 из 2»). The real `calendarEventsForOrder` is in `production-stages.js` (it overrides the html copy).
- Kanban: one labelled stripe per service — red film, grey silicone, blue electric; dashed = not scheduled (`installWorkKind` / `installWorkKindMeta`).
- Tests: `install-window.test.ts`; local harness full cycle passes.

## 2026-10-25 handoff — focused service directory by five directions

- Branch: `codex/service-direction-browser-release-20261025`, based on current `origin/main` `bb482558` after PR #401.
- «Услуги и цены» now opens with only the five film directions. Selecting a direction opens a separate responsive workspace containing only that direction's services; adding or editing a service stays inside that workspace.
- The focused editor keeps the existing `settings.serviceOfferings` source of truth and all existing fields: internal/client names, calculation unit, client price corridor, installer rate, linked warehouse films/material cost, included services, cross-direction availability, Proposal option/subscription flags, and active state. Company planning and calculator references are no longer mixed into the directory landing screen.
- Verification: 871/871 tests, production build with its TypeScript gate and 129 generated pages, and `git diff --check` pass. Production is not changed by this branch yet; next action is PR CI, merge to `main`, deployment, then authenticated desktop/phone smoke verification.

## 2026-10-25 handoff — client emails were silently skipped

- Production check: Gmail (info@rolan-pro.com) is connected with no sync error, but 30 of 32 automatic client emails were `skipped | нет согласия клиента на Email` — the consent checkbox defaulted to off.
- Fix: service email now goes to every client with an email unless «Не присылать письма» (`emailOptOut`) is ticked; SMS still needs consent. See DECISIONS.md 2026-10-25.
- KP: 5 of 10 proposals on production are still Draft — never sent. KP email goes only when the manager presses Email in the KP window step «Отправить».
- Verification: legacy-sms-ui.test.ts updated; `npm test` matches main locally (env-dependent failures only).

## 2026-10-25 handoff — notification sound

- Owner: in-app notices were silent. New unread notices (🔔) and new incoming client messages now play a short two-tone chime and vibrate on phones.
- Legacy CRM: `checkNotifySound()` polls every 3 s and rings only for ids not seen before; the first check after login stays silent. Audio unlocks on the first tap (browser autoplay rule).
- Topbar: 🔊/🔇 toggle next to the bell, stored per device in localStorage (`rolanpro.notifySound`).
- Verification: `src/features/legacy-crm/notification-sound.test.ts` (2 tests) passes; the rest of `npm test` matches main locally (env-dependent failures only).
- Not done: system push notifications when the CRM tab is closed (needs Web Push).

## 2026-10-25 handoff — Google Ads conversions from the working CRM (owner's spec PDF)

Historical snapshot: the 2026-10-26 handoff and current integration runbook supersede the qualification, contact-based attribution, manual-sale exclusions, live gate and developer-token requirements below.

- Spec «Google Ads CRM integration — Developer specification v1.0» (9 Sep 2026). Server modules already covered events/outbox/Data Manager/diagnostics/adjustments/Customer Match/cost; gaps closed here:
  - `GoogleAdsCredentials` (migration 20261025180000): service-account JSON pasted by the owner, private key encrypted (bank crypto); `oauth.ts` falls back to it after env; `/api/v1/integrations/google-ads/credentials` (owner GET/PUT/DELETE).
  - Lifecycle from the legacy CRM: `closeSaleIfReady` → `ensureClosedWonConversion` (value = signed selected total, time = later of signature/deposit); `publishLegacyProposal` → `ensureQualifiedLeadConversion` with `PROPOSAL_SENT` (fires only if the owner picks that stage) and new deals get the latest touchpoint by client or by a lead with the same email/phone.
  - Delivery: `sync-cycle.ts` (reconcile → uploads → request status → adjustments → Customer Match), every 10 min via root `instrumentation.ts` (`GOOGLE_ADS_AUTO_SYNC=off` disables), owner «Отправить сейчас» = `/api/v1/integrations/google-ads/sync-now`.
  - Live gate: blocked only when env `GOOGLE_ADS_VALIDATE_ONLY=true`; otherwise owner types the customer ID.
  - CRM screen «🎯 Конверсии в Google Ads» (`googleAdsConversionsPanelHtml`) under the Google Ads block: access → IDs + qualification stage → test → live, status/outbox/problems.
- Not covered: sales recorded without an online-signed KP (manual «Оплачено → к монтажу») produce no conversion; website gclid capture lives on rolan-pro.com (send gclid/gbraid/wbraid/consent to `/api/v1/integrations/website/leads`); refunds/adjustments still need the Google Ads API developer token.

## 2026-10-25 handoff — services by direction: tile on the card, add/remove in the window

- PR #399 (42b9c14) merged and deployed; prod checked on R-261025-063: two direction tiles, card services block ~650 px instead of ~1050.
- Card (`renderProjectCardServices`): one `project-direction-tile` per direction (icon, count, status, sum, ›) + short `project-direction-line`s that open the window; before production no per-line editor, no second add button, no include checkbox. Planning rows remain in production.
- Window (`projectDirectionWindowHtml`, step services): «В проекте» with ✕ (`projectDirectionLineRemovable`, `projectDirectionRemoveLine` — a measured service frees its windows, sizes stay; `projectDirectionRemovePending`), add list, «Направление входит в расчёт и КП». Sum moved into the kicker.
- Harness note: exact-size confirmation is now a dialog (Codex #396) — click «✓ Подтвердить точные размеры» after «Подтвердить все размеры».

## 2026-10-25 handoff — CRM key for Google Ads (script-based costs)

- PR #397 (3018a45) merged and deployed; prod checked: key endpoint 200 (no key yet), summary 200, public endpoint 401 on a wrong key, block «📈 Google Ads» in Настройки → Интеграции.
- `IntegrationApiKey` (migration 20261025120000, SHA-256 hash only), `src/features/integrations/api-keys.ts`; owner routes `/api/v1/settings/integration-keys` (GET/POST/DELETE); public `POST /api/public/google-ads/costs` (Bearer key) → `GoogleAdsDailyCost` upsert (`script-costs.ts`); `/api/v1/integrations/google-ads/summary`.
- CRM block (`googleAdsCrmPanelHtml` in production-stages.js): create key → one-time modal with the Google Ads script (GAQL last 30 days, UrlFetchApp); spend, CPL, cost per project, revenue/ROAS for orders whose source is google. Script text is built line by line (a lone «}» line would end the function for the composer).
- Owner's step: create the key, paste the script in Google Ads → Tools → Scripts, authorize, run, schedule daily.

## 2026-10-25 handoff — KP → installation walkthrough on production

- Walked test project R-261025-061 (client «Zufar», owner's own contact) on prod: project → measurement → estimate → KP sent by Gmail → signed on the client page with the 10-year warranty option → Zelle chosen → deposit marked → exact sizes → production → installation scheduled 2026-11-02 10:00. Test data stays on prod (purchase request PUR-2026-0004 is a draft for it).
- PR #392 (37ef622): client options keep the signed estimate approved (`projectReapproveEstimate`); monthly options go to `o.subscriptions`; production modal has «Подтвердить расчёт» and «Заказать плёнку под проект» (`projectOrderShortFilm`, source `project_production_shortage`); film with an active project purchase request no longer blocks readiness; server `markDepositPaid` accepts `agreement_signed`; proposal detail returns `deposit.payment_method`; client page: payment before warranty, scroll after signing, Zelle amount/recipient/memo (`reference` = proposal_code), monthly price label; cashier hides priceless options, «/ мес»; estimate → KP window (not the old studio); Chase texts removed.
- This PR: paid deposit wording on the client page; sync retries a missed server deposit mark.
- Still for the owner: Stripe key and bank details in CRM settings (card and bank transfer show «not configured» to clients); installers in Team — only two «Zufar Ataev» installer accounts exist; SMS needs the client's consent tick; film purchase prices missing for Vision 89 (material $0 in the estimate).

## 2026-10-24 handoff — KP payment sync, one measurement button, paid → installation

- PR #386 (d31c594) and #387 (17d6a4f) merged and deployed; functions present on prod.
- #386: opening a project (`projectFeedHtml`) calls `premiumSyncClientProposal` (throttled 60s) → `premiumApplyServerProposalState`: viewed → local Viewed; agreement signed → status `proposal_accepted` (skipWorkflowGuard) + timeline; deposit paid online → payment + deposit. `o.kpOnline` keeps depositId/status/method. Deposit step names the client's method; payment form preselects it. `confirmPayment`: a payment covering the deposit counts as the deposit (`paymentCoversDeposit`), and `syncServerDepositPaid` POSTs `/api/v1/deposits/{id}/pay`. Measurement footer = one button (`managerMeasureFooterActionHtml`).
- #387: paid (≥ deposit) project in measurement_done/proposal_sent → next action «Оплачено → к монтажу» (`projectAcceptPaidWithoutProposal`): approve estimate, mark deposit, accept.
- Prod: R-261025-057 shows «Оплачено → к монтажу»; R-261024-055 (signed online, Zelle) moves to «Получить аванс» when its card is opened.
- Client payment page: only Zelle is available — bank details and Stripe key are not entered yet (owner enters them in CRM settings).

## 2026-10-24 handoff — one «Опции для КП» block in «Услуги и цены»

- PR #383, merged as 36bfc59, deployed; checked on prod (block renders with the 4 smart options).
- All `proposalOptional` services (non-sized) of every direction are edited in one block at the top of «Услуги и цены» (`proposalOptionsSectionHtml`): name, nameEn, direction (new `updateServiceOffering(id,'direction',…)`), price, once/monthly, installer pay, active; «+ Опция» (`addProposalOption`, draft name «Новая опция»). Options are no longer listed under their directions.
- `projectProposalOptionalOfferings` now skips options priced $0 (before, a named $0 option reached the KP).
- Prod data: smart options «Голосовое управление», «Настенный выключатель», «Второй пульт» (no price yet — owner fills), «Гарантия 10 лет (вместо 5)» $5/month.
- Tests: `kp-options-section.test.ts`; full local cycle ok.

## 2026-10-21 handoff — approved project-card route map

- Branch: `codex/project-card-artifact-20261021`, based on current `origin/main` `5f33d6a` after PR #354.
- The approved three-screen concept (project cashier, measurement, installer work order) is transferred into the canonical Project card as one compact route map: every selected direction remains visible together, the primary direction is marked, and managers can add another direction without being forced into measurement.
- The map links to the existing Measurement, Calculation / Proposal and Work-order workspaces. It does not create another project entity, measurement store, calculator or estimate total: `projectLines(o)` remains the one composition source, while every service keeps its own date, crew and direct expenses in the existing ledger below the map.
- Verification: full suite 749/749, TypeScript, 121-page production build and `git diff --check` pass. GitHub PR/CI, merge, deploy and authenticated production smoke check remain.

## 2026-10-24 handoff — KP options the client ticks; services added inside the direction window

- Branch: `claude/kp-client-options`, based on `main` after PR #381.
- Owner, 2026-10-24: «на замере подбираем плёнку, а в КП добавляем допы — клиент сам выбирает»; smart standard = power supply with remotes; options: voice control, wall switch, second remote, warranty 5 → 10 years at $5/month. And: «выбираем направление — открывается отдельное окно, и тут же внутри добавляешь услуги, чтобы не прыгало туда-сюда».
- Directory: a size-free service can be «Опция в КП — клиент отмечает сам» (`proposalOptional`) and «Подписка: цена — в месяц» (`monthly`). No option services exist on prod yet — the owner adds them with prices.
- KP window «Состав»: «Опции для клиента» list (untick to leave one out, `o.kpOptionsExcluded`). Snapshot appends them after the total is fixed as `is_optional: true, client_selected: false`; a monthly one is $0 now with «— $5/month» in the title.
- Server: `publishLegacyProposal` keeps `is_optional`/`client_selected`; subtotal = required lines, selected total = ticked; `updatePublicProposalSelections` lets the client change only optional items (before, any item could be unticked) and moves an unpaid standard deposit to 10%/≤$1 000 of the selection.
- Back to the CRM: «Забрать выбор клиента» in the feed's KP section, and automatically when the manager marks the KP accepted (`premiumApplyClientOptions` reads `/api/v1/proposals/{id}` and adds ticked options as project lines).
- Direction window «Услуги»: the direction's services are cards right there; a per-sq-ft service asks for its film in the same window (in stock first, «уточним на замере»); the window stays open. «+ Добавить направление» / «+ Направление / услуга» on the card → a short direction list → that direction's window. The cashier remains in the new-project form and the estimate.
- Verification: `kp-options-direction-add.test.ts`; updated cashier/card tests; harness full cycle + phone: picker → Смарт → Smart 90 → film step → «Уточним на замере» → Установка блока питания, all inside the window; KP «Состав» shows the two options.

## 2026-10-24 handoff — project feed and one measurement window (approved mock-up)

- Branch: `claude/project-feed-one-measure`, based on `main` after PR #380 (card step 1).
- Owner approved the Design canvas row «Новый вариант после аудита» (boards 8–11) after a TintWiz test order («делай»).
- Project card = one feed (`projectFeedHtml`, production-stages.js): «Следующий шаг» card, then Визиты → Клиент и объект → Услуги (the existing services list, without its second heading) → Замер → Плёнка и закупка → КП → Оплата и счёт → Монтаж → Документы → История; one button each, opening the existing workspaces. Tabs, side panel and the sticky duplicate step are gone; hero shows Сумма / Оплачено / Остаток. Money sections only for roles that see money.
- One measurement window for every role: `openMeasurerV25ForOrder` → the office window (the field studio stays in code, unused by routing). Footer: «Сохранить и следующее окно» (`managerMeasureNextWindow`), «Сохранить и назад», «✓ Сдать замер» for the measurer (film optional, on-site details required, issues shown in place) / «✓ Завершить замер и рассчитать» for the office.
- Window film list: «На складе» (with sq ft) first, then «Нет на складе — под заказ», then «Нет в списке — добавить и заказать».
- Next: КП with variants (board 11) — a change of the proposal model, separate PR.
- Verification: `project-feed.test.ts`, updated measure/estimate/project-lines tests; harness full cycle at 1440 (project → measure → KP → accept → deposit → verify → production → installer → act → payment → completed) and phone screenshots of the feed and the measurer window.

## 2026-10-24 handoff — measurement unblocked, film «add and order», services land on windows

- Branch: `claude/measure-unblock-audit`, based on `main` after PR #377.
- Owner, 2026-10-24: «замерщик элементарно не может закончить замер… выйти не может, просто сохранить»; «окно добавить плёнку выведено по умолчанию — а логика: при выборе плёнки, если нет на складе, добавить самому, и формируется заказ на закупку»; «услугу из списка можно добавить, но она не добавляется в проект, не считается»; «теги дублируют услуги».
- Measurer dead end: the project card «Замер» opened the office window, which hides films/prices from the measurer and then demands a film to finish. `openManagerMeasureModal` now sends the measurer to his studio. Studio: «Сохранить и выйти» (saves the open window if it was changed, `measureStudioMarkDirty`), ✕ asks to save changes, «Завершить замер» saves the open window first. Office window: «Сохранить и выйти» in a footer that stays on screen on a phone.
- Film: the room-level «Плёнка и склад» block no longer opens by default («Одна плёнка на всю комнату», folded). The window film list ends with «➕ Нет в списке — добавить плёнку и заказать…» (`openWindowManualFilmForm` / `saveWindowManualFilm`): catalog film «ожидает закупки», linked to the service, put on the window (or all windows of the service without film), draft purchase request for the project via the existing `createManualFilmDraft`; the window shows «нет на складе — заявка PUR-…».
- Services: a per-sq-ft service added to a project whose windows already carry another service stayed «ждёт замера» at $0. The cashier now opens «<услуга> — на какие окна?» (`openOfferingWindowsPicker` / `saveOfferingWindows`); pending rows say «не стоит ни на одном окне — $0 · Выбрать окна».
- Duplicates: direction tiles in «Касса проекта» repeated the direction cards below — removed (only «+ Добавить направление» stays). `orderPrice` (м² × price per м²) was still used by the projects list and reports ($468 for a $1 900 project) — now the project revenue; the list shows sq ft.
- Verification: `measure-unblock.test.ts`; updated direction-windows and estimate-workflow tests; legacy suite passes (20 Prisma files fail locally only for the missing engine); TypeScript passes; harness walk: measurer save & exit, owner add-and-order film (PUR draft), Magnetron → window picker → window moved.

## 2026-10-24 handoff — field cabinets, Invoice, Stripe key on the server

- Branch: `claude/field-cabinets-invoice`, based on `main` after PR #376.
- Owner, 2026-10-24: «проверь роль замерщика со всего кабинета и мастера»; «хочу отправить инвойс коммерческим клиентам, чтобы они платили по счёту… снять зависимость от Stripe»; «ключ от Stripe в CRM».
- Measurer: «Сегодня» is local-time (`localDateKey`), the hero says when (`fieldDayLabel`: сегодня / завтра / просрочен · date) and one button from `measurerOrderPrimaryAction` (Принять → Начать/Продолжить → Замер сдан), numbers are Сегодня / Впереди / Сдано за месяц; cards show direction chips in their colours and sq ft (no м²); «Мои замеры» lists open first, then «Сданные». The canonical constructor left the measurer menu; the project card speaks to the measurer and «← Мои замеры».
- Measurement studio: a window is measured for a service of the project (`ms-offering`, `applyWindowOffering`), the film list is that service's films with the cashier's film preselected and «— уточнит менеджер —». «✓ Завершить замер» is inside the studio (`measureStudioFinish`) and lists what is missing in place. The measurer may leave the film to the manager (`orderMeasurementCompletionIssues(o, { film })`); the KP still requires it.
- Installer: «Сегодня» opens on the next job with its one step (`installerOrderPrimaryAction`), overdue jobs say so, «Заработано за месяц», tasks first, map folded. Task cards use the same next step (finishing no longer bypasses «Мои услуги»), the project shows «Ваша выплата», in-progress step «Отметить мои услуги выполненными». Project numbers use the local date (was UTC).
- Invoice: project money actions → «Счёт (Invoice)» (`openProjectInvoice`, production-stages.js): INV-<project> number, Net 15 for commercial / Due on receipt, balance / deposit / custom amount, PO #, bill-to company + attn, English lines (+ adjustment to the project total), payment by bank transfer / Zelle / check from settings; opens a printable page (Save as PDF), saved in `o.invoices` + timeline; «Текст для письма» copies an email. Settings: «Банковский перевод (ACH / wire)» clarified, check payee/mailing address added. Bank details are entered by the owner, never sent in chat.
- Server reads bank details from `achInstructions` (the settings field) — the client KP page showed bank transfer «not configured» because it read a non-existent `bankTransferInstructions`.
- Stripe: the secret key was never stored (sanitize clears `settings.stripe.secretKey`), so the CRM field silently did nothing and the browser called api.stripe.com with it. Now: `StripeSettings` table (migration `20261024120000_stripe_settings`), key encrypted with the bank-secret envelope; `/api/v1/settings/stripe` GET (owner+manager status: mode, `sk_…1234`), PUT/DELETE owner only; `/payment-link` and `/payment-status` make links and check payments on the server. Env `STRIPE_SECRET_KEY` still wins. Browser holds no key and no api.stripe.com calls. Stripe is optional; without it the card option just isn't offered.
- Client documents: services get «Name for the client (EN)»; Russian names fall back to a known English name (Силикон → Structural Silicone) in KP, act and invoice.
- Verification: new `field-cabinets-invoice.test.ts`, `stripe-settings.test.ts`, bank-instructions test; updated surveyor, order-visibility, order-workspaces, service-progress, project-constructor, estimate-workflow, service-units tests. Locally all legacy tests pass; 20 files that open Prisma fail here only for the missing query engine (no network to binaries.prisma.sh) — CI is the check. TypeScript passes. Phone walk-through in the local harness: measurer accept → studio → finish; installer accept → start → done → act signature; invoice PDF.

## 2026-10-24 handoff — Zelle from CRM settings, card fee 3%

- Branch: `claude/zelle-and-card-fee`, based on `main` after PR #375.
- Owner, 2026-10-24: clients should pay by Zelle; a card payment passes Stripe's fee to the client («доплата за карту»). Zelle details given: zufarast@gmail.com, ROLANPRO LLC.
- The client KP page showed every method «not configured» because Zelle/bank details were read only from server env vars. `protectedPaymentInstructions` now falls back to the CRM settings (`settings.clientPayments.zelleRecipient` / `zelleRecipientName` / `zelleEnabled`, `bankTransferInstructions`) in the legacy workspace; env still wins.
- Card fee `PAYMENT_SYSTEM_FEE_PERCENT` 3.5 → 3 (Visa's surcharge cap, ≈ Stripe's rate); Stripe checkout description/metadata use the constant; checkouts created at 3.5% still verify (`LEGACY_PAYMENT_SYSTEM_FEE_PERCENTS`). Client texts say «card processing fee 3%; Zelle and bank transfer have no fee».
- Open (owner): surcharging needs notice to Stripe/Visa 30 days ahead, credit cards only (no debit), and California law restricts surcharges — the owner was told and chose the surcharge.
- Verification: two tests in `public-options.test.ts`; fee tests updated; full suite 815/815; TypeScript passes.

## 2026-10-24 handoff — direction windows and the KP window

- Branch: `claude/direction-windows`, based on `main` after PR #374.
- Owner, 2026-10-24: «когда выбираешь направление, оно должно открываться в окне отдельно и добавлять свои услуги… и КП тоже самое»; «дизайн должен остаться как есть… самое главное везде цветовые решения». A phone mock-up (Design canvas «Проект по направлениям — новый путь») was approved first.
- `openProjectDirectionWindow(oid, key, step)` (production-stages.js): the calculation workspace frame in the direction's `rpDir` colour, three steps Услуги → Замер → Цена with only that direction's lines, pending services, windows and money (owner: direct cost and margin). The project-card direction tiles and «Открыть направление →» open it. «+ Услуга направления» opens the cashier at that direction with `returnTo: 'direction'`, which comes back to the window; «Открыть замер этого направления» selects that scope in the measurement modal, whose header gets «← К направлению».
- `openProposalWizard(oid, step)`: Состав (direction blocks in their colours, total, deposit, readiness issues) → Как увидит (the client page in an iframe) → Отправить (WhatsApp, SMS, Email, copy link via the existing `premiumMarkProposalSent` / `premiumSendCanonicalProposal`). «Собрать КП» runs the existing approve/generate; `openPremiumProposalManagerModal` redirects into the window while it is open or building (`proposalWizardActive`), and the studio stays reachable («Все настройки КП»). Next actions «Расчёт готов → КП», «Сформировать КП» and «Отправить КП клиенту» open the window.
- Phones: `.rp-dirwin` skips the mobile auto-layout; the window is a 4-row grid so the step row does not stretch.
- Verification: new `direction-windows.test.ts`; one next-action assertion updated; full suite 813/813; TypeScript passes; local full cycle passes; KP window flow (compose → build → preview → WhatsApp → sent) and phone/desktop screenshots checked.

## 2026-10-24 handoff — senior in the crew, commission as one number

- Branch: `claude/senior-installer`, based on `main` after PR #373.
- Owner, 2026-10-24: the crew splits the job equally and the senior gets +10% of his share (1000 → 500 and 550); the manager earns 5% of gross revenue.
- `installerSeniorFactor(user)`: `user.installerLevel === 'senior'` multiplies that installer's per-sq-ft share by 1 + `settings.seniorInstallerBonusPct` (default 10), in both `orderInstallerPayoutForUser` definitions (HTML and production-stages, incl. stage pay). «Общие ставки компании» has «Надбавка старшему в бригаде, %» and the «Старшие в бригаде» checkboxes (house term: no «старший специалист»).
- Migration `_commissionMirror20261024` copies each manager's `payConfig.commissionPct` (what payroll uses; Danil 5%) over the stale top-level copy (10%).
- Verification: senior split test in `rates-directory.test.ts`; full suite 809/809; TypeScript passes.

## 2026-10-24 handoff — one rates directory

- Branch: `claude/rates-directory`, based on `main` after PR #372.
- Owner, 2026-10-24: «единый справочник… все ставки… единый источник правды»; no personal installer rates.
- Installer rates came from six places (service, settings by direction, settings by service code, per film, employee card, old server price list) with a silent fallback chain. Now `windowServiceInstallerRate` / `installerRateForQuickLine`: a row of a directory service pays that service's rate, the same for everyone (0 means $0); only rows made before the directory fall back to the old direction rates. Employee per-sq-ft, category and work-type rates are removed from the pay editor and ignored; the warehouse no longer shows a rate per film; the old calculator price list no longer edits or syncs installer rates (`syncLegacyInstallerServiceRate.enabled` off).
- Migration `_ratesDirectory20261024`: a priced per-sq-ft service without a rate gets the rate it was actually paid (production: A2 Security → $5.60) and `installerRateNeedsReview`; the card says «перенесено из старых настроек — проверьте» until the owner edits it.
- «Услуги и цены» → «Общие ставки компании»: deposit %, deposit cap, project profit tax %, commission per active manager (one number: `payConfig.commissionPct`, mirrored to the legacy field).
- Verification: new `rates-directory.test.ts`; affected tests updated; full suite 808/808; TypeScript passes.

## 2026-10-24 handoff — installer card fixed, one deposit rule

- Branch: `claude/team-and-deposit`, based on `main` after PR #371.
- Production audit: the CRM had no active installer. Root cause: two employees (installer zufa2012@yandex.ru and consultant ataevzufar888@gmail.com) were both linked to legacy cards u_z1/u_i1, so every directory load overwrote the installer cards with the consultant's role. `resolveSharedLegacyIds` gives a shared card to the employee whose email is on it (else the earliest), and `loadDirectoryMembers` persists that; the other employee gets their own card.
- Owner, 2026-10-24: «аванс 10 процентов не больше 1000». `companyDepositFor` (settings `advancePct` 10, `depositCapUsd` 1000, applied once via `_depositPolicy20261024`) replaces every hard-coded 30%; the KP deposit uses it too, residential still capped by the California 10% / $1,000 rule; the server fallback `calculateSuggestedDeposit` is 10% / $1,000 for commercial as well. Settings show «Аванс не больше, $».
- Verification: new tests in `directory.test.ts` and `kp-and-flow.test.ts`; full suite 805/805; TypeScript passes.

## 2026-10-24 handoff — phone flow: back buttons, cashier row, simpler project form, one services list

- Branch: `claude/mobile-flow`, based on `main` after PR #370.
- Owner, 2026-10-24 (phone screenshots): no way back from the calculation and the KP, cashier steps stacked as full-width buttons, project creation hard to read, and on «Услуги и цены» a second «Услуги» list under the directions that looked like a duplicate.
- «Услуги и цены»: the old server price list (`renderCanonicalServicePricing` services + add-ons) only feeds the «Калькулятор» page, not projects, cashier or KP. It is now one closed block «Прайс быстрого калькулятора» under the directions, with that explanation; nothing deleted.
- Back: «← К проекту» in the calculation header and in Proposal Studio («← К списку КП» when opened from the registry).
- Cashier: `mobile-workspace.ts` auto-layout passes skip `.rp-cashier` and `[data-rp-keep-layout]`; on phones the steps are one swipeable row. A material list over 8 films folds by series with «Материал уточним на замере» first.
- Calculation footer on phones: hint clamped to two lines, «Сохранить черновик» beside the main button.
- Project form: the chosen client is one line with chips and «Сменить»; segment/relationship fold under «Сегмент и тип клиента · изменить»; one «Адрес объекта» (a select only with several addresses, «+ Другой адрес»); the «старым форматом» address warning is no longer shown here; plain hint for «Услуги проекта».
- Verification: new `mobile-flow.test.ts`; full suite 803/803; TypeScript passes; local full cycle (client → payment, signature) passes on desktop; phone (390 px) screenshots of form, cashier, calculation and KP checked.

## 2026-10-24 handoff — films by direction when a service has none linked

- Branch: `claude/films-by-category`, based on `main` after PR #369.
- Owner, 2026-10-24: «ты выбираешь направление, категорию и под эту категорию плёнку из списка». A service without linked films (production: Silver, Ceramic, A2 Security) left the window's «Материал» list empty and the server refused windows whose film was not in `filmIds` — so the calculation could not be approved and no KP could be made.
- Rule now, the same in the browser (`serviceOfferingAllowedFilmIds`) and on the server (`filmAllowed` in `service-solutions.ts`): linked films restrict the choice; with none linked, every non-archived film of the service's direction is allowed. The browser uses it for the window picker, the cashier material step, quick lines, defaults and every validity check; the directory editor and the code that adds links still read the raw `filmIds`. The owner's «привяжутся к услуге» group appears only when a service already has links.
- Verification: the film test in `flow-fixes.test.ts` rewritten for the rule; new server test in `service-packages.test.ts`; full suite 797/797; TypeScript passes.

## 2026-10-23 handoff — client signature under the act, CRM message cards

- Branch: `claude/act-signature`, based on `main` after PR #368.
- Act: the installer's «Подпись клиента под актом» and the manager's next step open `openActSignature` — the completed work in English (KP line titles), client name, a finger-signature canvas (`touch-action:none`) and an acceptance checkbox. `confirmActSignature` requires all three, stores `o.actSignature` {name, signedAt, collectedBy, image (PNG data URL, a few KB), work}, adds an `act_signature` timeline entry and moves the project to `act_signed`. The project header shows «Акт подписан клиентом: … · Открыть акт»; `openSignedActDocument` opens a printable certificate of completion with the signature.
- Messages: `window.alert` now opens a CRM card (`crmNotice`, layer outside `#app`, queued, Enter/Esc/«Понятно»), kept in sessionStorage so a message shown right before a reload appears again. `confirm` stays native (synchronous callers).
- Card: the «Создать или связать замер» suggestion is gone — the measurement is already the main next-step button.
- Verification: new `act-signature.test.ts` (4 tests); one test updated for the new act action; full suite 796/796; TypeScript passes; the full cycle with the on-screen signature passes in a local copy (empty signature refused with a CRM card, signed act stored and shown).

## 2026-10-23 handoff — KP drawing, one service path, direct installation scheduling (Owner's second pass)

- Branch: `claude/kp-and-flow`, based on `main` after PR #367.
- KP technical drawing: every window in the published KP carries `width_in`, `height_in`, `window_type` (English part), `panels` and `panel_layout` (`premiumWindowDrawingData`); the client page draws each window to scale with its panes and sizes (`WindowDrawing` in `client-proposal-view.tsx`, styles `.proposal-window-drawing*` in `globals.css`). The cover counts openings (was sq ft as «windows») and the line chips show «N windows · X sqft».
- KP language: films read «Madico Sunscape Select 15» (`premiumCatalogTitleEn`, `projectLineMaterialNames(line, { en: true })`) instead of the Russian category label; standard room names and «Окно N» are translated on the English page; quantities and sq ft rounded to hundredths; panes keep hundredths of a millimetre (36×48 in = 12 sq ft, was 12.0079).
- Deposit: `orderExpectedDeposit` takes the KP's «к оплате при подписи» (fallback: advance % of settings) — KP $90 and CRM $270 no longer disagree.
- One way to add a service: the per-direction dropdown in the project card became «+ Услуга в направление», opening the cashier at that direction; the calculation's free line is «+ Своя строка» with a tooltip.
- Installation: the next step «Назначить монтаж» opens the crew-and-date form; «Та же дата и бригада для всех услуг» copies the first service to the rest (`projectScheduleCopyFirstToAll`); while installation is planned the next step shows date and crew instead of «Заказ под контролем». The stage-aware `projectSetServiceProgress` override (production-stages.js) also warns on no photo / future date. «Отметить КП принятым» and «Подписать акт» ask for confirmation.
- Verification: new `kp-and-flow.test.ts` (6 tests, incl. a server-side render of the client KP); one workflow test updated; full suite 792/792; TypeScript passes; the whole cycle (client → project → cashier → measurement → calculation → KP publish with the server's snapshot rules → share → accept → deposit → confirm sizes → production → schedule → installer → act → payment → close) passes end to end in a local copy.

## 2026-10-23 handoff — third batch from the Owner's user test (confirm all sizes, calculation clarity, closing warnings, compact header)

- Branch: `claude/flow-fixes-3`, based on `main` after PR #366.
- Measurement: «✓ Подтвердить все размеры (N)» in the footer (`managerConfirmAllWindowMeasurements`, `managerConfirmableWindows`) confirms every window with typed sizes in one dialog that lists them; windows still on the typical size are named and left; one history entry.
- Calculation: KPI reads «Валовая прибыль / маржа»; the quick card «Плёнка с отходом раскроя»; the lines table note explains why project cost is above the sum of lines. Section 6 is a folded «Чистая прибыль с долей расходов компании · оценка» (remembers open state) and, when the project is the only one of the month, says that all monthly fixed costs fall on it instead of showing a bare −$8 575.
- Installation: marking a service (or «Мои услуги выполнены») done with no photo in the project, or before its planned day, asks first (`projectServiceDoneWarnings` / `projectConfirmServicesDone`) — a warning, never a lock on field work. «Акт подписан» asks «Клиент подписал акт…?».
- Header: compact desktop paddings for the measurement header and progress steps (phone/tablet rules unchanged).
- Verification: new `flow-fixes-3.test.ts` (4 tests); label tests updated; `service-progress.test.ts` stubs `confirm`; full suite 786/786; TypeScript passes; confirm-all, folded net profit and header checked in a local copy of the CRM.

## 2026-10-23 handoff — second batch from the Owner's user test (sizes, KP sent state, drafts, labels, client card)

- Branch: `claude/flow-fixes-2`, based on `main` after PR #365.
- Sizes: a new window starts with `sizePlaceholder: {width, height}` — the typical size draws it, the inputs stay empty with the size as an orange hint, area shows «—», «Размеры» is not green, finishing the measurement / approving the estimate / confirming exact sizes ask for typed sizes (`windowSizeEntered`). Typing a size clears the flag; older windows count as measured.
- Inches: `measureInputToMm` keeps hundredths of a millimetre, so 72 in reads back as 72 (was 72.01, 36 → 35.98).
- KP: publishing only makes the link (`prop.publishedAt`, timeline «ещё не отправлена»); the KP and project become «Отправлено» when the manager shares it (`premiumMarkProposalSent` on WhatsApp / SMS / «Скопировать ссылку»; email already did). The next step reads «Отправить КП клиенту» meanwhile (`projectProposalNextAction`). «КП принято» from the card marks the latest open proposal Accepted. Manager modal in Russian (`premiumStatusLabelRu`); the client portal keeps English labels; opening the modal no longer overwrites the clipboard.
- Directory: a service with the default name «Новая услуга» and no price is a draft (`serviceOfferingIsDraft`) — hidden from the cashier and pickers, shown to the owner with a «Черновик» note; projects that already use it keep it.
- «Ближайшее событие» no longer shows a finished measurement; the fallback takes only future events.
- Labels: direction short names in Russian (Солнцезащитная, Смарт, Защитная, Декоративная, Приватная); the work order shows the access label and the glass card title instead of raw codes.
- Client card: the search text fills name/phone/email; phones are stored as +1XXXXXXXXXX (`normalizeClientPhone`, server matching is E.164 too); empty required fields are outlined and scrolled to; a note explains that without consent the client gets no SMS/email; the B2C company block is really hidden (a later `.grid` rule beat `.hidden`).
- Lin ft lines are 0 (unknown) until windows exist when the project needs a measurement — no «Сумма $5» before any price.
- Verification: new `flow-fixes-2.test.ts` (9 tests); two existing tests updated for the intended KP change; full suite 782/782; TypeScript passes; client card, cashier and placeholder sizes checked in a local copy of the CRM.

## 2026-10-23 handoff — fixes from the Owner's end-to-end user test (payment, deposit, estimate reset, films)

- Branch: `claude/flow-fixes`, based on `main` `50d9cee` (after PR #364).
- Payment: «Отметить оплату» set `payment_received` with $0 recorded and $800 still owed. Now `ensurePaidForStatus` (called in `changeStatus`) refuses `payment_received`/`completed`/`review_received` while `orderAmountDue(o) > 0` and opens the payment form; the act-signed next step is «Получить оплату» (amount, method, date). A partial payment is saved and the status waits; once payments cover the price the status follows (`state._paymentModal.thenStatus`). Payment dates default to the user's local day (`paymentLocalDate`).
- Deposit: `markDepositReceived` used to add to `o.paid` without a payment record. It now opens the payment form with the KP deposit (`orderExpectedDeposit`, advance %) and records a real payment. After acceptance the first next step is «Получить аванс» (`projectDepositExpected`: deposit terms, nothing paid, not waived). It does not block work — «Без аванса» (`waiveProjectDeposit`) records who decided and why. Agreed post-pay asks for nothing.
- Estimate reset: confirming unchanged sizes or picking facade/installation side reopened an accepted calculation and production readiness (three loops per project). `invalidateProjectEstimate` now keeps the approval while `projectEstimatePriceFingerprint` (line qty/price, area, total) is unchanged, and keeps production readiness while `projectProductionFingerprint` (sizes, panels, film, film direction) is unchanged. Fingerprints are stored at approval / production confirmation; older approvals without one behave as before.
- Readiness: production readiness now lists `orderTechnicalMeasurementIssues` (glass, sides, access), so «готово» no longer leads to a refused schedule.
- Films: a service without linked films left an empty «Материал» list and a measurement that could not be finished (in production Magnetron, Silver, Ceramic have none). The owner now sees «Другие плёнки направления — привяжутся к услуге»; choosing one (after a confirm) adds it to `offering.filmIds` and sets the window. Others see a hint that the owner links films in «Услуги и цены». The server rule (window film must belong to the service) is unchanged and satisfied.
- Verification: new `flow-fixes.test.ts` (8 tests); 4 sliced tests stub the new guard; full suite 773/773; TypeScript passes; deposit, film linking, approval survival and partial→full payment walked through in a local copy of the CRM.

## 2026-10-23 fix — window works visible on the window card

- Branch: `claude/window-services-fix`, based on `main` `c4b192a` (after PR #363).
- Found in the Owner's end-to-end user test (client → project → cashier → measurement → calculation → KP → production → installation → act → payment): the «Работы на этом окне» chips sat inside the collapsed «Стекло, доступ и технические характеристики» block, which also collapsed again after every edit, so the ticks were effectively hidden. They now render right after the window sizes.
- The «Работы на окнах» bar compared ticked windows with the ticked set itself, so «1 из 2» offered «снять со всех». It now compares with all candidate windows (the parent service's windows for a package component), shows «N из M» against them, and is hidden until the project has a window.
- Verification: `window-services.test.ts` updated (+partial state, no-window case, chips outside the technical block); full suite 765/765; TypeScript passes; measurement re-rendered locally with the real stylesheet.

## 2026-10-22 handoff — works ticked on individual windows in the measurement

- Branch: `claude/window-services`, based on `main` `0a2d411` (after PR #362).
- Owner's ТЗ кассы («Что требуется на окне»): a size-free service of the project — silicone by lin ft, a per-piece work such as removal of old film — can now be ticked on each window in the measurement, and «на все окна» ticks the whole project (or every window of the package's parent service for an included component).
- Model: `win.serviceIds: string[]`. `projectWindowsForService(o, offeringId, parentId)` returns the ticked windows; while **no** window of the project is ticked for a service the line keeps its old meaning — every window (every parent window for an included line) — so existing projects keep their quantities. `projectWindowServiceLines(o)` lists the lines a window can carry (lft/piece, not quick lines).
- Quantities: lin ft = perimeter of the ticked windows; pieces = sum of their quantities (once a window is ticked). `projectIncludedQty` and the lft auto-sync in `syncProjectIncludedServices` use the same helper; ticking a window clears `qtyManual`, invalidates the estimate and refreshes only the measurement modal (no full render).
- UI: chips «Работы на этом окне» in each window card (direction colour via `orderServiceCardStyle`, measure of that window shown under the name) next to the existing removal checkbox; a «Работы на окнах:» row under the measurement progress with «N из M» / «все M» and «на все окна» / «снять со всех» per service (`managerToggleWindowService`, `managerSetServiceOnAllWindows`, `managerWindowServiceChipsHtml`, `managerWindowServicesBarHtml`).
- Server: window fields are passed through unchanged, so `serviceIds` needs no schema change.
- Verification: new `window-services.test.ts` (6 tests: legacy meaning, quantities, manual qty, all/none, package parent scope, chips/bar markup); full suite 765/765; TypeScript passes; chips and bar rendered with the real stylesheet. GitHub CI, merge, deploy and the Owner's check remain.

## 2026-10-22 handoff — a service may be offered in several directions

- Branch: `claude/service-directions`, based on `main` merge `6524b58`.
- Owner, 2026-10-22: when a service is created in «Услуги и цены» the owner must pick which direction(s) it relates to, so that at project creation it is pulled in under each of them (silicone under protective and smart; high-access work under every film direction). Until now a service lived in exactly one section.
- Model: `offering.direction` stays the home (edited there; films live there); new `offering.directions: string[]` lists the other directions a **size-free** service is also offered in. A per-sq-ft service cannot be shared (its films and measurement belong to one category); switching a shared service to sq ft clears `directions`.
- Directory: each size-free service gets «Также предлагать в направлениях» checkboxes in the direction colours; the other sections show «Также предлагаются здесь: … (из «…»)». `serviceOfferingsFor(direction)` now includes shared services (`homeOnly: true` for the editor).
- Project: `projectAddOfferingLine(oid, offeringId, serviceType)` and `projectOfferingLine(offering, qty, serviceType)` keep the direction the service was sold under (`offeringServiceTypeIn`); a package component follows its parent's direction (`projectOfferingServiceType`). Cashier passes the chosen direction from the card; the intake remembers it (`state._newOrderDirectionsByService`, `newOrderOfferingServiceType`) so `createOrder` builds `serviceTypes` and lines from the chosen direction, not the home.
- Server: `directions` is validated (known directions, size-free only); a line may be sold under any direction the service is offered in.
- Verification: `service-cashier.test.ts` +2, `service-units.test.ts` +1, pattern tests updated; full suite 758/758; single-definition guard passes; directory rendered with the real stylesheet. GitHub CI, merge (after hotfix #360), deploy and the Owner's check remain.
## 2026-10-22 hotfix — the server accepts «Общее по объекту»

- Branch: `claude/general-server-fix`, based on `main` merge `6524b58`.
- PR #358 added the `general` direction on the client only; `service-solutions.ts` still validated `offering.direction` against five directions and mapped project lines through `DIRECTION_BY_SERVICE_TYPE` without `general_works`, so the Owner's save of a general service (and any project with a general line) was refused with «Укажите направление и название услуги» / «Услуга не соответствует направлению проекта».
- Fix: `SERVICE_DIRECTIONS` gains `general`, `DIRECTION_BY_SERVICE_TYPE` gains `general_works`, and a general service per sq ft / lin ft is refused server-side as well.
- Verification: `service-units.test.ts` +1 (directory save, project line, sq-ft refusal); full suite 756/756.

## 2026-10-22 handoff — measurement window card layout on tablet and phone

- Branch / PR: `claude/measure-window-layout` / #359, based on `main` merge `a7e3db1`.
- Owner, 2026-10-22 (iPad screenshot of «Замер объекта»): field labels broke letter by letter, inputs were a few characters wide, the select was cut, «Удалить окно» sat on its own full-width row.
- Cause: `.manager-window-card-body` is a two-column grid (solution | window type) with three children — the `.manager-window-fields` block fell into the first column (170–180 px) and split three fields across it; the global `overflow-wrap: anywhere` from PR #55 then broke label words. `.manager-window-card-head` had three tracks for four children, so the delete button wrapped onto a new row.
- Fix (CSS only): the field block spans the card body and uses `repeat(auto-fit, minmax(150px, 1fr))` at every breakpoint (desktop 4–5 columns, iPad portrait 4, phone 2); labels wrap at spaces only; the head has four tracks and on ≤840 px becomes a wrapping flex row. First column on ≤1180 px is `minmax(200px, .9fr)`.
- Verification: `measurement-ui.test.ts` +1 layout guard; full suite 752/752; single-definition guard passes; window card rendered with the real stylesheet at 1080, 820 and 390 px. GitHub CI, merge, deploy and a check on the Owner's iPad remain.
## 2026-10-22 handoff — «Общее по объекту»: works without a film in the cashier

- Branch: `claude/general-services`, based on `main` merge `a7e3db1` after PR #356.
- Owner, 2026-10-22: besides film services the project needs works that belong to the site, not to a film — removal of old film, washing, electrician, equipment rental, a contractor (ТЗ кассы, level 4 and «Общее по объекту»). Until now every service had to belong to a film direction, so such works could neither be created in «Услуги и цены» nor chosen at the cashier.
- `ORDER_PRIMARY_SERVICES` gains a sixth entry `general_works` (`general: true`, catalogCategory `general`); `SERVICE_OFFERING_DIRECTIONS` gains `general`. The directory shows the group «🧰 Общее по объекту» with its own «+ Добавить услугу»; its services are size-free only (`serviceOfferingUnitsFor`: piece, zone, fixed, custom — never sq ft / lin ft; a saved sq-ft unit falls back to per piece). `filmDirections()` keeps film-only selects (quick-line direction, lead capture) and measurement scopes untouched.
- Cashier: general works appear as a separate add-on group under any film direction, and «Общее по объекту» is also a direction card of its own (no film step). Intake: a general work alone can be the whole project, but once a film direction is chosen it becomes the incoming request (`toggleNewOrderOffering` orders film first).
- No seeded services: the Owner creates the real works and prices in «Услуги и цены» → «Общее по объекту».
- Verification: `service-cashier.test.ts` +2, `project-intake-sequence.test.ts` +1, `service-units.test.ts` updated for the sixth group; full suite 754/754; single-definition guard passes; add-on screen rendered with the real stylesheet. GitHub CI, merge, deploy and production smoke remain.

## 2026-10-21 handoff — service cashier in the new-project form

- Branch: `claude/new-project-cashier`, based on `main` merge `5f33d6a` after PR #354.
- Owner, 2026-10-21 (voice): the cashier was meant for the moment the manager creates a project, not only for an existing card. Step «3. Услуги проекта» of the new-project form no longer lists checkboxes: it shows the chosen services (direction colour, «исходный запрос» on the first, chosen film, included components, «Убрать») and a «+ Услуга» button that opens the same cashier.
- Because the form is the open modal and holds typed fields, the intake cashier renders on its own layer (`#rp-cashier-layer`) above it instead of replacing `state.modal`; it reads the intake state as its scope and commits through the existing `toggleNewOrderOffering` / `setNewOrderOfferingMaterial`, so `createOrder` and everything after it are untouched.
- Verification: `service-cashier.test.ts` +2 (intake layer/scope/commit, field-role guard), `project-intake-sequence.test.ts` updated for the list; full suite 750/751 with one unrelated flaky test (`bank-feeds.test.ts` encryption case) that passes in isolation on this and on the previous `main`; single-definition guard passes; intake list and overlay rendered with the real stylesheet. GitHub CI, merge, deploy and production smoke remain.

## 2026-10-21 handoff — service cashier (касса услуг)

- Branch / PR: `claude/service-cashier` / #354, rebased onto `main` merge `d2a5bf0` after PR #353.
- The «+ Услуга в проект» dropdown on the Project card and the estimate workspace is replaced by the cashier modal (Owner, 2026-10-19): direction → service → film → add-ons → «Добавить в проект». Cards take the direction colour from the shared entity tokens (`--svc-color`), inactive services and archived films are left out, a per-sq-ft service already in the project is shown as «уже в проекте», an included package component is listed in the summary and never offered twice.
- No data-model change. The chosen service, film (`offeringCatalogIds` + windows without a film) and add-ons enter the project through the existing `projectAddOfferingLine`, so estimate, Proposal, included services, schedules and work orders are untouched. From the card the edit stays on the card (`projectCardEdit`); from the estimate workspace the cashier returns to it.
- Verification: `service-cashier.test.ts` (6 tests: guards, flow, back-navigation, commit, return paths), `project-card.test.ts` updated for the button; full suite 744/744; single-definition guard passes; desktop and 390 px renders of all four steps checked with the real stylesheet. GitHub CI, merge, deploy and a production smoke check remain.
## 2026-10-21 handoff — employee ghosts

- Branch / PR: `claude/employee-ghosts` / #353, merged to `main` as `d2a5bf0`; CI (tests/typecheck/build, clean-database gate) passed before merge.
- Owner, 2026-10-20: a deleted surveyor kept appearing in crew, manager and task pickers after the Owner re-created himself under the same email. Cause: `applyEmployeeDirectory` left legacy cards no PostgreSQL employee is linked to untouched, so a former employee's card stayed `active: true` forever; and nine legacy pickers listed `db.users` without the active filter (the dispatch calendar checked a non-existent `isActive` field).
- Fix: unlinked cards are switched off on every read/save — the card and its id stay for historical orders, and re-linking turns it back on. One helper, `activeUsers(roles)`, now feeds the manager, cold-call, task team/assignee, task candidate, Telegram chat-id, Zadarma extension and dispatch lists.
- Verification: `directory.test.ts` (archive/relink rule) and `employee-pickers.test.ts` (helper + no raw `db.users` pickers); full suite 742/742; single-definition guard passes. GitHub CI, merge and deploy remain. After deploy the Owner should review «Команда → Архив сотрудников», where every ghost will now sit.

## 2026-10-20 handoff — safe employee deletion

- Added an explicit owner-only `Удалить` action to the canonical employee directory.
- Deletion is intentionally a reversible archive: login is disabled and the employee leaves new assignment lists, while historical projects, field work, payroll accruals, and audit records keep their employee reference.
- The active owner cannot delete their own account; the existing last-owner guard remains in force. Archived employees are hidden from the working list under a collapsed `Архив сотрудников` and can be restored through `Изменить`.

## 2026-10-20 handoff — legacy single-definition stability guard

- Branch: `codex/legacy-single-definition-guard-20261020`, based on production `main` merge `3a1c6cf` after PR #348.
- Production regression found during an authenticated smoke check: opening «Проекты» could fail with `orderPlannedAreaSqft is not defined`. `composeProductionHtml` treated a one-line overridden function as multiline and removed the following helper. The composer now terminates one-line declarations on their own line, and its tests assert both the generic preservation case and the real planned-area helper in the served HTML.
- Root cause found: `private/legacy/rolanpro-crm-cloud.html` declared `printWorkOrder` twice. The later obsolete global function silently replaced the canonical renderer, so a printed work order could omit the unified project services, each service's crew/date, site access and Smart installation plans even though the newer UI and tests existed earlier in the file.
- Fix: the obsolete shadow printer is removed. `legacy-script-integrity.test.ts` parses the real inline script with the TypeScript parser and fails on any repeated top-level function declaration; it also requires the sole work-order printer to use `renderWorkOrderHtml(order, true)`.
- Audit: `docs/LEGACY_CRM_STABILITY_AUDIT_2026-10-20.md` records the measured monolith size, overlapping legacy PR risk, persistence risk and a phased no-rewrite remediation plan.
- Verification: the production-composer/project focused suite passes 22/22 and the full suite passes 734/734. `git diff --check` passes. Local Prisma CLI loading and `next build` both stall on this host before diagnostics; the existing local generated Prisma Client is older than the schema, so local TypeScript reports unrelated missing generated fields. Clean GitHub CI must regenerate Prisma and provide the required TypeScript, production-build and clean-database gates. No production data or deployment changed.

## 2026-10-19 handoff — unified entity colour tokens

- Branch / PR: `codex/entity-color-tokens-20261019` / #348, based on current `origin/main`; source patch `pr1-entity-color-tokens.patch` applied cleanly.
- `src/features/legacy-crm/entity-tokens.ts` is now the single colour/icon source for the five film directions, add-on services, stock levels and shared frame colours. The `/legacy-crm` route injects its CSS variables and `window.RP_ENTITY` before the legacy script runs.
- Seven legacy direction palettes and five stock-badge call sites now read the shared tokens, so Project cards, measurement, catalog, calendar, kanban, Academy and Warehouse no longer assign conflicting colours to the same entity.
- Verification: full local automated suite passes 730/730; inline legacy scripts compile through the suite; `git diff --check` passes. GitHub CI for PR #348 passed the clean-database/end-to-end gate, test/typecheck/production build and review-response checks. Production has not been changed; merge and deploy remain separate Owner decisions.

## Current task update — 2026-10-07

- Branch / PR: `codex/reference-scroll-calendar-cohesion` / #316, from `origin/main` at `42fe16d`; implementation head `7ffc2ae` passed all three required GitHub checks, including the clean database and phone/desktop browser gate.
- Reference-directory jitter is fixed without changing the data model: ordinary service, price, film-link, and catalog-cell edits save in place instead of rebuilding the complete CRM; the only structural service edit (unit type) captures the scroll position before rendering its changed fields.
- Calendar day, week, month, dispatch-map, event, navigation, filter, and field-role controls keep their existing behavior and now use the shared Rolan PRO design theme: the same 8 px surfaces, 6 px controls, navy-to-cyan active state, borders, typography, and restrained shadows as the rest of the CRM.
- Verification completed locally: 591/591 tests, TypeScript, 119-page production build, inline-script validation, and diff check pass. Release completion remains the normal protected path: final PR CI, merge to `main`, production deploy, then authenticated calendar and reference-directory smoke tests.

## 2026-10-11 handoff — issue #339 project command-center regressions

- Branch / PR: `codex/project-command-center-regressions` / #340, updated onto `main` merge commit `70bd57b` after PR #337; tracked by issue #339.
- Owner/Manager navigation now keeps both `Расчёт / КП` and `Документы / портал`, and exposes a pending client reschedule/cancellation request. The primary warning opens that request workspace, where the existing accept/decline flow remains the single write path.
- Review follow-up: client schedule requests are fail-closed to the owner or the project's assigned manager at the primary action, hidden workspace, direct workspace opener and resolver. Surveyors, installers and unrelated managers cannot render, open or resolve a request, and the denied resolver performs no save or client notification.
- `Ближайшие работы` now groups only future unfinished service lines. Past service dates, explicitly completed lines, and inferred completed lines of legacy closed projects cannot hide the real next work; the full calendar still retains its historical visits.
- Verification on the merged review-fix tree: 698/698 tests, 38 scoped workspace/stage/progress tests, TypeScript, the 121-page production build, inline-script coverage, and diff check pass. Fresh PR CI, merge, deploy and production smoke verification remain.

## 2026-10-11 review follow-up — PR #337

- Branch / PR: `claude/project-flow` / #337, merged to `main` as `70bd57b`; P2 follow-up was committed as `0498af9` on top of reviewed head `7b8162d`.
- The shared proposal-acceptance predicate now gates the production readiness check, the passport «Монтаж» action, and the schedule-workspace «Монтаж» action. A no-window project therefore skips film preparation but cannot offer an actionable installation before the Proposal is accepted.
- Verification of the P2 follow-up: 694/694 tests, the 74 scoped project-stage/estimate/card tests, TypeScript, the 121-page production build, and diff check passed locally; GitHub CI run `38164809310` passed before merge.

## 2026-10-08 handoff — Rolan PRO intelligent agent v1

- Branch: `codex/intelligent-agent-v1`, based on current GitHub `main` `38c9de0` after PR #318. The original checkout had unrelated local changes and a broken stale ref, so implementation uses an isolated fresh clone and does not touch that work.
- The existing AI assistant now has a role-safe «Пульс» and uses the approved `/landing/rolan-mascot.webp` as its entry point. Owner/Manager receive overdue-task, client-debt and missing-next-action guidance; Owner also receives the bank-review action; Surveyor and Installer receive only their next assigned field work.
- Suggested task creation requires confirmation, deduplicates open recommendations and records the agent source. The conversational data context now uses the canonical role-scoped order/client functions and omits money for field roles.
- Verification: 606/606 tests pass, including three new agent tests; all five inline scripts compile and `git diff --check` passes. Local TypeScript and production build were stopped after more than 30 minutes blocked on shared filesystem dependency reads without diagnostics; clean GitHub CI must provide those two gates before merge. No deployment or production data change has been attempted.

## Active pull requests

| PR | Purpose | Branch | State at last verification |
| --- | --- | --- | --- |
| Add CRM Operations Agent safe-write layer for Owner → ChatGPT → CRM commands | `codex/crm-operations-agent-init-09261547` / #241, issue #236 | ChatGPT + Codex review | HMAC service endpoint, allowlisted real CRM writes, durable idempotency receipt/audit, ambiguity handling, real backend IDs, migration, tests, typecheck and production build are implemented; latest CI is green; independent Codex review on the latest head is pending | Complete latest-head Codex review, merge only if no blocking findings, then configure secure runtime secret + service actor and run controlled non-production expense/project smoke tests before any production write |
| #19 | Hide project finance from surveyors and installers | `security/hide-project-finance-field-roles` | Open; review and merge still required |
| #18 | Enforce manager record scope | `security/enforce-manager-record-scope` | Open; review and merge still required |
| #17 | Remove embedded customer export | `security/remove-embedded-wiz-data` | Open; review and merge still required |
| #12 | Bootstrap Claude Builder transport | `feature/claude-builder-transport` | Open; completion state must be reviewed before reuse |
| #24 | Unified proposal delivery, public PDF, employee routing, and removal of duplicate PIN login | `codex/unify-crm-proposal-pdf` | Open; local checks passed, GitHub review/CI and merge still required |
| #98 | Employee email editing, password recovery, and canonical server login | `fix/employee-account-recovery` | Merged and deployed; post-merge security findings are handled by #99 |
| #99 | Revoke old sessions and make password-reset links atomically one-time | `fix/password-reset-session-revocation` | Open; first full CI green, final docs commit CI/security review required before merge |

Always re-check GitHub before acting; this table is a handoff snapshot, not a substitute for the live PR state.

## Confirmed system state

- `/legacy-crm` is the current operating workspace.
- The legacy workspace stores a large state payload through `LegacyWorkspace.payload`.
- Modern CRM modules use relational Prisma/PostgreSQL models.
- Legacy and modern records do not yet have one complete synchronization path.
- This split can produce different results between modules or devices.
- PostgreSQL must become the only source of CRM business data; browser storage may be used only as a disposable cache.
- GitHub `main` is the only source of released code.

## Confirmed duplication to consolidate

- Proposals currently have a legacy proposal flow and a separate modern `ProposalBuilder` flow, plus unused legacy fragments.
- Measurements currently have multiple legacy entry points, a standalone field HTML module, and a modern shared survey workspace.
- The standalone measurement module uses a local desktop file path and therefore cannot be a reliable cloud workflow.
- Legacy order/project cards and modern Project records are not yet one synchronized entity.

## Canonical target workflow

`Deal -> Consultation / Survey -> Measurement -> Proposal -> Agreement / Deposit -> Project`

Target modules:

- Survey and measurement: modern shared consultation/survey workspace.
- Proposal: one database-backed proposal builder; public proposal page is an output, not a second editor.
- Project: one modern Project record shared by scheduling, installation, finance, and operations.
- Permissions: surveyors and installers must not see project totals, margins, costs, or other financial data.

## Priority order

1. Review and merge or close PRs #17, #18, and #19 without duplicating their work.
2. Verify production deployment from the resulting `main` commit.
3. Define and test migration mapping from legacy workspace data to PostgreSQL records.
4. Make modern modules the only write path, then place legacy flows in read-only mode.
5. Consolidate proposal, measurement, and project-card entry points.
6. Remove dead legacy functions only after migrated records and production behavior are verified.

## Current task ownership

| Task | Branch / PR | Owner | Status | Next action |
| --- | --- | --- | --- | --- |
| Keep the measurement workspace stationary while entering width and height | `codex/fix-measure-scroll-jump-20261101` / #442 | Codex | Implemented for review: width, height and quantity changes wait for the browser to finish transferring focus before the canonical modal rebuilds, while the existing keyed scroll restoration remains intact; a closed or replaced measurement modal cannot be reopened by the delayed refresh. Focused checks pass 27/27; clean GitHub tests, TypeScript, production build, database migration/seed and end-to-end gates all pass | Review PR #442; merge/deploy only with separate explicit owner approval, then verify width → height → quantity on a real iPhone session |
| Simplify «Услуги и цены» to five direction cards with a focused service workspace | `codex/service-direction-browser-20261025` | Codex | Implemented locally from current `origin/main`: the entry screen contains only Smart, Solar, Protective, Decorative and Privacy; each direction opens its own responsive service workspace and editor. The canonical `settings.serviceOfferings` store, project calculations, Proposal generation, warehouse links and historical project snapshots remain unchanged. Focused checks pass (75/75, then 37/37 and 9/9 after copy updates); the complete CRM suite passes 858/858. Nothing was published or deployed | Run an authenticated desktop/phone visual review with the Owner; after approval, commit/open PR and merge/deploy only with separate explicit owner approval |
| Prevent legacy code layers from silently replacing canonical CRM behavior | `codex/legacy-single-definition-guard-20261020` | Codex | Obsolete second `printWorkOrder` removed; generic top-level single-definition guard added; 732/732 tests pass; local Prisma/build tooling stalls before diagnostics | Open PR and require clean GitHub TypeScript, build and database gates; merge/deploy only after explicit owner approval |
| Extend the B2B client card with correspondence addresses, multi-object access, and an optional client/partner cabinet | `codex/client-addresses-portal-access` stacked on `claude/client-card-b2b` | Codex | Implemented locally: the shared B2C/B2B contact form stores legal and mailing addresses separately from the existing multi-object address book; every client card can open the address book and set the primary object; a cabinet is created only by an Owner/Manager action and uses a renewable/revocable per-client token; the client view adds customer-safe chronology and never renders internal cost, payroll, profit, or margin. 470/470 tests, TypeScript, 113-page production build, and diff check pass | Commit and open a stacked PR against `claude/client-card-b2b`; review/merge the dependency chain before any production deployment |
| Replace the generic dashboard wall with the approved Precision Workbench operating architecture | `codex/precision-workbench-ui` / #297 | Codex | Implemented on current `main`: the canonical `/legacy-crm` shell now uses a quieter navy navigation rail and compact bright work surface; Owner/Manager «Сегодня» is an action queue backed by existing project data, with an eight-stage operating summary, explicit next steps, exceptions, and live installation progress; phone/tablet collapse to one column above the existing safe-area mobile dock. No API, finance formula, project workflow, or customer data was changed. Review corrected role-specific missing-assignee detection so a surveyor cannot satisfy an installer requirement or vice versa. Inline script validation, diff check, scoped architecture/mobile tests, and PR CI pass; no production deployment was attempted | Re-run clean CI on the reviewed head and complete authenticated desktop/iPhone/tablet visual check; merge only if clean, then request separate owner approval before production deployment |
| Move the CRM Claude assistant from a browser-stored Anthropic key to a protected server gateway | `codex/secure-anthropic-crm-agent` / #322 | Codex | Implemented for review: Owner/Manager-only `/api/v1/ai/claude` calls Anthropic server-side, validates bounded requests and allowlisted models, removes direct browser Anthropic calls and API-key inputs, and purges any historical key from saved legacy payloads. 428/428 tests, TypeScript, production build, and diff checks pass; no secret was committed or deployed | Review and merge PR #322; then, with separate owner approval, fund the Anthropic account, store `ANTHROPIC_API_KEY` only in the protected production environment, deploy from `main`, and run one authenticated CRM assistant smoke test |
| Load verified supplier catalogs and connect stock thresholds to purchase-request drafts | `main` via PR #253 | Codex | Merged and deployed as `ce190c8`: five supplier cards and 79 officially sourced catalog positions use the existing `LegacyWorkspace.payload` vendor/catalog/inventory/purchase-request structures; Rolan PRO MAGNITRONIC SOLAR PRIME remains the canonical in-house Solar line; Owner and Manager can create purchase-request drafts from the Warehouse or a Project, while low stock creates one deduplicated draft. PR CI, main CI run #36295955477, and production deploy run #36296022085 passed | Configure the separate Resend procurement sender before using external email delivery; internal draft creation, assignment, status tracking, and receiving are available now |
| Replace the broken surveyor desktop-file bridge with one cloud measurement workspace optimized separately for phone and tablet | `codex/surveyor-phone-tablet-measurement` | Codex | Implemented locally: every surveyor entry opens the role-safe in-CRM studio; phone is full-screen/single-column, tablet is a two-column workbench, Project context remains visible, and the obsolete JSON-import action is removed from the normal workspace. 382/382 tests passed before the final removal of that obsolete action, and the final scoped diff check passes; a second local run, TypeScript, build, and visual browser check are blocked by concurrent filesystem/module-resolution stalls on this host | Commit and open the PR; let clean GitHub CI run tests, TypeScript, and build, then perform an authenticated phone/tablet visual check before merge/deploy |
| Make the complete canonical CRM convenient on phones without removing functions | `codex/mobile-ui-navigation-09261603-09261811`; original PR #248 is already merged and immutable | Codex | Corrected head `f5f9c88` is published to the original source branch: the separate reduced phone shell is removed; phone and desktop render the same role-authorized CRM, with a mobile shortcut dock and the complete sidebar available through `Ещё`; 379 tests, TypeScript, production build, inline-script validation, and diff check pass. PR #248 was merged earlier at old head `4eca9c2`, so GitHub cannot attach the correction to that closed PR | Obtain owner direction for either a new correction PR or an explicitly authorized direct `main` update; then run CI and authenticated iPhone-size review before release |
| Prevent duplicate client cards and reuse the existing client by phone or email | `codex/prevent-duplicate-clients` / #250 | Codex | Implemented, published, and verified: normalized phone/email matching reuses an existing PostgreSQL or legacy-workspace card across manual creation, Lead conversion, Project/proposal creation, contact edits, and CSV import; server writes serialize identity checks and reject newly introduced workspace duplicates; 387/387 tests, TypeScript, 109-page production build, inline-script validation, diff check, PR CI #36290656485, and Codex Bridge passed; PR is clean; no production records changed | Merge PR #250 after approval and deploy through the normal `main` workflow |
| Prevent Codex Builder 429 TPM failures while preserving phased WORK_BRANCH handoffs | `fix/agent-builder-context-budget` / #237 | ChatGPT + Codex review | Wrapper now preserves WORK_BRANCH from full comments, budgets the complete model-facing input conservatively, caps completion at 6k tokens, and keeps the existing builder logic; prior CI on the branch was green, latest head still requires CI/re-review | Run CI and Codex review on latest head; if green, merge #237, then rerun #236 and verify it reaches planning/build instead of 429 |
| Make Quick Project Entry compact, defer installer scheduling to production, and restore clear Proposal formation | `main` via PR #232 | Codex | Merged, deployed, and production-verified as `2cdca2b`: R-260925-015 now shows only service, film, sqft, and customer total in the commercial row; there is no horizontal modal overflow or visible installer/new-employee control; crew/date selection is deferred to `Монтаж` and propagates to service payroll lines; Proposal readiness correctly says `не указан метраж, не указана цена клиенту` while recognizing the selected film. No customer data was changed. 374/374 tests, TypeScript, production build, PR CI, main CI, and deploy run #36151994943 passed | Monitor normal work; enter the real sqft and customer total, then review the calculation and form the Proposal; choose the crew only after Proposal acceptance through `Монтаж` |
| Full visual architecture audit of every owner CRM section, workspace, modal, and field | `main` via PR #230 | Codex | Merged, deployed, and production-verified as `26d8ea7`: authenticated audit covered all 20 owner sections and 20 settings sections; the standard Projects kanban was the only top-level overflow. At 1920px production now renders all 7 stages inside the 1622px workspace (223px each), with `scrollWidth === clientWidth`, no main-shell overflow, and all 77 visible controls inside the viewport. Narrow screens retain the explicit readable stage scroller. 373/373 tests, TypeScript, production build, PR CI, main CI, and deploy run #36144680293 passed | Monitor normal work; report any specific nested dialog that still clips so it can be reproduced with its data-dependent state |
| Repair CRM workspace architecture, false КП blocking, and employee creation feedback | `main` via PRs #227 and #228 | Codex | Merged, deployed, and production-verified as `0dc1a42`: the live measurement workspace is 1520px with no modal overflow; R-260925-014 uses its 438.55 sqft measurement basis, ignores the stale empty quick draft, reports the calculation ready, exposes the КП action, and shows `проверить` instead of `заблокировано`; Team opens the canonical new-employee form with all four roles, exact API errors, and server role validation. No production customer or employee record was changed during verification. 369/369 tests, TypeScript, production build, PR CI, main CI, and both deployments passed | Monitor normal work; when creating a real employee, use a unique email and select the intended role |
| Fix cramped project/KP/cut-sheet workspaces and eliminate full-screen redraws after each edit | `main` via PRs #224 and #225 | Codex | Deployed and production-verified: at 1920px the quick-project modal is 1520px with no horizontal overflow; proposal readiness is independent of installer/dates while completion still requires them; edits refresh only the active modal body; all seven fullscreen kanban stages fit without horizontal scrolling; the six-piece live cut sheet renders a 2131px detail canvas without compressed segments; 365/365 tests, typecheck, build, CI, and production deploy pass | Monitor normal use; no known follow-up required |
| Allow the website developer to submit HMAC-signed leads without an employee CRM session | `fix/website-lead-hmac-public-route` / #222 | Codex | Merged and deployed as `34cf876`; production key is configured and verified without creating a test lead | Give the developer the endpoint/signing contract and transfer the key separately from the Mac Keychain item `Rolan PRO Website Lead API`; rotate it if exposure is suspected |
| Restore production deployment after Google Ads merge exceeded the 768 MB Next.js build heap | `fix/google-ads-production-build-memory` / #220 | Codex | Merged and deployed as `0556e72`; bounded build heap is now 1024 MB and production is healthy | No remaining release action; retain the bounded 1024 MB build limit unless measured deployment data justifies another change |
| Finish protected CRM → Google Ads learning integration on current main | `main` via #418 and #437; latest application release `9dd1ef3` | Codex | Receiver merged/deployed and uploads enabled; Customer Match off, `PROPOSAL_SENT` preserved. Latest 2026-10-29 audit found no attributed events to upload; Google acceptance/matching remain unverified | Use the latest live-delivery handoff above; verify a genuine eligible event and the separate WordPress MRs !45/!46, then review bidding goals separately with the owner |
| Teach Messenger the decorative static-cling and reeded film catalogs | `fix/messenger-decorative-film-catalogs` / #218 | Codex | Merged and deployed; production Worker version `cfa1403e-8e49-4098-aa14-1b3c7a256222` | Ask the live bot for a reeded or patterned privacy-film recommendation and confirm it distinguishes catalog choice from current stock |
| Teach Messenger Rolan PRO's SAF protective-film range | `fix/messenger-safety-film-line` / #216 | Codex | Merged and deployed; production Worker version `751004dd-74c3-4025-aa10-990100892613` | Ask the live bot to compare SAF 50, SAF 200, and SAF 400 for a realistic security scenario and confirm it asks about the complete glazing system |
| Teach Messenger the signed Rolan PRO architectural and Smart Film warranty terms | `fix/messenger-warranty-contracts` / #214 | Codex | Merged and deployed; production Worker version `230654c5-fc13-4e78-8ba7-1fac68e7eb70` | Ask the live bot separately about residential Solar Film and Smart Film warranty, then confirm it states the limitations rather than making an unconditional promise |
| Teach Messenger that MAGNITRONIC PRIME is Rolan PRO's own solar-film line | `fix/messenger-own-film` / #212 | Codex | Merged and deployed; production Worker version `c493091e-0546-472c-a38d-bfd2e29e5461` | Ask the live bot whose film MAGNITRONIC PRIME is and request a recommendation for one real glass/sun scenario |
| Prevent AI-only repeat-booking claims and force every new Messenger booking through CRM | `fix/messenger-repeat-booking-20260924` / #210 | Codex | Merged and deployed; production Worker version `8e9cc8cb-6f4d-45c5-8566-72fafd7622d0` | Send `запиши меня на новый замер`, answer any missing questions, click a real CRM slot, and confirm the record appears under `Новые лиды` and Calendar |
| Make Messenger a fast film consultant and remove the post-booking CRM-check dead end | `fix/messenger-human-consultant-20260924` / #208 | Codex | Merged and deployed; production Worker version `93c64342-935b-4d81-ad48-89bc8cd2ba4c` | Send one Solar-film question in the existing booked chat and confirm a fast consultation answer rather than a CRM-check status |
| Make Messenger conversations follow the customer's language beyond RU/EN/ES | `fix/messenger-multilingual-20260924` / #206 | Codex | Merged and deployed; production Worker version `dd14f10f-8ebe-4cc4-b905-81b6f4752fbe` | Send controlled messages in two non-English languages and confirm the whole booking flow stays in each language |
| Fix Messenger service recognition for Russian customer messages | `fix/messenger-russian-service-20260924` / #204 | Codex | Merged and deployed; production Worker version `bef48a14-24c6-4d84-95f9-c39e6f0e9103` | Repeat the reported Messenger phrase and finish one controlled booking; confirm the new lead and consultation in CRM |
| Show canonical Messenger leads in active `/legacy-crm` New Leads inbox | `fix/messenger-new-leads-20260924` / #201 | Codex | Merged and deployed; live inbox shows the Zafar Messenger lead | Release the latest-booking selector and confirm the card opens the 10:00 Sherman Way consultation rather than the older 08:00 test booking |
| Show canonical Messenger consultations inside the active `/legacy-crm` calendar | `fix/messenger-consultations-calendar-20260924` / #200 | Codex | Implemented and locally verified; 299 tests, TypeScript, production build, and diff check pass | Merge #200, let the normal production deployment finish, then refresh Calendar and confirm the live Zafar booking is visible at 10:00 |
| Repair live Facebook Messenger lead capture before slot loading | `fix/facebook-messenger-advisory-lock` / #194 | Codex | Merged and deployed as `de262a4`; Prisma `P2010` from deserializing the advisory lock's PostgreSQL `void` return is fixed with `$executeRaw`; 289 tests, TypeScript, local production build, main CI, deploy, health check, and signed production slots smoke test pass | Repeat the live Messenger conversation; confirm the real Lead, Consultation, CalendarEvent, Survey, and notification in CRM |
| Connect the live Facebook Messenger Cloudflare Worker to canonical CRM lead, slot, and booking endpoints | `codex/facebook-messenger-worker` / #192 | Codex | Merged; production Worker `rolanpro-bot` deployed as version `158a75f7-17f1-45b1-9e5f-431a4f091e59`; protected CRM/Worker secret configured | Send one message from an internal Facebook account, complete a real test booking, and confirm the resulting Lead, Consultation, CalendarEvent, Survey, and notification before public promotion |
| Implement issue #164: canonical multi-service Project / Solar measurement constructor | `codex/issue-164-project-constructor` / #169 | Codex | PR open; local verification green; no production deployment performed | Review #169 and its CI, merge only after approval, then run the normal migration/release workflow separately |
| Remove the duplicate field-role CRM shell and open every employee inside the real `/legacy-crm` workspace | `codex/remove-duplicate-field-shell` / `f70355f` | Codex | Merged and deployed | Refresh/sign in through the public `/legacy-crm`; perform a controlled surveyor/installer account check of assigned records and `Рабочий день` without changing live customer data |
| Remove standalone voice-input button from every CRM interface | `codex/remove-voice-button` / #112 | Codex | Merged and deployed | Refresh any already-open CRM tab once; voice will return only inside the future agent |
| Put surveyor and installer inside the single canonical CRM interface | `codex/one-crm-all-roles` / #110 | Codex | Merged and deployed | Surveyor and installer should refresh/sign in through the public CRM and use only the `/legacy-crm` role workspace |
| Remove duplicate owner/manager pricing shell and keep canonical pricing inside the main CRM | `codex/unify-service-pricing-ui` / #108 | Codex | Merged and deployed | Refresh the public CRM and use `Услуги и цены` / `Монтажники сейчас` only inside `/legacy-crm` |
| Daily installer workspace: shifts, hours, mileage, payroll history, and opt-in work tracking | `codex/installer-daily-operations` / #106 | Codex | Merged and deployed | Have each installer sign in, install/open the Rolan PRO app, and begin using `Рабочий день`; review configured installer rates before first payroll |
| Fix installed employee app opening installer 404 | `fix/installer-pwa-entry` / #103 | Codex | Merged and deployed | No remaining code action; employee should close and reopen the installed app |
| Canonical services/pricing and break-even control for owner + manager | `codex/service-pricing-control` / #101 | Codex | Merged and deployed | No remaining release action; owner should confirm planning assumptions before using targets operationally |
| Unify CRM navigation, employee entry points, and one public proposal/PDF output | `codex/unify-crm-proposal-pdf` / #24 | Codex | PR open | Review, merge after CI passes, deploy from `main`, then smoke-test Gmail delivery and the no-login client link |
| Fix employee email editing, forgot-password by email, and server-only employee login | `fix/employee-account-recovery` / #98 | ChatGPT | Merged/deployed | Verify through #99 security hotfix, then controlled production employee-access smoke test |
| Revoke old sessions after credential changes and make reset links concurrency-safe | `fix/password-reset-session-revocation` / #99 | ChatGPT | First full CI green; final docs commit pending checks | Wait for final CI/security review on latest head, merge to `main`, deploy, verify production health |
| Make employee login email editable directly in the employee card | `codex/direct-email-edit` | Codex | Merged and deployed | No remaining code action; use the Team card's `Изменить` action for future email changes |
| Allow owner to change an employee role from the normal employee card | `codex/edit-employee-role` | Codex | Merged and deployed | No remaining code action; change roles through `Команда` → employee → `Изменить` |

Contributors must add a row before starting substantial work and update or remove it at handoff.

## Latest handoff

- What changed: mail returns owners to `/owner` and managers to `/manager`; login and password-change flows now send every employee to the correct role workspace; legacy KP publishing creates or refreshes a canonical PostgreSQL proposal, produces a public `/proposal/<token>` link that does not require CRM login, and sends it through the connected corporate Gmail instead of opening `mailto`; the canonical public proposal keeps its dedicated Letter-size PDF layout and one-click PDF action. The server now removes the legacy pre-rendered PIN screen before serving `/legacy-crm`, legacy employee PINs are removed from seeded and stored workspace data, the Team view no longer manages PINs, and logout returns to the canonical email/password login.
- Why: the old KP button exposed an authenticated `/legacy-crm/#/proposal/...` address and the Email button only opened a local mail composer, so clients could receive an inaccessible link and no server-confirmed company email. Role-based login also incorrectly sent all employees into the legacy owner/manager workspace. The legacy HTML additionally contained a second PIN login that could flash or remain visible before cloud authentication completed.
- Verification: 72 automated tests passed; TypeScript passed; production build passed. A regression test runs the real legacy HTML through the server shell and confirms the pre-rendered PIN screen is absent. The earlier representative 8-line proposal PDF was visually inspected on both pages with no clipping, overlap, or split content. Actual Gmail delivery, public-link access, and cloud login behavior still require a production smoke test after deployment so no test email is sent from development.
- Branch / PR: `codex/unify-crm-proposal-pdf` / #24 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/24`).
- Blocker: the old `/legacy-crm` route must remain available until its business records are fully migrated; this change publishes legacy KP snapshots into the canonical proposal tables but does not yet migrate every legacy order or disable legacy writes.
- Next action: open the PR, let GitHub CI pass, merge and deploy from `main`; in production, send one controlled KP to an internal address, open the public link in a signed-out browser, and verify PDF download before using it with clients.

## 2026-09-01 handoff — employee account recovery / PR #98

- Root cause: the legacy Team access modal matched a server user only by the legacy card's current email. When legacy and PostgreSQL emails had diverged, the owner could see the edit field but the save flow could not reliably identify the canonical account.
- Fix: Team API now exposes `legacyUserIds`; owner-only account updates may link a legacy employee ID to the canonical PostgreSQL User, and the legacy access UI resolves by stable ID first with old email only as a fallback. The mapping is persisted after a successful update.
- Owner account control: the existing Access modal can change the employee login email and can set a new temporary password while preserving the required password-change behavior.
- Forgot-password: `/login` now exposes `Забыли пароль?`; `/forgot-password` sends a reset link through the connected corporate Gmail; `/reset-password` accepts a signed HMAC token with 30-minute TTL. The token is bound to user ID, email, and current password hash, so changing email/password invalidates it.
- Server-only access: employee Access UI now displays/copies the canonical server `/login` URL, and `/legacy-crm` explicitly returns HTML inline. Employees should never receive or store a CRM HTML file; see `docs/EMPLOYEE_ACCESS.md`.
- Security verification added: automated tests cover token signature tampering, expiry, password-change invalidation, and email-change invalidation.
- First CI attempt: all 119 existing tests passed; TypeScript failed only because the two new pages initially imported root `components/` through the `@/` alias that points to `src/`. Those imports were corrected and a new CI run was triggered.
- Branch / PR: `fix/employee-account-recovery` / #98 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/98`).
- Result after handoff: PR #98 later passed CI, merged to `main` as `59c4794ec464ce40a297c73e63032467cb5c96b3`, and production deploy succeeded. A post-merge security review then identified two P1 issues now owned by PR #99.

## 2026-09-01 handoff — password recovery security hotfix / PR #99

- Trigger: the post-merge security review of #98 found two P1 issues: existing stateless session cookies remained valid after a password reset, and concurrent submissions of the same reset link could both validate the old password hash before either write completed.
- Session fix: every newly issued session now carries a one-way fingerprint of the current password hash plus canonical email. Both API and server-rendered app session loaders compare that fingerprint/email with the live PostgreSQL User. Password or email changes therefore invalidate all older sessions automatically.
- Current-session UX: the authenticated change-password endpoint writes the new password and returns one freshly bound cookie for the new credentials; all other older cookies fail validation.
- Reset race fix: reset completion now uses PostgreSQL `updateMany` as an atomic compare-and-swap against exact user ID, email, old password hash, and active status. Only one concurrent request can update one row; every racing/later request gets an invalid/already-used result.
- Tests: regression coverage now checks credential fingerprint creation, password-change invalidation, email-change invalidation, and rejection of malformed/legacy-style session payloads. Existing reset-token signature/TTL/credential-change tests remain.
- Verification on code head `96885575b64e52b0156929bbbaec1838e0d4cca0`: GitHub CI passed tests, TypeScript, and production build. Documentation commits recording this handoff and durable decision were added afterward, so final CI must be green again on the latest head before merge.
- Durable decision: `DECISIONS.md` now records credential-bound sessions and atomic one-time password recovery as the canonical authentication policy.
- Branch / PR: `fix/password-reset-session-revocation` / #99 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/99`).
- Blocker: none in code; release is gated only by final GitHub CI/security review on the latest head.
- Next action: wait for final checks, merge #99 to `main`, let the standard production workflow deploy it, and verify production is serving the merge SHA. Controlled real-email/reset smoke should be done only with an intentionally selected internal/test employee account so no real employee password is changed unexpectedly.

## 2026-09-01 handoff — direct employee email editing

- Root cause: the employee card still rendered the login email as a disabled reference field and delegated changes to a separate Access dialog. The cloud access patch that was intended to support the dialog also contained an invalid nested quote in generated JavaScript, so that patch stopped executing in production.
- Fix: for an owner, the normal Team card editor now contains an enabled email field. Saving resolves the canonical PostgreSQL user by stable `legacyUserIds` first, updates the server login email, and keeps the owner signed in when the owner changes their own email. The malformed inline access-button handler was replaced with a separate valid function.
- Verification: 131 automated tests passed, TypeScript passed, and the production build passed. GitHub CI and the production deploy both succeeded for `e734ea3743ded8afbc2b85cce305514f2c6eb2c9`. A fresh production browser load had no script errors; the Team editor displayed `Почта для входа` as an enabled, non-read-only `email` field for both owner and manager cards. No real employee email was changed during smoke testing.
- Branch / release: `codex/direct-email-edit`; merged by reviewed fast-forward to `main`; production served release `e734ea3743ded8afbc2b85cce305514f2c6eb2c9` before this documentation-only handoff commit.
- Next action: none. When changing an address, open `Команда` → the employee's `Изменить` button, enter the new email, and press `Сохранить`; the new address immediately becomes that employee's login.

## 2026-09-01 handoff — employee role editing from the Team card

- Root cause: the normal employee editor rendered `Роль` as a permanently disabled reference field. The separate access dialog only changed email and password, so the owner had no working UI for changing the canonical server role.
- Fix: an owner editing another employee now gets one role selector in the normal card: Manager, Surveyor, Installer, or Owner. Saving maps that selection to the canonical server role, updates PostgreSQL through the owner-only Team API, and then updates the legacy card. The owner cannot change their own role in this card, preventing accidental self-lockout; promotion to Owner requires an explicit warning confirmation.
- Data safety: the editor hydrates the canonical server email and role before saving. A role-only change therefore does not overwrite a newer server email with stale legacy data. If a server account has multiple roles, the primary legacy view follows the existing access priority: Owner, Manager, Surveyor, Installer.
- Local verification: the legacy inline script compiled; all 133 automated tests passed; TypeScript passed; the production build passed. No real employee account was modified.
- Branch: `codex/edit-employee-role`.
- Production verification: GitHub CI and the production deploy succeeded for `0b6e0883bb0f1713f7dac3858c007a8b4e942474`. On a fresh public CRM load, Danilla's normal employee card showed an enabled `SELECT` with Manager, Surveyor, Installer, and Owner; the current owner's role remained a disabled field. The public page reported no script errors, and the dialog was closed with `Отмена`, so no real account was changed.
- Release: `0b6e0883bb0f1713f7dac3858c007a8b4e942474` from `main`.
- Next action: none. Change a role through `Команда` → employee → `Изменить` → `Роль` → `Сохранить`.

## 2026-09-01 handoff — canonical service pricing and break-even control

- Added focused owner and manager pages for one PostgreSQL-backed service price list. Both roles can add services and add-ons and maintain customer-facing prices used by calculator/proposal flows.
- Owner-only fields include material cost, installer pay rate, block/add-on cost, company overhead, target profit, and margin assumptions. Manager server responses zero internal-cost fields and expose only actionable sales targets.
- Added persistent business-planning assumptions and a monthly signal that converts overhead, contribution margin, average check, and conversion into required revenue, deals, and leads. The owner dashboard now raises an action when the break-even plan is behind.
- Added direct `Услуги и цены` entry points to owner navigation, manager navigation, and the active legacy CRM menu/settings hub.
- Security review: a P1 finding showed that manager PATCH responses could return internal cost fields even though the screen hid them. All GET and PATCH responses now use the same server-side redaction, with dedicated regression tests.
- Local verification: 137 tests passed, TypeScript passed, production build passed, and `git diff --check` passed. Migration status could not be queried locally because this worktree intentionally has no `DATABASE_URL`; the standard production deploy runs `prisma migrate deploy`.
- Branch / PR: `codex/service-pricing-control` / #101 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/101`).
- Release: PR #101 passed CI and security review, then merged to `main` as `fb1c3d69815a53b47ce4cf5262b5ecd0cb993dcc`. Production deploy run #33589241883 completed successfully, including `prisma migrate deploy`.
- Production verification: `/owner/settings/pricing` loaded the live canonical service list, owner-only cost fields, margin figures, and break-even/target cards with no browser errors. `/manager/crm/pricing` also loaded successfully with 24 service/add-on cards and no browser errors. No live price, service, or planning value was changed during smoke testing.
- Next action: owner should review and save the real average deal, lead-to-deal conversion, monthly target profit, and company overhead. After that the dashboard signal becomes the operating monthly target for leads and closed deals.

## 2026-09-01 handoff — installed employee app installer 404

- Root cause: the shared post-login destination mapped the Installer role to `/installer`, while the real employee workspace lives at `/installer/jobs`. The installed PWA therefore opened a valid authenticated session on a nonexistent page and showed the reported 404.
- Fix: Installer login and first-password-change now route to `/installer/jobs`; `/installer` remains as a compatibility redirect so already installed apps, bookmarks, and cached entry links recover automatically after deployment.
- Related access fix: `/api/v1/settings/pricing` now has the same Owner + Manager middleware permission as its route handler, while all other settings APIs remain Owner-only.
- Verification: 138 tests passed, TypeScript passed, production build passed, the build now contains both `/installer` and `/installer/jobs`, and `git diff --check` passed.
- Branch / PR: `fix/installer-pwa-entry` / #103 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/103`).
- Release: PR #103 passed CI and merged to `main` as `03e5c7b345f31d999ff9214d640f042e7856cda3`; production deploy run #33590299756 completed successfully.
- Production verification: unauthenticated requests to both `/installer` and `/installer/jobs` return the same authorization redirect and neither returns 404. The authenticated role destination and compatibility redirect are covered by the passing tests/build. No employee password or live account was used or changed.
- Next action: the affected employee should fully close the installed Rolan PRO app and open it again. If Chrome still shows the old page, refresh once; reinstalling should not be necessary.

## 2026-09-02 handoff — installer daily operations

- Added one mobile-first installer workday inside the canonical CRM at `/installer/today`. Installer login and the installed PWA now open this workspace first; existing job cards remain at `/installer/jobs`.
- A worker can start a shift, bind it to an assigned installation, record starting/ending odometer or manual mileage, add an end-of-shift note, and review the last 30 shifts with hours and miles.
- When an installer completes a job, PostgreSQL creates one immutable payroll accrual snapshot from actual sqft, the saved installer rate, and the saved complexity multiplier. The installer sees only their own owed/paid history; client selling price and company margin are not returned.
- Work location is opt-in at shift start and is accepted only for the authenticated installer's active, tracking-enabled shift. The manager/owner view at `/manager/installers` shows current shift, object, elapsed time, and last location with a Google Maps link. The legacy CRM navigation includes `Монтажники сейчас` so this is reachable from the current operating workspace.
- Data protection: a partial unique database index prevents two simultaneous active shifts for one installer; location writes validate coordinates and are rejected when tracking is inactive; all employee writes are scoped server-side to the authenticated Installer role.
- Local verification: 140 tests passed, TypeScript passed, production build passed with `/installer/today`, `/manager/installers`, and both work-session APIs, and `git diff --check` passed.
- Branch / PR: `codex/installer-daily-operations` / #106 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/106`).
- Release: PR #106 passed GitHub CI and merged to `main` as `d9696a08fd84e2238328dc129a8de49ad02b80ad`. Production deploy run #33602991272 succeeded, including the database migration.
- Production smoke: `/installer`, `/installer/today`, and `/manager/installers` all returned the expected authenticated redirect rather than 404; the work-session API returned 401 without a session. No real employee shift, mileage, payroll, or location record was created.
- Next action: verify the real installer rates in `Услуги и цены`, then have each installer sign in at the public CRM, open `Рабочий день`, allow location only if desired, and start the first real shift.

## 2026-09-02 handoff — one owner/manager CRM interface

- Root cause: the canonical PostgreSQL pricing editor and installer tracking screen were opened in the separate modern owner/manager shell. The data source was correct, but the second sidebar and visual language made it look like a different CRM.
- Fix: `Услуги и цены` now renders directly inside the active `/legacy-crm` shell with compact expandable service/add-on cards, owner-only costs and installer rates, manager-safe selling prices, add-service/add-on actions, and the existing break-even plan. `Монтажники сейчас` also renders inside the same shell through a protected Owner/Manager API.
- Compatibility: `/owner/settings/pricing` and `/manager/crm/pricing` redirect to `/legacy-crm#/service-pricing`; `/manager/installers` redirects to `/legacy-crm#/installer-operations`. Existing bookmarks therefore stop showing the duplicate shell without breaking.
- Data safety: no service, rate, planning, payroll, shift, or location data was deleted. All writes continue through the same authenticated PostgreSQL APIs, including server-side manager cost redaction.
- Local verification: 142 tests passed, TypeScript passed, the legacy inline script compiled, production build passed with the new team API and compatibility redirects, and `git diff --check` passed.
- Branch / PR: `codex/unify-service-pricing-ui` / #108 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/108`).
- Release: PR #108 passed GitHub CI, merged to `main` as `133a1c13fcc0231c3cd87ebd5f05bd3546de0fe8`, and production deploy run #33604923832 succeeded.
- Production safety: the release was deployed without modifying any live price, installer rate, shift, payroll, or location record. An authenticated visual smoke still requires the owner to refresh their existing session; unauthenticated route protection remains in place.
- Next action: close the local `file:///tmp/...` tab, open the public `/legacy-crm`, refresh once, and verify that `Услуги и цены` stays under the same main sidebar.

## 2026-09-02 handoff — one CRM for surveyor and installer

- Root cause: the owner and manager had been consolidated under `/legacy-crm`, but surveyors still opened `/survey` and installers opened `/installer/today`. Those routes used a second white product shell, so the public system still looked like two different CRMs.
- Fix: surveyor login now opens `/legacy-crm/survey`; installer login and the installed PWA open `/legacy-crm/installer`. Consultation details, installer jobs, job details, and field-role notifications all stay under the same `/legacy-crm` namespace.
- Compatibility: every old `/survey...`, `/installer`, `/installer/today`, and `/installer/jobs...` address preserves its suffix and query string and returns a permanent redirect to the canonical CRM route.
- Visual continuity: field workspaces now use the real Rolan PRO logo, dark primary navigation, one `Rolan PRO CRM` identity, and compact rectangular work cards instead of presenting a separate white product shell.
- Data safety: field roles still use their existing PostgreSQL services and server-side assignment filters. They do not receive the owner/manager `LegacyWorkspace.payload`, selling prices, company costs, margins, or unrelated customer records.
- Verification: 146 automated tests passed; TypeScript passed; the production build passed and includes all seven canonical role routes. Local route smoke confirmed old URLs return 308 to the matching `/legacy-crm` URL, while canonical role URLs remain authentication-protected. `git diff --check` passed.
- Branch / PR: `codex/one-crm-all-roles` / #110 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/110`).
- Release: PR #110 passed CI and security review, merged to `main` as `554bb2636332c86825bc38a640805bfc7988bd17`, and production deploy run #33637568763 succeeded.
- Production smoke: old survey and installer URLs returned 308 to the exact canonical `/legacy-crm` route, including consultation/job IDs; canonical field and owner routes remained authentication-protected. No live customer, measurement, shift, mileage, payroll, price, or employee record was changed.
- Next action: sign in once as the real surveyor and installer, refresh or fully close/reopen the installed app, and visually verify their assigned data without changing any live records.

## 2026-09-02 handoff — remove standalone voice input

- Removed the floating `Голосовой ввод` button from the active legacy CRM and from the shared Next.js layout used by employee role pages.
- Removed the unused browser speech-recognition handlers, focus listeners, state, and button styles so the feature cannot reappear on another screen through shared code.
- Kept Google Voice calling/SMS configuration and the Smart-film `Voice Control` catalog capability unchanged; they are unrelated to the removed dictation button.
- Added a regression check that the standalone control and its handler are absent from both CRM shells.
- Verification: 146 automated tests passed, TypeScript passed, production build passed, and `git diff --check` passed.
- Branch / PR: `codex/remove-voice-button` / #112 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/112`).
- Release: PR #112 passed CI and security review, merged to `main` as `3dced4563ff24ad1b45b72ba5d0f2077aa5648c0`, and production deploy run #33641166229 succeeded.
- Production safety: the release changed interface code only. It did not modify customer data, orders, calls, Google Voice configuration, employees, shifts, payroll, prices, or Smart-film services.
- Next action: refresh any already-open CRM tab once. Voice interaction remains deferred until it is designed as part of the unified CRM agent.

## 2026-09-02 handoff — remove the duplicate field-role CRM shell

- Root cause: PR #110 changed the employee URL and colors but kept separate React page trees and a separate `ProductShell`. A route named `/legacy-crm/survey/...` therefore still displayed a different CRM, exactly as reported.
- Fix: the duplicate surveyor and installer page trees and their role shells are removed. Login, notifications, installed-app entry, and every old surveyor/installer URL now resolve to the one real `/legacy-crm` document used by the company.
- Field access: the real legacy workspace now accepts Surveyor and Installer sessions, but its API builds a server-side field view containing only explicitly assigned orders, linked clients, assigned tasks, safe coworkers, and operational reference data. It removes selling prices, payments, costs, margins, company finance, unrelated customers, and other employees' compensation before sending the response.
- Safe writes: field updates merge only operational order facts and assigned-task status into the current full workspace. Existing financial values embedded in measurements and financial timeline events are preserved on the server even though the employee never receives them. Assignment IDs, customer price, payment data, and unauthorized stage transitions cannot be overwritten by a field request.
- Installer continuity: PostgreSQL shift, hours, mileage, opt-in work location, and personal payroll history were not deleted. They now render as `Рабочий день` in the installer menu inside the actual legacy CRM.
- Verification: 150 automated tests passed; TypeScript passed; production build passed and no longer contains `/survey`, `/installer`, `/legacy-crm/survey`, or `/legacy-crm/installer` page bundles. Local route smoke confirmed the reported `/legacy-crm/survey/notifications` and old `/installer/today` addresses return 308 to `/legacy-crm`. No production record, employee account, password, shift, location, payroll, client, or order was changed.
- Release: branch `codex/remove-duplicate-field-shell` was reviewed and fast-forwarded to `main` as `f70355f99c76d32d4ee563a1ecb57b721f62cfe3`. GitHub CI run #33697488074 passed and production deploy run #33697612449 succeeded.
- Production smoke: the exact reported address `/legacy-crm/survey/notifications` and old `/installer/today` both return 308 to `/legacy-crm`; the public build exposes only the actual `/legacy-crm` page and no longer builds the deleted field shells. An unauthenticated request remains protected. No live employee session was used to change records.
- Next action: refresh/sign in through the public `/legacy-crm`, then perform one controlled visual check with mapped surveyor and installer accounts to confirm assigned records and `Рабочий день` without changing live customer data.

## 2026-09-12 handoff — canonical Project / Solar measurement constructor

- Scope: PR #169 completes issue #164 and supersedes the smaller foundation PR #161. One canonical Project now carries independent B2B/B2C customer classification, Residential/Commercial site type, multiple service positions, and service-level default films.
- Solar V1: the existing `/legacy-crm` shell now contains one compact Projects section for owner, manager, and assigned surveyor. It supports room templates, openings, French Window/French Door overall dimensions and cells, glass construction/strength/Low-E details, removal per cell, and film inheritance from service through room/opening/cell.
- Data integrity: PostgreSQL records source/status as `CUSTOMER`/`UNVERIFIED` or `SURVEYOR_VERIFIED`/`VERIFIED`; revisions preserve the prior measurement and a verified measurement cannot be replaced by customer data. Project, position, film category, source, revision, duplicate-cell, and role access checks are enforced on the server.
- Film selection: compatibility is evaluated from the existing `FilmCatalog.allowed_glass_types`, `restricted_orientations`, `requires_review`, and selection note fields. The catalog also receives explicit technology, appearance, application-side, and capability taxonomy. Safety A2 is corrected to 14 mil.
- Storage and permissions: the new section reads and writes canonical PostgreSQL APIs only; it does not create a second shell, second editor, or browser-storage source of truth. Assigned surveyors receive the operational constructor without project finance and can submit only verified measurements.
- Verification: Prisma schema validation and client generation passed; 210 automated tests passed; TypeScript passed; the real legacy inline script compiled in regression coverage; production build passed; `git diff --check` passed. The worktree has no live `DATABASE_URL`, so no migration was applied to any database.
- Branch / PR: `codex/issue-164-project-constructor` / #169 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/169`).
- Release: not deployed. Review #169 and GitHub CI first; merge and deploy only through the normal release workflow, then verify the migration and role-scoped Project screens in a controlled production smoke test.

### 2026-09-12 correction — structured film selection

- User review found that New Order still showed one combined value such as `RolanPRO — Smart Vision Prime`. PR #169 now replaces that control with three cascading fields: film category, product name, and model.
- Example identity is preserved exactly as `Зеркальная → Prime → NE2`; the service direction remains separate. The selected final model still resolves to one existing catalog ID.
- Existing catalog entries are migrated in place without changing IDs. Orders save category/name/model snapshots in addition to the catalog ID so later catalog edits do not erase what was sold.
- The same structure is available in order parameters and catalog management. Missing legacy model codes are displayed as `Модель не указана` instead of inventing a value.
- Final UI correction: the same cascading fields now apply to the Solar service default and every room, opening, and cell override. The New Order form no longer contains the explanatory sidebar, workflow pills, long introductory copy, or redundant field guidance; only actionable validation messages remain.
- New Order correction: site type is now a required independent choice (`RESIDENTIAL` or `COMMERCIAL`). The legacy measurement workspaces use it to show the matching residential-room or commercial-area presets, and the selected value is carried through the canonical proposal into the launched PostgreSQL Project.
- Multi-service film correction: New Order renders one film card for every selected service. Smart, Solar, Safety, and Decorative cards are filtered to their own existing catalog category and each independently selects `Серия / категория → Название → Модель`; the order persists the exact catalog ID and snapshots in `materialsByService`, while the primary-service fields remain for backward compatibility. The selected service film becomes the default for that service's measurement rooms.
- Lead attribution correction: New Order now captures one incoming service rather than treating every project service as a marketing origin. Managers add or remove cross-sold services inside the same project without changing `leadIntentServiceType`. The current-month report groups leads by frozen source + incoming service and reports cross-sell separately. Canonical launched Projects preserve the source and incoming ServiceType through a new relational migration.
- Verification: 219 automated tests pass, including the real legacy script compilation, immutable lead-intent guards, monthly service attribution, cross-sell separation, proposal propagation, and canonical Project persistence. GitHub CI generated the Prisma client, passed TypeScript, and completed the production build on commit `ab31ca7`. The local Prisma CLI did not complete on this host, but the same required Prisma generation passed in the clean CI environment.

### 2026-09-14 correction — strict Residential / Commercial measurement structure

- Project creation now presents the property choice explicitly as `Residential · жилой · комнаты дома` or `Commercial · коммерческий · офисы и зоны`; it remains independent from B2B/B2C.
- Both legacy and canonical measurement workspaces use site-specific terminology and presets. Residential receives home rooms only; Commercial receives offices and commercial zones only.
- Backend validation rejects a room template that belongs to the other site type. After a typed Project has measurements, its site type is locked so existing rooms cannot be reclassified into offices, or offices into home rooms.
- Release: PR #169 merged to `main` as `21d304a4af149172f9d5faea4325ceb248c0bd79`. Main CI run #34933721970 passed Prisma generation, 220 tests, TypeScript, and the production build. Production deploy run #34933844649 succeeded and confirmed that the server is serving the same commit.
- Production smoke: the public login responds successfully and `/legacy-crm` remains session-protected. No customer, order, measurement, film, or employee record was edited during smoke verification.

### 2026-09-15 correction — add service from the Project

- The canonical Project no longer keeps a permanent service dropdown on the page. Owner and manager use one `+ Добавить услугу` button, then choose from a compact list containing only services not already present in that Project.
- The selected service is still added as an existing `ProjectPosition` through the canonical PostgreSQL API. The incoming lead service remains unchanged, and no second order or Project is created.

### 2026-09-15 correction — confirmed Smart catalog and controls

- Smart-film selection now uses confirmed Rolan PRO lines: MS (Mitsubishi) with Vision 85/89/95, AR (Arshi · China) with Vision A-85/B-88/C-92, and decorative variable-pattern models DEC-SMART 1/2/3. Generic placeholder PDLC models are archived from new selection while historical references remain readable.
- Films, power supplies, and control options are separate records. The six confirmed power supplies are Rolan Control 50W, 100W, 200W, 300W, 500W, and 1000W. Wi-Fi, multi-zone, voice, Google Home, Amazon Alexa, Apple Home, and wall switches are selectable control options.
- The owner stated that eight power-supply variants and three manufacturers exist, but only six supply models and two named manufacturer lines plus the decorative line were identified. The two missing supply models and any separate third manufacturer remain intentionally unseeded until their exact names are confirmed.
- This correction extends PR #172. Prices and unprovided technical specifications remain empty/zero rather than being invented. Production deployment remains a separate release action.
- Verification on commit `1b8c07a`: all 226 tests passed locally; GitHub CI run #35043142443 generated Prisma, passed tests and TypeScript, and completed the production build. No production deployment was started.

### 2026-09-15 correction — commercial office glass partitions

- Commercial measurement spaces now offer `Офисная стеклянная перегородка` as a separate opening category alongside windows, doors, storefronts, and skylights. It persists as `glass_partition` with its own dimensions, panes/cells, glass characteristics, removal flags, and film inheritance.
- The manager measurement workspace shows the new add-element category only when the order site type is `COMMERCIAL`. Canonical backend validation rejects `glass_partition` for a `RESIDENTIAL` Project.
- This correction extends PR #172. Existing measurements and Residential choices remain unchanged; production deployment remains separate.

### 2026-09-15 correction — per-window film removal and proposal readiness

- Every measured window/door/partition card now has a distinct `Удаление плёнки` toggle separate from the destructive `Удалить окно` action. Selected windows contribute their measured sqft to one automatically maintained removal service line using the existing configured removal rate; changing dimensions or quantity recalculates that line.
- The selected room/office card now exposes its service-scoped film selector directly and shows the chosen brand/model in the room list. A room-level `Удаление плёнки со всех окон` checkbox applies the same existing opening flag to every opening of the active service; per-window checkboxes remain available for exceptions.
- The canonical opening editor also has one action to select removal for every cell in the opening while retaining per-cell control.
- Fixed the false `есть окна без размера` proposal blocker: `measureAllWindows()` returns `{ room, win }`, and readiness now validates `win` rather than the wrapper. Positive planned dimensions are also used when stale legacy actual dimensions are zero.
- Verification after the room-control correction: all 244 automated tests passed, TypeScript passed, and the production build completed locally.
- This correction extends PR #172. Existing measurements migrate without deletion, and production deployment remains separate.

### 2026-09-15 correction — measurement screen position is stable during editing

- Measurement actions that rebuild the modal now capture the active scroll containers before changing modal state and restore them synchronously and again on the next animation frame after layout settles.
- Browser scroll anchoring is disabled only inside the manager measurement modal because that workspace uses explicit keyed scroll restoration. Selecting film, toggling removal, changing dimensions, adding an opening, or switching an opening type must no longer jump the screen to the top.
- Verification: the local preview remained on the second window after its removal checkbox rebuilt the modal; all 245 automated tests, TypeScript, and the production build passed locally.
- This correction extends PR #172 and does not authorize an automatic production deployment.

### 2026-09-15 correction — project calculation is usable on phones

- The Project calculation modal now converts material, additional-service, and direct-expense tables into labeled stacked rows below 840px instead of retaining a 720px minimum width.
- Inputs and selects use the full available row width, destructive actions have explicit full labels, section actions become full-width touch targets, and the sticky approval footer stacks its actions without horizontal clipping.
- The responsive breakpoint is aligned with the modal shell at 840px, preventing a mobile modal from containing the desktop table. Visual verification at a 390×844 phone viewport showed labeled material rows and both footer actions fully inside the screen.
- This correction extends PR #172 and does not authorize an automatic production deployment.

### 2026-09-15 correction — preliminary customer dimensions versus verified field dimensions

- A manager may create and price a Project from dimensions supplied by the customer. Those windows are stored as `CUSTOMER / UNVERIFIED`, remain clearly marked as preliminary, and do not block calculation or proposal generation.
- Every measured window has an explicit action to confirm exact dimensions. Editing width, height, or quantity after confirmation returns that window to preliminary status; a field-measurement v2.5 import is recorded as `SURVEYOR_VERIFIED / VERIFIED` with provenance.
- Installation scheduling and every later production status are blocked until all active windows have positive, verified exact dimensions. Existing Projects already in installation or completed stages are migrated as verified so historical workflows are not broken.
- This correction extends PR #172. It stays inside the existing Project measurement history and does not authorize an automatic production deployment.

### 2026-09-15 correction — manager calculation is customer pricing, not company accounting

- The manager calculates the Project before creating the proposal: measured sqft, selected material, sale price per sqft, billable add-ons, and the customer total remain available.
- Purchase/material cost, installer and team cost, marketing, direct company expenses, production cost, profit, and margin are owner-only. The manager Project workspace and payment card do not render those fields, and the old expanded form is owner-only.
- Project material cost now follows the cut plan and consumes the proportional purchase cost of fitting warehouse lots (narrowest fitting width, oldest receipt first). Catalog cost is used only for an unpriced lot or shortage. Rates continue to come from the reference settings, and the Project calculator no longer asks for manual marketing spend.
- The default weekly Calendar is now a dispatcher workspace modeled on TintWiz's operational pattern: hourly week grid on the left and the same filtered visits on the map on the right. Events show time, work type, responsible employee, customer and address; overlapping visits receive separate lanes; map pins retain event identity and time; employee and work-type filters update both views together. It continues to use the existing Project/order events and geocache rather than introducing a second calendar store.
- Hidden internal expenses do not block proposal readiness. They remain attached to the same Project for owner accounting instead of becoming manager inputs or another entity.
- This correction extends PR #172 and does not authorize an automatic production deployment.

### 2026-09-16 correction — owner Project profitability from one operational record

- The existing Project calculation now provides one compact operational summary: selected services and films, measured glass sqft, calculated film consumption, billable add-ons, assigned installers, warehouse material cost, and crew pay. It does not introduce another calculator, Project, or storage record.
- Installer labor now comes from each assigned employee's pay configuration and service-category rates. Until a crew is assigned, the estimate keeps a labor reserve from the owner-managed category defaults instead of treating labor as zero. Payroll reuses the same per-employee calculation.
- Owner-only direct Project expenses include delivery, one-off material purchases, helpers/subcontractors, hired specialists, tools/equipment, and the existing categories. These remain separate from recurring company OpEx.
- The management profit view calculates customer revenue minus direct Project cost, then allocates the active fixed monthly OpEx equally across all revenue-bearing Projects in that Project's operating month. A configurable California corporation tax reserve is allocated by revenue share and shown separately from actual tax payments.
- The default planning profile is California C corporation at 8.84% with the $800 annual minimum reserve. Owner may switch to the California S corporation planning rate of 1.5% or a custom rate. This is explicitly a management estimate; tax filings and paid cash remain in accounting.
- Verification: all 251 automated tests passed, TypeScript passed, and the production build completed locally. At a 390×844 viewport the Project calculation had no horizontal overflow; the fast summary, financial cards, tax settings, and approval footer remained within the phone screen.
- This correction extends PR #172. Production deployment remains a separate action.

### 2026-09-16 release correction — fast Project intake and company break-even settings

- The primary new-Project action now creates the same lifecycle record and immediately opens the existing room/office measurement workspace. `Сохранить черновик` remains available when dimensions are not ready; no second order, estimate, or storage record is created.
- Owner Settings now has one focused `Постоянные расходы и безубыточность` section backed by the existing `db.opex` plan data. It accepts recurring company obligations, shows monthly/daily fixed burn, and calculates required Projects and sqft per month.
- Break-even now excludes personal plans, variable expenses, and tax plans. It uses completed Projects when available and otherwise labels the result as preliminary from calculated Projects, so the owner can begin planning before the first completed month.
- Existing role boundaries were rechecked: owner retains company P&L and settings; manager can create, measure, price, and prepare the customer proposal without internal cost/profit; surveyor and installer remain limited to assigned work and never receive company financial totals.
- Verification: all 253 automated tests passed, TypeScript passed, and the production build completed locally. Branch / PR: `codex/project-add-service-button` / #172. The owner explicitly requested the production CRM update; next action is CI, merge to `main`, automatic production deploy, and a read-only smoke check.

### 2026-09-16 correction — quick Project line items do not require dimensions

- The prior primary action that opened measurements immediately was incorrect. New Project now opens the existing Project calculation with a seeded line for the selected incoming service; the manager can quote before any room, office, opening, or dimension exists.
- A quick line records service direction, the service-scoped existing catalog item, quantity, unit, sale price per unit, derived customer total, and owner-only catalog cost per unit. `+ Добавить услугу` adds Solar, Smart, Safety, or Decorative lines to the same Project; it does not create another order, calculator, catalog, or storage root.
- Film choices remain restricted to the selected service category and display the existing Category → Name → Model catalog identity. The same quick lines are published as individual Proposal items. Exact measurements remain mandatory only for production documents and installation release.
- No Prisma schema change is required for this correction: it changes the active legacy Project compatibility payload and Proposal projection while preserving existing relational `ProjectPosition` work from issue #164. A separate database entity or parallel migration would violate the one-Project decision.
- Verification: all 254 automated tests passed, TypeScript passed after the production build generated Next.js types, and the production build completed locally. Branch / PR: `codex/quick-project-line-items` / #173. Production deployment remains separate.

### 2026-09-16 correction — salaries, manager commission, and advertising reserve

- Owner Settings → `Постоянные расходы и безубыточность` now has one explicit compensation/cost model: owner salary $3,000/month, surveyor salary $4,000/month, assigned-manager commission 5% of Project gross revenue, and advertising reserve 10% of Project gross revenue.
- Salaries are fixed monthly company obligations and enter the monthly break-even pool. Manager commission and advertising are variable Project PSS costs; they are calculated automatically from `orderRevenue()` and are not requested from the manager on every Project.
- The previous seeded daily advertising plan is deactivated by an idempotent compatibility migration so the 10% reserve is not counted again as fixed OpEx. Surveyor percentage is set to zero because the approved compensation model is monthly salary.
- Employee pay cards now show and calculate salary per month rather than per week. The Settings model keeps the manager and active surveyor/owner pay configurations synchronized with the same percentages and salaries.
- Implemented as an extension of PR #173. Production deployment remains separate.

### 2026-09-16 correction — quick Project cost comes from Warehouse and Payroll references

- The fast Project service row now contains only manager-owned commercial inputs: service, an in-stock film, quantity/unit, and customer sale price. Manual material cost and manual installation price were removed from that row for every role.
- Film choices are restricted to the selected service category and to catalog items with a positive Warehouse roll balance. The selector shows current metres and approximate sqft; an old selected item remains readable after its stock reaches zero but cannot pass Proposal readiness.
- Preliminary material cost without dimensions is calculated from the remaining value and area of priced Warehouse purchase lots, including the catalog waste percentage. A Project cannot be approved when the selected quantity is not covered by stock with a recorded purchase price.
- Preliminary installer cost without dimensions is calculated from the assigned employee's Payroll category rate. Until installers are assigned, the existing owner-managed category defaults remain the reserve. Quick lines no longer contribute a second embedded service cost.
- Existing quick-line `unitCost` and `cost` compatibility fields are removed during the idempotent legacy-state migration. No second catalog, warehouse, payroll table, Project, or storage root was introduced.
- Verification: all 258 automated tests passed, standalone TypeScript passed, and a clean production build completed after regenerating the Prisma client.
- This correction extends branch `codex/quick-project-line-items` and PR #173. Production deployment remains separate.

### 2026-09-16 correction — separate Quick Project Entry and reference-owned service costs

- The prior embedded quick-entry table inside `Расчёт проекта перед КП` was incorrect. `Быстрый ввод проекта` is now a separate compact window opened from the Project card and immediately after choosing the calculation path while creating a Project.
- The separate window writes service, in-stock film, sqft, and sale price into the same Project compatibility record. `Расчёт проекта` remains the approval and profitability workspace; no second Project, calculator entity, shell, or storage root was introduced.
- The visible `Услуги` reference and the Project service rows now contain customer pricing only. Material cost comes from priced Warehouse lots; film/installation and additional-work pay come from employee Payroll rates. Direct one-off purchases remain Project expenses.
- Employee Payroll cards now support per-unit rates for washing, removal, silicone, electrical work, connection, warranty, and custom work. Those rates are included automatically in Project installer cost.
- Verification: all 261 automated tests passed, standalone TypeScript passed, and the production build completed locally.
- This correction extends branch `codex/quick-project-line-items` and PR #173. Production deployment remains a separate action.

### 2026-09-16 correction — service-owned installer rate

- The owner clarified that each film service must include `Монтажнику / sqft` directly in the `Услуги` reference. This supersedes the immediately preceding rule that Services contain customer prices only.
- Film material cost still comes only from priced Warehouse lots. The service installation rate is the default payroll accrual for both measured openings and quick Project sqft; employee Payroll rates remain optional individual overrides.
- Built-in employee category rates are cleared by an idempotent migration so they do not silently mask the service rate. Genuine non-default employee overrides remain unchanged.
- The same canonical `installation_cost_per_sqft` field already used by relational Projects is restored in the `/legacy-crm` Services UI and synchronized into the compatibility Project calculator. No new entity or storage root is added.
- Verification: all 261 automated tests passed, standalone TypeScript passed, and the production build completed locally.
- This correction extends branch `codex/quick-project-line-items` and PR #173. Production deployment remains separate.

### 2026-09-16 correction — quick import by Project total

- `Быстрый ввод проекта` now matches the minimum data available from the former CRM: service direction, in-stock film, total sqft, customer-facing Project total, and Project installers.
- For every service row, sale price per sqft is derived automatically from total divided by sqft. Existing rows that were originally entered by price per sqft remain readable and retain their previous calculation until the total is edited.
- Every service row now has required start and end dates. Invalid reversed ranges are rejected; the service period is preserved in Proposal data, and the latest quick-service end date supplies the profitability month when no actual installation date exists.
- Installer assignment is available inside the same compact window. The Project calculator continues to derive film COGS from Warehouse lots and installer accrual from the service/employee reference; neither cost is entered manually during import.
- Multi-service rows continue through the existing Project revenue, Proposal, payroll, PSS, fixed-expense allocation, and management-profit formulas. No new database entity, storage root, or alternate calculation pipeline was added.
- Verification: all 264 automated tests passed, standalone TypeScript passed, and the production build completed locally.
- Branch: `codex/quick-project-total-and-installers`. Production deployment remains separate until explicitly authorized.

### 2026-09-17 correction — per-service executors, film and supplies in Quick Project Entry

- Quick Project Entry now assigns installers on each service row instead of once for the whole Project. The Project card keeps the union only for compatibility and permissions; payroll uses the actual row assignments and splits one row only among its selected installers.
- The owner can add a new installer without leaving the row. The server account is created with its linked compatibility-card ID, the local employee card appears immediately, and it is selected for that service after the one-time password step.
- Each service row can select Warehouse supplies, set used quantities, or create a new supply with current stock and purchase cost. Supply purchase cost is included in PSS and profit without prematurely issuing inventory.
- A new film can be created in the same row using `brand → film category → product name → model`, plus the roll's width, length, lot, retail price, and actual purchase cost. The action writes the existing FilmCatalog and Warehouse receipt structures and immediately selects the new film.
- New Project quick rows and migrated old rows receive independent `installerIds` and `supplyItems`; no second Project, catalog, Warehouse, employee directory, shell, or storage path was introduced.
- Verification: all 268 automated tests passed, standalone TypeScript passed, and the production build completed locally.
- Branch: `codex/quick-project-total-and-installers`, PR #174. Production deployment remains separate until explicitly authorized.

### 2026-09-17 correction — one-step closure for completed former-CRM projects

- The owner can now finish a historical import inside `Быстрый ввод проекта` with `Закрыть как выполненный и оплаченный`; no window dimensions or parallel import entity are required. Direct delivery, purchase, helper, subcontractor, tools, rental, permit, and other expenses can be recorded in the same window before closing.
- The action uses service start/end dates and a selected payment date/method, records full payment and completion milestones, approves the Project estimate, and preserves the existing payroll, PSS, monthly fixed-cost, California-tax, and net-profit calculations.
- The close action requires valid service data, assigned installers, film purchase cost, and valid dates. Because the material was consumed before import, it neither checks today's stock quantity nor deducts today's Warehouse; normal active-Project approval remains strict about available priced stock.
- No automatic customer notification is sent for the historical event. The Project carries explicit import flags and audit-timeline notes.
- Verification: all 275 automated tests passed after merging the latest `main`, standalone TypeScript passed, and the production build completed locally.
- Branch: `codex/quick-project-total-and-installers`, PR #174. Production deployment remains separate until explicitly authorized.

### 2026-09-15 architecture correction — Order and Project are the same customer job

- Product rule: one canonical PostgreSQL `Project` survives unchanged from calculation through Proposal, payment, installation, and completion. Closing the sale changes its stage; it must not create a second job record.
- The visible navigation is now consolidated as one `Проекты` workspace, but legacy `db.orders` and relational `Project` are still separate and unsynchronized behind that interface. Finishing the consolidation still requires a tested stable-ID/data migration and one PostgreSQL write path.
- PR #172 must not be treated as the final entity-consolidation release. It may supply the Project fields and permissions, but the duplicate launch/list workflow remains migration work. No production deployment is authorized.

## 2026-09-23 handoff — reset Project data and allow manager manual film

- Owner request: empty all CRM Project/order data and let a manager type a film manually when it is missing from the selectable Warehouse list.
- Branch: `codex/reset-projects-manual-film`.
- Project reset migration: `20260923182500_reset_project_data_only`. It deletes relational Projects and dependent execution rows, clears legacy `payload.orders`, removes only installer work sessions tied to deleted Project jobs, and preserves leads, clients, deals, proposals, consultations, users, catalog, services/pricing, Warehouse and independent employee shifts.
- Quick Project Entry now accepts `manualFilmName`. This lets owner/manager save and quote the film name without creating fake Warehouse stock. New Warehouse film creation remains owner-only.
- A manual film is emitted to Proposal output as a film item, but historical completion is blocked until the line is mapped to a real catalog/Warehouse film so material cost cannot silently remain unknown.
- Verification and release: PR #196 merged to `main` as `d6643933c6f7503c865c0c72ef57882fc42df338`; PR CI #423 and main CI #424 both passed tests, TypeScript, and production build. Production deploy #405 completed successfully. The production watcher applies `prisma migrate deploy` before activating a release and writes the active release only after migration, seed, build, and health checks succeed; therefore the one-time Project reset migration completed before `d6643933` became active.

## 2026-09-23 handoff — Messenger booking SMS + booking visibility

- Owner reported two production symptoms: the bot implied phone follow-up but no SMS arrived, and the booked appointment was not obvious in CRM.
- Root cause confirmed in code: Facebook booking already created the canonical `Lead -> CalendarEvent -> Consultation -> Survey` chain, but `onConsultationScheduled` only created an internal consultant notification; no Twilio send was called.
- Branch: `fix/messenger-booking-sms`.
- Fix: after the booking transaction commits, CRM sends the confirmation through the existing Twilio `sendSms` service, records source/kind/consultation metadata on the Twilio message, and writes a dedicated `integration.facebook_messenger.booking_sms` activity receipt.
- Repeated Meta webhook delivery is protected by a PostgreSQL advisory lock plus the successful SMS receipt, so a confirmed SMS is not sent twice. A failed SMS does not roll back the already-created booking; CRM records the error and creates an unread manager notification.
- New Facebook bookings also create a manager-facing CRM notification `Новая запись из Facebook`. The appointment itself remains a Consultation/Calendar event, visible under `Клиенты -> Замеры` and `Расписание`, not as a Project.
- Worker response now reads `sms_confirmation.status` from CRM. It says SMS was sent only for `sent` / `already_sent`; otherwise it tells the customer to keep the Messenger confirmation.
- Worker logs `crm_booking_confirmed` with lead ID, consultation ID, and SMS status for production diagnosis.
- Verification pending CI, merge/deploy of CRM, and a controlled real Messenger booking smoke test. Worker source deployment remains a separate Cloudflare release action.

## 2026-09-24 handoff — canonical Messenger consultations in the active calendar

- Production diagnosis confirmed that Messenger created canonical Consultation `39be9261-0f86-4dce-8179-23eeb9cf71eb`, CalendarEvent `6476f790-8367-4bde-9ad4-62c27bbafdcf`, and the related Survey before sending SMS. The booking is for Zafar at `385 Sherman Way, Los Angeles`, scheduled for 2026-09-24 10:00–11:00 America/Los_Angeles, assigned to Alan with Danil as manager.
- Root cause: `/legacy-crm` is the only visible CRM, but its calendar read only `LegacyWorkspace.payload.orders`; the canonical PostgreSQL consultation API and the hidden modern consultation page were not represented in that calendar.
- Fix: `/legacy-crm` now loads the existing role-scoped `/api/v1/consultations` feed during cloud startup and projects each Consultation into the existing day/week/month calendar and map at render time. It does not copy canonical consultations into the legacy payload or add another storage path.
- Clicking a canonical event opens a compact `Запись из Messenger` card with customer, date/time, address, service, surveyor, and status inside the same CRM shell.
- Verification: all 299 automated tests passed, TypeScript passed, the production build passed, and `git diff --check` passed.
- Branch / PR: `fix/messenger-consultations-calendar-20260924` / #200.
- Next action: merge #200, wait for the standard production deployment, refresh `/legacy-crm`, open `Календарь`, and confirm the 10:00 Zafar event and detail card.

## 2026-09-24 handoff — canonical Messenger leads in the active inbox

- Owner clarified that a Messenger booking must appear immediately in the visible `Новые лиды` section, not only in Calendar.
- Root cause: the active legacy inbox only read the retired external lead-backend queue and could even show `Сервер лидов не подключён`, while the bot already created the authoritative PostgreSQL Lead.
- Fix: `/legacy-crm` now reads the role-scoped `/api/v1/leads` feed, shows active `facebook_messenger` leads including `CONSULTATION_SCHEDULED`, joins the matching Consultation for address/time/surveyor, and refreshes the visible inbox every 10 seconds.
- A booked Messenger card opens its canonical Consultation. It does not create a duplicate legacy Project or copy canonical leads into `LegacyWorkspace.payload`.
- Verification: all 301 automated tests passed, TypeScript passed, the production build passed, and `git diff --check` passed.
- Branch: `fix/messenger-new-leads-20260924`.
- Live verification after #201 confirmed the Zafar card appears. Because the same Lead has both an older 08:00 test Consultation and the real 10:00 Consultation, the first release selected the earlier list item. Follow-up branch `fix/messenger-new-leads-latest-booking` selects the latest active Consultation and ignores cancelled/deleted records.
- Live verification after the latest-booking release confirmed the card shows 10:00 and Sherman Way. A final follow-up fixes its button to call the existing canonical Consultation card action used by Calendar.

## 2026-09-24 handoff — Russian Messenger service recognition

- Root cause: the Worker depended on the language model to extract the service and its fallback parser checked Russian `защит` before `солнц`. Therefore `солнцезащитная плёнка` could be stored as Safety Film or remain missing, causing the same generic qualification message to repeat.
- Fix: the latest raw customer message is now parsed deterministically for Solar, Smart, Safety, and Decorative Film wording. Solar is resolved before Safety, and an explicit current message corrects a stale model classification. The exact reported typo `услга солнцезащитная пленка` resolves to `Solar Film`.
- Dialog correction: when the model tries to claim a booking before all required facts exist, the Worker asks only for the next missing field. After recognizing the service it asks for Residential/Commercial, then the address/city, rather than requesting service, property type, and address again.
- Verification: all 303 tests passed, including the exact reported phrase and all four service families; TypeScript, production build, Worker dry-run, and `git diff --check` passed. GitHub PR CI also passed tests, TypeScript, and production build.
- Release: PR #204 merged to `main` as `73fd7bef887f23292b1df017ec70e7e0e187b452`. Cloudflare Worker `rolanpro-bot` deployed as version `bef48a14-24c6-4d84-95f9-c39e6f0e9103`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names were present before and after deployment; no secret value was printed or changed. The live endpoint returned the expected protected `403` response to an unsigned GET.
- Next action: send `услуга солнцезащитная пленка` in the existing Messenger chat, answer the single next question, select a real CRM slot, and confirm the booking appears under `Новые лиды` and Calendar.

## 2026-09-24 handoff — multilingual Messenger booking

- The assistant now detects the latest customer's language, stores it as a BCP-47 language tag, replies naturally in that language, and changes languages when the customer does. The prompt explicitly prevents unnecessary transliteration.
- Worker-owned messages no longer fall back permanently to English outside Russian, English, and Spanish. Slot offers, missing-field questions, booking/SMS confirmations, and failure messages are translated through the existing protected Anthropic integration; dates and times use the customer's locale.
- Language normalization covers standard BCP-47 tags and common names for German, French, Portuguese, Italian, Ukrainian, Polish, Turkish, Arabic, Hebrew, Persian, Hindi, Chinese, Japanese, Korean, Vietnamese, Russian, Spanish, and English. Other valid BCP-47 languages pass through generically rather than requiring a hard-coded list.
- Verification: all 304 tests passed, including German, French-Canadian, Arabic, and Chinese language normalization; TypeScript, production build, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #206 merged to `main` as `8da58b1389a32dfefc074587dea785eb3b589454`. Cloudflare Worker `rolanpro-bot` deployed as version `dd14f10f-8ebe-4cc4-b905-81b6f4752fbe`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: use an internal Messenger account to send one German and one Arabic message, complete the qualification questions, and confirm slot and booking confirmations stay in the selected language.

## 2026-09-24 handoff — fast human-like film consultant

- Root cause of the reported hang: after a confirmed booking, the KV conversation remained in `booked`. A later product question could be interpreted as a slot claim; the Worker then emitted `Проверяю свободное время в CRM`, deliberately skipped a second slot lookup because the customer was already booked, and never sent a follow-up.
- State fix: the real application stage is now passed to the assistant. An already-booked customer receives a normal follow-up consultation answer unless they explicitly ask for another appointment/address. The qualification override is disabled for booked conversations, and the dead-end CRM-check text is removed.
- Consultant behavior: the assistant answers the customer's actual product question first, asks at most one relevant follow-up, and does not force every message into a booking form.
- Product knowledge: the Worker now carries the verified Magnitronic Solar Prime SP-5%, SP-15%, SP-20%, SP-35%, SP-50%, and SP-70% range, 2026 measured VLT/UV/IR/TSER figures, glass-compatibility limits, daytime/nighttime privacy guidance, professional-installation positioning, and the owner-provided lifetime-warranty statement constrained to eligible installations and written terms.
- Speed: customer chat and operational translation use active `claude-haiku-4-5-20251001`, history was reduced from 20 to 12 messages, output was reduced from 1,000 to 500 tokens, and latency/status telemetry is recorded without message contents or PII. Anthropic's official customer-support guidance identifies Haiku 4.5 as the latency-optimized choice.
- Verification: all 305 tests passed, including the exact already-booked qualification guard; TypeScript, production build, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #208 merged to `main` as `e75dc88f8f75a19bdefadc88f6c6a8d8d2c8afe7`. Cloudflare Worker `rolanpro-bot` deployed as version `93c64342-935b-4d81-ad48-89bc8cd2ba4c`.
- Binding safety: `CHAT`, the CRM URL, and the protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: in the same Messenger chat, ask `Расскажи про солнцезащитную плёнку и какую выбрать?`; confirm the answer explains the line and asks one diagnostic question. Then request another appointment explicitly only if a second booking is desired.

## 2026-09-24 handoff — repeat Messenger bookings must reach CRM

- Root cause: after one confirmed booking the conversation remained marked `booked`. The assistant could interpret a later message as another booking and say it was booked, while the Worker suppressed the second CRM call because it still considered the conversation already booked. The new appointment therefore existed only in the reply text and never in PostgreSQL.
- Fix: explicit repeat-booking requests in Russian, English, and Spanish now restart only the booking state, clear the previous capture marker, recapture the current lead event in CRM, and load real CRM availability. If the assistant attempts a booking claim from an already-booked conversation, the same guard starts this verified flow instead of accepting an AI-only confirmation.
- Booking invariant: a new booking is created only after the customer clicks one of the real slot quick replies and the Worker successfully calls the canonical CRM booking endpoint. The assistant cannot independently invent a time or claim that CRM has been updated.
- Verification: all 306 tests passed, including repeat-booking intent, false-positive prevention for `запись не появилась в CRM`, and source-level guard assertions. TypeScript, production build, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #210 merged to `main` as `59741e22e786e7eef571c8d9e1103e8c83bb571e`. Cloudflare Worker `rolanpro-bot` deployed as version `8e9cc8cb-6f4d-45c5-8566-72fafd7622d0`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: send `запиши меня на новый замер`, answer any missing questions, and click one of the real time buttons returned from CRM. Then confirm the appointment appears under `Новые лиды` and Calendar. The earlier AI-only attempt cannot be reconstructed because it did not store a valid selected CRM slot.

## 2026-09-24 handoff — Rolan PRO's own MAGNITRONIC PRIME film

- Owner confirmed that MAGNITRONIC PRIME is Rolan PRO's own solar-control film line. The supplied 12-page `ROLANPRO_MAGNITRONIC_PRIME_A4_Product_Cards.pdf` is the canonical source used for this Worker update.
- The bot now says `our Rolan PRO MAGNITRONIC PRIME film` when ownership is relevant and recognizes the official SP-05, SP-15, SP-20, SP-35, SP-50, and SP-70 model names.
- Product guidance now distinguishes specialty high-darkness, maximum glare control, strong solar control, balanced everyday use, high-daylight use, and ultra-clear use. It preserves the product-card requirement to verify glazing and thermal-stress conditions before recommending a model.
- Specification correction: SP-20 IRR is 96.2% and SP-70 IRR is 99.1% in the owner-provided cards. The prior Worker values of 98.3% and 99.4% were replaced. All VLT, IRR, UVR, and TSER figures now match the cards.
- Verification: all 306 tests, TypeScript, production build, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #212 merged to `main` as `fe031ac2a4a7ea7b4376668a18ddea9ff5579143`. Cloudflare Worker `rolanpro-bot` deployed as version `c493091e-0546-472c-a38d-bfd2e29e5461`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: ask the live bot `Чья это плёнка MAGNITRONIC PRIME и какую выбрать для солнечных окон?`; confirm it identifies the Rolan PRO line, explains the likely direction, and asks one glass/sun diagnostic question instead of inventing a final recommendation.

## 2026-09-24 handoff — official architectural and Smart Film warranties

- The owner supplied the official 5-page Architectural Window Film Limited Warranty and 4-page Smart Film Limited Warranty Agreement. Both PDFs were fully extracted and visually checked before updating the Worker.
- Architectural Film summary: qualifying owner-occupied residential Solar and Safety/Security Film has a non-transferable Limited Lifetime term tied to the original retail purchaser's continuous ownership; commercial and other non-owner-occupied projects use the executed written term up to 12 years; workmanship is 5 years unless a longer term is written.
- Architectural remedy/claim guardrails: the first 5 years generally include standard material and labor on an approved affected area; after year 5, qualifying residential product coverage provides replacement film material while labor/access may be charged. Claims must be reported within 30 days of discovery and before expiry, with project details and photos/video.
- Smart Film summary: 12 years total for qualifying supplied-and-installed film on a paid project - years 1-5 under the applicable manufacturer warranty and years 6-12 under Rolan PRO's Extended Limited Warranty. Installation workmanship and Rolan PRO-supplied/installed power or control equipment are covered for 5 years, subject to the written exclusions. One transfer at the same property is allowed with proof; relocation needs written approval.
- The bot now summarizes exclusions and performance limitations and never promises claim approval. Executed project documents and the full signed warranty control.
- Verification: all 306 tests passed; TypeScript passed after the production build; production build, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #214 merged to `main` as `2ef85d2c444a9b5e376782bb44311c1833bb88a4`. Cloudflare Worker `rolanpro-bot` deployed as version `230654c5-fc13-4e78-8ba7-1fac68e7eb70`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: ask `Какая гарантия на солнцезащитную плёнку для моего дома?` and `Какая гарантия на Smart Film и блок питания?`; confirm the bot gives the correct conditional summary and offers human review for a specific claim.

## 2026-09-24 handoff — Rolan PRO SAF protective-film range

- The owner supplied the 12-page image-only `Защитные пленки.pdf`. Every page was rendered and visually reviewed because the PDF contains no extractable text layer.
- The bot now recognizes Rolan PRO's SAF 50, SAF 100, SAF 200, SAF 300, SAF 350, and SAF 400 protective films, including the card values for thickness, ply count, tensile strength, MD/TD elongation, PLI break strength, VLT, UV rejection, and IR rejection.
- Recommendation logic presents SAF 50 as the thin basic shard-retention option, SAF 100 as heavier-duty protection, SAF 200 for higher-risk security projects, and SAF 300/350/400 as progressively thicker high-strength options. It asks about the customer's risk goal, glass, frame, pane size, access, and attachment/anchoring requirements before recommending a model.
- Safety guardrail: the bot never describes the glass as unbreakable, shatterproof, burglar-proof, bulletproof, blast-proof, hurricane-proof, or injury-proof. It explains that performance depends on the complete film/glass/frame/attachment system and only makes standard-specific claims when the executed project documents identify a tested system and performance level.
- Verification: all 306 tests, production build, TypeScript, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #216 merged to `main` as `8bea3f3a9d8766b55bd6908027eef6b1c89b4ad0`. Cloudflare Worker `rolanpro-bot` deployed as version `751004dd-74c3-4025-aa10-990100892613`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: ask `Чем отличаются SAF 50, SAF 200 и SAF 400 и что выбрать для защиты витрины?`; confirm the bot explains the thickness/security ladder, avoids guarantees, and asks one diagnostic question about the glazing system or threat level.

## 2026-09-24 handoff — decorative static-cling and reeded catalogs

- The owner supplied two three-page supplier catalogs. Both were text-extracted and visually reviewed to verify model-to-image groupings.
- The bot now knows the static-cling privacy pattern ranges AT-001-028, AT-036-043, AT-049-052, textured AT-101-104, and 3D laser-rainbow AT-029-035 plus AT-044-048.
- Reeded/fluted options include AT-C001 25 mm; AT-C002 5 mm in clear, grey, tea, and black; AT-C004B 13 mm; AT-C004 15 mm in clear, tea, and grey; AT-C005 9 mm; AT-C006 6 mm; AT-C008 12 mm; textured AT-S50; and prismatic AT-055B. Supplier roll formats are 1.52 x 30 m and 1.52 x 50 m.
- Catalog guardrails: supplier codes are options, not confirmation of Rolan PRO manufacture, current stock, measured performance, or an installed appearance guarantee. The bot confirms availability and sample appearance before promising a model and does not confuse decorative privacy with Solar, Safety, or Smart Film performance.
- Verification: all 306 tests, production build, TypeScript, Worker dry-run, `git diff --check`, and PR CI passed.
- Release: PR #218 merged to `main` as `8e741c42db8d294f7789bb586e3363100e40f81e`. Cloudflare Worker `rolanpro-bot` deployed as version `cfa1403e-8e49-4098-aa14-1b3c7a256222`.
- Binding safety: the existing `CHAT` KV binding, CRM URL variable, and protected `ANTHROPIC_API_KEY`, `PAGE_TOKEN`, and `ROLANPRO_CRM_SHARED_SECRET` secret names remained present after deployment. No secret value was printed or changed. The unsigned endpoint smoke returned the expected protected `403`.
- Next action: ask `Нужна декоративная плёнка с рифлёными полосами для офисной перегородки, какие варианты есть?`; confirm the bot explains the width/color choices and asks one question about desired privacy or glass size.

## 2026-09-24 handoff — protected website lead key

- A dedicated 256-bit `WEBSITE_LEAD_INGEST_SECRET` was generated for `rolanpro.com`, stored in the production server environment, and saved locally in the macOS login Keychain under service `Rolan PRO Website Lead API`, account `rolanpro.com`. The value was not printed in logs, committed to Git, or included in chat.
- The key is deliberately limited to the website lead ingestion endpoint. It does not grant CRM login, customer-list access, finance access, settings access, Google credentials, or the protected Google Ads scheduler secret.
- Root cause found during smoke testing: the global session middleware intercepted the signed website endpoint before route-level HMAC verification. PR #222 exempts only the exact `/api/v1/integrations/website/leads` path; adjacent integration paths remain session-protected.
- Verification: 362 tests, TypeScript, production build, diff check, PR CI, main CI, and production deploy passed. Production serves `34cf8765889e4a1f4086e71251e020b6afbeeade`. An invalid signature returned `401 invalid_signature`; a current correctly signed empty payload passed HMAC and returned `400 invalid_submission_id`, proving the secret works without creating a lead.
- Next action: send the developer the endpoint and HMAC contract, then copy the secret from Keychain Access and transfer it separately through a secure channel. The website must preserve `gclid`, `gbraid`, `wbraid`, UTMs, consent, and a stable unique submission ID.

## 2026-09-24 handoff — protected Google Ads CRM learning loop

- The existing draft PR #140 was refreshed onto current `origin/main` instead of creating a duplicate integration. Current Messenger, consultation, project, and CRM changes were preserved.
- CRM can accept signed website leads with `gclid`, `gbraid`, `wbraid`, UTMs, consent snapshots, and retry-safe submission IDs. Secrets remain server-side.
- A real `CONSULTATION_SCHEDULED` transition can create a Qualified Lead conversion from either a Deal or a Lead, so a confirmed booking can train Google even before a Deal exists. Attribution falls back to the latest preserved Lead/Client touchpoint when a Deal has no explicit selected touchpoint.
- `CLOSED_WON` creates a separate Converted Lead event and uses the sale value only after the signed-agreement plus paid-deposit gate. Stable transaction IDs and durable outboxes prevent duplicate uploads.
- Google Data Manager uploads default to disabled and validate-only. Live acceptance is reconciled through `requestStatus:retrieve`; only `SUCCESS` becomes `confirmed`, while `FAILED` and `PARTIAL_SUCCESS` require operator review.
- A scheduler can call `POST /api/integrations/google-ads/sync` only with the exact server-side bearer secret `GOOGLE_ADS_SYNC_SECRET` (minimum 32 characters). The response contains operational status but no customer PII or credentials.
- Verification: 360 automated tests passed; TypeScript passed; Prisma schema validation passed; production build passed; `git diff --check` passed; PR #140 CI and bridge checks passed.
- Release: PR #140 merged as `67bc2560574bdd4121414533eb5fe7821283f329`. Its first production build exceeded the old bounded 768 MB V8 heap; the previous healthy release `69b8cc6` stayed active, so customers were not switched to a failed release. PR #220 raised only the deployment build limit to 1024 MB, merged as `0556e72c92db7e7a41bf3ce3101e9f639b3aa69a`, passed CI, and deployed successfully. The production active-release file confirmed `0556e72c92db7e7a41bf3ce3101e9f639b3aa69a`.
- Production protection smoke: unauthenticated Google Ads settings returned `401`; the scheduler endpoint returned `503 integration_not_configured` while `GOOGLE_ADS_SYNC_SECRET` and Google account configuration remain absent. No Google credential, customer/action ID, or secret was printed or added, and no live conversion was uploaded.
- Next action: configure Google Cloud project, Google Ads customer and conversion-action IDs, protected OAuth or service-account access, and a server-generated sync secret outside chat. Keep Qualified Lead on `CONSULTATION_SCHEDULED`, run validate-only checks, and enable live uploads only after Google reports clean validation.

## 2026-09-26 handoff — one complete CRM with a responsive phone interface

- Product correction: mobile CRM must not be a reduced product. The separate phone shell is removed because it exposed only a subset of the functions available in the canonical desktop workspace.
- One interface: phone and desktop now render the same role-authorized `/legacy-crm` document, the same `renderView()` modules, the same actions, and the same server-backed data. There is no mobile-only business workflow or second CRM surface.
- Phone navigation: a safe-area-aware bottom dock provides fast role-specific shortcuts. `Ещё` opens the existing complete sidebar, so every available module, profile context, Settings permission, and logout remains reachable on a phone.
- Role behavior: Owner and Manager retain all sales and operating modules; Consultant retains Projects, measurements, Calendar, tasks, and assigned work; Installer retains assigned installations, Workday, Calendar, tasks, and personal operational data. Existing server authorization remains unchanged.
- Phone behavior: the existing responsive workspace keeps 44px-or-larger controls, 16px form inputs, stacked mobile tables/forms, horizontal-overflow containment, safe-area spacing, and keyboard-focused field centering. Desktop markup and navigation remain unchanged outside the mobile breakpoint.
- Verification: 379/379 automated tests passed, including legacy inline-script validation; `npm run typecheck` passed; `npm run build` completed all 109 static pages and the `/legacy-crm` dynamic route; `git diff --check` passed. No production customer, project, consultation, employee, or authentication record is modified by this UI-only change.
- Release: after PR #248 had already been merged at the earlier head, the owner explicitly authorized a direct fast-forward. Corrected head `b5d6d7f597e890cd3f563a5abfdc9e09499be6b7` reached `main`; CI run #36287140697 and production deploy #36287199985 passed, and production confirmed it was serving that exact SHA.
- Remaining acceptance: review all role navigation and representative create/edit flows at real iPhone sizes without changing production customer data.

## 2026-09-26 handoff — duplicate client prevention

- Identity rule: a normalized phone or normalized email selects the existing client card. US formatting differences, email case, and Gmail dots or `+alias` suffixes do not create another client.
- Covered paths: manual client creation, new-client selection inside Project creation, Lead and cold-prospect conversion, canonical client API creation/update, Project constructor, legacy proposal publication, Wiz/CSV import, and legacy workspace persistence.
- Existing-card behavior: creation returns or selects the existing client ID; Projects keep their own address/snapshot and do not overwrite an established account merely because a contact matched. Contact edits that collide with another card are rejected.
- Server safety: PostgreSQL creation paths take transaction-scoped advisory locks for every normalized identity before lookup/create. Legacy workspace updates reject a newly introduced duplicate pair while allowing old historical duplicates to remain readable until a reviewed merge workflow exists.
- Verification: 387/387 automated tests passed, including exact deduplication flows and legacy inline-script compilation; `npm run typecheck`, the 109-page `npm run build`, and `git diff --check` passed. No production client, Lead, Deal, Project, proposal, workspace, or authentication record was read or modified.
- Branch / PR: `codex/prevent-duplicate-clients` / #250 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/250`). PR CI #36290656485 and Codex Bridge passed, and GitHub reports the PR clean; approval, merge, and production deployment are the remaining release steps.

## 2026-09-26 handoff — official supplier catalog and auto-draft procurement

- Scope: the existing Warehouse/Suppliers/Purchases workflow now owns Madico, LLumar, Johnson Window Films, NEXFIL, and Armolan supplier cards and their officially confirmed architectural product entries. No parallel Prisma model, inventory, or procurement system was introduced.
- Imported catalog: Madico 4, LLumar 27, Johnson Window Films 14, NEXFIL 15, and Armolan 19; 79 positions total. Internal stable IDs are integration keys, not claimed manufacturer SKUs. Unconfirmed dealer SKU, price, warranty, payment terms, and lead time remain empty.
- Supplier cards: store the published company name, phone/email/address when confirmed, official site/contact URL, catalog count, source links, purchase-request history, `Создать заявку`, and an explicit send action for an existing draft. Madico and LLumar have no invented email; their official contact page opens and the draft remains unsent.
- Auto-draft rule: only catalog items already represented by Warehouse stock participate in low-stock evaluation. If remaining stock falls below the item or global reorder threshold, the existing purchase-request array receives one `auto_reorder` draft for the linked vendor and target-stock difference. Any active draft/request/order for the same stock item and vendor suppresses duplicates until it is received or cancelled.
- Sending: external communication occurs only after an Owner or Manager presses send and confirms the destination. The authenticated `/api/v1/integrations/procurement-email/messages` route accepts only a purchase-request ID, resolves the persisted draft, supplier, recipient, and message server-side from a locked workspace row, and uses the separate Resend subdomain rather than the client Google Workspace channel. The purchase-request ID is the provider idempotency key; a successful response transactionally changes the persisted draft to `requested`, appends supplier history, and advances the workspace revision.
- Access and parity: Owner and Manager can create/send/advance procurement. Field-role server payloads contain neither vendors, inventory, nor purchase requests, and catalog commercial fields remain redacted. On phones, procurement tables become labeled cards and supplier actions keep 44px touch targets while using the same canonical data and actions as desktop.
- Verification and release: 387/387 automated tests passed, including the real legacy inline-script compilation; TypeScript and production build passed on the PR and again on `main` in CI run #36295955477. PR #253 merged as `ce190c87d738e393b6774866c8be83746708cb03`; production deploy run #36296022085 completed successfully and verified the live root endpoint.
- Current operating state: internal purchase-request drafts, assignment, status tracking, and Warehouse receiving are live. External supplier email remains intentionally unavailable until the separate Resend procurement sender variables are configured; this does not block internal Manager procurement work.
- Next action: Owner enters any missing real supplier terms and email addresses, configures the procurement sender when external email is wanted, and then performs one controlled Manager draft-to-receipt walkthrough without using customer data.

## Completion rule

### 2026-09-15 correction — one Projects workspace

- Owner and manager navigation now contains one `Проекты` entry instead of separate `Заказы` and `Проекты` entries. New work is labeled `Новый проект`, and the funnel, cards, primary actions, and project intake use the same lifecycle language.
- The canonical PostgreSQL constructor remains available from the Projects workspace as `Проверенные замеры`; it is a measurement tool inside the project, not a second customer-job list.
- Compatibility is preserved: legacy `orders` keys, `#/order/...` links, `R-...` numbers, and `Заказ-наряд` documents are not deleted or rewritten. The relational ID/data migration is still required before legacy storage can be retired.
- Verification: all 240 automated tests pass locally. GitHub CI run #35055402899 generated the current Prisma client, passed the complete test suite and TypeScript, and completed the production build on commit `3d3b146`.
- Branch / PR: `codex/project-add-service-button` / #172. No production deployment was started.

### 2026-09-15 correction — Google Maps in the dispatch calendar

- The calendar/map workspace now uses Google Maps as its primary map. Project visit markers, customer/address details, calendar filters, and the existing route line remain attached to the same Project events.
- `/legacy-crm` receives the restricted browser key from protected server environment configuration (`GOOGLE_MAPS_BROWSER_API_KEY`, with the existing `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` as compatibility fallback). The key is not committed to Git or written into CRM storage.
- If the key is absent, rejected, or Google Maps cannot load, the existing Leaflet map remains an operational fallback instead of breaking Calendar.
- This correction extends PR #172. Production deployment remains a separate release action.

### 2026-09-15 correction — one readable dispatch workspace

- The Day view no longer repeats the same events across KPI cards, an agenda card, and four appointment-type lanes. It now uses one 06:00–21:00 timeline beside the map.
- The Week view uses the same operating model with seven time columns. The calendar receives the primary width; the map is a narrower route-planning context. Month remains a compact calendar with an optional map.
- Date navigation, Day/Week/Month mode, event filter, employee filter, event count, and `+ Назначить` are consolidated into one two-row command bar. Decorative legends and empty dashboard cards were removed from the main scheduling surface.
- The implementation follows the official TintWiz scheduler pattern relevant to Rolan PRO: calendar and map side by side, filtering by appointment/team member, and scheduling against the existing Project. It does not copy TintWiz data or create another scheduling entity.
- Desktop visual verification passed at 1920×1080 for Day and Week in the local preview. This correction extends PR #172; production deployment remains a separate action.

A task is shared and complete only when all applicable statements are true:

- The work is committed and pushed.
- A branch or PR is linked here.
- Required checks passed and results are recorded here.
- The change is merged into `main` when release-ready.
- Production is verified separately when deployment is part of the task.

Local edits, screenshots, chat messages, and unpushed commits do not count as shared completion.

## 2026-09-14 — Mobile measurement viewport repair

- Owner: Codex; branch `codex/mobile-measurement-workspace`, based on current `main`.
- Scope: the existing legacy measurement editor; one mobile scroll surface, compact title/services/progress, collapsible summary, footer in document flow, accessible room inputs.
- Verification: 189 automated tests passed; TypeScript passed; production build passed; inline scripts compile. Independent agent review identified adapter overrides, field focus IDs, details state, and horizontal scroll restoration; all addressed.
- Blocker: browser rejected both local preview URLs with ERR_BLOCKED_BY_CLIENT. Actual mobile rendering, keyboard interaction, and server persistence are NOT verified. Do not claim mobile acceptance or production completion.
- Next action: review dedicated branch/PR, test the injected legacy route at 375/390/430px and desktop with keyboard and save/reopen, then release through main after CI. Not merged or deployed.

## 2026-09-27 — canonical project-stage workflow (in progress)

- Owner: Codex; branch `fix/canonical-project-stage-workflow`, based on current `main`.
- Scope: remove the new-project `Быстрый ввод` bypass and enforce one project path: client/property/service → measurement → estimate/proposal → production preparation → installation → act/payment.
- Compatibility: historical quick-entry data remains readable; no customer or project data is deleted.
- Implementation: new Projects open the measurement workspace and do not create quick lines; estimates require measured openings and selected catalog film; Proposals require an approved measured estimate; installation requires accepted Proposal, deposit, verified dimensions, feasible cut plan, sufficient stock, and explicit production readiness.
- Verification: 388/388 automated tests passed; TypeScript passed; production build completed all 110 routes; `git diff --check` passed.
- Release state: implementation commit `357f677` is published on `fix/canonical-project-stage-workflow`; review is PR #260 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/260`). Both required PR checks passed on the documented head. No production deployment is authorized by this task.
- Material-picker correction: Project measurement and legacy quick-import compatibility now normalize historical catalog category names (`safety film`, `security film`, `PDLC`, `privacy`, Russian labels, and canonical keys) before filtering. A model with a real Warehouse roll remains selectable even if its catalog card was archived; stocked models sort first and display the canonical Category → Name → Model identity. The picker no longer falls back to unrelated service categories when no valid model exists.
- Project-intake correction: `+ Новый проект` now starts with one compact contact gate. The manager searches the existing client directory or opens `+ Добавить контакт`; only after the contact is selected or created does the same modal reveal site type, service, catalog material, manager, notes, and project actions. Creating a contact still writes one canonical client card and returns it to the unfinished Project.
- Smart production correction: the canonical measurement modal now captures a Smart kit per opening: one generated connection zone per physical window quantity, panel drawing, power-supply model and count, silicone quantity, controller, block placement, connection point, wire route, and electrician requirement. Smart measurement cannot be completed without the power supply, wire route, matching zone count, and required silicone. The same records now generate a Smart BOM and room-by-room panel → connection → power block diagram directly in the installer work order; no second Smart project or drawing store was added.
- New-project film correction: material selection no longer silently chooses the alphabetically first catalog record (which could make a Smart project start with Decorative Smart). The manager explicitly chooses Direction → Type/Series → Product → Model; duplicate generic category spellings such as `Смарт` and `smart` are merged into one `Smart / PDLC` choice, and the selected catalog model remains attached to the service and project.
- Responsive-mode correction: a narrow desktop/browser panel is no longer treated as a phone only because its CSS width is below 768 px. Phone card adapters now require either a viewport up to 520 px or a coarse pointer; a 521–840 px fine-pointer desktop uses a compact 76 px desktop rail, normal desktop tables/dialogs, and no bottom phone dock. True phones and touch tablets keep the existing mobile workspace.

## 2026-09-29 handoff — TASK-009 stage 0: clean database build and end-to-end gate

- Governing decision: `DECISIONS.md` → "2026-09-29 — CRM core consolidation" (PR #264). Task: issue #265 / `rolanpro-ai-system` TASK-009. Builder: Claude. Reviewer: Codex.
- What changed:
  - The two 2026-08-24 owner-recovery migrations stay byte-identical (Prisma checksums). `scripts/db-bootstrap-empty.mjs` builds an empty database and marks exactly those two as applied when there are no users; CI uses it. Never run it against production.
  - New migration `20260929120000_align_schema_with_migrations`: idempotently creates `measurements.quantity` (used by the app but never created by any migration), restates four foreign keys with `ON UPDATE CASCADE`, drops a redundant `installer_jobs` index, and renames truncated index names. `schema.prisma` now declares the `updated_at` defaults and the proposal-code default exactly as the database stores them. Drift from migrations to schema is zero.
  - New migration `20260929121000_repair_safety_film_field_config`: moves safety-only survey fields that the seed bug created under Smart Film back to Safety Film when Safety Film lacks them. Nothing is deleted; leftovers are reported via NOTICE.
  - `prisma/seed.ts`: Safety Film fields are created under `SAFETY_FILM` (was `SMART_FILM`); non-production seeds provision the empty legacy workspace from `data/legacy-crm-empty.json`.
  - `scripts/build-empty-legacy-workspace.mjs` no longer defaults to a file in the Owner's `~/Downloads`.
  - Bug fix: `POST /api/v1/consultations/:id/measurements` rejected every measurement without an explicit `constructor` field, because `body.constructor` resolves to the inherited `Object.prototype.constructor`. It now checks an own property. Found by the new end-to-end gate.
  - New CI job `clean-build-e2e`: empty PostgreSQL → `scripts/db-bootstrap-empty.mjs` → drift check → `e2e_disposable_marker` → seed → production build → `next start` → `npm run test:e2e`.
  - E2E safety: needs `E2E_ALLOW_WRITES=1`, local app and DB, a server sentinel proving the server uses the same database, and the `e2e_disposable_marker` table (never present in production).
  - New `e2e/lead-to-measurement.e2e.ts`: manager creates lead → deal → site survey for the surveyor; surveyor records two windows; manager sees both with server-computed square footage; one lead and one deal only; surveyor cannot create leads and does not see the deal value.
- Verification (local, 2026-09-29): empty DB builds with `prisma migrate deploy && pnpm db:seed`; drift exit code 0; 422/422 unit tests; TypeScript; end-to-end 2/2 against a running server.
- Known gaps for the next stages (not changed here): employees are still duplicated between PostgreSQL `User` and the legacy payload (a valid manager sees "Доступ не настроен" in `/legacy-crm` on a clean database); nearly all operating data remains in `LegacyWorkspace.payload`; migration `20260923182500_reset_project_data_only` performs a destructive data reset inside the schema migration history.
- Next action: Codex review of this PR; after Owner approval, merge. Deploying runs the two new idempotent migrations on production — take a database backup first.

## 2026-09-29 handoff — TASK-010 stage 1: one employee directory and "view as employee"

- Governing decision: `DECISIONS.md` → "2026-09-29 — CRM core consolidation", item 3 (one employee directory). Builder: Claude. Reviewer: Codex. Builds on TASK-009 (PR #266).
- Owner-reported symptoms: adding an employee was confusing, the UI jumped between screens, roles could not be changed in the employee card, an employee's workspace could not be inspected.
- Root causes found: employee cards lived in both PostgreSQL and the legacy payload; an in-browser sync (owner only, on every navigation) created links and re-rendered; the legacy card editor reverted the owner's role choice asynchronously and saved only one role; legacy `migrateSchema` forced fixed roles and `active=true` on `u_o1,u_m1,u_z1,u_i1,u_i2` on every load; an employee who signed in before the owner opened the CRM got "Доступ не настроен"; owner-issued passwords allowed 10 characters while change-password required 12; role replacement was not transactional.
- What changed:
  - `src/features/team/directory.ts`: the server derives legacy employee cards from PostgreSQL on every workspace read and save; name, email, role and access always come from PostgreSQL; legacy-only fields stay editable; unlinked historical cards are kept. Every CRM employee gets a stable server-assigned legacy id (`/api/v1/auth/me`, state route).
  - The in-browser team directory sync is removed from `/legacy-crm`; the cloud legacy CRM no longer forces fixed roles/active or invents an owner card.
  - New owner screen `/team`: add employee, several roles, enable/disable access, temporary password, "Посмотреть глазами".
  - "View as employee": `POST/DELETE /api/v1/team/preview` sets/clears an httpOnly cookie honoured only for a real owner session; every API and page is then served as the employee. Read-only is enforced in middleware and in `requireRequestSession`; the legacy page shows a banner and does not attempt saves.
  - One password rule (`src/lib/auth/password-policy.ts`, 12 characters) for owner-issued, change and reset flows; role replacement runs in one transaction.
- Verification (local): 424/424 unit tests, TypeScript, 7/7 end-to-end (`e2e/employee-directory.e2e.ts` + lifecycle gate); manually: owner added an employee with two roles, previewed the surveyor portal read-only, exited; a manager lands on "Портал менеджера" instead of "Доступ не настроен".
- Next action: Codex review; Owner approval; merge after #266. No production deploy without a fresh database backup and explicit Owner approval.

## 2026-09-29 handoff — TASK-011 stage 2: one client per customer (adopts Codex PR #250)

- Governing decision: `DECISIONS.md` → "2026-09-29 — CRM core consolidation". Builder: Claude (integrating Codex's PR #250). Reviewer: Codex. Stacked on TASK-010 (PR #267).
- Adopted from #250 unchanged in intent: phone (E.164) and email normalization, reuse of the existing client on create (API, leads, projects, proposals, Wiz/CSV import), server-side rejection of new duplicate client cards in legacy workspace saves, historical duplicates preserved.
- Integration: merged onto current code; the legacy save now keeps the multi-user merge/retry loop from `main` and adds the `duplicate_client` handling from #250 inside it.
- Bug found by the E2E gate and fixed: `lockClientIdentity` used `$queryRaw` on `pg_advisory_xact_lock`, which returns `void`; Prisma failed to deserialize it, so **every client create with a phone or email returned 500** (also in project and proposal creation paths). Now `$executeRaw`.
- New `e2e/client-identity.e2e.ts`: `(805) 555-0142` and `+1 805-555-0142` resolve to one client; email match is case/space insensitive; a legacy save adding a second card for the same phone is rejected with `duplicate_client`. E2E files run serially (shared legacy workspace revision).
- Known limitation: client lookup scans all clients per create (fine at current volume); add normalized, indexed identity columns before tens of thousands of clients. Legacy-workspace clients and PostgreSQL clients are still two stores until the client collection migrates.
- 2026-10-01 follow-up (Codex): the manual project screen offers every matching client card after a contact conflict and resubmits with the chosen `client_id`; the route forwards it, and a manager may choose only a client within `buildClientReuseWhere`.
- 2026-10-01 follow-up (Codex): the same picker exists for lead → client conversion (deal panel; `PATCH /deals/:id` links only a client within `buildClientReuseWhere`) and for legacy proposal publishing (409 with candidates → «Для кого это КП?» → publish with the chosen, scope-checked `client_id`).
- 2026-10-01 follow-up (Codex): legacy «Создать проект» from a lead asks «Для кого создать проект?» when the contact matches several cards. Production build: CI job «Test, typecheck, and build» (`npm run build`) runs on every push of this PR and is green.

## 2026-09-30 handoff — database backup before every production deploy (PR #274)

- Workflow dump: `.github/workflows/deploy-production.yml` runs `pg_dump --format=custom` on the server before the fast-forward, with credentials from `/home/runcloud/.rolanpro-crm.env.production.local`. The dump is written to a `.partial-` name, verified with `pg_restore --list`, then renamed to `/home/runcloud/backups/crm-db/rolanpro-<UTC>-<full commit SHA>.dump`; any failure removes the partial file and stops the deploy. The last 30 `rolanpro-*.dump` files are kept (only in `crm-db/`; the website snapshots in `/home/runcloud/backups/` are not touched).
- Pre-migration dump: `deploy/watch-production.sh` dumps again right before `prisma migrate deploy` (after the long build) to `…/crm-db/rolanpro-<UTC>-<full SHA>-premigrate.dump`. One dump per commit: a retry after a failed migration keeps the first (clean) dump and adds none. Interrupted `.partial-*` files are removed on TERM/INT, on watcher start and before each dump. A failed dump stops the release.
- Watcher restart is automated: the running bash watcher keeps the code it started with, so when a deployed commit changes `deploy/watch-production.sh` the workflow sends TERM to it right after the fast-forward and waits for the new PID. Verified on the server (2026-10-01): supervisord program `rolanpro-crm-app`, user `runcloud`, `autorestart=true`, `stopsignal=TERM`; the watcher's TERM trap stops Next.js and exits, supervisor starts the new script, which serves the active release and then builds the new commit with the pre-migration dump. Brief restart of the current release (seconds). Later script changes re-exec in place and hand over the running Next.js PID.
- Server prerequisites verified (2026-10-01): `pg_dump`/`pg_restore`/`psql` 17.10 in `/home/runcloud/rolanpro-runtime/bin`; ~40 GB free on `/`.
- Verification after merge: the "Advance production" step log shows `Database backup: …/crm-db/…` and `Watcher restarted: <pid>`; on the server, `ls -lt /home/runcloud/backups/crm-db/` and `tail /home/runcloud/logs/rolanpro-crm-supervisor.log`.
- Next: merge first, then the TASK-009…011 stack and the pay-rule PRs, each preceded by these backups. Off-server copies (Cloudflare R2) are the next step.

## 2026-09-30 handoff — surveyor mobile workspace v4

- Scope: the canonical `/legacy-crm` now gives the Surveyor a field-first mobile workspace with five direct destinations: `Сегодня`, `Календарь`, `Мои задачи`, `Замеры`, and `Ещё`. No second CRM, store, or role API was added.
- Today: assigned visits, the next visit, route context, personal-task count, monthly completion count, and the existing call, WhatsApp, accept, resume-measurement, project, and complete actions are presented as touch-friendly cards.
- Calendar: the Surveyor uses the existing canonical Day/Week/Month dispatch data and filters, with a phone `Расписание / Карта` switch. My Tasks remains the existing shared task module with a compact personal task composer.
- Responsive verification: the four primary Surveyor screens were visually reviewed at 390×844. Tablet 1024×768 and desktop 1440×900 have no document-level horizontal overflow. The approved calm navy/blue field-app visual language was applied without changing desktop business logic or authorization.
- Automated verification: 34 targeted tests passed for mobile parity, Surveyor v4, measurement, field workspace, and dispatch calendar/map; the legacy inline script compiles; `git diff --check` passes. The repository-wide test command remains unstable on the local Node 24 machine because its unbounded parallel `tsx/esbuild` launch stops shared transform services; CI on Node 20 is the release gate for the full suite, TypeScript, and production build.
- Release branch: `codex/surveyor-mobile-v4-release`, rebased at the Git object level onto current `main` `acd2e60`. Production deployment proceeds only after the required PR CI succeeds and the PR is merged into `main`.

## 2026-10-01 handoff — client card: B2C / B2B identity, website leads in «Новые лиды» (PR #284, stacked on #268)

- Owner request (2026-10-01): separate first/last name; B2B company name, company type, representative first/last name and job title; «Постоянный партнёр» as an explicit status (basis for the partner cabinet).
- Legacy CRM: shared identity block in the new-client modal, contact passport and new-project client overlay; `name` stays the display name. Client list shows company type and representative; search covers them. Lead, cold-call and backend conversions fill the same fields; the cold-call form has separate representative name, title and company type.
- Website intake `/api/v1/integrations/website/leads` accepts `first_name`, `last_name`, `customer_type`, `company_name`, `company_type`, `contact_title`; keeps an email/phone only when it looks like one. Website leads are listed in «Новые лиды». «Создать проект» reserves the lead (`POST /api/v1/leads/:id/claim` — `claim`; the lead stays open, a reservation expires after 10 minutes), saves the project with server confirmation (the order keeps `canonicalLeadId`), then closes the lead (`complete` → `CONTACTED`, claimant only); on a failed save it rolls back and `release`s. A repeated click on a lead that already has a saved project only closes it. «Спам / отклонить» → `CLOSED_LOST` (compare-and-set, respects another manager's active reservation). Migration `20261001140000_lead_claims` adds `claimed_by_user_id` / `claimed_at`.
- Managers see their own leads plus the unassigned queue (`buildLeadScopeWhere`); processing an unassigned lead assigns it to them.
- Public lead values are HTML-escaped (leads view, `emailAnchor`, `addressAnchor`, client-list phone).
- Migration `20261001120000_client_identity_fields` (additive nullable columns on `leads` and `clients`).
- Verification: full unit suite and `tsc` green; `lead-identity`, `client-identity-fields`, access tests.
- Production build: CI job «Test, typecheck, and build» (`npm run build`) runs on every push of PR #284 and is green.
- Not done: WordPress form fields (site repo outside this project); B2B terms in КП and the partner cabinet (need Owner decisions and legal review).
- Next action: Codex 👍 on the latest commit, Owner «да», merge after #268, deploy (pre-migration backup is automatic).

## 2026-10-01 handoff — «Специалист по установке» and per-object analytics (PR #282)

- Owner decision (DECISIONS.md «Installation job titles»): «монтажник» is not used anywhere; regular installer = «Специалист по установке», senior = «Руководитель отдела монтажа». Internal codes (`INSTALLER` / `installer`) unchanged.
- Renamed in the legacy CRM, new screens, `ROLE_NAMES` (seeded into `roles.name_ru`), `data/legacy-crm-empty.json`, and stored SMS templates via data migration `20261001130000_installer_title_in_sms_templates` (idempotent, revision bump).
- New installer view «Аналитика»: period filter; objects finished, own sq ft, own earnings, pending earnings; sq ft by film type; one card per object. Measured windows are shared by the order crew; quick lines count only for the installers assigned to each line (same rule as `orderQuickInstallerPayoutForUser`). No client price, cost or margin.
- Verification: full unit suite and `tsc` green; `installer-analytics.test.ts` runs the calculation in a VM; migration checked twice on a scratch database.
- Production build: CI job «Test, typecheck, and build» (`npm run build`) runs on every push of PR #282 and is green; the clean-database + E2E gate is green too.
- Not done: the lead role «Руководитель отдела монтажа» lives in the #275–#277 stack and must adopt the new titles when that stack is rebuilt on top of Codex PR #281.
- Next action: Codex 👍, Owner «да», merge, deploy (pre-migration backup is automatic).

## 2026-10-01 handoff — CRM no longer jumps after every click (PR #285, deployed 03:56 UTC)

- Cause: seven DOM patches injected by `/legacy-crm` waited for the next animation frame, so the unpatched page was painted first (menu items moved 52 px, the top bar resized).
- Fix: `src/features/legacy-crm/before-paint.ts` (`beforePaint`: microtask before paint, runaway guard → next frame). All patches use it; new patches must too. Client list no longer crashes on a client without a source.
- Verified locally with a `layout-shift` observer (0 shifts on menu clicks) and in production (deploy 06a58ab healthy).

## 2026-10-03 — actual service solutions in operating projects

Owner clarified: project direction → owner-created solution → linked material and own price; each service has its own specialist and date. Work owned on `codex/service-solutions-live` from main `4b5463c`, separate from #296 migration/execution work. Reuses/adapts the core of unmerged #295 rather than importing its older warehouse branches.

Implemented: owner-defined solution directory without starter products; many-to-many solution/film links; solution selectors in measured windows, estimate and quick rows; name/customer-price/pay-rate snapshots; server-only catalogue permissions and manager rate redaction; per-service scheduling; calendar events and piece-rate crews scoped to the service. Project summary crew/date is derived on the server. Old workflows without service assignments retain their prior fallback. Measurement/proposal/deposit gates remain.

Verification: local 98 test files passed (including 8 new behavior/security tests), TypeScript/build and disposable DB/API/browser CI results to be recorded after completion. Browser gate covers actual scheduling components in the authenticated CRM at 390/1440px and persistence through the real workspace API, not a complete consultation-to-payment journey. No production writes, migration or deploy have been made. Next action: review CI and screenshots, resolve findings, then release through main with owner authorization. #295 overlaps this implementation and must not be independently merged unchanged; #296 remains separate.

### 2026-10-03 continuation — service solutions release candidate

Rebased `codex/service-solutions-live` onto main `199b0df` (Precision Workbench retained). Local full suite: 501 passed; TypeScript passed. Browser CI now also exercises the real service-pricing page: owner creates a solution, edits price and links material, then verifies the server-saved record. Independent schedule component and API persistence checked at 390/1440 px. CI build, database and browser results pending publication. PR #298 overlaps catalogue/pay/warehouse work; do not merge both unchanged. This change is scoped to the owner-requested solutions and independent assignments, without warehouse schema or historical-order migration.

### 2026-10-04 UTC — PR #299 verified for release

Code head `ecd973bad1ef023e9dd2247799c7da3e6d38bd29`, CI #824 / run 37177592497: 502 tests, TypeScript, production build, clean database migrations/drift and HTTP lifecycle checks passed. Chromium 390/1440 passed real pricing-screen solution creation, material/price persistence, distinct service crews/dates, workspace reload assertions, no JS errors and no schedule overflow. Screenshots artifact 11294070485 reviewed. The fixture uses a real authenticated session on disposable localhost, explicit resets between widths and acknowledged cloud saves; early browser-gate failures were resolved. Installer reads preserve only their assigned service pay snapshot; manager and other-service rates remain hidden. No schema migration or historical order import is included. Latest change after that code head is documentation only. Next: release PR #299 through main CI and protected production workflow, then verify active build. Do not independently merge overlapping #295/#298 unchanged.
## 2026-10-01 handoff — one login email per employee (PR #280)

- Owner report (three days): employee «Ринат» showed one email in the card and another in «Доступ».
- Causes: (1) two PostgreSQL accounts were linked to the same legacy cards (resolved on production 2026-10-01 by deactivating the extra accounts, Owner request); (2) the owner-only fetch guard in `/legacy-crm` stripped `email` from every team PATCH, so «Доступ» reported success while PostgreSQL kept the old address.
- Fix: only `roles` is stripped; the «Доступ» dialog loads the PostgreSQL account before rendering (Save disabled without one) and reports success only when the server returns the new email; the card sends a new email only when the owner typed it.
- Verification: full unit suite and `tsc` green; `team-email-edit.test.ts`.
- Production build: CI job «Test, typecheck, and build» (`npm run build`) runs on every push of PR #280 and is green.
- Next action: Codex 👍, Owner «да», merge, deploy (no migration).
## 2026-10-01 handoff — manually written film → project → purchase request

- Owner request: a manager writes in a film that is not in the warehouse list; it must be fixed in the project so it can be purchased and received and the project cost is correct. Solar films get subtypes.
- Quick project editor, «Плёнки нет в списке»: «✍️ Вписать плёнку вручную и заказать» (owner and manager). Form: type (solar: Зеркальная / Керамическая / Магнетронная (напылённая) / Фотохромная / Другая), name, vendor, roll width, note. Saving creates a catalog film with `pendingPurchase` (reused if the same name exists), puts it on the project line, and creates a draft purchase request for this order (`source: manual_project_film`, metres = sq ft × 92.903 / width mm × 1.1, rounded up to 0.5 m). Changing the line quantity updates the draft. The line shows «Вписана вручную · ожидает закупки · заявка …». Receiving the roll uses the existing «Закупки» flow; the project's material cost then comes from that roll.
- The owner's «+ Добавить плёнку на склад» (roll already in hand) is unchanged and suggests the solar subtypes.
- Review fixes 2 (Codex, #287): a draft's «нужно к» follows line start-date edits and dates filled by «Назначить монтаж» (`refreshManualFilmNeededBy`); a manually written name never reuses an archived film hidden by `catalogCanBeSelected`.
- Review fixes (Codex, #287): one draft per project and film, sized by every quick line that uses the film (`reconcileManualFilmPurchase`: total sq ft → metres, earliest start date as «нужно к»). It runs on quantity changes, film/service changes (old and new film) and line deletion; no square feet left → the draft is cancelled with the reason; a request already sent to the supplier is left to purchasing. A film written in that already has stock creates no request.
- Verification: full unit suite and `tsc` green; `manual-film-purchase.test.ts` runs the flow in a VM; checked in a local CRM (main + this branch): the form, the pending film on the line, PUR-… draft for 300 sq ft = 20.5 m, labels and status in Russian. Production build: CI job «Test, typecheck, and build».
- Next action: Codex 👍, Owner «да», merge, deploy (no migration).

## 2026-10-01 handoff — roll receipt form: codes, typed-in films, price per sq ft (stacked on #287)

- Owner request: the «Принять рулон на склад» form needs category (smart / solar …), brand, vendor, lot, width, model, date, location and a unique code per roll; a film missing from the list is typed in and added to it; the purchase price per sq ft is computed automatically and used in the project material price.
- Form: category, solar type, brand and model (suggestions from the catalog or typed in), vendor, lot, width, length, purchase price (required), live «$/sq ft · roll area», date, location, auto code `RP-YYMM-NNNN` (sequential per month; also the QR code). Receiving: an existing category+brand+model is reused, otherwise the film is added to the catalog; `costPerSqft` is stored on the roll; a purchase request is marked received and the movement keeps its project.
- Project cost: unchanged rule — `warehouseCatalogCostPerSqft` = remaining roll value / remaining area — now always priced because the purchase price is required.
- Warehouse roll table: «Код» and «Закупка / sq ft» columns.
- Review fixes (Codex, #291): the roll code is reserved on the server (`POST /api/v1/warehouse/roll-codes`, owner/manager; table `roll_code_counters`, migration `20261002100000_roll_code_counters`, one atomic upsert per code, floor = highest code already in the CRM), so simultaneous receipts never share a code; no code → nothing is received. All three receipt paths (warehouse form, quick project film, manager film from the measurement) reserve a code; `addInventoryRoll` computes `costPerSqft` itself. A roll received from a purchase request or a film row goes into that film; a film written in by hand for a project (no rolls yet) takes the real brand/model from the receipt and the project lines are relabelled — no duplicate film, the project gets the roll cost. Categories are matched through `canonicalCatalogCategory` (`solar_film` = `solar`). A double click receives one roll.
- Review fixes 2 (Codex, #291): each receipt form carries a hidden token (`ar-form`, `qf-form`, `mrf-form`); after the code is reserved the receipt completes only if the same form is still on screen (`rollReceiptFormStillOpen`) — a form closed or reopened meanwhile receives nothing and closes nothing.
- Verification: full unit suite and `tsc` green; `roll-receipt.test.ts` (code sequence, $/sq ft, reuse vs add, required fields); local CRM: $650 × 30 m × 1.52 m → $1.32 / sq ft, code RP-2610-0001, new film added, project cost $1.32 / sq ft, table shows code and price. Production build: CI job «Test, typecheck, and build».
- Next action: Codex 👍, Owner «да»; merge after #287.
## 2026-10-02 handoff — bank and card feeds through Plaid («Деньги → Счета и карты»)

- Owner decision (2026-10-02): connect all business bank accounts and cards so the CRM tracks balances, recognises every operation and feeds reports; via Plaid (not QuickBooks). Plaid Trial plan: free, up to 10 Production Items (one bank login each), auto-approved, Chase/BoA/Wells via OAuth.
- PostgreSQL (migration `20261002090000_bank_feeds`): `plaid_settings` (owner-entered keys, secret encrypted), `bank_connections` (Plaid Items, access token encrypted, sync cursor, status), `bank_accounts` (name, last digits only, balances), `bank_transactions` (Plaid sign: positive = money out; category, review status), `bank_category_rules` (learned «Запомнить» rules).
- Encryption: AES-256-GCM; key `BANK_TOKEN_ENCRYPTION_KEY` if set, otherwise HKDF from `AUTH_SECRET` under a bank-only label (no server change needed; rotating AUTH_SECRET means re-entering keys and reconnecting banks).
- Plaid over fetch (no SDK): link token (new bank / update mode), public-token exchange, `/accounts/get` balances, institution name, `/transactions/sync` with cursor and restart on `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION`.
- Categories (`src/features/bank/categories.ts`): owner rules first, then built-in keywords (Google/Facebook ads, Stripe payouts, fuel, taxes, insurance, software, China purchases/shipping as suggestions), then Plaid's category (card payments and transfers are not expenses), otherwise «Разобрать». The owner's confirmed category is never overwritten by a later sync; «Запомнить для похожих» creates a rule and applies it to other unreviewed operations.
- API (owner only, `requireBankOwner`): `/api/v1/finance/bank/{settings,link-token,connections,sync,overview,transactions/:id}`. Common Plaid errors are shown in Russian.
- Screen `/legacy-crm/bank` (owner only, not in «Посмотреть глазами»), opened from «Деньги» as an overlay: keys, «+ Подключить банк или карту» (Plaid Link from cdn.plaid.com), cash and card-debt totals, accounts by bank with re-login, «Разобрать» / «Все операции» with category, «Запомнить», «Верно». Opening the screen syncs when the last download is older than six hours.
- Review fixes (Codex, #292): remembered rules carry the direction of money (`bank_category_rules.direction` = in/out, unique per pattern + direction); «Запомнить» applies only to unreviewed operations of the same direction, and a sync applies a rule only to that direction (a refund or a Stripe payout is never taken for an expense). The «Разобрать» tab asks the server for unreviewed operations only (`overview?review=1`), 200 per page with «Показать ещё» (`offset`, `hasMore`), so every counted operation can be reached. Opening the screen syncs when any bank never loaded or is older than six hours (`bankNeedsRefresh`; a bank waiting for a new login does not trigger it). Checked on a scratch database: rule for money out leaves a refund alone; 151 unreviewed of 603 operations reached in two pages.
- OAuth banks (Codex, #292): link tokens carry `redirect_uri` = `APP_URL` + `/legacy-crm/bank/oauth` when `APP_URL` is HTTPS (`src/features/bank/oauth.ts`). The screen saves the Link token (localStorage, 30 min) before opening Link; the owner-only page `/legacy-crm/bank/oauth` resumes Link with `receivedRedirectUri` and returns to `/legacy-crm/bank`. If Plaid rejects the address (not yet in Dashboard → Developers → API → Allowed redirect URIs), the token is created without it — non-OAuth banks still connect — and the screen shows the exact address to register. Owner action before Chase/BoA/Wells Fargo: register that address in the Plaid Dashboard.
- Verification: full unit suite and `tsc` green; `bank-feeds.test.ts` (rules, crypto, Plaid request shape and errors, paginated sync with restart, owner-only wiring, Russian errors); scratch database built from all migrations with no drift; local CRM: the screen renders, keys are stored encrypted, a bad key gives the Russian message, «Деньги» shows the card and opens the overlay.
- Not yet: daily automatic sync without opening the screen (needs a scheduled job), Stripe API matching of payouts to projects, monthly report and cash forecast built on these operations.
- Next action: Codex 👍, Owner «да», deploy; then the owner enters the Plaid keys (Sandbox first: user_good / pass_good), we check a test bank, switch to Production and connect Chase, BMO and the cards.

## 2026-10-02 handoff — overhead by revenue, ad budget from last month's revenue

- Owner request: «реклама — бюджет следующего месяца = 10% от выручки этого месяца»; fixed costs are covered from the projects' profit. Decision recorded in DECISIONS.md (2026-10-02).
- Legacy block «НАКЛАДНЫЕ ПО ВЫРУЧКЕ» before `orderPSS`: `projectMonthRevenueMap` (revenue by project month, cached for the current task and reset in `save()`), `projectMonthAdBudget(date)` (marketingPct × previous month revenue; `basis: current` fallback when the previous month has none), `projectRevenueShare(o)`, `orderAdAllocation(o)`.
- `orderPSS.marketing` = the project's share of the month's ad budget; `projectProfitability` splits fixed costs by revenue share and returns `revenueShare`, `monthRevenue`, `adBudget`, `adAllocation`.
- Screens: project estimate shows «Реклама — доля бюджета месяца (X% от $budget)», the rule and the shares in «6. Чистая прибыль проекта», a «Бюджет рекламы месяца» card; order cost table says «Реклама (доля бюджета месяца)»; company cost model: «Бюджет рекламы, % от выручки прошлого месяца» with this month's budget and next month's budget from revenue so far.
- Verification: full unit suite and `tsc` green; `overhead-by-revenue.test.ts` (budget from previous month, fallback, revenue shares cover the whole month, unpriced project, draft outside the list, cache reset). Local CRM: September $100 000, October $5 000 + $65 000 → the $5 000 project carries 7.1%: fixed $500 of $7 000 (was $3 500 with the equal split) and ads $714 of $10 000.
## 2026-10-02 handoff — project archive (owner only)

- Owner request: delete projects only by the owner, into an archive, restorable. Decision recorded in DECISIONS.md (2026-10-02).
- Legacy block «АРХИВ ПРОЕКТОВ» before `renderOrders`: `openArchiveProjectModal` (reason optional), `archiveProject` (moves to `db.archivedOrders`, cancels the project's draft purchase requests, timeline `project_archived`, closes the open card), `openProjectArchive` (list with «Восстановить»), `restoreProject` (moves back, reopens those drafts, timeline `project_restored`, opens the card), `projectNumberSequence` (numbers count archived projects).
- Buttons (owner only): «🗑 Удалить в архив» in the project card top bar; «🗄 Архив (N)» in «Проекты». A link to an archived project shows «Проект в архиве — Восстановить» to the owner.
- Server: `src/features/legacy-crm/project-archive.ts` `enforceProjectArchive(current, next, isOwner)` in `PUT /api/v1/legacy-crm/state` for privileged saves.
- Also: the projects list no longer crashes on a project without `createdAt`.
- Verification: full unit suite and `tsc` green; `project-archive.test.ts` (archive/restore with drafts, owner only, numbering, server rule for stale owner and manager saves). Local CRM: archive → stored on the server without the project in `orders` → «🗄 Архив (1)» → «Восстановить» → back in `orders` on the server, card opens, history shows both events.

## 2026-10-04 handoff — design canvas, step 1: the CRM look for every screen

- Owner request: transfer the canvas «CRM RolanPRO — экраны» (https://claude.ai/artifact/3DmLAsiUJwrsVj6oJzSyPb) to the CRM, desktop and phone. Decision recorded in DECISIONS.md (2026-10-04).
- `src/features/legacy-crm/design-theme.ts` (`DESIGN_THEME_HTML`): fonts and one CSS layer (variables, sidebar, top bar, cards incl. Precision Workbench panels, buttons, inputs, chips, dialogs, phone dock, «Создать» sheet); injected first in `injectedUi` in `app/legacy-crm/route.ts`. Layout untouched; on phones the top-bar «+ Проект» is hidden because the dock's «+» creates.
- Legacy: «ДИЗАЙН CRM: ИКОНКИ И «СОЗДАТЬ»» block (`NAV_ICON_PATHS`, `navIconSvg`, `openCreateSheet`), menu and dock icons, owner/manager dock with «+»; the injected calculator menu item has a stroke icon. Also: the projects list no longer crashes on a project without `createdAt` (same one-line fix as #294).
- Verification: full unit suite and `tsc` green; `design-theme.test.ts`. Local CRM at 1440 px and 375 px: sidebar, top bar, «Сегодня», «Проекты», dock and «Создать» checked with screenshots; no horizontal scroll on the phone.
- Next: the canvas screens one by one — «Сегодня» (desktop mosaic + phone), «Воронка», «Карточка заказа», «Календарь», «Склад», «Деньги», phone order/measure/installer screens.

## 2026-10-04 — Mobile variant 2 implementation (Codex)

Task: implement the owner's selected «Пульс бизнеса» mobile design in `/legacy-crm`. Branch: `codex/pulse-business-mobile`, based on main `df112ca10ad6adc5f81c22b36b094092374d6d87`.

Implemented OWNER/MANAGER numbers-first home, month/week/day periods, paid-project-value chart using existing `orderRevenue`, counts scoped by existing visibility helpers, colored square metric rows, report navigation and expandable operating center. Added real white ROLANPRO logo asset and role-scoped square styling. Phone dock opens overview, existing projects (Продажи), tasks, or the full menu. Phone projects default to card list; advanced period/status/manager/date filters collapse without dropping functionality. Other role shells, persistence and API permissions are unchanged.

Validation: test suite 107 file-level test entries passed; TypeScript passed; production build passed with disposable local DATABASE_URL. Isolated Chromium rendering harness checked dashboard/projects/clients/tasks/reports/settings at 320,390,768,1440 widths; 24 screen/viewport cases, no JS errors or phone horizontal overflow. Week switching and full-menu opening passed. Harness uses disposable local fixture data, blocked external requests, existing mobile adapter/theme and actual renderer; authenticated production end-to-end and real customer data were not exercised. Desktop kanban retains its intentional horizontal scrolling. Screenshots and harness remain in `/tmp/rolanpro-browser`, outside source control. Legacy HTML backup: `/tmp/rolanpro-before-pulse.html`.

Release review complete: #305/#306 are unmerged alternative designs and excluded from this selected variant release; no conflict with main. GitHub CI for PR #307 passed unit/type/build and clean-database/end-to-end gates. The owner instructed continuation; #307 merged as eff1c4f4da5138f04f71290bb9233462f9f56b63. Main CI run 37234977549 completed successfully. Production deployment run 37235156366 completed successfully and confirmed active release eff1c4f4da5138f04f71290bb9233462f9f56b63; the new `/landing/rolanpro-mobile-logo.png` returns HTTP 200. No application/customer-data writes or external messages were performed. Release handoff updates live on `codex/pulse-release-handoff`. Next action: owner reviews the released mobile interface; reconcile alternative design PRs against released main before any later merge. Authenticated customer sessions were not inspected during release verification.

## 2026-10-04 — Project intake hierarchy correction (Codex)

Branch `codex/project-intake-sequence`, based on released main eff1c4f. User: owner, reported unseen design and restated direction → service → building type → measurements → proposal.

Corrected intake section order and progressive gates, removed automatic Smart selection, added concrete offering picker from the existing service directory, rejected inactive/foreign-direction offerings, reset downstream selections on direction changes. Stored offering on new projects; shared the existing window offering assignment so measurement defaults inherit the service and customer rate and proposals retain the existing projection. Added explicit `#/overview` routing and «Пульс бизнеса» owner menu label; square styling covers both shared HTML order-card adapters.

Validation: 108 test-file entries passed, TypeScript passed, production build passed. Chromium exercised the real `replaceLegacyBootstrapLogin` HTML/cloud boot with mocked owner-session/workspace APIs at 390 and 1440 px: pulse dashboard present, direction switching clears downstream values, contact appears after building, create-project opens measurement, offering/rate inherited, zero JS errors/dialog errors/page overflow. All records and endpoints in that harness were disposable fixtures; no real customer data or authenticated production session used.

Design complaint: actual production-session cause remains unconfirmed (user supplied role OWNER but not URL); public production release #307 was successful. Next: release this corrected flow after GitHub checks and ask owner to open the canonical overview link. Existing project records and financial formulas are preserved. Backup `/tmp/rolanpro-before-intake-sequence.html`.

## 2026-10-05 — Calendar, multiple services, owner role testing and desktop filters (Codex)

PR #310, branch `codex/month-services-role-testing`, based on restored main `393fae97d32da8e961ef7c21af44cd5f4620f25d`. Owner requests: mobile month weekdays horizontal; multiple project services and films by category; view all roles to inspect calculations; horizontal period/other filters on desktop.

Implemented explicit seven-column month header/body, protected from mobile adapter stacking. Intake selects additional active offerings grouped by direction, persists all offering ids and directions, defaults each new measurement scope to a matching chosen offering. Film assignment validates the measurement category as well as the offering link. Owner header/menu exposes «Проверка ролей» with owner/manager/measurer/installer cards and active-employee selection; server preview optionally isolates one assigned role while preserving actor binding and read-only restrictions. Preview banner permits switching roles and returning to owner forces a session reload. For an employee with manager plus field roles, the preview response derives their legacy card from the isolated role in memory; directory records and assignments are preserved. Roles without active employees are shown unavailable. Desktop project filters use a horizontal flex row and wrap as needed; phone disclosure remains.

Validation: 109 test-file entries passed, TypeScript and production build passed. Added behavioral checks for deduplication/multiple directions, cross-category rejection despite stale film links, exact-role preview, old cookies, actor binding, inactive/owner/unknown-role rejection, and deriving a field-role card from a manager identity without mutating source data. Chromium cloud-boot fixture harness creates one project with two Smart offerings plus Solar at 390/1440 px, opens measurement and verifies the matching rates ($25 Smart, $12 Solar), with no JS errors or overflow. Chromium additionally verified all four role month headers/cells in seven columns at 320/390/768/1440 px (16 cases, no page overflow), eight role switches and four owner returns, zero JS errors, and all five desktop filters aligned horizontally at 1440 px. Fixtures and intercepted APIs are disposable; authenticated production/customer sessions were not exercised. Backup `/tmp/rolanpro-before-month-services-roles.html`.

Status: local implementation and all verification passed; release pending GitHub CI. No customer-data writes or external messages. Next: publish PR, pass checks, merge and verify the automatic production release; record exact PR/SHA/workflow outcomes.

## 2026-10-05 — New-project contact visibility on short screens (Codex)

Branch `codex/intake-contact-scroll`, based on released main `e6d79e2a4d0720d12080e4613e0469f3ec0c471c`. Owner supplied a desktop photo: contact search and results fall below the visible intake window after direction/service/building selection.

Reproduced the contact section below the viewport at 1366×768 and 1440×600. The existing body could scroll, but selecting the building and expanding search results did not bring the contact into view. Intake now has a definite viewport-bounded height and one scrolling body; its header/footer cannot shrink, and the generic mobile dialog rules cannot convert it to a second outer scroller. Selecting a building reveals the contact step in the body; search expansion positions the search input and first result inside that body. The result list has an explicit bounded scroll area, independent of Tailwind utilities. No project/contact data model, permissions, or calculation formula changes.

Validation: full suite 109 test-file entries, TypeScript and production build passed; relevant intake/contact/inline-script tests passed after the final scroll-target refinement. Isolated Chromium fixture harness checked 1366×768,1440×600,1024×600,390×664,390×440. The first search result is fully visible without a manual page scroll, the last returned result can be selected, and the entire footer stays within the viewport after selection; zero JavaScript errors. Fixture customers and intercepted requests are local only. Backup `/tmp/rolanpro-before-contact-scroll.html`; screenshots/harness `/tmp/rolanpro-browser/contact-*`.

Status: implementation and local checks complete; GitHub PR/CI/release pending. No blocker. Next: publish the dedicated branch/PR, pass required checks, merge and confirm production deployment. Previous task #310 is already released: main CI 37261459889 and deployment 37261634376 succeeded for e6d79e2a4d0720d12080e4613e0469f3ec0c471c; release handoff is on `codex/month-services-roles-release-handoff`.

## 2026-10-05 handoff — a release no longer resets the owner's prices and rates (Claude)

- Found while mapping directions and services: `deploy/watch-production.sh` runs `prisma/seed.ts` on every release, and `seedServiceReferences` upserted with `update:` = the seed values. Every release therefore reset the owner's «Услуги и цены» cards (Smart/Solar/Safety base prices 85/19/24, installer cost 14/4.25/5.60 $/sq ft, add-on prices), complexity multipliers and city fields; `#/service-pricing` then copied those installer costs into the legacy `installerRates.serviceTypes`.
- Fix (branch `claude/seed-keep-owner-settings`): `serviceType` and `serviceAddon` are created once (`update: {}`); `complexityLevel` refreshes only `name_en`/`color_token`; `city` only `name_en`; `filmCatalog` refreshes the technical specification but not the owner-edited names, thickness, unit and order. Test: `src/features/core/seed-owner-settings.test.ts`.
- Note: values already reset by earlier releases are not restored by this change; the owner re-enters them once in «Услуги и цены».

## 2026-10-05 handoff — five directions and services without sizes (Claude)

- Owner request and answers: DECISIONS.md (2026-10-05, «Five directions; services priced per sq ft or without sizes»). Branch `claude/service-directions`.
- Legacy: `privacy_film` across ORDER_PRIMARY_SERVICES, MEASURE_SCOPES (+ measurement hint), palettes, code maps, offering directions, roll categories, consultation parsing; `SERVICE_OFFERING_UNITS`, `serviceOfferingUnit/NeedsSizes/UnitShort/MaterialCost`, `projectOfferingLines`, `projectOfferingLine`, `orderNeedsMeasurements`, `projectOfferingPickerHtml`, `projectAddOfferingLine`; the «Услуги и цены» card has «Как считается» and per-unit price / installer pay / material; windows accept only per-sq-ft services; the project estimate shows directory services as «quantity × price» and «+ Услуга без размеров»; proposals list them line by line. Also fixed `suggestedWorkTypeIds` checking a non-existent `safety_film`.
- Server: `service-solutions.ts` — five directions, units, `materialCostPerUnit` (owner-only, snapshotted as `offeringMaterialCost`), film categories compared canonically (`canonicalFilmCategory`); `order-intake-cleanup.ts` privacy labels; seed adds DECORATIVE_FILM and PRIVACY_FILM service types.
- Verification: `service-units.test.ts` plus updated intake/estimate/measurement tests; full suite 567/567, `tsc` clean. Local CRM: five direction cards in «Новый проект»; a Smart «Подключение зоны» at $100/zone, $50 installer, $12 material; a project with only that service opens without measurement, 3 zones → $300 to the client, $36 material, $150 installer pay, no blockers for the proposal.

## 2026-10-09 — Mobile Rolan PRO agent and live voice (Codex)

Branch `fix/mobile-ai-agent-visibility`, based on `main` `a9bf667` after PR #322. The agent launcher now sits above the phone dock and its dialog uses the full phone viewport with iOS safe-area spacing; desktop layout is preserved. Owner and Manager receive a third agent tab, «Голос», with a live WebRTC conversation, microphone mute/end controls and a readable transcript. Closing the agent ends the voice session and releases the microphone.

The browser never receives the standard OpenAI API key. Authenticated Owner/Manager sessions request a short-lived Realtime client secret from `/api/v1/ai/realtime`; the server keeps `OPENAI_API_KEY`, restricts the model, hashes the internal user id as the safety identifier and supplies a bounded role-aware CRM context. The first voice release can explain and recommend, but cannot claim that it changed CRM records; business writes still require explicit confirmation and an existing protected application action.

Validation: full suite 625/625, focused voice/mobile/HTML tests 40/40, TypeScript and the 121-page production build passed; all inline legacy scripts compile. Production release and authenticated iPhone smoke test are pending PR/CI/merge. Voice additionally requires a funded OpenAI account and `OPENAI_API_KEY` in the protected production environment; absence is reported without exposing a key.

## 2026-10-09 — Production OpenAI voice secret sync (Codex)

- Production exposed the expected `voice_not_configured` message after the mobile voice release because the existing repository-level `OPENAI_API_KEY` was not copied into the canonical production environment file.
- Branch `fix/production-openai-voice-secret-sync` adds a protected deployment step that validates the existing GitHub Secret and sends it only over SSH stdin. The value is never committed, printed, or placed in an SSH command line.
- The server atomically replaces only the `OPENAI_API_KEY` line in `/home/runcloud/.rolanpro-crm.env.production.local` with mode `600`; the normal verified release then copies that environment into the new release before starting Next.js.
- Next action: pass workflow syntax and repository checks, merge through a PR, wait for the automatic production deployment, then confirm that an authenticated voice-session request no longer returns `voice_not_configured`.

## 2026-10-05 handoff — multi-service price corridor, persistent object card, scheduling after accepted Proposal (ChatGPT)

- Branch: `codex/project-services-object-proposal-flow`, based on current `main`.
- Added owner-defined `minPricePerUnit` / `maxPricePerUnit` to service offerings. The directory default remains a navigator; project prices may be changed inside the corridor, while the server rejects out-of-range changes and preserves historical snapshots.
- Added persistent Project `siteInfo`: gate/access code, parking, customer parking, parking instructions, HOA/security/permit restrictions, loading/elevator/service entrance, site contact/phone and notes. The Project card has an «Объект» workspace and Work Order notes include the site summary.
- Refined the operational gate: accepted Proposal is enough to continue production preparation/scheduling; deposit/payment is still tracked but no longer hard-blocks the job. Technical/verified-measurement and production-readiness gates remain.
- Added regression tests for price corridors, site information and accepted-Proposal scheduling.
- CI failure at head `b67e56f` was isolated to four assertions: one stale deposit-gate expectation, one missing Work Order rendering of saved `siteInfo`, and two price-integrity regressions where a manager-submitted unit price replaced the Price Book default even though no corridor was configured. The repair keeps the default locked until the Owner sets a min or max, permits overrides only inside that configured corridor, renders object instructions and on-site contact in the Work Order, and aligns the old scheduling test with the accepted-Proposal rule. Local verification passed: 587/587 tests, TypeScript, 119-page production build and `git diff --check`.
- Released through PR #314: head `ac34295` passed all three PR checks and was squash-merged to `main` as `4f96fdea85f69d890dbb0a2fb221b97c12f98008` on 2026-10-06. Post-merge CI run `37560473010` passed both jobs, including clean-database migrations/no-drift, E2E and browser checks. Production deploy run `37560630225` succeeded and activated that exact SHA.
- Production read-only smoke test passed: login returned the ROLANPRO CRM form with HTTP 200, root redirected to login, protected `/legacy-crm` refused an unauthenticated session, `/api/v1/auth/me` returned the expected 401 JSON, and the web manifest returned HTTP 200. No customer data was written. Next: monitor normal use; continue dynamic Proposal blocks/payment presentation and solar recommendation without inventing Smart hardware packages.

## 2026-10-07 handoff — Project as a service container, packages and linear-foot services (Codex)

- Branch `codex/project-service-container-packages`, based on `main` `70b8798` after PR #316. The supplied patch was reviewed and adapted to current main rather than applied verbatim.
- New Project intake selects active services across all directions, keeps the first selection for lead attribution and opens the Project card without forcing measurement. Existing Project, Price Book corridor, site information, accepted-Proposal scheduling and Work Order behavior remain intact.
- Added `lft` quantities from actual pane perimeters and one-level size-free package components as separate `$0` operational lines with their own schedule, crew, installer pay and material. Server rules restore an included line if a client tries to delete or repoint it independently, and convert it back to ordinary corridor/default pricing when its parent leaves the Project.
- The package editor updates in place, preserving the PR #316 reference-directory no-jump fix. Calendar styling remains the unified PR #316 design. No services or Smart hardware packages are seeded.
- Verification on the completed local diff: 600/600 unit tests, TypeScript and the 119-page production build pass. PR #317 head `057b97b` passed `Test, typecheck, and build`, the clean-database migration/no-drift/E2E/browser gate and `respond` in workflow runs `37671446877` / `37671447109`. Production has not been changed; merge/deploy require the owner's explicit confirmation.

## 2026-10-08 handoff — one list of project lines; proposal add-ons from the directory (Claude)

- Branch `claude/project-lines`, based on `main` `2dac72f` (after PR #317). Owner request and rules: DECISIONS.md (2026-10-08).
- Legacy `private/legacy/rolanpro-crm-cloud.html`: `projectLines`, `projectLineNote`, `projectLineQtyText`, `projectLineCrewText`, `projectLinesTableHtml`, `projectLineScopeRows`, `projectPlural` (after `projectServiceCrew`); «Услуги проекта» tile in `renderOrderCleanDetails`; work order / tech sheet / production prep use `projectLineScopeRows` (old `projectOfferingScopeRows` removed); work-document gates use `projectLines`. Proposal: `LEGACY_PROPOSAL_EXTRAS` (was `PREMIUM_EXTRA_SERVICES`) not seeded or offered, `premiumToggleService` only removes, panel only when an old add-on is selected. `removalPricePerSqft()` + `updateRemovalPrice` in «Услуги и цены».
- Server: `service-solutions.ts` — only the owner changes `settings.removalPricePerSqft`; it must be a positive number.
- Verification: new `project-lines.test.ts` (lines, sums equal `orderRevenue` and reference pay, role-based table, card tile, proposal add-ons, removal price); updated `service-units.test.ts`. Legacy suite 351/351, `npm test` 606/606, TypeScript clean. Local browser check (port 3124, local test DB): a project with a per-sq-ft service on 2 windows, a zone service and an included silicone shows 3 lines, total $762 = revenue; the work order lists all three with specialist/date and no prices; the phone layout shows each line as a card.
- Next: Codex review + CI; then the client-selectable optional services on the public proposal page with sync back into the project (needs a server→project path), and the public page deposit following unticked lines.
## 2026-10-09 handoff — voice runtime reloads protected secrets on every server start

- Production symptom: the mobile voice UI was deployed, but `/api/v1/ai/realtime` still returned `voice_not_configured` even after the protected `OPENAI_API_KEY` had been synced to the canonical server environment.
- Root cause: `deploy/watch-production.sh` loaded the canonical environment while building a release, but `start_next()` could start an already-built release from the long-running watcher's stale process environment. Secret rotation therefore did not reliably reach Next.js.
- Fix: `start_next()` now sources `/home/runcloud/.rolanpro-crm.env.production.local` immediately before every `next start`. No secret value is logged, committed, passed in argv, or exposed to the browser.
- Regression coverage: `src/features/core/runtime-secrets-deploy.test.ts` asserts that the canonical protected environment is loaded before the server process starts.
- Verification: shell syntax clean; focused regression 1/1; full suite 626/626; TypeScript clean after the production build; production build successful.
- Branch: `fix/runtime-secret-refresh`. Next action: open PR, merge after green CI, then confirm the production realtime route no longer reports `voice_not_configured`.

## 2026-10-09 handoff — project card as one working screen (Claude)

- Branch `claude/project-card`, based on `main` `0e05479` (after PR #319). Owner rule: DECISIONS.md (2026-10-09).
- Legacy html: «КАРТОЧКА ПРОЕКТА: УСЛУГИ НА ОДНОМ ЭКРАНЕ» block before `projectLineScopeRows` — `renderProjectCardServices`, `renderProjectCardSchedule`, `projectPendingSizedServices`, `projectServicePriceRange`, card handlers (`projectCardAddService`/`SetQty`/`QtyFromWindows`/`DeleteService`/`RemovePending`/`SetPrice`/`ToggleCrew`/`SetDate`/`ConfirmInstallation`), `projectCardSchedule`, `projectCardSyncCrew`, `projectCardEditing` (read by `refreshProjectEstimateWorkspace`). `projectOfferingPickerHtml(o, handler)`. `renderOrderCleanDetails` renders the section after the stage block; the «Услуги проекта» tile from #319 is removed. CSS `.project-card-*`.
- Server `service-solutions.ts`: partial `serviceSchedules` entries allowed (empty date or crew); entering `installation_scheduled` requires every entry complete; derived `installationAt` ignores empty dates.
- Verification: new `project-card.test.ts` (7 tests: pricing vs production rows, schedule, crew materialisation, quick-line crew, price ranges, card edits reuse estimate edits, server rules); `npm test` 622/622; TypeScript clean. Local browser (test DB): quantity edit 3 → 4 zones updates $300 → $400 in the card without opening the estimate; at «КП принято» a specialist and a date chosen in the row are saved through the server (partial first), the schedule lists them, the other rows are highlighted.
- Next: Codex review + CI; owner's «да» before deploy.

## 2026-10-09 handoff — project intake follows the real lifecycle (Codex)

- Branch `codex/project-intake-lifecycle-1009`, based on `main` `cdbbfb4` after PR #321.
- «Новый проект» now follows one ordered flow: client/contact → object and site type → exact services → responsible manager. The first selected service remains the immutable incoming lead intent; additional services stay inside the same Project.
- Each selected per-sq-ft service may store its own warehouse material/model at intake. The choice is optional until measurement, but the server rejects unknown films, films from another service and direction mismatches. The Project card shows either the chosen model or «материал уточнить на замере».
- Measurement is scoped to the exact services selected in the Project. When several sized services share a direction, the surveyor/manager explicitly switches between them; completion requires measurements for every selected sized service. Historical projects without explicit service selections keep the old fallback and remain editable.
- Installation is still scheduled only after accepted Proposal/production preparation and separately for every service row; intake does not ask for installers and Proposal readiness is not blocked by scheduling.
- Validation: focused lifecycle/service/card/estimate suite 80/80, service-unit compatibility 21/21, full suite 647/647, inline CRM scripts compile. On this local Mac both standalone `tsc` and `next build` stalled without diagnostics or CPU load and were stopped; required GitHub CI remains the authoritative typecheck/build gate before merge. Production has not been changed.

## 2026-10-10 handoff — a project's next step follows its services (Claude)

- Branch `claude/project-stages`, based on `main` `83ffe79` (after Codex PR #328). Owner decision: DECISIONS.md (2026-10-10); market review artifact https://claude.ai/artifact/Q2iMamFEYqQDFcJJVyyj57.
- Legacy html: `projectHasServices`, `projectMeasurementSettled`, `PROJECT_PRE_PROPOSAL_STATUSES`, `projectServicesNextAction` (used first by `orderPrimaryNextAction`); `renderOrderCleanProgress` marks skipped consultation/measurement (`.order-clean-progress-step.skipped`); `projectKanbanNextStatus` (kanban advance and card label); `measureStudioScopeButtons(scopeKey, order)` limits «Полевой замер» to the project's directions.
- Verification: new `project-stages.test.ts` (4 tests); `npm test` green; local browser: a new project with only «Подключение зоны» shows «Рассчитать проект — Замер не нужен», consultation and measurement «не нужен», current step КП.
- Next: Codex review + CI; owner's «да» before deploy. Then the ERP core (Project → Services → Visits → Measurement → Work log) together with the CRM core consolidation.

## 2026-10-10 hotfix — service plans compared independent of key order (Claude)

- Branch `claude/fix-plan-compare` from `main` `d148329`. PostgreSQL stores the legacy workspace as jsonb and reorders object keys, so a plan built in the browser and the saved copy differed as plain JSON text. `prepareServiceSolutions` treated an unchanged plan as changed: after a plan was made in one tab, a later save of the closed project (act, payment) in the same tab was refused with «Проект закрыт: исполнителей и даты услуг не меняют.». `stableJson` (sorted keys) now drives the schedule comparisons.
- Verification: new server test; `npm test` green; `tsc` clean. Found while verifying service progress on the local test copy (a 400 on save).

## 2026-10-10 handoff — per-service progress (Claude)

- Branch `claude/service-progress`, based on `main` `d148329` (after #330); includes the same `stableJson` comparison as hotfix #331. Owner decision: DECISIONS.md (2026-10-10, «Each service of a project has its own progress»).
- Legacy html: «ХОД РАБОТ ПО УСЛУГАМ» block — `projectServiceProgress`, `projectCanMarkService`, `projectWriteServiceProgress`, `projectSyncStatusFromServices`, `projectSetServiceProgress`, `projectMarkMyServicesDone`, `projectFinishOpenServices`, `projectServiceProgressCell`, `renderInstallerServiceProgress`; «Ход работ» column in `renderProjectCardServices`; «Мои услуги» on `renderInstallerTechnicalWorkspace`; installer «Мои услуги выполнены» in `installerOrderPrimaryAction`; `changeStatus` finishes open services when an installation is closed by hand; `projectPrunePlans` prunes progress; timeline labels.
- Server: `service-solutions.ts` validates `serviceProgress`; `field-workspace.ts` lets a field specialist change only their own services' progress (`serviceCrew`, `mergeFieldServiceProgress`).
- Verification: new `service-progress.test.ts` (8 tests); `npm test` 662/662; `tsc` clean. Local browser (test DB): reopening a service moved the project to «Монтаж в работе»; marking all services done closed it with the last service's date; a closed-project save in the same tab after an in-session plan was accepted (jsonb key order).
- Next: Codex review + CI; owner's «да». Then pay per service.

## 2026-10-11 handoff — Project card «Операционный штаб» (Codex)

- Branch `codex/project-card-command-center`, based on `main` `84f67d4` after PR #335. The owner approved the recommended «Операционный штаб» visual before implementation.
- The Project card keeps one authoritative project and one `projectLines` list. Services remain the main inline work area; no duplicate order, financial formula, schedule or workflow was introduced.
- Added a compact project navigator that opens the existing focused workspaces for client, object, measurement, estimate/Proposal, calendar, finance and files without leaving the card.
- Added a responsive command-center sidebar: role-safe project economics, grouped upcoming service visits, and readiness counts for measurement, assignment and per-service completion. The schedule and sidebar share the same `projectCardVisits` grouping.
- Desktop uses a services-plus-summary layout; tablet stacks the command center and keeps two summary columns; phone uses one column and the existing full-width workspace dialogs.
- Verification: focused Project/workspace/client tests 41/41; full suite 693/693; all inline CRM scripts compile as part of the suite; `git diff --check` clean. Standalone TypeScript/build on this local Mac again stalled without diagnostics or CPU load and must be confirmed by the required GitHub CI gate. Production has not been changed; deployment still requires the owner's explicit confirmation after CI is green.

## 2026-10-11 handoff — full Project card interface (Codex)

- Branch `codex/project-card-full-interface`, continued from the approved command-center work after the owner correctly reported that production still looked like the old Project card with extra blocks attached.
- Replaced the visible old passport, standalone «Следующий правильный шаг» block and «Все разделы проекта» tile mosaic with the approved «Операционный штаб» hierarchy: compact Project header and lifecycle, section rail, service ledger, selected-service inspector, role-safe economics, upcoming per-service visits and recent chronology.
- The authoritative data and business logic did not move: one Project, one `projectLines` list, existing measurement/Proposal/schedule/finance/history workspaces and existing pricing/payroll/warehouse formulas. The old workspace tiles remain hidden templates only, so the new tabs open the established forms without duplicating records or calculations.
- A service row is selectable and exposes its own quantity/measurement, price corridor, crew, date and progress. Mobile collapses each service to a readable card, stacks the inspector/economics, and keeps the primary action above the bottom navigation.
- Focused Project/card/progress/workspace tests pass 54/54. Full suite and required GitHub CI remain before release. Production has not been changed; deployment still requires the owner's explicit confirmation after CI is green.

## 2026-10-17 handoff — estimate lines form the canonical Proposal (Codex)

- Branch `codex/project-estimate-proposal-v2`, based on current `origin/main`.
- The calculation workspace now begins with «Позиции проекта → единое КП», using the existing `projectLines` model. It shows service/material/quantity/client price and, only to the Owner, material cost, installer reserve and direct line margin; shared expenses remain below and reduce final Project profit.
- Estimate approval stores `schemaVersion: 2`, line-level scope/measurements/materials/prices, payment terms and role-safe economics through `projectEstimateApprovalSnapshot`. Historical quick-import closure uses the same snapshot builder.
- `premiumCanonicalSnapshot` now builds canonical Proposal items through `projectProposalItemsFromEstimate`: measured windows are grouped by service with window-level technical JSON, quantity/included services remain independent lines, and zero-price included scope is never charged by residual total allocation.
- After rebasing onto `origin/main` `0f1a8291` (including per-service production stages), focused estimate/project-line regression tests pass 85/85 and the full suite passes 720/720. Local `tsc --noEmit` again stalled without diagnostics or CPU progress and was stopped; the required GitHub CI remains the authoritative type/build gate. Production has not been changed; release requires the Owner's separate explicit confirmation.

## 2026-10-18 handoff — multi-direction Project card and scoped plan/fact expenses (Codex)

- Branch `codex/project-multi-service-20261018`, based on `origin/main` `0f1a829`; includes the reviewed estimate→Proposal work from PR #343 (`2875091` after cherry-pick).
- The active Project card now groups the authoritative `projectLines` into Solar, Smart, Safety, Decorative and Privacy direction cards. One Project can show several directions at once; each service keeps its own quantity/measurement, client price, note, production stages, crew, date and progress.
- Services can be added inside their direction and reordered with ↑/↓. A per-sq-ft service remains pending until a measurement is linked; it does not force a redirect. Quantity/zone/fixed services remain calculable without measurement.
- Direct expenses now have category, planned amount, actual amount and scope: Project, direction or service. Only one amount is counted at a time (`actual` when entered, otherwise `planned`), avoiding plan/fact double counting while keeping both values visible.
- Context recommendations cover Smart zones/power/electrician, Safety/outside attachment/silicone and missing measurements. They only use active Price Book services and require explicit Add/Open or Dismiss; no automatic service or charge is created.
- The Project calculation and Proposal use the same ordered service list and approved versioned snapshot. Customer Proposal data does not include material cost, specialist pay or direct expenses.
- Verification: focused Project/production suite 53/53; full suite 724/724; `tsc --noEmit` clean; production build successful (121 pages). Production is unchanged; merge/deploy still require the Owner's explicit confirmation.

## 2026-10-25 handoff — Smart room plan reuses the project cashier (Codex)

- Branch `codex/smart-cashier-room-logic`, based on `main` `20bbcf9`.
- Smart measurement is now compact: each measured window/panel contributes area and one or more physical zones, while the room owns one shared block, its automatically recommended capacity, the control mode and optional electrician details.
- The two room control modes are explicit: all room windows together, or independent multi-zone control. Technical summaries and work-order diagrams now describe one block per Smart room instead of one block per window.
- Smart technical quantities are synchronized into the existing cashier/project lines. Existing matching manual lines are adopted, unrelated manual services are preserved, and repeated synchronization is idempotent. Prices are always read from the Owner's current Services/Price Book directory; no fallback price is hardcoded.
- Proposal readiness reports exactly which Smart cashier service or price is missing. Silicone and other optional additions remain ordinary manual cashier rows.
- Verification: focused Smart/measurement/integrity/cashier/estimate suite 77/77; main inline script syntax clean; `git diff --check` clean. A full run reached 859 passing tests and no assertion failures; two unrelated long-running infrastructure files were cancelled after pending Promises did not settle. Standalone `tsc --noEmit` and `next build` again stalled locally without diagnostics or CPU progress and were stopped, so required GitHub CI remains the authoritative type/build gate. Production is unchanged and still requires Owner approval after CI.

## 2026-10-26 handoff — Service price architecture separates sales from cost (Codex)

- Branch `codex/service-price-architecture`, based on `origin/main` `a4e34a2`.
- The Owner service editor now separates the customer-facing list price and manager corridor from internal material/equipment cost and installer pay. Price fields are saved together instead of one by one, while the existing authoritative `serviceOfferings` fields remain unchanged.
- A live unit-economics summary shows direct cost, gross profit, margin and profit at the manager floor. For measured film, the screen clearly treats warehouse film as project-level actual cost and does not pretend the directory contains it.
- Browser and server validations reject a list price outside the manager corridor and reject a size-free service floor below known material plus installer cost. Unchanged historical rows remain readable until their pricing is edited.
- Responsive styling stacks pricing, cost and metrics cleanly on phones. Owner-only fields continue to be redacted from managers by the existing server view.
- PR: #413 (`https://github.com/zufarataev-code/Rolan-PRO-CRM/pull/413`). The first clean-database CI run exposed an outdated browser-test assumption that price changes auto-save on blur. The test now uses the explicit «Сохранить цены и затраты» action and verifies the server-persisted price.
- Verification: focused pricing/service tests 82/82; full suite 896/896; the exact clean-database browser scenario passes at 390 px and 1440 px; `npm run typecheck` clean; production build successful (129 pages); `git diff --check` clean. Production is unchanged; next action is a green rerun of PR #413 CI. Merge/deploy remains a separate Owner decision.

## 2026-10-26 handoff — Manager installation assignment carries field warnings into the work order (Codex)

- Branch `codex/manager-installation-warnings-20261026`, based on `origin/main` `ab83968` after PR #413.
- Removed the duplicated Solar technical gate from production readiness, status transition, the Project-card confirmation and the legacy fallback scheduler. Managers can now plan each service after the existing commercial, measurement-verification and production checks.
- Missing Solar glass type, facade orientation, installation side and access/height remain visible as an orange warning in the assignment window and as a mandatory warning block in the work order. Every affected opening prints the known value or `НЕ УКАЗАНО`.
- Smart zone mismatch and power loads requiring engineering remain blocking issues. The surveyor still cannot submit an on-site measurement while its technical fields are incomplete.
- Focused installation/estimate/card tests pass 83/83; full suite passes 897/897; `npm run typecheck` is clean; production build succeeds with 129 routes; `git diff --check` is clean. Production is unchanged; deployment requires the Owner's separate explicit confirmation.

## 2026-10-26 handoff — Installation planning is saved before production publication (Codex)

- Branch `codex/fix-install-assignment-20261026`, based on `origin/main` `160ee5e`.
- After an accepted Proposal, the Project card now opens the per-service installation planner immediately. The manager can save each service's crew, start and end time even when exact field facts or production preparation remain incomplete.
- A saved plan stays an internal draft. The CRM shows every readiness issue and keeps the dates and crew, while the existing strict production, measurement and Smart engineering checks still block publication to the calendar and the `installation_scheduled` status.
- The main next action first offers «Запланировать монтаж». Once at least one service has a plan, it points to production preparation and then returns to final publication.
- Verified locally in the browser at desktop and 390 px: an accepted Project with an unverified opening and no prepared film saved an installer and date, displayed the service as assigned and recorded `service_planned` without falsely publishing the installation.
- Verification: focused tests 75/75; full suite 907/907; `npm run typecheck` clean; production build successful with 129 routes; `git diff --check` clean. Production is unchanged; release still requires the Owner's separate explicit confirmation.

## 2026-10-28 handoff — Service material selection persists and becomes the project default (Codex)

- Branch `codex/fix-service-material-persistence-20261028`, based on `origin/main` `2e8eec0`.
- The Owner service editor now saves linked films through the normal server persistence path and displays an explicit saving/saved/error state instead of silently updating only the current browser view.
- Every service may have one default linked film. The first linked film becomes the default automatically; when several films are linked, the Owner can choose the default explicitly. Historical services with exactly one active linked film receive the same default behavior without a data migration.
- Adding that service to a new Project automatically fills its saved default film. The manager can still open the completed material step and override the film for the particular Project; the service directory is not modified by that override.
- The server rejects a default film that is not linked to the service or belongs to another direction, preventing invalid directory states.
- Verification: focused material/cashier/directory tests 52/52; full suite 920/920; `npm run typecheck` clean; production build successful with 129 routes; `git diff --check` clean. Production is unchanged; release requires the Owner's separate explicit confirmation.

## 2026-11-03 — Historical completed-Project intake (local implementation)

- Continued from the November quick-entry prototype but removed its one-service immediate-close behavior. The sidebar now creates only a client/object/responsibility draft and opens the established multi-service historical Project editor.
- The draft stores the assigned manager and surveyor. Active Owners are valid surveyors, so Zуфар can be recorded as the field measurer without duplicating his employee account.
- The canonical editor remains the source for multiple service rows, per-service materials, sqft, customer totals, dates, installers and supplies, plus shared direct expenses. Rinat and Nurik are not hard-coded; they will appear when their active installer employee cards and payroll schemes exist.
- Owner closure now records the actual paid amount. Full payment closes the Project; partial/no payment records the completed work at `act_signed` and leaves the debt in receivables.
- No new Project, payroll, warehouse, customer-notification or calculation pipeline was introduced. Local verification is still required before any PR or production release; production is unchanged.

## 2026-11-03 — Privacy Film restored as the fifth direction (local implementation)

- Owner explicitly restored **Privacy Film** as a separate customer-facing direction. This supersedes the 2026-10-26 four-direction grouping without rewriting historical data.
- The shared direction source now contains Smart, Solar, Protective, Decorative and Privacy. Privacy has its own colour, project/cashier tile, Services/Price Book workspace, measurement scope, material boundary, estimate grouping, Proposal code and Google Ads project-cost classification.
- New Privacy services link only Privacy catalog films; Decorative services no longer receive Privacy films. A saved Decorative-to-Privacy link from the temporary four-direction period remains valid only unchanged so ordinary workspace writes do not break old projects.
- Historical payroll follows each imported service date for per-sq-ft specialists, while a fixed-per-job installer receives exactly one project accrual on the last completed service date. Packaged services are materialized with the parent's date and crew before closure.
- Final local verification after review hardening: full suite 1056/1056, `pnpm typecheck`, production build with 134 routes and `git diff --check` pass. A new historical import can be created only as an unpaid draft; neither the initial workspace write nor a later manager save can forge client payment, employee payout, closure or server-owned warehouse cost. A manager can create and edit only a historical draft assigned to one of their authenticated CRM identities; unchanged rows assigned to colleagues still round-trip safely. Once an import is closed, its protected markers cannot be changed to reopen or hide it, its financial/service/production facts are immutable to managers, and only the owner has an explicit correction path; ordinary projects cannot be relabelled as imports. Draft imports are excluded from every installer and surveyor task, route, analytics and payroll screen, as well as manager workbenches, the calendar scheduler and agent insights. All historical imports, including completed records, are excluded from automatic customer follow-up SMS and email. Historical services priced by piece, zone, custom unit or fixed sum share the same service/date/crew/supply editor as film rows, and their supply cost enters project economics. Repeated packaged services keep separate components; changing the parent service removes the old package component before adding the new package. Every included job has its own real unit quantity (for example lin ft of silicone is never copied from sqft of film), while its date and crew follow the exact parent service. The minimum and road for every actual historical visit now accrue in that visit's payroll period instead of being moved to the project's latest service; long services retain every day instead of truncating after fourteen visits. A surveyor's fixed-per-job payroll uses the explicitly recorded historical survey date instead of the first installation date. Depleted-roll cost evidence is available only to historical imports and can no longer give current unpriced stock a false margin. Privacy Proposal lines use their specific English direction name. Old Decorative → Privacy directory links remain removable for compatibility, but cannot become a default or new project selection; only the exact material already saved on an old project remains readable. The Owner explicitly authorized publication; PR/CI review and protected production deployment remain the release gates.

## 2026-12-07 handoff — AI gateway: MCP connector for Claude and ChatGPT, cold-call base (Claude)

- Branch `claude/project-thread-4h7gxe` from `origin/main` `32ea9f5`; issue #680 (Codex could not run: OpenAI API out of credits; Owner: «возьми на себя полностью»).
- `/api/mcp/<key>` (stateless MCP, JSON-RPC): tools `find_crm_projects`, `find_crm_clients`, `find_lead_or_deal`, `list_cold_prospects`, and `add_cold_prospects` only for a key with writes allowed. Keys: `claude` / `chatgpt` integration keys with new column `allow_writes` (migration `20261207200000_integration_key_allow_writes`), owner panel «🧠 Шлюз для Claude и ChatGPT» in Settings → Integrations, PATCH to toggle writes.
- `upsert_cold_prospects` (new Operations Agent write) = server port of browser `coldImportRows` (`src/features/legacy-crm/cold-import.ts`), parity test against the HTML function; revision-checked workspace write with retry.
- Receipts now record `source: claude|chatgpt` from the initiator.
- Not in this PR: mascot tools with «Да» confirmation (next PR); Prisma-table Operations Agent actions are not exposed to the connector.
- Deploy only after the Owner's «сливай»; then the Owner creates the connector address in the CRM and pastes it into Claude/ChatGPT.
