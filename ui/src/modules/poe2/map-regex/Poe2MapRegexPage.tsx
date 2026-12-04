import { useEffect, useMemo, useState } from "react";
import { Check, ClipboardCopy, ClipboardPaste, CloudDownload, Copy, Ellipsis, Import, LoaderCircle, Monitor, Pencil, Plus, RefreshCw, SearchX, Trash2, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { AffixBadge, Badge, Button, Card, CardHeader, Checkbox, EmptyState, IconButton, Input, Menu, Page, SearchInput, SegmentedControl, Select, cx, toast } from "@/design-system";
import { checkDatasetNow, usePoe2Dataset } from "@/app/dataset";
import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "@/app/window";
import { EXPRESSION_MAX, NUMBER_MAX, NUMBER_MIN } from "@/modules/map-regex/regex";
import { ConfirmDialog, PresetDialog } from "@/modules/map-regex/dialogs";
import {
  buildExpression,
  indexFor,
  modText,
  propertyLabel,
  SCOPE_LABEL,
  TIER_MAX,
  TIER_MIN,
  type BlockKind,
  type ExpressionIssue,
  type GameLang,
  type Inclusion,
  type ModChoice,
  type Poe2MapMod,
  type Poe2MapProperty,
  type Poe2MapRegexPreset,
  type Poe2MapScope,
  type Poe2MapSearch,
  type Poe2SearchIndex,
  type WantMode,
} from "./model";
import { exportPoe2Presets } from "./backup";
import { ImportExpressionDialog, ImportPresetsDialog } from "./dialogs";
import { applyParsed, type Poe2ParsedExpression } from "./parse";
import { activePresetOf, createPreset, deletePreset, importPresets, updatePreset, useActivePreset, usePoe2Presets, usePoe2RegexView, usePresetsSync, useScopePresets } from "./store";

// RegEx путевых камней и табличек PoE2 (shared/docs/poe2-research.md, P6): та же вкладка «RegEx
// карт», в режиме PoE 2. Наборы — по области (камни или таблички), выражение — как у карт PoE1.

const LANGS: { value: GameLang; label: string }[] = [
  { value: "RU", label: "RU" },
  { value: "EN", label: "EN" },
];
const SCOPES: { value: Poe2MapScope; label: string }[] = [
  { value: "WAYSTONE", label: SCOPE_LABEL.WAYSTONE },
  { value: "TABLET", label: SCOPE_LABEL.TABLET },
];
const WANT_MODES: { value: WantMode; label: string }[] = [
  { value: "ANY", label: "Любой" },
  { value: "ALL", label: "Все" },
];
const FLAG_OPTIONS = [
  { value: "ANY", label: "Любые" },
  { value: "INCLUDE", label: "Только" },
  { value: "EXCLUDE", label: "Кроме" },
];
const INCLUSIONS = [
  { value: "INCLUDE", label: "Только" },
  { value: "EXCLUDE", label: "Кроме" },
];

const PART_CLASS: Record<BlockKind, string> = {
  avoid: "text-status-danger-fg",
  want: "text-text-accent",
  number: "text-game-rarity-magic",
  "flag-include": "text-status-success-fg",
  "flag-exclude": "text-status-warning-fg",
};

type SearchState = { status: "loading" } | { status: "ready"; data: Poe2MapSearch } | { status: "missing" } | { status: "error"; message: string } | { status: "unavailable" };

/** `map-search.json` текущего набора PoE2; перечитывается при смене набора. */
function usePoe2MapSearch(): SearchState {
  const ready = usePoe2Dataset((s) => s.status?.state === "ready");
  const datasetId = usePoe2Dataset((s) => s.status?.datasetId ?? null);
  const [state, setState] = useState<SearchState>(inTauri ? { status: "loading" } : { status: "unavailable" });
  useEffect(() => {
    if (!inTauri || !ready || !datasetId) return;
    let cancelled = false;
    invoke<Poe2MapSearch | null>("poe2_catalog_map_search").then(
      (data) => !cancelled && setState(data ? { status: "ready", data } : { status: "missing" }),
      (error: unknown) => !cancelled && setState({ status: "error", message: String(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [ready, datasetId]);
  return state;
}

type Dialog = { kind: "new" } | { kind: "rename" } | { kind: "delete" } | { kind: "import" } | { kind: "import-presets" } | null;

export function Poe2MapRegexPage() {
  usePresetsSync();
  const search = usePoe2MapSearch();
  const scope = usePoe2RegexView((s) => s.scope);
  const setScope = usePoe2RegexView((s) => s.setScope);
  const setActive = usePoe2RegexView((s) => s.setActive);
  const presets = useScopePresets(scope);
  const preset = useActivePreset(scope);
  const [dialog, setDialog] = useState<Dialog>(null);

  const indexes = useMemo(() => (search.status === "ready" ? { WAYSTONE: indexFor(search.data, "WAYSTONE"), TABLET: indexFor(search.data, "TABLET") } : null), [search]);
  const index = indexes?.[scope] ?? null;
  const allPresets = usePoe2Presets((s) => s.presets);
  const expression = useMemo(() => (index ? buildExpression(preset, index) : null), [preset, index]);
  const change = (fn: (p: Poe2MapRegexPreset) => Poe2MapRegexPreset) => updatePreset(preset, fn);
  const toggle = (choice: ModChoice) => (id: string) =>
    change((p) => {
      const mods = { ...p.mods };
      if (mods[id] === choice) delete mods[id];
      else mods[id] = choice;
      return { ...p, mods };
    });
  const clearSide = (choice: ModChoice) => change((p) => ({ ...p, mods: Object.fromEntries(Object.entries(p.mods).filter(([, c]) => c !== choice)) }));

  const copy = async () => {
    if (!expression?.text) return;
    try {
      await navigator.clipboard.writeText(expression.text);
      toast(expression.text.length > EXPRESSION_MAX ? { status: "warning", title: "Скопировано", description: "Строка длиннее 250 символов — игра её обрежет." } : { status: "success", title: "Скопировано в буфер обмена" });
    } catch (e) {
      toast({ status: "danger", title: "Не удалось скопировать", description: String(e) });
    }
  };

  // Распознанное — в набор той области, для которой строка (вкладка переключается).
  const applyExpression = (parsed: Poe2ParsedExpression) => {
    if (parsed.scope !== scope) setScope(parsed.scope);
    updatePreset(activePresetOf(parsed.scope), (p) => applyParsed(p, parsed));
    toast({ status: "success", title: "Выражение разобрано", description: `Узнано частей: ${parsed.recognized}${parsed.unmatched.length ? `, не узнано: ${parsed.unmatched.length}` : ""}.` });
  };
  const exportAll = async () => {
    if (!allPresets?.length) return;
    try {
      await navigator.clipboard.writeText(exportPoe2Presets(allPresets));
      toast({ status: "success", title: "Наборы скопированы", description: `${allPresets.length} шт. — вставьте в «Импорт наборов» на другом компьютере или сохраните в файл.` });
    } catch (e) {
      toast({ status: "danger", title: "Не удалось скопировать", description: String(e) });
    }
  };
  const menu = [
    { label: "Вставить выражение…", icon: ClipboardPaste, onSelect: () => setDialog({ kind: "import" }) },
    { label: "Импорт наборов…", icon: Import, onSelect: () => setDialog({ kind: "import-presets" }) },
    { label: "Экспорт наборов", icon: ClipboardCopy, disabled: !allPresets?.length, onSelect: () => void exportAll() },
  ];

  const saved = presets.some((p) => p.id === preset.id);
  const presetOptions = (saved ? presets : [preset, ...presets]).map((p) => ({ value: p.id, label: p.name }));

  return (
    <Page
      title="RegEx путевых камней"
      subtitle="Моды путевых камней и табличек → строка поиска во вкладке сундука"
      actions={
        <>
          <SegmentedControl aria-label="Что ищем" value={scope} onValueChange={setScope} options={SCOPES} />
          <SegmentedControl aria-label="Язык клиента игры" value={preset.lang} onValueChange={(lang) => change((p) => ({ ...p, lang }))} options={LANGS} />
        </>
      }
    >
      {search.status === "ready" && index && expression ? (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span className="text-label text-text-secondary">Набор</span>
            <Select aria-label="Набор" value={preset.id} onValueChange={(id) => setActive(scope, id)} options={presetOptions} className="h-8 w-56" />
            <IconButton icon={Plus} label="Новый набор" onClick={() => setDialog({ kind: "new" })} />
            <IconButton icon={Pencil} label="Переименовать" disabled={!saved} onClick={() => setDialog({ kind: "rename" })} />
            <IconButton icon={Trash2} label="Удалить набор" disabled={!saved} onClick={() => setDialog({ kind: "delete" })} />
            <Menu align="start" items={menu} trigger={<IconButton icon={Ellipsis} label="Вставить выражение, импорт и экспорт наборов" />} />
          </div>

          <ExpressionCard text={expression.text} parts={expression.parts} issues={expression.issues} index={index} lang={preset.lang} onCopy={() => void copy()} />

          <Options preset={preset} index={index} onChange={change} />

          <div className="grid min-h-[28rem] flex-1 grid-cols-2 gap-4">
            <ModColumn side="AVOID" title="Исключить" preset={preset} index={index} onToggle={toggle("AVOID")} onClear={() => clearSide("AVOID")} />
            <ModColumn
              side="WANT"
              title="Нужные"
              preset={preset}
              index={index}
              onToggle={toggle("WANT")}
              onClear={() => clearSide("WANT")}
              aside={<SegmentedControl aria-label="Нужные моды" value={preset.wantMode} onValueChange={(wantMode) => change((p) => ({ ...p, wantMode }))} options={WANT_MODES} />}
            />
          </div>
        </>
      ) : (
        <Placeholder state={search} />
      )}

      {dialog?.kind === "new" && (
        <PresetDialog
          name={null}
          onClose={() => setDialog(null)}
          onSave={(name) => {
            setDialog(null);
            createPreset(name, preset.lang, scope).catch((e: unknown) => toast({ status: "danger", title: "Набор не создан", description: String(e) }));
          }}
        />
      )}
      {dialog?.kind === "rename" && (
        <PresetDialog
          name={preset.name}
          onClose={() => setDialog(null)}
          onSave={(name) => {
            setDialog(null);
            change((p) => ({ ...p, name }));
          }}
        />
      )}
      {dialog?.kind === "import" && indexes && <ImportExpressionDialog preset={preset} indexes={indexes} onApply={applyExpression} onClose={() => setDialog(null)} />}
      {dialog?.kind === "import-presets" && (
        <ImportPresetsDialog
          existing={allPresets?.length ?? 0}
          onClose={() => setDialog(null)}
          onImport={(backup, replace) =>
            void importPresets(backup.presets, replace).then(
              (n) => toast({ status: "success", title: `Импортировано наборов: ${n}` }),
              (e: unknown) => toast({ status: "danger", title: "Наборы не импортированы", description: String(e) }),
            )
          }
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title={`Удалить набор «${preset.name}»?`}
          description="Набор удалится и на других устройствах аккаунта."
          confirmLabel="Удалить"
          onClose={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            deletePreset(preset).catch((e: unknown) => toast({ status: "danger", title: "Набор не удалён", description: String(e) }));
          }}
        />
      )}
    </Page>
  );
}

function ExpressionCard({ text, parts, issues, index, lang, onCopy }: { text: string; parts: { text: string; kind: BlockKind }[]; issues: ExpressionIssue[]; index: Poe2SearchIndex; lang: GameLang; onCopy: () => void }) {
  const tone = text.length > EXPRESSION_MAX ? "text-status-danger-fg font-semibold" : text.length >= EXPRESSION_MAX * 0.8 ? "text-status-warning-fg" : "text-text-secondary";
  const label = (id: string) => {
    const mod = index.modById.get(id);
    if (mod) return modText(mod, lang);
    const property = index.propertyById.get(id);
    return property ? propertyLabel(property, lang) : id;
  };
  return (
    <Card className="shrink-0">
      <CardHeader title="Готовое выражение" aside={<span className={cx("font-mono text-label", tone)}>{text.length} / {EXPRESSION_MAX}</span>} />
      <div className="flex flex-col gap-2 px-padding-x pb-3">
        <div className="flex items-stretch gap-3">
          <p
            className={cx(
              "min-h-11 min-w-0 flex-1 rounded-lg border-2 px-4 py-2 font-mono text-body-lg leading-relaxed break-all",
              text ? "border-accent-solid bg-bg-app select-all" : "border-dashed border-border-default text-text-muted select-none",
            )}
          >
            {text
              ? parts.map((part, i) => (
                  <span key={i} className={PART_CLASS[part.kind]}>
                    {i > 0 && " "}
                    {part.text}
                  </span>
                ))
              : "Отметьте моды или параметры — здесь появится строка для поиска во вкладке сундука"}
          </p>
          <Button variant="primary" icon={Copy} disabled={!text} onClick={onCopy}>
            Копировать
          </Button>
        </div>
        {issues.map((issue, i) => (
          <p key={i} className="flex items-center gap-1.5 text-caption text-status-warning-fg">
            <TriangleAlert size={12} aria-hidden />
            {describe(issue, label)}
          </p>
        ))}
      </div>
    </Card>
  );
}

function describe(issue: ExpressionIssue, label: (id: string) => string): string {
  switch (issue.kind) {
    case "too-long":
      return `Строка длиннее лимита игры: ${issue.length} из ${EXPRESSION_MAX}. Уберите часть отметок.`;
    case "unknown-mods":
      return `Модов больше нет в игре, в строку не попали: ${issue.modIds.length}.`;
    case "whole-line":
      return `Без короткого токена — взята строка целиком: ${issue.ids.map(label).join("; ")}.`;
    case "no-text":
      return `Нет текста на языке игры — пропущены: ${issue.ids.map(label).join("; ")}.`;
    case "overlap":
      return `«${label(issue.modId)}» находит и: ${issue.others.map(label).join("; ")}.`;
    case "all-rarities-excluded":
      return "Исключены все редкости — блок редкости не построен.";
  }
}

type Change = (fn: (p: Poe2MapRegexPreset) => Poe2MapRegexPreset) => void;

function Options({ preset, index, onChange }: { preset: Poe2MapRegexPreset; index: Poe2SearchIndex; onChange: Change }) {
  const lang = preset.lang;
  const numbers = index.properties.filter((p) => p.kind === "NUMBER");
  const states = index.properties.filter((p) => p.group === "STATE");
  const rarities = index.properties.filter((p) => p.group === "RARITY");
  const kinds = index.properties.filter((p) => p.group === "TYPE");
  const tier = index.propertyById.get("tier");
  const setFlag = (id: string, value: string) =>
    onChange((p) => {
      const flags = { ...p.flags };
      if (value === "ANY") delete flags[id];
      else flags[id] = value as Inclusion;
      return { ...p, flags };
    });
  const toggleRarity = (id: string) => onChange((p) => ({ ...p, rarity: { ...p.rarity, keys: p.rarity.keys.includes(id) ? p.rarity.keys.filter((k) => k !== id) : [...p.rarity.keys, id] } }));

  return (
    <div className="grid shrink-0 grid-cols-3 gap-4">
      {numbers.length > 0 && (
        <Card>
          <CardHeader
            title="Свойства камня"
            aside={
              <SegmentedControl
                aria-label="Пороги"
                value={preset.yieldRule.any ? "ANY" : "ALL"}
                onValueChange={(v) => onChange((p) => ({ ...p, yieldRule: { ...p.yieldRule, any: v === "ANY" } }))}
                options={[
                  { value: "ALL", label: "Все" },
                  { value: "ANY", label: "Любой" },
                ]}
              />
            }
          />
          <div className="flex flex-col gap-0.5 px-padding-x pb-3">
            {numbers.map((property) => (
              <NumberRow key={`${preset.id}-${property.id}`} property={property} lang={lang} value={preset.numbers[property.id]} onChange={(value) => onChange((p) => setNumber(p, property.id, value))} />
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Состояние и редкость" />
        <div className="flex flex-col gap-0.5 px-padding-x pb-3">
          {tier && (
            <TierRow key={preset.id} label={propertyLabel(tier, lang)} value={preset.tier} onChange={(value) => onChange((p) => ({ ...p, tier: value }))} />
          )}
          {states.map((property) => (
            <div key={property.id} className="flex h-7 items-center justify-between gap-2">
              <span className="truncate text-label text-text-secondary">{propertyLabel(property, lang)}</span>
              <Select aria-label={propertyLabel(property, lang)} value={preset.flags[property.id] ?? "ANY"} onValueChange={(v) => setFlag(property.id, v)} options={FLAG_OPTIONS} className="h-7 w-28 shrink-0" />
            </div>
          ))}
          <div className="mt-2 flex flex-wrap items-center gap-x-3">
            {rarities.map((property) => (
              <div key={property.id} className="flex h-7 items-center text-label">
                <Checkbox checked={preset.rarity.keys.includes(property.id)} onCheckedChange={() => toggleRarity(property.id)} label={propertyLabel(property, lang)} />
              </div>
            ))}
          </div>
          <div className="flex h-7 items-center justify-between gap-2" title="Ничего не отмечено — любая редкость">
            <span className="text-label text-text-secondary">Отмеченные редкости</span>
            <Select aria-label="Отмеченные редкости" value={preset.rarity.mode} onValueChange={(mode) => onChange((p) => ({ ...p, rarity: { ...p.rarity, mode: mode as Inclusion } }))} options={INCLUSIONS} className="h-7 w-28 shrink-0" />
          </div>
        </div>
      </Card>

      {kinds.length > 0 && (
        <Card>
          <CardHeader title="Вид таблички" />
          <div className="flex flex-col gap-0.5 px-padding-x pb-3">
            {kinds.map((property) => (
              <div key={property.id} className="flex h-7 items-center justify-between gap-2">
                <span className="truncate text-label text-text-secondary">{propertyLabel(property, lang)}</span>
                <Select aria-label={propertyLabel(property, lang)} value={preset.flags[property.id] ?? "ANY"} onValueChange={(v) => setFlag(property.id, v)} options={FLAG_OPTIONS} className="h-7 w-28 shrink-0" />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function setNumber(preset: Poe2MapRegexPreset, id: string, value: number | null): Poe2MapRegexPreset {
  const numbers = { ...preset.numbers };
  if (value === null) delete numbers[id];
  else numbers[id] = value;
  return { ...preset, numbers };
}

/** Поле порога: пишется по мере ввода, неверное значение не сохраняется. */
function NumberRow({ property, lang, value, onChange }: { property: Poe2MapProperty; lang: GameLang; value: number | undefined; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const parsed = Number(text);
  const invalid = text !== "" && !(Number.isInteger(parsed) && parsed >= NUMBER_MIN && parsed <= NUMBER_MAX);
  const label = propertyLabel(property, lang);
  return (
    <div className="flex h-7 items-center justify-between gap-2">
      <span className="truncate text-label text-text-secondary" title={label}>
        {label}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="text-caption text-text-muted">от</span>
        <Input
          aria-label={label}
          inputMode="numeric"
          value={text}
          invalid={invalid}
          placeholder="—"
          className="h-7 w-16 text-right"
          onChange={(e) => {
            const next = e.target.value.replace(/[^\d]/g, "");
            setText(next);
            const n = Number(next);
            if (next === "") onChange(null);
            else if (Number.isInteger(n) && n >= NUMBER_MIN && n <= NUMBER_MAX) onChange(n);
          }}
        />
        <span className="w-3 text-caption text-text-muted">{property.unit}</span>
      </span>
    </div>
  );
}

function TierRow({ label, value, onChange }: { label: string; value: { min: number; max: number } | null; onChange: (value: { min: number; max: number } | null) => void }) {
  const options = Array.from({ length: TIER_MAX - TIER_MIN + 1 }, (_, i) => ({ value: String(TIER_MIN + i), label: String(TIER_MIN + i) }));
  const min = value?.min ?? TIER_MIN;
  const max = value?.max ?? TIER_MAX;
  const set = (nextMin: number, nextMax: number) => onChange(nextMin === TIER_MIN && nextMax === TIER_MAX ? null : { min: Math.min(nextMin, nextMax), max: Math.max(nextMin, nextMax) });
  return (
    <div className="flex h-7 items-center justify-between gap-2">
      <span className="truncate text-label text-text-secondary">{label}</span>
      <span className="flex shrink-0 items-center gap-1">
        <Select aria-label={`${label}: от`} value={String(min)} onValueChange={(v) => set(Number(v), max)} options={options} className="h-7 w-16" />
        <span className="text-caption text-text-muted">–</span>
        <Select aria-label={`${label}: до`} value={String(max)} onValueChange={(v) => set(min, Number(v))} options={options} className="h-7 w-16" />
      </span>
    </div>
  );
}

function ModColumn({
  side,
  title,
  aside,
  preset,
  index,
  onToggle,
  onClear,
}: {
  side: ModChoice;
  title: string;
  aside?: React.ReactNode;
  preset: Poe2MapRegexPreset;
  index: Poe2SearchIndex;
  onToggle: (id: string) => void;
  onClear: () => void;
}) {
  const lang = preset.lang;
  const [query, setQuery] = useState("");
  // Таблички: если выбран вид («Только»), показываются моды, что на нём выпадают.
  const kinds = Object.entries(preset.flags)
    .filter(([id, flag]) => id.startsWith("tablet-") && flag === "INCLUDE")
    .map(([id]) => id.slice("tablet-".length).replace(/-/g, "_"));
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return index.mods
      .filter((mod) => !kinds.length || mod.tablets.some((kind) => kinds.includes(kind)))
      .filter((mod) => !needle || modText(mod, lang).toLowerCase().includes(needle) || modText(mod, "EN").toLowerCase().includes(needle))
      .sort((a, b) => modText(a, lang).localeCompare(modText(b, lang), lang === "RU" ? "ru" : "en"));
  }, [index, lang, query, kinds.join(",")]);
  const count = Object.entries(preset.mods).filter(([id, choice]) => choice === side && index.modById.has(id)).length;

  return (
    <Card className="min-h-0 min-w-0">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {title}
            <Badge tone={count ? "neutral" : "muted"}>{count}</Badge>
          </span>
        }
        aside={
          <>
            <Button variant="ghost" icon={X} className="h-7 px-2 text-label" disabled={!count} onClick={onClear}>
              Снять все
            </Button>
            {aside}
          </>
        }
      />
      <div className="px-padding-x pb-2">
        <SearchInput value={query} onValueChange={setQuery} label={`Поиск: ${title.toLowerCase()}`} placeholder="Поиск мода" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {rows.length ? (
          <ul className="flex flex-col">
            {rows.map((mod) => (
              <ModRow key={mod.id} mod={mod} lang={lang} side={side} choice={preset.mods[mod.id]} onToggle={onToggle} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={SearchX} title="Модификаторы не найдены" className="p-4">
            Измените поиск.
          </EmptyState>
        )}
      </div>
      <p className="shrink-0 border-t border-border-subtle px-padding-x py-1.5 text-caption text-text-muted">
        {rows.length === index.mods.length ? `${rows.length} модов` : `Показано ${rows.length} из ${index.mods.length}`}
      </p>
    </Card>
  );
}

function ModRow({ mod, lang, side, choice, onToggle }: { mod: Poe2MapMod; lang: GameLang; side: ModChoice; choice: ModChoice | undefined; onToggle: (id: string) => void }) {
  const selected = choice === side;
  const text = modText(mod, lang);
  return (
    <li className="border-b border-border-subtle">
      <button
        type="button"
        aria-pressed={selected}
        title={text}
        onClick={() => onToggle(mod.id)}
        className={cx("flex min-h-9 w-full min-w-0 items-center gap-2.5 px-padding-x py-1 text-left transition-colors", selected ? "bg-bg-active" : "hover:bg-bg-hover")}
      >
        <span
          aria-hidden
          className={cx(
            "inline-flex size-4 shrink-0 items-center justify-center rounded-sm border",
            selected ? (side === "AVOID" ? "border-status-danger-border bg-status-danger-bg text-status-danger-fg" : "border-accent-solid bg-accent-subtle text-text-accent") : "border-border-strong",
          )}
        >
          {selected && <Check size={12} strokeWidth={3} />}
        </span>
        <AffixBadge affix={mod.affix === "PREFIX" ? "prefix" : "suffix"} />
        <span className={cx("min-w-0 flex-1 text-body", choice !== undefined && !selected ? "text-text-muted" : "text-text-primary")}>{text}</span>
        {choice !== undefined && !selected && <span className="shrink-0 text-caption text-text-muted">{choice === "AVOID" ? "в исключённых" : "в нужных"}</span>}
      </button>
    </li>
  );
}

function Placeholder({ state }: { state: SearchState }) {
  const center = (icon: LucideIcon, title: string, text: string, action?: React.ReactNode) => (
    <div className="flex flex-1 items-center justify-center">
      <EmptyState icon={icon} title={title} action={action}>
        {text}
      </EmptyState>
    </div>
  );
  switch (state.status) {
    case "loading":
    case "ready":
      return center(LoaderCircle, "Загружаем моды путевых камней…", "Они приходят вместе с набором данных PoE 2.");
    case "missing":
      return center(
        CloudDownload,
        "Нужен свежий набор данных",
        "В текущем наборе данных PoE 2 ещё нет модов путевых камней. Новый набор скачивается сам — или проверьте сейчас.",
        <Button icon={RefreshCw} onClick={() => checkDatasetNow("poe2")}>
          Проверить сейчас
        </Button>,
      );
    case "error":
      return center(TriangleAlert, "Обновите приложение", `Моды путевых камней в наборе данных — в формате новее этой версии приложения. ${state.message}`);
    case "unavailable":
      return center(Monitor, "Доступно в приложении", "В браузере нет ядра с набором данных — откройте вкладку в PoE | Manager.");
  }
}
