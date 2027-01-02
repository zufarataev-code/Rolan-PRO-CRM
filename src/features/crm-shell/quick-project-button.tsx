"use client";

import { crmPortalHost } from "./dialog-surface";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { AddressFields, AddressInput } from "@/features/crm-shell/address-input";
import { EMPTY_ADDRESS_PARTS, joinAddress, type AddressParts } from "@/features/crm-shell/address-suggest";
import { INTAKE_SERVICES, CHANNELS, COMPANY_TYPES, QUICK_SOURCES, intakeFieldErrors, type ClientHit } from "@/features/crm-shell/quick-project";
import { contactFieldRules, requiredFieldRules, type StageFieldRules } from "@/features/crm-shell/contact-field-rules";
import { refreshWorkingCrm } from "@/features/crm-shell/working-frame";

type Hit = ClientHit;

/** Opens at once. The heavy working CRM is not loaded just to start a project. */
export function QuickProjectButton({ children, className, initialOpen = false, clientId = "" }: { children: ReactNode; className?: string; initialOpen?: boolean; clientId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [existing, setExisting] = useState<{ id: string; number: string } | null>(null);
  const formId = useRef("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [accountType, setAccountType] = useState<"" | "b2c" | "b2b">("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [contactRules, setContactRules] = useState(() => contactFieldRules(null));
  const [stageRules, setStageRules] = useState<StageFieldRules>(() => requiredFieldRules(null).projectCreate);
  const [addressParts, setAddressParts] = useState<AddressParts>(EMPTY_ADDRESS_PARTS);
  const address = joinAddress(addressParts);
  const [legalAddress, setLegalAddress] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [mailingAddress, setMailingAddress] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [telegram, setTelegram] = useState("");
  const [instagram, setInstagram] = useState("");
  const [facebook, setFacebook] = useState("");
  const [source, setSource] = useState("");
  const [retroactive, setRetroactive] = useState(false);
  const [fromTintwiz, setFromTintwiz] = useState(false);
  const [relationship, setRelationship] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<{ id: string; link: string } | null>(null);
  const [sites, setSites] = useState<string[]>([""]);
  const [contacts, setContacts] = useState<Array<{ name: string; role: string; decisionMaker: boolean }>>([{ name: "", role: "", decisionMaker: false }]);
  const summaryRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!open) return;
    formId.current = crypto.randomUUID();
    setExisting(null);
    setSaved(null);
    setBusy(false);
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

  useEffect(() => {
    if (!open) return;
    setContactRules(contactFieldRules(null));
    setStageRules(requiredFieldRules(null).projectCreate);
    const controller = new AbortController();
    void fetch("/api/v1/crm-ui/contact-field-rules", { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((body) => {
        if (!body?.data || controller.signal.aborted) return;
        setContactRules(contactFieldRules(body.data));
        setStageRules(requiredFieldRules({ requiredFieldRules: body.data.stages, contactFieldRules: body.data }).projectCreate);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [open]);

  const pick = (hit: Hit) => {
    setPicked(hit);
    setQuery(hit.name);
    setHits([]);
    setFirstName(hit.firstName);
    setLastName(hit.lastName);
    setPhone(hit.phone);
    setEmail(hit.email);
    setAddressParts(hit.addressParts);
    setMailingAddress(hit.mailingAddress);
    setWhatsapp(hit.whatsapp);
    setTelegram(hit.telegram);
    setInstagram(hit.instagram);
    setFacebook(hit.facebook);
    // A second pick must not keep the first company's name or legal address.
    setCompanyName(hit.companyName || "");
    setLegalAddress(hit.legalAddress || "");
    if (hit.accountType) setAccountType(hit.accountType);
    if (hit.relationship) setRelationship(hit.relationship);
    if (hit.source) setSource(hit.source);
  };

  // Owner, 2026-12-17: «Новый проект для этого клиента» — the form opens with the client already chosen.
  useEffect(() => {
    if (!open || !clientId) return;
    let live = true;
    void fetch(`/api/v1/crm-ui/client-search?id=${encodeURIComponent(clientId)}`)
      .then((response) => response.json())
      .then((body: { data?: { clients?: Hit[] } }) => {
        const hit = body.data?.clients?.[0];
        if (live && hit) pick(hit);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clientId]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || saved) return;
    const separate = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "separate";
    if (existing && !separate) return;
    const form = new FormData(event.currentTarget);
    const extras = sites.map((line) => line.trim()).filter(Boolean);
    const serviceId = String(form.get("initialDirection") || "");
    const problems = intakeFieldErrors({
      serviceId,
      clientId: picked?.id,
      firstName: picked ? picked.name : firstName,
      lastName,
      phone: picked?.phone || phone,
      email: email || picked?.email,
      address,
      accountType,
      relationship: accountType === "b2b" ? relationship : "one_time",
      source,
      companyName,
      emailOptional: fromTintwiz || retroactive,
      contactRules,
      stageRules,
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
          formId: formId.current,
          separateFrom: separate ? existing?.id : undefined,
          clientId: picked?.id ?? "",
          firstName: firstName || picked?.name || "",
          lastName,
          phone: phone || picked?.phone || "",
          address,
          addressParts,
          email,
          source,
          accountType,
          relationship: accountType === "b2b" ? relationship : "one_time",
          companyName: accountType === "b2b" ? companyName : "",
          companyType: form.get("companyType"),
          legalAddress,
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
          serviceId,
          siteType: accountType === "b2b" ? "COMMERCIAL" : "RESIDENTIAL",
          objectAddresses: extras,
          contacts: accountType === "b2b" ? contacts.filter((item) => item.name.trim()) : [],
          retroactive,
          fromTintwiz,
        }),
      });
      const body = (await response.json().catch(() => null)) as { data?: { id?: string; companyFormPath?: string | null }; meta?: { existing?: { id: string; number: string }; fields?: Record<string, string> }; errors?: Array<{ message?: string }> } | null;
      if (body?.meta?.fields && Object.keys(body.meta.fields).length) setFieldErrors(body.meta.fields);
      setExisting(body?.meta?.existing ?? null);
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
      router.push(`/crm/projects/${encodeURIComponent(body.data.id)}/services`);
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
      {open && typeof document !== "undefined" ? createPortal(
        <div className="rp-intake" role="presentation">
          <form className="rp-intake-sheet" role="dialog" aria-modal="true" aria-label="Новый проект" noValidate onChange={() => { if (existing) { setExisting(null); setError(""); } }} onSubmit={(event) => void submit(event)}>
            <div className="rp-intake-scroll">
              <h2>Новый проект</h2>
              <p className="rp-intake-step">Клиент и контакт. После «Создать» откроются направления и их услуги.</p>
              <label>Найти клиента
                <input name="search" value={query} onChange={(event) => { setQuery(event.target.value); setPicked(null); }} placeholder="Имя, телефон или почта" autoComplete="off" />
              </label>
              {hits.length ? (
                <ul className="rp-intake-hits">
                  {hits.map((hit) => (
                    <li key={hit.id}>
                      <button type="button" onClick={() => pick(hit)}>
                        {hit.name}{hit.phone ? ` · ${hit.phone}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {picked ? <p className="rp-intake-picked">Карточка «{picked.name}» будет использована. Дубль не создаётся. Поля можно поправить.</p> : null}
              {/* Owner, 2026-12-17: the first question is B2B or B2C; a company gives its name and legal address. */}
              <label className={fieldErrors.accountType ? "is-bad" : ""}>Тип клиента
                <select name="accountType" value={accountType} onChange={(event) => setAccountType(event.target.value === "b2b" ? "b2b" : event.target.value === "b2c" ? "b2c" : "")} aria-invalid={Boolean(fieldErrors.accountType)}>
                  <option value="">Выберите тип</option>
                  <option value="b2c">B2C — частный клиент</option>
                  <option value="b2b">B2B — компания</option>
                </select>
                {fieldErrors.accountType ? <small className="rp-intake-error">{fieldErrors.accountType}</small> : null}
              </label>
              {accountType === "b2b" ? (
                <>
                  <label className={fieldErrors.companyName ? "is-bad" : ""}>Название компании
                    <input name="companyName" value={companyName} onChange={(event) => setCompanyName(event.target.value)} autoComplete="organization" aria-invalid={Boolean(fieldErrors.companyName)} />
                    {fieldErrors.companyName ? <small className="rp-intake-error">{fieldErrors.companyName}</small> : null}
                  </label>
                  <label>Юридический адрес компании<AddressInput name="legalAddress" value={legalAddress} onChange={setLegalAddress} placeholder="Если совпадает с объектом — можно пусто" /></label>
                </>
              ) : null}
              {(
                <>
                  <label className={fieldErrors.firstName ? "is-bad" : ""}>Имя
                    <input name="firstName" value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" aria-invalid={Boolean(fieldErrors.firstName)} />
                    {fieldErrors.firstName ? <small className="rp-intake-error">{fieldErrors.firstName}</small> : null}
                  </label>
                  <label className={fieldErrors.lastName ? "is-bad" : ""}>Фамилия{!picked && contactRules.lastName ? " *" : ""}
                    <input name="lastName" value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" aria-invalid={Boolean(fieldErrors.lastName)} />
                    {fieldErrors.lastName ? <small className="rp-intake-error">{fieldErrors.lastName}</small> : null}
                  </label>
                  <label className={fieldErrors.phone ? "is-bad" : ""}>Телефон
                    <input name="phone" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" aria-invalid={Boolean(fieldErrors.phone)} />
                    {fieldErrors.phone ? <small className="rp-intake-error">{fieldErrors.phone}</small> : null}
                  </label>
                </>
              )}
              <label className={fieldErrors.email ? "is-bad" : ""}>Email{!picked && contactRules.email && !fromTintwiz && !retroactive ? " *" : ""}
                <input name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" aria-invalid={Boolean(fieldErrors.email)} />
                {fieldErrors.email ? <small className="rp-intake-error">{fieldErrors.email}</small> : null}
              </label>
              <AddressFields parts={addressParts} onChange={setAddressParts} invalid={Boolean(fieldErrors.address)} />
              {fieldErrors.address ? <small className="rp-intake-error">{fieldErrors.address}</small> : null}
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
              <label>Направление работ
                <select name="initialDirection" defaultValue="">
                  <option value="">Уточнить при подборе услуги</option>
                  {INTAKE_SERVICES.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
              </label>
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
                    <label>Тип компании
                      <select name="companyType" defaultValue="">
                        <option value="">Не выбран</option>
                        {COMPANY_TYPES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
                      </select>
                    </label>
                    <div className="rp-intake-b2b">
                      <b>Адреса объектов</b>
                      {sites.map((site, index) => (
                        <label key={index}>Объект {index + 1}
                          <AddressInput value={site} onChange={(value) => setSites((rows) => rows.map((row, i) => i === index ? value : row))} placeholder="Адрес объекта: номер дома и улица" />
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
                <label>Почтовый адрес<AddressInput name="mailingAddress" value={mailingAddress} onChange={setMailingAddress} /></label>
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
              <label className="rp-intake-check"><input type="checkbox" checked={fromTintwiz} onChange={(event) => { setFromTintwiz(event.target.checked); if (event.target.checked) setFieldErrors(({ email: _email, ...rest }) => rest); }} /> Перенос из TintWiz — проект уже идёт, в истории будет пометка «Перенесён из TintWiz».{stageRules.email ? " Email клиента можно не вписывать." : ""}</label>
              <label className="rp-intake-check"><input type="checkbox" checked={retroactive} onChange={(event) => setRetroactive(event.target.checked)} /> Проект задним числом — уже выполненная работа. Размеры можно не вносить.</label>
              {/* Owner, 2026-12-22: a skipped email is a mark, not a block. The manager sees it before saving. */}
              {!(email || picked?.email || "").trim() && !fieldErrors.email && (picked || fromTintwiz || retroactive || !stageRules.email) ? <p className="rp-intake-step" data-intake-soft-gaps>Почта не указана. Проект создастся, а в карточке будет отметка «Не заполнено: почта».</p> : null}
              {error ? <p role="alert">{error}</p> : null}
              {saved ? (
                <div className="rp-intake-link" role="status">
                  <b>Проект создан.</b>
                  <p>Ссылка для постоянного клиента. Письмо и SMS отсюда не отправляются — скопируйте ссылку и передайте её сами.</p>
                  <input readOnly value={saved.link} aria-label="Ссылка для клиента" />
                  <Button type="button" onClick={() => void navigator.clipboard.writeText(saved.link)}>Скопировать ссылку</Button>
                  <Button type="button" onClick={() => { setOpen(false); router.push(`/crm/projects/${encodeURIComponent(saved.id)}/services`); }}>Выбрать услуги</Button>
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
                <p><b>Тип</b><span>{accountType === "b2b" ? "B2B" : accountType === "b2c" ? "B2C" : "не выбран"}</span></p>
                <p><b>Источник</b><span>{QUICK_SOURCES.find((item) => item.id === source)?.title || "не выбран"}</span></p>
              </div>
            </details>
            <div className="rp-intake-actions">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Закрыть</Button>
              {existing ? <>
                <button hidden disabled type="submit" />
                <Button type="button" disabled={busy} onClick={() => { setOpen(false); router.push(`/crm/projects/${encodeURIComponent(existing.id)}`); }}>Открыть {existing.number}</Button>
                <Button type="submit" variant="outline" name="separate" disabled={busy}>Создать отдельный проект</Button>
              </> : <Button type="submit" disabled={busy || Boolean(saved)}>{busy ? "Сохраняю…" : "Создать"}</Button>}
            </div>
          </form>
        </div>,
        crmPortalHost(),
      ) : null}
    </>
  );
}
