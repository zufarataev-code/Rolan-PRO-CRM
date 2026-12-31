"use client";

import { useEffect, useState, type RefObject } from "react";

/** One shared visibility policy for per-card reads. Keep it monotonic: scrolling away never tears down edits. */
export function useNearViewport(ref: RefObject<HTMLElement | null>, rootMargin = "200px") {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    }, { rootMargin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, seen, rootMargin]);
  return seen;
}
