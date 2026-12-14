"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";

import { readWorkingCrm } from "@/features/crm-shell/working-frame";
import { useTopBar } from "@/features/crm-shell/top-bar";

type OrderHit = { id: string; number: string; client: string; status: string; date: string };
type ClientHit = { id: string; name: string; phone: string; email: string };
type Hits = { orders: OrderHit[]; clients: ClientHit[] };

type SearchWindow = { crmGlobalSearchHits?: (query: string) => Hits };

function isHits(value: unknown): value is Hits {
  if (!value || typeof value !== "object") return false;
  const row = value as Hits;
  return Array.isArray(row.orders) && Array.isArray(row.clients);
}

/**
 * The working CRM's own search (client, phone, project), drawn in the shared
 * top bar. The same text also filters a screen that has its own list.
 */
export function GlobalSearch() {
  const bar = useTopBar();
  const router = useRouter();
  const listId = useId();
  const [hits, setHits] = useState<Hits | null>(null);
  const [open, setOpen] = useState(false);
  const query = bar?.query ?? "";

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      setHits(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const next = readWorkingCrm<SearchWindow, Hits | null>((win) => {
        const found = win.crmGlobalSearchHits?.(q);
        return isHits(found) ? found : null;
      });
      setHits(next);
      setOpen(Boolean(next && (next.orders.length || next.clients.length || q.length > 1)));
    }, 80);
    return () => window.clearTimeout(timer);
  }, [query]);

  if (!bar) return null;
  const show = open && hits && query.trim().length > 0;
  const goOrder = (id: string) => {
    setOpen(false);
    router.push(`/crm/projects/${encodeURIComponent(id)}`);
  };
  const goClient = (name: string) => {
    bar.setQuery(name);
    setOpen(false);
    router.push("/crm/clients");
  };

  return (
    <div className="rp-search">
      <label className="rp-search-field">
        <SearchIcon aria-hidden="true" />
        <input
          type="search"
          value={query}
          placeholder="Клиент, телефон, проект…"
          aria-label="Поиск: клиент, телефон или проект"
          aria-controls={listId}
          aria-expanded={Boolean(show)}
          onChange={(event) => {
            bar.setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        />
      </label>
      {show ? (
        <div className="rp-search-results" id={listId} role="listbox" aria-label="Результаты поиска">
          {hits.orders.length ? <div className="rp-search-label">Проекты</div> : null}
          {hits.orders.map((order) => (
            <button key={order.id} type="button" role="option" className="rp-search-hit" onMouseDown={(event) => event.preventDefault()} onClick={() => goOrder(order.id)}>
              <b>{order.number}</b>
              <span>{order.client}</span>
              <small>{order.status}</small>
            </button>
          ))}
          {hits.clients.length ? <div className="rp-search-label">Клиенты</div> : null}
          {hits.clients.map((client) => (
            <button key={client.id} type="button" role="option" className="rp-search-hit" onMouseDown={(event) => event.preventDefault()} onClick={() => goClient(client.name)}>
              <b>{client.name}</b>
              <span>{client.phone}</span>
              {client.email ? <small>{client.email}</small> : null}
            </button>
          ))}
          {!hits.orders.length && !hits.clients.length ? <div className="rp-search-empty">Ничего не найдено</div> : null}
        </div>
      ) : null}
    </div>
  );
}
