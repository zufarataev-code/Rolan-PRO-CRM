import { notFound } from "next/navigation";

import { ContractorJobConfirm } from "@/components/contractor-job-confirm";
import { getPublicJob } from "@/features/contractor-jobs/service";
import { jobIdFromToken } from "@/features/contractor-jobs/token";
import { COMPANY_PHONE_DISPLAY } from "@/features/sales/lead-first-touch-core";

import "../../visit/visit-brand.css";
import "../job.css";

type PageProps = { params: Promise<{ token: string }> };

export const dynamic = "force-dynamic";
export const metadata = { title: "Задание на объект · RolanPRO" };

/** The contractor's link from the SMS: what to do, where, when, the wiring scheme and «Подтверждаю». No prices. */
export default async function ContractorJobPage({ params }: PageProps) {
  const { token } = await params;
  const jobId = jobIdFromToken(token);
  const job = jobId ? await getPublicJob(jobId) : null;
  if (!job) notFound();
  const phone = <a href={`tel:+1${COMPANY_PHONE_DISPLAY.replace(/\D/g, "")}`}>{COMPANY_PHONE_DISPLAY}</a>;
  return (
    <main className="visit-brand job-page" lang="ru">
      <div className="visit-brand-inner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <header className="job-head"><img src="/brand/rolan-pro-logo-dark.svg" alt="Rolan PRO" /></header>
        {job.open ? (
          <>
            <section className="job-card">
              <h1>Задание на объект</h1>
              <dl className="job-facts">
                <div><dt>Когда</dt><dd>{job.when}</dd></div>
                <div><dt>Где</dt><dd><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.address)}`} target="_blank" rel="noreferrer">{job.address}</a></dd></div>
                {job.name ? <div><dt>Кому</dt><dd>{job.name}</dd></div> : null}
              </dl>
              <ContractorJobConfirm apiPath={`/api/public/jobs/${encodeURIComponent(token)}`} shown={job.id} confirmed={job.confirmed} />
            </section>
            {/* jobSheetHtml escapes every value it prints. */}
            <section className="job-card" dangerouslySetInnerHTML={{ __html: job.sheet }} />
          </>
        ) : (
          <section className="job-card"><h1>Задание закрыто</h1><p>Работа уже прошла, поэтому адрес и схема больше не показываются.</p></section>
        )}
        <p className="job-call">Вопросы по работе: {phone}</p>
      </div>
    </main>
  );
}
