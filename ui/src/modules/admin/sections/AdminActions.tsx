import { useState } from "react";
import { ChevronRight, ScrollText } from "lucide-react";
import { Button, Card, EmptyState } from "@/design-system";
import { adminGet, useAdminQuery } from "../api";
import type { AdminSection } from "../sections";
import { fmtAgo, fmtDateTime, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Журнал действий»: что делали админы (admin_actions), новые сверху. Действие — словами,
// подробности — коротко в строке и целиком (JSON) по клику.

type AdminAction = {
  id: number;
  actor: { id: string; displayName: string } | null;
  action: string;
  target: string;
  details: Record<string, unknown>;
  createdAt: string;
};

type AdminActionPage = { items: AdminAction[]; total: number };

const STEP = 50;
// Больше api-admin за раз не отдаёт.
const MAX = 500;

const ACTIONS: Record<string, string> = {
  "price_tracking.update": "Отслеживание цен PoE 1",
  "poe2_price_tracking.update": "Отслеживание цен PoE 2",
  "craft_tracking.update": "Крафт кластеров в лиге",
  "poe2_league.update_kind": "Вид лиги PoE 2",
  "price_unmatched.resolve": "Строка цены привязана к предмету",
  "poe2_price_unmatched.resolve": "Строка цены PoE 2 привязана к предмету",
  "price_settings.update": "Пороги цены изменены",
  "poe2_price_settings.update": "Пороги цены PoE 2 изменены",
  "map_search.set_token": "Токен поиска карт",
  "app_release.update": "Флаги релиза приложения",
  "loot_filter_release.update": "Релиз лут-фильтра",
  "build_reports.reject": "Отклонены отчёты пула поисков",
  "hideout.hide": "Хайдаут скрыт",
  "hideout.unhide": "Хайдаут возвращён в каталог",
  "hideout.delete": "Хайдаут удалён",
  "job.restart": "Перезапуск задачи воркера",
  "user.block": "Пользователь заблокирован",
  "user.unblock": "Пользователь разблокирован",
  "user.role_change": "Смена роли",
};

const ROLE: Record<string, string> = { USER: "пользователь", TRUSTED: "доверенный", ADMIN: "админ", OWNER: "владелец" };

const JOB_STATUS: Record<string, string> = { FAILED: "ошибка", SUCCEEDED: "успешно", RUNNING: "шла" };

const yesNo = (v: unknown) => (v === true ? "да" : v === false ? "нет" : String(v));

/** Цель: у пользователей в журнале id — показываем имя из details. */
function targetText(entry: AdminAction): string {
  const name = entry.details.displayName;
  if (entry.action.startsWith("user.") && typeof name === "string") return name;
  return entry.target;
}

/** Подробности одной строкой; известные действия — словами, остальное — «ключ: значение». */
function detailsText({ action, details: d }: AdminAction): string | null {
  switch (action) {
    case "user.role_change":
      return `${ROLE[String(d.from)] ?? d.from} → ${ROLE[String(d.to)] ?? d.to}`;
    case "user.block":
    case "user.unblock":
      return null;
    case "price_tracking.update":
    case "poe2_price_tracking.update":
      return [d.enabled === true ? "включено" : d.enabled === false ? "выключено" : null, d.intervalMinutes != null ? `каждые ${d.intervalMinutes} мин` : null]
        .filter(Boolean)
        .join(" · ");
    case "craft_tracking.update":
      return d.enabled ? "включён" : "выключен";
    case "app_release.update":
      return [d.held ? "задержан" : "выпущен", d.mandatory ? "обязательный" : null].filter(Boolean).join(" · ");
    case "loot_filter_release.update":
      return d.held ? "задержан" : "выпущен";
    case "poe2_league.update_kind":
      return d.kindOverride == null ? "поправка снята" : `вид: ${String(d.kindOverride)}`;
    case "hideout.delete":
    case "price_unmatched.resolve":
    case "poe2_price_unmatched.resolve":
      return typeof d.name === "string" ? `«${d.name}»` : null;
    case "price_settings.update":
    case "poe2_price_settings.update":
      return priceSettingsText(d);
    case "map_search.set_token":
      return `${String(d.language)}: ${d.token == null ? "сброшен" : String(d.token)}`;
    case "job.restart":
      return d.lastStatus ? `перед этим: ${JOB_STATUS[String(d.lastStatus)] ?? String(d.lastStatus)}` : null;
    case "build_reports.reject": {
      const { game, since, until, ...rest } = d;
      const head = `${game === "poe2" ? "PoE 2" : "PoE 1"} · ${fmtDateTime(String(since))} – ${fmtDateTime(String(until))}`;
      return [head, plain(rest)].filter(Boolean).join(" · ");
    }
  }
  return plain(d);
}

const SETTING_SOURCE: Record<string, string> = {
  ninjaMaxAgeMinutes: "poe.ninja",
  watchMaxAgeMinutes: "poe.watch",
  tftMaxAgeMinutes: "TFT",
  scoutMaxAgeMinutes: "poe2scout",
};

/** Пороги цены: «объявлений от 5 · poe.ninja 180 мин · …»; незнакомые поля — как есть. */
function priceSettingsText(d: Record<string, unknown>): string | null {
  const { minListings, ...rest } = d;
  const parts = [minListings != null ? `объявлений от ${String(minListings)}` : null];
  const other: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (SETTING_SOURCE[key]) parts.push(`${SETTING_SOURCE[key]} ${String(value)} мин`);
    else other[key] = value;
  }
  return [...parts, plain(other)].filter(Boolean).join(" · ") || null;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Простые значения «ключ: значение»; даты — по-русски, вложенное — только в JSON. */
function plain(d: Record<string, unknown>): string | null {
  const parts = Object.entries(d)
    .filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))
    .map(([k, v]) => `${k}: ${typeof v === "boolean" ? yesNo(v) : typeof v === "string" && ISO.test(v) ? fmtDateTime(v) : String(v)}`);
  return parts.length ? parts.join(" · ") : null;
}

