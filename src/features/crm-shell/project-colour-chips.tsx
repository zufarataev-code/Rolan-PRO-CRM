import type { CSSProperties } from "react";
import { DIRECTIONS, type DirectionKey } from "../legacy-crm/entity-tokens";
import { CALENDAR_WORK_COLORS, solidCardColors } from "./calendar";

// This palette is intentionally limited to Calendar/Kanban chips; other CRM screens keep their existing tokens.
export const MARKER_DIRECTION_COLORS: Record<DirectionKey, string> = {
  smart: "#A855F7", solar: "#F97316", protective: "#3B82F6", decorative: "#22C55E", privacy: "#94A3B8",
};

const WORK_LABELS: Record<string, string> = {
  film: "Монтаж", electric: "Электрика", finish: "Стройка",
  silicone: "Силикон", other: "Работа",
};

/** Separate directions from work labels. Unknown data stays uncoloured. */
export function ColourChips({ directions = [], workKinds = [], compact = false }: {
  directions?: string[]; workKinds?: string[]; compact?: boolean;
}) {
  const items = [
    ...[...new Set(directions)].flatMap(key => {
      const tone = Object.hasOwn(DIRECTIONS, key) ? DIRECTIONS[key as DirectionKey] : undefined;
      return tone ? [{ key: "dir-" + key, name: tone.short, color: MARKER_DIRECTION_COLORS[key as DirectionKey], direction: true }] : [];
    }),
    ...[...new Set(workKinds)].flatMap(key => {
      const color = Object.hasOwn(CALENDAR_WORK_COLORS, key) ? CALENDAR_WORK_COLORS[key as keyof typeof CALENDAR_WORK_COLORS] : undefined;
      return color ? [{ key: "work-" + key, name: WORK_LABELS[key], color, direction: false }] : [];
    }),
  ];
  if (!items.length) return null;
  return <span className="crm-semantic-chips" data-compact={compact || undefined}>
    {items.map(item => {
      const { bg, ink } = solidCardColors(item.color);
      const style = { "--semantic": item.color, "--semantic-bg": bg, "--semantic-ink": ink } as CSSProperties;
      return <span key={item.key} title={item.name} data-semantic={item.direction ? "direction" : "work"} className="crm-semantic-chip" style={style}>{item.name}</span>;
    })}
  </span>;
}
