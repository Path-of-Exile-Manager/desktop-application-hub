import { useState } from "react";
import { SegmentedControl } from "@/design-system";
import { GAME_LABEL, useCurrentGame, type Game } from "@/app/current-game";
import { useAdminConnection } from "./connection";

// Общее для разделов «Пул поисков» и «Хайдауты»: своя игра раздела (по умолчанию — игра приложения)
// и проверка права текущего админа для кнопок.

export type { Game };

/** Игра раздела: с игры приложения, дальше переключается внутри раздела. */
export function useSectionGame() {
  const appGame = useCurrentGame();
  return useState<Game>(appGame);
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
