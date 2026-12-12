import type { DemoRoute } from "../api";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const me = { id: "u1", displayName: "perezvonish" };
const zana = { id: "u2", displayName: "Zana_Cartographer" };

const items = [
  { actor: me, action: "user.role_change", target: "u3", details: { displayName: "BuildPricer", from: "USER", to: "TRUSTED" }, createdAt: ago(3) },
  { actor: zana, action: "job.restart", target: "loot-filter-sync", details: { lastStatus: "FAILED", lastFinishedAt: ago(40) }, createdAt: ago(18) },
  { actor: me, action: "app_release.update", target: "0.9.1/WINDOWS_X86_64", details: { held: true, mandatory: false }, createdAt: ago(55) },
  { actor: zana, action: "price_tracking.update", target: "Keepers/NINJA", details: { enabled: true, intervalMinutes: 15 }, createdAt: ago(140) },
  { actor: me, action: "user.block", target: "u4", details: { displayName: "chaos_flipper" }, createdAt: ago(300) },
  { actor: zana, action: "hideout.hide", target: "poe1/1842", details: {}, createdAt: ago(610) },
  { actor: me, action: "loot_filter_release.update", target: "poe2/0.6.3", details: { held: true }, createdAt: ago(1500) },
  { actor: me, action: "poe2_price_unmatched.resolve", target: "SCOUT/omen-of-light", details: { name: "Omen of Light", itemId: "base:Metadata/Items/Currency/CurrencyOmenOfLight" }, createdAt: ago(1800) },
  { actor: me, action: "poe2_price_settings.update", target: "poe2.price_settings", details: { minListings: 5, ninjaMaxAgeMinutes: 180, scoutMaxAgeMinutes: 240, watchMaxAgeMinutes: 180 }, createdAt: ago(2400) },
  { actor: zana, action: "price_unmatched.resolve", target: "NINJA/headhunter-leather-belt", details: { name: "Headhunter", itemId: "unique:Headhunter:Metadata/Items/Belts/Belt3" }, createdAt: ago(2900) },
  { actor: null, action: "map_search.set_token", target: "map:reflect-elemental", details: { kind: "MOD", language: "ru", token: "отраж.*стих" }, createdAt: ago(4400) },
  {
    actor: me,
    action: "build_reports.reject",
    target: "device:9b1c42e7-3f0a-4c1d-a6f2-5d8e0b7c9a11",
    details: { game: "poe1", since: ago(7200), until: ago(6000), rejected: 14, recomputed: 6 },
    createdAt: ago(5800),
  },
  { actor: zana, action: "price_settings.update", target: "price_settings", details: { minListings: 5, ninjaMaxAgeMinutes: 120, watchMaxAgeMinutes: 120, tftMaxAgeMinutes: 4320 }, createdAt: ago(8800) },
  { actor: me, action: "experimental.something", target: "anything", details: { note: "неизвестное действие показывается как есть" }, createdAt: ago(12000) },
].map((entry, i) => ({ id: 500 - i, ...entry }));

export const routes: DemoRoute[] = [
  {
    method: "GET",
    path: /^\/v1\/admin-actions$/,
    reply: (_, { query = {} }) => {
      const offset = Number(query.offset ?? 0);
      return { items: items.slice(offset, offset + Number(query.limit ?? 50)), total: items.length };
    },
  },
];
