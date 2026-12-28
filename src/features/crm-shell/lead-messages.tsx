"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PaperclipIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { dateTime } from "@/features/crm-shell/format";
import type { LeadConversation, LeadMessage, LeadMessageChannel, LeadReplyChannel } from "@/features/messenger/lead-conversation";
import { cn } from "@/lib/utils";

const CHANNEL: Record<LeadMessageChannel, string> = { messenger: "Messenger", instagram: "Instagram", whatsapp: "WhatsApp", sms: "SMS" };
const FILE_LIMIT_BYTES = 25 * 1024 * 1024;
const PHOTO_LIMIT_BYTES = 8 * 1024 * 1024;

type Answer<T> = { data?: T; errors?: { message?: string }[] } | null;

async function ask<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const answer = (await response.json().catch(() => null)) as Answer<T>;
  if (!response.ok || !answer?.data) throw new Error(answer?.errors?.[0]?.message || "сервер не ответил");
  return answer.data;
}

/** Messengers do not open HEIC and refuse heavy photos: such a photo goes as an ordinary JPEG. */
async function readyFile(file: File) {
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  if (!heic && !(file.type.startsWith("image/") && file.size > PHOTO_LIMIT_BYTES)) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("empty");
    return new File([blob], `${file.name.replace(/\.[^.]*$/, "")}.jpg`, { type: "image/jpeg" });
  } catch {
    throw new Error(`фото ${file.name} не читается, сохраните его как JPEG`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function upload(file: File) {
  const ready = await readyFile(file);
  const place = await ask<{ key: string; upload_url: string }>("/api/v1/files/upload-url", {
    file_name: ready.name, content_type: ready.type, size_bytes: ready.size, scope: "messenger",
  });
  const put = await fetch(place.upload_url, { method: "PUT", body: ready, headers: { "content-type": ready.type } });
  if (!put.ok) throw new Error(`файл ${file.name} не загрузился`);
  return { key: place.key, contentType: ready.type, name: ready.name };
}

/** Why a chosen file cannot go, or "" when it can. */
export function fileRefusal(file: { name: string; type: string; size: number }) {
  const photo = file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name);
  if (!photo && !file.type.startsWith("video/") && file.type !== "application/pdf") return `Можно отправить фото, видео или PDF. Не подходит: ${file.name}`;
  // A heavy photo is made smaller on the way; a video or a PDF is not.
  return !photo && file.size > FILE_LIMIT_BYTES ? `Можно отправить файл до 25 МБ. Больше: ${file.name}` : "";
}

/**
 * «Переписка» in the lead card (Owner, 2026-12-28: «когда все в одном окне»): what was written with the client in
 * Messenger, Instagram, WhatsApp and SMS, with an answer from here. Loads when the card comes into view.
 */
export function LeadMessages({ leadId, onSent }: { leadId: string; onSent?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<LeadConversation | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);

  const load = useCallback(async () => {
    try {
      setData(await ask<LeadConversation>(`/api/v1/leads/${encodeURIComponent(leadId)}/messages`));
      setError("");
    } catch {
      setError("Переписка не загрузилась");
    }
  }, [leadId]);

  useEffect(() => {
    if (seen) void load();
  }, [seen, load]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [open, load]);

  // Opened here means read: the counter on top must not call the manager again.
  const messengerIds = (data?.reply ?? []).flatMap((item) => item.contactId ?? []).join(",");
  const lastMessage = data?.messages.at(-1)?.id;
  useEffect(() => {
    if (!open || !messengerIds) return;
    for (const id of messengerIds.split(",")) void ask(`/api/v1/messenger/threads/${id}`, { action: "read" }).catch(() => undefined);
  }, [open, messengerIds, lastMessage]);

  return (
    <div ref={ref} className="mt-2 text-xs" data-testid="lead-messages">
      {data?.messages.length || data?.reply.some((item) => item.contactId) ? (
        <>
          <button type="button" className="flex min-h-11 w-full flex-wrap items-center gap-x-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className="font-semibold">Переписка</span>
            <span className="text-muted-foreground min-w-0 flex-1 truncate">{conversationLine(data)}</span>
            <span className="font-medium underline-offset-2 hover:underline">{open ? "Свернуть" : "Открыть"}</span>
          </button>
          {open ? <Dialog data={data} onSent={async () => { await load(); onSent?.(); }} /> : null}
        </>
      ) : error ? <p className="text-muted-foreground">{error}</p> : null}
    </div>
  );
}

/** «12 · Клиент, Messenger: Yes, Saturday works». */
export function conversationLine(data: LeadConversation) {
  const last = data.messages.at(-1);
  if (!last) return "сообщений пока нет";
  return `${data.messages.length} · ${last.who}, ${CHANNEL[last.channel]}: ${last.body || last.files[0]?.name || "без текста"}`;
}

function Dialog({ data, onSent }: { data: LeadConversation; onSent: () => Promise<void> }) {
  const list = useRef<HTMLDivElement>(null);
  const reading = useRef({ top: 0, up: false });
  const lastId = data.messages.at(-1)?.id;
  const toEnd = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  };
  useEffect(toEnd, [lastId]);
  // A photo gets its height only when it loads: stay at the last message unless the person has scrolled up.
  const onScroll = () => {
    const box = list.current;
    if (!box) return;
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) reading.current.up = false;
    else if (box.scrollTop < reading.current.top) reading.current.up = true;
    reading.current.top = box.scrollTop;
  };
  return (
    <div className="rounded-md border">
      <div ref={list} onScroll={onScroll} onLoadCapture={() => { if (!reading.current.up) toEnd(); }} className="bg-muted/40 grid max-h-96 gap-2 overflow-y-auto p-3">
        {data.messages.map((message) => <Bubble key={message.id} message={message} />)}
      </div>
      {data.reply.length ? <ReplyBox phone={data.phone} channels={data.reply} onSent={onSent} /> : null}
    </div>
  );
}

