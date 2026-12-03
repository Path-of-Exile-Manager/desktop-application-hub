import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { useDataset, usePoe2Dataset } from "@/app/dataset";
import { inTauri } from "@/app/window";
import type { Ascendancy } from "@/generated/Ascendancy";
import type { Game } from "@/generated/Game";

// Портреты классов и восхождений — `ascendancies.json` набора данных игры (команда ядра
// `catalog_ascendancies`). Нет файла (старый набор) или справочника — пустая карта, вкладка рисует монограммы.

type PortraitsState = { key: string | null; byId: Map<string, Ascendancy> };

const EMPTY = new Map<string, Ascendancy>();

export const usePortraits = create<PortraitsState>(() => ({ key: null, byId: EMPTY }));

/** Перечитать портреты, когда сменились игра или её набор данных. Ставится на странице вкладки. */
export function usePortraitsSync(game: Game) {
  const poe1 = useDataset((s) => s.status?.datasetId ?? null);
  const poe2 = usePoe2Dataset((s) => s.status?.datasetId ?? null);
  const datasetId = game === "poe2" ? poe2 : poe1;
  useEffect(() => {
    const key = `${game}:${datasetId}`;
    if (!inTauri || !datasetId || usePortraits.getState().key === key) return;
    usePortraits.setState({ key, byId: EMPTY });
    invoke<Ascendancy[]>("catalog_ascendancies", { game }).then(
      (list) => usePortraits.setState({ key, byId: new Map(list.map((a) => [a.id, a])) }),
      () => undefined,
    );
  }, [game, datasetId]);
}

/** Портрет билда: восхождения, а без него (или без его портрета) — класса. */
export function portraitOf(byId: Map<string, Ascendancy>, build: { className: string; ascendancy: string | null }): Ascendancy | undefined {
  return (build.ascendancy && byId.get(build.ascendancy.toLowerCase())) || byId.get(build.className.toLowerCase());
}
