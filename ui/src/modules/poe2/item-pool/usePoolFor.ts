import { useMemo } from "react";
import type { Poe2Appraisal } from "@/generated/Poe2Appraisal";
import { poe2AppraisalToItem } from "@/app/poe2-item-view";
import { classKeyOf, isPoolable, itemSignature, poolEntryFrom } from "./model";
import { usePoe2Pool } from "./store";

/** Пойманный предмет и пул: можно ли положить, лежит ли уже, с чем сравнивать (тот же класс). */
export function usePoolFor(appraisal: Poe2Appraisal) {
  const entries = usePoe2Pool((s) => s.entries);
  const add = usePoe2Pool((s) => s.add);
  const remove = usePoe2Pool((s) => s.remove);
  const poolable = isPoolable(appraisal);
  const classKey = classKeyOf(appraisal);
  const signature = useMemo(() => itemSignature(appraisal.item), [appraisal]);
  const saved = entries.find((e) => e.signature === signature && e.classKey === classKey) ?? null;
  // Сам с собой не сравнивается.
  const sameClass = useMemo(() => entries.filter((e) => e.classKey === classKey && e.signature !== signature), [entries, classKey, signature]);
  return {
    poolable,
    saved,
    sameClass,
    classLabel: appraisal.item.itemClass ?? classKey,
    addToPool: () => {
      if (!saved) add(poolEntryFrom(appraisal, poe2AppraisalToItem(appraisal).baseType));
    },
    removeFromPool: () => saved && remove(saved.id),
  };
}
