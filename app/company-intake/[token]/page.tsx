"use client";

import { use, useState, type FormEvent } from "react";

const TYPES = [
  ["designer", "Дизайнер интерьера"],
  ["architect", "Архитектор"],
  ["contractor", "Генподрядчик / строитель"],
  ["developer", "Застройщик"],
  ["property_management", "Управляющая компания"],
  ["office", "Офис"],
  ["retail", "Магазин"],
  ["hospitality", "Ресторан / гостиница"],
  ["other", "Другое"],
];

/** The page a permanent company opens from the link. It writes only that company's card. */
export default function CompanyIntakePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/public/company-intake/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          companyName: form.get("companyName"),
          companyType: form.get("companyType"),
          legalAddress: form.get("legalAddress"),
          mailingAddress: form.get("mailingAddress"),
          contactName: form.get("contactName"),
          contactRole: form.get("contactRole"),
          siteAddress: form.get("siteAddress"),
        }),
      });
      const body = (await response.json().catch(() => null)) as { errors?: Array<{ message?: string }> } | null;
      if (!response.ok) {
        setError(body?.errors?.[0]?.message || "Не сохранилось");
        setBusy(false);
        return;
      }
      setDone(true);
    } catch {
      setError("Не сохранилось");
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: 520, margin: "2rem auto", padding: "0 1rem", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: "1.4rem" }}>Rolan PRO · данные компании</h1>
      <p>Заполните карточку компании. Телефон и проект, которые уже есть у нас, эта форма не меняет.</p>
      {done ? <p role="status">Спасибо. Данные компании записаны.</p> : (
        <form onSubmit={(event) => void submit(event)} style={{ display: "grid", gap: "0.75rem" }}>
          <label>Название компании<input name="companyName" required style={{ display: "block", width: "100%", minHeight: 44 }} /></label>
          <label>Тип компании
            <select name="companyType" defaultValue="" style={{ display: "block", width: "100%", minHeight: 44 }}>
              <option value="">Не выбран</option>
              {TYPES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
          </label>
          <label>Юридический адрес<textarea name="legalAddress" rows={2} style={{ display: "block", width: "100%" }} /></label>
          <label>Почтовый адрес<textarea name="mailingAddress" rows={2} style={{ display: "block", width: "100%" }} /></label>
          <label>Контактное лицо<input name="contactName" style={{ display: "block", width: "100%", minHeight: 44 }} /></label>
          <label>Должность<input name="contactRole" style={{ display: "block", width: "100%", minHeight: 44 }} /></label>
          <label>Адрес объекта<input name="siteAddress" style={{ display: "block", width: "100%", minHeight: 44 }} /></label>
          {error ? <p role="alert">{error}</p> : null}
          <button type="submit" disabled={busy} style={{ minHeight: 48 }}>{busy ? "Сохраняю…" : "Отправить"}</button>
        </form>
      )}
    </main>
  );
}
