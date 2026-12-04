import { useEffect, useMemo, useState } from "react";
import { Save, Trophy, Undo2 } from "lucide-react";
import { Badge, Button, Card, CardHeader, CardSection, Checkbox, EmptyState, Field, Input, SearchInput, SegmentedControl, Select, StatusBadge, Switch, toast, Tooltip, type Status } from "@/design-system";
import { adminCall, adminGet, path, runAction, useAdminQuery } from "../api";
import { hasPermission, useAdminConnection } from "../connection";
import type { AdminSection } from "../sections";
import { fmtAgo, fmtDate, fmtDateTime, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Лиги и цены»: какие лиги и как часто воркер опрашивает за ценами (PoE 1 и PoE 2), кластеры, вид лиги
// PoE 2 и пороги агрегированной цены PoE 1. Изменения воркер подхватывает в течение минуты.

type Game = "poe1" | "poe2";
type Source = "NINJA" | "WATCH" | "TFT" | "SCOUT";
type Kind = "PERMANENT" | "CHALLENGE" | "EVENT";
type LastImport = { startedAt: string; status: "RUNNING" | "SUCCEEDED" | "FAILED"; linesTotal: number | null; linesMatched: number | null; error: string | null };
type Tracking = { source: Source; enabled: boolean; intervalMinutes: number; lastImport: LastImport | null };
type ExternalId = { source: string; externalId: string };
type Poe1League = { id: string; name: string; kind: Kind; hardcore: boolean; startAt: string | null; endAt: string | null; externalIds: ExternalId[]; tracking: Tracking[]; craftTracking: boolean };
type Poe2League = { id: string; name: string; kind: Kind; guessedKind: Kind; kindOverride: Kind | null; hardcore: boolean; endAt: string | null; externalIds: ExternalId[]; tracking: Tracking[] };
type PriceSettings = { minListings: number; ninjaMaxAgeMinutes: number; watchMaxAgeMinutes: number; tftMaxAgeMinutes: number; updatedAt: string | null };

const PERMISSION = "prices.manage";

const SOURCE_LABEL: Record<string, string> = { NINJA: "poe.ninja", WATCH: "poe.watch", TFT: "TFT", SCOUT: "poe2scout", TRADE: "трейд" };
const SOURCE_ORDER: Source[] = ["NINJA", "SCOUT", "WATCH", "TFT"];
const KIND_LABEL: Record<Kind, string> = { CHALLENGE: "сезонная", EVENT: "событие", PERMANENT: "постоянная" };
const IMPORT_STATUS: Record<LastImport["status"], { status: Status; label: string }> = {
  RUNNING: { status: "info", label: "идёт" },
  SUCCEEDED: { status: "success", label: "успешно" },
  FAILED: { status: "danger", label: "ошибка" },
};

const isEnded = (endAt: string | null) => !!endAt && Date.parse(endAt) < Date.now();
const bySource = (a: Tracking, b: Tracking) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source);
/** Сначала лиги, где цены уже собираются, дальше — в порядке api. */
const trackedFirst = <T extends { tracking: Tracking[] }>(list: T[]) =>
  list.map((l, i) => ({ l, i, on: l.tracking.some((t) => t.enabled) ? 0 : 1 })).sort((a, b) => a.on - b.on || a.i - b.i).map((x) => x.l);

function useCanEdit() {
  return useAdminConnection((s) => hasPermission(s.connection, PERMISSION));
}

function LeaguesSection() {
  const [game, setGame] = useState<Game>("poe1");
  return (
    <>
      <SectionHeader
        title="Лиги и цены"
        description="Откуда и как часто воркер берёт цены · изменения подхватит в течение минуты"
        actions={
          <SegmentedControl
            aria-label="Игра"
            value={game}
            onValueChange={setGame}
            options={[
              { value: "poe1", label: "PoE 1" },
              { value: "poe2", label: "PoE 2" },
            ]}
          />
        }
      />
      {game === "poe1" ? <Poe1Leagues /> : <Poe2Leagues />}
      {game === "poe1" && <PriceSettingsCard />}
    </>
  );
}

