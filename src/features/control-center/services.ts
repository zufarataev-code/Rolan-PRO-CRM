/**
 * «Центр управления» (owner, 2026-12-28): «в центр управления должно остаться именно только управление вот этими
 * сервисами». The registry of the EXTERNAL services the company uses: what each is for, which key it takes, the least
 * rights that key needs and where to make it. Pure data for the browser and the server: no key is ever here.
 */

export type KeyField = {
  name: string;
  label: string;
  placeholder?: string;
  /** What the value must look like. Checked in the browser and again on the server. */
  pattern?: RegExp;
  wrong?: string;
  /** A name of the account, not a secret: its field is not masked. */
  open?: boolean;
  multiline?: boolean;
};

export type ServiceId =
  | "twilio" | "whatsapp" | "zadarma" | "gmail"
  | "meta" | "google_ads" | "marketing_email"
  | "cloudflare" | "digitalocean" | "github"
  | "stripe" | "openai" | "anthropic"
  | "netlify" | "webnames" | "plaud" | "ups";

export type ServiceGroup = "comms" | "ads" | "site" | "tools" | "login";

export type ExternalService = {
  id: ServiceId;
  name: string;
  group: ServiceGroup;
  purpose: string;
  link: string;
  /** Empty: the service gives no key, so nothing is entered in the CRM. */
  fields: KeyField[];
  /** The least rights the key needs, named to the owner before he makes it. */
  rights: string[];
  /** Where to make the key. */
  steps: string[];
  keyPage?: string;
  /** What the owner should know before entering a key (never the key itself). */
  note?: string;
};

export const SERVICE_GROUPS: { id: ServiceGroup; title: string }[] = [
  { id: "comms", title: "Связь с клиентами" },
  { id: "ads", title: "Реклама и рассылки" },
  { id: "site", title: "Сайт, сервер и код" },
  { id: "tools", title: "Оплата и ИИ" },
  { id: "login", title: "Только вход, ключа нет" },
];

const TOKEN: Omit<KeyField, "name" | "label"> = { pattern: /^[\x21-\x7e]{16,2000}$/, wrong: "Ключ вставлен не целиком или с пробелом внутри." };

