// Pure helpers for the Russian review of a recorded cold call.
// No network or database access here, so the prompt and the parser are unit-tested.

export type CallAnalysisTagOption = { id: string; label: string };

export type CallAnalysis = {
  summary: string;
  mistakes: string[];
  strengths: string[];
  tagId: string | null;
  tagLabel: string | null;
  nextStep: string;
  score: number | null;
  /** Owner, 2026-12-19: «нужно, чтобы ты слушал и давал мне анализ» — what the employee promised the client. */
  promises?: string[];
  /** How the client sounded, in a few words. */
  clientMood?: string;
  /** Whether the call ended with a concrete next step (a date, a measurement, a sent price); null when unclear. */
  nextStepAgreed?: boolean | null;
};

const MAX_TRANSCRIPT_CHARS = 28_000;
const DEFAULT_TAGS: CallAnalysisTagOption[] = [
  { id: "hot", label: "Горячий" },
  { id: "warm", label: "Тёплый" },
  { id: "cold", label: "Холодный" },
];

export function normalizeAnalysisTags(value: unknown): CallAnalysisTagOption[] {
  if (!Array.isArray(value)) return DEFAULT_TAGS;
  const tags = value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const id = String(record.id ?? "").trim().slice(0, 40);
      const label = String(record.label ?? "").trim().slice(0, 40);
      return id && label ? { id, label } : null;
    })
    .filter((item): item is CallAnalysisTagOption => Boolean(item))
    .slice(0, 20);
  return tags.length ? tags : DEFAULT_TAGS;
}

export const CALL_ANALYSIS_SYSTEM_PROMPT = [
  "Ты руководитель отдела продаж компании Rolan PRO (Лос-Анджелес): тонировка и плёнки для стёкол — smart-плёнка, защитная, солнцезащитная, декоративная.",
  "Менеджер говорит с клиентами по телефону: холодные B2B-звонки компаниям (офисы, рестораны, магазины, застройщики), звонки по заявкам с сайта и рекламы, входящие звонки клиентов. Разговор обычно на английском.",
  "Владелец не говорит по-английски. Твоя задача — честно и коротко разобрать звонок НА РУССКОМ языке, чтобы владелец мог контролировать менеджера.",
  "Оценивай только то, что есть в расшифровке. Не выдумывай. Если запись пустая, это автоответчик или гудки — так и скажи.",
  "Ответ строго одним JSON-объектом без пояснений и без markdown.",
].join("\n");

export function buildCallAnalysisPrompt(input: {
  transcript: string;
  direction?: string | null;
  durationSeconds?: number | null;
  tags?: CallAnalysisTagOption[];
}) {
  const tags = input.tags?.length ? input.tags : DEFAULT_TAGS;
  const transcript = input.transcript.trim().slice(0, MAX_TRANSCRIPT_CHARS);
  const duration = Math.max(0, Math.round(Number(input.durationSeconds) || 0));
  return [
    `Направление звонка: ${input.direction === "incoming" ? "входящий" : "исходящий"}. Длительность: ${duration} сек.`,
    `Доступные теги (выбери один id): ${tags.map((tag) => `${tag.id} = «${tag.label}»`).join(", ")}.`,
    "Верни JSON с полями:",
    '{"summary": "2–4 предложения по-русски: с кем говорил, что выяснил, чем закончилось",',
    ' "mistakes": ["конкретные ошибки менеджера по-русски, до 5 пунктов; пустой массив если ошибок нет"],',
    ' "strengths": ["что менеджер сделал хорошо, до 3 пунктов"],',
    ' "tag": "id тега из списка выше: насколько клиент горячий",',
    ' "next_step": "что сделать дальше, одно предложение по-русски",',
    ' "promises": ["что менеджер пообещал клиенту (цену, срок, перезвонить, прислать КП), до 5 пунктов; пустой массив если ничего"],',
    ' "client_mood": "настроение клиента в 2–5 словах по-русски",',
    ' "next_step_agreed": "true если договорились о конкретном следующем шаге (дата, замер, отправка цены), false если звонок закончился без него",',
    ' "score": "оценка работы менеджера от 1 до 10 (число)"}',
    "",
    "Расшифровка звонка:",
    '"""',
    transcript || "(пусто)",
    '"""',
  ].join("\n");
}

function extractJsonObject(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = fenced ? fenced[1] : text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(source.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function cleanText(value: unknown, max = 800) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function cleanList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => cleanText(item, 300)).filter(Boolean).slice(0, limit);
}

function agreed(value: unknown) {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return null;
}

export function parseCallAnalysis(text: string, tags: CallAnalysisTagOption[] = DEFAULT_TAGS): CallAnalysis {
  const data = extractJsonObject(text);
  if (!data) throw new Error("AI review is not valid JSON.");
  const summary = cleanText(data.summary, 1200);
  if (!summary) throw new Error("AI review has no summary.");
  const rawTag = cleanText(data.tag, 40).toLowerCase();
  const tag = tags.find((item) => item.id.toLowerCase() === rawTag || item.label.toLowerCase() === rawTag) ?? null;
  const rawScore = Number(data.score);
  const score = Number.isFinite(rawScore) ? Math.min(10, Math.max(1, Math.round(rawScore))) : null;
  return {
    summary,
    mistakes: cleanList(data.mistakes, 5),
    strengths: cleanList(data.strengths, 3),
    tagId: tag?.id ?? null,
    tagLabel: tag?.label ?? null,
    nextStep: cleanText(data.next_step ?? data.nextStep, 400),
    score,
    promises: cleanList(data.promises, 5),
    clientMood: cleanText(data.client_mood ?? data.clientMood, 80),
    nextStepAgreed: agreed(data.next_step_agreed ?? data.nextStepAgreed),
  };
}
