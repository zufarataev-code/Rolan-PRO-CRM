"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { CabinetView } from "@/features/client-cabinet/cabinet-view";
import type { CabinetContact, ClientCabinetSettings, ClientCabinetView } from "@/features/client-cabinet/types";

import "./clients-forms.css";

type CabinetStaff = {
  settings: ClientCabinetSettings;
  eligible: boolean;
  link: string;
  preview: ClientCabinetView;
  contacts: CabinetContact[];
  owner: boolean;
};

export function ClientCabinetBlock({ clientId }: { clientId: string }) {
  const [data, setData] = useState<CabinetStaff | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<"accrued" | "paid">("accrued");
  const [contacts, setContacts] = useState<CabinetContact[]>([]);

  const load = () => {
    void fetch(`/api/v1/crm-ui/client-cabinet?clientId=${encodeURIComponent(clientId)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((body) => {
        if (!body?.data) throw new Error(body?.errors?.[0]?.message || "Не открылось");
        setData(body.data as CabinetStaff);
        setContacts((body.data.contacts as CabinetContact[])?.length ? body.data.contacts : body.data.preview.contacts);
      })
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => { load(); }, [clientId]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setError("");
    const response = await fetch("/api/v1/crm-ui/client-cabinet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId, action, ...extra }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      setError(body?.errors?.[0]?.message || "Не сохранилось");
      return;
    }
    if (body?.data?.url) {
      await navigator.clipboard?.writeText(body.data.url).catch(() => undefined);
      window.prompt("Скопируйте ссылку и отправьте её сами. CRM ничего не отправляет клиенту.", body.data.url);
    }
    if (body?.data?.code) setCode(String(body.data.code));
    load();
  };

  if (!data && !error) return <p className="text-muted-foreground text-sm">Кабинет клиента загружается…</p>;
  return (
    <section className="mt-4 rounded-lg border bg-card p-4 text-card-foreground" data-client-cabinet-block>
      <h2 className="text-lg font-bold">Кабинет клиента</h2>
      <p className="text-muted-foreground mt-1 text-sm">
        {data?.settings.enabled ? "Кабинет включён в настройках." : "Кабинет выключен. Клиент ссылку не откроет, пока владелец не включит «Кабинет клиента»."}
        {" "}Ссылка и код никуда не уходят сами.
      </p>
      {error ? <p className="mt-2 text-sm font-semibold">{error}</p> : null}
      {data && !data.eligible ? <p className="mt-2 text-sm">Этот клиент не входит в правило кабинета из настроек.</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" data-create-cabinet-link onClick={() => void act(data?.link ? "rotate_link" : "create_link")}>
          {data?.link ? "Перевыпустить ссылку" : "Создать ссылку"}
        </Button>
        <Button type="button" variant="outline" onClick={() => void act("create_code")}>Создать код</Button>
        {data?.link ? <Button type="button" variant="outline" onClick={() => void act("revoke_link")}>Отозвать доступ</Button> : null}
      </div>
      {data?.link ? <p className="mt-2 break-all text-sm font-semibold">{data.link}</p> : null}
      {code ? <p className="mt-2 text-sm font-semibold">Код для клиента: {code}. Передайте его сами.</p> : null}

      <div className="mt-4">
        <h3 className="font-bold">Контакты компании</h3>
        {contacts.map((item, index) => (
          <div key={item.id || index} className="mt-2 grid gap-2 sm:grid-cols-3" data-cabinet-contact-row>
            <input className="rp-client-field" value={item.name} placeholder="Имя" onChange={(event) => setContacts(contacts.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} />
            <input className="rp-client-field" value={item.role} placeholder="Роль" onChange={(event) => setContacts(contacts.map((row, i) => i === index ? { ...row, role: event.target.value } : row))} />
            <input className="rp-client-field" value={item.email} placeholder="Email" onChange={(event) => setContacts(contacts.map((row, i) => i === index ? { ...row, email: event.target.value } : row))} />
          </div>
        ))}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setContacts([...contacts, { id: `n${contacts.length + 1}`, name: "", role: "", phone: "", email: "" }])}>Добавить контакт</Button>
          <Button type="button" variant="outline" onClick={() => void act("save_contacts", { contacts })}>Сохранить контакты</Button>
        </div>
      </div>

      {data?.owner ? (
        <div className="mt-4">
          <h3 className="font-bold">Бонусы</h3>
          <p className="text-muted-foreground text-sm">Владелец записывает начисление или выплату. Деньги сами не двигаются.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <select className="rp-client-field" value={kind} onChange={(event) => setKind(event.target.value === "paid" ? "paid" : "accrued")}>
              <option value="accrued">Начислено</option>
              <option value="paid">Выплачено</option>
            </select>
            <input className="rp-client-field" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Сумма" inputMode="decimal" />
            <input className="rp-client-field min-w-40 flex-1" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Заметка" />
            <Button type="button" onClick={() => void act("add_bonus", { kind, amount, note })}>Записать</Button>
          </div>
        </div>
      ) : null}

      {data?.preview ? (
        <div className="mt-4 overflow-hidden rounded-lg border">
          <div className="bg-muted px-3 py-2 text-sm font-bold">Что видит клиент</div>
          <CabinetView view={data.preview} preview />
        </div>
      ) : null}
    </section>
  );
}
