import { useAccount } from "@/app/account";
import { setDemoRoutes, type DemoRoute } from "./api";
import { useAdminAccess, useAdminSettings } from "./store";

// Только для разработки: `?demo=admin[&section=jobs]` — админка в браузере без ядра. Ответы api-admin —
// из `demo/*.ts` (каждый файл экспортирует `routes`), общие — здесь.

const PERMISSIONS = [
  "admin.access",
  "prices.manage",
  "map_search.manage",
  "app_releases.manage",
  "users.view",
  "users.block",
  "roles.manage",
  "builds.manage",
  "hideouts.manage",
  "jobs.manage",
];

const BASE: DemoRoute[] = [
  { method: "GET", path: /^\/v1\/health$/, reply: () => ({ status: "ok" }) },
  { method: "GET", path: /^\/v1\/me$/, reply: () => ({ id: "u1", role: "OWNER", permissions: PERMISSIONS }) },
];

const files = import.meta.glob<{ routes?: DemoRoute[] }>("./demo/*.ts", { eager: true });

export function installAdminDemo(section: string | null) {
  setDemoRoutes([...BASE, ...Object.values(files).flatMap((f) => f.routes ?? [])]);
  useAdminAccess.setState({ allowed: true, permissions: PERMISSIONS });
  useAccount.setState({
    status: { state: "signedIn", user: { id: "u1", displayName: "perezvonish", avatarUrl: null }, signInUrl: null, loginExpiresAt: null, offline: false, message: null },
  });
  if (section) useAdminSettings.setState({ section });
}
