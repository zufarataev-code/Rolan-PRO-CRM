import { losAngelesMidnight } from "@/features/crm-shell/lead-sources";
import { dateInZone } from "@/features/installer-day/ledger";
import { prisma } from "@/lib/db";

import { AD_CHANNELS, adSpendOf, adSpendReport, lastDayOf, monthOfPeriod, nextDay, type AdChannelId, type AdSpend, type AdSpendInput } from "./ad-spend";

const dayOf = (value: Date) => value.toISOString().slice(0, 10);
const plainDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** The month of a period («Аналитика» sends the first and the last day of its own): what is written for each channel and the leads that came from it. Months are Los Angeles months. */
export async function readAdSpend(from: string | null, to: string | null, now = new Date()) {
  const today = dateInZone(now);
  const month = monthOfPeriod(from, to, today);
  const first = `${month}-01`;
  const [records, leads] = await Promise.all([
    prisma.adChannelSpend.findMany({ where: { month: plainDate(first) } }),
    prisma.lead.findMany({
      where: { created_at: { gte: losAngelesMidnight(first), lt: losAngelesMidnight(nextDay(lastDayOf(month))) }, source_tag: { in: AD_CHANNELS.flatMap((channel) => [...channel.tags]) } },
      select: { source_tag: true, created_at: true },
    }),
  ]);
  const spend: Partial<Record<AdChannelId, AdSpend>> = {};
  for (const record of records) {
    const channel = AD_CHANNELS.find((item) => item.id === record.channel);
    if (!channel) continue;
    spend[channel.id] = adSpendOf({
      total: Number(record.total),
      smart: record.smart == null ? null : Number(record.smart),
      protective: record.protective == null ? null : Number(record.protective),
      through: record.through_day ? dayOf(record.through_day) : null,
    });
  }
  return adSpendReport({ month, today, spend, leads: leads.map((lead) => ({ day: dateInZone(lead.created_at), tag: lead.source_tag })) });
}

export async function saveAdSpend(userId: string, input: AdSpendInput) {
  const month = plainDate(`${input.month}-01`);
  if (input.total == null) {
    await prisma.adChannelSpend.deleteMany({ where: { channel: input.channel, month } });
    return;
  }
  const data = { total: input.total, smart: input.smart, protective: input.protective, through_day: input.through ? plainDate(input.through) : null, updated_by: userId };
  await prisma.adChannelSpend.upsert({
    where: { channel_month: { channel: input.channel, month } },
    create: { channel: input.channel, month, ...data },
    update: data,
  });
}
