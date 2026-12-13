import { useEffect, useRef, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CurrencyIconsProvider, DesignSystemProvider, displayPrice, totalPriceText } from "@/design-system";
import type { Appraisal, Poe2Appraisal } from "@/app/appraise";
import { useDatasetStatusSync } from "@/app/dataset";
import { appraisalToItem } from "@/app/item-view";
import { poe2AppraisalToItem } from "@/app/poe2-item-view";
import { baseCurrencyOf, formatAge, isFresh, pricesStoreOf, useCurrencyIcons, useGamePrices, type PricesStatus } from "@/app/prices";
import { PriceDisplay, usePriceMode, usePriceModeSync } from "@/app/price-mode";
import { OverlayPriceCheck } from "@/modules/price-check/OverlayPriceCheck";
import { openSpecOnTrade } from "@/components/trade/TradeButton";
import { IdentifiedControl, useIdentifiedChoice } from "@/components/trade/identified";
import { WeaponDamageCompact } from "@/modules/price-check/WeaponDamage";
import { useEquippedWeaponSync } from "@/app/weapon";
import { Poe2OverlayPool } from "@/modules/poe2/item-pool/OverlayPool";
import { isPoolable } from "@/modules/poe2/item-pool/model";
import { usePoe2PoolSync } from "@/modules/poe2/item-pool/store";
import { BossDropButton } from "@/modules/bosses/DropButton";
import { useTradeEstimate } from "@/modules/price-check/useTradeEstimate";
import { estimateStep } from "@/modules/price-check/EstimateCard";
import type { PlannerStatus } from "@/generated/PlannerStatus";
import type { PlannerSuggestion } from "@/generated/PlannerSuggestion";

/** Последняя оценка любой игры: оверлей показывает ту, что пришла позже. */
type Shown = { game: "poe1"; appraisal: Appraisal } | { game: "poe2"; appraisal: Poe2Appraisal };

/**
 * Окно оверлея поверх игры (src-tauri/src/overlay.rs): последняя оценка предмета PoE1 или PoE2.
 * Esc — закрыть и вернуть фокус игре; клик мимо — закрыть, если не закреплён.
 * Высота окна подгоняется под содержимое, фон прозрачный.
 */
