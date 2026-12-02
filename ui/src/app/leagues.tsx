import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { LeagueSelect, type League as LeagueOption } from "@/design-system";
import type { Game } from "@/generated/Game";
import type { League } from "@/generated/League";
import type { LeaguesStatus } from "@/generated/LeaguesStatus";
import { useCurrentGame } from "./current-game";
import { inTauri } from "./window";

// Лиги обеих игр. Списки и кэш — в ядре (src-tauri/src/leagues.rs), событие `leagues-status`
// (в нём `game`). Какая лига текущая, сервер не говорит: выбор пользователя хранится здесь, свой
// у каждой игры, а пока его нет (или выбранная лига закончилась) — лига по умолчанию (`defaultLeague`).
// Модули PoE1 берут лигу PoE1 (`useCurrentLeague()`), выбор в шапке — лигу текущей игры.

export type { League, LeaguesStatus };

/** Для предпросмотра в браузере (`pnpm dev` без Tauri). */
const DEMO_LEAGUES: Record<Game, League[]> = {
  poe1: [
    { id: "Allflame", name: "Allflame", kind: "CHALLENGE", hardcore: false, startAt: "2026-07-24T20:00:00.000Z", endAt: null, pricesTracked: true },
    { id: "Hardcore Allflame", name: "Hardcore Allflame", kind: "CHALLENGE", hardcore: true, startAt: "2026-07-24T20:00:00.000Z", endAt: null, pricesTracked: false },
    { id: "Standard", name: "Standard", kind: "PERMANENT", hardcore: false, startAt: null, endAt: null, pricesTracked: false },
  ],
  poe2: [
    { id: "Runes of Aldur", name: "Runes of Aldur", kind: "CHALLENGE", hardcore: false, startAt: null, endAt: null, pricesTracked: false },
    { id: "HC Runes of Aldur", name: "HC Runes of Aldur", kind: "CHALLENGE", hardcore: true, startAt: null, endAt: null, pricesTracked: false },
    { id: "Standard", name: "Standard", kind: "PERMANENT", hardcore: false, startAt: null, endAt: null, pricesTracked: false },
  ],
};

/** Один и тот же пустой список: селектор zustand с новым массивом на каждый вызов зацикливает рендер. */
const NO_LEAGUES: League[] = [];

export const useLeagues = create<{ statuses: Record<Game, LeaguesStatus | null> }>(() => ({ statuses: { poe1: null, poe2: null } }));

const setStatus = (status: LeaguesStatus) => useLeagues.setState((s) => ({ statuses: { ...s.statuses, [status.game]: status } }));

/** Лига, выбранная пользователем в каждой игре; сохраняется между запусками. `null` — по умолчанию. */
export const useLeagueChoice = create<{ selectedId: Record<Game, string | null>; select: (game: Game, id: string) => void }>()(
  persist(
    (set) => ({
      selectedId: { poe1: null, poe2: null },
      select: (game, id) => set((s) => ({ selectedId: { ...s.selectedId, [game]: id } })),
    }),
    {
      name: "poe-manager.league",
      version: 2,
      // v1 хранил одну лигу — это лига PoE1.
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as { selectedId?: unknown };
        if (version < 2) return { selectedId: { poe1: typeof p.selectedId === "string" ? p.selectedId : null, poe2: null } };
        return p as { selectedId: Record<Game, string | null> };
      },
    },
  ),
);

/** Подписка на списки лиг от ядра. Ставится один раз в корне приложения. */
export function useLeaguesStatusSync() {
  useEffect(() => {
    if (!inTauri) {
      for (const game of GAMES) setStatus({ game, leagues: DEMO_LEAGUES[game], source: "cache", syncing: false, checkedAt: null, error: null });
      return;
    }
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<LeaguesStatus>("leagues-status", (e) => setStatus(e.payload)).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    for (const game of GAMES) invoke<LeaguesStatus>("leagues_status", { game }).then(setStatus);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}

const GAMES: Game[] = ["poe1", "poe2"];

export function refreshLeagues(game: Game = "poe1") {
  if (inTauri) void invoke("leagues_refresh", { game });
}

const time = (iso: string | null) => (iso ? Date.parse(iso) : NaN);

/** Лига идёт: началась (или начало неизвестно) и не закончилась. */
export function isActive(league: League, now: number): boolean {
  const start = time(league.startAt);
  const end = time(league.endAt);
  return !(start > now) && !(end <= now);
}

/**
 * Лига по умолчанию: идущая лига испытаний, не hardcore; из таких — с ценами, затем начавшаяся
 * позже, затем с самым коротким названием (`Allflame`, а не `SSF R Allflame`). Нет таких — `Standard`.
 */
export function defaultLeague(leagues: League[], now: number): League | null {
  const candidates = leagues.filter((l) => l.kind === "CHALLENGE" && !l.hardcore && isActive(l, now));
  candidates.sort(
    (a, b) =>
      Number(b.pricesTracked) - Number(a.pricesTracked) ||
      (time(b.startAt) || 0) - (time(a.startAt) || 0) ||
      a.id.length - b.id.length,
  );
  return candidates[0] ?? leagues.find((l) => l.id === "Standard") ?? leagues[0] ?? null;
}

/** Лиги для выбора: только идущие; сначала с ценами, затем испытаний, события, постоянные; hardcore ниже. */
export function selectableLeagues(leagues: League[], now: number): League[] {
  const order = { CHALLENGE: 0, EVENT: 1, PERMANENT: 2, UNKNOWN: 3 } as const;
  return leagues
    .filter((l) => isActive(l, now))
    .sort(
      (a, b) =>
        Number(b.pricesTracked) - Number(a.pricesTracked) ||
        order[a.kind] - order[b.kind] ||
        Number(a.hardcore) - Number(b.hardcore) ||
        a.id.length - b.id.length ||
        a.id.localeCompare(b.id),
    );
}

/** Текущая лига игры (по умолчанию PoE1): выбранная пользователем, если она ещё идёт, иначе по умолчанию. */
export function useCurrentLeague(game: Game = "poe1"): League | null {
  const leagues = useLeagues((s) => s.statuses[game]?.leagues ?? NO_LEAGUES);
  const selectedId = useLeagueChoice((s) => s.selectedId[game]);
  const now = Date.now();
  const selected = leagues.find((l) => l.id === selectedId);
  return selected && isActive(selected, now) ? selected : defaultLeague(leagues, now);
}

/** Выбор лиги текущей игры в шапке. Пока списка нет (первый запуск без сети) — ничего. */
export function LeaguePicker() {
  const game = useCurrentGame();
  const leagues = useLeagues((s) => s.statuses[game]?.leagues ?? NO_LEAGUES);
  const current = useCurrentLeague(game);
  const select = useLeagueChoice((s) => s.select);
  if (!current) return null;
  return <LeagueSelect leagues={selectableLeagues(leagues, Date.now()).map(toOption)} value={current.id} onValueChange={(id) => select(game, id)} />;
}

/** Пункт меню выбора лиги в шапке. */
export function toOption(league: League): LeagueOption {
  return {
    id: league.id,
    name: league.name,
    kind: league.kind === "PERMANENT" ? "permanent" : league.kind === "EVENT" ? "event" : "challenge",
    noPrices: !league.pricesTracked,
  };
}
