import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button, Dialog, IconButton, RARITY_TEXT, cx } from "@/design-system";
import { poe2Rarity } from "@/app/poe2-item-view";
import type { Poe2ParsedItem } from "@/generated/Poe2ParsedItem";
import {
  DAMAGE_PROPS,
  DEFENCE_PROPS,
  compareStats,
  entryName,
  formatDiff,
  formatProp,
  formatValues,
  presentProps,
  propertyGain,
  statLines,
  statVerdict,
  type Poe2PoolEntry,
  type PropertyDef,
  type StatVerdict,
} from "./model";
import { usePoe2Pool } from "./store";

const TONE = { good: "text-status-success-fg", bad: "text-status-danger-fg", neutral: "text-text-secondary" };

const VERDICT_TONE: Record<StatVerdict, string> = {
  better: TONE.good,
  new: TONE.good,
  worse: TONE.bad,
  lost: TONE.bad,
  same: TONE.neutral,
  changed: TONE.neutral,
};

function Section({ title, span }: { title: string; span: number }) {
  return (
    <tr>
      <th colSpan={span} className="pt-4 pb-1.5 text-left text-caption font-semibold tracking-wide text-text-secondary uppercase">
        {title}
      </th>
    </tr>
  );
}

/** Ячейка предмета пула: его значение и прирост пойманного к нему. */
function Cell({ value, delta, tone }: { value: ReactNode; delta?: ReactNode; tone?: string }) {
  return (
    <td className="border-l border-border-subtle px-3 py-1 text-right align-top whitespace-nowrap">
      <span className="font-mono text-text-secondary">{value}</span>
      {delta && <span className={cx("ml-2 font-mono", tone)}>{delta}</span>}
    </td>
  );
}

function PropertyRows({ defs, mine, pool }: { defs: PropertyDef[]; mine: Poe2ParsedItem; pool: Poe2PoolEntry[] }) {
  return defs.map((def) => {
    const a = def.get(mine);
    return (
      <tr key={def.key} className="hover:bg-bg-hover">
        <th className={cx("py-1 pr-4 text-left font-normal text-text-secondary", def.strong && "font-semibold text-text-primary", def.sub && "pl-4")}>{def.label}</th>
        <td className={cx("px-3 py-1 text-right font-mono text-text-primary", def.strong && "font-semibold")}>{formatProp(def, a)}</td>
        {pool.map((e) => {
          const b = def.get(e.item);
          const gain = propertyGain(def, a, b);
          return <Cell key={e.id} value={formatProp(def, b)} delta={gain?.text} tone={gain?.good === null || !gain ? TONE.neutral : gain.good ? TONE.good : TONE.bad} />;
        })}
      </tr>
    );
  });
}

const VERDICT_TEXT: Partial<Record<StatVerdict, string>> = { new: "новый", lost: "нет", same: "=" };

/**
 * Сравнение пойманного предмета с предметами пула того же класса: урон (у оружия), защита и дух,
 * моды по статам. Прирост — пойманного к предмету пула: зелёным — лучше, красным — хуже.
 */
export function Poe2CompareDialog({ item, name, pool, onClose }: { item: Poe2ParsedItem; name: string; pool: Poe2PoolEntry[]; onClose: () => void }) {
  const remove = usePoe2Pool((s) => s.remove);
  const items = [item, ...pool.map((e) => e.item)];
  const damage = presentProps(DAMAGE_PROPS, items);
  const defence = presentProps(DEFENCE_PROPS, items);
  const stats = compareStats(statLines(item), pool.map((e) => statLines(e.item)));
  const span = pool.length + 2;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Сравнение с пулом"
      description={`${name} против ${pool.length} ${pool.length === 1 ? "предмета" : "предметов"} пула того же класса. Прирост — этого предмета к предмету из пула.`}
      className="max-h-[92vh] w-auto min-w-160"
      footer={<Button onClick={onClose}>Закрыть</Button>}
    >
      {pool.length === 0 ? (
        <p className="text-body text-text-secondary">В пуле не осталось предметов этого класса.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-label">
            <thead>
              <tr className="border-b border-border-default">
                <th />
                <th className="px-3 pb-2 text-right align-bottom">
                  <span className={cx("block font-semibold", RARITY_TEXT[poe2Rarity(item.rarity)])}>{name}</span>
                  <span className="block font-normal text-text-secondary">этот</span>
                </th>
                {pool.map((e) => (
                  <th key={e.id} className="border-l border-border-subtle px-3 pb-2 text-right align-bottom">
                    <div className="flex items-start justify-end gap-1">
                      <div className="min-w-0">
                        <span className={cx("block max-w-56 truncate font-semibold", RARITY_TEXT[poe2Rarity(e.item.rarity)])}>{entryName(e)}</span>
                        <span className="block max-w-56 truncate font-normal text-text-secondary">{e.baseName}</span>
                      </div>
                      <IconButton icon={Trash2} label="Убрать из пула" className="-mt-1 -mr-2" onClick={() => remove(e.id)} />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {damage.length > 0 && (
                <>
                  <Section title={items.some((i) => i.weapon?.attacksPerSecond) ? "Урон в секунду" : "Урон"} span={span} />
                  <PropertyRows defs={damage} mine={item} pool={pool} />
                </>
              )}
              {defence.length > 0 && (
                <>
                  <Section title="Защита" span={span} />
                  <PropertyRows defs={defence} mine={item} pool={pool} />
                </>
              )}
              {stats.length > 0 && (
                <>
                  <Section title="Моды" span={span} />
                  {stats.map((row, i) => (
                    <tr key={`${row.template}-${i}`} className="hover:bg-bg-hover">
                      <th className="max-w-96 py-1 pr-4 text-left font-normal text-text-primary">{row.template}</th>
                      <td className="px-3 py-1 text-right font-mono whitespace-nowrap text-text-primary">{row.mine ? formatValues(row.template, row.mine) : "—"}</td>
                      {pool.map((e, column) => {
                        const theirs = row.theirs[column];
                        const verdict = statVerdict(row.mine, theirs);
                        const delta =
                          verdict === "better" || verdict === "worse" ? formatDiff(row.mine!, theirs!) : verdict ? VERDICT_TEXT[verdict] : undefined;
                        return <Cell key={e.id} value={theirs ? formatValues(row.template, theirs) : "—"} delta={delta} tone={verdict ? VERDICT_TONE[verdict] : undefined} />;
                      })}
                    </tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
