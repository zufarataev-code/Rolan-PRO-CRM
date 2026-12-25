import Link from "next/link";
import { mailFolder, mailFolders, readAgenticMail } from "./service";

const labels = { inbox: "Входящие", sent: "Отправленные", archive: "Архив" };
const linkTo = (folder: string, id?: string) => "/crm/mail?" + new URLSearchParams({
  view: "agentic", folder, ...(id ? { inboxMessage: id } : {}),
});
const formatDate = (date: string) => Number.isFinite(Date.parse(date))
  ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" }).format(new Date(date))
  : "";

export async function AgenticMailPanel({ folder: requestedFolder, id }: { folder?: string; id?: string }) {
  const folder = mailFolder(requestedFolder);
  const result = await readAgenticMail(folder, id && id.length <= 256 ? id : undefined);
  return <section className="min-w-0 rounded-xl border bg-card p-4 text-card-foreground sm:p-6" aria-label="Agentic Inbox">
    <h2 className="text-xl font-semibold">Новая почта · info@rolan-pro.com</h2>
    <p className="mb-4 mt-1 text-sm text-muted-foreground">Доступ владельца. Пока только чтение; отправка и перенос Gmail не переключены.</p>
    <nav className="mb-4 flex flex-wrap gap-2" aria-label="Папки новой почты">
      {mailFolders.map(key => <Link key={key} href={linkTo(key)} className="rounded-lg border px-3 py-2 aria-[current=page]:bg-muted" aria-current={key === folder ? "page" : undefined}>{labels[key]}</Link>)}
    </nav>
    {result.status === "unconfigured" && <p>Подключение новой почты ещё не настроено. Текущая рабочая почта остаётся доступной.</p>}
    {result.status === "unavailable" && <p role="status">Новая почта недоступна. Это не означает, что папка пуста.</p>}
    {result.status === "list" && (result.messages.length ? <ul className="divide-y">
      {result.messages.map((message) => <li key={message.id}><Link className="block rounded p-3 hover:bg-muted" href={linkTo(folder, message.id)}>
        <span className={message.read ? "block break-words" : "block break-words font-semibold"}>{message.subject || "(Без темы)"}</span>
        <span className="block break-words text-sm text-muted-foreground">{message.sender} · {formatDate(message.date)}</span>
      </Link></li>)}
    </ul> : <p>В этой папке пока нет писем.</p>)}
    {result.status === "message" && <article className="min-w-0">
      <Link className="underline" href={linkTo(folder)}>Назад к списку</Link>
      <h3 className="mt-3 break-words text-lg font-semibold">{result.subject || "(Без темы)"}</h3>
      <p className="mb-3 break-words text-sm text-muted-foreground">{result.sender} · {formatDate(result.date)}</p>
      <div className="whitespace-pre-wrap break-words">{result.body.replace(/<[^>]*>/g, "").trim() || "(Нет текста)"}</div>
    </article>}
  </section>;
}
