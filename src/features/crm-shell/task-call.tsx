"use client";

import { useState } from "react";
import { PhoneIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { LeadCallButton, type LeadCallMode } from "@/features/crm-shell/lead-call";
import { telHref } from "@/features/crm-shell/task-links";
import { openWorkingDialog } from "@/features/crm-shell/working-frame";

/**
 * «Позвонить» on a task (Owner, 2026-12-19: «если написано позвонить клиенту, то тут уже логично нужно нажать»).
 * A lead's task rings through the lead, so the call lands on the lead's card. Any other number rings through
 * Zadarma when the manager has a Zadarma extension (Zadarma calls the manager's app, then the client), and
 * otherwise the phone dials it.
 */
export function TaskCallButton({ leadId, phone, mode, strong }: { leadId: string; phone: string; mode: LeadCallMode | null; strong: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const href = telHref(phone);
  if (!href) return null;
  if (leadId) return <LeadCallButton leadId={leadId} phone={phone} mode={mode} onCalled={() => undefined} />;

  const viaZadarma = async (event: { preventDefault: () => void }) => {
    if (!mode?.callback || !mode.extension) return;
    event.preventDefault();
    setBusy(true);
    setNote("");
    try {
      const response = await fetch("/api/v1/integrations/zadarma/callback", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: phone, extension: mode.extension }),
      });
      setNote(response.ok ? "Zadarma звонит вам в приложение, потом клиенту." : "Zadarma не начала звонок. Наберите с телефона.");
      if (!response.ok) window.location.href = href;
    } catch {
      window.location.href = href;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-1">
      <Button asChild size="sm" variant={strong ? "default" : "outline"} disabled={busy}>
        <a href={href} onClick={viaZadarma} aria-label={`Позвонить ${phone}`}>
          {busy ? <Spinner /> : <PhoneIcon />} Позвонить
        </a>
      </Button>
      {note ? <p className="text-muted-foreground text-xs" role="status">{note}</p> : null}
    </div>
  );
}

export function useOpenClient() {
  return (clientId: string) => openWorkingDialog({ section: "clients", id: clientId });
}
