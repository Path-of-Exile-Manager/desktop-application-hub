import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { iconUrl, itemName, useDataset, type CatalogItem } from "@/app/dataset";
import { inTauri } from "@/app/window";

// Уровни вклада в пул поисков (shared/docs/profile.md, 4.2): валюта PoE1 от дешёвой к дорогой.
// Уровень текущего вклада считает сервер; `from` — те же пороги (packages/domain, pool-contribution),
// нужны для списка всех уровней. Название и иконка — из справочника.

export const CONTRIBUTION_LEVELS: { from: number; tradeId: string; name: string }[] = [
  { from: 0, tradeId: "wisdom", name: "Scroll of Wisdom" },
  { from: 50, tradeId: "transmute", name: "Orb of Transmutation" },
  { from: 100, tradeId: "aug", name: "Orb of Augmentation" },
  { from: 200, tradeId: "alt", name: "Orb of Alteration" },
  { from: 500, tradeId: "jewellers", name: "Jeweller's Orb" },
  { from: 1000, tradeId: "fusing", name: "Orb of Fusing" },
  { from: 2000, tradeId: "chance", name: "Orb of Chance" },
  { from: 5000, tradeId: "alch", name: "Orb of Alchemy" },
  { from: 10000, tradeId: "chaos", name: "Chaos Orb" },
  { from: 25000, tradeId: "exalted", name: "Exalted Orb" },
  { from: 50000, tradeId: "divine", name: "Divine Orb" },
  { from: 100000, tradeId: "mirror", name: "Mirror of Kalandra" },
];

/** Сколько процентов уровня `level` (1–12) взято при `total` поисков: пройденный — 100, впереди — 0. */
export function levelProgress(level: number, total: number): number {
  const from = CONTRIBUTION_LEVELS[level - 1]?.from ?? 0;
  const next = CONTRIBUTION_LEVELS[level]?.from;
  if (next === undefined) return total >= from ? 100 : 0;
  return Math.min(100, Math.max(0, ((total - from) / (next - from)) * 100));
}

/** Процент для подписи: 0 < x < 1 — «<1 %», иначе вниз до целого (99,6 — ещё не 100). */
export function percentText(value: number): string {
  if (value > 0 && value < 1) return "<1 %";
  return `${Math.floor(value)} %`;
}

export type LevelLook = { name: string; icon: string | undefined };

/** Название и иконка уровня 1–12 по справочнику PoE1; без справочника — английское название. */
export function useLevelLooks(): (level: number) => LevelLook {
  const datasetId = useDataset((d) => d.status?.datasetId ?? null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  useEffect(() => {
    if (!inTauri || !datasetId) return;
    invoke<CatalogItem[]>("catalog_by_trade_ids", { tradeIds: CONTRIBUTION_LEVELS.map((l) => l.tradeId) }).then(setItems, () => setItems([]));
  }, [datasetId]);
  return (level) => {
    const def = CONTRIBUTION_LEVELS[Math.min(Math.max(level, 1), CONTRIBUTION_LEVELS.length) - 1];
    const item = items.find((i) => i.tradeId === def.tradeId);
    return { name: item ? itemName(item) : def.name, icon: iconUrl(item?.iconSha256) };
  };
}

const PERCENTILE_STEPS = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50];

/** «Топ-N %» сервера → ступень для показа; ниже половины места не показываем. */
export function percentileStep(percentile: number | null): number | null {
  if (percentile === null) return null;
  return PERCENTILE_STEPS.find((step) => percentile <= step) ?? null;
}
