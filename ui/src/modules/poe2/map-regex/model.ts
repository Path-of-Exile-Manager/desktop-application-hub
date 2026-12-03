/**
 * RegEx путевых камней и табличек PoE2 (shared/docs/poe2-research.md, P6): набор — какие моды
 * исключить или требовать, пороги свойств камня, тиры, состояние, редкость, виды табличек.
 * Моды и свойства — из набора данных PoE2 (`map-search.json`, команда `poe2_catalog_map_search`);
 * наборы — коллекция `poe2MapRegexPresets`. Выражение собирается, как у карт PoE1
 * (modules/map-regex/regex.ts): блоки через пробел, лимит поля поиска — 250.
 */
import type { Poe2LocalizedSearch } from "@/generated/Poe2LocalizedSearch";
import type { Poe2MapMod } from "@/generated/Poe2MapMod";
import type { Poe2MapProperty } from "@/generated/Poe2MapProperty";
import type { Poe2MapScope } from "@/generated/Poe2MapScope";
import type { Poe2MapSearch } from "@/generated/Poe2MapSearch";
import { EXPRESSION_MAX, isThreshold, linePattern, numberPattern } from "@/modules/map-regex/regex";
import type { GameLang, Inclusion, ModChoice, ThresholdRule, WantMode } from "@/modules/map-regex/model";

export type { Poe2MapMod, Poe2MapProperty, Poe2MapScope, Poe2MapSearch };
export type { GameLang, Inclusion, ModChoice, WantMode };

export const NAME_MAX = 40;
export const TIER_MIN = 1;
export const TIER_MAX = 16;

export const SCOPE_LABEL: Record<Poe2MapScope, string> = { WAYSTONE: "Путевые камни", TABLET: "Таблички" };

/** Запись коллекции `poe2MapRegexPresets`. */
export type Poe2MapRegexPreset = {
  id: string;
  name: string;
  lang: GameLang;
  scope: Poe2MapScope;
  wantMode: WantMode;
  /** Ключ семейства (`waystone:…`, `tablet:…`) → выбор. */
  mods: Record<string, ModChoice>;
  /** Ключ свойства-числа → порог 1–9999. */
  numbers: Record<string, number>;
  /** Состояние или вид таблички → «только» / «кроме»; нет ключа — любые. */
  flags: Record<string, Inclusion>;
  rarity: { keys: string[]; mode: Inclusion };
  yieldRule: ThresholdRule;
  /** Тиры путевого камня; `null` — любые. */
  tier: { min: number; max: number } | null;
  sortKey: string;
  createdAt: string;
};

export function presetDefaults(scope: Poe2MapScope): Omit<Poe2MapRegexPreset, "id" | "name" | "sortKey" | "createdAt"> {
  return {
    lang: "EN",
    scope,
    wantMode: "ANY",
    mods: {},
    numbers: {},
    flags: {},
    rarity: { keys: [], mode: "INCLUDE" },
    yieldRule: { mode: "EXACT", any: false },
    tier: null,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function entriesWhere<T>(value: unknown, keep: (v: unknown) => v is T): Record<string, T> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, T] => keep(entry[1])));
}

const isChoice = (v: unknown): v is ModChoice => v === "AVOID" || v === "WANT";
const isInclusion = (v: unknown): v is Inclusion => v === "INCLUDE" || v === "EXCLUDE";

