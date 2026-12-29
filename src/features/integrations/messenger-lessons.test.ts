import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTIVE_KEY,
  handleLessonsRequest,
  judgeLesson,
  lessonsPrompt,
  mergeLessons,
  rollbackLessons,
  runDailyLearning,
  scrubPersonal,
  type LessonSet,
} from "../../../integrations/facebook-messenger-worker/src/lessons";
import { signCrmBody } from "../../../integrations/facebook-messenger-worker/src/crm";
import { lessonReportText } from "./messenger-lessons-core";

// Owner, 2026-12-28: «все боты… должны обучаться ежедневно». Prices and promises never change by themselves,
// and no client's personal details go into a lesson.
test("a lesson about prices or promises waits for the owner; one with personal details is dropped", () => {
  assert.equal(judgeLesson("Ask which rooms get the afternoon sun before talking about films."), "ok");
  assert.equal(judgeLesson("Tell them the smart film costs less than they think."), "owner");
  assert.equal(judgeLesson("Offer a discount when the customer hesitates."), "owner");
  assert.equal(judgeLesson("Promise installation by tomorrow."), "owner");
  assert.equal(judgeLesson("Say it is $12 per square foot."), "owner");
  assert.equal(judgeLesson("Call Maria back at 818-555-0100."), "drop");
  assert.equal(judgeLesson("Write to jane@example.com about the order."), "drop");
  assert.equal(judgeLesson("The client on 1234 Ventura Blvd wants privacy film."), "drop");
  assert.equal(judgeLesson(""), "drop");
  assert.equal(scrubPersonal("my number is +1 (818) 555-0100, mail a@b.co"), "my number is [phone], mail [email]");
});

test("the day's merge keeps old lessons, adds at most five, parks money lessons and lists what changed", () => {
  const current: LessonSet = {
    day: "2026-12-27",
    lessons: [
      { id: "a", text: "Greet by name when the customer gave one.", source: "chats", day: "2026-12-27" },
      { id: "b", text: "Ask about the view before the film.", source: "calls", day: "2026-12-27" },
    ],
    pending: [],
    added: [],
    removed: [],
  };
  const next = mergeLessons(current, {
    lessons: [
      { text: "Ask whether the glass is single or double pane.", source: "calls" },
      { text: "Mention that measurement is free.", source: "calls" },
      { text: "Explain the difference between smart and tint in one sentence.", source: "calls", about_money_or_promise: true },
      { text: "Call Bob at 818 555 0100.", source: "chats" },
      { text: "Ask about the view before the film.", source: "calls" },
    ],
    remove: ["Greet by name when the customer gave one."],
  }, "2026-12-28");
  assert.deepEqual(next.lessons.map((lesson) => lesson.text), [
    "Ask about the view before the film.",
    "Ask whether the glass is single or double pane.",
  ]);
  assert.deepEqual(next.pending.map((lesson) => lesson.text), [
    "Mention that measurement is free.",
    "Explain the difference between smart and tint in one sentence.",
  ]);
  assert.deepEqual(next.added, ["Ask whether the glass is single or double pane."]);
  assert.deepEqual(next.removed, ["Greet by name when the customer gave one."]);

  const many = mergeLessons(null, { lessons: Array.from({ length: 9 }, (_, index) => ({ text: `Lesson number ${"I".repeat(index + 1)}.` })) }, "2026-12-28");
  assert.equal(many.lessons.length, 5);
});

test("Gene's prompt carries only safe lessons, under the fixed rules", () => {
  const prompt = lessonsPrompt({
    day: "2026-12-28",
    lessons: [
      { id: "a", text: "Ask about the view before the film.", source: "calls", day: "2026-12-28" },
      // Hand-edited KV must not sneak a price past the check.
      { id: "b", text: "Say the price is low.", source: "calls", day: "2026-12-28" },
    ],
    pending: [{ id: "c", text: "Offer a discount.", source: "calls", day: "2026-12-28" }],
    added: [],
    removed: [],
  });
  assert.match(prompt, /never name a price, always say yes to a call, and stop writing after «stop»/);
  assert.match(prompt, /- Ask about the view before the film\./);
  assert.doesNotMatch(prompt, /price is low|discount/);
  assert.equal(lessonsPrompt(null), "");
});

