"use client";

import { use, useEffect, useState, type FormEvent } from "react";

const STYLE = `
.contact-fill { max-width: 28rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; font-family: system-ui, sans-serif; color: #10251d; background: #f7fbf8; min-height: 100vh; }
.contact-fill h1 { font-size: 1.35rem; margin: 0 0 0.4rem; }
.contact-fill p { color: #37554a; line-height: 1.45; }
.contact-fill form { display: grid; gap: 0.8rem; }
.contact-fill label { display: grid; gap: 0.25rem; font-size: 0.85rem; font-weight: 650; }
.contact-fill input, .contact-fill select { min-height: 44px; border: 1px solid #b9cfc5; border-radius: 10px; padding: 0.45rem 0.7rem; font-size: 1rem; }
.contact-fill button { min-height: 48px; border: 0; border-radius: 12px; background: #0f6b4f; color: white; font-weight: 700; }
.contact-fill .lang { display: flex; gap: 0.4rem; margin-bottom: 0.8rem; }
.contact-fill .lang button { min-height: 36px; background: #e7f3ee; color: #0f6b4f; padding: 0 0.7rem; }
`;

const COPY = {
  en: {
    title: "Confirm your contact details",
    lead: "Please confirm your contact details so we can send your proposal by email.",
    save: "Save",
    done: "Thank you. We received your details.",
    gone: "This link is not valid or has expired. Please ask us for a new one.",
  },
  ru: {
    title: "Подтвердите контакты",
    lead: "Подтвердите контактные данные, чтобы мы могли отправить предложение на email.",
    save: "Сохранить",
    done: "Спасибо. Мы получили ваши данные.",
    gone: "Ссылка недействительна или устарела. Попросите новую.",
  },
};

const LABELS = {
  en: { firstName: "First name", lastName: "Last name", email: "Email", phone: "Phone", address: "Property address", channel: "Preferred contact" },
  ru: { firstName: "Имя", lastName: "Фамилия", email: "Email", phone: "Телефон", address: "Адрес объекта", channel: "Как удобнее связаться" },
};

export default function ContactFillPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [lang, setLang] = useState<"en" | "ru">("en");
  const [state, setState] = useState<"loading" | "form" | "gone" | "done">("loading");
  const [keys, setKeys] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const copy = COPY[lang];

  useEffect(() => {
    void fetch(`/api/public/contact-fill/${encodeURIComponent(token)}`)
      .then((response) => response.ok ? response.json() : null)
      .then((body) => {
        if (!body?.data) { setState("gone"); return; }
        setKeys(body.data.keys ?? []);
        setValues({ ...(body.data.fields ?? {}), channel: body.data.channel ?? "" });
        setState("form");
      })
      .catch(() => setState("gone"));
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const response = await fetch(`/api/public/contact-fill/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      setError(body?.errors?.[0]?.message || copy.gone);
      return;
    }
    setState("done");
  };

  return (
    <main className="contact-fill">
      <style>{STYLE}</style>
      <div className="lang">
        <button type="button" onClick={() => setLang("en")}>EN</button>
        <button type="button" onClick={() => setLang("ru")}>RU</button>
      </div>
      <h1>{copy.title}</h1>
      {state === "loading" ? <p>…</p> : null}
      {state === "gone" ? <p>{copy.gone}</p> : null}
      {state === "done" ? <p>{copy.done}</p> : null}
      {state === "form" ? (
        <form onSubmit={submit}>
          <p>{copy.lead}</p>
          {keys.map((key) => (
            <label key={key}>{LABELS[lang][key as keyof typeof LABELS.en] || key}
              <input value={values[key] ?? ""} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
            </label>
          ))}
          <label>{LABELS[lang].channel}
            <select value={values.channel ?? ""} onChange={(event) => setValues({ ...values, channel: event.target.value })}>
              <option value="">—</option>
              <option value="sms">SMS</option>
              <option value="email">Email</option>
              <option value="call">Call</option>
            </select>
          </label>
          {error ? <p role="alert">{error}</p> : null}
          <button type="submit">{copy.save}</button>
        </form>
      ) : null}
    </main>
  );
}