export const EXTERNAL_SERVICES: ExternalService[] = [
  {
    id: "twilio", name: "Twilio", group: "comms", purpose: "SMS клиентам и номер компании", link: "https://console.twilio.com/", keyPage: "https://console.twilio.com/",
    fields: [
      { name: "account_sid", label: "Account SID", placeholder: "AC…", open: true, pattern: /^AC[0-9a-f]{32}$/i, wrong: "Account SID начинается с AC, в нём 34 знака." },
      { name: "key_sid", label: "API key SID", placeholder: "SK…", open: true, pattern: /^SK[0-9a-f]{32}$/i, wrong: "API key SID начинается с SK, в нём 34 знака." },
      { name: "key_secret", label: "API key Secret", pattern: /^[\x21-\x7e]{16,100}$/, wrong: "Secret вставлен не целиком или с пробелом внутри." },
    ],
    rights: ["Ключ Restricted: только Messaging и Phone Numbers", "Без прав на аккаунт, оплату и другие ключи"],
    steps: ["Откройте Twilio → Account → API keys & tokens", "Create API key, тип Restricted", "Отметьте Messaging и Phone Numbers", "Скопируйте SID и Secret сюда"],
  },
  {
    id: "whatsapp", name: "WhatsApp", group: "comms", purpose: "Переписка с клиентами", link: "https://business.facebook.com/",
    fields: [], rights: [], steps: [], note: "WhatsApp работает через Twilio, отдельный ключ ему не нужен.",
  },
  {
    id: "zadarma", name: "Zadarma", group: "comms", purpose: "Звонки и записи разговоров", link: "https://my.zadarma.com/", keyPage: "https://my.zadarma.com/api/",
    fields: [
      { name: "api_key", label: "Key", open: true, pattern: /^[0-9a-f]{16,64}$/i, wrong: "Key вставлен не целиком." },
      { name: "api_secret", label: "Secret", pattern: /^[0-9a-f]{16,64}$/i, wrong: "Secret вставлен не целиком." },
    ],
    rights: ["У Zadarma один ключ на всё, права у него не выбираются", "Поэтому CRM сама ограничивает, что ассистенты могут сделать"],
    steps: ["Откройте Zadarma → Настройки → Интеграции и API → Ключи и API", "Скопируйте Key и Secret сюда"],
  },
  {
    id: "gmail", name: "Почта info@", group: "comms", purpose: "Письма клиентам и заявки с сайта", link: "/crm/mail",
    fields: [], rights: [], steps: [], note: "Почта подключается входом Google в разделе «Почта», ключ не нужен.",
  },
  {
    id: "meta", name: "Facebook и Instagram", group: "ads", purpose: "Реклама, страницы и заявки из форм", link: "https://business.facebook.com/", keyPage: "https://business.facebook.com/settings/system-users",
    fields: [{ name: "token", label: "Access token системного пользователя", placeholder: "EAA…", ...TOKEN }],
    rights: ["ads_read: видеть кампании и расход", "ads_management: менять рекламу", "Доступ только к одному рекламному аккаунту RolanPRO", "Без прав на способы оплаты"],
    steps: ["Откройте Настройки компании → Пользователи → Системные пользователи", "Добавьте пользователя «RolanPRO CRM», роль «Сотрудник»", "Дайте ему рекламный аккаунт RolanPRO", "Создать токен: приложение CRM, права ads_read и ads_management"],
  },
  {
    id: "google_ads", name: "Google Ads", group: "ads", purpose: "Реклама в поиске и передача продаж", link: "https://ads.google.com/", keyPage: "https://console.cloud.google.com/iam-admin/serviceaccounts",
    fields: [{ name: "json", label: "Файл ключа JSON целиком", placeholder: "{ \"type\": \"service_account\", … }", multiline: true }],
    rights: ["Сервисный аккаунт без ролей в Google Cloud", "В Google Ads: доступ «Стандартный», без управления оплатой и людьми"],
    steps: ["Откройте Google Cloud → Service accounts и создайте аккаунт", "Keys → Add key → JSON", "Вставьте содержимое файла сюда", "Добавьте почту этого аккаунта в Google Ads → Доступ и безопасность"],
  },
  {
    id: "marketing_email", name: "Рассылки", group: "ads", purpose: "Просьбы об отзыве и письма клиентам", link: "https://resend.com/", keyPage: "https://resend.com/api-keys",
    fields: [{ name: "token", label: "API key", placeholder: "re_…", ...TOKEN }],
    rights: ["Sending access: только отправка", "Только домен рассылок"],
    steps: ["Откройте Resend → API Keys → Create", "Permission: Sending access", "Скопируйте ключ сюда"],
  },
  {
    id: "cloudflare", name: "Cloudflare", group: "site", purpose: "Сайт rolan-pro.com, домен и бот", link: "https://dash.cloudflare.com/", keyPage: "https://dash.cloudflare.com/profile/api-tokens",
    fields: [{ name: "token", label: "API token", ...TOKEN }],
    rights: ["Workers Scripts: Edit", "Workers KV Storage: Edit", "D1: Edit", "Workers R2 Storage: Edit", "DNS: Edit, только rolan-pro.com", "Без доступа к оплате и к людям"],
    steps: ["Откройте Cloudflare → My Profile → API Tokens", "Create Token → Create Custom Token", "Отметьте права из списка выше", "Поставьте срок 1 год и скопируйте ключ сюда"],
  },
  {
    id: "digitalocean", name: "DigitalOcean", group: "site", purpose: "Сервер, на котором стоит CRM", link: "https://cloud.digitalocean.com/", keyPage: "https://cloud.digitalocean.com/account/api/tokens",
    fields: [{ name: "token", label: "Personal access token", placeholder: "dop_v1_…", ...TOKEN }],
    rights: ["Read Only: только смотреть", "Сам сервер меняется только выпусками CRM"],
    steps: ["Откройте DigitalOcean → API → Tokens", "Generate New Token, доступ Read Only", "Поставьте срок и скопируйте ключ сюда"],
  },
  {
    id: "github", name: "GitHub", group: "site", purpose: "Код CRM и её выпуски", link: "https://github.com/", keyPage: "https://github.com/settings/personal-access-tokens/new",
    fields: [{ name: "token", label: "Fine-grained token", placeholder: "github_pat_…", ...TOKEN, pattern: /^github_pat_[A-Za-z0-9_]{20,300}$/, wrong: "Нужен Fine-grained token, он начинается с github_pat_." }],
    rights: ["Только один репозиторий: CRM RolanPRO", "Contents и Pull requests: Read and write", "Без прав на настройки, людей и секреты"],
    steps: ["Откройте GitHub → Settings → Developer settings → Fine-grained tokens", "Repository access: Only select repositories → CRM", "Отметьте права из списка выше", "Поставьте срок и скопируйте ключ сюда"],
  },
  {
    id: "stripe", name: "Stripe", group: "tools", purpose: "Оплата картой по КП", link: "https://dashboard.stripe.com/", keyPage: "https://dashboard.stripe.com/apikeys",
    fields: [{ name: "token", label: "Restricted key", placeholder: "rk_live_…", pattern: /^(sk|rk)_(live|test)_[A-Za-z0-9]{16,247}$/, wrong: "Ключ Stripe начинается с rk_ или sk_." }],
    rights: ["Checkout Sessions, Payment Links: Write", "Products, Prices: Write", "PaymentIntents: Read", "Без возвратов и выплат"],
    steps: ["Откройте Stripe → Developers → API keys", "Create restricted key", "Отметьте права из списка выше", "Скопируйте ключ сюда"],
    note: "Тем же ключом CRM принимает оплату по КП.",
  },
  {
    id: "openai", name: "OpenAI", group: "tools", purpose: "Голосовой замер и разбор звонков", link: "https://platform.openai.com/", keyPage: "https://platform.openai.com/api-keys",
    fields: [{ name: "token", label: "API key", placeholder: "sk-…", ...TOKEN }],
    rights: ["Restricted: только Models и Model capabilities", "Лимит расхода в месяц ставится в самом OpenAI"],
    steps: ["Откройте OpenAI → API keys → Create", "Permissions: Restricted", "Скопируйте ключ сюда"],
  },
  {
    id: "anthropic", name: "Anthropic", group: "tools", purpose: "Бот и тексты", link: "https://console.anthropic.com/", keyPage: "https://console.anthropic.com/settings/keys",
    fields: [{ name: "token", label: "API key", placeholder: "sk-ant-…", ...TOKEN }],
    rights: ["Отдельный Workspace «CRM» с лимитом расхода"],
    steps: ["Откройте Console → API keys → Create key", "Выберите Workspace «CRM»", "Скопируйте ключ сюда"],
  },
  {
    id: "ups", name: "UPS", group: "tools", purpose: "Когда приедет плёнка: дата по трек-номеру", link: "https://www.ups.com/", keyPage: "https://developer.ups.com/",
    fields: [
      { name: "client_id", label: "Client ID", open: true, pattern: /^[\x21-\x7e]{16,200}$/, wrong: "Client ID вставлен не целиком или с пробелом внутри." },
      { name: "client_secret", label: "Client Secret", pattern: /^[\x21-\x7e]{16,200}$/, wrong: "Client Secret вставлен не целиком или с пробелом внутри." },
    ],
    rights: ["Только Tracking: смотреть, где посылка", "Без отправки посылок, оплаты и адресов"],
    steps: ["Откройте developer.ups.com и войдите в свой UPS", "Apps → Add App, выберите свой UPS account", "Добавьте продукт Tracking и примите условия UPS", "Скопируйте Client ID и Client Secret сюда"],
    note: "Без ключа CRM узнаёт дату из писем UPS на info@.",
  },
  { id: "netlify", name: "Netlify", group: "login", purpose: "Правовые страницы для Facebook", link: "https://app.netlify.com/", fields: [], rights: [], steps: [], note: "Нужен редко: ассистент входит при вас, вы подтверждаете вход с телефона." },
  { id: "webnames", name: "Webnames", group: "login", purpose: "Домен rolan-pro.com", link: "https://www.webnames.ru/my/account", fields: [], rights: [], steps: [], note: "Ассистент входит при вас, вы подтверждаете вход с телефона." },
  { id: "plaud", name: "Plaud", group: "login", purpose: "Записи разговоров на замере", link: "https://app.plaud.ai/", fields: [], rights: [], steps: [], note: "Записи приходят в CRM письмом, ключа у Plaud нет." },
];

