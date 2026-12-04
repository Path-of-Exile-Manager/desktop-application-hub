import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Раздел админки. Каждый раздел — свой файл `sections/<Имя>.tsx` с `export const section: AdminSection`;
 * страница собирает их сама (import.meta.glob) и сортирует по `order`.
 */
export type AdminSection = {
  id: string;
  /** Подпись в колонке разделов. */
  label: string;
  icon: LucideIcon;
  /** Место в колонке: меньше — выше. */
  order: number;
  /** Право api-admin, без которого раздел скрыт (`/v1/me` api-admin); не задано — `admin.access`. */
  permission?: string;
  /** Слова для поиска в Ctrl+K. */
  keywords?: string;
  component: ComponentType;
};

const modules = import.meta.glob<{ section?: AdminSection }>("./sections/*.tsx", { eager: true });

export const ADMIN_SECTIONS: AdminSection[] = Object.values(modules)
  .map((m) => m.section)
  .filter((s): s is AdminSection => !!s)
  .sort((a, b) => a.order - b.order);
