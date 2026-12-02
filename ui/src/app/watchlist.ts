import { useEffect } from "react";
import { create } from "zustand";
import type { Game } from "@/generated/Game";
import { deleteRecord, listRecords, putRecord, useSync, type SyncCollection } from "./sync";
import { inTauri } from "./window";

// Watchlist (Ф9): предметы, за ценой которых следит пользователь. Записи живут в user.db
// (коллекция `watchlist`) и с аккаунтом уезжают на сервер движком синхронизации.
// Цена — из прайса текущей лиги по (itemId, variantKey).

export type WatchEntry = {
  id: string;
  itemId: string;
  /** Канонический ключ варианта; `''` — обычный предмет. */
  variantKey: string;
  /** `null` — текущая лига приложения. */
  leagueId: string | null;
  note: string | null;
  addedAt: string;
};

export const NOTE_MAX = 500;

/** Watchlist PoE1. */
export const useWatchlist = create<{ entries: WatchEntry[] | null }>(() => ({ entries: null }));

/** Watchlist PoE2 — коллекция `poe2Watchlist`, предметы справочника PoE2. */
export const usePoe2Watchlist = create<{ entries: WatchEntry[] | null }>(() => ({ entries: null }));

export const watchlistStoreOf = (game: Game) => (game === "poe2" ? usePoe2Watchlist : useWatchlist);

const collectionOf = (game: Game): SyncCollection => (game === "poe2" ? "poe2Watchlist" : "watchlist");

/** Записи списка игры. */
export function useGameWatchlist(game: Game): WatchEntry[] | null {
  const poe1 = useWatchlist((w) => w.entries);
  const poe2 = usePoe2Watchlist((w) => w.entries);
  return game === "poe2" ? poe2 : poe1;
}

export function reloadWatchlist(game: Game = "poe1") {
  if (!inTauri) return Promise.resolve();
  return listRecords<WatchEntry>(collectionOf(game)).then((entries) =>
    watchlistStoreOf(game).setState({ entries: entries.sort((a, b) => b.addedAt.localeCompare(a.addedAt)) }),
  );
}

/** Списки обеих игр в сторе — по состоянию синхронизации (записи приходят и с других устройств). Один раз в корне. */
export function useWatchlistSync() {
  const count = useSync((s) => s.status?.counts.watchlist);
  const poe2Count = useSync((s) => s.status?.counts.poe2Watchlist);
  const revision = useSync((s) => s.status?.revision);
  const pending = useSync((s) => s.status?.pending);
  useEffect(() => {
    void reloadWatchlist("poe1");
  }, [count, revision, pending]);
  useEffect(() => {
    void reloadWatchlist("poe2");
  }, [poe2Count, revision, pending]);
}

export function findWatch(entries: WatchEntry[] | null, itemId: string, variantKey: string): WatchEntry | undefined {
  return entries?.find((e) => e.itemId === itemId && e.variantKey === variantKey && e.leagueId === null);
}

/** Добавить; тот же предмет и вариант второй раз не добавляется. */
export async function addToWatchlist(itemId: string, variantKey: string, game: Game = "poe1"): Promise<void> {
  if (findWatch(watchlistStoreOf(game).getState().entries, itemId, variantKey)) return;
  await putRecord(collectionOf(game), { itemId, variantKey, leagueId: null, note: null, addedAt: new Date().toISOString() });
  await reloadWatchlist(game);
}

export async function removeFromWatchlist(id: string, game: Game = "poe1"): Promise<void> {
  await deleteRecord(collectionOf(game), id);
  await reloadWatchlist(game);
}

export async function setWatchNote(entry: WatchEntry, note: string, game: Game = "poe1"): Promise<void> {
  const text = note.trim().slice(0, NOTE_MAX) || null;
  if (text === entry.note) return;
  await putRecord(collectionOf(game), { ...entry, note: text });
  await reloadWatchlist(game);
}

const BLIGHT: Record<string, string> = { BLIGHTED: "заражённая", RAVAGED: "разорённая" };

/** Ключ варианта словами: `corrupted=1;level=21;quality=20` → «ур. 21 · кач. 20 · осквернён». */
export function variantLabel(key: string): string {
  if (!key) return "обычный";
  const parts: string[] = [];
  for (const pair of key.split(";")) {
    const [name, value = ""] = pair.split("=");
    switch (name) {
      case "level":
        parts.push(`ур. ${value}`);
        break;
      case "quality":
        parts.push(`кач. ${value}`);
        break;
      case "corrupted":
        if (value === "1") parts.push("осквернён");
        break;
      case "links":
        parts.push(`${value} связей`);
        break;
      case "ilvl":
        parts.push(`ilvl ${value}`);
        break;
      case "influence":
        parts.push(value.charAt(0) + value.slice(1).toLowerCase());
        break;
      case "passives":
        parts.push(`${value} пассивов`);
        break;
      case "tier":
        parts.push(`тир ${value}`);
        break;
      case "relic":
        parts.push("relic");
        break;
      case "blight":
        parts.push(BLIGHT[value] ?? value);
        break;
      default:
        parts.push(value);
    }
  }
  return parts.join(" · ");
}
