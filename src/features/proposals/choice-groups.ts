/**
 * Owner, 2026-12-28 (Roger's house): «на одном объекте две плёнки… выбрать между тёмным зеркалом либо NS…
 * на кухне окно, там и смарт, и обычное. И он хочет выбрать между». One КП, and for a window or a room the
 * manager gives 2–3 options. Each option is one line (a film) or several lines sold together (smart film is
 * four client lines: film with installation, electrical installation, zone connection, the extra switch).
 *
 * dynamic_fields on a line:
 *   choice_group  — the window or room the client picks for ("film_variant:kitchen"); one option stays picked;
 *   choice_option — lines with the same value are one option and are picked together (a bundle);
 *   choice_label  — the heading the client reads for the group («Kitchen window»), English.
 * A line with a group and no choice_option is an option by itself (the film variants of PR 871/953).
 */

type Fields = Record<string, unknown> | null | undefined;

function field(fields: unknown, key: string, max: number) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return "";
  const value = (fields as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function choiceGroupOfFields(fields: unknown) {
  return field(fields, "choice_group", 60);
}

export function choiceOptionOfFields(fields: unknown) {
  return field(fields, "choice_option", 60);
}

export function choiceLabelOfFields(fields: unknown) {
  return field(fields, "choice_label", 80);
}

export type ChoiceMember = { id: string; fields: Fields | unknown; selected: boolean };

/** The option a line belongs to: its choice_option, else the line itself. */
export function choiceOptionKey(member: Pick<ChoiceMember, "id" | "fields">) {
  return choiceOptionOfFields(member.fields) || `line:${member.id}`;
}

/**
 * Which lines stay picked. In each group exactly one option is picked, all of its lines together:
 * the option of a line in `picked` (the client's newest tap), else the option already picked, else the
 * first option (the manager's recommendation). Lines outside any group are not in the result.
 */
export function resolveChoiceSelection(members: ChoiceMember[], picked?: Iterable<string>) {
  const want = new Set(picked ?? []);
  const groups = new Map<string, ChoiceMember[]>();
  for (const member of members) {
    const group = choiceGroupOfFields(member.fields);
    if (!group) continue;
    groups.set(group, [...(groups.get(group) ?? []), member]);
  }
  const result = new Map<string, boolean>();
  for (const list of groups.values()) {
    const keep =
      list.find((member) => want.has(member.id)) ??
      list.find((member) => member.selected) ??
      list[0];
    const option = choiceOptionKey(keep);
    for (const member of list) result.set(member.id, choiceOptionKey(member) === option);
  }
  return result;
}

/** The client taps one option: every line of its group follows, the rest of the КП stays as it is. */
export function pickChoiceOption<T extends { proposal_item_id: string; client_selected?: boolean; dynamic_fields?: unknown }>(items: T[], itemId: string): T[] {
  const tapped = items.find((item) => item.proposal_item_id === itemId);
  const group = choiceGroupOfFields(tapped?.dynamic_fields);
  if (!tapped || !group) return items;
  const option = choiceOptionKey({ id: tapped.proposal_item_id, fields: tapped.dynamic_fields });
  return items.map((item) =>
    choiceGroupOfFields(item.dynamic_fields) === group
      ? { ...item, client_selected: choiceOptionKey({ id: item.proposal_item_id, fields: item.dynamic_fields }) === option }
      : item,
  );
}

/** Refuse an empty scope even if the client submits radio choices directly. */
export function allRoomsDeferred(items: Array<{ dynamic_fields?: unknown; client_selected?: boolean | null }>) {
  const declined = items.filter(item => item.client_selected && (item.dynamic_fields as Fields)?.deferred_room === true);
  return declined.length > 0 && !items.some(item => item.client_selected && Number((item.dynamic_fields as Fields)?.scope_sqft) > 0);
}