export function externalService(id: unknown) {
  return EXTERNAL_SERVICES.find((service) => service.id === id) ?? null;
}

/** `server`: the key stands on the CRM server. `crm`: entered here. `linked`: works without a key of its own. */
export type ServiceState = "server" | "crm" | "linked" | "none" | "login";

export type ServiceView = {
  id: ServiceId;
  state: ServiceState;
  /** Last four characters, never more. */
  hint: string | null;
  /** One line under the name. */
  detail: string;
  /** false: the service does not work. null: the key is kept, but the service did not answer the check. */
  ok: boolean | null;
  /** The CRM has no key here, so the window asks for one. */
  canEnter: boolean;
  saved_at: string | null;
  expires_at: string | null;
};

export type AssistantView = { id: string; kind: "key" | "login"; name: string; active: boolean; writes: boolean; last_used_at: string | null };
export type LogView = { id: string; who: string; what: string; status: "done" | "failed" | "waiting"; at: string };
export type ControlCenterView = { services: ServiceView[]; assistants: AssistantView[]; log: LogView[] };

/** Trims the pasted values and checks their form. The error never repeats the value. */
export function readKeyFields(service: ExternalService, input: unknown): { values: Record<string, string> } | { error: string } {
  if (!service.fields.length) return { error: "Этому сервису ключ не нужен." };
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const values: Record<string, string> = {};
  for (const field of service.fields) {
    const value = typeof source[field.name] === "string" ? (source[field.name] as string).trim() : "";
    if (!value) return { error: `Заполните поле «${field.label}».` };
    if (value.length > 12_000) return { error: `Поле «${field.label}»: слишком длинный текст.` };
    if (field.pattern && !field.pattern.test(value)) return { error: field.wrong ?? `Поле «${field.label}» заполнено неверно.` };
    values[field.name] = value;
  }
  return { values };
}

