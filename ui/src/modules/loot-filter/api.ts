import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "@/design-system";
import { inTauri } from "@/app/window";
import type { Game } from "@/generated/Game";
import type { InstallResult } from "@/generated/InstallResult";
import type { LootFilterStatus } from "@/generated/LootFilterStatus";
import type { LootFilterUpdated } from "@/generated/LootFilterUpdated";
import type { PlanEntry } from "@/generated/PlanEntry";

// Лут-фильтр NeverSink (shared/docs/loot-filter.md): команды ядра src-tauri/src/loot_filter.rs.

export type { InstallResult, LootFilterStatus, PlanEntry };

export const status = (game: Game) => invoke<LootFilterStatus>("loot_filter_status", { game });
export const check = (game: Game) => invoke<LootFilterStatus>("loot_filter_check", { game });
export const configure = (game: Game, change: { style?: string; autoUpdate?: boolean }) =>
  invoke<LootFilterStatus>("loot_filter_configure", { game, style: change.style ?? null, autoUpdate: change.autoUpdate ?? null });
export const plan = (game: Game) => invoke<PlanEntry[]>("loot_filter_plan", { game });
export const install = (game: Game, confirmed: string[]) => invoke<InstallResult>("loot_filter_install", { game, confirmed });
export const openFolder = (game: Game) => invoke<void>("loot_filter_open_folder", { game });
export const openFilterBlade = (game: Game) => invoke<void>("loot_filter_open_filterblade", { game });

export const RELOAD_HINT = "В игре: Настройки → Интерфейс → фильтр предметов → «Перезагрузить».";

/** Фоновое автообновление ядра — тостом на любой вкладке. Ставится в App.tsx. */
export function useLootFilterEvents() {
  useEffect(() => {
    if (!inTauri) return;
    const unlisten = listen<LootFilterUpdated>("loot-filter-updated", ({ payload }) =>
      toast({
        status: payload.skipped.length ? "warning" : "success",
        title: `Фильтр NeverSink ${payload.game === "poe2" ? "PoE 2" : "PoE 1"} обновлён до ${payload.version}`,
        description: payload.skipped.length
          ? `Не тронуты (изменены вручную): ${payload.skipped.join(", ")}. ${RELOAD_HINT}`
          : RELOAD_HINT,
      }),
    );
    return () => void unlisten.then((fn) => fn());
  }, []);
}