function Bubble({ message }: { message: LeadMessage }) {
  const mine = message.direction === "out";
  return (
    <div className={cn("max-w-[85%] rounded-xl border px-3 py-2 text-sm break-words whitespace-pre-wrap", mine ? "bg-primary text-primary-foreground justify-self-end border-transparent" : "bg-card text-card-foreground justify-self-start")}>
      {message.body}
      {message.files.length ? (
        <div className="mt-1 flex flex-wrap gap-2">
          {message.files.map((file, index) => <MessageFile key={index} file={file} />)}
        </div>
      ) : null}
      <div className="mt-1 text-[11px]">{message.who} · {CHANNEL[message.channel]} · {dateTime(message.at)}{message.failed ? ` · не отправлено: ${message.failed}` : ""}</div>
    </div>
  );
}

function MessageFile({ file }: { file: LeadMessage["files"][number] }) {
  const [gone, setGone] = useState(false);
  if (!file.url || gone) return <span>{file.name}: здесь больше не открывается</span>;
  if (!file.image) return <a className="inline-flex min-h-11 items-center underline" href={file.url} target="_blank" rel="noopener noreferrer">{file.name}: открыть</a>;
  return (
    <a href={file.url} target="_blank" rel="noopener noreferrer">
      {/* A client's photo by a signed link: next/image cannot fetch it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={file.url} alt={file.name} loading="lazy" referrerPolicy="no-referrer" className="max-h-52 max-w-52 rounded-md" onError={() => setGone(true)} />
    </a>
  );
}

function ReplyBox({ phone, channels, onSent }: { phone: string | null; channels: LeadReplyChannel[]; onSent: () => Promise<void> }) {
  const keyOf = (item: LeadReplyChannel) => item.contactId ?? item.channel;
  const [picked, setPicked] = useState(() => keyOf(channels[0]));
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ bad: boolean; text: string } | null>(null);
  const channel = channels.find((item) => keyOf(item) === picked) ?? channels[0];
  const takesFiles = channel.channel !== "sms";
  const going = takesFiles ? files : [];

  const add = (list: FileList | null) => {
    const next = [...(list ?? [])];
    const refusal = next.map(fileRefusal).find(Boolean);
    setNotice(refusal ? { bad: true, text: refusal } : null);
    setFiles((current) => [...current, ...next.filter((file) => !fileRefusal(file))].slice(0, 10));
  };

  const send = async () => {
    const body = text.trim();
    if (busy || (!body && !going.length)) return;
    setNotice(null);
    try {
      const media = [];
      for (const [index, file] of going.entries()) {
        setBusy(`Загружаем файл ${index + 1} из ${going.length}…`);
        media.push(await upload(file));
      }
      setBusy("Отправляем…");
      let result = "Отправлено";
      if (channel.contactId) {
        await ask(`/api/v1/messenger/threads/${channel.contactId}`, { action: "send", text: body, files: media });
      } else {
        const sent = await ask<{ scheduled?: boolean; send_at_label?: string }>("/api/v1/integrations/twilio/messages", {
          to: phone, body, channel: channel.channel, ...(media.length ? { media } : {}),
        });
        if (sent.scheduled) result = `Пока не отправлено. Уйдёт ${sent.send_at_label ?? "в рабочее время клиента"}`;
      }
      setText("");
      setFiles([]);
      setNotice({ bad: false, text: result });
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : "сервер не ответил";
      setNotice({ bad: true, text: reason.startsWith("Ушло") ? reason : `Не отправлено: ${reason}` });
    } finally {
      setBusy("");
    }
    await onSent();
  };

  return (
    <div className="grid gap-2 border-t p-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Куда ответить">
        {channels.map((item) => (
          <Button key={keyOf(item)} type="button" size="sm" className="min-h-11" variant={item === channel ? "default" : "outline"} aria-pressed={item === channel} disabled={Boolean(item.blocked)} onClick={() => setPicked(keyOf(item))}>
            {CHANNEL[item.channel]}{item.blocked ? ` · ${item.blocked}` : ""}
          </Button>
        ))}
      </div>
      <textarea
        className="border-input bg-background text-foreground w-full rounded-md border p-2 text-base sm:text-sm"
        rows={2}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={`Ответ клиенту в ${CHANNEL[channel.channel]}`}
        placeholder={`Ответ клиенту в ${CHANNEL[channel.channel]}…`}
        disabled={Boolean(channel.blocked)}
      />
      {going.length ? (
        <div className="flex flex-wrap gap-2">
          {going.map((file, index) => (
            <span key={`${file.name}-${index}`} className="bg-muted inline-flex items-center gap-1 rounded-md pl-2">
              {file.name}
              <button type="button" className="inline-flex size-11 items-center justify-center" aria-label={`Убрать файл ${file.name}`} disabled={Boolean(busy)} onClick={() => setFiles(files.filter((_, at) => at !== index))}><XIcon className="size-4" /></button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="min-h-11" disabled={Boolean(busy) || Boolean(channel.blocked) || (!text.trim() && !going.length)} onClick={() => void send()}>{busy || "Отправить"}</Button>
        {takesFiles && !channel.blocked ? (
          <label className="hover:bg-accent focus-within:ring-ring inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md border px-3 text-sm focus-within:ring-2">
            <PaperclipIcon className="size-4" /> Файл
            <input type="file" className="sr-only" multiple accept="image/*,video/*,application/pdf" disabled={Boolean(busy)} onChange={(event) => { add(event.target.files); event.target.value = ""; }} />
          </label>
        ) : null}
        <span role="status" className={cn("text-sm", notice?.bad ? "text-destructive" : "text-muted-foreground")}>{notice?.text ?? (channel.contactId ? "После ответа Gene молчит 12 часов" : "")}</span>
      </div>
    </div>
  );
}
