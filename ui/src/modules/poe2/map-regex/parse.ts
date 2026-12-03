/**
 * Готовая строка поиска → набор PoE2 (обратное `buildExpression` из model.ts). Блоки читаются так,
 * как их пишет сборщик: `"!a|b"` — исключить моды, `"a|b"` — нужные моды или признаки, `!"x"` —
 * исключить признак, `"t.*(…)%"` — порог, `"t(14|15|16)\)"` — тиры. Каждая часть сначала сверяется
 * с нашими токенами, потом пробуется как регулярка по тексту игры — так узнаются и чужие строки.
 * Как у карт PoE1 (modules/map-regex/regex.ts, `parseExpression`).
 */
import { atLeastOf, isWrapped, splitTop } from "@/modules/map-regex/regex";
import { TIER_MAX, TIER_MIN, type GameLang, type Inclusion, type ModChoice, type Poe2MapProperty, type Poe2MapRegexPreset, type Poe2MapScope, type Poe2SearchIndex, type WantMode } from "./model";
import type { Poe2LocalizedSearch } from "@/generated/Poe2LocalizedSearch";

export type Poe2ParsedExpression = {
  scope: Poe2MapScope;
  lang: GameLang;
  mods: Record<string, ModChoice>;
  wantMode: WantMode;
  numbers: Record<string, number>;
  flags: Record<string, Inclusion>;
  rarity: { keys: string[]; mode: Inclusion };
  /** `null` — порогов в строке нет. */
  yieldAny: boolean | null;
  tier: { min: number; max: number } | null;
  /** Сколько частей строки узнано. */
  recognized: number;
  /** Части, которые ни к чему не подошли. */
  unmatched: string[];
  /** Моды, попавшие и в «исключить», и в «нужные». */
  conflicts: string[];
};

/** Больше модов на одну часть строки — это не токен, а общее слово. */
const MAX_MODS_PER_PART = 8;
const MIN_PART_LENGTH = 3;

type Lines = { en: string[]; ru: string[] | null };

