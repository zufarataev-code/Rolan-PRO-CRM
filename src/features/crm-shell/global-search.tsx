"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";

import { readWorkingCrm } from "@/features/crm-shell/working-frame";
import { useTopBar } from "@/features/crm-shell/top-bar";

type OrderHit = { id: string; number: string; client: string; status: string; date: string };
type ClientHit = { id: string; name: string; phone: string; email: string };
type Hits = { orders: OrderHit[]; clients: ClientHit[] };

type SearchWindow = { crmGlobalSearchHits?: (query: string) => Hits };

export type SearchRead = { ready: false } | { ready: true; hits: Hits };

/** `ready: false` means the working CRM has not started yet, so the same query must be tried again. */
export function searchRead(win: SearchWindow | null, query: string): SearchRead {
  if (!win || typeof win.crmGlobalSearchHits !== "function") return { ready: false };
  const found = win.crmGlobalSearchHits(query);
  return { ready: true, hits: isHits(found) ? found : { orders: [], clients: [] } };
}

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
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const query = bar?.query ?? "";
  const wake = () => window.dispatchEvent(new Event("rp-crm-need-working"));

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      setHits(null);
      return;
    }
    wake();
    let stopped = false;
    const attempt = () => {
      const next = readWorkingCrm<SearchWindow, SearchRead>((win) => searchRead(win, q));
      // null: the frame is not mounted yet. ready:false: mounted, search function not there yet.
      if (!next || !next.ready) return false;
      if (!stopped && expandedRef.current) {
        setHits(next.hits);
        setOpen(Boolean(next.hits.orders.length || next.hits.clients.length || q.length > 1));
      }
      return true;
    };
    if (attempt()) return;
    const timer = window.setInterval(() => {
      if (attempt()) window.clearInterval(timer);
    }, 400);
    const stop = window.setTimeout(() => window.clearInterval(timer), 20000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [query]);

  useEffect(() => {
    if (expanded) fieldRef.current?.focus();
  }, [expanded]);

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
    <div className={expanded ? "rp-search is-open" : "rp-search"}>
      <button
        type="button"
        className="rp-search-toggle"
        aria-label={expanded ? "Закрыть поиск" : "Поиск"}
        aria-expanded={expanded}
        onClick={() => {
          setExpanded((value) => {
            const next = !value;
            expandedRef.current = next;
            if (!next) setOpen(false);
            return next;
          });
        }}
      >
        <SearchIcon aria-hidden="true" />
      </button>
      <label className="rp-search-field">
        <SearchIcon aria-hidden="true" />
        <input
          ref={fieldRef}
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
            if (event.key === "Escape") {
              expandedRef.current = false;
              setOpen(false);
              setExpanded(false);
            }
          }}
        />
      </label>
      {show ? (
        <div className="rp-search-results" id={listId} role="listbox" aria-label="Результаты поиска">
          {hits.orders.length ? <div className="rp-search-label">Проекты</div> : null}
          {hits.orders.map((order) => (
            <button key={order.id} type="button" role="option" className="rp-search-hit" onMouseDown={(event) => event.preventDefault()} onClick={() => { expandedRef.current = false; setExpanded(false); goOrder(order.id); }}>
              <b>{order.number}</b>
              <span>{order.client}</span>
              <small>{order.status}</small>
            </button>
          ))}
          {hits.clients.length ? <div className="rp-search-label">Клиенты</div> : null}
          {hits.clients.map((client) => (
            <button key={client.id} type="button" role="option" className="rp-search-hit" onMouseDown={(event) => event.preventDefault()} onClick={() => { expandedRef.current = false; setExpanded(false); goClient(client.name); }}>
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
