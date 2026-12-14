"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { CHANNELS, COMPANY_TYPES, INTAKE_SERVICES, QUICK_SOURCES } from "@/features/crm-shell/quick-project";
import { refreshWorkingCrm } from "@/features/crm-shell/working-frame";

type Hit = { id: string; name: string; phone: string; email: string; address: string };

/** Opens at once. The heavy working CRM is not loaded just to start a project. */
export function QuickProjectButton({ children, className, initialOpen = false }: { children: ReactNode; className?: string; initialOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [accountType, setAccountType] = useState<"b2c" | "b2b">("b2c");
  const [serviceId, setServiceId] = useState("solar_film");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [sites, setSites] = useState<string[]>([""]);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [contacts, setContacts] = useState<Array<{ name: string; role: string; decisionMaker: boolean }>>([{ name: "", role: "", decisionMaker: false }]);

  useEffect(() => {
    if (!open) return;
    const queryMedia = window.matchMedia("(min-width: 801px)");
    const apply = () => setSummaryOpen(queryMedia.matches);
    apply();
    queryMedia.addEventListener("change", apply);
    return () => queryMedia.removeEventListener("change", apply);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetch(`/api/v1/crm-ui/client-search?q=${encodeURIComponent(q)}`)
        .then((response) => response.json())
        .then((body: { data?: { clients?: Hit[] } }) => setHits(body.data?.clients ?? []))
        .catch(() => setHits([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const extras = sites.map((line) => line.trim()).filter(Boolean);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/crm-ui/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientId: picked?.id ?? "",
          firstName: picked ? picked.name : firstName,
          lastName: picked ? " " : lastName,
          phone: picked?.phone || phone,
          address,
          email: form.get("email"),
          source: form.get("source"),
          serviceId,
          accountType,
          relationship: form.get("relationship"),
          companyName: form.get("companyName"),
          companyType: form.get("companyType"),
          legalAddress: form.get("legalAddress"),
          mailingAddress: form.get("mailingAddress"),
          whatsapp: form.get("whatsapp"),
          telegram: form.get("telegram"),
          instagram: form.get("instagram"),
          facebook: form.get("facebook"),
          preferredChannel: form.get("preferredChannel"),
          language: form.get("language"),
          smsConsent: form.get("smsConsent") === "on",
          emailOptOut: form.get("emailOptOut") === "on",
          whatsappConsent: form.get("whatsappConsent") === "on",
          birthday: form.get("birthday"),
          notes: form.get("notes"),
          siteType: accountType === "b2b" ? "COMMERCIAL" : "RESIDENTIAL",
          objectAddresses: extras,
          contacts: accountType === "b2b" ? contacts.filter((item) => item.name.trim()) : [],
        }),
      });
      const body = (await response.json().catch(() => null)) as { data?: { id?: string }; errors?: Array<{ message?: string }> } | null;
      if (!response.ok || !body?.data?.id) {
        setError(body?.errors?.[0]?.message || "Не удалось создать проект");
        setBusy(false);
        return;
      }
      setOpen(false);
      await refreshWorkingCrm();
      router.push(`/crm/projects/${encodeURIComponent(body.data.id)}`);
    } catch {
      setError("Не удалось создать проект");
      setBusy(false);
    }
  };

  const serviceTitle = INTAKE_SERVICES.find((item) => item.id === serviceId)?.title ?? "";

  return (
    <>
      <Button type="button" className={className} onClick={() => { setError(""); setOpen(true); }}>
        {children}
      </Button>
      {open && typeof document !== "undefined" ? createPortal(
        <div className="rp-intake" role="presentation">
          <form className="rp-intake-sheet" role="dialog" aria-label="Новый проект" onSubmit={(event) => void submit(event)}>
            <div className="rp-intake-scroll">
              <h2>Новый проект</h2>
              <p className="rp-intake-step">1. Клиент и контакт</p>
              <label>Найти клиента
                <input name="search" value={query} onChange={(event) => { setQuery(event.target.value); setPicked(null); }} placeholder="Имя, телефон или почта" autoComplete="off" />
              </label>
              {hits.length ? (
                <ul className="rp-intake-hits">
                  {hits.map((hit) => (
                    <li key={hit.id}>
                      <button type="button" onClick={() => { setPicked(hit); setAddress(hit.address); setQuery(hit.name); }}>
                        {hit.name}{hit.phone ? ` · ${hit.phone}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {picked ? <p className="rp-intake-picked">Карточка «{picked.name}» будет использована. Дубль не создаётся.</p> : null}
              {picked ? null : (
                <>
                  <label>Имя<input name="firstName" required value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" /></label>
                  <label>Фамилия<input name="lastName" required value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" /></label>
                  <label>Телефон<input name="phone" required inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" /></label>
                </>
              )}
              <label>Адрес проекта<input name="address" required value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="street-address" /></label>
              <details className="rp-intake-more">
                <summary>Дополнительно</summary>
                <label>Тип
                  <select name="accountType" value={accountType} onChange={(event) => setAccountType(event.target.value === "b2b" ? "b2b" : "b2c")}>
                    <option value="b2c">B2C — частный клиент</option>
                    <option value="b2b">B2B — компания</option>
                  </select>
                </label>
                <label>Отношения
                  <select name="relationship" defaultValue="one_time">
                    <option value="one_time">Разовый клиент</option>
                    <option value="regular">Постоянный партнёр</option>
                  </select>
                </label>
                {accountType === "b2b" ? (
                  <div className="rp-intake-b2b">
                    <label>Компания<input name="companyName" required={accountType === "b2b" && !picked} /></label>
                    <label>Тип компании
                      <select name="companyType" defaultValue="">
                        <option value="">Не выбран</option>
                        {COMPANY_TYPES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                      </select>
                    </label>
                    <label>Юридический адрес<textarea name="legalAddress" rows={2} /></label>
                    <div className="rp-intake-b2b">
                      <b>Адреса объектов</b>
                      {sites.map((site, index) => (
                        <label key={index}>Объект {index + 1}
                          <input value={site} onChange={(event) => setSites((rows) => rows.map((row, i) => i === index ? event.target.value : row))} placeholder="Адрес объекта" />
                        </label>
                      ))}
                      <Button type="button" variant="outline" onClick={() => setSites((rows) => [...rows, ""])}>Ещё адрес</Button>
                    </div>
                    <div className="rp-intake-b2b">
                      <b>Контакты</b>
                      {contacts.map((person, index) => (
                        <div key={index} className="rp-intake-b2b">
                          <label>Имя<input value={person.name} onChange={(event) => setContacts((rows) => rows.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} /></label>
                          <label>Роль<input value={person.role} onChange={(event) => setContacts((rows) => rows.map((row, i) => i === index ? { ...row, role: event.target.value } : row))} /></label>
                          <label className="rp-intake-check"><input type="checkbox" checked={person.decisionMaker} onChange={(event) => setContacts((rows) => rows.map((row, i) => i === index ? { ...row, decisionMaker: event.target.checked } : row))} /> Принимает решение</label>
                        </div>
                      ))}
                      <Button type="button" variant="outline" onClick={() => setContacts((rows) => [...rows, { name: "", role: "", decisionMaker: false }])}>Ещё контакт</Button>
                    </div>
                  </div>
                ) : null}
                <label>Почтовый адрес<textarea name="mailingAddress" rows={2} /></label>
                <label>Email<input name="email" type="email" autoComplete="email" /></label>
                <label>Источник
                  <select name="source" defaultValue="direct">
                    {QUICK_SOURCES.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                  </select>
                </label>
                <label>WhatsApp<input name="whatsapp" inputMode="tel" /></label>
                <label>Telegram<input name="telegram" /></label>
                <label>Instagram<input name="instagram" /></label>
                <label>Facebook<input name="facebook" /></label>
                <label>Канал
                  <select name="preferredChannel" defaultValue="phone">
                    {CHANNELS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                  </select>
                </label>
                <label>Язык
                  <select name="language" defaultValue="en">
                    <option value="en">English</option>
                    <option value="ru">Русский</option>
                  </select>
                </label>
                <label className="rp-intake-check"><input type="checkbox" name="smsConsent" /> Согласие на SMS</label>
                <label className="rp-intake-check"><input type="checkbox" name="emailOptOut" /> Не присылать письма</label>
                <label className="rp-intake-check"><input type="checkbox" name="whatsappConsent" /> Согласие WhatsApp</label>
                <label>День рождения<input name="birthday" type="date" /></label>
                <label>Пожелания<textarea name="notes" rows={2} /></label>
              </details>
              <p className="rp-intake-step">Услуга</p>
              <div className="rp-intake-services" role="radiogroup" aria-label="Услуга">
                {INTAKE_SERVICES.map((item) => (
                  <button key={item.id} type="button" role="radio" aria-checked={serviceId === item.id} className={serviceId === item.id ? "is-on" : ""} onClick={() => setServiceId(item.id)}>
                    {item.title}
                  </button>
                ))}
              </div>
              {error ? <p role="alert">{error}</p> : null}
            </div>
            <details className="rp-intake-summary" open={summaryOpen} onToggle={(event) => setSummaryOpen(event.currentTarget.open)}>
              <summary>Сводка</summary>
              <span>{picked?.name || [firstName, lastName].filter(Boolean).join(" ") || "Клиент не указан"}</span>
              <span>{picked?.phone || phone || "Телефон"}</span>
              <span>{address || "Адрес проекта"}</span>
              <span>{serviceTitle}</span>
              <span>{accountType === "b2b" ? "B2B" : "B2C"}</span>
            </details>
            <div className="rp-intake-actions">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Закрыть</Button>
              <Button type="submit" disabled={busy}>{busy ? "Сохраняю…" : "Создать"}</Button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
