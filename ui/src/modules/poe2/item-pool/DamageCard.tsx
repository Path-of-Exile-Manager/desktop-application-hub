import { Card, CardHeader, CardSection, cx } from "@/design-system";
import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import { poe2Damage, type Poe2Damage } from "./model";

const ROWS: { key: keyof Poe2Damage; label: string; sub?: boolean }[] = [
  { key: "total", label: "Всего" },
  { key: "physical", label: "Физический" },
  { key: "elemental", label: "Стихийный" },
  { key: "fire", label: "огонь", sub: true },
  { key: "cold", label: "холод", sub: true },
  { key: "lightning", label: "молния", sub: true },
  { key: "chaos", label: "Хаос" },
];

/** Карточка «Урон» Price check PoE2: DPS оружия по видам урона (качество и местные моды учтены игрой). */
export function Poe2DamageCard({ appraisal, className }: { appraisal: Poe2Appraisal; className?: string }) {
  const damage = poe2Damage(appraisal.item.weapon);
  if (!damage) return null;
  const rows = ROWS.filter((r) => r.key === "total" || (damage[r.key] as number) > 0);
  return (
    <Card className={className}>
      <CardHeader title="Урон" aside={damage.perSecond ? "в секунду" : "средний удар"} />
      <CardSection>
        <dl className="grid grid-cols-[1fr_max-content] gap-x-4 gap-y-1.5 text-label">
          {rows.map((r) => (
            <div key={r.key} className="contents">
              <dt className={cx("text-text-secondary", r.key === "total" && "font-semibold text-text-primary", r.sub && "pl-4")}>{r.key === "total" && damage.perSecond ? "Всего DPS" : r.label}</dt>
              <dd className={cx("text-right font-mono", r.sub ? "text-text-secondary" : "text-text-primary", r.key === "total" && "font-semibold")}>{(damage[r.key] as number).toFixed(1)}</dd>
            </div>
          ))}
        </dl>
      </CardSection>
      <CardSection className="flex flex-wrap gap-x-4 gap-y-1 text-label text-text-secondary">
        {damage.attacksPerSecond !== null && (
          <span>
            Атак в секунду <span className="font-mono text-text-primary">{damage.attacksPerSecond.toFixed(2)}</span>
          </span>
        )}
        {damage.critChance !== null && (
          <span>
            Крит <span className="font-mono text-text-primary">{damage.critChance.toFixed(2)}%</span>
          </span>
        )}
        {damage.reloadTime !== null && (
          <span>
            Перезарядка <span className="font-mono text-text-primary">{damage.reloadTime.toFixed(2)} с</span>
          </span>
        )}
      </CardSection>
    </Card>
  );
}

/** Строка урона в оверлее: DPS и его состав. */
export function Poe2DamageLine({ appraisal }: { appraisal: Poe2Appraisal }) {
  const d = poe2Damage(appraisal.item.weapon);
  if (!d) return null;
  const parts = [
    d.physical > 0 && `физ ${d.physical.toFixed(1)}`,
    d.elemental > 0 && `стих ${d.elemental.toFixed(1)}`,
    d.chaos > 0 && `хаос ${d.chaos.toFixed(1)}`,
    d.attacksPerSecond !== null && `${d.attacksPerSecond.toFixed(2)} атак/с`,
    d.critChance !== null && `крит ${d.critChance.toFixed(2)}%`,
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-body">
        {d.perSecond ? "DPS" : "Средний удар"} <span className="font-mono font-semibold text-text-primary">{d.total.toFixed(1)}</span>
      </span>
      <span className="text-label text-text-secondary">{parts.join(" · ")}</span>
    </div>
  );
}