/** Поиск по имени, флажок и «Обновить» над списком лиг. */
function Toolbar({
  search,
  onSearch,
  flag,
  onFlag,
  flagLabel,
  shown,
  total,
  loading,
  onReload,
}: {
  search: string;
  onSearch: (v: string) => void;
  flag: boolean;
  onFlag: (v: boolean) => void;
  flagLabel: string;
  shown: number;
  total: number;
  loading: boolean;
  onReload: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SearchInput value={search} onValueChange={onSearch} placeholder="Лига" label="Поиск лиги" className="w-64" />
      <Checkbox checked={flag} onCheckedChange={onFlag} label={flagLabel} />
      <span className="ml-auto text-label text-text-secondary">{shown === total ? `${total} лиг` : `${shown} из ${total}`}</span>
      <ReloadButton onClick={onReload} loading={loading} />
    </div>
  );
}

function Poe1Leagues() {
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<Poe1League[]>("/v1/leagues"), "leagues-poe1");
  const [search, setSearch] = useState("");
  const [onlyKnown, setOnlyKnown] = useState(true);
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return trackedFirst((data ?? []).filter((l) => (!onlyKnown || l.tracking.length > 0) && (!needle || l.name.toLowerCase().includes(needle))));
  }, [data, search, onlyKnown]);

  return (
    <>
      <Toolbar
        search={search}
        onSearch={setSearch}
        flag={onlyKnown}
        onFlag={setOnlyKnown}
        flagLabel="Только с источниками"
        shown={shown.length}
        total={data?.length ?? 0}
        loading={loading}
        onReload={reload}
      />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows rows={4} />
      ) : !shown.length ? (
        <Card>
          <EmptyState icon={Trophy} title={data.length ? "Ничего не найдено" : "Лиг пока нет"}>
            {data.length ? "Измените поиск или снимите флажок." : "Их заполнит задача синхронизации лиг воркера."}
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <ul className="flex flex-col">
            {shown.map((league) => (
              <li key={league.id} className="flex flex-col gap-2 border-b border-border-subtle px-4 py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-body font-semibold text-text-primary">{league.name}</span>
                  <Badge tone="muted">{KIND_LABEL[league.kind]}</Badge>
                  {league.hardcore && <Badge tone="muted">HC</Badge>}
                  {isEnded(league.endAt) && <Badge tone="muted">закончилась</Badge>}
                  <span className="text-caption text-text-secondary">
                    {league.startAt && `с ${fmtDate(league.startAt)}`}
                    {league.endAt && ` по ${fmtDate(league.endAt)}`}
                  </span>
                  {league.tracking.length > 0 && <CraftSwitch league={league} onChanged={reload} />}
                </div>
                <ExternalIds ids={league.externalIds} />
                {league.tracking.length ? (
                  <TrackingRows leagueName={league.name} tracking={league.tracking} base={path("/v1/leagues", league.id, "tracking")} onChanged={reload} />
                ) : (
                  <p className="text-label text-text-secondary">Сайт торговли не знает эту лигу — цены не собираются.</p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Poe2Leagues() {
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<Poe2League[]>("/v1/poe2/leagues"), "leagues-poe2");
  const [search, setSearch] = useState("");
  const [hideEnded, setHideEnded] = useState(true);
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return trackedFirst((data ?? []).filter((l) => (!hideEnded || !isEnded(l.endAt)) && (!needle || l.name.toLowerCase().includes(needle))));
  }, [data, search, hideEnded]);

  return (
    <>
      <Toolbar
        search={search}
        onSearch={setSearch}
        flag={hideEnded}
        onFlag={setHideEnded}
        flagLabel="Скрыть закончившиеся"
        shown={shown.length}
        total={data?.length ?? 0}
        loading={loading}
        onReload={reload}
      />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows rows={4} />
      ) : !shown.length ? (
        <Card>
          <EmptyState icon={Trophy} title={data.length ? "Ничего не найдено" : "Лиг пока нет"}>
            {data.length ? "Измените поиск или снимите флажок." : "Их заполнит задача poe2-leagues-sync воркера."}
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <ul className="flex flex-col">
            {shown.map((league) => (
              <li key={league.id} className="flex flex-col gap-2 border-b border-border-subtle px-4 py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-body font-semibold text-text-primary">{league.name}</span>
                  <Badge tone="muted">{KIND_LABEL[league.kind]}</Badge>
                  {league.hardcore && <Badge tone="muted">HC</Badge>}
                  <span className="text-caption text-text-secondary">{league.endAt ? `закончилась ${fmtDate(league.endAt)}` : "идёт"}</span>
                  <KindSelect league={league} onChanged={reload} />
                </div>
                <ExternalIds ids={league.externalIds} />
                <TrackingRows leagueName={league.name} tracking={league.tracking} base={path("/v1/poe2/leagues", league.id, "tracking")} onChanged={reload} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

/** Как лигу называют источники — одной строкой. */
function ExternalIds({ ids }: { ids: ExternalId[] }) {
  if (!ids.length) return null;
  return (
    <p className="font-mono text-caption text-text-secondary">
      {ids.map((e) => `${SOURCE_LABEL[e.source] ?? e.source}: ${e.externalId}`).join(" · ")}
    </p>
  );
}

function TrackingRows({ leagueName, tracking, base, onChanged }: { leagueName: string; tracking: Tracking[]; base: string; onChanged: () => void }) {
  return (
    <div className="flex flex-col rounded-md border border-border-subtle bg-bg-app px-3 py-1">
      {[...tracking].sort(bySource).map((t) => (
        <TrackingRow key={t.source} tracking={t} url={path(base, t.source)} title={`${leagueName} · ${SOURCE_LABEL[t.source] ?? t.source}`} onChanged={onChanged} />
      ))}
    </div>
  );
}

/** Источник цен лиги: включён ли и раз во сколько минут (5–1440); интервал сохраняется по Enter или уходу с поля. */
function TrackingRow({ tracking, url, title, onChanged }: { tracking: Tracking; url: string; title: string; onChanged: () => void }) {
  const canEdit = useCanEdit();
  const [enabled, setEnabled] = useState(tracking.enabled);
  const [minutesText, setMinutesText] = useState(String(tracking.intervalMinutes));
  const [busy, setBusy] = useState(false);
  useEffect(() => setEnabled(tracking.enabled), [tracking.enabled]);
  useEffect(() => setMinutesText(String(tracking.intervalMinutes)), [tracking.intervalMinutes]);

  const minutes = Number(minutesText);
  const valid = Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440;

  const patch = async (body: { enabled?: boolean; intervalMinutes?: number }, success: string) => {
    setBusy(true);
    const ok = await runAction(() => adminCall("PATCH", url, { body }), success, toast);
    setBusy(false);
    if (ok) onChanged();
    return ok;
  };

  const toggle = async (value: boolean) => {
    setEnabled(value);
    if (!(await patch({ enabled: value }, `${title}: ${value ? "включено" : "выключено"}`))) setEnabled(tracking.enabled);
  };

  const saveInterval = async () => {
    if (minutesText.trim() === "" || minutes === tracking.intervalMinutes) return setMinutesText(String(tracking.intervalMinutes));
    if (!valid) {
      toast({ status: "warning", title: "Интервал — от 5 до 1440 минут" });
      return setMinutesText(String(tracking.intervalMinutes));
    }
    if (!(await patch({ intervalMinutes: minutes }, `${title}: каждые ${minutes} мин`))) setMinutesText(String(tracking.intervalMinutes));
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border-subtle py-1.5 last:border-b-0">
      <span className="w-24 shrink-0 text-body text-text-primary">{SOURCE_LABEL[tracking.source] ?? tracking.source}</span>
      <Switch checked={enabled} onCheckedChange={(v) => void toggle(v)} disabled={!canEdit || busy} aria-label={`Собирать цены: ${title}`} />
      <label className="flex items-center gap-1.5 text-label text-text-secondary">
        каждые
        <Input
          type="number"
          min={5}
          max={1440}
          value={minutesText}
          invalid={!valid}
          disabled={!canEdit || busy}
          onChange={(e) => setMinutesText(e.target.value)}
          onBlur={() => void saveInterval()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setMinutesText(String(tracking.intervalMinutes));
              e.currentTarget.blur();
            }
          }}
          className="w-20 font-mono"
        />
        мин
      </label>
      <ImportStatus last={tracking.lastImport} />
    </div>
  );
}

function ImportStatus({ last }: { last: LastImport | null }) {
  if (!last) return <span className="text-label text-text-muted">импортов ещё не было</span>;
  const st = IMPORT_STATUS[last.status];
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-label text-text-secondary">
      <StatusBadge status={st.status}>{st.label}</StatusBadge>
      <span className="shrink-0" title={fmtDateTime(last.startedAt)}>
        {fmtAgo(last.startedAt)}
      </span>
      {last.linesTotal != null && (
        <span className="shrink-0">
          сопоставлено {fmtNumber(last.linesMatched)} из {fmtNumber(last.linesTotal)}
        </span>
      )}
      {last.error && (
        <span className="min-w-0 truncate text-status-danger-fg" title={last.error}>
          {last.error}
        </span>
      )}
    </span>
  );
}

/** Крафт кластеров лиги: спрос poe.ninja, цели и их цены на трейде (до 80 поисков в час с сервера). */
function CraftSwitch({ league, onChanged }: { league: Poe1League; onChanged: () => void }) {
  const canEdit = useCanEdit();
  const [enabled, setEnabled] = useState(league.craftTracking);
  const [busy, setBusy] = useState(false);
  useEffect(() => setEnabled(league.craftTracking), [league.craftTracking]);

  const toggle = async (value: boolean) => {
    setEnabled(value);
    setBusy(true);
    const ok = await runAction(
      () => adminCall("PUT", path("/v1/leagues", league.id, "craft-tracking"), { body: { enabled: value } }),
      `${league.name}: кластеры ${value ? "включены" : "выключены"}`,
      toast,
    );
    setBusy(false);
    if (ok) onChanged();
    else setEnabled(league.craftTracking);
  };

  return (
    <Tooltip content="Спрос с poe.ninja, цели крафта и их цены на трейде — до 80 поисков в час с сервера">
      <span className="ml-auto">
        <Switch checked={enabled} onCheckedChange={(v) => void toggle(v)} disabled={!canEdit || busy} label="Кластеры" />
      </span>
    </Tooltip>
  );
}

/** Вид лиги PoE 2: угадан по имени, админ исправляет; «как угадано» — сбросить исправление. */
function KindSelect({ league, onChanged }: { league: Poe2League; onChanged: () => void }) {
  const canEdit = useCanEdit();
  const [busy, setBusy] = useState(false);
  const change = async (value: string) => {
    const kindOverride = value === "auto" ? null : (value as Kind);
    if (kindOverride === league.kindOverride) return;
    setBusy(true);
    const ok = await runAction(
      () => adminCall("PUT", path("/v1/poe2/leagues", league.id, "kind"), { body: { kindOverride } }),
      `${league.name}: ${KIND_LABEL[kindOverride ?? league.guessedKind]}${kindOverride ? "" : " (как угадано)"}`,
      toast,
    );
    setBusy(false);
    if (ok) onChanged();
  };
  return (
    <span className="ml-auto flex items-center gap-2 text-label text-text-secondary">
      Вид
      <Select
        aria-label={`Вид лиги ${league.name}`}
        value={league.kindOverride ?? "auto"}
        onValueChange={(v) => void change(v)}
        disabled={!canEdit || busy}
        className="w-60"
        options={[
          { value: "auto", label: `как угадано: ${KIND_LABEL[league.guessedKind]}` },
          ...(["CHALLENGE", "EVENT", "PERMANENT"] as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] })),
        ]}
      />
    </span>
  );
}

type SettingKey = Exclude<keyof PriceSettings, "updatedAt">;

const SETTINGS: { key: SettingKey; label: string; hint: string; min: number; max: number }[] = [
  { key: "minListings", label: "Минимум объявлений", hint: "Меньше — цена источника ненадёжна", min: 0, max: 1000 },
  { key: "ninjaMaxAgeMinutes", label: "Свежесть poe.ninja, мин", hint: "Старше — не идёт в цену", min: 5, max: 43_200 },
  { key: "watchMaxAgeMinutes", label: "Свежесть poe.watch, мин", hint: "Старше — не идёт в цену", min: 5, max: 43_200 },
  { key: "tftMaxAgeMinutes", label: "Свежесть TFT, мин", hint: "Старше — не идёт в цену", min: 5, max: 43_200 },
];

const toDraft = (s: PriceSettings) => Object.fromEntries(SETTINGS.map(({ key }) => [key, String(s[key])])) as Record<SettingKey, string>;

/** Пороги агрегированной цены PoE 1 (PUT заменяет все сразу); действуют со следующего импорта. */
function PriceSettingsCard() {
  const canEdit = useCanEdit();
  const { data, error, reload } = useAdminQuery(() => adminGet<PriceSettings>("/v1/price-settings"), "price-settings");
  const [draft, setDraft] = useState<Record<SettingKey, string> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setDraft(toDraft(data));
  }, [data]);

  const parsed = draft && SETTINGS.map((f) => ({ ...f, value: Number(draft[f.key]), text: draft[f.key] }));
  const invalid = (f: NonNullable<typeof parsed>[number]) => f.text.trim() === "" || !Number.isInteger(f.value) || f.value < f.min || f.value > f.max;
  const dirty = !!(data && parsed?.some((f) => f.value !== data[f.key] || f.text.trim() === ""));
  const valid = !!parsed?.every((f) => !invalid(f));

  const save = async () => {
    if (!parsed) return;
    setBusy(true);
    const body = Object.fromEntries(parsed.map((f) => [f.key, f.value]));
    const ok = await runAction(() => adminCall("PUT", "/v1/price-settings", { body }), "Пороги сохранены", toast);
    setBusy(false);
    if (ok) reload();
  };

  return (
    <Card>
      <CardHeader
        title="Пороги цены PoE 1"
        aside={data && <span title={fmtDateTime(data.updatedAt)}>{data.updatedAt ? `сохранено ${fmtAgo(data.updatedAt)}` : "по умолчанию"}</span>}
      />
      {error && !data ? (
        <CardSection>
          <LoadError error={error} onRetry={reload} />
        </CardSection>
      ) : !parsed ? (
        <CardSection>
          <LoadingRows rows={2} />
        </CardSection>
      ) : (
        <>
          <CardSection className="grid grid-cols-2 gap-4">
            {parsed.map((f) => (
              <Field key={f.key} label={f.label} hint={`${f.hint} · ${fmtNumber(f.min)}–${fmtNumber(f.max)}`}>
                {(p) => (
                  <Input
                    id={p.id}
                    aria-describedby={p.describedBy}
                    type="number"
                    min={f.min}
                    max={f.max}
                    value={f.text}
                    invalid={invalid(f)}
                    disabled={!canEdit || busy}
                    onChange={(e) => setDraft((d) => d && { ...d, [f.key]: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && dirty && valid && void save()}
                    className="font-mono"
                  />
                )}
              </Field>
            ))}
          </CardSection>
          <CardSection className="flex items-center justify-between gap-3">
            <span className="text-label text-text-secondary">Какие значения источников идут в цену клиента · со следующего импорта</span>
            <span className="flex items-center gap-2">
              {dirty && (
                <Button variant="ghost" icon={Undo2} disabled={busy} onClick={() => data && setDraft(toDraft(data))}>
                  Отменить
                </Button>
              )}
              <Button variant="primary" icon={Save} disabled={!canEdit || !dirty || !valid || busy} onClick={() => void save()}>
                Сохранить
              </Button>
            </span>
          </CardSection>
        </>
      )}
    </Card>
  );
}

export const section: AdminSection = {
  id: "leagues",
  label: "Лиги и цены",
  icon: Trophy,
  order: 50,
  permission: PERMISSION,
  keywords: "лиги цены источники poe.ninja poe.watch poe2scout интервал кластеры пороги",
  component: LeaguesSection,
};
