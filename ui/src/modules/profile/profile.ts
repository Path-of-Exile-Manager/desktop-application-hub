import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { loadDevices, loadProfile, type AccountDevice, type AccountProfile, type AccountStatus } from "@/app/account";
import type { SyncStatus } from "@/app/sync";
import { inTauri } from "@/app/window";
import type { PoolContribution } from "@/generated/PoolContribution";

// Страница «Профиль» (shared/docs/profile.md): профиль, устройства и вклад в пул — с сервера через ядро.

export type { PoolContribution };

type ProfileData = {
  profile: AccountProfile | null;
  devices: AccountDevice[] | null;
  contribution: PoolContribution | null;
  /** Профиль не получен — словами. */
  error: string | null;
  /** Вклад не получен — словами. */
  contributionError: string | null;
  /** Только `?demo=profile…`: без ядра. */
  demo?: boolean;
};

export const useProfileData = create<ProfileData>(() => ({ profile: null, devices: null, contribution: null, error: null, contributionError: null }));

const set = (patch: Partial<ProfileData>) => useProfileData.setState(patch);

/** Перечитать вклад, а вошедшему — ещё профиль и устройства. */
export function reloadProfile(signedIn: boolean) {
  if (!inTauri || useProfileData.getState().demo) return;
  invoke<PoolContribution>("account_contribution").then(
    (contribution) => set({ contribution, contributionError: null }),
    (e) => set({ contributionError: String(e) }),
  );
  if (!signedIn) {
    set({ profile: null, devices: null, error: null });
    return;
  }
  loadProfile().then(
    (profile) => set({ profile, error: null }),
    (e) => set({ error: String(e) }),
  );
  loadDevices().then(
    (devices) => set({ devices }),
    () => set({ devices: null }),
  );
}

export type SyncTone = "success" | "warning" | "busy";

/** Строка синхронизации под ником и цвет точки на аватаре. */
export function syncSummary(account: AccountStatus | null, sync: SyncStatus | null): { tone: SyncTone; text: string } {
  if (account?.offline) return { tone: "warning", text: "нет связи с сервером" };
  if (!sync) return { tone: "success", text: "вход выполнен" };
  switch (sync.state) {
    case "syncing":
      return { tone: "busy", text: "синхронизация…" };
    case "offline":
      return { tone: "warning", text: "нет связи — синхронизируем позже" };
    case "error":
      return { tone: "warning", text: "ошибка синхронизации" };
    case "needsChoice":
      return { tone: "warning", text: "нужен выбор: объединить данные" };
    case "signedOut":
      return { tone: "success", text: "вход выполнен" };
    case "idle":
      if (sync.pending > 0) return { tone: "warning", text: `ждут отправки: ${sync.pending}` };
      return { tone: "success", text: sync.lastSyncedAt ? `синхронизировано · ${time(sync.lastSyncedAt)}` : "синхронизировано" };
  }
}

export const time = (ms: number) => new Date(ms).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const day = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });

export const count = (n: number) => n.toLocaleString("ru-RU");

/** 1 поиск, 2 поиска, 5 поисков. */
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
