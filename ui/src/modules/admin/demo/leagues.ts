import type { DemoRoute } from "../api";

// Демо «Лиги и цены»: состояние живёт в модуле, переключатели и сохранения в демо запоминаются.

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const day = (iso: string) => new Date(`${iso}T20:00:00Z`).toISOString();

type Status = "RUNNING" | "SUCCEEDED" | "FAILED";
const run = (minutes: number, status: Status, total: number | null, matched: number | null, error: string | null = null) => ({
  startedAt: ago(minutes),
  status,
  linesTotal: total,
  linesMatched: matched,
  error,
});

const tracking = (source: string, enabled: boolean, intervalMinutes: number, lastImport: ReturnType<typeof run> | null) => ({ source, enabled, intervalMinutes, lastImport });

/** Даты от синхронизации; даты админа и скрытие меняет PATCH лиги. */
const src = (sourceStartAt: string | null, sourceEndAt: string | null) => ({
  hidden: false,
  sourceStartAt,
  sourceEndAt,
  manualStartAt: null as string | null,
  manualEndAt: null as string | null,
});

type DemoDates = ReturnType<typeof src> & { kind: string };

/** Как api-admin: действующие даты — источника, иначе админа. */
const withEffective = <T extends DemoDates>(league: T) => ({
  ...league,
  startAt: league.sourceStartAt ?? league.manualStartAt,
  endAt: league.sourceEndAt ?? (league.kind === "PERMANENT" ? null : league.manualEndAt),
});

const poe1 = [
  {
    id: "Keepers",
    name: "Keepers",
    kind: "CHALLENGE",
    hardcore: false,
    ...src(day("2026-10-31"), null),
    externalIds: [
      { source: "TRADE", externalId: "Keepers" },
      { source: "NINJA", externalId: "Keepers" },
      { source: "WATCH", externalId: "Keepers" },
    ],
    tracking: [
      tracking("NINJA", true, 15, run(6, "SUCCEEDED", 17_146, 15_965)),
      tracking("WATCH", true, 30, run(21, "SUCCEEDED", 9_412, 9_087)),
      tracking("TFT", false, 60, run(4_300, "FAILED", null, null, "TFT: 404 Not Found (bulk data repository archived)")),
    ],
    craftTracking: true,
  },
  {
    id: "Hardcore Keepers",
    name: "Hardcore Keepers",
    kind: "CHALLENGE",
    hardcore: true,
    ...src(day("2026-10-31"), null),
    externalIds: [
      { source: "TRADE", externalId: "Hardcore Keepers" },
      { source: "NINJA", externalId: "Keepershc" },
    ],
    tracking: [tracking("NINJA", true, 60, run(1, "RUNNING", null, null)), tracking("WATCH", false, 60, null), tracking("TFT", false, 60, null)],
    craftTracking: false,
  },
  {
    id: "Standard",
    name: "Standard",
    kind: "PERMANENT",
    hardcore: false,
    ...src(day("2013-01-23"), null),
    externalIds: [
      { source: "TRADE", externalId: "Standard" },
      { source: "NINJA", externalId: "Standard" },
    ],
    tracking: [tracking("NINJA", false, 180, run(9_000, "SUCCEEDED", 21_004, 19_870)), tracking("WATCH", false, 180, null), tracking("TFT", false, 180, null)],
    craftTracking: false,
  },
  {
    id: "Hardcore",
    name: "Hardcore",
    kind: "PERMANENT",
    hardcore: true,
    ...src(day("2013-01-23"), null),
    externalIds: [{ source: "TRADE", externalId: "Hardcore" }],
    tracking: [tracking("NINJA", false, 180, null), tracking("WATCH", false, 180, null), tracking("TFT", false, 180, null)],
    craftTracking: false,
  },
  {
    id: "SSF Keepers",
    name: "SSF Keepers",
    kind: "CHALLENGE",
    hardcore: false,
    ...src(day("2026-10-31"), null),
    hidden: true,
    externalIds: [],
    tracking: [],
    craftTracking: false,
  },
  {
    id: "Mercenaries",
    name: "Mercenaries",
    kind: "CHALLENGE",
    hardcore: false,
    ...src(day("2026-06-13"), day("2026-10-27")),
    externalIds: [{ source: "NINJA", externalId: "Mercenaries" }],
    tracking: [],
    craftTracking: false,
  },
];

