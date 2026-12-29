/**
 * Owner, 2026-12-28 (call, Roger's house): «КП должна быть сумма… комнаты, сумма, потом смарт, сумма, смарт-пленка
 * или просто пленка кухня и стоимость, две общие стоимости. Стоимость общая со смартом… Total Project, и Total
 * сумма Project без смарта… И его скидка». When one window or room is offered as smart film or as plain film, the
 * client reads: the rooms that stay as they are with their sum, that room's two options with their sums, then two
 * totals (with smart, without smart), each with the price before the promo, the promo and the price after.
 */
import { choiceGroupOfFields, choiceLabelOfFields, choiceOptionKey } from "./choice-groups";
import { clientScenarioTotal, type PromoLineItem } from "./promo-offer";
import { proposalItemDirection } from "./service-showcase";

type Item = PromoLineItem & { proposal_item_id?: unknown; item_kind?: unknown; [key: string]: unknown };
type Offer = Parameters<typeof clientScenarioTotal>[1];

export type ScenarioTotals = {
  base: { label: string; total: number };
  choice: { label: string; smart: { title: string; total: number }; plain: { title: string; total: number } };
  withSmart: ReturnType<typeof clientScenarioTotal>;
  withoutSmart: ReturnType<typeof clientScenarioTotal>;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const sum = (items: Item[]) => round2(items.reduce((total, item) => total + (Number(item.line_price) || 0), 0));

function isSmart(item: Item) {
  const fields = item.dynamic_fields && typeof item.dynamic_fields === "object" ? (item.dynamic_fields as Record<string, unknown>) : {};
  return Boolean(fields.smart_role) || proposalItemDirection(item as never) === "smart";
}

function optionTitle(items: Item[]) {
  const fields = (items[0]?.dynamic_fields ?? {}) as Record<string, unknown>;
  return typeof fields.choice_title === "string" && fields.choice_title.trim() ? fields.choice_title.trim() : String(items[0]?.title_en ?? items[0]?.title ?? "");
}

/** Null unless exactly one room is offered both ways (smart film or plain film); other КП keep their layout. */
export function proposalScenarioTotals(items: Item[], offer: Offer): ScenarioTotals | null {
  const list = Array.isArray(items) ? items : [];
  const groups = new Map<string, Map<string, Item[]>>();
  for (const item of list) {
    const group = choiceGroupOfFields(item.dynamic_fields);
    if (!group) continue;
    const options = groups.get(group) ?? new Map<string, Item[]>();
    const key = choiceOptionKey({ id: String(item.proposal_item_id ?? ""), fields: item.dynamic_fields });
    options.set(key, [...(options.get(key) ?? []), item]);
    groups.set(group, options);
  }
  const mixed = [...groups.entries()].filter(([, options]) => {
    const kinds = [...options.values()].map((option) => option.some(isSmart));
    return kinds.includes(true) && kinds.includes(false);
  });
  if (mixed.length !== 1) return null;
  const [groupKey, options] = mixed[0];
  const smart = [...options.values()].find((option) => option.some(isSmart))!;
  const plain = [...options.values()].find((option) => !option.some(isSmart))!;
  // Everything else the client keeps: lines outside any choice, and the picked option of other choices.
  const rest = list.filter((item) => {
    const group = choiceGroupOfFields(item.dynamic_fields);
    if (group === groupKey) return false;
    return item.client_selected === true;
  });
  const label = choiceLabelOfFields(smart[0]?.dynamic_fields) || choiceLabelOfFields(plain[0]?.dynamic_fields) || "This room";
  const restSolar = rest.some((item) => proposalItemDirection(item as never) === "solar");
  return {
    base: { label: restSolar ? "Rooms with solar film" : "The rest of the project", total: sum(rest) },
    choice: { label, smart: { title: optionTitle(smart), total: sum(smart) }, plain: { title: optionTitle(plain), total: sum(plain) } },
    withSmart: clientScenarioTotal([...rest, ...smart], offer),
    withoutSmart: clientScenarioTotal([...rest, ...plain], offer),
  };
}
