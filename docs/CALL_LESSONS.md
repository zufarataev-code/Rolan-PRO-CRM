# Уроки из звонков для бота в Facebook

Owner, 2026-12-28: «Бот должен учиться на разговорах Данила… обучать того бота, кто сейчас на Фейсбуке ведет переписку. Чтобы он изучал продукт… обучаться ежедневно».

## Откуда берутся уроки

Every recorded call of 30 seconds or more is reviewed by itself (`src/features/zadarma/auto-review.ts`). Each review now also returns up to six lessons for the Messenger bot:

| kind | what it is |
| --- | --- |
| `product` | a fact about a film or the service |
| `answer` | a client's question and how Danil answered it |
| `objection` | a doubt and how it was handled |
| `phrase` | wording that moved the call on |
| `avoid` | what not to do |

The model is told not to put names, phones, addresses, e-mails, client company names, prices or amounts into a lesson, and `scrubLessonText` cuts e-mails, links, phone numbers, street addresses and amounts of money out of every lesson anyway, once when the review is stored and again when the pack is built. Transcripts never leave the CRM through this route.

Each review also stores what it cost (`analysis.usage`: model, input and output tokens, cents), so the real price per call is visible.

## How the bot takes them

`POST /api/integrations/facebook-messenger/call-lessons`, signed with the same `x-rolanpro-timestamp` / `x-rolanpro-signature` scheme as the bot's other CRM calls (`ROLANPRO_CRM_SHARED_SECRET`).

Body: `{ "since": "2026-12-27T20:00:00Z" }` (optional; the last 24 hours by default, never more than 7 days back).

Answer (`data`):

```json
{
  "version": 1,
  "since": "2026-12-27T20:00:00.000Z",
  "until": "2026-12-28T20:00:00.000Z",
  "extensions": ["100"],
  "callsReviewed": 6,
  "costCents": 14.2,
  "lessons": [
    { "kind": "answer", "question": "Сколько длится монтаж?", "answer": "Обычный офис клеим за один день, без пыли.", "score": 9, "callId": "…", "at": "2026-12-28T18:00:00.000Z" }
  ]
}
```

Lessons come from Danil's extension `100` only, unless `ZADARMA_LESSON_EXTENSIONS` lists others. Calls inside the team (the other side is an internal number, a phone on a staff card in the CRM, or a number in `ZADARMA_TEAM_PHONES`) get no automatic paid review and never give lessons. Better calls come first, repeats are dropped, at most 60 lessons a pack. The bot decides what it keeps; prices and promises to clients are never changed by the bot itself.
