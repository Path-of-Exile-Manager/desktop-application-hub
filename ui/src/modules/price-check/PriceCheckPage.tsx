import { useEffect, useState } from "react";
import { ClipboardPaste, Package, ScanSearch } from "lucide-react";
import { Banner, Button, Card, CardSection, EmptyState, Hotkey, Page, toast } from "@/design-system";
import { useShell } from "@/app/store";
import { inputBlocked, useGameStatus } from "@/app/game";
import { appraiseClipboard, appraisePoe2Clipboard, useAppraisal, usePoe2Appraisal, type Appraisal, type Poe2Appraisal } from "@/app/appraise";
import { useCurrentGame } from "@/app/current-game";
import { appraisalToItem } from "@/app/item-view";
import { poe2AppraisalToItem } from "@/app/poe2-item-view";
import { useCurrentLeague } from "@/app/leagues";
import { inTauri } from "@/app/window";
import type { TradeSearchSpec } from "@/components/trade/spec";
import { ItemCard } from "./ItemCard";
import { LotsCard } from "./LotsCard";
import { PriceCard } from "./PriceCard";
import { TradeSearchCard } from "./TradeSearchCard";
import { useLiveSearch } from "./useLiveSearch";
import { useTradeEstimate } from "./useTradeEstimate";
import { EstimateCard } from "./EstimateCard";
import type { Game } from "@/generated/Game";
import { WeaponDamageCard } from "./WeaponDamage";
import { BossDropButton } from "@/modules/bosses/DropButton";
import { Poe2DamageCard } from "@/modules/poe2/item-pool/DamageCard";
import { Poe2PoolCard } from "@/modules/poe2/item-pool/PoolCard";
import { Poe2PoolDialog } from "@/modules/poe2/item-pool/PoolDialog";
import { usePoe2Pool } from "@/modules/poe2/item-pool/store";

/** Оценка по трейду; найденная ею выдача сразу становится лотами, если своего поиска ещё не было. */
function useEstimateWithLots(owner: unknown, spec: TradeSearchSpec | null, league: string | undefined, live: ReturnType<typeof useLiveSearch>, game: Game) {
  const estimate = useTradeEstimate(owner, spec, league);
  const found = estimate.result?.search;
  useEffect(() => {
    if (found) live.adopt(found, game);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);
  return estimate;
}

/**
 * Пойманный предмет в три колонки: предмет и поиск на трейде (моды с галочками и MIN/MAX), цена,
 * лоты на рынке по этому поиску. Правки поиска и выдача — для этого предмета; новый предмет
 * начинает с умолчаний ядра.
 */
function CheckedItem({ appraisal }: { appraisal: Appraisal }) {
  const league = useCurrentLeague();
  const defaults = appraisal.tradeSpec;
  const [edited, setEdited] = useState<{ owner: Appraisal; spec: TradeSearchSpec } | null>(null);
  const spec = edited?.owner === appraisal ? edited.spec : defaults;
  const live = useLiveSearch(appraisal);
  const estimate = useEstimateWithLots(appraisal, defaults, league?.id, live, "poe1");
  const hasFilters = !!spec && spec.mods.length > 0;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1.15fr)] gap-4">
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
        <ItemCard item={appraisalToItem(appraisal)} hideMods={hasFilters} className="shrink-0" />
        {spec && defaults && (
          <TradeSearchCard
            spec={spec}
            defaults={defaults}
            onChange={(next) => setEdited({ owner: appraisal, spec: next })}
            league={league?.id}
            searching={live.loading}
            onSearch={() => league && live.search(spec, league.id)}
            className="min-h-0 flex-1"
          />
        )}
      </div>
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
        <EstimateCard estimate={estimate} className="shrink-0" />
        <PriceCard appraisal={appraisal} />
        <WeaponDamageCard appraisal={appraisal} />
      </div>
      {spec ? (
        <LotsCard live={live} className="min-w-0" />
      ) : (
        <Card className="min-w-0">
          <CardSection>
            <p className="text-body text-text-secondary">Предмета нет в справочнике — искать на трейде нечего.</p>
          </CardSection>
        </Card>
      )}
    </div>
  );
}

/**
 * Пойманный предмет PoE2: те же три колонки, поиск на trade2, цена в exalted. Вместо отметки
 * «надето» PoE1 — пул предметов: надеваемое кладётся в пул и сравнивается с ним по кнопке.
 */
