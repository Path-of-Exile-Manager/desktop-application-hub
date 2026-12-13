import { useState } from "react";
import { GitCompareArrows, PackagePlus, X } from "lucide-react";
import { Button, Card, CardHeader, CardSection, IconButton, StatusBadge } from "@/design-system";
import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import { poe2AppraisalToItem } from "@/app/poe2-item-view";
import { Poe2CompareDialog } from "./CompareDialog";
import { usePoolFor } from "./usePoolFor";

const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "предмет" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "предмета" : "предметов");

/**
 * Карточка «Пул» Price check PoE2: положить пойманный предмет в пул и сравнить его с предметами
 * пула того же класса. Не надеваемым предметам (валюта, камни…) не показывается.
 */
export function Poe2PoolCard({ appraisal, className }: { appraisal: Poe2Appraisal; className?: string }) {
  const { poolable, saved, sameClass, classLabel, addToPool, removeFromPool } = usePoolFor(appraisal);
  const [comparing, setComparing] = useState(false);
  if (!poolable) return null;
  const view = poe2AppraisalToItem(appraisal);
  const name = view.name ?? view.baseType;

  return (
    <Card className={className}>
      <CardHeader
        title="Пул предметов"
        aside={
          saved ? (
            <>
              <StatusBadge status="success">в пуле</StatusBadge>
              <IconButton icon={X} label="Убрать из пула" className="size-7" onClick={removeFromPool} />
            </>
          ) : (
            <Button variant="ghost" icon={PackagePlus} className="h-7 text-label" onClick={addToPool}>
              В пул
            </Button>
          )
        }
      />
      <CardSection className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-label text-text-secondary">
          {sameClass.length
            ? `В пуле ${sameClass.length} ${plural(sameClass.length)} класса «${classLabel}».`
            : saved
              ? `Другие предметы класса «${classLabel}» будут сравниваться с этим.`
              : `В пуле нет предметов класса «${classLabel}». Положите сюда то, что надето, — потом сравнивайте с ним находки.`}
        </p>
        <Button variant="primary" icon={GitCompareArrows} disabled={!sameClass.length} onClick={() => setComparing(true)}>
          Сравнить
        </Button>
      </CardSection>
      {comparing && <Poe2CompareDialog item={appraisal.item} name={name} pool={sameClass} onClose={() => setComparing(false)} />}
    </Card>
  );
}
