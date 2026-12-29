"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Maximize2, Minimize2, Timer, Archive,
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Inbox,
  Mails,
  Mail,
  Menu,
  Paperclip,
  Pencil,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  Star,
  Tag,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cleanGmailLabelName, type GmailUserLabel } from "@/features/gmail/labels";

import { classify, palette, reminders, review, type Kind } from "./mail-response";
import ui from "./mail-response.module.css";
import styles from "./gmail-mailbox.module.css";

type GmailStatus = {
  connected: boolean;
  email_address: string | null;
  last_synced_at: string | null;
  sync_error: string | null;
};

type GmailAttachment = { name?: string; mime_type?: string; attachment_id?: string | null };

type GmailMessage = {
  id: string;
  thread_id: string;
  direction: "inbound" | "outbound";
  sender_email: string | null;
  sender_name: string | null;
  recipient_emails: string[];
  subject: string;
  snippet: string;
  body: string;
  is_unread: boolean;
  label_ids: string[];
  sent_at: string;
  legacy_order_id: string | null;
  attachments: GmailAttachment[] | null;
  /** Mailflare: which mailbox the letter belongs to (info@ or a manager's own). Null with Gmail. */
  mailbox?: string | null;
};

/** A mailbox this user sees: the owner gets all, a manager the shared info@ plus their own. */
type Mailbox = { address: string; label: string; shared: boolean; own: boolean; unread: number };

type ComposeState = { to: string; subject: string; body: string; threadId?: string; orderId?: string | null; from?: string };
type MailFolder = "inbox" | "starred" | "snoozed" | "sent" | "drafts" | "all";
type GmailMutation = { action: "read" } | { action: "star"; starred: boolean } | { action: "label"; label_id: string; add: boolean };
type MutationResult = { message_id: string; label_ids: string[]; is_unread: boolean };
type InboxCategory = "primary" | "clients" | "updates" | "unread";

async function gmailApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1/integrations/gmail${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const payload = await response.json().catch(() => null) as null | { data?: T; errors?: Array<{ message?: string }> };
  if (!response.ok) throw new Error(payload?.errors?.[0]?.message || `Gmail API ${response.status}`);
  return payload?.data as T;
}

function displayContact(message: GmailMessage) {
  if (message.direction === "inbound") return message.sender_name || message.sender_email || "Клиент";
  return message.recipient_emails.join(", ") || "Получатель";
}

function displayAddress(message: GmailMessage) {
  if (message.direction === "inbound") return message.sender_email || message.sender_name || "Клиент";
  return message.recipient_emails.join(", ") || "Получатель";
}

function displayDate(value: string, compact = false) {
  const date = new Date(value);
  const sameDay = date.toDateString() === new Date().toDateString();
  if (compact && sameDay) return new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(date);
  return new Intl.DateTimeFormat("ru-RU", compact
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" },
  ).format(date);
}

function isClientMessage(message: GmailMessage) {
  if (message.legacy_order_id) return true;
  const address = `${message.sender_email || ""} ${message.sender_name || ""}`.toLowerCase();
  return message.direction === "inbound" && !/(no.?reply|notification|notice|support|google|zadarma|newsletter|marketing)/i.test(address);
}

function isUpdateMessage(message: GmailMessage) {
  return /(call|звон|record|запис|delivery|payment|оплат|order|заказ|appointment|встреч|schedule)/i.test(`${message.subject} ${message.snippet}`);
}