function ActionRow({ entry }: { entry: AdminAction }) {
  const [open, setOpen] = useState(false);
  const summary = detailsText(entry);
  const hasDetails = Object.keys(entry.details).length > 0;
  return (
    <li className="flex flex-col gap-1.5 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="text-body text-text-primary">{ACTIONS[entry.action] ?? <span className="font-mono">{entry.action}</span>}</span>
            <span className="min-w-0 truncate font-mono text-label text-text-secondary">{targetText(entry)}</span>
          </span>
          <span className="truncate text-caption text-text-secondary" title={summary ?? undefined}>
            {entry.actor ? entry.actor.displayName : <span className="italic">удалённый аккаунт</span>}
            {summary && <> · {summary}</>}
          </span>
        </div>
        <span className="shrink-0 text-caption text-text-secondary" title={fmtDateTime(entry.createdAt)}>
          {fmtAgo(entry.createdAt)}
        </span>
        {!hasDetails && <span aria-hidden className="size-6 shrink-0" />}
        {hasDetails && (
          <button
            type="button"
            aria-expanded={open}
            aria-label="Подробности"
            title="Подробности"
            onClick={() => setOpen((v) => !v)}
            className="-my-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon-default transition-colors hover:bg-bg-hover hover:text-icon-strong"
          >
            <ChevronRight aria-hidden size={14} className={open ? "rotate-90 transition-transform" : "transition-transform"} />
          </button>
        )}
      </div>
      {open && (
        <pre className="max-h-60 overflow-auto rounded-md bg-bg-app px-3 py-2 font-mono text-caption break-all whitespace-pre-wrap text-text-secondary">
          {JSON.stringify(entry.details, null, 2)}
        </pre>
      )}
    </li>
  );
}

function AdminActionsSection() {
  const [limit, setLimit] = useState(STEP);
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<AdminActionPage>("/v1/admin-actions", { limit, offset: 0 }), `admin-actions:${limit}`);
  return (
    <>
      <SectionHeader
        title="Журнал действий"
        description={data ? `Что меняли админы · всего записей: ${fmtNumber(data.total)}` : undefined}
        actions={<ReloadButton onClick={reload} loading={loading} />}
      />
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState icon={ScrollText} title="Журнал пуст">
            Здесь появится всё, что админы меняют в api-admin.
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <ul className="flex flex-col">
            {data.items.map((entry) => (
              <ActionRow key={entry.id} entry={entry} />
            ))}
          </ul>
        </Card>
      )}
      {data && data.items.length < data.total && (
        <div className="flex items-center justify-center">
          {limit < MAX ? (
            <Button variant="ghost" disabled={loading} onClick={() => setLimit((l) => Math.min(MAX, l + STEP))}>
              Показать ещё
            </Button>
          ) : (
            <span className="text-label text-text-secondary">Показаны последние {MAX} записей</span>
          )}
        </div>
      )}
    </>
  );
}

export const section: AdminSection = {
  id: "admin-actions",
  label: "Журнал действий",
  icon: ScrollText,
  order: 30,
  keywords: "журнал аудит история admin_actions",
  component: AdminActionsSection,
};
