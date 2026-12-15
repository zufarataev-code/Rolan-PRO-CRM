"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { PosBoard } from "@/features/crm-shell/pos-board";
import { CHANNELS, COMPANY_TYPES, INTAKE_SERVICES, QUICK_SOURCES, intakeFieldErrors, type ClientHit, type FastOrderLine } from "@/features/crm-shell/quick-project";
import type { MenuFilm, MenuOffering } from "@/features/crm-shell/service-menu";
import { refreshWorkingCrm } from "@/features/crm-shell/working-frame";

type Hit = ClientHit;

/** Opens at once. The heavy working CRM is not loaded just to start a project. */
export function QuickProjectButton({ children, className, initialOpen = false }: { children: ReactNode; className?: string; initialOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [accountType, setAccountType] = useState<"" | "b2c" | "b2b">("");
  const [serviceId, setServiceId] = useState("");
  const [lines, setLines] = useState<FastOrderLine[]>([]);
  const [menu, setMenu] = useState<{ directions: Array<{ id: string; title: string; category: string }>; offerings: MenuOffering[]; films: MenuFilm[] } | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [mailingAddress, setMailingAddress] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [telegram, setTelegram] = useState("");
  const [instagram, setInstagram] = useState("");
  const [facebook, setFacebook] = useState("");
  const [source, setSource] = useState("");
  const [relationship, setRelationship] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<{ id: string; link: string } | null>(null);
  const [sites, setSites] = useState<string[]>([""]);
  const [contacts, setContacts] = useState<Array<{ name: string; role: string; decisionMaker: boolean }>>([{ name: "", role: "", decisionMaker: false }]);
  const summaryRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!open || menu) return;
    void fetch("/api/v1/crm-ui/service-menu")
      .then((response) => response.json())
      .then((body: { data?: { directions?: Array<{ id: string; title: string; category: string }>; offerings?: MenuOffering[]; films?: MenuFilm[] } }) => {
        if (body.data?.directions) setMenu({ directions: body.data.directions, offerings: body.data.offerings ?? [], films: body.data.films ?? [] });
      })
      .catch(() => {});
  }, [open, menu]);

  useEffect(() => {
    if (!open) return;
    const queryMedia = window.matchMedia("(min-width: 801px)");
    const apply = () => {
      if (summaryRef.current) summaryRef.current.open = queryMedia.matches;
    };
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
    const problems = intakeFieldErrors({
      clientId: picked?.id,
      firstName: picked ? picked.name : firstName,
      lastName,
      phone: picked?.phone || phone,
      email: email || picked?.email,
      address,
      accountType,
      relationship: accountType === "b2b" ? relationship : "one_time",
      source,
      serviceId,
    });
    setFieldErrors(problems);
    if (Object.keys(problems).length) {
      setError("Заполните отмеченные поля");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/crm-ui/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientId: picked?.id ?? "",
          firstName: firstName || picked?.name || "",
          lastName,
          phone: phone || picked?.phone || "",
          address,
          email,
          source,
          serviceId,
          accountType,
          relationship: accountType === "b2b" ? relationship : "one_time",
          companyName: form.get("companyName"),
          companyType: form.get("companyType"),
          legalAddress: form.get("legalAddress"),
          mailingAddress,
          whatsapp,
          telegram,
          instagram,
          facebook,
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
          lines,
        }),
      });
      const body = (await response.json().catch(() => null)) as { data?: { id?: string; companyFormPath?: string | null }; meta?: { fields?: Record<string, string> }; errors?: Array<{ message?: string }> } | null;
      if (body?.meta?.fields && Object.keys(body.meta.fields).length) setFieldErrors(body.meta.fields);
      if (!response.ok || !body?.data?.id) {
        setError(body?.errors?.[0]?.message || "Не удалось создать проект");
        setBusy(false);
        return;
      }
      if (body.data.companyFormPath) {
        setSaved({ id: body.data.id, link: `${window.location.origin}${body.data.companyFormPath}` });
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
          <form className="rp-intake-sheet" role="dialog" aria-label="Новый проект" noValidate onSubmit={(event) => void submit(event)}>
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
                      <button type="button" onClick={() => {
                        setPicked(hit);
                        setQuery(hit.name);
                        setFirstName(hit.firstName);
                        setLastName(hit.lastName);
                        setPhone(hit.phone);
                        setEmail(hit.email);
                        setAddress(hit.address);
                        setMailingAddress(hit.mailingAddress);
                        setWhatsapp(hit.whatsapp);
                        setTelegram(hit.telegram);
                        setInstagram(hit.instagram);
                        setFacebook(hit.facebook);
                        if (hit.accountType) setAccountType(hit.accountType);
                        if (hit.relationship) setRelationship(hit.relationship);
                        if (hit.source) setSource(hit.source);
                      }}>
                        {hit.name}{hit.phone ? ` · ${hit.phone}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {picked ? <p className="rp-intake-picked">Карточка «{picked.name}» будет использована. Дубль не создаётся. Поля можно поправить.</p> : null}
              {(
                <>
                  <label className={fieldErrors.firstName ? "is-bad" : ""}>Имя
                    <input name="firstName" value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" aria-invalid={Boolean(fieldErrors.firstName)} />
                    {fieldErrors.firstName ? <small className="rp-intake-error">{fieldErrors.firstName}</small> : null}
                  </label>
                  <label className={fieldErrors.lastName ? "is-bad" : ""}>Фамилия
                    <input name="lastName" value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" aria-invalid={Boolean(fieldErrors.lastName)} />
                    {fieldErrors.lastName ? <small className="rp-intake-error">{fieldErrors.lastName}</small> : null}
                  </label>
                  <label className={fieldErrors.phone ? "is-bad" : ""}>Телефон
                    <input name="phone" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" aria-invalid={Boolean(fieldErrors.phone)} />
                    {fieldErrors.phone ? <small className="rp-intake-error">{fieldErrors.phone}</small> : null}
                  </label>
                </>
              )}
              <label className={fieldErrors.email ? "is-bad" : ""}>Email
                <input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" aria-invalid={Boolean(fieldErrors.email)} />
                {fieldErrors.email ? <small className="rp-intake-error">{fieldErrors.email}</small> : null}
              </label>
              <label className={fieldErrors.address ? "is-bad" : ""}>Адрес проекта
                <input name="address" value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="street-address" aria-invalid={Boolean(fieldErrors.address)} />
                {fieldErrors.address ? <small className="rp-intake-error">{fieldErrors.address}</small> : null}
              </label>
              <label className={fieldErrors.accountType ? "is-bad" : ""}>Тип клиента
                <select name="accountType" value={accountType} onChange={(event) => setAccountType(event.target.value === "b2b" ? "b2b" : event.target.value === "b2c" ? "b2c" : "")} aria-invalid={Boolean(fieldErrors.accountType)}>
                  <option value="">Выберите тип</option>
                  <option value="b2c">B2C — частный клиент</option>
                  <option value="b2b">B2B — компания</option>
                </select>
                {fieldErrors.accountType ? <small className="rp-intake-error">{fieldErrors.accountType}</small> : null}
              </label>
              {accountType === "b2b" ? (
                <label className={fieldErrors.relationship ? "is-bad" : ""}>Постоянный клиент?
                  <select name="relationship" value={relationship} onChange={(event) => setRelationship(event.target.value)} aria-invalid={Boolean(fieldErrors.relationship)}>
                    <option value="">Выберите</option>
                    <option value="one_time">Нет, разовый</option>
                    <option value="regular">Да, постоянный</option>
                  </select>
                  {fieldErrors.relationship ? <small className="rp-intake-error">{fieldErrors.relationship}</small> : null}
                  {relationship === "regular" ? <small>После сохранения появится ссылка: клиент сам заполнит данные компании.</small> : null}
                </label>
              ) : null}
              <label className={fieldErrors.source ? "is-bad" : ""}>Источник
                <select name="source" value={source} onChange={(event) => setSource(event.target.value)} aria-invalid={Boolean(fieldErrors.source)}>
                  <option value="">Выберите источник</option>
                  {QUICK_SOURCES.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
                {fieldErrors.source ? <small className="rp-intake-error">{fieldErrors.source}</small> : null}
              </label>
              <details className="rp-intake-more">
                <summary>Дополнительно</summary>
                {accountType === "b2b" ? (
                  <div className="rp-intake-b2b">
                    <label>Компания<input name="companyName" placeholder="Можно оставить клиенту по ссылке" /></label>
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
                <label>Почтовый адрес<textarea name="mailingAddress" rows={2} value={mailingAddress} onChange={(event) => setMailingAddress(event.target.value)} /></label>
                <label>WhatsApp<input name="whatsapp" inputMode="tel" value={whatsapp} onChange={(event) => setWhatsapp(event.target.value)} /></label>
                <label>Telegram<input name="telegram" value={telegram} onChange={(event) => setTelegram(event.target.value)} /></label>
                <label>Instagram<input name="instagram" value={instagram} onChange={(event) => setInstagram(event.target.value)} /></label>
                <label>Facebook<input name="facebook" value={facebook} onChange={(event) => setFacebook(event.target.value)} /></label>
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
              <PosBoard
                directions={menu?.directions ?? INTAKE_SERVICES.map((item) => ({ id: item.id, title: item.title, category: item.category }))}
                offerings={menu?.offerings ?? []}
                films={menu?.films ?? []}
                lines={lines}
                onDirection={setServiceId}
                onChange={setLines}
              />
              {fieldErrors.serviceId ? <p className="rp-intake-error" role="alert">{fieldErrors.serviceId}</p> : null}
              {error ? <p role="alert">{error}</p> : null}
              {saved ? (
                <div className="rp-intake-link" role="status">
                  <b>Проект создан.</b>
                  <p>Ссылка для постоянного клиента. Письмо и SMS отсюда не отправляются — скопируйте ссылку и передайте её сами.</p>
                  <input readOnly value={saved.link} aria-label="Ссылка для клиента" />
                  <Button type="button" onClick={() => void navigator.clipboard.writeText(saved.link)}>Скопировать ссылку</Button>
                  <Button type="button" onClick={() => { setOpen(false); router.push(`/crm/projects/${encodeURIComponent(saved.id)}`); }}>Открыть проект</Button>
                </div>
              ) : null}
            </div>
            <details className="rp-intake-summary" ref={summaryRef}>
              <summary>Сводка</summary>
              <div className="rp-intake-summary-body">
                <p><b>Клиент</b><span>{picked?.name || [firstName, lastName].filter(Boolean).join(" ") || "не указан"}</span></p>
                <p><b>Телефон</b><span>{picked?.phone || phone || "не указан"}</span></p>
                <p><b>Email</b><span>{email || picked?.email || "не указан"}</span></p>
                <p><b>Адрес проекта</b><span>{address || "не указан"}</span></p>
                <p><b>Услуга</b><span>{serviceTitle || "не выбрана"}</span></p>
                <p><b>Тип</b><span>{accountType === "b2b" ? "B2B" : accountType === "b2c" ? "B2C" : "не выбран"}</span></p>
                <p><b>Источник</b><span>{QUICK_SOURCES.find((item) => item.id === source)?.title || "не выбран"}</span></p>
              </div>
            </details>
            <div className="rp-intake-actions">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Закрыть</Button>
              <Button type="submit" disabled={busy || Boolean(saved)}>{busy ? "Сохраняю…" : "Создать"}</Button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
