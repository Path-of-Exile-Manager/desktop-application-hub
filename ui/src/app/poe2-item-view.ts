import type { Item, ItemMod, ItemProperty, ItemState, Rarity } from "@/design-system";
import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import type { Poe2DamageRange } from "@/generated/Poe2DamageRange";
import type { Poe2Mod } from "@/generated/Poe2Mod";
import type { Poe2ParsedItem } from "@/generated/Poe2ParsedItem";
import { iconUrl } from "./dataset";
import { modSegments } from "./item-view";

// Оценка PoE2 (ядро, src-tauri/src/poe2/appraise.rs) → `Item` дизайн-системы: карточка Price check,
// оверлей, панель «Текущий предмет». Виды модов PoE2, которых нет у PoE1, — подписью тега.

const RARITY: Record<Poe2Appraisal["item"]["rarity"], Rarity> = {
  normal: "normal",
  magic: "magic",
  rare: "rare",
  unique: "unique",
  gem: "gem",
  currency: "currency",
  divinationCard: "divination",
  quest: "normal",
};

const MOD: Record<Poe2Mod["kind"], Pick<ItemMod, "kind" | "tag">> = {
  enchant: { kind: "enchant" },
  implicit: { kind: "implicit" },
  explicit: { kind: "explicit" },
  rune: { kind: "enchant", tag: "rune" },
  addedRune: { kind: "enchant", tag: "added rune" },
  desecrated: { kind: "explicit", tag: "desecrated" },
  fractured: { kind: "fractured" },
  crafted: { kind: "crafted" },
  skill: { kind: "implicit", tag: "skill" },
};

export const poe2Rarity = (rarity: Poe2ParsedItem["rarity"]): Rarity => RARITY[rarity];

const range = (r: Poe2DamageRange) => `${r.min}–${r.max}`;

/** Свойства из игры: урон по видам, крит, атаки, защита, дух — строкой под шапкой карточки. */
export function poe2Properties(item: Poe2ParsedItem): ItemProperty[] {
  const out: ItemProperty[] = [];
  const w = item.weapon;
  if (w) {
    if (w.physical) out.push({ label: "Физ. урон", value: range(w.physical) });
    if (w.fire) out.push({ label: "Огонь", value: range(w.fire) });
    if (w.cold) out.push({ label: "Холод", value: range(w.cold) });
    if (w.lightning) out.push({ label: "Молния", value: range(w.lightning) });
    if (w.chaos) out.push({ label: "Хаос", value: range(w.chaos) });
    if (w.critChance !== null) out.push({ label: "Крит", value: `${w.critChance.toFixed(2)}%` });
    if (w.attacksPerSecond !== null) out.push({ label: "Атак/с", value: w.attacksPerSecond.toFixed(2) });
    if (w.reloadTime !== null) out.push({ label: "Перезарядка", value: `${w.reloadTime.toFixed(2)} с` });
  }
  const d = item.defence;
  if (d?.armour) out.push({ label: "Броня", value: String(d.armour) });
  if (d?.evasion) out.push({ label: "Уклонение", value: String(d.evasion) });
  if (d?.energyShield) out.push({ label: "Энергощит", value: String(d.energyShield) });
  if (d?.block) out.push({ label: "Блок", value: `${d.block}%` });
  if (item.spirit) out.push({ label: "Дух", value: String(item.spirit) });
  return out;
}

export function poe2Mods(mods: Poe2Mod[]): ItemMod[] {
  return mods.flatMap((m) => m.lines.map((line) => ({ ...MOD[m.kind], affix: m.affix ?? undefined, tier: m.tier, segments: modSegments(line) })));
}

export function poe2AppraisalToItem(appraisal: Poe2Appraisal): Item {
  const { item, catalogItem } = appraisal;
  const rarity = RARITY[item.rarity];
  const named = rarity === "rare" || rarity === "unique";
  const states: ItemState[] = [];
  if (item.corrupted) states.push("corrupted");
  if (item.mirrored) states.push("mirrored");
  if (item.unidentified) states.push("unidentified");
  const baseFromCatalog = catalogItem && !named ? (catalogItem.name.ru ?? catalogItem.name.en) : undefined;
  const properties = poe2Properties(item);
  return {
    rarity,
    itemClass: item.itemClass ?? catalogItem?.classId ?? "",
    name: named || rarity === "magic" ? item.name : undefined,
    baseType: item.baseType ?? baseFromCatalog ?? item.name,
    itemLevel: item.itemLevel ?? undefined,
    quality: item.quality ?? undefined,
    properties: properties.length ? properties : undefined,
    mods: poe2Mods(item.mods),
    states: states.length ? states : undefined,
    size: catalogItem ? [catalogItem.size.w, catalogItem.size.h] : undefined,
    iconUrl: iconUrl(catalogItem?.iconSha256),
  };
}
