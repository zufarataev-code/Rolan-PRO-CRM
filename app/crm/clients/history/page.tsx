"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { HistoryReport } from "@/features/client-history/report";
import { isHistory, maxBytes } from "@/features/client-history/validate";
import type { History } from "@/features/client-history/economics";
import "@/features/client-history/report.css";

const endpoint = "/api/v1/crm-ui/clients/history";
export default function HistoryPage() {
  const { data, error, loading, reload } = useCrmData<{ snapshot: History | null; revision: number }>(
    endpoint,
  );
  const [preview, setPreview] = useState<History | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return loading ? <LoadingBlock /> : <LoadError message={error} />;
  const report = preview || data.snapshot;
  const contact =
    typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("contact") || "";
  const project = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("project") || "";
  async function read(file: File) {
    setBusy(true);
    setMessage("");
    setPreview(null);
    try {
      if (file.size > maxBytes) throw new Error();
      const snapshot = JSON.parse(await file.text());
      if (!isHistory(snapshot)) throw new Error();
      setPreview(snapshot);
    } catch {
      setMessage("Нужен файл истории JSON до 4 МБ. Проверьте формат, уникальность счетов и площади.");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!preview || !data || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", revision: data.revision, snapshot: preview }),
      });
      const answer = await res.json();
      if (!res.ok) {
        setMessage(answer.errors?.[0]?.message || "Не удалось сохранить историю.");
        return;
      }
      setPreview(null);
      await reload();
      setMessage("История сохранена отдельно от платежей, зарплат и рабочих заказов.");
    } catch {
      setMessage("Не удалось проверить сохранение. Обновите страницу.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <Link href="/crm/clients">← Клиенты</Link>
        <label>
          Открыть историю JSON{" "}
          <input
            disabled={busy || loading}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void read(file);
            }}
          />
        </label>
        {preview && (
          <>
            <Button disabled={busy || loading} onClick={save}>
              {data.revision ? "Заменить отчёт владельца" : "Сохранить отчёт владельца"}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setMessage("");
              }}
            >
              Отменить
            </Button>
          </>
        )}
      </div>
      <p role="status" className="mb-2">
        {message}
      </p>
      {preview && (
        <p className="mb-4">
          Предпросмотр на {preview.asOf}, записей {preview.rows.length}.{" "}
          {data.snapshot
            ? "Сохранение заменит предыдущий отчёт на " +
              data.snapshot.asOf +
              " (" +
              data.snapshot.rows.length +
              " записей). "
            : ""}
          Сохранится исходный файл. Изменения ставок действуют до закрытия страницы.
        </p>
      )}
      {report ? (
        <HistoryReport key={preview ? "local" : data.revision} data={report} contact={contact} project={project} />
      ) : (
        <p>
          Откройте файл истории Rolan PRO. Сначала можно проверить клиентов, суммы и пометки. После сохранения
          отчёт будет доступен только владельцу. Загрузка не проводит расходы и не меняет рабочие заказы.
        </p>
      )}
    </>
  );
}
