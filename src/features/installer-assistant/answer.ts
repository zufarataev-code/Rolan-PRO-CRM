import { requestAnthropicMessage, resolveAnthropicModel, type AnthropicApiRequest } from "@/lib/anthropic/client";
import { installerHelperContext, installerHelperPrompt, notInstallersMatter, plainInstallerAnswer, safeInstallerAnswer, TO_ZUFAR } from "./scope";

type Turn = { role: "user" | "assistant"; content: string };
type Ask = (request: AnthropicApiRequest) => Promise<string>;

function claude(): Ask | null {
  const key = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  return key.startsWith("sk-ant-") ? (request) => requestAnthropicMessage(key, request) : null;
}

/** The talk so far comes from the phone, so it is checked again: a closed question and its answer are left out. */
export function cleanHistory(value: unknown, colleagues: readonly string[]): Turn[] {
  const turns: Turn[] = [];
  let skip = false;
  for (const item of Array.isArray(value) ? value.slice(-8) : []) {
    const role = item?.role === "user" ? "user" : item?.role === "assistant" ? "assistant" : null;
    const content = typeof item?.text === "string" ? item.text.trim().slice(0, 600) : "";
    if (!role || !content) continue;
    if (role === "user") skip = notInstallersMatter(content, colleagues);
    // The talk opens with a question and the two sides take turns, as the model expects.
    if (skip || (turns.at(-1)?.role ?? "assistant") === role) continue;
    turns.push({ role, content });
  }
  if (turns.at(-1)?.role === "user") turns.pop();
  return turns;
}

export async function answerInstaller(input: {
  question: string; history?: unknown; name: string; colleagues: readonly string[];
  load: () => Promise<Pick<Parameters<typeof installerHelperContext>[0], "day" | "cabinet"> | null>;
  ask?: Ask | null;
}) {
  if (notInstallersMatter(input.question, input.colleagues)) return TO_ZUFAR;
  const own = await input.load();
  if (!own) return null;
  const context = installerHelperContext({ name: input.name, ...own });
  const ask = input.ask === undefined ? claude() : input.ask;
  if (!ask) return plainInstallerAnswer(input.question, context);
  try {
    const answer = await ask({
      model: resolveAnthropicModel(process.env.ANTHROPIC_DEFAULT_MODEL), max_tokens: 500, system: installerHelperPrompt(context),
      messages: [...cleanHistory(input.history, input.colleagues), { role: "user", content: input.question }],
    });
    return safeInstallerAnswer(answer, context, input.colleagues);
  } catch (error) {
    console.error("[installer-assistant] model is not available", error);
    return plainInstallerAnswer(input.question, context);
  }
}
