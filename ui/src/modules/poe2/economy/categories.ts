import type { CategoryDef } from "@/modules/economy/economy";

/**
 * Разделы «Экономики» PoE2 (id — как у ядра, src-tauri/src/poe2/economy.rs), в порядке столбца;
 * показываются только те, где есть цены.
 */
export const POE2_CATEGORY_GROUPS: { label: string; items: CategoryDef[] }[] = [
  {
    label: "Общее",
    items: [
      { id: "currency", label: "Валюта" },
      { id: "fragments", label: "Фрагменты" },
      { id: "essences", label: "Эссенции" },
      { id: "omens", label: "Омены" },
      { id: "runes", label: "Руны" },
      { id: "soul-cores", label: "Ядра душ" },
      { id: "idols", label: "Идолы" },
      { id: "catalysts", label: "Катализаторы" },
      { id: "emotions", label: "Эмоции" },
      { id: "verisium", label: "Верисий" },
      { id: "waystones", label: "Путевые камни" },
      { id: "tablets", label: "Таблички" },
    ],
  },
  {
    label: "Снаряжение и камни",
    items: [
      { id: "unique-weapons", label: "Уникальное оружие" },
      { id: "unique-armours", label: "Уникальная броня" },
      { id: "unique-accessories", label: "Уникальная бижутерия" },
      { id: "unique-flasks", label: "Уникальные флаконы" },
      { id: "unique-charms", label: "Уникальные талисманы" },
      { id: "unique-jewels", label: "Уникальные самоцветы" },
      { id: "unique-tablets", label: "Уникальные таблички" },
      { id: "unique-relics", label: "Реликвии" },
      { id: "uncut-gems", label: "Неогранённые камни" },
      { id: "gems", label: "Камни" },
      { id: "base-types", label: "Базы" },
      { id: "other", label: "Прочее" },
    ],
  },
];
