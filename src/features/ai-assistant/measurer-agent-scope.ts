import { ROLE_CODES } from "@/lib/auth/constants";
import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";

type JsonObject = Record<string, unknown>;

export type MeasurerAgentScope = {
  measurerIds: string[];
  orders: Array<{
    id: string;
    number: string;
    status: string;
    client: string;
    phone: string;
    address: string;
    measurementAt: string;
    film: string;
    glass: string;
    orientation: string;
  }>;
  films: Array<{ name: string; vlt: number | null }>;
};

const OUT_OF_SCOPE = /выручк|доход|прибыл|марж|себестоим|зарплат|оклад|комисси|прайс|стоимост|цена|цены|банк|лид[аыов]|настройк|парол|секрет|revenue|salary|payroll|margin|profit|price|lead|password|secret|settings/i;

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isOfficeAgentRole(roles: readonly string[]) {
  return roles.includes(ROLE_CODES.OWNER) || roles.includes(ROLE_CODES.MANAGER);
}

export function isMeasurerAgentRole(roles: readonly string[]) {
  return roles.includes(ROLE_CODES.CONSULTANT) && !isOfficeAgentRole(roles);
}

export function measurerAgentRefusal(question: string) {
  if (!OUT_OF_SCOPE.test(question)) return null;
  return "Я помогаю только с вашими замерами, клиентами этих замеров, шагами работы и выбором плёнки. Финансы компании, цены, чужие проекты и настройки я не показываю.";
}

export function buildMeasurerAgentScope(payload: unknown, legacyUserIds: readonly string[]): MeasurerAgentScope {
  const root = isObject(payload) ? payload : {};
  const ids = new Set(legacyUserIds.map(String).filter(Boolean));
  const users = Array.isArray(root.users) ? root.users.filter(isObject) : [];
  for (const user of users) {
    const id = String(user.id || "");
    if (id && ids.has(id)) ids.add(id);
  }
  const orders = (Array.isArray(root.orders) ? root.orders : []).filter(isObject)
    .filter((order) => ids.has(String(order.measurerId || "")));
  const clients = new Map(
    (Array.isArray(root.clients) ? root.clients : []).filter(isObject).map((client) => [String(client.id || ""), client]),
  );
  const catalog = isObject(root.settings) && Array.isArray(root.settings.catalog) ? root.settings.catalog.filter(isObject) : [];
  return {
    measurerIds: [...ids],
    orders: orders.map((order) => {
      const client = clients.get(String(order.clientId || ""));
      const windows = isObject(order.measurements) && Array.isArray(order.measurements.rooms)
        ? order.measurements.rooms.filter(isObject).flatMap((room) => (Array.isArray(room.windows) ? room.windows.filter(isObject) : []))
        : [];
      const first = windows[0] || {};
      return {
        id: String(order.id || ""),
        number: String(order.number || ""),
        status: String(order.status || ""),
        client: String(client?.name || ""),
        phone: String(client?.phone || ""),
        address: String(order.address || client?.address || ""),
        measurementAt: String(order.measurementAt || ""),
        film: String(first.filmType || ""),
        glass: String(first.glassType || ""),
        orientation: String(first.orientation || ""),
      };
    }),
    films: catalog
      .filter((film) => !film.archived && /solar|солнц/i.test(String(film.category || "")))
      .slice(0, 40)
      .map((film) => {
        const name = [film.brand, film.model].filter(Boolean).join(" ");
        const named = name.match(/(\d+(?:\.\d+)?)\s*%/) || name.match(/(?:select|sp|mp|ss)\s*-?\s*0?(\d{1,2})(?:\s|$)/i);
        const vlt = film.vlt == null || film.vlt === "" ? (named ? Number(named[1]) : null) : Number(film.vlt);
        return { name, vlt: Number.isFinite(vlt) ? vlt : null };
      }),
  };
}

export function measurerAgentSystemPrompt(scope: MeasurerAgentScope) {
  return [
    "Ты агент замерщика Rolan PRO. Отвечай по-русски, коротко и вежливо.",
    "Можно говорить только о замерах и клиентах, назначенных этому замерщику, о шагах замера, выборе плёнки и рабочих советах.",
    "Нельзя раскрывать финансы компании, выручку, зарплаты, цены, маржу, чужих клиентов, чужие проекты, лиды, настройки и секреты.",
    "Если вопрос вне этой границы, вежливо откажи и предложи спросить про свой замер.",
    "Шаги замера: принять, выехать, быть на объекте, внести размеры и стекло, фото, сдать замер.",
    "Для солнцезащитной плёнки: тёмную плёнку не советуй на стеклопакет, Low-E или тонировку, особенно на юг и запад. Светлая плёнка безопаснее.",
    `Назначенные замеры: ${JSON.stringify(scope.orders)}`,
    `Плёнки каталога без цен: ${JSON.stringify(scope.films)}`,
  ].join("\n");
}

export async function loadMeasurerAgentScope(legacyUserIds: readonly string[]) {
  const workspace = await readWorkspaceShared();
  return buildMeasurerAgentScope(workspace?.payload ?? {}, legacyUserIds);
}

export function measurerContextHasCompanyLeak(text: string) {
  return /revenue|paid|payroll|salary|margin|retailPerSqft|costPerSqft|lead/i.test(text);
}

/** Used when the model is not configured: answer only from assigned measurements. */
export function measurerAgentScopedAnswer(question: string, scope: MeasurerAgentScope) {
  const refusal = measurerAgentRefusal(question);
  if (refusal) return refusal;
  if (/плёнк|пленк|film|low-e|стекл/i.test(question)) {
    const careful = /low-e|стеклопакет|юг|запад|south|west/i.test(question);
    const films = scope.films
      .filter((film) => !careful || (film.vlt != null && film.vlt >= 50))
      .slice(0, 6)
      .map((film) => film.vlt == null ? film.name : `${film.name} (${film.vlt}%)`)
      .join(", ");
    return `По вашим замерам смотрите стекло и сторону фасада. На стеклопакет, Low-E или тонировку, особенно на юг и запад, тёмную плёнку не ставьте. Подходящие плёнки каталога без цен: ${films || "светлых плёнок в каталоге нет"}.`;
  }
  if (/шаг|как|замер/i.test(question) && !/какие|список|сегодня|мои/i.test(question)) {
    return "Шаги замера: принять выезд, отметить «Выехал», на объекте нажать «На объекте», внести размеры и стекло, сделать фото и сдать замер.";
  }
  if (!scope.orders.length) return "Сейчас у вас нет назначенных замеров.";
  const lines = scope.orders.map((order) => {
    const when = order.measurementAt ? new Date(order.measurementAt) : null;
    const stamp = when && !Number.isNaN(when.getTime())
      ? when.toLocaleString("ru-RU", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
      : "время не указано";
    return `${order.number}: ${order.client || "клиент"}, ${order.address || "адрес не указан"}, ${stamp}.`;
  });
  return `Ваши назначенные замеры:\n${lines.join("\n")}`;
}
