"use client";

import { useState } from "react";
import Link from "next/link";
import { BriefcaseIcon, PhoneIcon, PlusIcon, SendIcon, StarIcon, WalletIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ContractorsDirectory } from "@/features/contractors/directory";
import { useCrmRole } from "@/features/crm-shell/shell";
import type { CrmTeam, CrmTeamMember } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill, SectionTitle } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { cn } from "@/lib/utils";

/** The working «Команда» section: adding people, edits, photo, pay, access and archive still live there. */
const LEGACY_TEAM = "/crm/section/team";

function Avatar({ person }: { person: CrmTeamMember }) {
  if (person.photo) {
    // A stored photo or data URL, not a static asset.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={person.photo} alt="" className="size-12 shrink-0 rounded-lg object-cover" />;
  }
  return (
    <span className="bg-primary text-primary-foreground flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-semibold" aria-hidden="true">
      {person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function PersonCard({ person }: { person: CrmTeamMember }) {
  return (
    <article className="bg-card min-w-0 rounded-lg border p-3 shadow-xs">
      <div className="flex items-center gap-3">
        <Avatar person={person} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            {person.senior ? <StarIcon className="text-warning size-4 shrink-0 fill-current" aria-label="Старший" /> : null}
            <b className="truncate text-sm">{person.name}</b>
            {person.me ? <Pill tone="ok">Вы</Pill> : null}
          </div>
          <div className="text-muted-foreground truncate text-xs">{person.roleLabel}</div>
          {person.phone ? (
            <a href={`tel:${person.phone}`} className="hover:text-primary mt-0.5 flex min-w-0 items-center gap-1 text-xs font-medium">
              <PhoneIcon className="size-3.5 shrink-0" />
              <span className="truncate tabular-nums">{person.phone}</span>
            </a>
          ) : (
            <span className="text-muted-foreground mt-0.5 block text-xs">телефон не указан</span>
          )}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground flex items-center gap-1">
          <BriefcaseIcon className="size-3.5" />
          Проекты в работе
        </dt>
        <dd className="text-right font-semibold tabular-nums">{person.activeProjects}</dd>
        <dt className="text-muted-foreground flex items-center gap-1">
          <WalletIcon className="size-3.5" />
          Оплата
        </dt>
        <dd className={cn("text-right font-semibold", person.pay ? "text-success" : "text-muted-foreground")}>{person.pay || "не задана"}</dd>
        <dt className="text-muted-foreground flex items-center gap-1">
          <SendIcon className="size-3.5" />
          Telegram
        </dt>
        <dd className={cn("text-right font-semibold", person.telegram ? "text-success" : "text-muted-foreground")}>{person.telegram ? "подключён" : "нет"}</dd>
      </dl>
    </article>
  );
}

function StaffTab() {
  const { data, error, loading, reload } = useCrmData<CrmTeam>("/api/v1/crm-ui/team");

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="bg-card text-muted-foreground rounded-md border px-2 py-1 text-sm">{data ? `${data.total} в команде` : "Сотрудники компании"}</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void reload()} disabled={loading}>
            Обновить
          </Button>
          <Button asChild size="sm">
            <Link href={LEGACY_TEAM}>
              <PlusIcon />
              Добавить
            </Link>
          </Button>
        </div>
      </div>
      <LoadError message={error} />
      {loading && !data ? <LoadingBlock /> : null}

      {data ? (
        <>
          <div className="flex flex-col gap-5">
            {data.groups
              .filter((group) => group.people.length)
              .map((group) => (
                <section key={group.role} className="min-w-0">
                  <SectionTitle className="mb-2">
                    {group.title} · {group.people.length}
                  </SectionTitle>
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {group.people.map((person) => (
                      <PersonCard key={person.id} person={person} />
                    ))}
                  </div>
                </section>
              ))}
          </div>

          <div className="flex justify-center">
            <Button asChild variant="outline" size="sm" className="h-auto min-h-8 max-w-full py-1.5 text-center whitespace-normal">
              <Link href={LEGACY_TEAM}>Прежний экран: изменить, фото, зарплата, доступ, удаление</Link>
            </Button>
          </div>
        </>
      ) : null}
    </>
  );
}

/** «Команда»: «Штатные» are the staff cards, «Внештатные» the same contractors directory as «Подрядчики». */
export default function CrmTeamPage() {
  const role = useCrmRole();
  const [tab, setTab] = useState<"staff" | "offstaff">("staff");

  if (role !== "owner") {
    return <PageHeader title="Команда" sub="Этот раздел открыт только владельцу." />;
  }

  return (
    <div className="crm-team grid gap-4">
      <PageHeader title="Команда" sub="Штатные сотрудники и внештатные исполнители." />
      <div className="crm-team-tabs flex flex-wrap gap-2" role="tablist" aria-label="Команда">
        <button type="button" role="tab" aria-selected={tab === "staff"} className={tab === "staff" ? "is-on" : ""} onClick={() => setTab("staff")}>
          Штатные
        </button>
        <button type="button" role="tab" aria-selected={tab === "offstaff"} className={tab === "offstaff" ? "is-on" : ""} onClick={() => setTab("offstaff")}>
          Внештатные
        </button>
      </div>
      {tab === "staff" ? <StaffTab /> : <ContractorsDirectory offstaff />}
    </div>
  );
}