export function OverlayApp() {
  const [shown, setShown] = useState<Shown | null>(null);
  const [pinned, setPinned] = useState(false);
  const [suggestion, setSuggestion] = useState<PlannerSuggestion | null>(null);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const root = useRef<HTMLDivElement>(null);
  const game = shown?.game ?? "poe1";

  useDatasetStatusSync();
  usePriceModeSync();
  useEquippedWeaponSync();
  usePoe2PoolSync();
  const currencyIcons = useCurrencyIcons(game);
  const prices = useGamePrices(game, (s) => s);
  const priceMode = usePriceMode((p) => p.mode);
  const identified = useIdentifiedChoice(shown?.appraisal.tradeSpec);
  // Редкая или волшебная вещь: оценка поиском на трейде вместо цены базы (как в окне Price check;
  // ядро отдаёт её одну на оба окна — второй запрос берёт из памяти).
  const estimate = useTradeEstimate(shown?.appraisal, shown?.appraisal.tradeSpec, prices?.league);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    const window = getCurrentWindow();
    const unlisteners = [
      listen<Appraisal>("item-appraised", (e) => setShown({ game: "poe1", appraisal: e.payload })),
      listen<Poe2Appraisal>("poe2-item-appraised", (e) => setShown({ game: "poe2", appraisal: e.payload })),
      listen<PricesStatus>("prices-status", (e) => pricesStoreOf(e.payload.game).setState({ status: e.payload })),
      // Подсказка планировщика PoE 2: пора на следующий этап — полоса над оценкой.
      listen<PlannerStatus>("planner-status", (e) => setSuggestion(e.payload.suggestion)),
      window.onFocusChanged(({ payload: focused }) => {
        if (!focused && !pinnedRef.current) void invoke("overlay_hide", { restoreGame: false });
      }),
    ];
    invoke<Appraisal | null>("item_last_appraisal").then((last) => last && setShown((s) => s ?? { game: "poe1", appraisal: last }));
    invoke<Poe2Appraisal | null>("poe2_item_last_appraisal").then((last) => last && setShown((s) => s ?? { game: "poe2", appraisal: last }));
    for (const g of ["poe1", "poe2"] as const) invoke<PricesStatus>("prices_status", { game: g }).then((status) => pricesStoreOf(g).setState({ status }));
    invoke<PlannerStatus>("planner_status").then((s) => setSuggestion(s.suggestion));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void invoke("overlay_hide", { restoreGame: true });
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      unlisteners.forEach((p) => p.then((fn) => fn()));
    };
  }, []);

  // Окно — по размеру рамки: прозрачные поля окна всё равно перехватывали бы клики по игре.
  // Размер ставит ядро (`overlay_fit`) и заново укладывает окно в экран от точки показа; в ответ —
  // наибольшая высота: выше неё рамка не растёт, моды прокручиваются.
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) void invoke<number | null>("overlay_fit", { width: Math.ceil(width), height: Math.ceil(height) }).then(setMaxHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown]);

  if (!shown) return null;
  const { appraisal } = shown;
  const base = baseCurrencyOf(game);
  const price = appraisal.price;
  const tradeSpec = identified.spec;
  const league = prices?.league;
  const estimated = estimate.result?.status === "ok" ? estimate.result.price : null;
  const priced =
    estimated !== null
      ? displayPrice(estimated, prices?.divineChaos, priceMode, base)
      : price && !estimate.applicable
        ? displayPrice(price.chaosValue, prices?.divineChaos, priceMode, base)
        : null;
  // Стопка валюты: сколько стоит вся.
  const stack = appraisal.item.stackSize;
  const stackTotal = price && stack && stack > 1 ? `за ${stack.toLocaleString("ru-RU")} шт. ≈ ${totalPriceText(price.chaosValue * stack, prices?.divineChaos, priceMode, base)}` : null;
  const estimateNote = !estimate.applicable
    ? null
    : estimate.loading
      ? "ищем похожие на трейде…"
      : estimate.error
        ? estimate.error
        : estimate.result?.status === "ok"
          ? `по трейду · ${estimateStep(estimate.result)} · ${estimate.result.sampled} продавцов`
          : estimate.result
            ? "на трейде мало похожих — оценки нет"
            : "оценка по трейду — в окне Price check";
  const note = estimateNote
    ? estimateNote
    : !price
    ? appraisal.catalogItem
      ? "в этой лиге цены нет"
      : "предмета нет в справочнике"
    : [
        appraisal.priceMatch === "nearest" && "ближайший вариант",
        !price.reliable && "мало данных",
        isFresh(price.updatedAt) ? `свежие · ${formatAge(price.updatedAt)}` : `${formatAge(price.updatedAt)} назад`,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <DesignSystemProvider toasts={false}>
      <CurrencyIconsProvider icons={currencyIcons}>
        <PriceDisplay game={game}>
          <div ref={root} className="inline-block" style={maxHeight ? ({ "--overlay-max-height": `${maxHeight}px` } as CSSProperties) : undefined}>
            {suggestion && (
              <div className="mb-1 flex w-overlay-width items-center gap-2 rounded-lg border border-status-info-border bg-bg-raised px-3 py-2 text-label shadow-dialog">
                <span className="min-w-0 flex-1 text-text-primary">
                  {suggestion.level} ур. — пора на «{suggestion.stageName}»
                </span>
                <button
                  type="button"
                  className="shrink-0 rounded-md bg-accent-solid px-2 py-1 font-semibold text-text-on-accent hover:opacity-90"
                  onClick={() => void invoke("planner_next_stage").then(() => setSuggestion(null))}
                >
                  Переключить
                </button>
                <button type="button" className="shrink-0 text-text-secondary hover:text-text-primary" onClick={() => void invoke("planner_dismiss").then(() => setSuggestion(null))}>
                  Не сейчас
                </button>
              </div>
            )}
            <OverlayPriceCheck
              item={shown.game === "poe1" ? appraisalToItem(shown.appraisal) : poe2AppraisalToItem(shown.appraisal)}
              price={priced?.primary ?? null}
              conversion={priced?.secondary ?? null}
              priceNote={note}
              stackTotal={stackTotal}
              pinned={pinned}
              onPinnedChange={setPinned}
              onClose={() => void invoke("overlay_hide", { restoreGame: true })}
              onOpenInWindow={() => void invoke("overlay_open_main")}
              // Лига цен ядра — та же, что выбрана в шапке главного окна для этой игры.
              onOpenTrade={tradeSpec && league ? () => void openSpecOnTrade(tradeSpec, league).catch(() => undefined) : undefined}
              tradeOptions={identified.applicable && <IdentifiedControl value={identified.choice} onChange={identified.setChoice} />}
              damage={
                shown.game === "poe1"
                  ? shown.appraisal.item.weapon && <WeaponDamageCompact appraisal={shown.appraisal} />
                  : isPoolable(shown.appraisal) && <Poe2OverlayPool appraisal={shown.appraisal} />
              }
              dropAction={shown.game === "poe1" && <BossDropButton itemId={shown.appraisal.catalogItem?.id} block />}
            />
          </div>
        </PriceDisplay>
      </CurrencyIconsProvider>
    </DesignSystemProvider>
  );
}
