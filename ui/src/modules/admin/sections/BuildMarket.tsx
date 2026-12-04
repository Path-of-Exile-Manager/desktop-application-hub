import { useState, type ReactNode } from "react";
import { Ban, Search, Users } from "lucide-react";
import { Badge, Button, Card, CardHeader, cx, Dialog, EmptyState, Field, Input, SegmentedControl, Table, toast, Tooltip, type Column } from "@/design-system";
import { adminCall, adminGet, useAdminQuery } from "../api";
import { GameToggle, useCan, useSectionGame, type Game } from "../game-toggle";
import type { AdminSection } from "../sections";
import { fmtAgo, fmtDateTime, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Пул поисков» (shared/docs/build-price-tracking.md): цены билдов ищут клиенты по ключам пула,
// PoE1 подстраховывает сервер. Здесь — состояние ключей, кто ищет за сутки, скачки цены, ждущие
// второго поиска, и «Отклонить отчёты» того, кто присылает мусор.

type Reporter = {
  userId: string | null;
  deviceId: string | null;
  displayName: string | null;
  searches24h: number;
  failed24h: number;
  rateLimited24h: number;
  lastReportAt: string | null;
};

type Jump = { keyId: number; league: string; priceChaos: number | null; pendingChaos: number; pendingAt: string | null; pendingBy: string | null };

type Market = {
  trackedBuilds: number;
  subscriptions: number;
  keys: { total: number; due: number; overdue: number; leased: number; unconfirmed: number; noMarket: number };
  serverSearchesLastHour: number | null;
  reporters: Reporter[];
  jumps: Jump[];
};

const base = (game: Game) => (game === "poe1" ? "/v1/build-market" : "/v1/poe2/build-market");
/** Цены PoE2 — в exalted, поля называются так же. */
const unit = (game: Game) => (game === "poe1" ? "c" : "ex");
const price = (n: number | null, game: Game) => (n == null ? "—" : `${n.toLocaleString("ru-RU", { maximumFractionDigits: n < 10 ? 1 : 0 })} ${unit(game)}`);

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: ReactNode; tone?: "warning" }) {
  return (
    <div className="flex flex-col gap-0.5 bg-bg-surface px-4 py-3">
      <span className="text-label text-text-secondary">{label}</span>
      <span className={cx("text-title font-semibold", tone === "warning" ? "text-status-warning-fg" : "text-text-primary")}>{value}</span>
      {hint && <span className="text-caption text-text-secondary">{hint}</span>}
    </div>
  );
}

function reporterName(r: Reporter): { name: string; kind: "user" | "device" | "server" } {
  if (r.userId) return { name: r.displayName ?? r.userId, kind: "user" };
  if (r.deviceId) return { name: `устройство …${r.deviceId.slice(-8)}`, kind: "device" };
  return { name: "Сервер", kind: "server" };
}

const REPORTERS_SHOWN = 15;

