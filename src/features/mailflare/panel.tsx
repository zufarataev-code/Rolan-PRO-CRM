import Link from "next/link";

import { mailflareOrigin, readMailflareInbox } from "./service";

const date = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Los_Angeles",
});

export async function MailflarePanel({ query }: { query: string }) {
  const origin = mailflareOrigin();
  const result = await readMailflareInbox(query);
  return (
    <section className="mx-auto max-w-5xl space-y-4 rounded-xl border bg-background p-4 text-foreground sm:p-6">
      <Link className="underline" href="/crm/mail">Назад к рабочей почте</Link>
      <h1 className="text-xl font-semibold">Mailflare · пилот</h1>
      <p>Недавние полученные письма из тестового ящика, включая архив. Ответы, вложения и файлы открываются в Mailflare.</p>
      {origin && (
        <div className="flex flex-wrap gap-4">
          <a className="underline" href={new URL("/inbox", origin).href} target="_blank" rel="noreferrer">Открыть Mailflare</a>
          <a className="underline" href={new URL("/drive", origin).href} target="_blank" rel="noreferrer">Открыть Mailflare Drive</a>
        </div>
      )}
      {result.status === "not-configured" ? <p>Тестовый ящик пока не подключён.</p> : (
        <form method="get" action="/crm/mail" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value="mailflare" />
          <label className="grid grow gap-1">Поиск по тестовому ящику
            <input className="rounded-md border bg-background px-3 py-2" name="q" type="search" maxLength={200} defaultValue={query} />
          </label>
          <button className="rounded-md border px-3 py-2" type="submit">Найти</button>
        </form>
      )}
      {result.status === "unavailable" && <p role="status">Не удалось прочитать тестовый ящик. Откройте Mailflare напрямую или попробуйте позже.</p>}
      {result.status === "ok" && (
        result.messages.length === 0 ? <p>{query ? "По запросу писем не найдено." : "Во входящих пока нет писем."}</p> :
          <ul className="divide-y rounded-md border">
            {result.messages.map((message) => (
              <li key={message.id} className="space-y-1 break-words p-3">
                <p className="font-semibold">{message.subject || "Без темы"}</p>
                <p className="text-muted-foreground">{message.from || "Отправитель не указан"}</p>
                {message.createdAt && <time className="text-muted-foreground" dateTime={message.createdAt}>{date.format(new Date(message.createdAt))}</time>}
              </li>
            ))}
          </ul>
      )}
    </section>
  );
}
