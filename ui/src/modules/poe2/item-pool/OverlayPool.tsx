import { useState } from "react";
import { GitCompareArrows, PackagePlus } from "lucide-react";
import { Button, RARITY_TEXT, cx } from "@/design-system";
import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import { poe2Rarity } from "@/app/poe2-item-view";
import { Poe2DamageLine } from "./DamageCard";
import { DAMAGE_PROPS, DEFENCE_PROPS, compareStats, entryName, presentProps, propertyGain, statLines, statSummary, type Poe2PoolEntry } from "./model";
import { usePoolFor } from "./usePoolFor";

const SHORT: Record<string, string> = { total: "всего", physical: "физ", elemental: "стих", chaos: "хаос", armour: "броня", evasion: "уклон.", es: "ES", block: "блок", spirit: "дух" };

/** Строка сравнения с одним предметом пула: прирост урона по видам или защиты и итог по модам. */
function CompareLine({ appraisal, entry }: { appraisal: Poe2Appraisal; entry: Poe2PoolEntry }) {
  const items = [appraisal.item, entry.item];
  const defs = [...presentProps(DAMAGE_PROPS, items), ...presentProps(DEFENCE_PROPS, items)].filter((d) => SHORT[d.key]);
  const rows = compareStats(statLines(appraisal.item), [statLines(entry.item)]);
  const s = statSummary(rows, 0);
  const mods = [s.better && `${s.better} лучше`, s.worse && `${s.worse} хуже`, s.lost && `${s.lost} нет`, s.new && `${s.new} новых`].filter(Boolean);
  return (
    <li className="flex flex-col gap-0.5">
      <span className={cx("truncate text-label font-semibold", RARITY_TEXT[poe2Rarity(entry.item.rarity)])}>{entryName(entry)}</span>
      <span className="flex flex-wrap gap-x-2 text-label text-text-secondary">
        {defs.map((d) => {
          const gain = propertyGain(d, d.get(appraisal.item), d.get(entry.item));
          if (!gain) return null;
          return (
            <span key={d.key}>
              {SHORT[d.key]} <span className={cx("font-mono", gain.good === null ? "text-text-secondary" : gain.good ? "text-status-success-fg" : "text-status-danger-fg")}>{gain.text}</span>
            </span>
          );
        })}
        {mods.length > 0 && <span>моды: {mods.join(", ")}</span>}
      </span>
    </li>
  );
}

/**
 * Секция оверлея PoE2 для надеваемых предметов: урон оружия, «В пул» и краткое сравнение с пулом
 * того же класса по кнопке «Сравнить». Полная таблица — в окне Price check.
 */
export function Poe2OverlayPool({ appraisal }: { appraisal: Poe2Appraisal }) {
  const { poolable, saved, sameClass, addToPool } = usePoolFor(appraisal);
  const [comparing, setComparing] = useState<Poe2Appraisal | null>(null);
  if (!poolable) return null;
  const open = comparing === appraisal;
  return (
    <div className="flex flex-col gap-2">
      <Poe2DamageLine appraisal={appraisal} />
      <div className="flex items-center gap-2">
        {saved ? (
          <span className="text-label text-status-success-fg">в пуле</span>
        ) : (
          <Button variant="ghost" icon={PackagePlus} className="h-6 px-2 text-label" onClick={addToPool}>
            В пул
          </Button>
        )}
        <Button variant="ghost" icon={GitCompareArrows} className="h-6 px-2 text-label" disabled={!sameClass.length} onClick={() => setComparing(open ? null : appraisal)}>
          {sameClass.length ? `Сравнить (${sameClass.length})` : "В пуле нет такого класса"}
        </Button>
      </div>
      {open && sameClass.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {sameClass.map((e) => (
            <CompareLine key={e.id} appraisal={appraisal} entry={e} />
          ))}
        </ul>
      )}
    </div>
  );
}