function fakeEnv(initial: Record<string, string> = {}) {
  const kv = new Map<string, string>(Object.entries(initial));
  const puts: string[] = [];
  return {
    kv,
    puts,
    env: {
      ANTHROPIC_API_KEY: "k",
      ROLANPRO_CRM_URL: "https://crm.test",
      ROLANPRO_CRM_SHARED_SECRET: "01234567890123456789012345678901",
      CHAT: {
        async get(key: string) { return kv.get(key) ?? null; },
        async put(key: string, value: string) { puts.push(key); kv.set(key, value); },
        async list({ prefix }: { prefix: string }) {
          return { keys: [...kv.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })), list_complete: true };
        },
      },
    },
  };
}

test("the daily run learns from Danil's call lessons and chats, keeps a snapshot per day, reports, and can be rolled back", async () => {
  const now = new Date("2026-12-29T11:00:00Z");
  const { env, kv, puts } = fakeEnv({
    "messenger:1": JSON.stringify({
      updated: "2026-12-29T02:00:00Z",
      history: [
        { role: "user", content: "hi, I'm Jane, 818-555-0100, how much is tint?" },
        { role: "assistant", content: "Hi Jane! Which rooms get the most sun?" },
      ],
    }),
    "messenger:2": JSON.stringify({ updated: "2026-12-01T02:00:00Z", history: [{ role: "user", content: "old" }, { role: "assistant", content: "old" }] }),
  });
  const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(init.body) : {};
    seen.push({ url, body });
    if (url.endsWith("/call-lessons")) {
      // The pack of PR 1061 (docs/CALL_LESSONS.md), version 1.
      return new Response(JSON.stringify({ data: {
        version: 1, since: "2026-12-28T11:00:00.000Z", until: "2026-12-29T11:00:00.000Z", extensions: ["100"],
        callsReviewed: 2, costCents: 4.1,
        lessons: [
          { kind: "answer", question: "How long does the install take?", answer: "An office is done in one day, no dust.", score: 9, callId: "pbx-secret-1", at: "2026-12-28T18:00:00.000Z" },
          { kind: "objection", question: "Is it cheaper elsewhere?", answer: "Danil held the price until the measurement visit.", score: 7, callId: "pbx-secret-2", at: "2026-12-28T19:00:00.000Z" },
          { kind: "rumour", question: "?", answer: "Not a kind the pack knows.", score: 5, callId: "pbx-secret-3", at: "2026-12-28T20:00:00.000Z" },
        ],
      } }), { status: 200 });
    }
    if (url.endsWith("/lessons-report")) return new Response(JSON.stringify({ data: { notified: 1 } }), { status: 200 });
    return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify({
      lessons: [
        { text: "Ask which rooms get the sun before naming any film.", source: "chats" },
        { text: "Hold the price until the measurement.", source: "calls", about_money_or_promise: true },
      ],
    }) }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const result = await runDailyLearning(env as never, now);
    assert.equal(result.day, "2026-12-29");
    assert.deepEqual(puts, ["lessons:2026-12-29", ACTIVE_KEY]);

    const model = seen.find((call) => call.url.includes("api.anthropic.com"))!;
    const input = JSON.stringify(model.body.messages);
    assert.doesNotMatch(input, /818-555-0100/, "a phone never reaches the model");
    assert.doesNotMatch(input, /\bold\b/, "only yesterday's chats are read");
    assert.match(input, /An office is done in one day/);
    assert.doesNotMatch(input, /pbx-secret|2026-12-28T18/, "the call id and time stay in the Worker");
    assert.doesNotMatch(input, /rumour/, "an unknown kind is left out");
    const sent = JSON.parse(String((model.body.messages as Array<{ content: string }>)[0].content)) as { call_lessons: Array<{ kind: string; money_or_promise: boolean }> };
    assert.deepEqual(sent.call_lessons.map((lesson) => [lesson.kind, lesson.money_or_promise]), [["answer", false], ["objection", true]],
      "a call lesson about the price is marked, so what Gene learns from it waits for the owner");
    const pack = seen.find((call) => call.url.endsWith("/call-lessons"))!.body;
    assert.equal(pack.since, "2026-12-28T11:00:00.000Z");

    const report = seen.find((call) => call.url.endsWith("/lessons-report"))!.body;
    assert.deepEqual(report.added, ["Ask which rooms get the sun before naming any film."]);
    assert.deepEqual(report.pending, ["Hold the price until the measurement."]);

    const active = JSON.parse(kv.get(ACTIVE_KEY)!) as LessonSet;
    assert.deepEqual(active.lessons.map((lesson) => lesson.text), ["Ask which rooms get the sun before naming any film."]);

    // A second run the same day changes nothing.
    assert.equal((await runDailyLearning(env as never, now)).skipped, "already_ran");

    // Undo: yesterday's set comes back with one write.
    kv.set("lessons:2026-12-28", JSON.stringify({ day: "2026-12-28", lessons: [], pending: [], added: [], removed: [] }));
    const restored = await rollbackLessons(env as never, "2026-12-28");
    assert.equal(restored.lessons.length, 0);
    assert.equal(JSON.parse(kv.get(ACTIVE_KEY)!).day, "2026-12-28");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the CRM's look at the lessons needs the shared-secret signature", async () => {
  const { env } = fakeEnv({ [ACTIVE_KEY]: JSON.stringify({ day: "2026-12-28", lessons: [], pending: [], added: [], removed: [] }) });
  const body = JSON.stringify({ action: "list" });
  const unsigned = await handleLessonsRequest(new Request("https://bot.test/crm/lessons", { method: "POST", body }), env as never);
  assert.equal(unsigned.status, 403);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = await signCrmBody(body, timestamp, env.ROLANPRO_CRM_SHARED_SECRET);
  const signed = await handleLessonsRequest(new Request("https://bot.test/crm/lessons", {
    method: "POST", body, headers: { "x-rolanpro-timestamp": timestamp, "x-rolanpro-signature": signature },
  }), env as never);
  assert.equal(signed.status, 200);
  assert.equal((await signed.json() as { data: LessonSet }).data.day, "2026-12-28");
});

