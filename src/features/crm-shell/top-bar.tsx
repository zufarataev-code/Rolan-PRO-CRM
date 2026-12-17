"use client";

import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

type TopBarState = {
  tools: HTMLElement | null;
  setTools: (node: HTMLElement | null) => void;
  menuTools: HTMLElement | null;
  setMenuTools: (node: HTMLElement | null) => void;
  claimed: boolean;
  setClaimed: (value: boolean) => void;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
};

const TopBarContext = createContext<TopBarState | null>(null);

export function TopBarProvider({ children }: { children: ReactNode }) {
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [menuTools, setMenuTools] = useState<HTMLElement | null>(null);
  const [claimed, setClaimed] = useState(false);
  const [query, setQuery] = useState("");
  return <TopBarContext.Provider value={{ tools, setTools, menuTools, setMenuTools, claimed, setClaimed, query, setQuery }}>{children}</TopBarContext.Provider>;
}

export function useTopBar() {
  return useContext(TopBarContext);
}

/** The one search box in the top bar. Pages filter with the same text. */
export function useCrmSearchQuery() {
  const bar = useContext(TopBarContext);
  if (!bar) return ["", (() => undefined) as Dispatch<SetStateAction<string>>] as const;
  return [bar.query, bar.setQuery] as const;
}
