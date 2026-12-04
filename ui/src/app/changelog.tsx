import { useEffect, useRef, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronLeft, ChevronRight, RefreshCw, ScrollText } from "lucide-react";
import { create } from "zustand";
import { Badge, Button, cx, Dialog, EmptyState, groupLabelClasses, Skeleton } from "@/design-system";
import type { ChangelogEntry } from "@/generated/ChangelogEntry";
import { ReleaseNotes } from "./release-notes";
import { APP_VERSION } from "./startup";
import { useUpdater } from "./updater";
import { inTauri } from "./window";

// История изменений: все выпущенные версии с описаниями (GET /v1/app/releases/windows-x86_64 через ядро,
// `updater_changelog`). Открывается из Настроек → «Обновления», из «Обновлено до X» и из Ctrl+K.

export type { ChangelogEntry };

type ChangelogState = {
  open: boolean;
  /** Выбранная версия; `null` — самая новая. */
  selected: string | null;
  entries: ChangelogEntry[] | null;
  error: string | null;
  loading: boolean;
};

export const useChangelog = create<ChangelogState>(() => ({ open: false, selected: null, entries: null, error: null, loading: false }));

/** В браузере (`pnpm dev`, без ядра) — для вёрстки и скриншотов. */
export const DEMO_CHANGELOG: ChangelogEntry[] = [
  {
    version: "0.9.0",
    publishedAt: "2026-12-04T09:55:00.000Z",
    mandatory: false,
    notes:
      "## Что нового\n\n**Профиль**\n- Внизу боковой панели появилась кнопка аккаунта: без входа — «Войти», после входа — ваш аватар, ник и состояние синхронизации.\n- В профиле: ваши закладки, история и билды; вклад в общие цены с уровнями от **Scroll of Wisdom** до **Mirror of Kalandra**.\n  - Вклад считается и без входа — при входе он перейдёт в аккаунт.\n\n**Хайдауты** (PoE 1 и PoE 2)\n- Новая вкладка «Данные → Хайдауты»: загружайте свои хайдауты и скачивайте общие.\n\n**Исправлено**\n- Список разделов в боковой панели прокручивается, если не помещается в окно.\n\nПодробнее — на [GitHub](https://github.com/Path-of-Exile-Manager/desktop-application-hub/releases).",
  },
  {
    version: "0.8.1",
    publishedAt: "2026-12-03T19:05:00.000Z",
    mandatory: false,
    notes:
      "## Что нового\n\n**Оценка редких вещей в Price check**\n- Редкие и волшебные вещи теперь оцениваются сами: приложение ищет похожие на сайте торговли — сначала по всем модам, если мало предложений — по главным.\n- Это 1–3 поиска с вашего адреса на проверку. Выключить: Настройки → «Price check».\n\n**RegEx путевых камней (PoE 2)**\n- «Вставить выражение»: готовая строка поиска разбирается в набор.",
  },
  {
    version: "0.8.0",
    publishedAt: "2026-12-03T15:17:00.000Z",
    mandatory: true,
    notes: "## Что нового\n\n**Цена билдов Path of Exile 2**\n- В «Билдах» PoE 2 появилось отслеживание цены, как в PoE 1.\n\n**Мелочи**\n- Лимит поисков в час общий для обеих игр.",
  },
  {
    version: "0.5.0",
    publishedAt: "2026-11-21T18:53:36.000Z",
    mandatory: false,
    notes: "## Что нового\n\n**Тайник — новая вкладка**\n- Сколько стоят ваши вкладки тайника в текущей лиге. Кука `POESESSID` хранится только у вас.",
  },
];

async function load() {
  if (!inTauri) {
    useChangelog.setState({ entries: DEMO_CHANGELOG, error: null, loading: false });
    return;
  }
  useChangelog.setState({ loading: true, error: null });
  try {
    const entries = await invoke<ChangelogEntry[]>("updater_changelog");
    useChangelog.setState({ entries, loading: false });
  } catch (e) {
    useChangelog.setState({ error: String(e), loading: false });
  }
}

/** Открыть историю изменений; `version` — сразу на этой версии. */
export function openChangelog(version?: string) {
  useChangelog.setState({ open: true, selected: version ?? null });
  void load();
}

function parseVersion(v: string): number[] {
  return v.split(".").map((x) => parseInt(x, 10) || 0);
}

function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

const monthYear = (iso: string) => {
  const text = new Date(iso).toLocaleDateString("ru-RU", { month: "long", year: "numeric" }).replace(/\s*г\.$/, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const dayMonth = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
const fullDate = (iso: string) => new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }).replace(/\s*г\.$/, "");

/** Метки версии относительно установленной: «установлена», «новая», «обязательная». */
function VersionBadges({ entry, current }: { entry: ChangelogEntry; current: string }) {
  const cmp = compareVersions(entry.version, current);
  return (
    <>
      {cmp === 0 && <Badge className="border-status-success-border bg-status-success-bg text-status-success-fg">установлена</Badge>}
      {cmp > 0 && <Badge className="border-accent-border bg-accent-subtle text-text-accent">новая</Badge>}
      {entry.mandatory && <Badge className="border-status-warning-border bg-status-warning-bg text-status-warning-fg">обязательная</Badge>}
    </>
  );
}