/** Запись из хранилища → набор; испорченное — значениями по умолчанию. `null` — не набор. */
export function normalizePreset(raw: unknown): Poe2MapRegexPreset | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  const scope: Poe2MapScope = raw.scope === "TABLET" ? "TABLET" : "WAYSTONE";
  const d = presetDefaults(scope);
  const rarity = isRecord(raw.rarity) ? raw.rarity : {};
  const rule = isRecord(raw.yieldRule) ? raw.yieldRule : {};
  const tier = isRecord(raw.tier) && Number.isInteger(raw.tier.min) && Number.isInteger(raw.tier.max) ? { min: Number(raw.tier.min), max: Number(raw.tier.max) } : null;
  return {
    id: raw.id,
    name: raw.name,
    lang: raw.lang === "RU" ? "RU" : "EN",
    scope,
    wantMode: raw.wantMode === "ALL" ? "ALL" : "ANY",
    mods: entriesWhere(raw.mods, isChoice),
    numbers: entriesWhere(raw.numbers, isThreshold),
    flags: entriesWhere(raw.flags, isInclusion),
    rarity: {
      keys: Array.isArray(rarity.keys) ? rarity.keys.filter((k): k is string => typeof k === "string") : [],
      mode: isInclusion(rarity.mode) ? rarity.mode : d.rarity.mode,
    },
    yieldRule: { mode: rule.mode === "ROUNDED" ? "ROUNDED" : "EXACT", any: typeof rule.any === "boolean" ? rule.any : d.yieldRule.any },
    tier,
    sortKey: typeof raw.sortKey === "string" ? raw.sortKey : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
  };
}

/** Данные одной области (камни или таблички), с поиском по id. */
export type Poe2SearchIndex = {
  mods: Poe2MapMod[];
  modById: Map<string, Poe2MapMod>;
  properties: Poe2MapProperty[];
  propertyById: Map<string, Poe2MapProperty>;
};

export function indexFor(data: Poe2MapSearch, scope: Poe2MapScope): Poe2SearchIndex {
  const mods = data.mods.filter((m) => m.scope === scope);
  const properties = data.properties.filter((p) => p.scopes.includes(scope)).sort((a, b) => a.sortOrder - b.sortOrder);
  return { mods, modById: new Map(mods.map((m) => [m.id, m])), properties, propertyById: new Map(properties.map((p) => [p.id, p])) };
}

export function modText(mod: Poe2MapMod, lang: GameLang): string {
  return ((lang === "RU" ? mod.lines.ru : null) ?? mod.lines.en).join(" · ");
}

export function propertyLabel(property: Poe2MapProperty, lang: GameLang): string {
  return lang === "RU" ? property.label.ru : property.label.en;
}

export type ExpressionIssue =
  | { kind: "too-long"; length: number }
  | { kind: "unknown-mods"; modIds: string[] }
  | { kind: "whole-line"; ids: string[] }
  | { kind: "no-text"; ids: string[] }
  | { kind: "overlap"; modId: string; others: string[] }
  | { kind: "all-rarities-excluded" };

export type BlockKind = "avoid" | "want" | "number" | "flag-include" | "flag-exclude";

export type Expression = { text: string; parts: { text: string; kind: BlockKind }[]; issues: ExpressionIssue[] };

function token(search: Poe2LocalizedSearch, lines: string[] | null, lang: GameLang, beforeNumber: boolean): { value: string; wholeLine: boolean } | null {
  const own = (lang === "RU" ? search.ru : search.en)?.token;
  if (own) return { value: own, wholeLine: false };
  const line = lines?.[0];
  if (!line) return null;
  return { value: linePattern(beforeNumber ? (line.split("#")[0] ?? line) : line, lang), wholeLine: true };
}

/** `14…16` → `(1[4-6])`; одно число — само число. */
export function tierPattern(min: number, max: number): string {
  const values = Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
  return values.length === 1 ? values[0]! : `(${values.join("|")})`;
}

