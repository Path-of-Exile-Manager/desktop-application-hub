import type { DemoRoute } from "../api";

type Token = { generated: string | null; manual: string | null; overlaps: string[] };
type Entry = {
  kind: "MOD" | "PROPERTY";
  id: string;
  label: string | null;
  lines: { en: string[]; ru: string[] | null };
  en: Token;
  ru: Token | null;
  removed: boolean;
};

const t = (generated: string | null, manual: string | null = null, overlaps: string[] = []): Token => ({ generated, manual, overlaps });

const mod = (id: string, en: string[], ru: string[] | null, enToken: Token, ruToken: Token | null, removed = false): Entry => ({
  kind: "MOD",
  id,
  label: null,
  lines: { en, ru },
  en: enToken,
  ru: ruToken,
  removed,
});

const prop = (id: string, label: string, en: string, ru: string, enToken: Token, ruToken: Token): Entry => ({
  kind: "PROPERTY",
  id,
  label,
  lines: { en: [en], ru: [ru] },
  en: enToken,
  ru: ruToken,
  removed: false,
});

// Состояние демо: сохранение токена меняет строку, чтобы было видно результат.
const data: { mods: Entry[]; properties: Entry[] } = {
  mods: [
    mod("map:area-contains-many-totems", ["Area contains many Totems"], ["Область содержит много тотемов"], t("y t"), t("о тот")),
    mod("map:monsters-reflect-physical-damage", ["Monsters reflect #% of Physical Damage"], ["Монстры отражают #% физического урона"], t("f ph", "eflec.*ph"), t("ют.*физ")),
    mod(
      "map:monsters-reflect-elemental-damage",
      ["Monsters reflect #% of Elemental Damage"],
      ["Монстры отражают #% урона от стихий"],
      t("f el", null, ["map:monsters-reflect-elemental-damage:nightmare"]),
      t("т.*стих", null, ["map:monsters-reflect-elemental-damage:nightmare"]),
    ),
    mod(
      "map:monsters-reflect-elemental-damage:nightmare",
      ["Monsters reflect #% of Elemental Damage", "Monsters have #% chance to Avoid Elemental Ailments"],
      ["Монстры отражают #% урона от стихий", "Монстры имеют #% шанс избежать стихийных состояний"],
      t("f el", null, ["map:monsters-reflect-elemental-damage"]),
      t("т.*стих", null, ["map:monsters-reflect-elemental-damage"]),
    ),
    mod("map:players-cannot-regenerate-life-mana-es", ["Players cannot Regenerate Life, Mana or Energy Shield"], ["Игроки не могут восстанавливать здоровье, ману или энергетический щит"], t("rege"), t("восс")),
    mod("map:players-have-less-recovery-rate", ["Players have #% less Recovery Rate of Life and Energy Shield"], ["У игроков на #% меньше скорость восстановления здоровья и энергетического щита"], t(null), t("нье зд")),
    mod("map:less-cooldown-recovery", ["Players have #% less Cooldown Recovery Rate"], ["У игроков на #% меньше скорость восстановления умений"], t("oldo"), t(null, "ть восст.*уме")),
    mod("map:monsters-cannot-be-stunned", ["Monsters cannot be Stunned"], null, t("be stu"), null),
    mod("map:unique-boss-deals-damage", ["Unique Boss deals #% increased Damage", "Unique Boss has #% increased Attack and Cast Speed"], ["Уникальный босс наносит на #% больше урона"], t("s dea"), t("с нан")),
    mod("map:area-has-patches-of-shocked-ground", ["Area has patches of Shocked Ground which increase Damage taken by #%"], ["В области есть участки земли с электризацией"], t("ked g"), t("ктри")),
    mod("map:monsters-have-onslaught", ["Monsters have Onslaught"], ["Монстры имеют натиск"], t("onsl"), t("нати"), true),
    mod("map:monsters-poison-on-hit", ["Monsters Poison on Hit"], ["Монстры отравляют при ударе"], t("pois"), t("отрав")),
    mod("map:players-are-cursed-with-vulnerability", ["Players are Cursed with Vulnerability"], ["Игроки прокляты уязвимостью"], t("vul"), t("уязв")),
    mod("map:players-are-cursed-with-temporal-chains", ["Players are Cursed with Temporal Chains"], ["Игроки прокляты оковами времени"], t("tem"), t("око")),
  ],
  properties: [
    prop("quantity", "Количество предметов", "Item Quantity: +#%", "Количество предметов: +#%", t("m q"), t("во п")),
    prop("rarity", "Редкость предметов", "Item Rarity: +#%", "Редкость предметов: +#%", t("m r"), t("сть п")),
    prop("quality-pack-size", "Размер групп монстров", "Monster Pack Size: +#%", "Размер групп монстров: +#%", t("k s"), t("р гр", "азмер гр")),
    prop("quality", "Качество", "Quality: +#%", "Качество: +#%", t("ty:"), t("во:")),
    prop("state-corrupted", "Осквернена", "Corrupted", "Осквернено", t("pted"), t("скве")),
    prop("type-shaper", "Карта Создателя", "Shaped", "Изменено Создателем", t(null), t("созд")),
  ],
};

function setToken(body: { kind: "MOD" | "PROPERTY"; id: string; language: "en" | "ru"; token: string | null }) {
  const list = body.kind === "MOD" ? data.mods : data.properties;
  const entry = list.find((e) => e.id === body.id);
  const token = entry?.[body.language];
  if (token) token.manual = body.token;
  return entry ?? null;
}

export const routes: DemoRoute[] = [
  { method: "GET", path: /^\/v1\/map-search$/, reply: () => structuredClone(data) },
  { method: "POST", path: /^\/v1\/map-search\/token$/, reply: (_, o) => setToken(o.body as Parameters<typeof setToken>[0]) },
];
