import { useEffect, useState } from "react";
import { Badge, Button, Card, CardHeader, CardSection, cx, Dialog, ItemIcon, RARITY_TEXT, StatusBadge, usePriceText, type Rarity } from "@/design-system";
import { iconUrl, itemNameIn, type NameLanguage, type Poe2CatalogItem } from "@/app/dataset";
import { useCurrentLeague } from "@/app/leagues";
import { priceVariants, type Price } from "@/app/prices";
import { variantLabel } from "@/app/watchlist";
import { poe2VariantSpec } from "@/components/trade/spec";
import { TradeButton } from "@/components/trade/TradeButton";
import { PriceDetails, WatchButton } from "@/modules/price-check/PriceCard";

// Предмет PoE2 с подробной ценой — «Экономика» и Watchlist в режиме PoE2. Как окно PoE1
// (WatchDetailsDialog), но по справочнику PoE2; «Трейд» ищет на trade2.

const KIND_LABEL: Record<Poe2CatalogItem["kind"], string> = {
  EQUIPMENT: "Снаряжение",
  FLASK: "Флакон",
  CHARM: "Талисман",
  JEWEL: "Самоцвет",
  GEM: "Камень",
  UNCUT_GEM: "Неогранённый камень",
  CURRENCY: "Валюта",
  OMEN: "Омен",
  AUGMENT: "Аугмент",
  FRAGMENT: "Фрагмент",
  WAYSTONE: "Путевой камень",
  TABLET: "Табличка",
  RELIC: "Реликвия",
  OTHER: "Прочее",
  UNKNOWN: "Предмет",
};

function rarityOf(item: Poe2CatalogItem): Rarity {
  if (item.rarity === "UNIQUE") return "unique";
  switch (item.kind) {
    case "GEM":
    case "UNCUT_GEM":
      return "gem";
    case "CURRENCY":
    case "OMEN":
    case "AUGMENT":
    case "FRAGMENT":
      return "currency";
    default:
      return "normal";
  }
}

function facts(item: Poe2CatalogItem): { label: string; value: string }[] {
  const out = [{ label: "Размер", value: `${item.size.w}×${item.size.h}` }];
  const r = item.details.requirements;
  if (r?.level) out.push({ label: "Уровень", value: String(r.level) });
  const attrs = [r?.str && `Сил ${r.str}`, r?.dex && `Ловк ${r.dex}`, r?.int && `Инт ${r.int}`].filter(Boolean);
  if (attrs.length) out.push({ label: "Требования", value: attrs.join(" · ") });
  if (item.details.stackSize) out.push({ label: "Стопка", value: `до ${item.details.stackSize}` });
  return out;
}

function OtherVariants({ variants, current }: { variants: Price[]; current: string }) {
  const text = usePriceText();
  const others = variants.filter((v) => v.variantKey !== current).sort((a, b) => b.chaosValue - a.chaosValue);
  if (others.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Другие варианты" aside={others.length} />
      <CardSection>
        <dl className="grid grid-cols-[minmax(0,1fr)_max-content] gap-x-4 gap-y-1.5 text-label">
          {others.map((v) => (
            <div key={v.variantKey} className="contents">
              <dt className="truncate text-text-secondary">{variantLabel(v.variantKey)}</dt>
              <dd className="text-right font-mono text-text-primary">{text(v.chaosValue)}</dd>
            </div>
          ))}
        </dl>
      </CardSection>
    </Card>
  );
}

export function Poe2ItemPriceDialog({
  item,
  variantKey,
  note = null,
  language = "ru",
  onClose,
}: {
  item: Poe2CatalogItem;
  variantKey: string;
  note?: string | null;
  language?: NameLanguage;
  onClose: () => void;
}) {
  const league = useCurrentLeague("poe2");
  const [variants, setVariants] = useState<Price[] | null>(null);

  useEffect(() => {
    priceVariants(item.id, "poe2").then(setVariants);
  }, [item.id]);

  const price = variants?.find((v) => v.variantKey === variantKey) ?? null;
  const name = itemNameIn(item, language);
  const tags = item.details.tags.filter((t) => t !== "default");

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={name}
      description={variantLabel(variantKey)}
      className="max-h-[92vh] w-300"
      footer={
        <>
          <TradeButton variant="secondary" spec={() => poe2VariantSpec(item.id, variantKey)} league={league?.id} />
          <WatchButton itemId={item.id} variantKey={variantKey} game="poe2" />
          <Button onClick={onClose}>Закрыть</Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-start gap-4">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardSection className="flex items-start gap-4">
              <ItemIcon variant="thumb" size={[item.size.w, item.size.h]} src={iconUrl(item.iconSha256)} alt={name} />
              <div className="flex min-w-0 flex-col gap-1">
                <p className={cx("text-body-lg font-semibold", RARITY_TEXT[rarityOf(item)])}>{name}</p>
                {item.name.ru && item.name.ru !== item.name.en && <p className="text-label text-text-secondary">{language === "ru" ? item.name.en : item.name.ru}</p>}
                <p className="text-label text-text-secondary">
                  {KIND_LABEL[item.kind]} · {item.classId}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="muted">PoE 2</Badge>
                  {item.rarity === "UNIQUE" && <Badge tone="muted">уникальный</Badge>}
                  {item.releaseState === "LEGACY" && <StatusBadge status="warning">больше не выпадает</StatusBadge>}
                </div>
              </div>
            </CardSection>
            <CardSection>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-label">
                {facts(item).map((f) => (
                  <div key={f.label} className="contents">
                    <dt className="text-text-secondary">{f.label}</dt>
                    <dd className="text-text-primary">{f.value}</dd>
                  </div>
                ))}
              </dl>
              {item.details.description && <p className="mt-3 text-label text-text-secondary">{item.details.description}</p>}
              {tags.length > 0 && <p className="mt-3 font-mono text-caption text-text-secondary">{tags.join(" · ")}</p>}
            </CardSection>
            {note && (
              <CardSection>
                <p className="text-label text-text-secondary">Заметка</p>
                <p className="text-body whitespace-pre-wrap text-text-primary">{note}</p>
              </CardSection>
            )}
          </Card>
          {variants && <OtherVariants variants={variants} current={variantKey} />}
        </div>

        <Card className="min-w-0">
          <CardHeader title={league ? `Цена · ${league.name}` : "Цена"} />
          {variants === null ? (
            <CardSection>
              <p className="text-label text-text-secondary">загрузка…</p>
            </CardSection>
          ) : price ? (
            <PriceDetails price={price} league={league?.id} game="poe2" />
          ) : (
            <CardSection>
              <p className="text-body text-text-secondary">В текущей лиге на этот вариант цены нет.</p>
            </CardSection>
          )}
        </Card>
      </div>
    </Dialog>
  );
}
