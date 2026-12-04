import type { CallOptions, DemoRoute } from "../api";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

type Row = {
  id: string;
  name: string;
  hideoutName: string;
  doodadCount: number;
  fileSize: number;
  downloads: number;
  hidden: boolean;
  author: { id: string; displayName: string };
  createdAt: string;
};

const author = (n: number, displayName: string) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, displayName });

const KINDS = ["Celestial Hideout", "Coral Hideout", "Kingsmarch Hideout", "Backstreet Hideout", "Lush Hideout", "Skeletal Hideout", "Overgrown Hideout"];
const NAMES = ["Уютная берлога", "Glass Garden", "Сад камней", "Abyssal Throne", "Маяк", "Crafting Station Max", "Tiny Lab", "Ночной рынок", "Sunset Docks", "Кузница"];
const AUTHORS = [author(1, "perezvonish"), author(2, "Exile_Trader"), author(3, "Karui_Mapper"), author(4, "Hideout_Queen")];

// Состояние демо: «Скрыть» и «Удалить» меняют список, чтобы было видно результат.
const db: Record<string, Row[]> = {
  poe1: Array.from({ length: 34 }, (_, i) => ({
    id: `6d0b8c3e-0f5a-4d6e-9b1a-${String(i).padStart(12, "0")}`,
    name: i < NAMES.length ? NAMES[i] : `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`,
    hideoutName: KINDS[i % KINDS.length],
    doodadCount: 120 + ((i * 97) % 900),
    fileSize: 18_000 + ((i * 7919) % 160_000),
    downloads: Math.max(0, 1400 - i * 41),
    hidden: i === 3 || i === 11,
    author: AUTHORS[i % AUTHORS.length],
    createdAt: ago(60 * 7 * (i + 1)),
  })),
  poe2: [
    { id: "7a1b2c3d-4e5f-4a6b-8c7d-000000000001", name: "Ziggurat Base", hideoutName: "Ziggurat Hideout", doodadCount: 214, fileSize: 24_600, downloads: 88, hidden: false, author: AUTHORS[0], createdAt: ago(300) },
    { id: "7a1b2c3d-4e5f-4a6b-8c7d-000000000002", name: "Тихая гавань", hideoutName: "Shoreline Hideout", doodadCount: 402, fileSize: 51_200, downloads: 31, hidden: false, author: AUTHORS[2], createdAt: ago(2900) },
    { id: "7a1b2c3d-4e5f-4a6b-8c7d-000000000003", name: "spam spam spam", hideoutName: "Felled Hideout", doodadCount: 3, fileSize: 900, downloads: 0, hidden: true, author: AUTHORS[3], createdAt: ago(5000) },
  ],
};

function list(game: string, options: CallOptions) {
  const q = options.query ?? {};
  const search = String(q.search ?? "").toLowerCase();
  const rows = (db[game] ?? []).filter(
    (h) =>
      (!search || [h.name, h.hideoutName, h.author.displayName].some((s) => s.toLowerCase().includes(search))) &&
      (q.hidden === undefined || h.hidden === q.hidden),
  );
  const offset = Number(q.offset ?? 0);
  const limit = Number(q.limit ?? 50);
  return { items: rows.slice(offset, offset + limit), total: rows.length };
}

export const routes: DemoRoute[] = [
  { method: "GET", path: /^\/v1\/hideouts\/(poe1|poe2)$/, reply: (m, o) => list(m[1], o) },
  {
    method: "PUT",
    path: /^\/v1\/hideouts\/(poe1|poe2)\/([^/]+)\/hidden$/,
    reply: (m, o) => {
      const row = db[m[1]]?.find((h) => h.id === m[2]);
      if (row) row.hidden = (o.body as { hidden: boolean }).hidden;
      return null;
    },
  },
  {
    method: "DELETE",
    path: /^\/v1\/hideouts\/(poe1|poe2)\/([^/]+)$/,
    reply: (m) => {
      db[m[1]] = (db[m[1]] ?? []).filter((h) => h.id !== m[2]);
      return null;
    },
  },
];