const poe2 = [
  {
    id: "Dawn of the Hunt",
    name: "Dawn of the Hunt",
    kind: "CHALLENGE",
    guessedKind: "CHALLENGE",
    kindOverride: null,
    hardcore: false,
    ...src(null, null),
    externalIds: [
      { source: "NINJA", externalId: "Dawn of the Hunt" },
      { source: "SCOUT", externalId: "Dawn of the Hunt" },
    ],
    tracking: [
      tracking("NINJA", true, 30, run(12, "SUCCEEDED", 4_210, 4_102)),
      tracking("SCOUT", true, 30, run(27, "SUCCEEDED", 3_880, 3_604)),
      tracking("WATCH", false, 60, null),
    ],
  },
  {
    id: "HC Dawn of the Hunt",
    name: "HC Dawn of the Hunt",
    kind: "CHALLENGE",
    guessedKind: "CHALLENGE",
    kindOverride: null,
    hardcore: true,
    ...src(null, null),
    externalIds: [{ source: "NINJA", externalId: "HC Dawn of the Hunt" }],
    tracking: [tracking("NINJA", false, 30, null), tracking("SCOUT", false, 30, null), tracking("WATCH", false, 30, null)],
  },
  {
    id: "Rise of the Abyssal Race",
    name: "Rise of the Abyssal Race",
    kind: "EVENT",
    guessedKind: "CHALLENGE",
    kindOverride: "EVENT",
    hardcore: false,
    ...src(null, null),
    externalIds: [{ source: "NINJA", externalId: "Rise of the Abyssal Race" }],
    tracking: [
      tracking("NINJA", true, 60, run(48, "FAILED", null, null, "poe.ninja: 503 Service Unavailable")),
      tracking("SCOUT", false, 30, null),
      tracking("WATCH", false, 30, null),
    ],
  },
  {
    id: "Standard",
    name: "Standard",
    kind: "PERMANENT",
    guessedKind: "PERMANENT",
    kindOverride: null,
    hardcore: false,
    ...src(null, null),
    externalIds: [{ source: "NINJA", externalId: "Standard" }],
    tracking: [tracking("NINJA", false, 30, null), tracking("SCOUT", false, 30, null), tracking("WATCH", false, 30, null)],
  },
  {
    id: "Fate of the Vaal",
    name: "Fate of the Vaal",
    kind: "CHALLENGE",
    guessedKind: "CHALLENGE",
    kindOverride: null,
    hardcore: false,
    ...src(null, day("2026-08-29")),
    externalIds: [{ source: "NINJA", externalId: "Fate of the Vaal" }],
    tracking: [tracking("NINJA", false, 30, run(140_000, "SUCCEEDED", 3_950, 3_870)), tracking("SCOUT", false, 30, null), tracking("WATCH", false, 30, null)],
  },
];

let settings = { minListings: 5, ninjaMaxAgeMinutes: 120, watchMaxAgeMinutes: 120, tftMaxAgeMinutes: 4320, updatedAt: ago(60 * 24 * 3) as string | null };
// PoE 2: пока ничего не сохраняли — значения воркера по умолчанию.
let poe2Settings = { minListings: 5, ninjaMaxAgeMinutes: 180, scoutMaxAgeMinutes: 180, watchMaxAgeMinutes: 180, updatedAt: null as string | null };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const body = (options: { body?: unknown }) => (options.body ?? {}) as Record<string, unknown>;

function patchTracking(list: { id: string; tracking: { source: string; enabled: boolean; intervalMinutes: number }[] }[], m: RegExpMatchArray, options: { body?: unknown }) {
  const leagueId = decodeURIComponent(m[1]);
  const t = list.find((l) => l.id === leagueId)?.tracking.find((x) => x.source === m[2]);
  if (!t) return null;
  const b = body(options);
  if (typeof b.enabled === "boolean") t.enabled = b.enabled;
  if (typeof b.intervalMinutes === "number") t.intervalMinutes = b.intervalMinutes;
  return { leagueId, source: t.source, enabled: t.enabled, intervalMinutes: t.intervalMinutes };
}

