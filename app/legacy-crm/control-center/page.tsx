import { ArrowLeftIcon } from "lucide-react";
import { redirect } from "next/navigation";

import { OWNER_ONLY_ROLES } from "@/features/owner/api";
import { getControlCenterOps, getControlCenterSnapshot } from "@/features/owner/control-center";
import { getAgentBoard, type AgentName, type AgentPr } from "@/features/owner/control-center-agents";
import { money, type OpsCard } from "@/features/owner/control-center-ops";
import {
  GROUP_TITLES,
  PROJECTS,
  sortByUrgency,
  summarizeStatuses,
  type ServiceGroup,
  type ServiceStatus,
} from "@/features/owner/control-center-core";
import { requireAppSession } from "@/lib/auth/app-session";

import { AutoRefresh } from "./auto-refresh";

import "../../../styles/living-glass.css";
import "./control-center.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Центр управления — RolanPRO" };

const STATUS_LABEL: Record<ServiceStatus, string> = {
  ok: "Работает",
  warn: "Внимание",
  down: "Сломано",
  unknown: "Нет данных",
};

const PROJECT_STATE: Record<string, string> = { active: "В работе", planned: "В плане", paused: "Отложено" };

const color = (status: ServiceStatus) => ({ "--c": `var(--${status})` }) as React.CSSProperties;

const STAGE_COLOR: Record<string, string> = { lead: "#8a97a6", survey: "#5b6fd8", proposal: "#d9822b", install: "#8b5cf6", closing: "#1f9d6b" };
const AGENT_COLOR: Record<AgentName, string> = { Claude: "#d97757", Codex: "#10a37f", Другие: "#8a97a6" };

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("ru-RU", { timeZone: "America/Los_Angeles", day: "numeric", month: "short" }) : "";
const installLabel = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", { timeZone: "America/Los_Angeles", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function ProjectCard({ card, color: c }: { card: OpsCard; color: string }) {
  return (
    <a className="cc-pc" href={card.link} target="_top" style={{ "--c": c } as React.CSSProperties}>
      <b>{card.client}</b>
      <small>{card.number ? `№${card.number} · ` : ""}{card.title}</small>
      <small>
        {card.statusRu}
        {card.installAt ? ` · монтаж ${shortDate(card.installAt)}` : ""}
      </small>
      {card.total !== null && (
        <em style={{ color: card.balance ? "var(--down)" : "var(--ok)" }}>
          {money(card.total)}{card.balance ? ` · к оплате ${money(card.balance)}` : " · оплачено"}
        </em>
      )}
    </a>
  );
}

function AgentColumn({ name, prs }: { name: AgentName; prs: AgentPr[] }) {
  const fresh = prs.filter((pr) => !pr.stale);
  return (
    <div className="cc-agent" style={{ "--c": AGENT_COLOR[name] } as React.CSSProperties}>
      <h3>
        <span>{name}</span>
        <span>{fresh.length} в работе{prs.length > fresh.length ? ` · ${prs.length - fresh.length} зависли` : ""}</span>
      </h3>
      {prs.length === 0 && <p className="cc-note">Открытых задач нет</p>}
      {prs.slice(0, 8).map((pr) => (
        <a key={pr.number} href={pr.url} target="_blank" rel="noreferrer" className={pr.stale ? "cc-agent-stale" : undefined}>
          #{pr.number} {pr.title}
          {pr.conflictRisk && <i style={{ background: "var(--down)" }}>пересечение</i>}
          {pr.needsOwner && <i style={{ background: "var(--warn)" }}>нужен ты</i>}
          {pr.draft && <i style={{ background: "var(--unknown)" }}>черновик</i>}
        </a>
      ))}
      {prs.length > 8 && <p className="cc-note">и ещё {prs.length - 8}</p>}
    </div>
  );
}

