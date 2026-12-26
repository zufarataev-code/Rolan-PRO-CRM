"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  EMPTY_PROJECT_FILTER,
  parseProjectFilter,
  projectFilterQuery,
  readStoredProjectFilter,
  serializeProjectFilter,
  writeStoredProjectFilter,
  type ProjectBoardFilter,
} from "./project-filter";

function readUrlFilter() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (![...params.keys()].some((key) => ["unit", "period", "offset", "stages", "tags", "bez", "withoutMeasure"].includes(key))) return null;
  return parseProjectFilter(params);
}

function writeUrl(filter: ProjectBoardFilter) {
  const next = `${window.location.pathname}${projectFilterQuery(filter)}${window.location.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(window.history.state, "", next);
}

/**
 * The filter of «Проекты»: one period for the board and «Список», stages and tags for «Список».
 * The URL wins; otherwise this browser's last choice.
 */
export function useProjectFilter() {
  const [filter, setFilterState] = useState<ProjectBoardFilter>(EMPTY_PROJECT_FILTER);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const fromUrl = readUrlFilter();
    const next = fromUrl ?? readStoredProjectFilter() ?? EMPTY_PROJECT_FILTER;
    setFilterState(next);
    writeStoredProjectFilter(next);
    writeUrl(next);
    setReady(true);
    const onPop = () => {
      const restored = readUrlFilter() ?? readStoredProjectFilter() ?? EMPTY_PROJECT_FILTER;
      setFilterState(restored);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const setFilter = useCallback((patch: Partial<ProjectBoardFilter> | ((current: ProjectBoardFilter) => ProjectBoardFilter)) => {
    setFilterState((current) => {
      const next = typeof patch === "function" ? patch(current) : { ...current, ...patch };
      if (next.unit === "all") next.offset = 0;
      writeStoredProjectFilter(next);
      writeUrl(next);
      return next;
    });
  }, []);

  const query = useMemo(() => serializeProjectFilter(filter).toString(), [filter]);
  return { filter, setFilter, query, ready };
}
