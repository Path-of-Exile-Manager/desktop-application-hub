import { invoke } from "@tauri-apps/api/core";
import type { Game } from "@/generated/Game";
import type { Hideout } from "@/generated/Hideout";
import type { HideoutCatalog } from "@/generated/HideoutCatalog";
import type { HideoutCatalogQuery } from "@/generated/HideoutCatalogQuery";
import type { HideoutDetails } from "@/generated/HideoutDetails";
import type { LocalHideouts } from "@/generated/LocalHideouts";

// Хайдауты (shared/docs/hideouts.md): команды ядра src-tauri/src/hideout.rs, всё — со входом,
// кроме файлов в папке игры.

export type { Hideout, HideoutCatalog, HideoutDetails, LocalHideouts };

export const localFiles = (game: Game) => invoke<LocalHideouts>("hideouts_local_files", { game });
export const pickFile = (game: Game) => invoke<string | null>("hideouts_pick_file", { game });
export const upload = (game: Game, name: string, shared: boolean, source: { fileName: string } | { path: string }) =>
  invoke<Hideout>("hideouts_upload", { game, name, shared, fileName: "fileName" in source ? source.fileName : null, path: "path" in source ? source.path : null });
export const mine = (game: Game) => invoke<Hideout[]>("hideouts_mine", { game });
export const catalog = (game: Game, query: HideoutCatalogQuery) => invoke<HideoutCatalog>("hideouts_catalog", { game, query });
export const details = (game: Game, id: string) => invoke<HideoutDetails>("hideouts_get", { game, id });
export const update = (game: Game, id: string, change: { name?: string; shared?: boolean }) =>
  invoke<Hideout>("hideouts_update", { game, id, name: change.name ?? null, shared: change.shared ?? null });
export const remove = (game: Game, id: string) => invoke<void>("hideouts_delete", { game, id });
export const download = (game: Game, id: string) => invoke<string>("hideouts_download", { game, id });
export const reveal = (game: Game, path: string | null) => invoke<void>("hideouts_reveal", { game, path });

/** `C:\…\Атлас.hideout` → `Атлас`. */
export function baseName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? path).replace(/\.hideout$/i, "");
}

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}
