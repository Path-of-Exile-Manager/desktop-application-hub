import type { DemoRoute } from "../api";

// Демо «Несопоставленные строки»: строки, фильтры и постраничный вывод как у api-admin; привязка запоминается.

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

type Line = {
  source: string;
  externalId: string;
  category: string;
  name: string;
  baseType: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  seenCount: number;
  resolvedItemId: string | null;
};

const line = (source: string, category: string, externalId: string, name: string, baseType: string | null, seenCount: number, lastMinutes: number, resolvedItemId: string | null = null): Line => ({
  source,
  externalId,
  category,
  name,
  baseType,
  firstSeenAt: ago(lastMinutes + seenCount * 15),
  lastSeenAt: ago(lastMinutes),
  seenCount,
  resolvedItemId,
});

const lines: Line[] = [
  line("NINJA", "SkillGem", "bladefall-of-impaling-20-20", "Bladefall of Impaling", null, 412, 6),
  line("NINJA", "SkillGem", "transfigured-cyclone-of-tumult-21-23c", "Cyclone of Tumult", null, 388, 6),
  line("NINJA", "UniqueArmour", "the-apostate-cabalist-silk-robe", "The Apostate", "Cabalist Silk Robe", 301, 6),
  line("WATCH", "currency", "hinekoras-lock", "Hinekora's Lock", null, 287, 21),
  line("NINJA", "UniqueJewel", "megalomaniac-medium-cluster-jewel-3passives", "Megalomaniac", "Medium Cluster Jewel", 240, 6),
  line("NINJA", "Fragment", "reality-fragment", "Reality Fragment", null, 198, 6),
  line("WATCH", "gem", "awakened-spell-echo-support-5-20", "Awakened Spell Echo Support", null, 176, 21),
  line("NINJA", "Scarab", "horned-scarab-of-awakening", "Horned Scarab of Awakening", null, 133, 6),
  line("NINJA", "Currency", "mirror-shard", "Mirror Shard", null, 97, 6, "base:Metadata/Items/Currency/CurrencyDuplicateShard"),
  line("TFT", "bulk", "compasses-delirium-6", "Delirium Compass (6 uses)", null, 64, 4300),
  line("NINJA", "Beast", "wild-brambleback", "Wild Brambleback", null, 52, 6),
  line("WATCH", "uniqueweapon", "kingmaker-despot-axe", "Kingmaker", "Despot Axe", 41, 21),
  line("NINJA", "Tattoo", "tattoo-of-the-hinekora-deathspeaker", "Tattoo of the Hinekora Deathspeaker", null, 33, 6),
  line("NINJA", "Omen", "omen-of-the-ancients", "Omen of the Ancients", null, 18, 6),
  line("WATCH", "map", "valdos-rest-t17", "Valdo's Rest", "Map (Tier 17)", 9, 21),
  line("NINJA", "DivinationCard", "the-insane-cat", "The Insane Cat", null, 1, 30, "base:Metadata/Items/DivinationCards/DivinationCardTheInsaneCat"),
];

