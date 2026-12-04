import { useCallback, useEffect, useState } from "react";
import { Check, Download, ExternalLink, FolderOpen, LoaderCircle, Monitor, RefreshCw, TriangleAlert } from "lucide-react";
import { Badge, Banner, Button, Card, CardHeader, CardSection, Checkbox, Dialog, EmptyState, Page, Select, StatusBadge, Switch, toast } from "@/design-system";
import { useCurrentGame } from "@/app/current-game";
import { inTauri } from "@/app/window";
import * as api from "./api";
import type { LootFilterStatus, PlanEntry } from "./api";

// Лут-фильтр NeverSink (shared/docs/loot-filter.md): версия в папке игры и последняя, стиль,
// автообновление. Файлы — 7 уровней строгости выбранного стиля под именами NeverSink.

const fail = (title: string) => (e: unknown) => toast({ status: "danger", title, description: String(e) });

function formatDate(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "—";
}

/** Текст релиза (Markdown) — читаемым текстом: без значков-картинок, ссылки — их текстом. */
function plainNotes(markdown: string): string {
  return markdown
    .split(/\r?\n/)
    .filter((line) => !line.includes("![") && !/^\s*-{3,}\s*$/.test(line))
    .map((line) =>
      line
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/^#+\s*/, "")
        .replace(/^\s*[-*]\s+/, "• ")
        .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, "$1"),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** «Customsounds» → «Custom sounds»: имя папки стиля у NeverSink слитное. */
function styleLabel(id: string, name: string): string {
  if (id === "default") return "Стандартный";
  if (id === "customsounds") return "Custom sounds (свои звуки)";
  return name;
}

export function LootFilterPage() {
  const game = useCurrentGame();
  const [state, setState] = useState<LootFilterStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirm, setConfirm] = useState<PlanEntry[] | null>(null);

  const refresh = useCallback(() => {
    setChecking(true);
    api.check(game).then(setState, fail("Не проверено")).finally(() => setChecking(false));
  }, [game]);

  useEffect(() => {
    if (!inTauri) return;
    setState(null);
    void api.status(game).then(setState);
    refresh();
  }, [game, refresh]);

  const runInstall = (confirmed: string[]) => {
    setInstalling(true);
    api
      .install(game, confirmed)
      .then(
        (result) => {
          toast({
            status: result.skipped.length ? "warning" : "success",
            title: `Фильтр ${result.version} установлен`,
            description: [
              `Записано файлов: ${result.written.length}${result.removed.length ? `, удалено старых: ${result.removed.length}` : ""}.`,
              result.skipped.length ? `Не тронуты: ${result.skipped.map((s) => `${s.name} (${s.reason})`).join(", ")}.` : null,
              api.RELOAD_HINT,
            ]
              .filter(Boolean)
              .join(" "),
          });
          return api.status(game).then(setState);
        },
        fail("Фильтр не установлен"),
      )
      .finally(() => setInstalling(false));
  };

  /** Сначала план: есть чужие или изменённые файлы — спросить, иначе ставить сразу. */
  const startInstall = () => {
    setInstalling(true);
    api.plan(game).then(
      (entries) => {
        setInstalling(false);
        const asks = entries.filter((e) => e.action === "confirm");
        if (asks.length) setConfirm(entries);
        else runInstall([]);
      },
      (e: unknown) => {
        setInstalling(false);
        fail("Фильтр не установлен")(e);
      },
    );
  };

  if (!inTauri) {
    return (
      <Page title="Лут-фильтр">
        <EmptyState icon={Monitor} title="Доступно в приложении">
          В браузере нет ядра приложения — откройте вкладку в poe-manager.
        </EmptyState>
      </Page>
    );
  }

  const latest = state?.latest ?? null;
  const installed = state?.installedVersion ?? null;
  const styleId = state?.style ?? "default";
  const upToDate = !!installed && !!latest && !state?.updateAvailable;
  const busy = installing || checking;
  // Какие-то файлы стиля не наши (пропущены или изменены) — их можно заменить с согласия.
  const incomplete = !!state?.files.some((f) => !f.ours);

  return (
    <Page
      title="Лут-фильтр"
      subtitle={`NeverSink · ${game === "poe2" ? "Path of Exile 2" : "Path of Exile"}`}
      actions={
        <>
          <Button icon={FolderOpen} onClick={() => void api.openFolder(game).catch(fail("Папка не открылась"))}>
            Папка игры
          </Button>
          <Button icon={checking ? LoaderCircle : RefreshCw} disabled={busy} onClick={refresh}>
            Проверить
          </Button>
        </>
      }
    >
      {state?.error && (
        <Banner status="warning" title="Не удалось проверить версию">
          {state.error}
        </Banner>
      )}
      {state?.activeOnline && (
        <Banner status="info" title="В игре выбран онлайн-фильтр с сайта">
          Его приложение не обновляет (нужен вход в аккаунт GGG). Чтобы фильтр обновлялся сам, выберите в игре файл NeverSink: Настройки → Интерфейс → фильтр предметов.
        </Banner>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
          <Card className="shrink-0">
            <CardHeader
              title="Версия"
              aside={
                !state ? null : !installed ? (
                  <StatusBadge status="info">не установлен</StatusBadge>
                ) : upToDate ? (
                  <StatusBadge status="success">актуальный</StatusBadge>
                ) : (
                  <StatusBadge status="warning">есть обновление</StatusBadge>
                )
              }
            />
            <CardSection className="flex flex-col gap-3">
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-body">
                <dt className="text-text-secondary">Установлена</dt>
                <dd className="font-mono text-text-primary">
                  {installed ? `${installed} · ${styleLabel(state?.installedStyle ?? "default", state?.installedStyle ?? "")}` : "—"}
                </dd>
                <dt className="text-text-secondary">Последняя</dt>
                <dd className="font-mono text-text-primary">{latest ? `${latest.version} · ${formatDate(latest.publishedAt)}` : checking ? "проверяем…" : "—"}</dd>
              </dl>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-label text-text-secondary">
                  Стиль
                  <Select
                    aria-label="Стиль фильтра"
                    value={styleId}
                    onValueChange={(style) => void api.configure(game, { style }).then(setState)}
                    options={(latest?.styles ?? [{ id: "default", name: "Default", files: [] }]).map((s) => ({ value: s.id, label: styleLabel(s.id, s.name) }))}
                    className="w-64"
                  />
                </label>
                <Button variant="primary" icon={installing ? LoaderCircle : Download} disabled={busy || !latest || (upToDate && !incomplete)} onClick={startInstall}>
                  {!installed ? "Установить" : !upToDate ? "Обновить сейчас" : incomplete ? "Заменить остальные файлы" : "Установлен"}
                </Button>
              </div>
              {installed && state && state.installedStyle !== styleId && (
                <p className="text-label text-status-warning-fg">
                  У другого стиля другие имена файлов: после установки выберите фильтр в игре заново. Файлы прежнего стиля, поставленные приложением, удалятся.
                </p>
              )}
              <Switch
                checked={state?.autoUpdate ?? true}
                onCheckedChange={(autoUpdate) => void api.configure(game, { autoUpdate }).then(setState)}
                label="Обновлять само — проверка при запуске и раз в 3 часа"
              />
              <p className="text-label text-text-secondary">
                Ставятся 7 уровней строгости под именами NeverSink — выбранный в игре фильтр остаётся выбранным. Файл, который вы изменили, и фильтры с другими именами приложение не трогает. {api.RELOAD_HINT}
              </p>
            </CardSection>
          </Card>

          <Card className="shrink-0">
            <CardHeader title="Файлы в папке игры" aside={<span className="truncate text-label text-text-secondary">{state?.folder}</span>} />
            <CardSection className="flex flex-col">
              {(state?.files ?? []).map((f) => (
                <div key={f.name} className="flex items-center gap-2 border-b border-border-subtle py-1.5 text-body last:border-b-0" title={f.name}>
                  <span className="min-w-0 flex-1 truncate font-mono text-text-primary">{f.strictness ?? f.name}</span>
                  {f.active && <Badge>выбран в игре</Badge>}
                  {f.present && <span className="shrink-0 font-mono text-label text-text-secondary">{f.version ?? "?"}</span>}
                  {f.modified ? (
                    <StatusBadge status="warning">изменён вручную</StatusBadge>
                  ) : f.ours ? (
                    <Check size={16} className="shrink-0 text-status-success-fg" aria-label="поставлен приложением" />
                  ) : f.present ? (
                    <StatusBadge status="info">поставлен не приложением</StatusBadge>
                  ) : (
                    <span className="text-label text-text-secondary">нет файла</span>
                  )}
                </div>
              ))}
              {state && state.otherFilters.length > 0 && (
                <p className="mt-2 text-label text-text-secondary">Другие фильтры в папке (не трогаем): {state.otherFilters.join(", ")}</p>
              )}
              {state?.activeFilter && !state.activeOnline && !state.files.some((f) => f.active) && (
                <p className="mt-1 text-label text-text-secondary">В игре выбран: {state.activeFilter}</p>
              )}
            </CardSection>
          </Card>

          <Card className="shrink-0">
            <CardSection className="flex items-center justify-between gap-3">
              <p className="text-label text-text-secondary">Свои правила, цвета и звуки — на FilterBlade: такой фильтр сохраняется под своим именем, приложение его не трогает.</p>
              <Button icon={ExternalLink} onClick={() => void api.openFilterBlade(game).catch(fail("Ссылка не открылась"))}>
                FilterBlade
              </Button>
            </CardSection>
          </Card>
        </div>

        <Card className="flex min-h-0 flex-col">
          <CardHeader title={latest ? `Что нового в ${latest.version}` : "Что нового"} />
          <CardSection className="min-h-0 flex-1 overflow-y-auto">
            {latest ? (
              <>
                <p className="mb-2 text-body font-semibold text-text-primary">{latest.name}</p>
                <div className="whitespace-pre-wrap text-label text-text-secondary">{plainNotes(latest.notes) || "Описания нет."}</div>
              </>
            ) : (
              <p className="text-body text-text-secondary">{checking ? "Проверяем…" : "Нет данных о версии."}</p>
            )}
          </CardSection>
        </Card>
      </div>

      {confirm && (
        <ConfirmDialog
          entries={confirm}
          onClose={() => setConfirm(null)}
          onConfirm={(names) => {
            setConfirm(null);
            runInstall(names);
          }}
        />
      )}
    </Page>
  );
}

function ConfirmDialog({ entries, onClose, onConfirm }: { entries: PlanEntry[]; onClose: () => void; onConfirm: (names: string[]) => void }) {
  const asks = entries.filter((e) => e.action === "confirm");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(asks.filter((e) => e.neversink && !e.modified).map((e) => e.name)));
  const writes = entries.filter((e) => e.action === "write").length;
  const toggle = (name: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Заменить файлы в папке игры?"
      description="Эти файлы уже лежат в папке, но их ставило не приложение (или их меняли). Отмеченные заменятся новой версией, остальные останутся как есть."
      className="w-150"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button variant="primary" icon={Download} onClick={() => onConfirm([...chosen])}>
            Установить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {asks.map((e) => (
          <div key={e.name} className="flex items-center gap-2">
            <Checkbox checked={chosen.has(e.name)} onCheckedChange={(on) => toggle(e.name, on)} label={e.name} />
            <span className="ml-auto shrink-0 text-label text-text-secondary">
              {e.modified ? "изменён вручную" : e.neversink ? `NeverSink ${e.currentVersion ?? ""}`.trim() : "не NeverSink"}
            </span>
            {e.modified && <TriangleAlert size={14} className="shrink-0 text-status-warning-fg" aria-hidden />}
          </div>
        ))}
        {writes > 0 && <p className="text-label text-text-secondary">Новых файлов: {writes}.</p>}
      </div>
    </Dialog>
  );
}
