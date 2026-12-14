"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { QUICK_SERVICES, QUICK_SOURCES } from "@/features/crm-shell/quick-project";

/** Opens at once. The heavy working CRM is not loaded just to start a project. */
export function QuickProjectButton({ children, className }: { children: ReactNode; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/crm-ui/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          phone: form.get("phone"),
          address: form.get("address"),
          source: form.get("source"),
          serviceId: form.get("serviceId"),
        }),
      });
      const body = (await response.json().catch(() => null)) as { data?: { id?: string }; errors?: Array<{ message?: string }> } | null;
      if (!response.ok || !body?.data?.id) {
        setError(body?.errors?.[0]?.message || "Не удалось создать проект");
        setBusy(false);
        return;
      }
      setOpen(false);
      router.push(`/crm/projects/${encodeURIComponent(body.data.id)}`);
    } catch {
      setError("Не удалось создать проект");
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" className={className} onClick={() => { setError(""); setOpen(true); }}>
        {children}
      </Button>
      {open ? (
        <div className="rp-quick-project" role="presentation">
          <form className="rp-quick-project-sheet" role="dialog" aria-label="Новый проект" onSubmit={(event) => void submit(event)}>
            <h2>Новый проект</h2>
            <label>Имя<input name="name" required autoComplete="name" /></label>
            <label>Телефон<input name="phone" required inputMode="tel" autoComplete="tel" /></label>
            <label>Адрес<input name="address" autoComplete="street-address" /></label>
            <label>Источник
              <select name="source" defaultValue="direct">
                {QUICK_SOURCES.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
            <label>Услуга
              <select name="serviceId" defaultValue="solar_film">
                {QUICK_SERVICES.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
            {error ? <p role="alert">{error}</p> : null}
            <div className="rp-quick-project-actions">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Закрыть</Button>
              <Button type="submit" disabled={busy}>{busy ? "Сохраняю…" : "Создать"}</Button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