export function parsePoe2Expression(text: string, index: Poe2SearchIndex, scope: Poe2MapScope, lang: GameLang): Poe2ParsedExpression {
  const out: Poe2ParsedExpression = {
    scope,
    lang,
    mods: {},
    wantMode: "ANY",
    numbers: {},
    flags: {},
    rarity: { keys: [], mode: "INCLUDE" },
    yieldAny: null,
    tier: null,
    recognized: 0,
    unmatched: [],
    conflicts: [],
  };
  const fold = (s: string) => (lang === "RU" ? s.toLowerCase().replace(/й/g, "и").replace(/ё/g, "е") : s.toLowerCase());
  const linesOf = (lines: Lines) => (lang === "RU" ? lines.ru : lines.en);
  const tokenOf = (search: Poe2LocalizedSearch) => {
    const token = (lang === "RU" ? search.ru : search.en)?.token;
    return token ? fold(token) : null;
  };
  const sample = (lines: string[] | null, value = 1) =>
    fold((lines ?? []).map((l) => l.replace(/\((-?[\d.]+)[-–]-?[\d.]+\)/g, "$1").replace(/#/g, String(value))).join("\n"));
  const compile = (source: string): RegExp | null => {
    if (source.replace(/\\./g, "x").length < MIN_PART_LENGTH) return null;
    try {
      return new RegExp(fold(source), "im");
    } catch {
      return null;
    }
  };

  const flagProps = index.properties.filter((p) => p.kind === "FLAG");
  const numberProps = index.properties.filter((p) => p.kind === "NUMBER");
  const tier = index.propertyById.get("tier");
  const modText = new Map(index.mods.map((m) => [m.id, sample(linesOf(m.lines))]));

  const modsFor = (alt: string): string[] => {
    const exact = index.mods.filter((m) => tokenOf(m.search) === fold(alt));
    if (exact.length) return exact.map((m) => m.id);
    const rx = compile(alt);
    const hits = rx ? index.mods.filter((m) => rx.test(modText.get(m.id) ?? "")).map((m) => m.id) : [];
    return hits.length > MAX_MODS_PER_PART ? [] : hits;
  };
  const flagsFor = (alt: string): Poe2MapProperty[] => {
    const exact = flagProps.filter((p) => tokenOf(p.search) === fold(alt));
    if (exact.length) return exact;
    const rx = compile(alt);
    return rx ? flagProps.filter((p) => rx.test(sample(linesOf(p.lines)))) : [];
  };
  const markMods = (ids: string[], choice: ModChoice) => {
    for (const id of ids) {
      if (out.mods[id] && out.mods[id] !== choice && !out.conflicts.includes(id)) out.conflicts.push(id);
      out.mods[id] = choice;
    }
  };
  const markFlags = (props: Poe2MapProperty[], negative: boolean) => {
    for (const p of props) {
      if (p.group === "RARITY") {
        if (!out.rarity.keys.includes(p.id)) out.rarity.keys.push(p.id);
        out.rarity.mode = negative ? "EXCLUDE" : "INCLUDE";
      } else out.flags[p.id] = negative ? "EXCLUDE" : "INCLUDE";
    }
  };

  /** Порог `t.*(…)%` → свойство и значение; `null` — часть не порог. */
  const thresholdOf = (part: string): { id: string; value: number } | "unknown" | null => {
    const at = part.lastIndexOf(".*(");
    if (at < 0) return null;
    const rest = part.slice(at + 2);
    const unit = rest.endsWith("%") ? "%" : "";
    const value = atLeastOf(unit ? rest.slice(0, -1) : rest);
    if (value === null) return null;
    const head = fold(part.slice(0, at));
    const candidates = numberProps.filter((p) => p.unit === unit);
    const exact = candidates.filter((p) => tokenOf(p.search) === head);
    const rx = compile(part);
    const hits = exact.length ? exact : rx ? candidates.filter((p) => rx.test(sample(linesOf(p.lines), value))) : [];
    return hits.length === 1 ? { id: hits[0]!.id, value } : "unknown";
  };

  /** Тиры `t(14|15|16)\)` или `t15\)` → диапазон; `null` — часть не про тир. */
  const tierOf = (body: string): { min: number; max: number } | "unknown" | null => {
    const m = /(\((?:\d+\|)*\d+\)|\d+)\\\)$/.exec(body);
    if (!m || !tier) return null;
    const values = m[1]!.replace(/[()]/g, "").split("|").map(Number);
    const head = fold(body.slice(0, m.index));
    const ownToken = tokenOf(tier.search);
    const known = ownToken !== null ? ownToken === head : false;
    const rx = compile(body);
    const line = linesOf(tier.lines)?.[0];
    if (!known && !(rx && line && rx.test(sample([line], values[0])))) return "unknown";
    const min = Math.min(...values);
    const max = Math.max(...values);
    const contiguous = values.length === max - min + 1;
    if (!contiguous || min < TIER_MIN || max > TIER_MAX) return "unknown";
    return { min, max };
  };

  let wantBlocks = 0;
  const blockRx = /(!?)"([^"]*)"|(!?)([^\s"]+)/g;
  for (let m = blockRx.exec(text); m; m = blockRx.exec(text)) {
    const outside = (m[1] ?? m[3]) === "!";
    let body = m[2] ?? m[4] ?? "";
    const inside = body.startsWith("!");
    if (inside) body = body.slice(1);
    if (!body) continue;

    if (!inside && !outside) {
      // Похоже на тиры, но не узнано — пусть попробуется как мод или признак.
      const tiers = tierOf(body);
      if (tiers && tiers !== "unknown") {
        out.tier = tiers.min === TIER_MIN && tiers.max === TIER_MAX ? null : tiers;
        out.recognized++;
        continue;
      }
    }

    // Пороги: `t.*(…)%`, группа «любой из» — `(t1.*(…)%|t2.*(…)%)`.
    const grouped = isWrapped(body);
    const parts = splitTop(grouped ? body.slice(1, -1) : body);
    const thresholds = parts.map(thresholdOf);
    if (thresholds.every((t) => t !== null)) {
      for (const [i, t] of thresholds.entries()) {
        if (t === "unknown" || t === null) {
          out.unmatched.push(parts[i]!);
          continue;
        }
        out.numbers[t.id] = t.value;
        out.recognized++;
        out.yieldAny = (out.yieldAny ?? false) || grouped;
      }
      continue;
    }

    let modsInBlock = false;
    for (const alt of splitTop(body)) {
      if (inside) {
        const ids = modsFor(alt);
        if (ids.length) {
          markMods(ids, "AVOID");
          out.recognized++;
        } else out.unmatched.push(alt);
      } else if (outside) {
        const props = flagsFor(alt);
        if (props.length) {
          markFlags(props, true);
          out.recognized++;
        } else out.unmatched.push(alt);
      } else {
        const exactFlag = flagProps.some((p) => tokenOf(p.search) === fold(alt));
        const ids = exactFlag ? [] : modsFor(alt);
        if (ids.length) {
          markMods(ids, "WANT");
          modsInBlock = true;
          out.recognized++;
          continue;
        }
        const props = flagsFor(alt);
        if (props.length) {
          markFlags(props, false);
          out.recognized++;
        } else out.unmatched.push(alt);
      }
    }
    if (modsInBlock) wantBlocks++;
  }
  out.wantMode = wantBlocks > 1 ? "ALL" : "ANY";
  return out;
}

/**
 * Строка разбирается для камней и табличек на обоих языках; берётся вариант, где узнано больше
 * (при равенстве — текущие вкладка и язык).
 */
export function parseBest(text: string, indexes: Record<Poe2MapScope, Poe2SearchIndex>, scope: Poe2MapScope, lang: GameLang): Poe2ParsedExpression {
  const other = (s: Poe2MapScope): Poe2MapScope => (s === "WAYSTONE" ? "TABLET" : "WAYSTONE");
  const otherLang: GameLang = lang === "RU" ? "EN" : "RU";
  const tries: [Poe2MapScope, GameLang][] = [
    [scope, lang],
    [scope, otherLang],
    [other(scope), lang],
    [other(scope), otherLang],
  ];
  let best: Poe2ParsedExpression | null = null;
  for (const [s, l] of tries) {
    const parsed = parsePoe2Expression(text, indexes[s], s, l);
    if (!best || parsed.recognized > best.recognized) best = parsed;
  }
  return best!;
}

/** Распознанное → набор: моды и все параметры заменяются, имя и прочее остаются. */
export function applyParsed(preset: Poe2MapRegexPreset, parsed: Poe2ParsedExpression): Poe2MapRegexPreset {
  return {
    ...preset,
    lang: parsed.lang,
    mods: parsed.mods,
    wantMode: parsed.wantMode,
    numbers: parsed.numbers,
    flags: parsed.flags,
    rarity: parsed.rarity,
    // «Округлять» и точный порог в строке неотличимы.
    yieldRule: { mode: "EXACT", any: parsed.yieldAny ?? preset.yieldRule.any },
    tier: parsed.tier,
  };
}
