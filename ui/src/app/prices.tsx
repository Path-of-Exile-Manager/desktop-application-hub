import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Coins } from "lucide-react";
import { create } from "zustand";
import { Button, type BaseCurrency, type CurrencyId, type StatusItem } from "@/design-system";
import type { Game } from "@/generated/Game";
import type { HistoryRange } from "@/generated/HistoryRange";
import type { Price } from "@/generated/Price";
import type { PriceHistory } from "@/generated/PriceHistory";
import type { PricesStatus } from "@/generated/PricesStatus";
import { iconUrl, useDataset, usePoe2Dataset } from "./dataset";
import { useCurrentLeague } from "./leagues";
import { formatCheckedAt } from "./server";
import { useShell } from "./store";
import { inTauri } from "./window";

// Цены текущей лиги. Загрузку, кэш и индекс ведёт ядро (src-tauri/src/prices.rs), лигу ему сообщает
// интерфейс. Сводная цена — медиана источников на сервере; свежесть проверяем здесь по `updatedAt`.

export type { HistoryRange, Price, PriceHistory, PricesStatus };

/** Источники пересчитываются раз в 15 минут; сервер считает значение устаревшим через 2 часа. */
export const FRESH_MS = 2 * 60 * 60 * 1000;

/** Цены PoE1: их читают все модули PoE1. */
export const usePrices = create<{ status: PricesStatus | null }>(() => ({ status: null }));

/** Цены PoE2 (`/v1/poe2/prices`): `chaosValue` и `divineChaos` — в exalted. */
export const usePoe2Prices = create<{ status: PricesStatus | null }>(() => ({ status: null }));

export const pricesStoreOf = (game: Game) => (game === "poe2" ? usePoe2Prices : usePrices);

/** Базовая валюта цен игры. */
export const baseCurrencyOf = (game: Game): BaseCurrency => (game === "poe2" ? "exalted" : "chaos");

/** Статус цен игры (модули, общие для двух игр, — по текущей игре). */
export function useGamePrices<T>(game: Game, select: (status: PricesStatus | null) => T): T {
  const poe1 = usePrices((p) => select(p.status));
  const poe2 = usePoe2Prices((p) => select(p.status));
  return game === "poe2" ? poe2 : poe1;
}

