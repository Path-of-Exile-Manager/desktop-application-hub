import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import type { Poe2DamageRange } from "@/generated/Poe2DamageRange";
import type { Poe2ParsedItem } from "@/generated/Poe2ParsedItem";
import type { Poe2WeaponProps } from "@/generated/Poe2WeaponProps";

// Пул предметов PoE2: пользователь кладёт пойманные предметы («В пул») и сравнивает с ними новые
// того же класса. Здесь — расчёты без React: урон оружия, снимок предмета, сравнение статов модов.

/** Урон оружия по видам. С атаками в секунду — DPS, без них — средний удар. */
export type Poe2Damage = {
  perSecond: boolean;
  physical: number;
  fire: number;
  cold: number;
  lightning: number;
  elemental: number;
  chaos: number;
  total: number;
  attacksPerSecond: number | null;
  critChance: number | null;
  reloadTime: number | null;
};

const average = (r: Poe2DamageRange | null) => (r ? (r.min + r.max) / 2 : 0);

/** `null` — не оружие: нет ни урона, ни атак в секунду. */
export function poe2Damage(weapon: Poe2WeaponProps | null | undefined): Poe2Damage | null {
  if (!weapon) return null;
  const hasDamage = !!(weapon.physical || weapon.fire || weapon.cold || weapon.lightning || weapon.chaos);
  if (!hasDamage && !weapon.attacksPerSecond) return null;
  const k = weapon.attacksPerSecond ?? 1;
  const physical = average(weapon.physical) * k;
  const fire = average(weapon.fire) * k;
  const cold = average(weapon.cold) * k;
  const lightning = average(weapon.lightning) * k;
  const elemental = fire + cold + lightning;
  const chaos = average(weapon.chaos) * k;
  return {
    perSecond: !!weapon.attacksPerSecond,
    physical,
    fire,
    cold,
    lightning,
    elemental,
    chaos,
    total: physical + elemental + chaos,
    attacksPerSecond: weapon.attacksPerSecond,
    critChance: weapon.critChance,
    reloadTime: weapon.reloadTime,
  };
}

/** Предмет в пуле: снимок разбора из игры. */
export type Poe2PoolEntry = {
  id: string;
  /** Подпись пользователя; `null` — имя предмета. */
  label: string | null;
  /** Класс для сравнения: по справочнику (одинаков в ru и en клиенте), иначе — как в игре. */
  classKey: string;
  /** Класс как в игре. */
  classLabel: string;
  /** База для подписи. */
  baseName: string;
  item: Poe2ParsedItem;
  signature: string;
  addedAt: string;
};

/** Виды справочника, которые надеваются на персонажа. */
const WEARABLE = new Set(["EQUIPMENT", "FLASK", "CHARM"]);

/** Можно ли положить в пул: надеваемый предмет; без справочника — если есть урон или защита. */
export function isPoolable(appraisal: Poe2Appraisal): boolean {
  if (appraisal.catalogItem) return WEARABLE.has(appraisal.catalogItem.kind);
  return !!(appraisal.item.weapon || appraisal.item.defence);
}

export const classKeyOf = (appraisal: Poe2Appraisal) => appraisal.catalogItem?.classId ?? appraisal.item.itemClass ?? "?";

/** Тот же предмет: имя, база, качество, урон, защита и строки модов совпадают. */
export function itemSignature(item: Poe2ParsedItem): string {
  return JSON.stringify([item.name, item.baseType, item.itemClass, item.itemLevel, item.quality, item.spirit, item.weapon, item.defence, item.mods.map((m) => m.lines)]);
}

export function poolEntryFrom(appraisal: Poe2Appraisal, baseName: string): Poe2PoolEntry {
  const { item } = appraisal;
  return {
    id: crypto.randomUUID(),
    label: null,
    classKey: classKeyOf(appraisal),
    classLabel: item.itemClass ?? appraisal.catalogItem?.classId ?? "?",
    baseName,
    item,
    signature: itemSignature(item),
    addedAt: new Date().toISOString(),
  };
}

