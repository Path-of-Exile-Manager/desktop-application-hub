import { useMemo, useState } from "react";
import { Map as MapIcon, Pencil, RotateCcw, SearchX } from "lucide-react";
import { Badge, Button, Card, cx, Dialog, EmptyState, Field, IconButton, Input, Pagination, SearchInput, SegmentedControl, toast, Tooltip } from "@/design-system";
import { adminCall, adminGet, useAdminQuery } from "../api";
import { useCan } from "../game-toggle";
import type { AdminSection } from "../sections";
import { fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Поиск карт» (shared/docs/map-regex.md): чем RegEx карт ищет в тайнике каждое семейство модов и
// свойство карты. Токен строится сам; ручной побеждает его и переживает синхронизации — клиенты
// получат его со следующим набором данных.

type Kind = "MOD" | "PROPERTY";
type Language = "en" | "ru";
type Token = { generated: string | null; manual: string | null; overlaps: string[] };
type Entry = {
  kind: Kind;
  id: string;
  label: string | null;
  lines: { en: string[]; ru: string[] | null };
  en: Token;
  ru: Token | null;
  removed: boolean;
};
type MapSearch = { mods: Entry[]; properties: Entry[] };

type Filter = "all" | "manual" | "missing" | "overlaps";

const PAGE_SIZE = 30;

const tokens = (e: Entry) => (e.ru ? [e.en, e.ru] : [e.en]);
const hasManual = (e: Entry) => tokens(e).some((t) => t.manual);
/** Ни ручного, ни автотокена — RegEx карт эту строку не найдёт. */
const isMissing = (e: Entry) => tokens(e).some((t) => !t.manual && !t.generated);
/** Автотокен находит и чужие строки (обычно — кошмарного близнеца мода). */
const hasOverlaps = (e: Entry) => tokens(e).some((t) => !t.manual && t.overlaps.length > 0);
const FILTERS: Record<Exclude<Filter, "all">, (e: Entry) => boolean> = { manual: hasManual, missing: isMissing, overlaps: hasOverlaps };

const caption = (e: Entry) => e.label ?? e.lines.en.join(" / ");

function matches(e: Entry, q: string): boolean {
  if (!q) return true;
  const hay = [e.id, e.label, ...e.lines.en, ...(e.lines.ru ?? []), e.en.generated, e.en.manual, e.ru?.generated, e.ru?.manual].filter(Boolean).join("\n").toLowerCase();
  return hay.includes(q);
}

function MapSearchSection() {
  const { data, error, loading, reload } = useAdminQuery(() => adminGet<MapSearch>("/v1/map-search"), "map-search");
  const canManage = useCan("map_search.manage");
  const [kind, setKind] = useState<Kind>("MOD");
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ entry: Entry; language: Language } | null>(null);

  const all = data ? (kind === "MOD" ? data.mods : data.properties) : [];
  const q = text.trim().toLowerCase();
  const rows = useMemo(
    () => all.filter((e) => matches(e, q) && (filter === "all" || FILTERS[filter](e))),
    [all, q, filter],
  );
  // Пересечения приходят id — в подсказке показываем их подписи.
  const names = useMemo(() => new Map(data ? [...data.mods, ...data.properties].map((e) => [e.id, caption(e)]) : []), [data]);
  const nameOf = (id: string) => names.get(id) ?? id;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const shown = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const manualCount = data ? [...data.mods, ...data.properties].filter(hasManual).length : 0;

  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <>
      <SectionHeader
        title="Поиск карт"
        description={data ? `Токены RegEx карт · ручных: ${fmtNumber(manualCount)} · ручной важнее автоматического` : undefined}
        actions={<ReloadButton onClick={reload} loading={loading} />}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<Kind>
          aria-label="Что"
          value={kind}
          onValueChange={resetPage(setKind)}
          options={[
            { value: "MOD", label: `Моды${data ? ` · ${data.mods.length}` : ""}` },
            { value: "PROPERTY", label: `Свойства${data ? ` · ${data.properties.length}` : ""}` },
          ]}
        />
        <SearchInput value={text} onValueChange={resetPage(setText)} placeholder="Текст, id или токен" className="max-w-80 flex-1" />
        <SegmentedControl<Filter>
          aria-label="Фильтр"
          value={filter}
          onValueChange={resetPage(setFilter)}
          options={[
            { value: "all", label: "Все" },
            { value: "manual", label: "Ручные" },
            { value: "missing", label: "Без токена" },
            { value: "overlaps", label: "Пересечения" },
          ]}
        />
      </div>
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState icon={SearchX} title="Ничего не нашлось" />
        </Card>
      ) : (
        <>
          <Card>
            <ul className="flex flex-col">
              {shown.map((entry) => (
                <li key={entry.id} className="flex items-start gap-4 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cx("text-body text-text-primary", entry.removed && "text-text-secondary line-through")}>{caption(entry)}</span>
                      {entry.removed && <Badge tone="muted">нет в игре</Badge>}
                    </span>
                    {entry.label && entry.lines.en.length > 0 && <span className="text-label text-text-secondary">{entry.lines.en.join(" / ")}</span>}
                    {entry.lines.ru && <span className="text-label text-text-secondary">{entry.lines.ru.join(" / ")}</span>}
                    <span className="truncate font-mono text-caption text-text-muted">{entry.id}</span>
                  </div>
                  <TokenCell language="en" token={entry.en} canEdit={canManage} nameOf={nameOf} onEdit={() => setEditing({ entry, language: "en" })} />
                  <TokenCell language="ru" token={entry.ru} canEdit={canManage} nameOf={nameOf} onEdit={() => setEditing({ entry, language: "ru" })} />
                </li>
              ))}
            </ul>
          </Card>
          {rows.length > PAGE_SIZE && <Pagination page={current} pageSize={PAGE_SIZE} total={rows.length} onPageChange={setPage} />}
        </>
      )}
      {editing && <TokenDialog entry={editing.entry} language={editing.language} nameOf={nameOf} onClose={() => setEditing(null)} onDone={reload} />}
    </>
  );
}

