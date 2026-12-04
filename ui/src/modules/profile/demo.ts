import { useAccount } from "@/app/account";
import { useSync } from "@/app/sync";
import { useProfileData } from "./profile";

// Только для разработки: «Профиль» без ядра (`?demo=profile`, `profile-guest`, `profile-signin`);
// `&role=ADMIN|TRUSTED|USER` — другая роль вошедшего (по умолчанию OWNER).

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export function installProfileDemo(kind: "signedIn" | "guest" | "signingIn") {
  const user = { id: "u1", displayName: "Shoki", avatarUrl: null };
  useAccount.setState({
    status: {
      state: kind === "guest" ? "signedOut" : kind,
      user: kind === "signedIn" ? user : null,
      signInUrl: kind === "signingIn" ? "https://poe-manager.perezvonish.com/v1/auth/logins/demo/redirect" : null,
      loginExpiresAt: null,
      offline: false,
      message: null,
    },
  });
  useSync.setState({
    status: {
      state: kind === "signedIn" ? "idle" : "signedOut",
      counts: { bookmarks: 42, history: 318, pins: 7, watchlist: 5, pobBuilds: 3, poe2Bookmarks: 4, poe2History: 26, poe2Pins: 1, poe2Watchlist: 2, poe2PobBuilds: 1, mapRegexPresets: 6, poe2MapRegexPresets: 2, bossKills: 57, poe2PlannerBuilds: 3 },
      pending: 0,
      rejected: [],
      revision: 120,
      lastSyncedAt: Date.now() - 4 * 60_000,
      accountRecords: null,
      error: null,
    },
  });
  useProfileData.setState({
    demo: true,
    profile: kind === "signedIn" ? { ...user, createdAt: "2026-11-12T10:00:00.000Z", role: new URLSearchParams(location.search).get("role") ?? "OWNER", permissions: ["builds.track"] } : null,
    devices:
      kind === "signedIn"
        ? [
            { id: "d1", kind: "DESKTOP", name: "PoE | Manager · SHOKI-PC", lastSeenAt: ago(1), signedInUntil: ago(-3 * 24 * 60), current: true },
            { id: "d2", kind: "EXTENSION", name: "Chrome · pathofexile.com", lastSeenAt: ago(90), signedInUntil: ago(-2 * 24 * 60), current: false },
          ]
        : null,
    contribution:
      kind === "signedIn"
        ? { scope: "USER", total: 1240, week: 86, level: 6, levelFrom: 1000, nextLevelAt: 2000, percentile: 11.4, rankedAt: ago(300) }
        : { scope: "DEVICE", total: 37, week: 12, level: 1, levelFrom: 0, nextLevelAt: 50, percentile: null, rankedAt: null },
    error: null,
    contributionError: null,
  });
}