function Poe2CheckedItem({ appraisal }: { appraisal: Poe2Appraisal }) {
  const league = useCurrentLeague("poe2");
  const defaults = appraisal.tradeSpec;
  const [edited, setEdited] = useState<{ owner: Poe2Appraisal; spec: TradeSearchSpec } | null>(null);
  const spec = edited?.owner === appraisal ? edited.spec : defaults;
  const live = useLiveSearch(appraisal);
  const estimate = useEstimateWithLots(appraisal, defaults, league?.id, live, "poe2");
  const hasFilters = !!spec && spec.mods.length > 0;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1.15fr)] gap-4">
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
        <ItemCard item={poe2AppraisalToItem(appraisal)} hideMods={hasFilters} className="shrink-0" />
        {spec && defaults && (
          <TradeSearchCard
            spec={spec}
            defaults={defaults}
            onChange={(next) => setEdited({ owner: appraisal, spec: next })}
            league={league?.id}
            searching={live.loading}
            onSearch={() => league && live.search(spec, league.id)}
            className="min-h-0 flex-1"
          />
        )}
      </div>
      <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
        <EstimateCard estimate={estimate} className="shrink-0" />
        <PriceCard appraisal={appraisal} game="poe2" />
        <Poe2DamageCard appraisal={appraisal} className="shrink-0" />
        <Poe2PoolCard appraisal={appraisal} className="shrink-0" />
      </div>
      {spec ? (
        <LotsCard live={live} className="min-w-0" />
      ) : (
        <Card className="min-w-0">
          <CardSection>
            <p className="text-body text-text-secondary">Предмета нет в справочнике PoE2 — искать на трейде нечего.</p>
          </CardSection>
        </Card>
      )}
    </div>
  );
}

/**
 * Модуль Price check (app-shell.md, экран A1): последний оценённый предмет — карточка и цена.
 * Предмет приходит из ядра: горячая клавиша в игре, кнопка «Из буфера обмена» или режим разработки.
 * Игра — та, что в шапке (она же переключается на окно игры в фокусе): у PoE2 своя оценка.
 */
export function PriceCheckPage() {
  const hotkeys = useShell((s) => s.hotkeys);
  const current = useCurrentGame();
  const poe1 = useAppraisal();
  const poe2 = usePoe2Appraisal();
  const { last: appraisal, at } = current === "poe2" ? poe2 : poe1;
  const game = useGameStatus();
  const caught = at ? new Date(at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : null;
  const poolSize = usePoe2Pool((s) => s.entries.length);
  const [poolOpen, setPoolOpen] = useState(false);

  function fromClipboard() {
    const fail = (e: unknown) => toast({ status: "warning", title: "Не удалось оценить", description: String(e) });
    if (current === "poe2") appraisePoe2Clipboard().catch(fail);
    else appraiseClipboard().catch(fail);
  }

  return (
    <Page
      title="Price check"
      subtitle={appraisal && caught ? `Пойман в ${caught}` : undefined}
      actions={
        <>
          {current === "poe1" && <BossDropButton itemId={poe1.last?.catalogItem?.id} />}
          {current === "poe2" && (
            <Button icon={Package} onClick={() => setPoolOpen(true)}>
              Пул предметов{poolSize ? ` · ${poolSize}` : ""}
            </Button>
          )}
          <Button icon={ClipboardPaste} onClick={fromClipboard} disabled={!inTauri}>
            Из буфера обмена
          </Button>
        </>
      }
    >
      {game?.state === "notRunning" && (
        <Banner status="danger" title="Окно игры не найдено — горячие клавиши сейчас не работают">
          Запустите Path of Exile — приложение найдёт окно само. Предмет можно скопировать в игре (Ctrl+Alt+C) и нажать «Из буфера обмена».
        </Banner>
      )}
      {game?.state === "running" && inputBlocked(game) && (
        <Banner status="warning" title="Игра запущена от администратора — горячие клавиши не дойдут до неё">
          Запустите игру без прав администратора или PoE | Manager — от имени администратора.
        </Banner>
      )}

      {current === "poe2" && poe2.last ? (
        <Poe2CheckedItem appraisal={poe2.last} />
      ) : current === "poe1" && poe1.last ? (
        <CheckedItem appraisal={poe1.last} />
      ) : (
        <EmptyState icon={ScanSearch} title="Предмет ещё не пойман">
          Наведите на предмет в игре и нажмите <Hotkey keys={hotkeys.check} className="align-middle" />
        </EmptyState>
      )}
      {poolOpen && <Poe2PoolDialog onClose={() => setPoolOpen(false)} />}
    </Page>
  );
}