/** The last four characters of the secret itself; a short secret shows none. */
export function keyHint(service: ExternalService, values: Record<string, string>) {
  const secret = [...service.fields].reverse().find((field) => !field.open && !field.multiline);
  const value = secret ? values[secret.name] ?? "" : "";
  return value.length >= 12 ? value.slice(-4) : "";
}

const ACTIONS: Record<string, string> = {
  create_client: "Добавил клиента", create_crm_client: "Добавил клиента", update_client_contact_address: "Изменил контакты клиента",
  create_manual_project: "Создал проект", create_crm_project: "Создал проект", update_crm_project: "Изменил проект",
  update_project_notes: "Изменил заметки проекта", add_project_note: "Добавил заметку в проект", record_project_expense: "Записал расход проекта",
  create_task: "Поставил задачу", add_crm_task: "Поставил задачу", update_task: "Изменил задачу", create_consultation: "Записал консультацию",
  record_measurements: "Внёс размеры", draft_crm_measurements: "Подготовил размеры", replace_crm_project_windows: "Заменил окна проекта",
  edit_crm_project_window: "Изменил окно проекта", set_crm_project_film: "Поставил плёнку в проект", create_crm_proposal: "Собрал черновик КП",
  update_crm_proposal: "Изменил черновик КП", publish_crm_proposal: "Опубликовал КП, ссылка готова", add_stock_receipt: "Принял плёнку на склад", upsert_cold_prospects: "Добавил компании в холодную базу",
  transcribe_call: "Расшифровал звонок",
};

/** One line of the log from a CRM receipt. Only the action and its result: no client data, no input. */
export function logEntry(row: { activity_id: string; action_key: string; metadata: unknown; created_at: Date }): LogView {
  const meta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? (row.metadata as Record<string, unknown>) : {};
  const base = { id: row.activity_id, at: row.created_at.toISOString() };
  if (row.action_key === "service_key.saved" || row.action_key === "service_key.removed") {
    const name = externalService(meta.service)?.name ?? "сервиса";
    return { ...base, who: "Владелец", what: row.action_key === "service_key.saved" ? `Поставил ключ: ${name}` : `Убрал ключ: ${name}`, status: "done" };
  }
  const source = String(meta.source ?? "");
  const status = String(meta.status ?? "");
  return {
    ...base,
    who: source === "claude" ? "Claude" : source === "chatgpt" ? "ChatGPT" : "Ассистент",
    what: ACTIONS[String(meta.action ?? "")] ?? "Действие в CRM",
    status: status === "succeeded" ? "done" : status === "failed" ? "failed" : "waiting",
  };
}
