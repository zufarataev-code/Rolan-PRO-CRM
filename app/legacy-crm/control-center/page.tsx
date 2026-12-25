import { ArrowLeftIcon } from "lucide-react";
import { redirect } from "next/navigation";

import { OWNER_ONLY_ROLES } from "@/features/owner/api";
import { getControlCenterSnapshot } from "@/features/owner/control-center";
import { getAgentBoard, type AgentName, type AgentPr } from "@/features/owner/control-center-agents";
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
export const metadata = { title: "Сервисы и агенты — RolanPRO" };

const STATUS_LABEL: Record<ServiceStatus, string> = {
  ok: "Работает",
  warn: "Внимание",
  down: "Сломано",
  unknown: "Нет данных",
};

const PROJECT_STATE: Record<string, string> = { active: "В работе", planned: "В плане", paused: "Отложено" };

const color = (status: ServiceStatus) => ({ "--c": `var(--${status})` }) as React.CSSProperties;

const AGENT_COLOR: Record<AgentName, string> = { Claude: "#d97757", Codex: "#10a37f", Другие: "#8a97a6" };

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
  if (embed !== "1") redirect("/crm/system");

  const session = await requireAppSession(OWNER_ONLY_ROLES);
  if (!session) redirect("/");

  const [{ checkedAt, services }, agents] = await Promise.all([
    getControlCenterSnapshot(),
    getAgentBoard(),
  ]);
  const { counts } = summarizeStatuses(services.map((service) => service.result.status));
  const problems = sortByUrgency(services).filter((service) => service.result.status === "down" || service.result.status === "warn");
  const groups = Object.keys(GROUP_TITLES) as ServiceGroup[];

  return (
    <main className="cc rp-glass-route">
      <AutoRefresh />
      <div className="cc-wrap">
        <header className="cc-top rp-coastal-page-header">
          <div className="rp-coastal-page-header-copy">
            <h1>Сервисы и агенты</h1>
            <div className="cc-sub">
              Проверено {checkedAt.toLocaleTimeString("ru-RU", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit" })} (Лос-Анджелес) · обновляется каждую минуту
            </div>
          </div>
          <a className="cc-back" href="/crm/section/settings" target="_top"><ArrowLeftIcon aria-hidden="true" /> В настройки</a>
        </header>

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