export function buildExpression(preset: Poe2MapRegexPreset, index: Poe2SearchIndex): Expression {
  const lang = preset.lang;
  const parts: Expression["parts"] = [];
  const add = (kind: BlockKind, ...texts: string[]) => texts.forEach((text) => parts.push({ text, kind }));
  const issues: ExpressionIssue[] = [];
  const wholeLine: string[] = [];
  const noText: string[] = [];
  const unknown = Object.keys(preset.mods).filter((id) => !index.modById.has(id));
  if (unknown.length) issues.push({ kind: "unknown-mods", modIds: unknown.sort() });

  const modTokens = (choice: ModChoice) => {
    const values: string[] = [];
    for (const mod of index.mods) {
      if (preset.mods[mod.id] !== choice) continue;
      const t = token(mod.search, lang === "RU" ? mod.lines.ru : mod.lines.en, lang, false);
      if (!t) {
        noText.push(mod.id);
        continue;
      }
      if (t.wholeLine) wholeLine.push(mod.id);
      if (!values.includes(t.value)) values.push(t.value);
      const others = ((lang === "RU" ? mod.search.ru : mod.search.en)?.overlaps ?? []).filter((o) => index.modById.has(o) && preset.mods[o] !== choice);
      if (others.length) issues.push({ kind: "overlap", modId: mod.id, others });
    }
    return values;
  };
  const avoid = modTokens("AVOID");
  const want = modTokens("WANT");
  if (avoid.length) add("avoid", `"!${avoid.join("|")}"`);
  if (preset.wantMode === "ANY") {
    if (want.length) add("want", `"${want.join("|")}"`);
  } else add("want", ...want.map((t) => `"${t}"`));

  const propertyToken = (property: Poe2MapProperty, beforeNumber: boolean) => {
    const t = token(property.search, lang === "RU" ? property.lines.ru : property.lines.en, lang, beforeNumber);
    if (!t) noText.push(property.id);
    else if (t.wholeLine) wholeLine.push(property.id);
    return t?.value ?? null;
  };

  // Пороги: `<токен>.*<не меньше N><единица>`.
  const numbers: string[] = [];
  for (const property of index.properties) {
    if (property.kind !== "NUMBER") continue;
    const value = preset.numbers[property.id];
    if (!isThreshold(value)) continue;
    const t = propertyToken(property, true);
    if (t !== null) numbers.push(`${t}.*${numberPattern(value, preset.yieldRule.mode)}${property.unit}`);
  }
  if (preset.yieldRule.any && numbers.length > 1) add("number", `"(${numbers.join("|")})"`);
  else add("number", ...numbers.map((n) => `"${n}"`));

  // Тир — число в названии базы: «Waystone (Tier 15)».
  const tier = index.propertyById.get("tier");
  if (tier && preset.tier && (preset.tier.min > TIER_MIN || preset.tier.max < TIER_MAX)) {
    const t = propertyToken(tier, true);
    if (t !== null) add("number", `"${t}${tierPattern(preset.tier.min, preset.tier.max)}\\)"`);
  }

  for (const property of index.properties.filter((p) => p.group === "STATE")) {
    const flag = preset.flags[property.id];
    if (flag === undefined) continue;
    const t = propertyToken(property, false);
    if (t !== null) add(flag === "EXCLUDE" ? "flag-exclude" : "flag-include", `${flag === "EXCLUDE" ? "!" : ""}"${t}"`);
  }

  const rarities = index.properties.filter((p) => p.group === "RARITY");
  const picked = rarities.filter((p) => preset.rarity.keys.includes(p.id));
  if (picked.length && picked.length === rarities.length && preset.rarity.mode === "EXCLUDE") issues.push({ kind: "all-rarities-excluded" });
  if (picked.length && picked.length !== rarities.length) {
    const tokens = picked.map((p) => propertyToken(p, false)).filter((t): t is string => t !== null);
    if (tokens.length) add(preset.rarity.mode === "EXCLUDE" ? "flag-exclude" : "flag-include", `${preset.rarity.mode === "EXCLUDE" ? "!" : ""}"${tokens.join("|")}"`);
  }

  const include: string[] = [];
  const exclude: string[] = [];
  for (const property of index.properties.filter((p) => p.group === "TYPE")) {
    const flag = preset.flags[property.id];
    if (flag === undefined) continue;
    const t = propertyToken(property, false);
    if (t !== null) (flag === "EXCLUDE" ? exclude : include).push(t);
  }
  if (include.length) add("flag-include", `"${include.join("|")}"`);
  if (exclude.length) add("flag-exclude", `!"${exclude.join("|")}"`);

  const text = parts.map((p) => p.text).join(" ");
  if (noText.length) issues.push({ kind: "no-text", ids: noText });
  if (wholeLine.length) issues.push({ kind: "whole-line", ids: wholeLine });
  if (text.length > EXPRESSION_MAX) issues.push({ kind: "too-long", length: text.length });
  return { text, parts, issues };
}
