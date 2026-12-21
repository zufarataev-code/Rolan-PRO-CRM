"use client";

import Link from "next/link";
import { ClipboardList, Inbox, Mail, MessageCircle, Paperclip, RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { GmailMailbox } from "@/components/gmail-mailbox";
import { CHANNEL_LABELS, conversations, gmailFeed, mergeFeed, twilioFeed,
  type Filter, type FeedMessage, type GmailRow, type TwilioRow } from "./feed";
import styles from "./workspace.module.css";

type Source = { state: "loading" | "ready" | "error" | "disconnected"; messages: FeedMessage[] };
const initialSource: Source = { state: "loading", messages: [] };
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Все" }, { value: "gmail", label: "Почта" },
  { value: "sms", label: "SMS" }, { value: "whatsapp", label: "WhatsApp" },
];
const dateFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "America/Los_Angeles", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
function date(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateFormat.format(time) : "Дата неизвестна";
}
async function readApi<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", signal });
  if (!response.ok) throw new Error("Не удалось загрузить сообщения");
  const json = await response.json() as { data?: T };
  if (!json.data) throw new Error("Сервер не вернул данные");
  return json.data;
}
async function messages<T>(url: string, signal: AbortSignal): Promise<T[]> {
  const data = await readApi<{ messages?: T[] }>(url, signal);
  if (!Array.isArray(data.messages)) throw new Error("Сервер не вернул список");
  return data.messages;
}
async function readGmail(signal: AbortSignal): Promise<Source> {
  const status = await readApi<{ connected: boolean }>("/api/v1/integrations/gmail/status", signal);
  if (status.connected !== true) return { state: "disconnected", messages: [] };
  return { state: "ready", messages: gmailFeed(await messages<GmailRow>("/api/v1/integrations/gmail/messages", signal)) };
}
function ChannelBadge({ channel }: { channel: FeedMessage["channel"] }) {
  return <span className={styles.channel} data-channel={channel}>{CHANNEL_LABELS[channel]}</span>;
}
function messageStatus(message: FeedMessage) {
  if (message.channel === "gmail") return message.direction === "inbound" ? (message.unread ? "Непрочитано" : "Входящее") : "Отправлено";
  if (message.direction === "inbound") return "Входящее";
  const status: Record<string, string> = {
    delivered: "Доставлено", sent: "Отправлено", queued: "В очереди",
    failed: "Не отправлено", undelivered: "Не доставлено", canceled: "Отменено",
    accepted: "Принято провайдером", sending: "Отправляется", read: "Прочитано",
  };
  return message.status ? status[message.status] || message.status : "Исходящее";
}

