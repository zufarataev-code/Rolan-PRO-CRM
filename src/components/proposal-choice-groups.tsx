import type { ReactNode } from "react";

import type { SmartStoryLine } from "@/components/smart-proposal-story";

/**
 * Owner, 2026-12-28 (Roger's house): «либо два предложения, либо в одном предложении разные цены, чтобы он
 * мог выбрать… какая ему более нравится». One card per window or room the client picks for, with its 2–3
 * options. The first option is the manager's pick; equal prices say so; the others show the difference.
 * A smart option is one card with its four client lines under it. English only, like the whole page.
 */

type Option = { key: string; lines: SmartStoryLine[]; total: number; selected: boolean };
type Group = { key: string; label: string; options: Option[] };

function usd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

/** Whether the choices need the per-room layout: a heading of their own, or an option of several lines. */
export function hasRoomChoices(lines: SmartStoryLine[]) {
  return lines.some((line) => line.kind === "choice" && (line.choiceLabel || line.choiceOption));
}

export function groupChoiceLines(lines: SmartStoryLine[]): Group[] {
  const groups: Group[] = [];
  for (const line of lines) {
    if (line.kind !== "choice" || !line.choiceGroup) continue;
    let group = groups.find((candidate) => candidate.key === line.choiceGroup);
    if (!group) {
      group = { key: line.choiceGroup, label: line.choiceLabel ?? "", options: [] };
      groups.push(group);
    }
    if (!group.label && line.choiceLabel) group.label = line.choiceLabel;
    const key = line.choiceOption || `line:${line.id}`;
    let option = group.options.find((candidate) => candidate.key === key);
    if (!option) {
      option = { key, lines: [], total: 0, selected: false };
      group.options.push(option);
    }
    option.lines.push(line);
    option.total = Math.round((option.total + (Number(line.amount) || 0)) * 100) / 100;
    option.selected = option.selected || line.selected;
  }
  return groups;
}

/**
 * The $0 lines of a bundle the client reads as «Included: …». A $0 line a paid line already names
 * («Smart power block with voice control and wall switch») is left out, so nothing is said twice.
 */
export function includedNames(lines: { title: string; amount?: number | null }[]) {
  const paid = lines.filter((line) => Number(line.amount) > 0).map((line) => line.title.toLowerCase());
  return lines
    .filter((line) => !(Number(line.amount) > 0))
    .map((line) => line.title)
    .filter((title) => !paid.some((name) => name.includes(title.trim().toLowerCase())));
}

export function ChoiceGroups({
  lines,
  disabled,
  onPick,
  fallbackHeading,
  drawings = {},
}: {
  lines: SmartStoryLine[];
  disabled: boolean;
  onPick: (id: string) => void;
  fallbackHeading: string;
  drawings?: Record<string, ReactNode>;
}) {
  const groups = groupChoiceLines(lines);
  return (
    <>
      {groups.map((group) => {
        const pick = group.options[0];
        return (
          <div key={group.key} className="spc-room" data-choice-room={group.key}>
            <div className="spc-room-head">
              <h3>{group.label ? `${group.label} · pick one` : fallbackHeading}</h3>
            </div>
            <div className="sps-lines">
              {group.options.map((option, index) => {
                const first = option.lines[0];
                const bundle = option.lines.length > 1;
                const same = group.options.some((other) => other !== option && Math.abs(other.total - option.total) < 0.005);
                const diff = index > 0 && !same ? Math.round((option.total - pick.total) * 100) / 100 : 0;
                return (
                  <button
                    key={option.key}
                    type="button"
                    className={`sps-line spl-choice spc-option${option.selected ? " is-added" : ""}`}
                    aria-pressed={option.selected}
                    disabled={disabled}
                    onClick={() => onPick(first.id)}
                  >
                    <span className="spc-dot" aria-hidden="true" />
                    <div className="spc-body">
                      <h3>
                        {first.choiceTitle || first.title}
                        {group.options.length > 1 && index === 0 ? <span className="spc-tag is-pick">Our pick</span> : null}
                        {same ? <span className="spc-tag">Same price</span> : null}
                      </h3>
                      {!bundle && first.detail ? <p>{first.detail}</p> : null}
                      {!bundle && first.scope?.length ? <p className="spl-scope">{first.scope.join(" · ")}</p> : null}
                      {!bundle && first.specs?.length ? (
                        <span className="proposal-detail-chips sps-specs">
                          {first.specs.map((spec) => <span key={spec} className="chip chip-spec">{spec}</span>)}
                        </span>
                      ) : null}
                      {!bundle ? drawings[first.id] ?? null : null}
                    </div>
                    <div className="sps-price">
                      {bundle ? usd(option.total) : first.price}
                      {diff ? <span className="spc-diff">{usd(Math.abs(diff))} {diff < 0 ? "less" : "more"}</span> : null}
                    </div>
                    {bundle ? (
                      <div className="spc-sub">
                        {/* Owner, 2026-12-28: the switch and the voice control are part of the smart block, not $0 lines. */}
                        {option.lines.filter((line) => Number(line.amount) > 0).map((line) => (
                          <div key={line.id}><span>{line.title}</span><span>{line.price}</span></div>
                        ))}
                        {includedNames(option.lines).length ? (
                          <div className="spc-included" data-included-lines>
                            <span>Included: {includedNames(option.lines).join(", ")}</span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
