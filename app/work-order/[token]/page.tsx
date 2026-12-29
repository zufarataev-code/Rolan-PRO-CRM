import { notFound } from "next/navigation";

import { COMPANY_PHONE_DISPLAY } from "@/features/sales/lead-first-touch-core";
import { visitWhen } from "@/features/work-orders/model";
import { getPublicWorkOrder } from "@/features/work-orders/service";

import "../../visit/visit-brand.css";
import "../../job/job.css";
import "../work-order.css";

type PageProps = { params: Promise<{ token: string }> };

export const dynamic = "force-dynamic";
export const metadata = { title: "Заказ-наряд · RolanPRO" };

const CLOSED = {
  closed: ["Заказ-наряд закрыт", "Работа по этому объекту уже закончена, поэтому адрес и размеры больше не показываются."],
  not_confirmed: ["Дата уточняется", "Офис меняет график. Когда монтаж подтвердят, заказ-наряд откроется по этой же ссылке."],
  not_assigned: ["Работ на вас сейчас нет", "Исполнитель на этом объекте изменился. Если это ошибка, позвоните в офис."],
} as const;

/** The performer's link from the bot: own services, own dates, sizes and the PDF. No prices, no pay. */
export default async function WorkOrderPage({ params }: PageProps) {
  const { token } = await params;
  const found = await getPublicWorkOrder(token);
  if (!found) notFound();
  const { sheet } = found;
  const [title, reason] = found.state === "open" ? ["", ""] : CLOSED[found.state];
  return (
    <main className="visit-brand job-page wo-page" lang="ru">
      <div className="visit-brand-inner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <header className="job-head"><img src="/brand/rolan-pro-logo-dark.svg" alt="Rolan PRO" /></header>
        {sheet ? (
          <>
            <section className="job-card">
              <h1>Заказ-наряд</h1>
              <p className="wo-number">{sheet.number} · {sheet.performer.name}</p>
              <dl className="job-facts">
                <div><dt>Где</dt><dd>{sheet.address ? <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(sheet.address)}`} target="_blank" rel="noreferrer">{sheet.address}</a> : "Уточните адрес в офисе"}</dd></div>
                {sheet.client?.name ? <div><dt>Клиент</dt><dd>{sheet.client.name}{sheet.client.phone ? <><br /><a href={`tel:${sheet.client.phone.replace(/[^\d+]/g, "")}`}>{sheet.client.phone}</a></> : null}</dd></div> : null}
                {sheet.siteContact ? <div><dt>На объекте</dt><dd>{sheet.siteContact}</dd></div> : null}
                {sheet.access ? <div><dt>Доступ</dt><dd>{sheet.access}</dd></div> : null}
                {sheet.notes ? <div><dt>Важно</dt><dd>{sheet.notes}</dd></div> : null}
              </dl>
              <a className="job-confirm wo-pdf" href={`/api/public/work-orders/${encodeURIComponent(token)}/pdf`} download>Скачать PDF</a>
            </section>
            {sheet.services.map((service) => (
              <section className="job-card" key={service.id}>
                <h2>{service.name}</h2>
                {service.visits.map((visit, index) => (
                  <p className="wo-when" key={`${visit.at}${index}`}>{visit.title ? `${visit.title}: ` : ""}<b>{visitWhen(visit.at, visit.endsAt)}</b>{visit.crew.length ? <span>{visit.crew.join(", ")}</span> : null}</p>
                ))}
                {service.film ? <p className="wo-line">Плёнка: <b>{service.film}</b></p> : null}
                {service.pieces ? <p className="wo-line">Окон: <b>{service.pieces}</b>, площадь <b>{service.areaSqft.toFixed(2)} sq ft</b></p> : service.quantity ? <p className="wo-line">Количество: <b>{service.quantity}</b></p> : null}
                {service.rooms.map((room, roomIndex) => (
                  <div className="wo-room" key={`${room.name}${roomIndex}`}>
                    <h3>{room.name}</h3>
                    <table>
                      <thead><tr><th>Окно</th><th>Ширина × высота, {sheet.unit}</th><th>Шт.</th></tr></thead>
                      <tbody>
                        {room.windows.map((win, index) => (
                          <tr key={index}>
                            <td>{win.name}{service.film ? null : <small>{win.film}</small>}{win.side ? <small>подключение: {win.side}</small> : null}{win.notes.map((note) => <small key={note}>{note}</small>)}</td>
                            <td><b>{win.width && win.height ? `${win.width} × ${win.height}` : "—"}</b></td>
                            <td>{win.qty}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>
            ))}
          </>
        ) : <section className="job-card"><h1>{title}</h1><p>{reason}</p></section>}
        <p className="job-call">Вопросы по работе: <a href={`tel:+1${COMPANY_PHONE_DISPLAY.replace(/\D/g, "")}`}>{COMPANY_PHONE_DISPLAY}</a></p>
      </div>
    </main>
  );
}