/** PATCH лиги: скрытие выключает все источники (и кластеры PoE1), даты — только пустые у источника. */
function patchSettings(list: (DemoDates & { id: string; tracking: { enabled: boolean }[]; craftTracking?: boolean })[], m: RegExpMatchArray, options: { body?: unknown }) {
  const leagueId = decodeURIComponent(m[1]);
  const league = list.find((l) => l.id === leagueId);
  if (!league) return null;
  const b = body(options);
  if (typeof b.hidden === "boolean") {
    league.hidden = b.hidden;
    if (b.hidden) {
      for (const t of league.tracking) t.enabled = false;
      if (league.craftTracking !== undefined) league.craftTracking = false;
    }
  }
  if ("startAt" in b && league.sourceStartAt === null) league.manualStartAt = (b.startAt as string | null) ?? null;
  if ("endAt" in b && league.sourceEndAt === null) league.manualEndAt = (b.endAt as string | null) ?? null;
  return { leagueId, hidden: league.hidden, startAt: league.manualStartAt, endAt: league.manualEndAt };
}

export const routes: DemoRoute[] = [
  { method: "GET", path: /^\/v1\/leagues$/, reply: () => clone(poe1.map(withEffective)) },
  { method: "PATCH", path: /^\/v1\/leagues\/([^/]+)$/, reply: (m, o) => patchSettings(poe1, m, o) },
  { method: "PATCH", path: /^\/v1\/poe2\/leagues\/([^/]+)$/, reply: (m, o) => patchSettings(poe2, m, o) },
  { method: "PATCH", path: /^\/v1\/leagues\/([^/]+)\/tracking\/([^/]+)$/, reply: (m, o) => patchTracking(poe1, m, o) },
  {
    method: "PUT",
    path: /^\/v1\/leagues\/([^/]+)\/craft-tracking$/,
    reply: (m, o) => {
      const league = poe1.find((l) => l.id === decodeURIComponent(m[1]));
      if (league) league.craftTracking = body(o).enabled === true;
      return { leagueId: league?.id, enabled: league?.craftTracking };
    },
  },
  { method: "GET", path: /^\/v1\/poe2\/leagues$/, reply: () => clone(poe2.map(withEffective)) },
  { method: "PATCH", path: /^\/v1\/poe2\/leagues\/([^/]+)\/tracking\/([^/]+)$/, reply: (m, o) => patchTracking(poe2, m, o) },
  {
    method: "PUT",
    path: /^\/v1\/poe2\/leagues\/([^/]+)\/kind$/,
    reply: (m, o) => {
      const league = poe2.find((l) => l.id === decodeURIComponent(m[1]));
      if (!league) return null;
      const kindOverride = (body(o).kindOverride ?? null) as string | null;
      league.kindOverride = kindOverride;
      league.kind = kindOverride ?? league.guessedKind;
      if (league.kind === "PERMANENT") {
        league.sourceEndAt = null;
        league.manualEndAt = null;
      }
      return clone(withEffective(league));
    },
  },
  { method: "GET", path: /^\/v1\/price-settings$/, reply: () => ({ ...settings }) },
  {
    method: "PUT",
    path: /^\/v1\/price-settings$/,
    reply: (_m, o) => {
      settings = { ...settings, ...(body(o) as Partial<typeof settings>), updatedAt: new Date().toISOString() };
      return { ...settings };
    },
  },
  { method: "GET", path: /^\/v1\/poe2\/price-settings$/, reply: () => ({ ...poe2Settings }) },
  {
    method: "PUT",
    path: /^\/v1\/poe2\/price-settings$/,
    reply: (_m, o) => {
      poe2Settings = { ...poe2Settings, ...(body(o) as Partial<typeof poe2Settings>), updatedAt: new Date().toISOString() };
      return { ...poe2Settings };
    },
  },
];
