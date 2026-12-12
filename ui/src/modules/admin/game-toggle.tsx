import { useEffect, useState } from "react";
import { SegmentedControl } from "@/design-system";
import { GAME_LABEL, useCurrentGame, type Game } from "@/app/current-game";
import { useAdminConnection } from "./connection";
import { useAdminSettings } from "./store";

// Общее для разделов с переключателем игры («Пул поисков», «Хайдауты», «Несопоставленные»): своя игра
// раздела (по умолчанию — игра приложения) и проверка права текущего админа для кнопок.

export type { Game };

/** Игра, с которой открыть раздел (переход со «Сводки»); её забирает useSectionGame этого раздела. */
let requested: { section: string; game: Game } | null = null;

/** Открыть раздел сразу с выбранной игрой. */
export function openSectionWithGame(section: string, game: Game) {
  requested = { section, game };
  useAdminSettings.getState().setSection(section);
}

/**
 * Игра раздела: с игры приложения (или с той, что задал openSectionWithGame для `section`), дальше
 * переключается внутри раздела.
 */
export function useSectionGame(section?: string) {
  const appGame = useCurrentGame();
  const state = useState<Game>(() => (section && requested?.section === section ? requested.game : appGame));
  // Сбрасываем после монтирования, не в инициализаторе: StrictMode вызывает его дважды.
  useEffect(() => {
    if (section && requested?.section === section) requested = null;
  }, [section]);
  return state;
}

export function GameToggle({ value, onChange }: { value: Game; onChange: (game: Game) => void }) {
  return (
    <SegmentedControl<Game>
      aria-label="Игра"
      value={value}
      onValueChange={onChange}
      options={[
        { value: "poe1", label: GAME_LABEL.poe1 },
        { value: "poe2", label: GAME_LABEL.poe2 },
      ]}
    />
  );
}

/** Есть ли у админа право (по /v1/me api-admin) — для кнопок действий. */
export function useCan(permission: string): boolean {
  return useAdminConnection((s) => s.connection.state === "ok" && s.connection.me.permissions.includes(permission));
}
