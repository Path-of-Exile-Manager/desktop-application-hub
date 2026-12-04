import type { DemoRoute } from "../api";

// Демо «Пользователей»: список в памяти — блокировка и смена роли видны сразу. u1 — «вы» (см. demo.ts).

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const DAY = 24 * 60;

type DemoUser = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  role: string;
  status: "ACTIVE" | "BLOCKED";
  discordId: string | null;
  activeDevices: number;
  lastSeenAt: string | null;
  createdAt: string;
};

const NAMES = ["Exiledrake", "ruthless_andrey", "Kirac_fan", "mapdevice", "tujen_haggler", "Gwennen42", "HeistMaster", "lab_runner", "sanctum_soul", "delve_depth", "AlvaMain", "Niko_RU"];

const users: DemoUser[] = [
  { id: "u1", displayName: "perezvonish", avatarUrl: null, role: "OWNER", status: "ACTIVE", discordId: "242656297026191360", activeDevices: 3, lastSeenAt: ago(1), createdAt: ago(180 * DAY) },
  { id: "u2", displayName: "Zana_Cartographer", avatarUrl: null, role: "ADMIN", status: "ACTIVE", discordId: "318402770925813761", activeDevices: 2, lastSeenAt: ago(42), createdAt: ago(150 * DAY) },
  { id: "u3", displayName: "BuildPricer", avatarUrl: null, role: "TRUSTED", status: "ACTIVE", discordId: "401129334817685505", activeDevices: 1, lastSeenAt: ago(5 * 60), createdAt: ago(90 * DAY) },
  { id: "u4", displayName: "chaos_flipper", avatarUrl: null, role: "USER", status: "BLOCKED", discordId: "512877302917095424", activeDevices: 0, lastSeenAt: ago(12 * DAY), createdAt: ago(40 * DAY) },
  ...NAMES.map((name, i) => ({
    id: `u${i + 5}`,
    displayName: name,
    avatarUrl: null,
    role: i === 3 ? "TRUSTED" : "USER",
    status: "ACTIVE" as const,
    discordId: `${4 + (i % 5)}${String((i + 3) * 7_919_113 * 104_729).padStart(17, "1")}`,
    activeDevices: i % 3,
    lastSeenAt: i === 7 ? null : ago((i + 1) * 97),
    createdAt: ago((30 - i * 2) * DAY),
  })),
];

const find = (id: string) => users.find((u) => u.id === decodeURIComponent(id));

export const routes: DemoRoute[] = [
  {
    method: "GET",
    path: /^\/v1\/users$/,
    reply: (_, { query = {} }) => {
      const search = String(query.search ?? "").toLowerCase();
      const items = users.filter(
        (u) => (!search || u.displayName.toLowerCase().includes(search) || u.id === search || u.discordId === search) && (!query.role || u.role === query.role),
      );
      const offset = Number(query.offset ?? 0);
      return { items: items.slice(offset, offset + Number(query.limit ?? 50)), total: items.length };
    },
  },
  {
    method: "POST",
    path: /^\/v1\/users\/([^/]+)\/(block|unblock)$/,
    reply: ([, id, action]) => {
      const user = find(id);
      if (user) user.status = action === "block" ? "BLOCKED" : "ACTIVE";
      if (user && action === "block") user.activeDevices = 0;
      return user ?? null;
    },
  },
  {
    method: "PUT",
    path: /^\/v1\/users\/([^/]+)\/role$/,
    reply: ([, id], { body }) => {
      const user = find(id);
      if (user) user.role = (body as { role: string }).role;
      return user ?? null;
    },
  },
];
