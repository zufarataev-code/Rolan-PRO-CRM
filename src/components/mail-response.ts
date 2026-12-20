type Letter = {
  id: string; thread_id: string; sent_at: string; direction: "inbound" | "outbound";
  sender_email: string | null; subject: string; snippet: string;
  label_ids: string[]; legacy_order_id: string | null;
};

export const palette = {
  "Лид": "#166534", "Клиент": "#1d4ed8", "Поставщик": "#7e22ce",
  "Рассылка": "#475569", "Спам": "#374151", "Жалоба": "#b91c1c",
  "Письмо": "#0f766e", "Ждёт": "#936000", "Задержка": "#b45309", "Просрочено": "#b91c1c",
};
export type Kind = keyof typeof palette;

export function classify(m: Letter, labels: Map<string,string>): Kind {
  const ids = m.label_ids;
  const tags = ids.map(id => labels.get(id)).join(" ");
  if (ids.includes("SPAM") || /спам|\bspam\b/i.test(tags)) return "Спам";
  if (/жалоб|претензи|complaint|damaged|unhappy/i.test(m.subject + " " + m.snippet)) return "Жалоба";
  if (/поставщик|подрядчик|supplier|vendor/i.test(tags)) return "Поставщик";
  if (m.legacy_order_id || /клиент|customer|client/i.test(tags)) return "Клиент";
  if (ids.some(id => ["CATEGORY_PROMOTIONS","CATEGORY_SOCIAL","CATEGORY_UPDATES"].includes(id)) ||
      /no.?reply|notifications?|newsletter|marketing|mailer-daemon/i.test(m.sender_email || "")) return "Рассылка";
  if (/лид|lead/i.test(tags) || /estimate|quotation|quote|pricing|сколько стоит|замер|расч[её]т/i.test(m.subject + " " + m.snippet)) return "Лид";
  return "Письмо";
}

const pacific = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function wall(ms: number) {
  const parts = Object.fromEntries(pacific.formatToParts(ms).map(p => [p.type, Number(p.value)]));
  return { day: Date.UTC(parts.year, parts.month-1, parts.day), minutes: parts.hour*60 + parts.minute };
}
export function elapsed(start: number, end: number, holidays: string[]) {
  if (!(end > start)) return 0;
  const a = wall(start), b = wall(end);
  let minutes = 0;
  for (let day=a.day; day<=b.day; day+=86400000) {
    const date = new Date(day);
    if ([0,6].includes(date.getUTCDay()) || holidays.includes(date.toISOString().slice(0,10))) continue;
    const from = day === a.day ? Math.max(480,a.minutes) : 480;
    const to = day === b.day ? Math.min(1080,b.minutes) : 1080;
    minutes += Math.max(0,to-from);
  }
  return minutes;
}

// Keep the first unanswered timestamp even when a client follows up.
export function review<T extends Letter>(letters: T[], labels: Map<string,string>, now: number, limits: number[], holidays: string[]) {
  const pending = new Map<string,{ first:number; last:T }>();
  const replies: number[] = [];
  for (const m of [...letters].sort((a,b)=>Date.parse(a.sent_at)-Date.parse(b.sent_at))) {
    const t = Date.parse(m.sent_at);
    if (!Number.isFinite(t) || t>now || m.label_ids.some(id=>["DRAFT","TRASH","SPAM"].includes(id))) continue;
    const thread = m.thread_id || m.id;
    const old = pending.get(thread);
    if (m.direction === "outbound") {
      if (old) replies.push(elapsed(old.first,t,holidays));
      pending.delete(thread);
    } else if (m.label_ids.includes("INBOX") && !["Рассылка","Спам"].includes(classify(m,labels))) {
      pending.set(thread,{first:old?.first ?? t,last:m});
    }
  }
  const queue = [...pending.values()].map(({first,last})=>{
    const minutes = elapsed(first,now,holidays);
    const level = limits.filter(n=>minutes>=n).length;
    const state: Kind | null = level>=3 ? "Просрочено" : level===2 ? "Задержка" : level===1 ? "Ждёт" : null;
    return { last, minutes, level, state };
  }).sort((a,b)=>b.minutes-a.minutes);
  return { queue, byId:new Map(queue.map(item=>[item.last.id,item])), replies };
}
export function reminders(queue: ReturnType<typeof review>["queue"], previous: Map<string,number>, now: number, holidays: string[]) {
  const next = new Map<string,number>();
  let count = 0, highest = 0;
  if (!Number.isFinite(now) || elapsed(now, now+60000, holidays)===0) return {next:previous,count,highest};
  for (const {last,level} of queue) {
    const key = last.thread_id || last.id;
    const prior = previous.get(key) ?? 0;
    next.set(key, Math.max(prior,level));
    if (level>prior) {
      count++;
      highest=Math.max(highest,level);
    }
  }
  return {next,count,highest};
}
