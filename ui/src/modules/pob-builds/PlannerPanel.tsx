import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, FolderOpen, Gamepad2, Import, LoaderCircle, Map as MapIcon, Pencil, Trash2 } from "lucide-react";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  CardSection,
  Checkbox,
  cx,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  StatusBadge,
  toast,
} from "@/design-system";
import { useShell } from "@/app/store";
import { bySortKey, keyBetween, removeRecord, saveRecord, useRecords } from "@/app/user-data";
import { ConfirmDialog, fail, NameDialog } from "./dialogs";
import type { PobBuildRecord } from "./model";
import * as planner from "./planner";
import { activeStage, ascendancyLabel, PLANNER_COLLECTION, usePlanner, type FolderMode, type PlannerBuild, type ScanGroup } from "./planner";

// Планировщик игры PoE 2 во вкладке «Билды» (shared/docs/poe2-planner.md): билды планировщика
// слева, этапы выбранного справа; в папке игры — только текущий этап (или этапы) активного билда.

const NO_BUILDS: PlannerBuild[] = [];
const NO_KEYS: string[] = [];

/** Узлов дерева в файле этапа — порядок прохождения виден по нему. */
function passivesOf(file: string): number | null {
  try {
    const parsed = JSON.parse(file) as { passives?: unknown[] };
    return Array.isArray(parsed.passives) ? parsed.passives.length : null;
  } catch {
    return null;
  }
}

