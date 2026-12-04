import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { iconUrl, itemName, useDataset, type CatalogItem } from "@/app/dataset";
import { inTauri } from "@/app/window";

// Уровни вклада в пул поисков (shared/docs/profile.md, 4.2): валюта PoE1 от дешёвой к дорогой.
// Пороги считает сервер; здесь — какая валюта у какого уровня. Название и иконка — из справочника.

export const CONTRIBUTION_LEVELS: { tradeId: string; name: string }[] = [
  { tradeId: "wisdom", name: "Scroll of Wisdom" },
  { tradeId: "transmute", name: "Orb of Transmutation" },
  { tradeId: "aug", name: "Orb of Augmentation" },
  { tradeId: "alt", name: "Orb of Alteration" },
  { tradeId: "jewellers", name: "Jeweller's Orb" },
  { tradeId: "fusing", name: "Orb of Fusing" },
  { tradeId: "chance", name: "Orb of Chance" },
  { tradeId: "alch", name: "Orb of Alchemy" },
  { tradeId: "chaos", name: "Chaos Orb" },
  { tradeId: "exalted", name: "Exalted Orb" },
  { tradeId: "divine", name: "Divine Orb" },
  { tradeId: "mirror", name: "Mirror of Kalandra" },
];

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
