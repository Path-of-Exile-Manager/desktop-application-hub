import { useEffect, useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { toast } from "@/design-system";
import type { BuildPrice } from "@/generated/BuildPrice";
import type { BuildPriceEvent } from "@/generated/BuildPriceEvent";
import type { BuildPriceEvents } from "@/generated/BuildPriceEvents";
import type { BuildPriceSummary } from "@/generated/BuildPriceSummary";
import type { Game } from "@/generated/Game";
import type { RefreshResult } from "@/generated/RefreshResult";
import type { TrackingSummary } from "@/generated/TrackingSummary";
import { useAccount } from "./account";
import { useMarket } from "./market";
import { useShell } from "./store";
import { useRecords } from "./user-data";
import { inTauri } from "./window";
import { slotLabel } from "@/modules/pob-builds/StageRows";

// Отслеживание цены билдов (shared/docs/build-price-tracking.md, T7–T8): сводка отслеживаемых билдов
// (бейджи библиотеки), команды экрана сборки и опрос событий цены → тосты. У PoE2 — свои маршруты,
// библиотека и цены в exalted (shared/docs/poe2-research.md, P8b); команды берут игру из шапки.

export type PriceRange = "week" | "month" | "all";

type TrackingState = {
  /** Отслеживаемые билды игры по id записи; нет игры — ещё не загружено. */
  summaries: Partial<Record<Game, Record<string, BuildPriceSummary>>>;
  loadSummaries: (game?: Game) => Promise<void>;
};

const headerGame = (): Game => useShell.getState().game;

export const useBuildTracking = create<TrackingState>((set) => ({
  summaries: {},
  loadSummaries: async (game = headerGame()) => {
    if (!inTauri) return;
    const list = await invoke<BuildPriceSummary[]>("build_prices", { game });
    set((s) => ({ summaries: { ...s.summaries, [game]: Object.fromEntries(list.map((x) => [x.recordId, x])) } }));
  },
}));

const reload = () => useBuildTracking.getState().loadSummaries().catch(() => undefined);

export const enableTracking = (recordId: string, code: string, activeStage: number, disabledStages: number[]) =>
  invoke<TrackingSummary>("build_tracking_enable", { recordId, code, activeStage, disabledStages, game: headerGame() }).finally(reload);

export const updateTracking = (recordId: string, activeStage: number, disabledStages: number[]) =>
  invoke<void>("build_tracking_update", { recordId, activeStage, disabledStages, game: headerGame() }).finally(reload);

export const disableTracking = (recordId: string) => invoke<void>("build_tracking_disable", { recordId, game: headerGame() }).finally(reload);

export const refreshTracking = (recordId: string) => invoke<RefreshResult>("build_tracking_refresh", { recordId, game: headerGame() });

export const loadBuildPrice = (recordId: string, range: PriceRange) => invoke<BuildPrice>("build_price", { recordId, range, game: headerGame() });

/** Где есть отслеживание: вошёл и есть право `builds.track`. */
export function useTrackingAvailable(): boolean {
  const signedIn = useAccount((a) => a.status?.state === "signedIn");
  const allowed = useMarket((m) => m.status?.allowed === true);
  return signedIn && allowed;
}

/** Цена этапа в «12,5 div» / «840 c» (PoE2 — «840 ex») для тоста. */
function shortPrice(value: number, divine: number | null | undefined, game: Game): string {
  if (divine && value >= divine) return `${(value / divine).toFixed(1).replace(".", ",")} div`;
  return `${Math.round(value)} ${game === "poe2" ? "ex" : "c"}`;
}

function eventText(event: BuildPriceEvent, names: Record<string, string>, game: Game): { title: string; description: string } {
  const p = event.payload as { before?: number; after?: number; title?: string | null; row?: string; slot?: string | null; divine?: number | null };
  // Редкий из крафтера PoB называется «New Item» — тогда только слот.
  const place = p.slot ? slotLabel(p.slot) : null;
  const row = !p.row ? "вещь" : !place ? p.row : p.row === "New Item" ? place : `${p.row} (${place})`;
  const build = names[event.recordId] ?? "Билд";
  const stage = p.title ? ` · ${p.title}` : "";
  const change = `${shortPrice(p.before ?? 0, p.divine, game)} → ${shortPrice(p.after ?? 0, p.divine, game)} за сутки`;
  switch (event.kind) {
    case "STAGE_PRICE_CHANGED": {
      const up = (p.after ?? 0) > (p.before ?? 0);
      return { title: `${build}${stage}: цена ${up ? "выросла" : "упала"}`, description: change };
    }
    case "ITEM_PRICE_CHANGED":
      return { title: `${build}${stage}: ${row}`, description: change };
    default:
      return { title: `${build}${stage}: ${row}`, description: "Нет предложений на сайте торговли" };
  }
}

/**
 * Опрос событий цены обеих игр раз в 5 минут → тосты. Ставится один раз в корне; `names` —
 * названия билдов по id (id записей обеих библиотек не пересекаются).
 */
export function useBuildPriceEvents(names: Record<string, string>) {
  const available = useTrackingAvailable();
  const namesRef = useRef(names);
  namesRef.current = names;
  useEffect(() => {
    if (!inTauri || !available) return;
    const cursors: Record<Game, number | null> = { poe1: null, poe2: null };
    let stopped = false;
    const poll = async () => {
      for (const game of ["poe1", "poe2"] as const) {
        try {
          const answer = await invoke<BuildPriceEvents>("build_price_events", { since: cursors[game], game });
          if (cursors[game] !== null) {
            for (const event of answer.events) toast({ status: "info", ...eventText(event, namesRef.current, game) });
          }
          cursors[game] = answer.cursor;
        } catch {
          // Нет связи (или старый сервер без PoE2) — повторим в следующий раз.
        }
      }
    };
    poll();
    for (const game of ["poe1", "poe2"] as const) useBuildTracking.getState().loadSummaries(game).catch(() => undefined);
    const timer = setInterval(() => {
      if (!stopped) poll();
    }, 5 * 60_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [available]);
}

/** Уведомления о цене отслеживаемых билдов: ставится один раз в корне приложения. */
export function useBuildPriceEventsSync() {
  const records = useRecords<{ id: string; name: string; groupId: string | null }>("pobBuilds");
  const groups = useRecords<{ id: string; name: string }>("pobBuildGroups");
  const poe2Records = useRecords<{ id: string; name: string; groupId: string | null }>("poe2PobBuilds");
  const poe2Groups = useRecords<{ id: string; name: string }>("poe2PobBuildGroups");
  // С группой: билды часто названы по месту в ней («1», «2»), без неё в уведомлении непонятно.
  const names = useMemo(() => {
    const groupName = new Map([...(groups ?? []), ...(poe2Groups ?? [])].map((g) => [g.id, g.name]));
    return Object.fromEntries(
      [...(records ?? []), ...(poe2Records ?? [])].map((r) => {
        const group = r.groupId ? groupName.get(r.groupId) : undefined;
        return [r.id, group ? `${group} · ${r.name}` : r.name];
      }),
    );
  }, [records, groups, poe2Records, poe2Groups]);
  useBuildPriceEvents(names);
}
