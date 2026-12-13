import { useEffect } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { inTauri } from "@/app/window";
import type { Poe2PoolEntry } from "./model";

// Пул предметов PoE2 хранится на этом компьютере. Как отметка «надето» PoE1 (app/weapon.ts): общий
// для главного окна и оверлея — localStorage (у окон он общий) и событие Tauri для живого обновления.

const STORAGE_KEY = "poe-manager.poe2-item-pool";
const EVENT = "poe2-item-pool-changed";

type Poe2PoolState = {
  entries: Poe2PoolEntry[];
  add: (entry: Poe2PoolEntry) => void;
  remove: (id: string) => void;
  rename: (id: string, label: string | null) => void;
  clear: () => void;
};

export const usePoe2Pool = create<Poe2PoolState>()(
  persist(
    (set, get) => {
      const commit = (entries: Poe2PoolEntry[]) => {
        set({ entries });
        if (inTauri) void emit(EVENT, entries);
      };
      return {
        entries: [],
        add: (entry) => commit([...get().entries, entry]),
        remove: (id) => commit(get().entries.filter((e) => e.id !== id)),
        rename: (id, label) => commit(get().entries.map((e) => (e.id === id ? { ...e, label: label?.trim() || null } : e))),
        clear: () => commit([]),
      };
    },
    { name: STORAGE_KEY, version: 1, partialize: (s) => ({ entries: s.entries }) },
  ),
);

/** Изменения пула в другом окне. Ставится один раз в корне каждого окна. */
export function usePoe2PoolSync() {
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) void usePoe2Pool.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    if (inTauri) {
      listen<Poe2PoolEntry[]>(EVENT, (e) => usePoe2Pool.setState({ entries: e.payload })).then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    }
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("storage", onStorage);
    };
  }, []);
}
