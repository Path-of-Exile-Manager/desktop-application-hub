import { LoaderCircle, RefreshCw, Search } from "lucide-react";
import { Button, Card, CardHeader, CardSection, MarketPrice } from "@/design-system";
import type { useTradeEstimate, TradeEstimate } from "./useTradeEstimate";

/** Какая ступень лестницы дала цену — словами. */
export function estimateStep(e: TradeEstimate): string {
  if (e.level === 0) return "по всем модам";
  if (e.levels === 3) return e.level === 1 ? "по суммам и 4 главным модам" : "по суммам и 2 главным модам";
  return "по суммам и главным модам";
}

/**
 * Оценка редкой или волшебной вещи поиском на трейде (`trade_estimate`): цена — нижняя четверть
 * самых дешёвых у каждого продавца на первой ступени лестницы, где есть рынок. Лоты этой ступени —
 * в колонке «Лоты».
 */
export function EstimateCard({ estimate, className }: { estimate: ReturnType<typeof useTradeEstimate>; className?: string }) {
  if (!estimate.applicable) return null;
  const { result, loading, error } = estimate;

  return (
    <Card className={className}>
      <CardHeader title="Оценка по трейду" />
      <CardSection className="flex flex-col gap-2">
        {loading ? (
          <p className="flex items-center gap-2 text-body text-text-secondary">
            <LoaderCircle size={16} className="animate-spin" aria-hidden />
            Ищем похожие вещи на трейде…
          </p>
        ) : error ? (
          <>
            <p className="text-body text-status-warning-fg">{error}</p>
            <div>
              <Button icon={RefreshCw} onClick={estimate.run}>
                Повторить
              </Button>
            </div>
          </>
        ) : result?.status === "ok" && result.price !== null ? (
          <>
            <MarketPrice chaos={result.price} approx size="xl" conversionClassName="text-body" />
            <p className="text-label text-text-secondary">
              {estimateStep(result)} · {result.sampled} продавцов из {result.total.toLocaleString("ru-RU")} предложений
              {result.cached && " · из недавнего поиска"}
            </p>
          </>
        ) : result ? (
          <p className="text-body text-text-secondary">
            На трейде мало похожих вещей ({result.total.toLocaleString("ru-RU")}) даже {estimateStep(result)} — оценки нет. Поищите вручную с другими фильтрами.
          </p>
        ) : (
          <>
            <p className="text-body text-text-secondary">1–3 поиска на трейде: сначала по всем модам, затем по главным.</p>
            <div>
              <Button variant="primary" icon={Search} onClick={estimate.run}>
                Оценить
              </Button>
            </div>
          </>
        )}
      </CardSection>
    </Card>
  );
}