function UnifiedFeed() {
  const [gmail, setGmail] = useState<Source>(initialSource);
  const [chat, setChat] = useState<Source>(initialSource);
  const [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setGmail(current => ({ ...current, state: "loading" }));
    setChat(current => ({ ...current, state: "loading" }));
    // Independent reads: one provider going down does not erase the other.
    void readGmail(controller.signal)
      .then(result => { if (!controller.signal.aborted) setGmail(result); })
      .catch(() => { if (!controller.signal.aborted) setGmail(current => ({ ...current, state: "error" })); });
    void messages<TwilioRow>("/api/v1/integrations/twilio/messages", controller.signal)
      .then(rows => twilioFeed(rows))
      .then(result => { if (!controller.signal.aborted) setChat({ state: "ready", messages: result }); })
      .catch(() => { if (!controller.signal.aborted) setChat(current => ({ ...current, state: "error" })); });
    return () => controller.abort();
  }, [refresh]);

  const feed = useMemo(() => mergeFeed(gmail.messages, chat.messages), [gmail.messages, chat.messages]);
  const groups = useMemo(() => conversations(feed, filter, query), [feed, filter, query]);
  const current = groups.find(group => group.id === selected) || null;
  const loading = gmail.state === "loading" || chat.state === "loading";
  const selectedOrderIds = current ? [...new Set(current.messages.flatMap(message => message.orderId ? [message.orderId] : []))] : [];
  return (
    <section className={styles.feed} aria-label="Общий список переписок">
      <div className={styles.controls}>
        <label className={styles.search}><Search size={18} aria-hidden="true" />
          <input type="search" placeholder="Клиент, номер, тема, текст…" aria-label="Поиск в переписках"
            value={query} maxLength={200} onChange={event => { setQuery(event.target.value); setSelected(null); }} />
        </label>
        <div className={styles.filters} aria-label="Каналы">
          {FILTERS.map(item => <button type="button" key={item.value} aria-pressed={filter === item.value}
            onClick={() => { setFilter(item.value); setSelected(null); }}>{item.label}</button>)}
        </div>
        <button type="button" className={styles.refresh} onClick={() => setRefresh(count => count + 1)} disabled={loading}>
          <RefreshCw size={17} aria-hidden="true" /> <span>{loading ? "Загрузка…" : "Обновить"}</span>
        </button>
      </div>
      <div className={styles.sourceLine} role="status">
        <span>Gmail: {gmail.state === "loading" ? "загрузка" : gmail.state === "error" ? "ошибка загрузки" : gmail.state === "disconnected" ? "не подключён" : gmail.messages.length + " писем"}</span>
        <span>SMS / WhatsApp: {chat.state === "loading" ? "загрузка" : chat.state === "error" ? "ошибка загрузки" : chat.messages.length + " сообщений"}</span>
        <span>По текущему архиву CRM, не весь исторический архив</span>
      </div>
      <div className={styles.columns} data-detail={current ? "open" : "closed"}>
        <div className={styles.list} aria-label="Переписки" aria-busy={loading}>
          {groups.length ? groups.map(group => {
            const item = group.latest;
            return <button type="button" key={group.id} className={styles.conversation}
              aria-current={group.id === selected ? "true" : undefined} onClick={() => setSelected(group.id)}>
              <span className={styles.contactIcon}>{item.channel === "gmail" ? <Mail size={19}/> : <MessageCircle size={19}/>}</span>
              <span className={styles.conversationText}>
                <span className={styles.contact}><strong>{item.contact}</strong><span>{date(item.at)}</span></span>
                <span className={styles.preview}>{item.subject || item.snippet || "Сообщение"}{item.subject && item.snippet ? " · " + item.snippet : ""}</span>
                <span className={styles.meta}><ChannelBadge channel={item.channel}/><span>{group.messages.length} сообщ.</span>
                  {group.unread > 0 ? <b className={styles.unread}>{group.unread} непроч.</b> : null}</span>
              </span>
            </button>;
          }) : <div className={styles.empty}><Inbox size={30}/><strong>{loading ? "Загружаем сообщения…" : "Переписки не найдены"}</strong>
            {!loading ? <span>{gmail.state === "error" || chat.state === "error" ? "Проверьте соединение и обновите список." : "Измените фильтр или запрос."}</span> : null}</div>}
        </div>
        <div className={styles.reader} aria-label="Содержание переписки">
          {current ? <>
            <div className={styles.readerTop}>
              <button type="button" className={styles.back} onClick={() => setSelected(null)}>← Назад</button>
              <div className={styles.readerName}><ChannelBadge channel={current.latest.channel}/><strong>{current.latest.contact}</strong>
                <span>{current.latest.address}</span></div>
              <Link className={styles.action} href={current.latest.channel === "gmail" ? "/crm/mail?view=mail&message=" + encodeURIComponent(current.latest.id.slice("gmail:".length)) : "/crm/section/inbox"}>
                {current.latest.channel === "gmail" ? "Открыть письмо" : "Перейти в сообщения"}</Link>
            </div>
            {selectedOrderIds.length ? <div className={styles.orders}><ClipboardList size={17}/><span>Связанные проекты:</span>
              {selectedOrderIds.map(id => <Link key={id} href={"/crm/projects/" + encodeURIComponent(id)}>{id}</Link>)}</div> : null}
            <div className={styles.history}>
              {[...current.messages].reverse().map(message => <article key={message.id} className={styles.bubble} data-direction={message.direction}>
                <div className={styles.bubbleMeta}><span>{messageStatus(message)}</span><time dateTime={message.at}>{date(message.at)}</time></div>
                {message.subject ? <strong>{message.subject}</strong> : null}
                <p>{message.body || message.snippet || (message.attachments.length ? "" : "Без текста")}</p>
                {message.attachments.length ? <div className={styles.attachments}>{message.attachments.map((file, i) => (
                  <a key={file.href + i} href={file.href}><Paperclip size={15}/>{file.name}</a>
                ))}</div> : null}
              </article>)}
            </div>
          </> : <div className={styles.empty}><MessageCircle size={34}/><strong>Выберите переписку</strong>
            <span>Письма и сообщения в хронологическом порядке.</span></div>}
        </div>
      </div>
    </section>
  );
}

export function CommunicationsWorkspace({ employee, view, canConnect, homeHref, settingsHref, hasAgenticMail, agenticPanel }: {
  employee?: { id: string; name: string }; view: "all" | "mail" | "agentic"; hasAgenticMail?: boolean; agenticPanel?: ReactNode; canConnect: boolean; homeHref: string; settingsHref: string;
}) {
  return <section className={styles.workspace} aria-label="Коммуникации">
    <h1 className="rp-screen-title">Коммуникации</h1>
    <nav className={styles.tabs} aria-label="Разделы коммуникаций">
      <Link href="/crm/mail" aria-current={view === "all" ? "page" : undefined}><Inbox size={18}/>Все переписки</Link>
      <Link href="/crm/mail?view=mail" aria-current={view === "mail" ? "page" : undefined}><Mail size={18}/>Рабочая почта</Link>
      {hasAgenticMail && <Link href="/crm/mail?view=agentic" aria-current={view === "agentic" ? "page" : undefined}><Mail size={18}/>Новая почта</Link>}
      <Link href="/crm/section/inbox"><MessageCircle size={18}/>SMS / WhatsApp</Link>
    </nav>
    {view === "agentic" ? agenticPanel : view === "mail" ? <div className={styles.mailPanel}>
      <GmailMailbox employee={employee} canConnect={canConnect} homeHref={homeHref} settingsHref={settingsHref} embedded />
    </div> : <UnifiedFeed/>}
  </section>;
}
