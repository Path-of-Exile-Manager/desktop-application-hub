import type { DemoRoute } from "../api";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const routes: DemoRoute[] = [
  {
    method: "GET",
    path: /^\/v1\/overview$/,
    reply: () => ({
      users: { total: 1284, newLast7Days: 96, blocked: 3 },
      pool: { searchesToday: 4120, searchesLast7Days: 28_940, contributorsLast7Days: 212 },
      jobs: { total: 24, failed: 1, running: 2 },
      priceUnmatched: { open: 37 },
      appRelease: { latestVersion: "0.9.1", publishedAt: ago(90), held: false, mandatory: false },
      hideouts: { sharedPoe1: 148, sharedPoe2: 41, hiddenPoe1: 2, hiddenPoe2: 0 },
    }),
  },
  {
    method: "GET",
    path: /^\/v1\/jobs$/,
    reply: () => [
      { name: "app-releases-sync", lastStartedAt: ago(4), lastFinishedAt: ago(4), lastStatus: "SUCCEEDED", lastError: null },
      { name: "prices-import", lastStartedAt: ago(1), lastFinishedAt: null, lastStatus: "RUNNING", lastError: null },
      { name: "loot-filter-sync", lastStartedAt: ago(35), lastFinishedAt: ago(34), lastStatus: "FAILED", lastError: "PoE 2: GitHub API 403 rate limit exceeded" },
      { name: "pool-contribution-ranks", lastStartedAt: ago(600), lastFinishedAt: ago(600), lastStatus: "SUCCEEDED", lastError: null },
      { name: "dataset-build", lastStartedAt: ago(1400), lastFinishedAt: ago(1396), lastStatus: "SUCCEEDED", lastError: null },
    ],
  },
  { method: "POST", path: /^\/v1\/jobs\/[^/]+\/restart$/, reply: () => null },
];
