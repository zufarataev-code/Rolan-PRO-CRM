"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AudioLinesIcon, BotIcon, CloudIcon, CreditCardIcon, ExternalLinkIcon, FileTextIcon, GithubIcon, GlobeIcon, KeyRoundIcon, MailIcon, MegaphoneIcon,
  MessageCircleIcon, MessageSquareTextIcon, MicIcon, PhoneIcon, SearchIcon, SendIcon, ServerIcon, SparklesIcon, TruckIcon, XIcon, type LucideIcon,
} from "lucide-react";

import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import { EXTERNAL_SERVICES, SERVICE_GROUPS, readKeyFields, type AssistantView, type ControlCenterView, type ExternalService, type LogView, type ServiceId, type ServiceView } from "./services";

const API = "/api/v1/control-center";
const ICONS: Record<ServiceId, LucideIcon> = {
  twilio: MessageSquareTextIcon, whatsapp: MessageCircleIcon, zadarma: PhoneIcon, gmail: MailIcon, meta: MegaphoneIcon, google_ads: SearchIcon, marketing_email: SendIcon,
  cloudflare: CloudIcon, digitalocean: ServerIcon, github: GithubIcon, stripe: CreditCardIcon, openai: AudioLinesIcon, anthropic: SparklesIcon,
  netlify: FileTextIcon, webnames: GlobeIcon, plaud: MicIcon, ups: TruckIcon,
};
const NO_ANSWER = "Сервер не ответил. Проверьте связь и попробуйте ещё раз.";
const DAY = 86_400_000;

async function send<T>(path: string, method: string, body?: unknown): Promise<{ data: T } | { error: string }> {
  try {
    const response = await fetch(path, {
      method, credentials: "same-origin", cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await response.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
    if (!response.ok || !json?.data) return { error: json?.errors?.[0]?.message || "Не удалось сохранить. Попробуйте ещё раз." };
    return { data: json.data };
  } catch {
    return { error: NO_ANSWER };
  }
}

const dayText = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const timeText = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

type Tone = "ok" | "warn" | "bad" | "plain";
function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`cc-chip is-${tone}`}>{children}</span>;
}

function status(view: ServiceView): { tone: Tone; text: string } {
  if (view.state === "login") return { tone: "plain", text: "Только вход" };
  if (view.state === "none") return view.canEnter ? { tone: "warn", text: "Нужен ключ" } : { tone: "warn", text: "Не подключён" };
  if (view.ok === false) return { tone: "bad", text: "Не работает" };
  const left = view.expires_at ? Date.parse(view.expires_at) - Date.now() : null;
  if (left !== null && left <= 0) return { tone: "bad", text: "Срок ключа вышел" };
  if (left !== null && left < 14 * DAY) return { tone: "warn", text: "Скоро заменить" };
  return view.ok === null ? { tone: "warn", text: "Не проверен" } : { tone: "ok", text: "Подключён" };
}

function detail(service: ExternalService, view: ServiceView) {
  if (view.state === "none" && view.canEnter && view.detail === "Ключа нет") return service.purpose;
  return [view.detail, view.hint ? `…${view.hint}` : "", view.expires_at ? `до ${dayText(view.expires_at)}` : ""].filter(Boolean).join(" · ");
}

function Dialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);
  return createPortal(
    <div className="cc-backdrop">
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="cc-dialog">
        <header>
          <div>
            <small>Центр управления</small>
            <h2>{title}</h2>
          </div>
          <button type="button" className="cc-close" aria-label="Закрыть" onClick={onClose}><XIcon aria-hidden /></button>
        </header>
        {children}
        {footer}
      </div>
    </div>,
    // Inside the CRM shell, so the window keeps the colours of the theme.
    document.querySelector(".rp-crm") ?? document.body,
  );
}

