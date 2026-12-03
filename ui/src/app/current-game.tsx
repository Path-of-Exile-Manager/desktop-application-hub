import { useEffect, useRef } from "react";
import { SegmentedControl, Tooltip } from "@/design-system";
import type { Game } from "@/generated/Game";
import { useGame } from "./game";
import { useShell } from "./store";

// Игра, для которой показано приложение: PoE1 или PoE2 (shared/docs/poe2-research.md). PoE2 открыта
// всем как бета с фазы P4: Price check, «Экономика», Watchlist; дальше — закладки, история и
// закреплённые трейда (P5), RegEx путевых камней и табличек (P6), «Билды» PoB2 (P7).

export type { Game };

export const GAME_LABEL: Record<Game, string> = { poe1: "PoE 1", poe2: "PoE 2" };

/** Текущая игра приложения. */
export function useCurrentGame(): Game {
  return useShell((s) => s.game);
}

/** Переключатель игры в шапке. */
export function GameSwitch() {
  const game = useCurrentGame();
  const setGame = useShell((s) => s.setGame);
  return (
    <Tooltip content="Path of Exile 2 — бета: Price check, «Экономика», Watchlist, «Билды», RegEx карт, закладки трейда" side="bottom">
      <span className="inline-flex">
        <SegmentedControl<Game>
          aria-label="Игра"
          value={game}
          onValueChange={setGame}
          options={[
            { value: "poe1", label: GAME_LABEL.poe1 },
            { value: "poe2", label: `${GAME_LABEL.poe2} β` },
          ]}
        />
      </span>
    </Tooltip>
  );
}

/**
 * Автопереключение: на передний план вышло окно другой игры — приложение переключается на неё.
 * Срабатывает только на смену игры в фокусе, так что ручной выбор не перебивается, пока игрок
 * сам не перейдёт в окно другой игры. Ставится один раз в корне приложения.
 */
export function useGameAutoSwitch() {
  const focusedKind = useGame((s) => (s.status?.window?.focused ? s.status.window.kind : null));
  const enabled = useShell((s) => s.autoSwitchGame);
  const last = useRef<Game | null>(null);
  useEffect(() => {
    if (focusedKind === last.current) return;
    last.current = focusedKind;
    if (enabled && focusedKind && useShell.getState().game !== focusedKind) useShell.getState().setGame(focusedKind);
  }, [focusedKind, enabled]);
}
