import type { Item, ItemMod, ItemState, Rarity } from "@/design-system";
import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import type { Poe2Mod } from "@/generated/Poe2Mod";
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
  return {
    rarity,
    itemClass: item.itemClass ?? catalogItem?.classId ?? "",
    name: named || rarity === "magic" ? item.name : undefined,
    baseType: item.baseType ?? baseFromCatalog ?? item.name,
    itemLevel: item.itemLevel ?? undefined,
    quality: item.quality ?? undefined,
    mods: poe2Mods(item.mods),
    states: states.length ? states : undefined,
    size: catalogItem ? [catalogItem.size.w, catalogItem.size.h] : undefined,
    iconUrl: iconUrl(catalogItem?.iconSha256),
  };
}