export default async function ControlCenterPage({ searchParams }: { searchParams?: Promise<{ embed?: string }> }) {
  const embed = searchParams ? (await searchParams).embed : undefined;
  if (embed !== "1") redirect("/crm/control-center");

  const session = await requireAppSession(OWNER_ONLY_ROLES);
  if (!session) redirect("/");

  const [{ checkedAt, services }, opsResult, agents] = await Promise.all([
    getControlCenterSnapshot(),
    getControlCenterOps(),
    getAgentBoard(),
  ]);
  const ops = opsResult.ok ? opsResult.ops : null;
  const { counts } = summarizeStatuses(services.map((service) => service.result.status));
  const problems = sortByUrgency(services).filter((service) => service.result.status === "down" || service.result.status === "warn");
  const groups = Object.keys(GROUP_TITLES) as ServiceGroup[];

  return (
    <main className="cc rp-glass-route">
      <AutoRefresh />
      <div className="cc-wrap">
        <header className="cc-top rp-coastal-page-header">
          <div className="rp-coastal-page-header-copy">
            <h1>Центр управления RolanPRO</h1>
            <div className="cc-sub">
              Проверено {checkedAt.toLocaleTimeString("ru-RU", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit" })} (Лос-Анджелес) · обновляется каждую минуту
            </div>
          </div>
          <a className="cc-back" href="/crm" target="_top"><ArrowLeftIcon aria-hidden="true" /> В CRM</a>
        </header>

        {ops ? (
          <>
            {opsResult.ok && opsResult.staleError && (
              <section className="cc-alert" style={{ borderLeftColor: "var(--warn)" }}>
                <h2>Цифры по проектам не живые</h2>
                <p className="cc-note">
                  {opsResult.staleError}. Показано состояние на{" "}
                  {opsResult.asOf.toLocaleString("ru-RU", { timeZone: "America/Los_Angeles", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} — проверь в CRM.
                </p>
              </section>
            )}
            <section className="cc-money" aria-label="Проекты и платежи">
              <div>
                <b>{ops.active}</b>
                <span>Проектов в работе</span>
              </div>
              <div>
                <b>{ops.installsNext7.length}</b>
                <span>Монтажей на 7 дней</span>
              </div>
              <div className={ops.receivable > 0 ? "cc-hot" : undefined}>
                <b>{money(ops.receivable)}</b>
                <span>Нам должны · {ops.receivableCount} клиент(ов)</span>
              </div>
              <div>
                <b>{money(ops.received30)}</b>
                <span>Получено за 30 дней</span>
              </div>
            </section>

            <section className="cc-group cc-panel">
              <h2>Проекты по этапам</h2>
              <div className="cc-board">
                {ops.stages.map((stage) => (
                  <div className="cc-col" key={stage.key}>
                    <h3>
                      <span>{stage.title}</span>
                      <b>{stage.count}</b>
                    </h3>
                    {stage.cards.map((card) => (
                      <ProjectCard key={card.id} card={card} color={STAGE_COLOR[stage.key]} />
                    ))}
                    {stage.count > stage.cards.length && (
                      <p className="cc-more">
                        и ещё {stage.count - stage.cards.length} — <a href="/crm/projects" target="_top">все в CRM</a>
                      </p>
                    )}
                    {stage.count === 0 && <p className="cc-more">Пусто</p>}
                  </div>
                ))}
              </div>
            </section>

            <div className="cc-two">
              <section className="cc-panel">
                <h2>Монтажи на неделю</h2>
                <div className="cc-list">
                  {ops.installsNext7.length === 0 && <p>На ближайшие 7 дней монтажей нет</p>}
                  {ops.installsNext7.map((card) => (
                    <a key={card.id} href={card.link} target="_top">
                      <span>{card.client} · {card.title}</span>
                      <b>{card.installAt ? installLabel(card.installAt) : ""}</b>
                    </a>
                  ))}
                </div>
              </section>
              <section className="cc-panel">
                <h2>Кто должен</h2>
                <div className="cc-list">
                  {ops.debtors.length === 0 && <p>Долгов по принятым КП нет</p>}
                  {ops.debtors.map((card) => (
                    <a key={card.id} href={card.link} target="_top">
                      <span>{card.client} · {card.statusRu}</span>
                      <b style={{ color: "var(--down)" }}>{money(card.balance ?? 0)}</b>
                    </a>
                  ))}
                </div>
                {ops.withoutEstimate > 0 && (
                  <p className="cc-note">
                    Ещё {ops.withoutEstimate} принятых проектов без утверждённой сметы — их долг не посчитан. Сумма фиксируется при принятии КП.
                  </p>
                )}
              </section>
            </div>
          </>
        ) : (
          <section className="cc-alert">
            <h2>Проекты не загрузились</h2>
            <p className="cc-note">{opsResult.ok ? "" : opsResult.error}. Статусы сервисов ниже работают отдельно.</p>
          </section>
        )}

        <section className="cc-sum" aria-label="Состояние сервисов">
          {(["ok", "warn", "down", "unknown"] as ServiceStatus[]).map((status) => (
            <div key={status} style={color(status)}>
              <b>{counts[status]}</b>
              <span>{STATUS_LABEL[status]}</span>
            </div>
          ))}
        </section>

        {problems.length > 0 && (
          <section className="cc-alert">
            <h2>Что требует внимания</h2>
            <ul>
              {problems.map((service) => (
                <li key={service.id}>
                  <b>{service.name}:</b> {service.result.detail}
                </li>
              ))}
            </ul>
          </section>
        )}

        {groups.map((group) => (
          <section className="cc-group" key={group}>
            <h2>{GROUP_TITLES[group]}</h2>
            <div className="cc-grid">
              {services
                .filter((service) => service.group === group)
                .map((service) => (
                  <article className="cc-card" key={service.id} style={color(service.result.status)}>
                    <div className="cc-head">
                      <span className="cc-name">{service.name}</span>
                      <span className="cc-pill">{STATUS_LABEL[service.result.status]}</span>
                    </div>
                    <div className="cc-detail">{service.result.detail}</div>
                    <div className="cc-meta">
                      <span>{service.purpose}</span>
                      <span>Ответственный: {service.owner}</span>
                      {service.cost && <span>{service.cost}</span>}
                      {service.link && (
                        <a className="cc-service-link" href={service.link} target={service.link.startsWith("/") ? "_top" : "_blank"} rel="noreferrer">
                          Открыть →
                        </a>
                      )}
                    </div>
                  </article>
                ))}
            </div>
          </section>
        ))}

        <section className="cc-group">
          <h2>Агенты: кто что делает</h2>
          <div className="cc-agents">
            {(["Claude", "Codex", "Другие"] as AgentName[]).map((name) => (
              <AgentColumn key={name} name={name} prs={agents.byAgent[name]} />
            ))}
          </div>
          <p className="cc-note">
            {agents.ok
              ? `Открытая задача = открытый PR в GitHub. Пересечений: ${agents.conflictCount} · ждут твоего решения: ${agents.ownerCount} · зависли дольше 14 дней: ${agents.staleCount}.`
              : `GitHub не ответил (${agents.error}). ${
                  Object.values(agents.byAgent).flat().length
                    ? `Показано состояние на ${new Date(agents.asOf).toLocaleTimeString("ru-RU", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit" })} — оно может быть устаревшим.`
                    : "Список обновится, когда GitHub ответит."
                }`}
          </p>
        </section>

        <section className="cc-group">
          <h2>Карта проектов</h2>
          <div className="cc-projects">
            {PROJECTS.map((project) => (
              <div className="cc-proj" key={project.name}>
                <small style={{ color: project.state === "active" ? "var(--ok)" : project.state === "planned" ? "var(--warn)" : "var(--unknown)" }}>
                  {PROJECT_STATE[project.state]}
                </small>
                <b>{project.link ? <a href={project.link} target="_top" style={{ color: "inherit" }}>{project.name}</a> : project.name}</b>
                <p>{project.note}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
