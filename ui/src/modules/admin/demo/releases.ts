import type { DemoRoute } from "../api";

// Демо «Релизов»: флаги хранятся в памяти — переключатели видны сразу.

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const DAY = 24 * 60;
const REPO = "https://github.com/Path-of-Exile-Manager/desktop-application-hub/releases";

const NOTES: Record<string, string> = {
  "0.9.1": "## Что нового\n\n- Приложение теперь называется **PoE | Manager**.\n- Админка прямо в приложении: пользователи, релизы, журнал действий.\n\n## Исправления\n\n- Оверлей цены больше не прячется за окном игры.",
  "0.9.0": "## Что нового\n\n- Тайник: снимки вкладок и поиск по ним.\n- PoE 2: путевые камни в RegEx карт.\n\n## Мелочи\n\n- Быстрее открывается палитра Ctrl+K.",
  "0.8.4": "## Исправления\n\n- Цена билда не пропадает после смены лиги.",
};

const app = ["0.9.1", "0.9.0", "0.8.4", "0.8.3", "0.8.2", "0.8.1", "0.8.0", "0.7.2", "0.7.1", "0.7.0", "0.6.5", "0.6.4"].map((version, i) => ({
  id: `0193a7c2-5b1e-4f7a-9a43-${String(i).padStart(12, "0")}`,
  version,
  platform: "WINDOWS_X86_64",
  url: `${REPO}/download/v${version}/poe-manager_${version}_x64-setup.nsis.zip`,
  releaseUrl: `${REPO}/tag/v${version}`,
  notes: NOTES[version] ?? "",
  publishedAt: ago(90 + i * 4 * DAY),
  held: version === "0.8.3",
  mandatory: version === "0.8.0",
}));

const filters: Record<string, { id: number; version: string; name: string; publishedAt: string; styles: number; files: number; held: boolean }[]> = {
  poe1: ["8.21.2", "8.21.1", "8.21.0", "8.20.4", "8.20.3"].map((version, i) => ({
    id: 180_000_000 + 1000 - i,
    version,
    name: i === 2 ? `${version} — Keepers of the Flame` : version,
    publishedAt: ago(300 + i * 6 * DAY),
    styles: 9,
    files: 9 * 7 + (i === 2 ? 4 : 0),
    held: i === 0,
  })),
  poe2: ["0.6.3", "0.6.2", "0.6.1"].map((version, i) => ({
    id: 181_000_000 + 1000 - i,
    version,
    name: version,
    publishedAt: ago(800 + i * 9 * DAY),
    styles: 6,
    files: 6 * 6,
    held: false,
  })),
};

export const routes: DemoRoute[] = [
  { method: "GET", path: /^\/v1\/app-releases$/, reply: () => app },
  {
    method: "PATCH",
    path: /^\/v1\/app-releases\/([^/]+)$/,
    reply: ([, id], { body }) => {
      const release = app.find((r) => r.id === decodeURIComponent(id));
      if (release) Object.assign(release, body);
      return release ?? null;
    },
  },
  { method: "GET", path: /^\/v1\/loot-filter\/(poe1|poe2)$/, reply: ([, game]) => ({ releases: filters[game] }) },
  {
    method: "PUT",
    path: /^\/v1\/loot-filter\/(poe1|poe2)\/(\d+)\/held$/,
    reply: ([, game, id], { body }) => {
      const release = filters[game].find((r) => r.id === Number(id));
      if (release) release.held = (body as { held: boolean }).held;
      return null;
    },
  },
];
