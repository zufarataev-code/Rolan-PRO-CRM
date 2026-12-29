"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";

import { readWorkingCrm } from "@/features/crm-shell/working-frame";
import { useTopBar } from "@/features/crm-shell/top-bar";

type OrderHit = { id: string; number: string; client: string; status: string; date: string };
type ClientHit = { id: string; name: string; phone: string; email: string };
type Hits = { orders: OrderHit[]; clients: ClientHit[] };

type SearchWindow = { crmGlobalSearchHits?: (query: string) => Hits };

export type SearchRead = { ready: false } | { ready: true; hits: Hits };

/**
 * How long a query waits for the working CRM to start before the field says so. The working CRM is a whole
 * page loaded in the background; on a slow phone connection it can take longer than a few seconds.
 */
export const SEARCH_WAIT_MS = 60_000;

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
export function GlobalSearch({ clients = true }: { clients?: boolean } = {}) {
  const bar = useTopBar();
  const router = useRouter();
  const pathname = usePathname();
  const listId = useId();
  const [hits, setHits] = useState<Hits | null>(null);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // "waiting": the working CRM has not started yet; "late": it did not start in SEARCH_WAIT_MS.
  const [waiting, setWaiting] = useState<"no" | "waiting" | "late">("no");
  // Results are shown while the person is using the field. On a computer the field is always on screen,
  // so typing in it is what turns results on (the toggle exists only on a phone). Closing the field, Escape
  // or a picked result turns them off, also for an answer that arrives after that.
  const activeRef = useRef(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const query = bar?.query ?? "";
  const wake = () => window.dispatchEvent(new Event("rp-crm-need-working"));

  useEffect(() => {
    const q = query.trim();
    if (q.length < 1) {
      setHits(null);
      setWaiting("no");
      return;
    }
    wake();
    let stopped = false;
    const attempt = () => {
      const found = readWorkingCrm<SearchWindow, SearchRead>((win) => searchRead(win, q));
      // An installer has no list of clients: he finds his own jobs only.
      const next = found?.ready && !clients ? { ready: true as const, hits: { orders: found.hits.orders, clients: [] } } : found;
      // null: the frame is not mounted yet. ready:false: mounted, search function not there yet.
      if (!next || !next.ready) return false;
      if (!stopped) {
        setWaiting("no");
        if (activeRef.current) {
          setHits(next.hits);
          setOpen(Boolean(next.hits.orders.length || next.hits.clients.length || q.length > 1));
        }
      }
      return true;
    };
    if (attempt()) return;
    setWaiting("waiting");
    const timer = window.setInterval(() => {
      if (!attempt()) return;
      window.clearInterval(timer);
      window.clearTimeout(stop);
    }, 400);
    const stop = window.setTimeout(() => {
      window.clearInterval(timer);
      if (!stopped) setWaiting("late");
    }, SEARCH_WAIT_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [query, clients]);

  useEffect(() => {
    if (expanded) fieldRef.current?.focus();
  }, [expanded]);

  // Owner, 2026-12-18: «сверху выпадающий список, и ничего с ним сделать не могу». The results stayed open over
  // the page until Escape, so a tap on a found client's card landed under them. A tap or click anywhere outside
  // the search, or moving to another screen, now closes them. The typed text stays and keeps filtering the list.
  useEffect(() => {
    if (!open && !expanded) return;
    const close = () => {
      activeRef.current = false;
      setOpen(false);
      setExpanded(false);
    };
    const outside = (event: Event) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      close();
    };
    // A tap inside a working CRM screen (an iframe) never reaches this document; the window losing focus shows it.
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", close);
    };
  }, [open, expanded]);

  useEffect(() => {
    activeRef.current = false;
    setOpen(false);
    setExpanded(false);
  }, [pathname]);

  if (!bar) return null;
  const typed = query.trim().length > 0;
  const show = open && hits && typed && waiting === "no";
  const note = open && typed && waiting !== "no"
    ? waiting === "waiting" ? "Загружаю поиск…" : "Поиск ещё не загрузился. Обновите страницу."
    : "";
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
    <div ref={rootRef} className={expanded ? "rp-search is-open" : "rp-search"}>
      <button
        type="button"
        className="rp-search-toggle"
        aria-label={expanded ? "Закрыть поиск" : "Поиск"}
        aria-expanded={expanded}
        onClick={() => {
          setExpanded((value) => {
            const next = !value;
            activeRef.current = next;
            if (!next) setOpen(false);
            return next;
          });
        }}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="#8FD0B4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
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
            activeRef.current = true;
            bar.setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            activeRef.current = true;
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              activeRef.current = false;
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
            <button key={order.id} type="button" role="option" className="rp-search-hit" onMouseDown={(event) => event.preventDefault()} onClick={() => { activeRef.current = false; setExpanded(false); goOrder(order.id); }}>
              <b>{order.number}</b>
              <span>{order.client}</span>
              <small>{order.status}</small>
            </button>
          ))}
          {hits.clients.length ? <div className="rp-search-label">Клиенты</div> : null}
          {hits.clients.map((client) => (
            <button key={client.id} type="button" role="option" className="rp-search-hit" onMouseDown={(event) => event.preventDefault()} onClick={() => { activeRef.current = false; setExpanded(false); goClient(client.name); }}>
              <b>{client.name}</b>
              <span>{client.phone}</span>
              {client.email ? <small>{client.email}</small> : null}
            </button>
          ))}
          {!hits.orders.length && !hits.clients.length ? <div className="rp-search-empty">Ничего не найдено</div> : null}
        </div>
      ) : note ? (
        <div className="rp-search-results" id={listId} role="status">
          <div className="rp-search-empty">{note}</div>
        </div>
      ) : null}
    </div>
  );
}
