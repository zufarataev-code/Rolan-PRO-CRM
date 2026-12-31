"use client";

import { useState } from "react";
import { DownloadCloudIcon, FileTextIcon, PlayIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { dateTime } from "@/features/crm-shell/format";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { useCrmPeriod } from "@/features/crm-shell/period-filter";
import { projectPeriodRange } from "@/features/crm-shell/project-period";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import type { CallAnalysis } from "@/features/zadarma/call-analysis-core";
import { durationLabel } from "@/features/zadarma/lead-calls-core";
import { teamCallQuery, type TeamCallRow } from "@/features/zadarma/team-calls-core";

type SyncState = { lastSuccessAt: string | null; lastError: string; backfilledFrom: string | null; backfillDone: boolean; running: boolean };

type TeamCallsData = {
  zadarma: boolean;
  sync?: SyncState;
  people: { extension: string; who: string }[];
  totals: { extension: string; who: string; calls: number; talks: number; seconds: number }[];
  total: number;
  items: TeamCallRow[];
};

type Review = { analysis: CallAnalysis | null; transcript: string | null };

async function api<T>(path: string, init?: RequestInit): Promise<{ data: T | null; error: string }> {
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init });
    const body = (await response.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
    if (!response.ok || !body?.data) return { data: null, error: body?.errors?.[0]?.message || "Не удалось выполнить действие." };
    return { data: body.data, error: "" };
  } catch {
    return { data: null, error: "Сервер не ответил. Проверьте связь и попробуйте ещё раз." };
  }
}