test("a call-lessons pack that is missing or of another version teaches nothing, and the chats still teach", async () => {
  const now = new Date("2026-12-30T11:00:00Z");
  for (const answer of [
    new Response(JSON.stringify({ data: null, errors: [{ code: "not_found" }] }), { status: 404 }),
    new Response(JSON.stringify({ data: { version: 2, lessons: [{ kind: "answer", question: "q", answer: "Some new shape of lesson." }] } }), { status: 200 }),
  ]) {
    const { env } = fakeEnv({
      "messenger:1": JSON.stringify({ updated: "2026-12-30T02:00:00Z", history: [{ role: "user", content: "do you do cars?" }, { role: "assistant", content: "We do homes and offices." }] }),
    });
    let modelInput = "";
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
      const url = String(input);
      if (url.endsWith("/call-lessons")) return answer.clone();
      if (url.endsWith("/lessons-report")) return new Response(JSON.stringify({ data: { notified: 1 } }), { status: 200 });
      modelInput = init?.body ?? "";
      return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ lessons: [{ text: "Say early that Rolan PRO does homes and offices.", source: "chats" }] }) }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const result = await runDailyLearning(env as never, now);
      assert.deepEqual(result.added, ["Say early that Rolan PRO does homes and offices."]);
      assert.match(modelInput, /\\"call_lessons\\":\[\]/);
    } finally {
      globalThis.fetch = realFetch;
    }
  }
});

test("the owner's bell line says what Gene learned and what waits for him", () => {
  const bell = lessonReportText({ day: "2026-12-28", added: ["Ask about the view."], removed: [], pending: ["Hold the price."] });
  assert.match(bell!.title, /Gene выучил за 2026-12-28: \+1, −0/);
  assert.match(bell!.message, /Ждут вас/);
  assert.equal(lessonReportText({ day: "2026-12-28", added: [], removed: [], pending: [] }), null);
});
