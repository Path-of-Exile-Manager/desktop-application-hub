import type { DemoRoute } from "../api";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const POE1 = () => ({
  trackedBuilds: 342,
  subscriptions: 517,
  keys: { total: 2864, due: 118, overdue: 23, leased: 41, unconfirmed: 6, noMarket: 97 },
  serverSearchesLastHour: 8,
  reporters: [
    { userId: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", deviceId: null, displayName: "perezvonish", searches24h: 1284, failed24h: 3, rateLimited24h: 0, lastReportAt: ago(1) },
    { userId: "a2b3c4d5-e6f7-4a8b-9c0d-1e2f3a4b5c6d", deviceId: null, displayName: "Exile_Trader", searches24h: 906, failed24h: 0, rateLimited24h: 2, lastReportAt: ago(4) },
    { userId: null, deviceId: "0b6f2a9e-5c1d-4f7a-9e2b-3c4d5e6f7a8b", displayName: null, searches24h: 611, failed24h: 41, rateLimited24h: 17, lastReportAt: ago(12) },
    { userId: "c4d5e6f7-a8b9-4c0d-8e1f-2a3b4c5d6e7f", deviceId: null, displayName: "Karui_Mapper", searches24h: 389, failed24h: 1, rateLimited24h: 0, lastReportAt: ago(38) },
    { userId: null, deviceId: null, displayName: null, searches24h: 182, failed24h: 0, rateLimited24h: 0, lastReportAt: ago(6) },
    { userId: "d5e6f7a8-b9c0-4d1e-9f2a-3b4c5d6e7f80", deviceId: null, displayName: "Mirror_Me", searches24h: 77, failed24h: 0, rateLimited24h: 0, lastReportAt: ago(260) },
    { userId: null, deviceId: "7e8f9a0b-1c2d-4e3f-8a4b-5c6d7e8f9a0b", displayName: null, searches24h: 12, failed24h: 2, rateLimited24h: 0, lastReportAt: ago(900) },
  ],
  jumps: [
    { keyId: 18342, league: "Mercenaries", priceChaos: 140, pendingChaos: 1250, pendingAt: ago(9), pendingBy: "device 3c4d5e6f" },
    { keyId: 17009, league: "Mercenaries", priceChaos: 2.5, pendingChaos: 31, pendingAt: ago(27), pendingBy: "Exile_Trader" },
    { keyId: 16420, league: "Standard", priceChaos: 920, pendingChaos: 120, pendingAt: ago(75), pendingBy: "server" },
    { keyId: 15877, league: "Mercenaries", priceChaos: 48, pendingChaos: 400, pendingAt: ago(190), pendingBy: "perezvonish" },
  ],
});

const POE2 = () => ({
  trackedBuilds: 58,
  subscriptions: 71,
  keys: { total: 412, due: 19, overdue: 0, leased: 7, unconfirmed: 1, noMarket: 22 },
  serverSearchesLastHour: null,
  reporters: [
    { userId: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", deviceId: null, displayName: "perezvonish", searches24h: 233, failed24h: 0, rateLimited24h: 0, lastReportAt: ago(3) },
    { userId: null, deviceId: "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d", displayName: null, searches24h: 94, failed24h: 5, rateLimited24h: 1, lastReportAt: ago(41) },
  ],
  jumps: [{ keyId: 3021, league: "Dawn of the Hunt", priceChaos: 12, pendingChaos: 95, pendingAt: ago(15), pendingBy: "device 1e2f3a4b" }],
});

export const routes: DemoRoute[] = [
  { method: "GET", path: /^\/v1\/build-market$/, reply: POE1 },
  { method: "GET", path: /^\/v1\/poe2\/build-market$/, reply: POE2 },
  { method: "POST", path: /^\/v1(\/poe2)?\/build-market\/reports\/reject$/, reply: () => ({ reports: 214, keys: 37 }) },
];