export const entryName = (entry: Poe2PoolEntry) => entry.label?.trim() || entry.item.name;

// ── Статы модов ────────────────────────────────────────────────────────────────────────────────

/** Значение с диапазоном из расширенного описания: `+45(40-50)` → `+45`. */
const ROLL = /(\d+(?:\.\d+)?)\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/g;
const NUMBER = /\d+(?:\.\d+)?/g;

/** Строка мода как стат: шаблон `+# to maximum Life` и числа. Одинаковые шаблоны сложены. */
export type StatLine = { template: string; values: number[] };

export function statLines(item: Poe2ParsedItem): StatLine[] {
  const byKey = new Map<string, StatLine>();
  for (const mod of item.mods) {
    for (const raw of mod.lines) {
      const text = raw.replace(ROLL, "$1").trim();
      if (!text) continue;
      const values = [...text.matchAll(NUMBER)].map((m) => Number(m[0]));
      const template = text.replace(NUMBER, "#");
      const prev = byKey.get(template);
      if (!prev) byKey.set(template, { template, values });
      else if (prev.values.length === values.length) prev.values = prev.values.map((v, i) => v + values[i]);
      else byKey.set(`${template}\u0000${byKey.size}`, { template, values });
    }
  }
  return [...byKey.values()];
}

/** Строка таблицы сравнения: значения этого предмета и каждого из пула (`null` — стата нет). */
export type StatRow = { template: string; mine: number[] | null; theirs: (number[] | null)[] };

export function compareStats(mine: StatLine[], others: StatLine[][]): StatRow[] {
  const rows: StatRow[] = [];
  const byTemplate = new Map<string, StatRow>();
  const row = (template: string) => {
    let r = byTemplate.get(template);
    if (!r) {
      r = { template, mine: null, theirs: others.map(() => null) };
      byTemplate.set(template, r);
      rows.push(r);
    }
    return r;
  };
  for (const s of mine) row(s.template).mine = s.values;
  others.forEach((lines, i) => {
    for (const s of lines) row(s.template).theirs[i] = s.values;
  });
  return rows;
}

/** Итог сравнения стата: этот предмет против предмета пула. */
export type StatVerdict = "better" | "worse" | "same" | "new" | "lost" | "changed";

export function statVerdict(mine: number[] | null, theirs: number[] | null): StatVerdict | null {
  if (!mine && !theirs) return null;
  if (!theirs) return "new";
  if (!mine) return "lost";
  if (mine.length !== theirs.length) return "changed";
  const diff = mine.reduce((sum, v, i) => sum + (v - theirs[i]), 0);
  return Math.abs(diff) < 1e-9 ? "same" : diff > 0 ? "better" : "worse";
}

export const formatNumber = (v: number) => String(Math.round(v * 100) / 100);

