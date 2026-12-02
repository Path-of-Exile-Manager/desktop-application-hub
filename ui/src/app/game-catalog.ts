import { invoke } from "@tauri-apps/api/core";
import type { Game } from "@/generated/Game";
import { searchCatalog, searchPoe2Catalog, type CatalogItem, type Poe2CatalogItem } from "./dataset";
import { inTauri } from "./window";

// Справочник игры для модулей, общих для PoE1 и PoE2 (Экономика, Watchlist): у PoE2 свой набор
// (`poe2_catalog_*`), записи похожи — id, название, размер, иконка.

export type GameItem = CatalogItem | Poe2CatalogItem;

export function catalogItem(id: string, game: Game): Promise<GameItem | null> {
  if (!inTauri) return Promise.resolve(null);
  return invoke<GameItem | null>(game === "poe2" ? "poe2_catalog_item" : "catalog_item", { id });
}

export function searchGameCatalog(query: string, limit: number, game: Game): Promise<GameItem[]> {
  return game === "poe2" ? searchPoe2Catalog(query, limit) : searchCatalog(query, limit);
}

/** Запись справочника PoE1 (у PoE2 вид — свой список). */
export function isPoe1Item(item: GameItem): item is CatalogItem {
  return "unique" in item;
}