/** Подписка на состояние цен и передача ядру текущих лиг обеих игр. Ставится один раз в корне приложения. */
export function usePricesSync() {
  const leagueId = useCurrentLeague("poe1")?.id ?? null;
  // PoE2 спрятана за режимом разработчика (см. current-game.tsx): без него её цены не качаем.
  const developerMode = useShell((s) => s.developerMode);
  const poe2League = useCurrentLeague("poe2")?.id ?? null;
  const poe2LeagueId = developerMode ? poe2League : null;

  useEffect(() => {
    if (!inTauri) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    listen<PricesStatus>("prices-status", (e) => pricesStoreOf(e.payload.game).setState({ status: e.payload })).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    for (const game of ["poe1", "poe2"] as const) {
      invoke<PricesStatus>("prices_status", { game }).then((status) => pricesStoreOf(game).setState({ status }));
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (inTauri) void invoke("prices_set_league", { league: leagueId, game: "poe1" });
  }, [leagueId]);

  useEffect(() => {
    if (inTauri) void invoke("prices_set_league", { league: poe2LeagueId, game: "poe2" });
  }, [poe2LeagueId]);
}

export function refreshPrices(game: Game = "poe1") {
  if (inTauri) void invoke("prices_refresh", { game });
}

/** Все варианты предмета с ценой в текущей лиге игры. */
export function priceVariants(itemId: string, game: Game = "poe1"): Promise<Price[]> {
  return inTauri ? invoke<Price[]>("price_variants", { itemId, game }) : Promise.resolve([]);
}

export function priceHistory(league: string, priceKeyId: number, range: HistoryRange, game: Game = "poe1"): Promise<PriceHistory> {
  return invoke<PriceHistory>("price_history", { league, priceKeyId, range, game });
}

/** Возраст ISO-времени словами: «3 мин», «5 ч», «2 дн». */
export function formatAge(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} ч`;
  return `${Math.round(hours / 24)} дн`;
}

export function isFresh(iso: string | null | undefined, now = Date.now()): boolean {
  return !!iso && now - Date.parse(iso) <= FRESH_MS;
}

/** Цена в divine по курсу лиги; `null`, пока курса нет. */
export function toDivine(chaos: number, divineChaos: number | null | undefined): number | null {
  return divineChaos ? chaos / divineChaos : null;
}

const CURRENCY_TRADE_IDS: Record<CurrencyId, string> = { chaos: "chaos", divine: "divine", exalted: "exalted", mirror: "mirror" };

/** Картинки валют из справочника игры (для `CurrencyIconsProvider`). Обновляются со сменой набора. */
export function useCurrencyIcons(game: Game = "poe1"): Partial<Record<CurrencyId, string>> {
  const poe1Id = useDataset((d) => d.status?.datasetId ?? null);
  const poe2Id = usePoe2Dataset((d) => d.status?.datasetId ?? null);
  const datasetId = game === "poe2" ? poe2Id : poe1Id;
  const [icons, setIcons] = useState<Partial<Record<CurrencyId, string>>>({});
  useEffect(() => {
    if (!inTauri || !datasetId) return;
    const command = game === "poe2" ? "poe2_catalog_by_trade_ids" : "catalog_by_trade_ids";
    invoke<{ tradeId: string | null; iconSha256: string | null }[]>(command, { tradeIds: Object.values(CURRENCY_TRADE_IDS) }).then((items) => {
      const next: Partial<Record<CurrencyId, string>> = {};
      for (const [currency, tradeId] of Object.entries(CURRENCY_TRADE_IDS) as [CurrencyId, string][]) {
        const src = iconUrl(items.find((i) => i.tradeId === tradeId)?.iconSha256);
        if (src) next[currency] = src;
      }
      setIcons(next);
    });
  }, [datasetId, game]);
  return icons;
}

function Details({ title, lines, action }: { title: string; lines: string[]; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-body font-semibold">{title}</p>
      {lines.map((l, i) => (
        <p key={i} className="text-label break-all text-text-secondary">
          {l}
        </p>
      ))}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Элемент строки статусов «Цены» — цен той игры, что выбрана в шапке. */
export function pricesStatusItem(s: PricesStatus | null): StatusItem | null {
  if (!s || s.state === "idle") return null;
  const base = { id: "prices", icon: Coins };
  const retry = (
    <Button variant="secondary" onClick={() => refreshPrices(s.game)} className="h-7 text-label">
      Обновить сейчас
    </Button>
  );
  if (s.state === "loading") return { ...base, status: "info", label: `Цены · ${s.league} · загрузка…` };
  if (s.state === "missing")
    return { ...base, status: "danger", label: `Нет цен · ${s.league}`, details: <Details title="Цены не загружены" lines={[s.error ?? "нет связи с сервером"]} action={retry} /> };

  if (s.count === 0)
    return { ...base, status: "warning", label: `Цены · ${s.league} · не собираются`, details: <Details title="По этой лиге цены не собираются" lines={["Выберите лигу с ценами в шапке."]} /> };

  const age = formatAge(s.newestUpdate);
  const rate = s.divineChaos ? `Divine = ${Math.round(s.divineChaos)} ${baseCurrencyOf(s.game)}` : "курс divine неизвестен";
  const lines = [`${s.count.toLocaleString("ru-RU")} цен · обновлены ${age} назад`, rate, `Проверено в ${formatCheckedAt(s.checkedAt)}`];
  if (s.error) return { ...base, status: "warning", label: `Цены · ${s.league} · офлайн`, details: <Details title="Цены из сохранённых" lines={[s.error, ...lines]} action={retry} /> };
  if (!isFresh(s.newestUpdate))
    return { ...base, status: "warning", label: `Цены · ${s.league} · ${age} назад`, details: <Details title="Цены давно не обновлялись" lines={lines} action={retry} /> };
  return { ...base, status: "success", label: `Цены · ${s.league}`, details: <Details title={`Цены лиги ${s.league}`} lines={lines} action={retry} /> };
}
