import { messagingReferral } from "./messaging-referral";

type Message = {
  id?: string; from?: string; timestamp?: string; type?: string;
  text?: { body?: string }; referral?: { source_type?: string; source_id?: string };
};
type Change = {
  field?: string;
  value?: {
    messaging_product?: string; metadata?: { phone_number_id?: string };
    contacts?: { wa_id?: string; profile?: { name?: string } }[];
    messages?: Message[];
  };
};

export function whatsappMessages(input: unknown, accountId: string, phoneId: string) {
  const data = input as { object?: string; entry?: { id?: string; changes?: Change[] }[] };
  if (data?.object !== "whatsapp_business_account" || !Array.isArray(data.entry)) return null;
  const messages = [];
  for (const entry of data.entry) {
    if (entry?.id !== accountId || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== "messages" || value?.messaging_product !== "whatsapp" ||
          value.metadata?.phone_number_id !== phoneId || !Array.isArray(value.messages)) continue;
      for (const m of value.messages) {
        if (typeof m?.id !== "string" || !/^wamid\.\S{1,500}$/.test(m.id) ||
            typeof m.from !== "string" || !/^[1-9]\d{7,14}$/.test(m.from) ||
            !m.type || ["system", "reaction", "unsupported", "unknown"].includes(m.type)) continue;
        const name = Array.isArray(value.contacts) ? value.contacts.find(c => c?.wa_id === m.from)?.profile?.name : null;
        const at = new Date(typeof m.timestamp === "string" && /^\d{10}$/.test(m.timestamp) ? Number(m.timestamp) * 1000 : NaN);
        messages.push({
          provider: "whatsapp_cloud" as const, messageSid: m.id, from: "+" + m.from,
          profileName: typeof name === "string" ? name : null,
          body: typeof m.text?.body === "string" ? m.text.body : "[WhatsApp]",
          referral: messagingReferral("whatsapp_cloud", m.referral?.source_type, m.referral?.source_id, at),
        });
      }
    }
  }
  return messages;
}
