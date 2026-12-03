import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useShell } from "@/app/store";
import { inTauri } from "@/app/window";
import type { TradeSearchSpec } from "@/components/trade/spec";
import type { TradeEstimate } from "@/generated/TradeEstimate";

// Оценка редкой или волшебной вещи поиском на трейде (ядро — src-tauri/src/trade/estimate.rs):
// лестница поисков с адреса пользователя вместо закрывшегося poeprices.info. Сама — при новой вещи,
// если включено в Настройках («Price check»), иначе по кнопке. Привязана к пойманной вещи.

export type { TradeEstimate };

const OWN_POE2 = new Set(["explicit", "desecrated", "fractured", "crafted"]);

/**
 * Как `estimable` ядра: редкая или волшебная, не карта, не путевой камень, не табличка, не кластер,
 * есть собственный мод (не неотъемлемый, не зачарование, не руна) с фильтром.
 */
export function estimable(spec: TradeSearchSpec | null | undefined): spec is TradeSearchSpec {
  if (!spec) return false;
  const category = spec.category ?? "";
  return (
    spec.name === null &&
    spec.mapTier === null &&
    spec.rarity !== "unique" &&
    category !== "jewel.cluster" &&
    !category.startsWith("map") &&
    spec.mods.some((m) => m.enabled && m.statId !== null && (m.poe2Kind !== null ? OWN_POE2.has(m.poe2Kind) : m.kind === "explicit"))
  );
}

type State = { owner: unknown; loading: boolean; result: TradeEstimate | null; error: string | null };

const EMPTY = (owner: unknown): State => ({ owner, loading: false, result: null, error: null });

/** `spec` — умолчания поиска вещи (не правки пользователя): оценка — про вещь, а не про фильтр. */
export function useTradeEstimate(owner: unknown, spec: TradeSearchSpec | null | undefined, league: string | null | undefined) {
  const auto = useShell((s) => s.rareEstimate);
  const [raw, setState] = useState<State>(() => EMPTY(owner));
  const state = raw.owner === owner ? raw : EMPTY(owner);
  const applicable = inTauri && estimable(spec);

  const run = useCallback(() => {
    if (!inTauri || !estimable(spec) || !league) return;
    setState({ ...EMPTY(owner), loading: true });
    invoke<TradeEstimate | null>("trade_estimate", { spec, league }).then(
      (result) => setState((s) => (s.owner === owner ? { ...s, loading: false, result } : s)),
      (e) => setState((s) => (s.owner === owner ? { ...s, loading: false, error: String(e) } : s)),
    );
  }, [owner, spec, league]);

  useEffect(() => {
    if (auto && applicable && league) run();
    // Только новая вещь или лига: правка настройки не перезапускает оценку.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, league]);

  return { ...state, applicable, auto, run };
}