function TokenCell({
  language,
  token,
  canEdit,
  nameOf,
  onEdit,
}: {
  language: Language;
  token: Token | null;
  canEdit: boolean;
  nameOf: (id: string) => string;
  onEdit: () => void;
}) {
  const effective = token?.manual ?? token?.generated ?? null;
  return (
    <div className="flex w-48 shrink-0 flex-col gap-1">
      <span className="flex h-4.5 items-center gap-1.5 text-caption text-text-secondary">
        <span className="font-semibold uppercase">{language}</span>
        {token && (token.manual ? <Badge tone="neutral">ручной</Badge> : <span>авто</span>)}
      </span>
      {!token ? (
        <span className="text-label text-text-muted">нет текста</span>
      ) : (
        <>
          <span className="flex items-center gap-1">
            <code className={cx("min-w-0 flex-1 truncate rounded-sm bg-bg-app px-1.5 py-0.5 font-mono text-label", effective ? "text-text-primary" : "text-text-muted")} title={effective ?? undefined}>
              {effective ?? "не строится"}
            </code>
            {canEdit && <IconButton icon={Pencil} label="Изменить токен" className="size-7" onClick={onEdit} />}
          </span>
          {token.manual && token.generated && <span className="truncate text-caption text-text-muted">авто: {token.generated}</span>}
          {!token.manual && token.overlaps.length > 0 && (
            <Tooltip content={token.overlaps.map(nameOf).join(" · ")}>
              <span className="self-start text-caption text-status-warning-fg">находит ещё {token.overlaps.length}</span>
            </Tooltip>
          )}
        </>
      )}
    </div>
  );
}

function TokenDialog({
  entry,
  language,
  nameOf,
  onClose,
  onDone,
}: {
  entry: Entry;
  language: Language;
  nameOf: (id: string) => string;
  onClose: () => void;
  onDone: () => void;
}) {
  const token = entry[language];
  const [value, setValue] = useState(token?.manual ?? token?.generated ?? "");
  const [busy, setBusy] = useState(false);
  const trimmed = value.trim();
  const invalid = !trimmed ? "Пустой токен — используйте «Сбросить»" : trimmed.includes('"') ? "Без кавычек" : trimmed.length > 100 ? "Не длиннее 100 символов" : null;

  const save = async (next: string | null) => {
    setBusy(true);
    try {
      await adminCall("POST", "/v1/map-search/token", { body: { kind: entry.kind, id: entry.id, language, token: next } });
      toast({ status: "success", title: next === null ? "Вернули автоматический токен" : "Ручной токен сохранён", description: "Клиенты получат его со следующим набором данных" });
      onClose();
      onDone();
    } catch (e) {
      toast({ status: "warning", title: "Не получилось", description: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  const lines = (language === "en" ? entry.lines.en : entry.lines.ru) ?? [];
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Токен ${language.toUpperCase()}`}
      description={caption(entry)}
      footer={
        <>
          {token?.manual && (
            <Button variant="ghost" icon={RotateCcw} disabled={busy} className="mr-auto" onClick={() => void save(null)}>
              Сбросить на авто
            </Button>
          )}
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="primary" disabled={busy || !!invalid || trimmed === token?.manual} onClick={() => void save(trimmed)}>
            Сохранить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {entry.label && lines.length > 0 && <p className="text-label text-text-secondary">{lines.join(" / ")}</p>}
        <Field label="Ручной токен" hint="Кусок регулярного выражения, без кавычек" error={trimmed ? invalid : undefined}>
          {(p) => (
            <Input
              {...p}
              value={value}
              autoFocus
              spellCheck={false}
              className="font-mono"
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !invalid && !busy && void save(trimmed)}
            />
          )}
        </Field>
        <p className="text-label text-text-secondary">
          Автоматический: <code className="font-mono text-text-primary">{token?.generated ?? "не строится"}</code>
          {token && token.overlaps.length > 0 && <span className="text-status-warning-fg"> · находит ещё: {token.overlaps.map(nameOf).join(" · ")}</span>}
        </p>
      </div>
    </Dialog>
  );
}

export const section: AdminSection = {
  id: "map-search",
  label: "Поиск карт",
  icon: MapIcon,
  order: 90,
  permission: "map_search.manage",
  keywords: "regex карты токены моды свойства тайник",
  component: MapSearchSection,
};