export function GmailMailbox({ employee, canConnect, homeHref, settingsHref, embedded = false }: { employee?: { id: string; name: string }; canConnect: boolean; homeHref: string; settingsHref: string; embedded?: boolean }) {
  const MailRoot = embedded ? "section" : "main";
  // Embedded mail inherits the CRM theme and must never mount the full-screen route shell.
  const routeClass = embedded ? "" : "rp-glass-route";
  const embeddedStyle = embedded ? { position: "relative" as const, inset: "auto", zIndex: "auto" } : undefined;
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const [messages, setMessages] = useState<GmailMessage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [labels, setLabels] = useState<GmailUserLabel[]>([]);
  const [activeLabel, setActiveLabel] = useState<GmailUserLabel | null>(null);
  const [labelName, setLabelName] = useState<string | null>(null);
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [scoped, setScoped] = useState<{ key: string; messages: GmailMessage[] } | null>(null);
  const pendingIds = useRef(new Set<string>());
  const pendingDeepLink = useRef<string | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState<MailFolder>("inbox");
  const [category, setCategory] = useState<InboxCategory>("primary");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [compose, setCompose] = useState<ComposeState | null>(null);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [defaultFrom, setDefaultFrom] = useState<string | null>(null);
  const [activeMailbox, setActiveMailbox] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadMailbox = useCallback(async (sync = false) => {
    setLoading(true);
    setError("");
    try {
      let nextStatus = await gmailApi<GmailStatus>("/status");
      if (nextStatus.connected && sync) {
        await gmailApi("/sync", { method: "POST", body: "{}" });
        nextStatus = await gmailApi<GmailStatus>("/status");
      }
      setStatus(nextStatus);
      if (nextStatus.connected) {
        const result = await gmailApi<{ messages: GmailMessage[] }>("/messages");
        setMessages(result.messages || []);
        try {
          // Empty with Gmail (one account); with Mailflare the boxes this user may read and write from.
          const boxes = await gmailApi<{ mailboxes: Mailbox[]; default_from: string | null }>("/mailboxes");
          setMailboxes(boxes.mailboxes || []);
          setDefaultFrom(boxes.default_from || null);
        } catch {
          setMailboxes([]);
          setDefaultFrom(null);
        }
        try {
          const catalog = await gmailApi<{ labels: GmailUserLabel[] }>("/labels");
          setLabels(catalog.labels || []);
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Не удалось загрузить ярлыки Gmail.");
        }
      } else {
        setMessages([]);
        setLabels([]);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить почту.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadMailbox(false); }, [loadMailbox]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const messageId = params.get("message");
    if (messageId) pendingDeepLink.current = messageId;
    if (params.get("compose") !== "1") return;
    setCompose({
      to: params.get("to") || "",
      subject: params.get("subject") || "",
      body: params.get("body") || "",
      orderId: params.get("orderId") || null,
    });
    window.history.replaceState(null, "", embedded ? "/crm/mail?view=mail" : "/mail");
  }, [embedded]);

  const normalizedQuery = query.trim();
  const statusConnected = status?.connected === true;
  const labelId = activeLabel?.id || "";
  const viewKey = JSON.stringify([labelId, normalizedQuery]);
  const isScoped = Boolean(labelId || normalizedQuery);
  const scopeLoading = isScoped && scoped?.key !== viewKey;
  const viewMessages = isScoped ? (scoped?.key === viewKey ? scoped.messages : []) : messages;
  useEffect(() => {
    if (!statusConnected || !isScoped || loading) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (labelId) params.set("label_id", labelId);
    if (normalizedQuery) params.set("q", normalizedQuery);
    const timer = window.setTimeout(() => {
      void gmailApi<{ messages: GmailMessage[] }>(`/messages?${params}`, { signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) setScoped({ key: viewKey, messages: result.messages || [] }); })
        .catch((caught) => {
          if (controller.signal.aborted) return;
          setScoped({ key: viewKey, messages: [] });
          setError(caught instanceof Error ? caught.message : "Не удалось загрузить письма.");
        });
    }, normalizedQuery ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [isScoped, labelId, loading, normalizedQuery, statusConnected, viewKey]);

  const inboxCount = messages.filter((message) => message.label_ids.includes("INBOX")).length;
  const unreadCount = messages.filter((message) => message.label_ids.includes("INBOX") && message.is_unread).length;
  const clientCount = messages.filter(message => message.label_ids.includes("INBOX") && isClientMessage(message)).length;
  const updateCount = messages.filter(message => message.label_ids.includes("INBOX") && isUpdateMessage(message)).length;

  const searchingAll = Boolean(normalizedQuery) && !activeLabel && folder === "inbox" && category === "primary";
  const manyMailboxes = mailboxes.length > 1;
  const filtered = useMemo(() => viewMessages.filter((message) => {
    const ids = message.label_ids;
    if (activeMailbox && message.mailbox !== activeMailbox) return false;
    if (activeLabel) return ids.includes(activeLabel.id);
    if (searchingAll) return !ids.includes("SPAM") && !ids.includes("TRASH");
    if (folder === "inbox" && !ids.includes("INBOX")) return false;
    if (folder === "sent" && !ids.includes("SENT")) return false;
    if (folder === "starred" && !ids.includes("STARRED")) return false;
    if (folder === "snoozed" && !ids.includes("SNOOZED")) return false;
    if (folder === "drafts" && !ids.includes("DRAFT")) return false;
    if (folder === "all" && (ids.includes("SPAM") || ids.includes("TRASH"))) return false;
    if (folder === "inbox" && category === "clients" && !isClientMessage(message)) return false;
    if (folder === "inbox" && category === "updates" && !isUpdateMessage(message)) return false;
    if (folder === "inbox" && category === "unread" && !message.is_unread) return false;
    return true;
  }), [activeLabel, activeMailbox, category, folder, searchingAll, viewMessages]);

  const surface = useRef<HTMLElement | null>(null);
  const editor = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const [wide,setWide] = useState(false);
  const [large,setLarge] = useState(false);
  const [now,setNow] = useState(0);
  const [limits,setLimits] = useState([15,30,60,120]);
  const [colors,setColors] = useState(palette);
  const [days,setDays] = useState("");
  const [signature,setSignature] = useState("");
  const [notice,setNotice] = useState("");
  useEffect(()=>{
    // Escape transformed and clipped CRM containers without remounting the draft.
    const el = large ? editor.current : wide ? surface.current : null;
    if (!el || typeof el.showPopover !== "function") return;
    const focus = document.activeElement;
    el.setAttribute("popover","manual");
    el.showPopover();
    if (focus instanceof HTMLElement && el.contains(focus)) focus.focus();
    return ()=>{
      if (el.matches(":popover-open")) el.hidePopover();
      el.removeAttribute("popover");
    };
  },[wide,large]);
  const prefKey = "rp-mail-v1:" + employee?.id;
  useEffect(()=>{
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick,30000);
    return ()=>window.clearInterval(timer);
  },[]);
  useEffect(()=>{
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || panel.current?.open || labelName !== null) return;
      if (large) setLarge(false);
      else setWide(false);
    };
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[large,labelName]);
  useEffect(()=>{
    if (!compose) setLarge(false);
  },[compose]);
  useEffect(()=>{
    setSignature(employee?.name ? employee.name + "\nROLAN PRO\nrolan-pro.com" : "");
    if (!employee) return;
    try {
      const pref = JSON.parse(localStorage.getItem(prefKey) || "{}");
      if (typeof pref.signature==="string") setSignature(pref.signature);
      if (typeof pref.days==="string") setDays(pref.days);
      if (Array.isArray(pref.limits) && pref.limits.length===4 && pref.limits.every(Number.isSafeInteger)) setLimits(pref.limits);
      if (pref.colors && Object.keys(palette).every(k=>/^#[0-9a-f]{6}$/i.test(pref.colors[k]))) setColors(pref.colors);
    } catch { setNotice("Настройки браузера недоступны"); }
  },[employee?.id,employee?.name,prefKey]);
  const tags = useMemo(()=>new Map(labels.map(l=>[l.id,l.name])),[labels]);
  const report = useMemo(()=>review([...new Map([...messages,...viewMessages].map(m=>[m.id,m])).values()],tags,now,limits,days.split(/[,\s]+/)),[messages,viewMessages,tags,now,limits,days]);
  const [alerts,setAlerts] = useState(false);
  const [alertStatus,setAlertStatus] = useState("");
  const allowRefresh = useRef(false);
  useEffect(()=>{
    allowRefresh.current = !loading && !isScoped && !selectedId && !compose && !pending.size;
  },[loading,isScoped,selectedId,compose,pending.size]);
  const seenAlerts = useRef(new Map<string,number>());
  async function toggleAlerts() {
    if (alerts) {setAlerts(false);setAlertStatus("");return;}
    try {
      if (!("Notification" in window) || await Notification.requestPermission() !== "granted") {
        setAlertStatus("Уведомления недоступны. Проверьте разрешения браузера.");
        return;
      }
      setAlerts(true);
    } catch { setAlertStatus("Браузер не поддерживает уведомления."); }
  }
  useEffect(()=>{
    if (!alerts || !statusConnected) return;
    const controller = new AbortController();
    let busy = false;
    async function check() {
      if (busy) return;
      busy = true;
      try {
        const options = {signal:controller.signal};
        const current = await gmailApi<GmailStatus>("/status",options);
        const at = Date.now();
        if (!current.connected || current.email_address!==status?.email_address || current.sync_error ||
            !current.last_synced_at || !(Math.abs(at-Date.parse(current.last_synced_at))<15*60000)) {
          if (!controller.signal.aborted) setAlertStatus("Напоминания приостановлены. Обновите почту для синхронизации Gmail.");
          return;
        }
        const {messages:latest} = await gmailApi<{messages:GmailMessage[]}>("/messages",options);
        if (controller.signal.aborted) return;
        const dates = days.split(/[,\s]+/);
        const result = reminders(review(latest,tags,at,limits,dates).queue,seenAlerts.current,at,dates);
        if (result.count) {
          const note = new Notification("ROLAN PRO · Почта",{
            body:"Проверьте очередь ответов. Новых напоминаний: "+result.count,
            tag:"rp-mail-response"
          });
          note.onclick=()=>{window.focus();note.close();if(panel.current && !panel.current.open) panel.current.showModal();};
        }
        seenAlerts.current=result.next;
        setAlertStatus("Проверено в "+new Date(at).toLocaleTimeString("ru-RU"));
        if (allowRefresh.current) setMessages(latest);
      } catch {
        if (!controller.signal.aborted) setAlertStatus("Не удалось проверить уведомления. Повтор через минуту.");
      } finally {busy=false;}
    }
    void check();
    const interval = window.setInterval(check,60000);
    return ()=>{controller.abort();window.clearInterval(interval);};
  },[alerts,statusConnected,status?.email_address,status?.last_synced_at,tags,days,limits]);
  const late = report.queue.filter(item=>item.level>=3).length;
  function badge(m:GmailMessage) {
    if (m.direction!=="inbound" || m.label_ids.includes("DRAFT")) return null;
    const kind = classify(m,tags);
    const item = report.byId.get(m.id);
    return <span className={ui.badges}><b style={{backgroundColor:colors[kind]}}>{kind}</b>
      {item?.state && <b style={{backgroundColor:colors[item.state]}}>{item.state} · {item.minutes} мин</b>}</span>;
  }
  const selected = viewMessages.find((message) => message.id === selectedId) || null;
  const allVisibleSelected = filtered.length > 0 && filtered.every((message) => selectedIds.has(message.id));

  const mutateMessage = useCallback(async (id: string, mutation: GmailMutation) => {
    if (pendingIds.current.has(id)) return;
    pendingIds.current.add(id);
    setPending(new Set(pendingIds.current));
    try {
      const result = await gmailApi<MutationResult>(`/messages/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(mutation),
      });
      const update = (items: GmailMessage[]) => items.map(item => item.id === result.message_id
        ? { ...item, label_ids: result.label_ids, is_unread: result.is_unread } : item);
      setMessages(update);
      setScoped(current => current && { ...current, messages: update(current.messages) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось обновить письмо в Gmail.");
    } finally {
      pendingIds.current.delete(id);
      setPending(new Set(pendingIds.current));
    }
  }, []);

  const selectMessage = useCallback(async (message: GmailMessage) => {
    setSelectedId(message.id);
    if (message.is_unread) await mutateMessage(message.id, { action: "read" });
  }, [mutateMessage]);

  // The unified list is a read-only preview. Once the user opens a full
  // mailbox message, use the same read path as clicking its row.
  useEffect(() => {
    const wanted = pendingDeepLink.current;
    if (loading || !statusConnected || !wanted) return;
    pendingDeepLink.current = null;
    const message = messages.find(item => item.id === wanted);
    if (message) {
      void selectMessage(message);
      return;
    }
    // A task or a lead can lead to a letter that is not among the newest ones: bring that one letter in.
    void gmailApi<{ messages: GmailMessage[] }>(`/messages?id=${encodeURIComponent(wanted)}`)
      .then((result) => {
        const found = result.messages?.[0];
        if (!found) {
          setError("Письмо не найдено: возможно, его удалили из почты.");
          return;
        }
        setMessages(current => current.some(item => item.id === found.id) ? current : [...current, found].sort((a, b) => b.sent_at.localeCompare(a.sent_at)));
        void selectMessage(found);
      })
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Не удалось открыть письмо."));
  }, [loading, messages, selectMessage, statusConnected]);

  function changeFolder(nextFolder: MailFolder) {
    setActiveLabel(null);
    setFolder(nextFolder);
    setSelectedId(null);
    setSelectedIds(new Set());
    if (nextFolder !== "inbox") setCategory("primary");
  }

  function selectLabel(label: GmailUserLabel) {
    setActiveLabel(label);
    setSelectedId(null);
    setSelectedIds(new Set());
  }

  async function createLabel() {
    const name = cleanGmailLabelName(labelName);
    if (!name || creatingLabel) return;
    setCreatingLabel(true);
    setError("");
    try {
      const result = await gmailApi<{ label: GmailUserLabel }>("/labels", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      setLabels((current) => [...current.filter(item => item.id !== result.label.id), result.label]
        .sort((a, b) => a.name.localeCompare(b.name)));
      setLabelName(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось создать ярлык в Gmail.");
    } finally {
      setCreatingLabel(false);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) filtered.forEach((message) => next.delete(message.id));
      else filtered.forEach((message) => next.add(message.id));
      return next;
    });
  }

  function starred(message: GmailMessage) {
    return message.label_ids.includes("STARRED");
  }

  function moveSelection(step: number) {
    const index = filtered.findIndex(message => message.id === selectedId);
    const next = index < 0 ? null : filtered[index + step];
    if (next) void selectMessage(next);
  }

  function renderLabelActions(targets: GmailMessage[]) {
    if (!targets.length) return null;
    return (
      <details className={styles.labelActions}>
        <summary aria-label="Назначить или снять ярлык" title="Назначить или снять ярлык"><Tag /></summary>
        <div className={styles.labelActionsMenu}>
          <strong>Ярлыки Gmail</strong>
          {labels.length ? labels.map(label => {
            const applied = targets.every(message => message.label_ids.includes(label.id));
            return (
              <button key={label.id} type="button" disabled={targets.some(message => pending.has(message.id))}
                aria-pressed={applied} onClick={async (event) => {
                  const details = event.currentTarget.closest("details");
                  details?.removeAttribute("open");
                  for (const message of targets) {
                    if (message.label_ids.includes(label.id) === applied) {
                      await mutateMessage(message.id, { action: "label", label_id: label.id, add: !applied });
                    }
                  }
                }}>
                <span aria-hidden="true">{applied ? "✓" : "+"}</span>
                {applied ? "Снять" : "Назначить"}: {label.name}
              </button>
            );
          }) : <span>Пользовательских ярлыков пока нет.</span>}
        </div>
      </details>
    );
  }

  function reply(message: GmailMessage) {
    setCompose({
      to: message.direction === "inbound" ? message.sender_email || "" : message.recipient_emails[0] || "",
      subject: /^re:/i.test(message.subject) ? message.subject : `Re: ${message.subject}`,
      body: "",
      threadId: message.thread_id,
      orderId: message.legacy_order_id,
      // A reply goes from the mailbox the letter came to, when this user may write from it.
      from: mailboxes.some(box => box.address === message.mailbox) ? message.mailbox || undefined : defaultFrom || undefined,
    });
  }

  function newLetter() {
    setCompose({ to: "", subject: "", body: "", from: activeMailbox || defaultFrom || undefined });
  }

  function mailboxName(address: string | null | undefined) {
    const box = mailboxes.find(item => item.address === address);
    return box ? (box.shared ? "Общий" : box.label) : "";
  }

  async function sendMessage() {
    if (!compose?.to.trim() || !compose.subject.trim() || !compose.body.trim()) {
      setError("Заполните получателя, тему и сообщение.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const sent = await gmailApi<{ scheduled?: boolean; send_at_label?: string }>("/messages", {
        method: "POST",
        body: JSON.stringify({
          to: compose.to.trim(),
          subject: compose.subject.trim(),
          body: [compose.body.trim(), signature.trim()].filter(Boolean).join("\n\n"),
          thread_id: compose.threadId || null,
          legacy_order_id: compose.orderId || null,
          ...(compose.from ? { from: compose.from } : {}),
        }),
      });
      setCompose(null);
      await loadMailbox(false);
      setFolder("sent");
      // Owner, 2026-12-17: clients get mail only in client hours; the server keeps it until then.
      if (sent?.scheduled) setError(`Сейчас нерабочее время для клиентов: письмо уйдёт ${sent.send_at_label || "в 8:00"}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось отправить письмо.");
    } finally { setSending(false); }
  }

  if (loading && !status) return <div className={`${routeClass} ${styles.loading}`} data-mail-embedded={embedded || undefined} data-mail-state="loading" style={embeddedStyle} role="status"><span className={styles.spinner} />Загружаем почту…</div>;

  if (!status?.connected) {
    return (
      <MailRoot className={`${routeClass} ${styles.connectPage}`} data-mail-embedded={embedded || undefined} data-mail-state="connect" style={embeddedStyle}>
        <section className={styles.connectPanel}>
          {!embedded ? <Image src="/brand/rolanpro-logo-on-dark.svg" alt="ROLANPRO" width={148} height={44} priority /> : null}
          <h1>Рабочая почта не подключена</h1>
          <p>Подключение выполняется через Google. Пароль Gmail в CRM не сохраняется.</p>
          {error ? <p className={styles.connectError}>{error}</p> : null}
          {canConnect ? <a href="/api/v1/integrations/gmail/connect" className={styles.connectButton}>Подключить Google Mail</a> : <p>Подключить почту может владелец CRM.</p>}
          <Link href={homeHref} className={styles.backLink}><ArrowLeft size={16} />Вернуться в CRM</Link>
        </section>
      </MailRoot>
    );
  }

  const selectedIndex = filtered.findIndex(message => message.id === selectedId);
  const folderTitle: Record<MailFolder, string> = {
    inbox: "Входящие", starred: "Помеченные", snoozed: "Отложенные", sent: "Отправленные", drafts: "Черновики", all: "Вся почта",
  };

  return (
    <MailRoot ref={surface} className={`${routeClass} ${styles.gmailApp} ${wide ? ui.wide : ""} ${sidebarOpen ? "" : styles.sidebarCompact}`} data-mail-embedded={embedded || undefined} data-mail-state="connected" style={wide ? undefined : embeddedStyle}>
      <header className={`${styles.topbar} rp-coastal-utility-ribbon`}>
        <div className={styles.brandArea}>
          <button type="button" className={`${styles.roundButton} ${styles.menuToggle}`} onClick={() => setSidebarOpen((value) => !value)} aria-label="Свернуть или развернуть папки" aria-expanded={sidebarOpen}><Menu /></button>
          {!embedded ? <Link href={homeHref} className={styles.brand} aria-label="Вернуться в ROLANPRO CRM">
            <ArrowLeft className={styles.compactBack} />
            <Image src="/brand/rolan-pro-logo-dark.svg" alt="" width={108} height={32} priority />
            <span>CRM</span>
          </Link> : null}
        </div>
        <div className={styles.searchBox}>
          <Search />
          <input value={query} onChange={(event) => { setQuery(event.target.value); setSelectedId(null); setSelectedIds(new Set()); }} aria-label="Поиск в почте" placeholder="Поиск в почте" maxLength={200} />
          {query ? <button type="button" onClick={() => { setQuery(""); setSelectedId(null); setSelectedIds(new Set()); }} aria-label="Очистить поиск"><X /></button> : null}
        </div>
        <div className={styles.topActions}>
          <button className={ui.control} type="button" title="Контроль ответов и подпись" aria-label="Контроль ответов и подпись" onClick={()=>panel.current?.showModal()}><Timer/><span aria-live="polite">{late || report.queue.length}</span></button>
          <button className={ui.control} type="button" aria-label={wide?"Вернуть почту в CRM":"Почта на весь экран"} onClick={()=>setWide(!wide)}>{wide?<Minimize2/>:<Maximize2/>}</button>
          <Link href={settingsHref} className={styles.roundButton} title="Настройки"><Settings /></Link>
          <div className={styles.avatar} title={status.email_address || "Google Mail"}>{(status.email_address || "R").charAt(0).toUpperCase()}</div>
        </div>
      </header>

      {error ? <div className={styles.errorBanner} role="alert">{error}<button type="button" onClick={() => setError("")} aria-label="Закрыть ошибку"><X /></button></div> : null}

      <div className={styles.appBody}>
        <aside className={styles.sidebar}>
          <button type="button" className={styles.composeButton} aria-label="Написать письмо" onClick={newLetter}><Pencil /><span>Написать</span></button>
          {manyMailboxes ? <div className={`${styles.labelsArea} ${styles.mailboxArea}`}>
            <div className={styles.labelsTitle}><strong>Ящики</strong></div>
            <nav className={styles.labelList} aria-label="Почтовые ящики">
              <button type="button" className={!activeMailbox ? styles.folderActive : styles.folder} aria-pressed={!activeMailbox} onClick={() => setActiveMailbox(null)}><Mails /><span>Все ящики</span><strong>{mailboxes.reduce((sum, box) => sum + box.unread, 0) || ""}</strong></button>
              {mailboxes.map(box => <button key={box.address} type="button" title={box.address} aria-pressed={activeMailbox === box.address}
                className={activeMailbox === box.address ? styles.folderActive : styles.folder}
                onClick={() => setActiveMailbox(box.address)}>{box.shared ? <Inbox /> : <Mail />}<span className={styles.mailboxName}><span>{box.address.split("@")[0]}@</span><small>{box.shared ? "общий · заявки" : box.own ? "мой ящик" : box.label}</small></span><strong>{box.unread || ""}</strong></button>)}
            </nav>
          </div> : null}
          <nav aria-label="Папки почты">
            <button type="button" className={!activeLabel && folder === "inbox" ? styles.folderActive : styles.folder} aria-label="Входящие" aria-pressed={!activeLabel && folder === "inbox"} onClick={() => changeFolder("inbox")}><Inbox /><span>Входящие</span><strong>{unreadCount || ""}</strong></button>
            <button type="button" className={!activeLabel && folder === "starred" ? styles.folderActive : styles.folder} aria-label="Помеченные" aria-pressed={!activeLabel && folder === "starred"} onClick={() => changeFolder("starred")}><Star /><span>Помеченные</span></button>
            <button type="button" className={!activeLabel && folder === "snoozed" ? styles.folderActive : styles.folder} aria-label="Отложенные" aria-pressed={!activeLabel && folder === "snoozed"} onClick={() => changeFolder("snoozed")}><Clock3 /><span>Отложенные</span></button>
            <button type="button" className={!activeLabel && folder === "sent" ? styles.folderActive : styles.folder} aria-label="Отправленные" aria-pressed={!activeLabel && folder === "sent"} onClick={() => changeFolder("sent")}><Send /><span>Отправленные</span></button>
            <button type="button" className={!activeLabel && folder === "drafts" ? styles.folderActive : styles.folder} aria-label="Черновики" aria-pressed={!activeLabel && folder === "drafts"} onClick={() => changeFolder("drafts")}><FileText /><span>Черновики</span></button>
            <button type="button" className={!activeLabel && folder === "all" ? styles.folderActive : styles.folder} aria-label="Вся почта" aria-pressed={!activeLabel && folder === "all"} onClick={() => changeFolder("all")}><Archive /><span>Вся почта</span></button>
          </nav>
          <div className={styles.labelsArea}>
            <div className={styles.labelsTitle}><strong>Ярлыки</strong><button type="button" onClick={() => setLabelName("")} aria-label="Добавить ярлык">+</button></div>
            <nav className={styles.labelList} aria-label="Ярлыки Gmail">
              {labels.map(label => <button key={label.id} type="button" title={label.name} aria-pressed={label.id === activeLabel?.id}
                className={label.id === activeLabel?.id ? styles.folderActive : styles.labelItem}
                onClick={() => selectLabel(label)}><Tag /><span>{label.name}</span></button>)}
            </nav>
          </div>
          <div className={styles.accountMeta}><strong>{status.email_address}</strong><span>{messages.length} писем синхронизировано</span></div>
        </aside>

        <section className={styles.mailSurface}>
          {selected ? (
            <article className={styles.reader}>
              <div className={styles.toolbar}>
                <button type="button" onClick={() => setSelectedId(null)} aria-label="Назад"><ArrowLeft /></button>
                {renderLabelActions([selected])}
                <div className={styles.toolbarSpacer} />
                <button type="button" onClick={() => moveSelection(-1)} disabled={selectedIndex <= 0} aria-label="Предыдущее письмо"><ChevronLeft /></button>
                <button type="button" onClick={() => moveSelection(1)} disabled={selectedIndex < 0 || selectedIndex + 1 >= filtered.length} aria-label="Следующее письмо"><ChevronRight /></button>
              </div>
              <div className={styles.readerContent}>
                <div className={styles.readerTitleRow}>
                  <h1>{selected.subject || "(без темы)"}</h1>
                  {selected.legacy_order_id ? <span>Заказ {selected.legacy_order_id}</span> : null}
                  {labels.filter(label => selected.label_ids.includes(label.id)).map(label => <span key={label.id}>{label.name}</span>)}
                </div>
                <div className={styles.senderRow}>
                  <div className={styles.senderAvatar}>{displayContact(selected).charAt(0).toUpperCase()}</div>
                  <div className={styles.senderDetails}><strong>{displayContact(selected)}</strong><span>{selected.direction === "inbound" ? "кому: мне" : `кому: ${displayAddress(selected)}`}</span></div>
                  <time>{displayDate(selected.sent_at)}</time>
                  <button type="button" disabled={pending.has(selected.id)} onClick={() => void mutateMessage(selected.id, { action: "star", starred: !starred(selected) })}
                    aria-label={starred(selected) ? "Снять пометку" : "Пометить"} aria-pressed={starred(selected)}><Star className={starred(selected) ? styles.starred : ""} /></button>
                  <button type="button" onClick={() => reply(selected)} aria-label="Ответить"><Reply /></button>
                </div>
                <div className={styles.messageBody}>{selected.body || selected.snippet}</div>
                {selected.attachments?.length ? <div className={styles.attachments}>{selected.attachments.map((file, index) => file.attachment_id ? <a key={`${file.attachment_id}-${index}`} href={`/api/v1/integrations/gmail/messages/${encodeURIComponent(selected.id)}/attachments/${encodeURIComponent(file.attachment_id)}`}><Paperclip />{file.name || "Файл"}</a> : null)}</div> : null}
                <button type="button" className={styles.replyButton} onClick={() => reply(selected)}><Reply />Ответить</button>
              </div>
            </article>
          ) : (
            <div className={styles.inboxView}>
              <div className={styles.toolbar}>
                <label className={styles.selectAll}><input type="checkbox" checked={allVisibleSelected} onChange={toggleAllVisible} aria-label="Выбрать все письма" /><ChevronDown /></label>
                <button type="button" onClick={() => void loadMailbox(true)} disabled={loading} aria-label="Обновить"><RefreshCw className={loading ? styles.spinning : ""} /></button>
                {renderLabelActions(filtered.filter(message => selectedIds.has(message.id)))}
                <div className={styles.toolbarSpacer} />
                <span className={styles.range}>{filtered.length ? `Показано: ${filtered.length}` : ""}</span>
              </div>

              {!activeLabel && !searchingAll && folder === "inbox" ? <div className={styles.categories}>
                <button type="button" className={category === "primary" ? styles.categoryActive : styles.category} aria-label="Основные" aria-pressed={category === "primary"} onClick={() => setCategory("primary")}><Inbox /><span><strong>Основные</strong><small>{inboxCount} писем</small></span></button>
                <button type="button" className={category === "clients" ? styles.categoryActive : styles.category} aria-label="Клиенты" aria-pressed={category === "clients"} onClick={() => setCategory("clients")}><Users /><span><strong>Клиенты</strong><small>{clientCount} писем</small></span></button>
                <button type="button" className={category === "updates" ? styles.categoryActive : styles.category} aria-label="Оповещения" aria-pressed={category === "updates"} onClick={() => setCategory("updates")}><CheckSquare /><span><strong>Оповещения</strong><small>{updateCount} писем</small></span></button>
                <button type="button" className={category === "unread" ? styles.categoryActive : styles.category} aria-label="Непрочитанные" aria-pressed={category === "unread"} onClick={() => setCategory("unread")}><Mail /><span><strong>Непрочитанные</strong><small>{unreadCount} новых</small></span></button>
              </div> : <div className={styles.folderHeading}>{activeLabel?.name || (searchingAll ? "Результаты поиска" : folderTitle[folder])}</div>}

              <div className={styles.messageList} aria-busy={scopeLoading}>
                {scopeLoading ? <div className={styles.emptyState} role="status">Загружаем письма…</div> : filtered.length ? filtered.map((message) => (
                  <div key={message.id} style={message.direction==="inbound" ? {borderInlineStart:"4px solid "+colors[report.byId.get(message.id)?.state ?? classify(message,tags)]} : undefined} className={styles.messageRow} data-mail-unread-incoming={message.is_unread && message.direction === "inbound" ? "true" : undefined} role="button" tabIndex={0} onClick={() => void selectMessage(message)} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); void selectMessage(message); } }}>
                    <input type="checkbox" checked={selectedIds.has(message.id)} onClick={(event) => event.stopPropagation()} onChange={() => toggleSelected(message.id)} aria-label={`Выбрать письмо от ${displayContact(message)}`} />
                    <button type="button" disabled={pending.has(message.id)} onClick={(event) => {
                      event.stopPropagation();
                      void mutateMessage(message.id, { action: "star", starred: !starred(message) });
                    }} aria-label={starred(message) ? "Снять пометку" : "Пометить"} aria-pressed={starred(message)}><Star className={starred(message) ? styles.starred : ""} /></button>
                    <strong className={styles.contact}>{displayContact(message)}</strong>
                    <span className={styles.subject}>{manyMailboxes && !activeMailbox && message.mailbox ? <span className={styles.mailboxBadge} data-mailbox-shared={mailboxes.find(box => box.address === message.mailbox)?.shared ? "true" : undefined}>{mailboxName(message.mailbox)}</span> : null}{badge(message)}{labels.filter(label => message.label_ids.includes(label.id)).map(label => <span className={styles.rowLabel} data-mail-label-tone={label.id.split("").reduce((tone, character) => (tone + character.charCodeAt(0)) % 4, 0)} key={label.id}>{label.name}</span>)}<strong>{message.subject || "(без темы)"}</strong><span> — {message.snippet || message.body}</span></span>
                    <span className={styles.attachmentMarker}>{message.attachments?.length ? <Paperclip aria-label="Есть вложение" /> : null}</span>
                    <time>{displayDate(message.sent_at, true)}</time>
                  </div>
                )) : <div className={styles.emptyState}><Mail /><strong>В папке нет писем</strong><span>{query ? "Измените запрос поиска." : "Письма появятся после синхронизации."}</span></div>}
              </div>
            </div>
          )}
        </section>
      </div>

      <dialog ref={panel} className={ui.panel}>
        <button type="button" style={{float:"right"}} aria-label="Закрыть настройки" onClick={()=>panel.current?.close()}><X/></button>
        <h2>Контроль ответов</h2>
        <button type="button" aria-pressed={alerts} onClick={()=>void toggleAlerts()}>{alerts?"Отключить напоминания":"Включить напоминания"}</button>
        <p>Только на этом устройстве, пока открыта почта. Проверка каждую минуту по последним 200 письмам CRM.</p>
        <small role="status">{alertStatus}</small>
        <p>Ждут ответа · {report.queue.length}　 Просрочено · {late}</p>
        <small>По загруженным письмам. Пн–Пт, 08:00–18:00, Лос-Анджелес. Среднее время ответа · {report.replies.length ? Math.round(report.replies.reduce((a,b)=>a+b,0)/report.replies.length)+" мин" : "нет данных"}</small>
        <div className={ui.queue}>{report.queue.map(({last,minutes,level})=>
          <button type="button" key={last.id} onClick={()=>{panel.current?.close();if (!viewMessages.some(m=>m.id===last.id)) {setQuery("");changeFolder("inbox");setCategory("primary");} void selectMessage(last);}}>
            <strong>{last.sender_name || last.sender_email}</strong> · {last.subject} · {minutes} мин {level===4?"· Zufar":level===3?"· Daniel":""}
          </button>)}</div>
        <form onSubmit={event=>{
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next = limits.map((_,i)=>Number(data.get("limit"+i)));
          if(next.some((v,i)=>i>0 && v<=next[i-1])) {setNotice("Интервалы должны возрастать");return;}
          const prefs = {signature:String(data.get("signature")||""),days:String(data.get("days")||""),limits:next,colors:Object.fromEntries(Object.keys(palette).map(k=>[k,String(data.get(k))])) as typeof palette};
          setSignature(prefs.signature);setLimits(next);setDays(prefs.days);setColors(prefs.colors);
          try {
            if(employee) localStorage.setItem(prefKey,JSON.stringify(prefs));
            setNotice(employee?"Сохранено в этом браузере":"Применено до перезагрузки");
          } catch {setNotice("Применено до перезагрузки");}
        }}>
          <label>Подпись сотрудника<textarea name="signature" rows={4} maxLength={600} key={signature} defaultValue={signature}/></label>
          <p>Пороги в минутах · только отметки в CRM, без рассылки</p>
          <div className={ui.grid}>{["Ждёт","Задержка","Daniel","Zufar"].map((name,i)=><label key={name+limits[i]}>{name}<input type="number" required min={1} max={43200} name={"limit"+i} defaultValue={limits[i]}/></label>)}</div>
          <label>Выходные дополнительно (ГГГГ-ММ-ДД через запятую)<input name="days" key={days} defaultValue={days}/></label>
          <div className={ui.grid}>{(Object.keys(colors) as Kind[]).map(k=><label key={k+colors[k]}>{k}<input name={k} type="color" defaultValue={colors[k]}/></label>)}</div>
          <button type="submit">Сохранить</button> <output>{notice}</output>
        </form>
      </dialog>
      {labelName !== null ? <div className={styles.labelDialogShade} onKeyDown={event => {
        if (event.key === "Escape" && !creatingLabel) setLabelName(null);
      }}>
        <form className={styles.labelDialog} role="dialog" aria-modal="true" aria-labelledby="new-gmail-label-title"
          onSubmit={event => { event.preventDefault(); void createLabel(); }}>
          <h2 id="new-gmail-label-title">Новый ярлык Gmail</h2>
          <label>Название<input value={labelName} onChange={event => setLabelName(event.target.value)} maxLength={225} autoFocus required /></label>
          <div>
            <button type="button" onClick={() => setLabelName(null)} disabled={creatingLabel}>Отмена</button>
            <button type="submit" disabled={!cleanGmailLabelName(labelName) || creatingLabel}>{creatingLabel ? "Создаём…" : "Создать"}</button>
          </div>
        </form>
      </div> : null}

      {compose ? <section ref={editor} className={[styles.composeWindow,large ? ui.large : ""].join(" ")} role="dialog" aria-label="Новое письмо">
        <header><strong>{compose.threadId ? "Ответ" : "Новое сообщение"}</strong><button style={{marginLeft:"auto"}} type="button" aria-label={large?"Свернуть редактор":"Письмо на весь экран"} onClick={()=>setLarge(!large)}>{large?<Minimize2/>:<Maximize2/>}</button><button type="button" onClick={() => setCompose(null)} aria-label="Закрыть"><X /></button></header>
        {manyMailboxes ? <label><span>От кого</span><select value={compose.from || defaultFrom || ""} onChange={(event) => setCompose({ ...compose, from: event.target.value })} aria-label="От кого">
          {mailboxes.map(box => <option key={box.address} value={box.address}>{box.address}{box.shared ? " · общий" : box.own ? " · мой" : ` · ${box.label}`}</option>)}
        </select></label> : null}
        <label><span>Кому</span><input value={compose.to} onChange={(event) => setCompose({ ...compose, to: event.target.value })} autoFocus /></label>
        <label><span>Тема</span><input value={compose.subject} onChange={(event) => setCompose({ ...compose, subject: event.target.value })} /></label>
        <textarea value={compose.body} onChange={(event) => setCompose({ ...compose, body: event.target.value })} placeholder="Напишите сообщение" />
        {signature.trim() && <pre className={ui.signature}>{signature}</pre>}
        <footer><button type="button" onClick={() => void sendMessage()} disabled={sending}>{sending ? "Отправляем…" : "Отправить"}<ChevronDown /></button><span>Отправка через {compose.from || defaultFrom || status.email_address}</span></footer>
      </section> : null}
    </MailRoot>
  );
}