function BuildMarketSection() {
  const [game, setGame] = useSectionGame();
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<Market>(base(game)), game);
  const canManage = useCan("builds.manage");
  const [allReporters, setAllReporters] = useState(false);
  const [rejecting, setRejecting] = useState<Reporter | null>(null);

  const reporterColumns: Column<Reporter>[] = [
    {
      key: "who",
      header: "Кто",
      render: (r) => {
        const { name, kind } = reporterName(r);
        return (
          <span className="flex min-w-0 items-center gap-2">
            <span className={cx("truncate", kind === "device" && "font-mono", kind === "server" && "text-text-secondary")} title={r.userId ?? r.deviceId ?? undefined}>
              {name}
            </span>
            {kind === "device" && <Badge tone="muted">аноним</Badge>}
          </span>
        );
      },
    },
    { key: "searches", header: "Поисков", numeric: true, className: "w-24", render: (r) => fmtNumber(r.searches24h) },
    {
      key: "failed",
      header: "Ошибок",
      numeric: true,
      className: "w-24",
      render: (r) => <span className={cx(r.failed24h > 0 && "text-status-warning-fg")}>{fmtNumber(r.failed24h)}</span>,
    },
    {
      key: "limited",
      header: <Tooltip content="Упёрлись в лимит trade API (429)"><span>Лимит</span></Tooltip>,
      numeric: true,
      className: "w-20",
      render: (r) => <span className={cx(r.rateLimited24h > 0 && "text-status-warning-fg")}>{fmtNumber(r.rateLimited24h)}</span>,
    },
    {
      key: "last",
      header: "Последний",
      className: "w-32",
      render: (r) => (
        <span className="text-text-secondary" title={fmtDateTime(r.lastReportAt)}>
          {fmtAgo(r.lastReportAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: <span className="sr-only">Действия</span>,
      className: "w-48 text-right",
      render: (r) =>
        reporterName(r).kind !== "server" && canManage ? (
          <Button variant="danger-ghost" icon={Ban} className="-my-1 h-7 text-label" onClick={() => setRejecting(r)}>
            Отклонить отчёты
          </Button>
        ) : null,
    },
  ];

  const jumpColumns: Column<Jump>[] = [
    { key: "key", header: "Ключ", className: "w-20", render: (j) => <span className="font-mono text-text-secondary">#{j.keyId}</span> },
    { key: "league", header: "Лига", render: (j) => j.league },
    { key: "was", header: "Было", numeric: true, className: "w-28", render: (j) => price(j.priceChaos, game) },
    {
      key: "now",
      header: "Пришло",
      numeric: true,
      className: "w-36",
      render: (j) => {
        const ratio = j.priceChaos ? j.pendingChaos / j.priceChaos : null;
        return (
          <span>
            {price(j.pendingChaos, game)}
            {ratio != null && (
              <span className="ml-1.5 text-status-warning-fg">{ratio >= 1 ? `×${ratio.toFixed(ratio < 10 ? 1 : 0)}` : `÷${(1 / ratio).toFixed(1 / ratio < 10 ? 1 : 0)}`}</span>
            )}
          </span>
        );
      },
    },
    {
      key: "by",
      header: "Кто прислал",
      className: "w-44",
      // api-admin отдаёт имя пользователя, «server» или «device <8 символов id>».
      render: (j) =>
        j.pendingBy === "server" ? (
          <span className="text-text-secondary">сервер</span>
        ) : j.pendingBy?.startsWith("device ") ? (
          <span className="font-mono">устройство …{j.pendingBy.slice(7)}</span>
        ) : (
          (j.pendingBy ?? "—")
        ),
    },
    {
      key: "at",
      header: "Когда",
      className: "w-32",
      render: (j) => (
        <span className="text-text-secondary" title={fmtDateTime(j.pendingAt)}>
          {fmtAgo(j.pendingAt)}
        </span>
      ),
    },
  ];

  const reporters = data ? (allReporters ? data.reporters : data.reporters.slice(0, REPORTERS_SHOWN)) : [];

  return (
    <>
      <SectionHeader
        title="Пул поисков"
        description="Цены билдов: клиенты ищут ключи пула на трейде и присылают отчёты"
        actions={
          <>
            <GameToggle
              value={game}
              onChange={(g) => {
                setGame(g);
                setAllReporters(false);
              }}
            />
            <ReloadButton onClick={reload} loading={loading} />
          </>
        }
      />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows rows={5} />
      ) : (
        <>
          <Card>
            {/* Сетка с линиями: просвет gap-px на фоне цвета разделителя. */}
            <div className="grid grid-cols-4 gap-px overflow-hidden rounded-lg bg-border-subtle">
              <Stat label="Ключей в пуле" value={fmtNumber(data.keys.total)} hint={`билдов ${fmtNumber(data.trackedBuilds)} · подписок ${fmtNumber(data.subscriptions)}`} />
              <Stat label="Ждут поиска" value={fmtNumber(data.keys.due)} hint="срок подошёл" />
              <Stat label="Просрочены" value={fmtNumber(data.keys.overdue)} hint="ждут дольше интервала" tone={data.keys.overdue > 0 ? "warning" : undefined} />
              <Stat label="В аренде" value={fmtNumber(data.keys.leased)} hint="сейчас ищет клиент" />
              <Stat label="Скачки" value={fmtNumber(data.keys.unconfirmed)} hint="ждут второго поиска" tone={data.keys.unconfirmed > 0 ? "warning" : undefined} />
              <Stat label="Без рынка" value={fmtNumber(data.keys.noMarket)} hint="на трейде нет предложений" />
              <Stat
                label="Поиски сервера за час"
                value={data.serverSearchesLastHour == null ? "—" : fmtNumber(data.serverSearchesLastHour)}
                hint={data.serverSearchesLastHour == null ? "в PoE 2 сервер не ищет" : "не больше 10 в час"}
              />
              <Stat label="Помогали за сутки" value={fmtNumber(data.reporters.filter((r) => r.userId || r.deviceId).length)} hint={`поисков ${fmtNumber(data.reporters.reduce((s, r) => s + r.searches24h, 0))}`} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Кто ищет" aside="за сутки" />
            {data.reporters.length === 0 ? (
              <EmptyState icon={Users} title="За сутки отчётов не было" />
            ) : (
              <>
                <Table columns={reporterColumns} rows={reporters} rowKey={(r) => r.userId ?? r.deviceId ?? "server"} caption="Кто ищет" className="[&_tbody_tr:last-child]:border-b-0" />
                {data.reporters.length > REPORTERS_SHOWN && (
                  <div className="flex justify-center border-t border-border-subtle py-1.5">
                    <Button variant="ghost" className="h-7 text-label" onClick={() => setAllReporters((v) => !v)}>
                      {allReporters ? "Свернуть" : `Показать всех (${data.reporters.length})`}
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>

          <Card>
            <CardHeader title="Скачки цены" aside={data.jumps.length ? "ждут подтверждения вторым поиском · последние 20" : undefined} />
            {data.jumps.length === 0 ? (
              <EmptyState icon={Search} title="Скачков нет" className="py-6">
                Все найденные цены приняты.
              </EmptyState>
            ) : (
              <Table columns={jumpColumns} rows={data.jumps} rowKey={(j) => String(j.keyId)} caption="Скачки цены" className="[&_tbody_tr:last-child]:border-b-0" />
            )}
          </Card>
        </>
      )}
      {rejecting && <RejectDialog game={game} reporter={rejecting} onClose={() => setRejecting(null)} onDone={reload} />}
    </>
  );
}

type Preset = "hour" | "day" | "week" | "custom";
const PRESET_HOURS: Record<Exclude<Preset, "custom">, number> = { hour: 1, day: 24, week: 24 * 7 };

/** Значение для input datetime-local в местном времени. */
function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function RejectDialog({ game, reporter, onClose, onDone }: { game: Game; reporter: Reporter; onClose: () => void; onDone: () => void }) {
  const [preset, setPreset] = useState<Preset>("day");
  const [since, setSince] = useState(() => toLocalInput(new Date(Date.now() - 24 * 3_600_000)));
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const { name } = reporterName(reporter);

  const sinceDate = since ? new Date(since) : null;
  const untilDate = until ? new Date(until) : null;
  const customError =
    preset !== "custom"
      ? null
      : !sinceDate || Number.isNaN(sinceDate.getTime())
        ? "Укажите начало"
        : untilDate && untilDate <= sinceDate
          ? "Конец раньше начала"
          : null;

  const submit = async () => {
    const body: Record<string, string> = reporter.userId ? { userId: reporter.userId } : { deviceId: reporter.deviceId ?? "" };
    if (preset === "custom") {
      body.since = sinceDate!.toISOString();
      if (untilDate) body.until = untilDate.toISOString();
    } else {
      body.since = new Date(Date.now() - PRESET_HOURS[preset] * 3_600_000).toISOString();
    }
    setBusy(true);
    try {
      const result = await adminCall<{ reports: number; keys: number }>("POST", `${base(game)}/reports/reject`, { body });
      toast({
        status: "success",
        title: result.reports ? `Отклонено отчётов: ${fmtNumber(result.reports)}` : "Отчётов за этот период нет",
        description: result.reports ? `Ключей пересчитано: ${fmtNumber(result.keys)} — их поищут заново` : undefined,
      });
      onClose();
      onDone();
    } catch (e) {
      toast({ status: "warning", title: "Не получилось", description: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Отклонить отчёты: ${name}`}
      description="Отчёты за период перестанут учитываться, цены затронутых ключей откатятся к прошлым и их поищут заново. Отменить нельзя."
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="danger-ghost" icon={Ban} disabled={busy || !!customError} onClick={() => void submit()}>
            Отклонить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <SegmentedControl<Preset>
          aria-label="Период"
          value={preset}
          onValueChange={setPreset}
          options={[
            { value: "hour", label: "За час" },
            { value: "day", label: "За сутки" },
            { value: "week", label: "За неделю" },
            { value: "custom", label: "Свой период" },
          ]}
          className="self-start"
        />
        {preset === "custom" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="С" error={customError === "Укажите начало" ? customError : undefined}>
              {(p) => <Input {...p} type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} />}
            </Field>
            <Field label="По" hint="пусто — до сейчас" error={customError === "Конец раньше начала" ? customError : undefined}>
              {(p) => <Input {...p} type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />}
            </Field>
          </div>
        )}
        <p className="text-label text-text-secondary">
          {reporter.userId ? "Пользователь" : "Анонимное устройство"}: <span className="font-mono">{reporter.userId ?? reporter.deviceId}</span>
        </p>
      </div>
    </Dialog>
  );
}

export const section: AdminSection = {
  id: "build-market",
  label: "Пул поисков",
  icon: Search,
  order: 70,
  permission: "builds.manage",
  keywords: "билды build market пул ключи отчёты скачки trade",
  component: BuildMarketSection,
};
