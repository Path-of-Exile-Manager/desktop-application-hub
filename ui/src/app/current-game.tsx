import { useEffect, useRef } from "react";
import { SegmentedControl } from "@/design-system";
import type { Game } from "@/generated/Game";
import { useGame } from "./game";
import { useShell } from "./store";

// Игра, для которой показано приложение: PoE1 или PoE2 (shared/docs/poe2-research.md, фаза P1).
// Пока модулей PoE2 нет, PoE2 доступна только в режиме разработчика: без него всегда PoE1.

export type { Game };

export const GAME_LABEL: Record<Game, string> = { poe1: "PoE 1", poe2: "PoE 2" };

/** PoE2 открыта пользователю: пока — только в режиме разработчика. */
function poe2Available(developerMode: boolean): boolean {
  return developerMode;
}

/** Текущая игра приложения. */
export function useCurrentGame(): Game {
  return useShell((s) => (poe2Available(s.developerMode) ? s.game : "poe1"));
}

/** Переключатель игры в шапке; без доступа к PoE2 его нет. */
export function GameSwitch() {
  const developerMode = useShell((s) => s.developerMode);
  const game = useCurrentGame();
  const setGame = useShell((s) => s.setGame);
  if (!poe2Available(developerMode)) return null;
  return (
    <SegmentedControl<Game>
      aria-label="Игра"
      value={game}
      onValueChange={setGame}
      options={(["poe1", "poe2"] as const).map((g) => ({ value: g, label: GAME_LABEL[g] }))}
    />
  );
}

/**
 * Автопереключение: на передний план вышло окно другой игры — приложение переключается на неё.
 * Срабатывает только на смену игры в фокусе, так что ручной выбор не перебивается, пока игрок
 * сам не перейдёт в окно другой игры. Ставится один раз в корне приложения.
 */
export function useGameAutoSwitch() {
  const focusedKind = useGame((s) => (s.status?.window?.focused ? s.status.window.kind : null));
  const enabled = useShell((s) => s.autoSwitchGame && poe2Available(s.developerMode));
  const last = useRef<Game | null>(null);
  useEffect(() => {
    if (focusedKind === last.current) return;
    last.current = focusedKind;
    if (enabled && focusedKind && useShell.getState().game !== focusedKind) useShell.getState().setGame(focusedKind);
  }, [focusedKind, enabled]);
}