function ServiceDialog({ service, view, onClose, onChange }: { service: ExternalService; view: ServiceView; onClose: () => void; onChange: (data: ControlCenterView) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const stands = view.state === "crm";

  const run = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setError("");
    const answer = method === "PUT" ? await send<ControlCenterView>(API, "PUT", { service: service.id, fields: values }) : await send<ControlCenterView>(`${API}?service=${service.id}`, "DELETE");
    setBusy(false);
    if ("error" in answer) return setError(answer.error);
    onChange(answer.data);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const read = readKeyFields(service, values);
    if ("error" in read) return setError(read.error);
    void run("PUT");
  };

  if (!view.canEnter) {
    return (
      <Dialog title={service.name} onClose={onClose}>
        <div className="cc-body">
          <p><b>{view.detail}{view.hint ? ` · …${view.hint}` : ""}</b></p>
          <p>{view.state === "server" ? "CRM уже работает с этим сервисом. Вводить ничего не нужно." : service.note}</p>
          <a className="cc-btn" href={service.link} target="_blank" rel="noreferrer">Открыть {service.name}<ExternalLinkIcon aria-hidden /></a>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={stands ? `Ключ: ${service.name}` : `Подключить ${service.name}`} onClose={onClose}>
      <form className="cc-form" onSubmit={submit} autoComplete="off" noValidate>
        <div className="cc-body">
          {stands ? (
            <div className="cc-now">
              <p><b>{[view.detail, view.hint ? `…${view.hint}` : ""].filter(Boolean).join(" · ")}</b></p>
              {view.saved_at ? <p>Поставлен {dayText(view.saved_at)}{view.expires_at ? `, действует до ${dayText(view.expires_at)}` : ""}</p> : null}
              {removing ? (
                <div className="cc-actions">
                  <button type="button" className="cc-btn is-danger" disabled={busy} onClick={() => void run("DELETE")}>Да, убрать ключ</button>
                  <button type="button" className="cc-btn" disabled={busy} onClick={() => setRemoving(false)}>Оставить</button>
                </div>
              ) : <button type="button" className="cc-btn" onClick={() => setRemoving(true)}>Убрать ключ</button>}
              {removing && service.id === "stripe" ? <p>Без этого ключа клиент не сможет оплатить КП картой.</p> : null}
            </div>
          ) : null}
          <section>
            <h3>Какие права дать ключу</h3>
            <ul>{service.rights.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
          <section>
            <h3>Где взять ключ</h3>
            <ol>{service.steps.map((item) => <li key={item}>{item}</li>)}</ol>
            <a className="cc-btn" href={service.keyPage ?? service.link} target="_blank" rel="noreferrer">Открыть страницу ключа<ExternalLinkIcon aria-hidden /></a>
          </section>
          <section>
            <h3>{stands ? "Заменить ключ" : "Вставьте ключ"}</h3>
            {service.fields.map((field) => {
              const props = {
                value: values[field.name] ?? "", placeholder: field.placeholder, disabled: busy, autoComplete: "off", autoCapitalize: "none", autoCorrect: "off", spellCheck: false,
                "data-1p-ignore": true, "data-lpignore": "true",
                onChange: (event: { target: { value: string } }) => setValues((current) => ({ ...current, [field.name]: event.target.value })),
              };
              return (
                <label key={field.name}>
                  <span>{field.label}</span>
                  {field.multiline ? <textarea rows={5} {...props} /> : <input type="text" className={field.open ? undefined : "is-secret"} {...props} />}
                </label>
              );
            })}
            <p>Ключ хранится зашифрованным. После сохранения видны только последние 4 знака, ассистенты его не видят.</p>
            {service.note ? <p>{service.note}</p> : null}
          </section>
        </div>
        <footer>
          {error ? <p className="cc-error" role="alert">{error}</p> : null}
          <button type="submit" className="cc-btn is-main" disabled={busy}>{busy ? "Проверяю ключ…" : "Проверить и сохранить"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

const CONNECTOR_PLACE: Record<string, string> = {
  claude: "Claude → Настройки → Коннекторы → «Добавить свой коннектор»",
  chatgpt: "ChatGPT → Настройки → Приложения и коннекторы → «Создать»",
};
const KEYS = "/api/v1/settings/integration-keys";

function AssistantDialog({ assistant, onClose, onReload }: { assistant: AssistantView; onClose: () => void; onReload: () => void }) {
  const [now, setNow] = useState(assistant);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [address, setAddress] = useState("");
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState<"" | "new" | "off">("");
  const login = assistant.kind === "login";

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setError("");
    const message = await work();
    setBusy(false);
    if (message) return setError(message);
    setAsking("");
    onReload();
  };
  const create = () => run(async () => {
    const answer = await send<{ key?: string }>(KEYS, "POST", { integration: now.id, allow_writes: now.writes });
    if ("error" in answer) return answer.error;
    if (!answer.data.key) return "Сервер не выдал адрес. Попробуйте ещё раз.";
    setAddress(`${window.location.origin}/api/mcp/${answer.data.key}`);
    setNow((current) => ({ ...current, active: true, last_used_at: null }));
    return "";
  });
  const writes = (allow: boolean) => run(async () => {
    const answer = await send<unknown>(KEYS, "PATCH", { integration: now.id, allow_writes: allow });
    if ("error" in answer) return answer.error;
    setNow((current) => ({ ...current, writes: allow }));
    return "";
  });
  const off = () => run(async () => {
    const answer = await send<unknown>(login ? `/api/v1/settings/ai-assistant?client_id=${encodeURIComponent(now.id)}` : `${KEYS}?integration=${now.id}`, "DELETE");
    if ("error" in answer) return answer.error;
    onClose();
    return "";
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setError("Браузер не дал скопировать. Выделите адрес и скопируйте сами.");
    }
  };

  return (
    <Dialog title={now.active ? `Доступ: ${now.name}` : `Подключить ${now.name}`} onClose={onClose}>
      <div className="cc-body">
        {address ? (
          <section>
            <h3>Адрес для {now.name}</h3>
            <p>Он показан один раз. Это и есть ключ: не отправляйте его в чат. Вставьте его здесь: {CONNECTOR_PLACE[now.id]}.</p>
            <label><span>Адрес</span><textarea rows={3} readOnly value={address} onFocus={(event) => event.target.select()} /></label>
            <button type="button" className="cc-btn is-main" onClick={() => void copy()}>{copied ? "Скопировано" : "Скопировать адрес"}</button>
          </section>
        ) : (
          <>
            <p><b>{assistantLine(now)}</b></p>
            <p>{now.name} видит данные CRM. Удалять, платить, писать клиентам и менять цены или зарплаты он не может. Ключи сервисов он не видит.</p>
            {!login && now.active ? (
              <label className="cc-check"><input type="checkbox" checked={now.writes} disabled={busy} onChange={(event) => void writes(event.target.checked)} /><span>Разрешить менять данные CRM</span></label>
            ) : null}
            {!login && !now.active ? <button type="button" className="cc-btn is-main" disabled={busy} onClick={() => void create()}>Создать адрес</button> : null}
            {now.active && !asking ? (
              <div className="cc-actions">
                {login ? null : <button type="button" className="cc-btn" disabled={busy} onClick={() => setAsking("new")}>Новый адрес</button>}
                <button type="button" className="cc-btn" disabled={busy} onClick={() => setAsking("off")}>Отключить</button>
              </div>
            ) : null}
            {asking ? (
              <div className="cc-now">
                <p>{asking === "new" ? `Старый адрес сразу перестанет работать. ${now.name} нужно будет подключить заново.` : `${now.name} сразу потеряет доступ к CRM.`}</p>
                <div className="cc-actions">
                  <button type="button" className={`cc-btn ${asking === "off" ? "is-danger" : "is-main"}`} disabled={busy} onClick={() => void (asking === "new" ? create() : off())}>{asking === "new" ? "Да, новый адрес" : "Да, отключить"}</button>
                  <button type="button" className="cc-btn" disabled={busy} onClick={() => setAsking("")}>Оставить</button>
                </div>
              </div>
            ) : null}
          </>
        )}
        {error ? <p className="cc-error" role="alert">{error}</p> : null}
      </div>
    </Dialog>
  );
}

function assistantLine(row: AssistantView) {
  if (!row.active) return "Адреса доступа нет";
  return [row.kind === "login" ? "По входу" : "По адресу", row.writes ? "может менять данные CRM" : "только смотрит", row.last_used_at ? `был ${timeText(row.last_used_at)}` : "ещё не заходил"].join(" · ");
}

const LOG_STATUS: Record<LogView["status"], { tone: Tone; text: string }> = { done: { tone: "ok", text: "Сделано" }, failed: { tone: "bad", text: "Не вышло" }, waiting: { tone: "warn", text: "Не закончено" } };

function Row({ icon: Icon, name, chip, children, action }: { icon: LucideIcon; name: string; chip: { tone: Tone; text: string }; children: ReactNode; action: ReactNode }) {
  return (
    <li>
      <span className="cc-icon"><Icon aria-hidden /></span>
      <div className="cc-text">
        <h3>{name}</h3>
        <Chip tone={chip.tone}>{chip.text}</Chip>
        <p>{children}</p>
      </div>
      {action}
    </li>
  );
}

/** «Центр управления»: only the outside services, their keys and the two assistants. Owner only. */
export function ControlCenterScreen() {
  const loaded = useCrmData<ControlCenterView>(API);
  const [fresh, setFresh] = useState<ControlCenterView | null>(null);
  const [service, setService] = useState<ServiceId | null>(null);
  const [assistant, setAssistant] = useState<AssistantView | null>(null);
  useEffect(() => setFresh(null), [loaded.data]);
  const data = fresh ?? loaded.data;

  const reload = async () => {
    const answer = await send<ControlCenterView>(API, "GET");
    if ("data" in answer) setFresh(answer.data);
  };
  const view = (id: ServiceId) => data?.services.find((item) => item.id === id);
  const missing = EXTERNAL_SERVICES.filter((item) => view(item.id)?.state === "none" && view(item.id)?.canEnter);
  const opened = service ? EXTERNAL_SERVICES.find((item) => item.id === service) : null;
  const openedView = service ? view(service) : null;

  return (
    <div className="rp-cc">
      <PageHeader title="Центр управления" loading={loaded.loading} onReload={() => void loaded.reload()} />
      <LoadError message={loaded.error} />
      {!data ? (loaded.loading ? <LoadingBlock /> : null) : (
        <>
          <p className="cc-lead">
            <b>{missing.length ? `Нужен ключ: ${missing.map((item) => item.name).join(", ")}.` : "Все ключи на месте."}</b>
            <span>Ассистенты работают через CRM и ключей не видят. Изменение, трата или сообщение клиенту: только по вашему отдельному слову.</span>
          </p>
          <div className="cc-grid">
            {SERVICE_GROUPS.map((group) => (
              <section key={group.id} className="cc-card">
                <h2>{group.title}</h2>
                <ul>
                  {EXTERNAL_SERVICES.filter((item) => item.group === group.id).map((item) => {
                    const row = view(item.id);
                    if (!row) return null;
                    const link = !item.fields.length;
                    const main = row.state === "none" && row.canEnter;
                    return (
                      <Row
                        key={item.id} icon={ICONS[item.id]} name={item.name} chip={status(row)}
                        action={link
                          ? <a className="cc-btn" href={item.link} target={item.link.startsWith("/") ? undefined : "_blank"} rel="noreferrer" aria-label={`Открыть ${item.name}`}>Открыть</a>
                          : <button type="button" className={`cc-btn ${main ? "is-main" : ""}`} aria-label={`${main ? "Подключить" : "Ключ"}: ${item.name}`} onClick={() => setService(item.id)}>{main ? "Подключить" : "Ключ"}</button>}
                      >
                        {detail(item, row)}
                      </Row>
                    );
                  })}
                </ul>
              </section>
            ))}
            <section className="cc-card">
              <h2>Доступ ассистентов</h2>
              <ul>
                {data.assistants.map((row) => (
                  <Row
                    key={row.id} icon={row.kind === "login" ? BotIcon : KeyRoundIcon} name={row.name} chip={row.active ? { tone: "ok", text: "Подключён" } : { tone: "plain", text: "Нет доступа" }}
                    action={<button type="button" className={`cc-btn ${row.active ? "" : "is-main"}`} aria-label={`${row.active ? "Доступ" : "Подключить"}: ${row.name}`} onClick={() => setAssistant(row)}>{row.active ? "Доступ" : "Подключить"}</button>}
                  >
                    {assistantLine(row)}
                  </Row>
                ))}
              </ul>
            </section>
          </div>
          <section className="cc-card cc-log">
            <h2>Журнал действий</h2>
            {data.log.length ? (
              <ul>
                {data.log.map((row) => (
                  <li key={row.id}>
                    <time dateTime={row.at}>{timeText(row.at)}</time>
                    <span><b>{row.who}</b> {row.what}</span>
                    <Chip tone={LOG_STATUS[row.status].tone}>{LOG_STATUS[row.status].text}</Chip>
                  </li>
                ))}
              </ul>
            ) : <p>Действий ещё не было.</p>}
          </section>
        </>
      )}
      {opened && openedView ? <ServiceDialog key={opened.id} service={opened} view={openedView} onClose={() => setService(null)} onChange={setFresh} /> : null}
      {assistant ? <AssistantDialog key={assistant.id} assistant={assistant} onClose={() => setAssistant(null)} onReload={() => void reload()} /> : null}
    </div>
  );
}