/** Окно «История изменений»: слева версии по месяцам, справа описание выбранной. Ставится один раз в корне. */
export function ChangelogDialog() {
  const { open, selected, entries, error, loading } = useChangelog();
  const current = useUpdater((u) => u.status?.currentVersion) ?? APP_VERSION;
  const listRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const index = entries ? Math.max(0, entries.findIndex((e) => e.version === selected)) : 0;
  const active = entries?.[index] ?? null;

  useEffect(() => {
    articleRef.current?.scrollTo({ top: 0 });
    listRef.current?.querySelector<HTMLElement>(`[data-version="${active?.version}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active?.version]);

  const select = (i: number) => {
    const entry = entries?.[i];
    if (entry) useChangelog.setState({ selected: entry.version });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      select(index + (e.key === "ArrowDown" ? 1 : -1));
      listRef.current?.querySelector<HTMLElement>(`[data-index="${index + (e.key === "ArrowDown" ? 1 : -1)}"]`)?.focus();
    }
  };

  let body;
  if (!entries) {
    body = error ? (
      <EmptyState
        icon={ScrollText}
        title="Историю не загрузить"
        action={
          <Button icon={RefreshCw} onClick={() => void load()}>
            Повторить
          </Button>
        }
      >
        {error}
      </EmptyState>
    ) : (
      <div className="flex flex-1 gap-4">
        <div className="flex w-56 flex-col gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-md" />
          ))}
        </div>
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
    );
  } else if (!entries.length || !active) {
    body = <EmptyState icon={ScrollText} title="Релизов пока нет" />;
  } else {
    let lastGroup = "";
    body = (
      <>
        <div ref={listRef} role="listbox" aria-label="Версии" onKeyDown={onKeyDown} className="flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto pr-1">
          {entries.map((entry, i) => {
            const group = monthYear(entry.publishedAt);
            const header = group !== lastGroup;
            lastGroup = group;
            const isActive = i === index;
            return (
              <div key={entry.version} className="flex flex-col">
                {header && <span className={cx(groupLabelClasses, "px-2.5 pt-2 pb-1")}>{group}</span>}
                <button
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  data-version={entry.version}
                  data-index={i}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => select(i)}
                  className={cx(
                    "flex flex-col items-start gap-0.5 rounded-md px-2.5 py-2 text-left transition-colors",
                    isActive ? "bg-bg-selected" : "hover:bg-bg-hover",
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className={cx("font-mono text-body", isActive ? "font-semibold text-text-primary" : "text-text-primary")}>{entry.version}</span>
                    <span className="text-caption text-text-secondary">{dayMonth(entry.publishedAt)}</span>
                  </span>
                  {(compareVersions(entry.version, current) >= 0 || entry.mandatory) && (
                    <span className="flex flex-wrap gap-1">
                      <VersionBadges entry={entry} current={current} />
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
        <article ref={articleRef} className="flex min-w-0 flex-1 flex-col overflow-y-auto rounded-lg border border-border-subtle bg-bg-surface">
          <header className="flex flex-col gap-1 border-b border-border-subtle px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-title-sm font-semibold text-text-primary">Версия {active.version}</h3>
              <VersionBadges entry={active} current={current} />
            </div>
            <p className="text-label text-text-secondary">Вышла {fullDate(active.publishedAt)}</p>
          </header>
          <div className="flex-1 px-5 py-4">
            <ReleaseNotes notes={active.notes} />
          </div>
          <footer className="flex justify-between gap-2 border-t border-border-subtle px-3 py-2">
            <Button variant="ghost" icon={ChevronLeft} disabled={index >= entries.length - 1} onClick={() => select(index + 1)}>
              {index < entries.length - 1 ? `Предыдущая · ${entries[index + 1].version}` : "Предыдущая"}
            </Button>
            <Button variant="ghost" disabled={index === 0} onClick={() => select(index - 1)}>
              {index > 0 ? `Следующая · ${entries[index - 1].version}` : "Следующая"}
              <ChevronRight aria-hidden className="size-4" />
            </Button>
          </footer>
        </article>
      </>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => useChangelog.setState({ open: o })}
      title={
        <span className="flex items-center gap-2">
          <ScrollText aria-hidden className="size-5 text-icon-accent" />
          История изменений
        </span>
      }
      description={`Что менялось в PoE | Manager от версии к версии · у вас ${current}${loading && entries ? " · обновляем…" : ""}`}
      className="w-230"
    >
      {/* 600 px, а в низком окне — сколько влезет под заголовком окна (весь диалог — до 85 % высоты). */}
      <div className="flex min-h-0 gap-4" style={{ height: "min(600px, calc(85vh - 120px))" }}>
        {body}
      </div>
    </Dialog>
  );
}