/** One call: who, with whom, result; the recording plays here, and the owner asks for its transcript and review. */
function TeamCall({ row }: { row: TeamCallRow }) {
  const [audio, setAudio] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState<"" | "play" | "review">("");
  const [error, setError] = useState("");
  const id = encodeURIComponent(row.pbxCallId);

  const play = async () => {
    if (busy) return;
    setBusy("play");
    setError("");
    const { data, error: problem } = await api<{ url: string }>(`/api/v1/integrations/zadarma/recording/${id}`);
    setBusy("");
    if (data?.url) setAudio(data.url);
    else setError(problem);
  };

  // A stored review opens at once; a new one downloads the recording, turns it into text and reviews it.
  const showReview = async () => {
    if (busy) return;
    setBusy("review");
    setError("");
    const stored = row.reviewed ? await api<Review>(`/api/v1/integrations/zadarma/analyze/${id}`) : { data: null, error: "" };
    const result = stored.data?.analysis
      ? stored
      : await api<Review>(`/api/v1/integrations/zadarma/analyze/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy("");
    if (result.data) setReview(result.data);
    else setError(result.error);
  };

  const analysis = review?.analysis;
  return (
    <div className="border-b py-2.5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="text-muted-foreground text-xs">{dateTime(row.at)}</span>
        <span className="text-xs">{row.direction === "incoming" ? "← входящий" : "→ исходящий"}</span>
        <b>{row.who || "Без внутреннего номера"}</b>
        <span className="text-muted-foreground">·</span>
        <span>{row.client || row.phone}</span>
        {row.client ? <span className="text-muted-foreground text-xs">{row.phone}</span> : null}
        <span className="font-medium">· {row.result}</span>
        <span className="ml-auto flex gap-1">
          {row.recorded ? (
            <Button size="sm" variant="ghost" className="h-8" disabled={Boolean(busy)} onClick={() => void play()}>
              {busy === "play" ? <Spinner /> : <PlayIcon />} Запись
            </Button>
          ) : null}
          {row.recorded && row.durationSeconds > 0 ? (
            <Button size="sm" variant="ghost" className="h-8" disabled={Boolean(busy)} onClick={() => void showReview()}>
              {busy === "review" ? <Spinner /> : <FileTextIcon />} {row.reviewed || review ? "Разбор" : "Расшифровать"}
            </Button>
          ) : null}
        </span>
      </div>
      {row.summary && !review ? (
        <p className="text-muted-foreground mt-1 text-xs">
          {[row.score ? `Оценка ${row.score}/10` : "", row.clientMood ? `Клиент: ${row.clientMood}` : "", row.nextStepAgreed === false ? "Следующий шаг не назначен" : ""].filter(Boolean).join(" · ")}
          {row.score || row.clientMood || row.nextStepAgreed === false ? " — " : ""}
          {row.summary}
        </p>
      ) : null}
      {audio ? <audio className="mt-2 w-full" controls autoPlay src={audio} /> : null}
      {error ? <p className="text-destructive mt-1 text-xs">{error}</p> : null}
      {review ? (
        <div className="bg-muted/50 mt-2 grid gap-2 rounded-lg p-3 text-sm">
          {analysis ? (
            <>
              <p>{analysis.summary}</p>
              <p className="text-xs">
                {[analysis.score ? `Оценка ${analysis.score}/10` : "", analysis.clientMood ? `Клиент: ${analysis.clientMood}` : "", analysis.nextStepAgreed === true ? "Следующий шаг назначен" : analysis.nextStepAgreed === false ? "Следующий шаг не назначен" : ""].filter(Boolean).join(" · ")}
              </p>
              {analysis.promises?.length ? (
                <div>
                  <b className="text-xs">Пообещал клиенту</b>
                  <ul className="list-disc pl-5">{analysis.promises.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              ) : null}
              {analysis.mistakes.length ? (
                <div>
                  <b className="text-xs">Ошибки</b>
                  <ul className="list-disc pl-5">{analysis.mistakes.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              ) : null}
              {analysis.strengths.length ? (
                <div>
                  <b className="text-xs">Хорошо</b>
                  <ul className="list-disc pl-5">{analysis.strengths.map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              ) : null}
              {analysis.nextStep ? <p><b className="text-xs">Следующий шаг: </b>{analysis.nextStep}</p> : null}
            </>
          ) : null}
          {review.transcript ? (
            <details>
              <summary className="text-muted-foreground cursor-pointer text-xs">Расшифровка разговора</summary>
              <p className="mt-1 whitespace-pre-wrap">{review.transcript}</p>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const NO_ROWS: never[] = [];

/** One quiet line under the header: when the calls were last read from Zadarma and whether the older ones are in. */
export function syncLine(sync: SyncState | undefined, note: string) {
  if (note) return note;
  if (!sync) return "";
  if (sync.lastError && !sync.lastSuccessAt) return `Zadarma пока не отдала звонки: ${sync.lastError}`;
  if (!sync.lastSuccessAt) return "Звонки подтягиваются из Zadarma каждые 10 минут, первый раз через пару минут после запуска CRM.";
  const older = sync.backfillDone ? "звонки за 3 месяца уже здесь" : "старые звонки за 3 месяца подтягиваются по месяцу";
  return `Звонки подтягиваются из Zadarma каждые 10 минут, последний раз ${dateTime(sync.lastSuccessAt)}; ${older}.`;
}

/**
 * «Звонки команды» (Owner, 2026-12-19): «мне нужно контролировать сотрудников, о чём они говорят». Every call
 * that went through Zadarma on 424: who talked, with which client, how long; the recording, its transcript and a
 * Russian review of how the employee talked. Owner only.
 */
export function TeamCalls() {
  // The calls are counted by the server, so the hook only keeps the choice; the page opens on this week.
  const { choice, setChoice } = useCrmPeriod<never>("team-calls", NO_ROWS, () => null, { unit: "week", offset: 0 });
  const [extension, setExtension] = useState("");
  const query = `/api/v1/integrations/zadarma/team-calls${teamCallQuery(projectPeriodRange(choice.unit, choice.offset), extension)}`;
  const { data, error, loading, reload } = useCrmData<TeamCallsData>(query);
  const [pulling, setPulling] = useState(false);
  const [pullNote, setPullNote] = useState("");

  // Calls come from Zadarma on their own every ten minutes; the button reads the newest ones right now.
  const pull = async () => {
    if (pulling) return;
    setPulling(true);
    setPullNote("");
    const { data: result, error: problem } = await api<{ added: number; updated: number }>("/api/v1/integrations/zadarma/sync", { method: "POST" });
    setPulling(false);
    if (result) {
      setPullNote(result.added ? `Новых звонков из Zadarma: ${result.added}.` : "Новых звонков в Zadarma нет.");
      reload();
    } else setPullNote(`Zadarma не ответила: ${problem}`);
  };

  return (
    <div>
      <PageHeader title="Звонки команды" sub="Кто с кем говорил, записи и разбор разговоров" loading={loading} onReload={reload} />
      <PeriodBar value={choice} onChange={setChoice} label="Звонок" count={data?.total ?? null} />
      <div className="mx-auto w-full max-w-5xl px-4">
        <div className="mb-3 flex flex-wrap gap-2">
          <select className="bg-card h-9 min-w-0 flex-1 rounded-lg border px-2 text-sm" aria-label="Сотрудник" value={extension} onChange={(event) => setExtension(event.target.value)}>
            <option value="">Все сотрудники</option>
            {data?.people.map((person) => <option key={person.extension} value={person.extension}>{`${person.who} (вн. ${person.extension})`}</option>)}
          </select>
          {data?.zadarma ? (
            <Button type="button" variant="outline" className="h-9" disabled={pulling} onClick={pull}>
              {pulling ? <Spinner /> : <DownloadCloudIcon />} Обновить из Zadarma
            </Button>
          ) : null}
        </div>
        {data?.zadarma && syncLine(data.sync, pullNote) ? <p className="text-muted-foreground mb-3 text-xs" data-zadarma-sync>{syncLine(data.sync, pullNote)}</p> : null}
        <LoadError message={error} />
        {data && !data.zadarma ? (
          <p className="text-warning mb-3 text-sm font-medium">Zadarma ещё не подключена к CRM: звонки появятся здесь, когда ключи будут на сервере.</p>
        ) : null}
        {loading && !data ? <LoadingBlock /> : null}
        {data?.totals.length ? (
          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            {data.totals.map((person) => (
              <Card key={person.extension} className="py-3">
                <CardContent className="px-3 text-sm">
                  <b>{person.who}</b>
                  <div className="text-muted-foreground text-xs">
                    {`Звонков ${person.calls} · разговоров ${person.talks} · ${durationLabel(person.seconds)} разговора`}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}
        {data ? (
          <Card className="py-2">
            <CardContent className="px-4">
              {data.total > data.items.length ? (
                <p className="text-muted-foreground border-b py-2 text-xs">{`Показаны последние ${data.items.length} из ${data.total} звонков за период. Итоги сверху — по всем.`}</p>
              ) : null}
              {data.items.length ? data.items.map((row) => <TeamCall key={row.pbxCallId} row={row} />) : <p className="text-muted-foreground py-6 text-center text-sm">За этот период звонков нет.</p>}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