/** Числа стата: `45`, у «от … до» — `5–10`, иначе через «/». */
export function formatValues(template: string, values: number[]): string {
  if (!values.length) return "есть";
  return values.map(formatNumber).join(/# to #|#-#|# до #/i.test(template) ? "–" : " / ");
}

/** Разница чисел: `+7`, `−3 / +1`. */
export function formatDiff(mine: number[], theirs: number[]): string {
  return mine.map((v, i) => signed(v - theirs[i])).join(" / ");
}

export function signed(v: number, digits?: number): string {
  const text = digits === undefined ? formatNumber(Math.abs(v)) : Math.abs(v).toFixed(digits);
  if (Math.abs(v) < 1e-9) return "±0";
  return `${v > 0 ? "+" : "−"}${text}`;
}

/** Итоги по модам для краткой строки оверлея. */
export function statSummary(rows: StatRow[], column: number) {
  const count: Record<StatVerdict, number> = { better: 0, worse: 0, same: 0, new: 0, lost: 0, changed: 0 };
  for (const r of rows) {
    const v = statVerdict(r.mine, r.theirs[column]);
    if (v) count[v]++;
  }
  return count;
}

// ── Свойства ───────────────────────────────────────────────────────────────────────────────────

/** Свойство для сравнения; `lowerIsBetter` — перезарядка. `percent` — сравнение в процентах. */
export type PropertyDef = { key: string; label: string; get: (item: Poe2ParsedItem) => number | null; digits: number; percent?: boolean; lowerIsBetter?: boolean; sub?: boolean; strong?: boolean };

const dmg = (pick: (d: Poe2Damage) => number | null) => (item: Poe2ParsedItem) => {
  const d = poe2Damage(item.weapon);
  return d ? pick(d) : null;
};

export const DAMAGE_PROPS: PropertyDef[] = [
  { key: "total", label: "Всего", get: dmg((d) => d.total), digits: 1, percent: true, strong: true },
  { key: "physical", label: "Физический", get: dmg((d) => d.physical), digits: 1, percent: true },
  { key: "elemental", label: "Стихийный", get: dmg((d) => d.elemental), digits: 1, percent: true },
  { key: "fire", label: "огонь", get: dmg((d) => d.fire), digits: 1, percent: true, sub: true },
  { key: "cold", label: "холод", get: dmg((d) => d.cold), digits: 1, percent: true, sub: true },
  { key: "lightning", label: "молния", get: dmg((d) => d.lightning), digits: 1, percent: true, sub: true },
  { key: "chaos", label: "Хаос", get: dmg((d) => d.chaos), digits: 1, percent: true },
  { key: "aps", label: "Атак в секунду", get: dmg((d) => d.attacksPerSecond), digits: 2 },
  { key: "crit", label: "Крит, %", get: dmg((d) => d.critChance), digits: 2 },
  { key: "reload", label: "Перезарядка, с", get: dmg((d) => d.reloadTime), digits: 2, lowerIsBetter: true },
];

export const DEFENCE_PROPS: PropertyDef[] = [
  { key: "armour", label: "Броня", get: (i) => i.defence?.armour ?? null, digits: 0 },
  { key: "evasion", label: "Уклонение", get: (i) => i.defence?.evasion ?? null, digits: 0 },
  { key: "es", label: "Энергощит", get: (i) => i.defence?.energyShield ?? null, digits: 0 },
  { key: "block", label: "Блок, %", get: (i) => i.defence?.block ?? null, digits: 0 },
  { key: "spirit", label: "Дух", get: (i) => i.spirit, digits: 0 },
];

/** Свойства, которые есть хоть у одного предмета (у суммарного урона — всегда, если это оружие). */
export function presentProps(defs: PropertyDef[], items: Poe2ParsedItem[]): PropertyDef[] {
  return defs.filter((d) => items.some((i) => (d.get(i) ?? 0) > 0) || (d.key === "total" && items.some((i) => d.get(i) !== null)));
}

/** Прирост этого к предмету пула: в процентах (доля) или числом; `null` — сравнивать не с чем. */
export function propertyGain(def: PropertyDef, mine: number | null, theirs: number | null): { text: string; good: boolean | null } | null {
  const a = mine ?? 0;
  const b = theirs ?? 0;
  if (a === 0 && b === 0) return null;
  const diff = a - b;
  const good = Math.abs(diff) < 1e-9 ? null : def.lowerIsBetter ? diff < 0 : diff > 0;
  if (def.percent) {
    if (b === 0) return { text: "новый урон", good: true };
    if (a === 0) return { text: "нет", good: false };
    const ratio = diff / b;
    if (Math.abs(ratio) < 0.0005) return { text: "±0%", good: null };
    return { text: `${signed(ratio * 100, 1)}%`, good };
  }
  return { text: signed(diff, def.digits || undefined), good };
}

export const formatProp = (def: PropertyDef, v: number | null) => (v === null || v === 0 ? "—" : v.toFixed(def.digits));