export function PlannerPanel({ library }: { library: PobBuildRecord[] }) {
  const records = useRecords<PlannerBuild>(PLANNER_COLLECTION);
  const builds = useMemo(() => [...(records ?? NO_BUILDS)].sort(bySortKey), [records]);
  const status = usePlanner((s) => s.status);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const selected = builds.find((b) => b.id === selectedId) ?? builds.find((b) => b.id === status?.activeBuildId) ?? builds[0];

  // Правка записи (этапы, персонаж) — ядро сверяет папку и подсказку сразу.
  useEffect(() => {
    if (records) void planner.refresh().catch(() => undefined);
  }, [records]);

  return (
    <Card className="min-h-0 flex-1">
      <CardHeader
        title={
          <span>
            Планировщик игры <span className="font-normal text-text-muted">{builds.length}</span>
          </span>
        }
        aside={
          <div className="flex items-center gap-2">
            <SegmentedControl<FolderMode>
              aria-label="Что лежит в папке игры"
              value={status?.mode ?? "single"}
              onValueChange={(mode) => void planner.configure({ mode }).catch(fail("Не сохранено"))}
              options={[
                { value: "single", label: "Один файл" },
                { value: "stages", label: "Этапы билда" },
              ]}
            />
            <IconButton icon={FolderOpen} label="Папка BuildPlanner" onClick={() => void planner.openFolder().catch(fail("Папка не открылась"))} />
            <Button icon={Import} onClick={() => setImporting(true)}>
              Импорт из папки{status?.foreignFiles ? ` · ${status.foreignFiles}` : ""}
            </Button>
          </div>
        }
      />
      {records === null ? null : builds.length === 0 ? (
        <EmptyState
          icon={MapIcon}
          title="Билдов планировщика пока нет"
          action={
            <Button icon={Import} onClick={() => setImporting(true)}>
              Импорт из папки игры
            </Button>
          }
          className="flex-1"
        >
          Сайты (mobalytics, maxroll) выгружают билд набором файлов .build для планировщика игры. Импорт заберёт их из папки BuildPlanner в приложение, а в папке останется только нужный этап.
        </EmptyState>
      ) : (
        <div className="flex min-h-0 flex-1">
          <ul className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-border-subtle">
            {builds.map((b) => {
              const linked = b.pobBuildId ? library.find((l) => l.id === b.pobBuildId) : null;
              const inGame = status?.activeBuildId === b.id;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(b.id)}
                    className={cx(
                      "flex w-full flex-col gap-0.5 border-b border-l-2 border-border-subtle px-3 py-2 text-left hover:bg-bg-hover",
                      selected?.id === b.id ? "border-l-accent-solid bg-accent-subtle" : "border-l-transparent",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-body font-medium text-text-primary">{b.name}</span>
                      {inGame && <Gamepad2 size={14} className="shrink-0 text-status-success-fg" aria-label="в папке игры" />}
                    </span>
                    <span className="truncate text-label text-text-secondary">
                      {activeStage(b)?.name} · {b.stages.length} этапов{linked ? ` · ${linked.name}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {selected && <PlannerDetail key={selected.id} build={selected} builds={builds} library={library} />}
        </div>
      )}
      {importing && <ImportDialog library={library} builds={builds} onClose={() => setImporting(false)} />}
    </Card>
  );
}

function PlannerDetail({ build, builds, library }: { build: PlannerBuild; builds: PlannerBuild[]; library: PobBuildRecord[] }) {
  const status = usePlanner((s) => s.status);
  const hotkey = useShell((s) => s.hotkeys.plannerNext ?? NO_KEYS);
  const [dialog, setDialog] = useState<{ kind: "rename" } | { kind: "rename-stage"; stageId: string } | { kind: "delete" } | null>(null);
  const inGame = status?.activeBuildId === build.id;
  const active = activeStage(build);
  const suggestion = status?.suggestion?.buildId === build.id ? status.suggestion : null;
  const save = (change: Partial<PlannerBuild>) => saveRecord(PLANNER_COLLECTION, { ...build, ...change }).then(() => undefined, fail("Не сохранено"));

  const pick = (stageId: string) => void planner.setStage(build.id, stageId).catch(fail("Этап не выбран"));
  const move = (index: number, to: number) => {
    const stages = [...build.stages];
    const [stage] = stages.splice(index, 1);
    stages.splice(to, 0, stage);
    void save({ stages });
  };
  const characters = status?.characters ?? [];
  const characterOptions = [
    { value: "none", label: "Не следить за уровнем" },
    ...(build.character && !characters.some((c) => c.name === build.character) ? [{ value: build.character, label: build.character }] : []),
    ...characters.map((c) => ({ value: c.name, label: `${c.name} · ${c.class}, ${c.level} ур.` })),
  ];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <CardSection className="flex shrink-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-body-lg font-semibold text-text-primary">{build.name}</h2>
          {inGame ? (
            <StatusBadge status="success">в папке игры</StatusBadge>
          ) : (
            <Button variant="primary" icon={Gamepad2} onClick={() => void planner.configure({ activeBuildId: build.id }).catch(fail("Не положено"))}>
              Положить в папку игры
            </Button>
          )}
          {inGame && (
            <Button variant="ghost" onClick={() => void planner.configure({ activeBuildId: null }).catch(fail("Не убрано"))}>
              Убрать из папки
            </Button>
          )}
          <IconButton icon={Pencil} label="Переименовать" onClick={() => setDialog({ kind: "rename" })} />
          <IconButton icon={Trash2} label="Удалить" onClick={() => setDialog({ kind: "delete" })} />
        </div>
        <p className="text-label text-text-secondary">
          {[build.author && `автор: ${build.author}`, ascendancyLabel(build.ascendancy), build.link && new URL(build.link).hostname].filter(Boolean).join(" · ")}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-label text-text-secondary">Билд библиотеки</span>
            <Select
              aria-label="Билд библиотеки"
              value={build.pobBuildId ?? "none"}
              onValueChange={(v) => void save({ pobBuildId: v === "none" ? null : v })}
              options={[{ value: "none", label: "Без привязки" }, ...library.map((l) => ({ value: l.id, label: l.name }))]}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-label text-text-secondary">Персонаж — подсказка следующего этапа по уровню</span>
            <Select aria-label="Персонаж" value={build.character ?? "none"} onValueChange={(v) => void save({ character: v === "none" ? null : v })} options={characterOptions} />
          </label>
        </div>
        {characters.length === 0 && (
          <p className="text-label text-text-muted">Персонажи появятся, как только в логе игры (Client.txt PoE 2) будет повышение уровня.</p>
        )}
        {suggestion && (
          <Banner
            status="info"
            title={`${suggestion.character} — ${suggestion.level} уровень: пора на «${suggestion.stageName}»`}
            actions={
              <>
                <Button variant="primary" onClick={() => pick(suggestion.stageId)}>
                  Переключить
                </Button>
                <Button variant="ghost" onClick={() => void planner.dismiss()}>
                  Не сейчас
                </Button>
              </>
            }
          />
        )}
      </CardSection>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ol className="flex flex-col">
          {build.stages.map((stage, i) => {
            const current = stage.id === active?.id;
            const passives = passivesOf(stage.file);
            return (
              <li key={stage.id} className={cx("flex items-center gap-2 border-b border-border-subtle px-card-padding-x py-1.5", current && "bg-accent-subtle")}>
                <button
                  type="button"
                  onClick={() => pick(stage.id)}
                  aria-pressed={current}
                  title={current ? "Текущий этап" : "Сделать текущим"}
                  className={cx(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border",
                    current ? "border-accent-solid bg-accent-solid text-text-on-accent" : "border-border-strong text-transparent hover:text-text-muted",
                  )}
                >
                  <Check size={14} aria-hidden />
                </button>
                <span className="w-6 shrink-0 text-right font-mono text-label text-text-muted">{i + 1}</span>
                <button type="button" onClick={() => pick(stage.id)} className="min-w-0 flex-1 truncate text-left text-body text-text-primary">
                  {stage.name}
                </button>
                {passives !== null && <span className="shrink-0 font-mono text-label text-text-muted">{passives} узл.</span>}
                <label className="flex shrink-0 items-center gap-1 text-label text-text-secondary" title="С какого уровня этап (подсказка по логу)">
                  с ур.
                  <LevelInput value={stage.minLevel} onChange={(minLevel) => void save({ stages: build.stages.map((s) => (s.id === stage.id ? { ...s, minLevel } : s)) })} />
                </label>
                <IconButton icon={ArrowUp} label="Выше" disabled={i === 0} onClick={() => move(i, i - 1)} className="size-7" iconSize={14} />
                <IconButton icon={ArrowDown} label="Ниже" disabled={i === build.stages.length - 1} onClick={() => move(i, i + 1)} className="size-7" iconSize={14} />
                <IconButton icon={Pencil} label="Переименовать этап" onClick={() => setDialog({ kind: "rename-stage", stageId: stage.id })} className="size-7" iconSize={14} />
                <IconButton
                  icon={Trash2}
                  label="Удалить этап"
                  disabled={build.stages.length === 1}
                  onClick={() =>
                    void save({
                      stages: build.stages.filter((s) => s.id !== stage.id),
                      activeStageId: build.activeStageId === stage.id ? null : build.activeStageId,
                    })
                  }
                  className="size-7"
                  iconSize={14}
                />
              </li>
            );
          })}
        </ol>
        <p className="px-card-padding-x py-3 text-label text-text-secondary">
          {status?.mode === "stages"
            ? "В папке игры — все этапы этого билда: выбирайте этап в планировщике игры."
            : "В папке игры — один файл с текущим этапом. После переключения откройте дерево пассивных умений заново."}{" "}
          {hotkey.length > 0 ? `Следующий этап из игры — ${hotkey.join("+")}.` : "Клавишу «следующий этап» можно назначить в Настройках."}
        </p>
      </div>
      {dialog?.kind === "rename" && (
        <NameDialog title="Переименовать билд планировщика" label="Название" initial={build.name} max={150} onClose={() => setDialog(null)} onSave={(name) => save({ name })} />
      )}
      {dialog?.kind === "rename-stage" && (
        <NameDialog
          title="Переименовать этап"
          label="Название этапа"
          initial={build.stages.find((s) => s.id === dialog.stageId)?.name ?? ""}
          max={150}
          onClose={() => setDialog(null)}
          onSave={(name) => save({ stages: build.stages.map((s) => (s.id === dialog.stageId ? { ...s, name } : s)) })}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title="Удалить билд планировщика?"
          text={`«${build.name}» и ${build.stages.length} этапов удалятся из приложения${status?.activeBuildId === build.id ? ", файл в папке игры уберётся" : ""}. Копия исходных файлов импорта осталась в папке данных приложения.`}
          action="Удалить"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            if (status?.activeBuildId === build.id) {
              const next = builds.find((b) => b.id !== build.id);
              await planner.configure({ activeBuildId: next?.id ?? null });
            }
            await removeRecord(PLANNER_COLLECTION, build.id);
          }}
        />
      )}
    </div>
  );
}

function LevelInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value?.toString() ?? "");
  useEffect(() => setText(value?.toString() ?? ""), [value]);
  const commit = () => {
    const n = Number(text.trim());
    const next = text.trim() === "" ? null : Number.isInteger(n) && n >= 1 && n <= 100 ? n : value;
    setText(next?.toString() ?? "");
    if (next !== value) onChange(next);
  };
  return (
    <Input
      aria-label="С какого уровня"
      inputMode="numeric"
      value={text}
      placeholder="—"
      onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className="h-7 w-12 px-1.5 text-center font-mono"
    />
  );
}

type Pick = { checked: boolean; name: string; pobBuildId: string | null };

function ImportDialog({ library, builds, onClose }: { library: PobBuildRecord[]; builds: PlannerBuild[]; onClose: () => void }) {
  const [groups, setGroups] = useState<ScanGroup[] | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    planner.scan().then(
      (found) => {
        setGroups(found);
        setPicks(found.map((g) => ({ checked: true, name: g.name, pobBuildId: guessLink(g, library) })));
      },
      (e: unknown) => setError(String(e)),
    );
  }, [library]);

  const chosen = (groups ?? []).map((g, i) => ({ group: g, pick: picks[i] })).filter((x) => x.pick?.checked && x.pick.name.trim());
  const files = chosen.reduce((n, x) => n + x.group.stages.length, 0);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      let last = builds.at(-1)?.sortKey ?? null;
      const keys: string[] = [];
      for (let i = 0; i < chosen.length; i++) {
        last = await keyBetween(last, null);
        keys.push(last);
      }
      const ids = await planner.importGroups(
        chosen.map(({ group, pick }) => ({ name: pick.name.trim(), files: group.stages.map((s) => s.fileName), pobBuildId: pick.pobBuildId })),
        keys,
      );
      toast({ status: "success", title: `Забрано билдов: ${ids.length}`, description: `${files} файлов теперь в приложении; копия — в папке данных приложения.` });
      onClose();
    } catch (e) {
      setBusy(false);
      setError(String(e));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Импорт из папки игры"
      description="Файлы .build из папки BuildPlanner, сложенные по билдам. Отмеченные уйдут из папки в приложение (копия остаётся в папке данных приложения)."
      className="w-170"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button variant="primary" icon={busy ? LoaderCircle : Import} disabled={busy || chosen.length === 0} onClick={() => void submit()}>
            Забрать {files} файлов
          </Button>
        </>
      }
    >
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        {error && <p className="text-label text-status-danger-fg">{error}</p>}
        {groups === null ? (
          <p className="text-body text-text-secondary">Читаем папку…</p>
        ) : groups.length === 0 ? (
          <p className="text-body text-text-secondary">В папке BuildPlanner нет файлов .build, которые ещё не в приложении.</p>
        ) : (
          groups.map((g, i) => {
            const pick = picks[i];
            const set = (change: Partial<Pick>) => setPicks((all) => all.map((p, j) => (j === i ? { ...p, ...change } : p)));
            return (
              <div key={i} className="flex flex-col gap-2 rounded-lg border border-border-subtle p-3">
                <div className="flex items-center gap-2">
                  <Checkbox checked={pick?.checked ?? false} onCheckedChange={(checked) => set({ checked })} aria-label="Забрать" />
                  <Input value={pick?.name ?? ""} maxLength={150} onChange={(e) => set({ name: e.target.value })} aria-label="Название билда" className="flex-1" />
                  <Badge>{g.stages.length} этапов</Badge>
                </div>
                <p className="text-label text-text-secondary">{[g.author, ascendancyLabel(g.ascendancy), g.link && new URL(g.link).hostname].filter(Boolean).join(" · ")}</p>
                <Select
                  aria-label="Привязать к билду библиотеки"
                  value={pick?.pobBuildId ?? "none"}
                  onValueChange={(v) => set({ pobBuildId: v === "none" ? null : v })}
                  options={[{ value: "none", label: "Без привязки к билду библиотеки" }, ...library.map((l) => ({ value: l.id, label: `Билд: ${l.name}` }))]}
                />
                <ol className="flex flex-col text-label text-text-secondary">
                  {g.stages.map((s, j) => (
                    <li key={s.fileName} className="flex gap-2">
                      <span className="w-5 text-right font-mono text-text-muted">{j + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-text-primary">{s.name}</span>
                      {s.minLevel !== null && <span className="font-mono">с {s.minLevel} ур.</span>}
                      <span className="font-mono">{s.passives} узл.</span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })
        )}
      </div>
    </Dialog>
  );
}

/** Билд библиотеки с тем же восхождением и похожим названием — подсказка привязки. */
function guessLink(group: ScanGroup, library: PobBuildRecord[]): string | null {
  const words = group.name.toLowerCase().split(/[^a-zа-яё0-9]+/).filter((w) => w.length > 3);
  const best = library
    .map((l) => ({ id: l.id, score: words.filter((w) => l.name.toLowerCase().includes(w)).length }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)[0];
  return best?.id ?? null;
}

/** Этапы планировщика у экрана билда библиотеки: текущий этап и переключение. */
export function PlannerBar({ record }: { record: PobBuildRecord }) {
  const records = useRecords<PlannerBuild>(PLANNER_COLLECTION);
  const status = usePlanner((s) => s.status);
  const linked = (records ?? NO_BUILDS).filter((b) => b.pobBuildId === record.id);
  const [confirm, setConfirm] = useState(false);
  if (linked.length === 0) return null;
  return (
    <>
      {linked.map((b) => {
        const inGame = status?.activeBuildId === b.id;
        return (
          <Card key={b.id} className="shrink-0 flex-row flex-wrap items-center gap-3 px-card-padding-x py-2">
            <MapIcon size={16} className="text-icon-default" aria-hidden />
            <span className="text-body text-text-secondary">Планировщик игры</span>
            <span className="min-w-0 truncate text-body font-medium text-text-primary">{b.name}</span>
            <Select
              aria-label="Этап планировщика"
              value={activeStage(b)?.id ?? ""}
              onValueChange={(stageId) => void planner.setStage(b.id, stageId).catch(fail("Этап не выбран"))}
              options={b.stages.map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.name}` }))}
              className="w-64"
            />
            {inGame ? (
              <StatusBadge status="success">в папке игры</StatusBadge>
            ) : (
              <Button icon={Gamepad2} onClick={() => setConfirm(true)}>
                Положить в папку игры
              </Button>
            )}
            {confirm && (
              <Dialog
                open
                onOpenChange={(open) => !open && setConfirm(false)}
                title="Положить в папку игры?"
                description={`В папке BuildPlanner окажется «${b.name}» вместо ${status?.activeBuildId ? "другого билда" : "пустоты"}.`}
                footer={
                  <>
                    <Button variant="ghost" onClick={() => setConfirm(false)}>
                      Отмена
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => {
                        setConfirm(false);
                        void planner.configure({ activeBuildId: b.id }).catch(fail("Не положено"));
                      }}
                    >
                      Положить
                    </Button>
                  </>
                }
              />
            )}
          </Card>
        );
      })}
    </>
  );
}
