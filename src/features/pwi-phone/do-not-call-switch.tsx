"use client";

import { useState } from "react";
import { PhoneOffIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { DoNotCallMark } from "@/features/pwi-phone/service";

export type DoNotCallMarks = { marks: Record<string, DoNotCallMark> };

/** «Не звонить» on a client or lead card. It marks the phone numbers, so every card with the same number shows it. */
export function DoNotCallSwitch({ entity, id, mark, onChanged }: { entity: "client" | "lead"; id: string; mark?: DoNotCallMark; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (mark === "cold") return <p className="text-destructive text-xs font-medium">Не звонить: отмечено в базе холодных звонков</p>;

  const change = async () => {
    const reason = mark ? "" : window.prompt("Почему не звонить? Можно оставить пустым.", "");
    if (reason === null) return;
    if (mark && !window.confirm("Снять «Не звонить»? Клиенту снова можно будет звонить.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/do-not-call", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        // A client id can be a number in the workspace record.
        body: JSON.stringify({ entity, id: String(id), on: !mark, reason }),
      });
      if (response.ok) onChanged();
      else setError(((await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null)?.errors?.[0]?.message || "Не удалось сохранить.");
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
    }
    setBusy(false);
  };

  return (
    <div className="grid gap-1">
      <Button type="button" variant={mark ? "destructive" : "ghost"} aria-pressed={Boolean(mark)} disabled={busy} onClick={() => void change()}>
        <PhoneOffIcon style={{ color: "inherit" }} /> Не звонить
      </Button>
      {error ? <p className="text-destructive text-xs" role="alert">{error}</p> : null}
    </div>
  );
}
