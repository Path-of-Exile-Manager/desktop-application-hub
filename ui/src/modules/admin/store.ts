import { create } from "zustand";
import { persist } from "zustand/middleware";

// Настройки админки: адрес api-admin (поднимает сам админ, обычно локально) и открытый раздел.

/** `localhost`, а не 127.0.0.1: api-admin с `HOST=localhost` слушает только IPv6 (::1). */
export const DEFAULT_ADMIN_URL = "http://localhost:3001";

export const useAdminSettings = create<{
  url: string;
  section: string;
  setUrl: (url: string) => void;
  setSection: (section: string) => void;
}>()(
  persist(
    (set) => ({
      url: DEFAULT_ADMIN_URL,
      section: "overview",
      setUrl: (url) => set({ url: url.trim().replace(/\/+$/, "") || DEFAULT_ADMIN_URL }),
      setSection: (section) => set({ section }),
    }),
    { name: "poe-manager.admin", partialize: ({ url, section }) => ({ url, section }) },
  ),
);

/** Адрес годится для ядра: только свой компьютер по http или любой https. */
export function isAllowedAdminUrl(url: string): boolean {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/.*)?$/i.test(url.trim()) || /^https:\/\/\S+$/i.test(url.trim());
}

/** Есть ли у вошедшего право на админку (по `/v1/me` api-hub) — чтобы показать модуль в навигации. */
export const useAdminAccess = create<{ allowed: boolean; permissions: string[] }>(() => ({ allowed: false, permissions: [] }));