const catalog = [
  { id: "base:Metadata/Items/Gems/SkillGemBladefall", nameEn: "Bladefall", nameRu: "Падающие клинки", kind: "GEM", classId: "Active Skill Gem", unique: false, baseName: null, removed: false },
  { id: "base:Metadata/Items/Gems/SkillGemBladefallAltX", nameEn: "Bladefall of Impaling", nameRu: "Падающие клинки пронзания", kind: "GEM", classId: "Active Skill Gem", unique: false, baseName: null, removed: false },
  { id: "base:Metadata/Items/Gems/SkillGemBladefallAltY", nameEn: "Bladefall of Volleys", nameRu: "Падающие клинки залпа", kind: "GEM", classId: "Active Skill Gem", unique: false, baseName: null, removed: true },
  { id: "base:Metadata/Items/Gems/SkillGemCycloneAltX", nameEn: "Cyclone of Tumult", nameRu: "Вихрь смятения", kind: "GEM", classId: "Active Skill Gem", unique: false, baseName: null, removed: false },
  { id: "unique:The Apostate:Metadata/Items/Armours/BodyArmours/BodyInt16", nameEn: "The Apostate", nameRu: "Отступник", kind: "EQUIPMENT", classId: "Body Armour", unique: true, baseName: "Cabalist Silk Robe", removed: false },
  { id: "base:Metadata/Items/Currency/HinekorasLock", nameEn: "Hinekora's Lock", nameRu: "Локон Хинекоры", kind: "CURRENCY", classId: "StackableCurrency", unique: false, baseName: null, removed: false },
  { id: "unique:Megalomaniac:Metadata/Items/Jewels/JewelPassiveTreeExpansionMedium", nameEn: "Megalomaniac", nameRu: "Мегаломан", kind: "JEWEL", classId: "Jewel", unique: true, baseName: "Medium Cluster Jewel", removed: false },
  { id: "base:Metadata/Items/MapFragments/CurrencyRealityFragment", nameEn: "Reality Fragment", nameRu: "Фрагмент реальности", kind: "FRAGMENT", classId: "MapFragment", unique: false, baseName: null, removed: false },
  { id: "base:Metadata/Items/Scarabs/ScarabAwakening", nameEn: "Horned Scarab of Awakening", nameRu: "Рогатый скарабей пробуждения", kind: "FRAGMENT", classId: "MapFragment", unique: false, baseName: null, removed: false },
  { id: "base:Metadata/Items/Currency/CurrencyDuplicateShard", nameEn: "Mirror Shard", nameRu: "Осколок зеркала", kind: "CURRENCY", classId: "StackableCurrency", unique: false, baseName: null, removed: false },
  { id: "base:Metadata/Items/DivinationCards/DivinationCardTheInsaneCat", nameEn: "The Insane Cat", nameRu: "Безумная кошка", kind: "CARD", classId: "DivinationCard", unique: false, baseName: null, removed: false },
  { id: "unique:Kingmaker:Metadata/Items/Weapons/TwoHandWeapons/TwoHandAxes/TwoHandAxe22", nameEn: "Kingmaker", nameRu: "Творец королей", kind: "EQUIPMENT", classId: "Two Hand Axe", unique: true, baseName: "Despot Axe", removed: false },
  { id: "base:Metadata/Items/Currency/OmenOfTheAncients", nameEn: "Omen of the Ancients", nameRu: "Знамение древних", kind: "CURRENCY", classId: "StackableCurrency", unique: false, baseName: null, removed: false },
];

const has = (text: string | null | undefined, needle: string) => !!text && text.toLowerCase().includes(needle);

export const routes: DemoRoute[] = [
  {
    method: "GET",
    path: /^\/v1\/price-unmatched$/,
    reply: (_m, { query = {} }) => {
      const needle = String(query.search ?? "").toLowerCase();
      const category = String(query.category ?? "").toLowerCase();
      const matching = lines.filter(
        (l) =>
          (!query.source || l.source === query.source) &&
          (!category || l.category.toLowerCase() === category) &&
          (!needle || has(l.name, needle)) &&
          (query.includeResolved === true || query.includeResolved === "true" || !l.resolvedItemId),
      );
      const offset = Number(query.offset ?? 0);
      const limit = Number(query.limit ?? 50);
      return { items: matching.slice(offset, offset + limit), total: matching.length };
    },
  },
  {
    method: "POST",
    path: /^\/v1\/price-unmatched\/resolve$/,
    reply: (_m, { body }) => {
      const b = (body ?? {}) as { source?: string; externalId?: string; itemId?: string };
      const found = lines.find((l) => l.source === b.source && l.externalId === b.externalId);
      if (found) found.resolvedItemId = b.itemId ?? null;
      return found ?? null;
    },
  },
  {
    method: "GET",
    path: /^\/v1\/items$/,
    reply: (_m, { query = {} }) => {
      const needle = String(query.search ?? "").toLowerCase();
      // Как у api-admin: точные совпадения первыми.
      return catalog
        .filter((i) => has(i.nameEn, needle) || has(i.nameRu, needle))
        .sort((a, b) => Number(b.nameEn.toLowerCase() === needle) - Number(a.nameEn.toLowerCase() === needle))
        .slice(0, Number(query.limit ?? 20));
    },
  },
];
