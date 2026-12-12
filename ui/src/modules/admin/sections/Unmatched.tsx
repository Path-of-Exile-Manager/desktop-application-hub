import { useEffect, useRef, useState } from "react";
import { CircleCheck, Link2, SearchX, Unlink } from "lucide-react";
import { Badge, Button, Card, Checkbox, cx, Dialog, EmptyState, Input, Pagination, SearchInput, Select, Skeleton, StatusBadge, toast } from "@/design-system";
import { GAME_LABEL } from "@/app/current-game";
import { adminCall, adminGet, runAction, useAdminQuery } from "../api";
import { hasPermission, useAdminConnection } from "../connection";
import { GameToggle, useSectionGame, type Game } from "../game-toggle";
import type { AdminSection } from "../sections";
import { fmtAgo, fmtDateTime, fmtNumber, LoadError, LoadingRows, ReloadButton, SectionHeader } from "../ui";

// «Несопоставленные строки»: строки источников цен PoE 1 или PoE 2, которых не нашлось в справочнике игры
// (самые частые первыми). «Привязать» — выбрать предмет поиском по справочнику; цена появится со
// следующего импорта.

type Source = "NINJA" | "WATCH" | "TFT" | "SCOUT";
type Line = {
  source: Source;
  externalId: string;
  category: string;
  name: string;
  baseType: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  seenCount: number;
  resolvedItemId: string | null;
};
type Page = { items: Line[]; total: number };
type Item = { id: string; nameEn: string; nameRu: string | null; kind: string; classId: string; unique: boolean; baseName: string | null; removed: boolean };

const PERMISSION = "prices.manage";
const PAGE_SIZE = 50;

/** Ручки и источники игры: у PoE 2 свои таблицы, справочник и poe2scout вместо TFT. */
const GAME_API: Record<Game, { list: string; resolve: string; items: string; sources: Source[] }> = {
  poe1: { list: "/v1/price-unmatched", resolve: "/v1/price-unmatched/resolve", items: "/v1/items", sources: ["NINJA", "WATCH", "TFT"] },
  poe2: { list: "/v1/poe2/price-unmatched", resolve: "/v1/poe2/price-unmatched/resolve", items: "/v1/poe2/items", sources: ["NINJA", "SCOUT", "WATCH"] },
};

const SOURCE_LABEL: Record<string, string> = { NINJA: "poe.ninja", WATCH: "poe.watch", TFT: "TFT", SCOUT: "poe2scout" };
/** Виды предметов обеих игр (ItemKind и Poe2ItemKind). */
const KIND_LABEL: Record<string, string> = {
  EQUIPMENT: "снаряжение",
  FLASK: "флакон",
  TINCTURE: "настойка",
  CHARM: "оберег",
  JEWEL: "самоцвет",
  GEM: "камень",
  UNCUT_GEM: "неогранённый камень",
  CURRENCY: "валюта",
  OMEN: "знамение",
  AUGMENT: "руна / ядро души",
  FRAGMENT: "фрагмент",
  MAP: "карта",
  WAYSTONE: "путевой камень",
  TABLET: "табличка",
  RELIC: "реликвия",
  CARD: "гадальная карта",
  OTHER: "другое",
};

/** «в 1 импорте», «в 12 импортах». */
const imports = (n: number) => `в ${fmtNumber(n)} ${n % 10 === 1 && n % 100 !== 11 ? "импорте" : "импортах"}`;

/** Значение поля, применённое с задержкой: список не перезапрашивается на каждую букву. */
function useDebounced<T>(value: T, ms = 350): T {
  const [applied, setApplied] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setApplied(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return applied;
}

function UnmatchedSection() {
  const canEdit = useAdminConnection((s) => hasPermission(s.connection, PERMISSION));
  const [game, setGame] = useSectionGame("unmatched");
  const api = GAME_API[game];
  const [source, setSource] = useState<"all" | Source>("all");
  const [searchText, setSearchText] = useState("");
  const [categoryText, setCategoryText] = useState("");
  const [includeResolved, setIncludeResolved] = useState(false);
  const [pageState, setPageState] = useState({ signature: "", page: 1 });
  const [resolving, setResolving] = useState<Line | null>(null);
  const search = useDebounced(searchText.trim());
  const category = useDebounced(categoryText.trim());

  const filters = { source: source === "all" ? undefined : source, category: category || undefined, search: search || undefined, includeResolved: includeResolved || undefined };
  const signature = JSON.stringify([game, filters]);
  // Новый фильтр или игра — с первой страницы (страница помнит, к какому фильтру относится).
  const page = pageState.signature === signature ? pageState.page : 1;
  const setPage = (p: number) => setPageState({ signature, page: p });
  const { data, error, loading, reload } = useAdminQuery(
    () => adminGet<Page>(api.list, { ...filters, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    `${signature}#${page}`,
  );
  const filtered = source !== "all" || !!search || !!category || includeResolved;

  return (
    <>
      <SectionHeader
        title="Несопоставленные строки"
        description={data ? `${GAME_LABEL[game]}: ${fmtNumber(data.total)} строк · привязка действует со следующего импорта` : "Строки цен без предмета в справочнике"}
        actions={
          <>
            <GameToggle
              value={game}
              onChange={(g) => {
                setGame(g);
                // У игр разные источники: TFT нет в PoE 2, poe2scout — в PoE 1.
                setSource("all");
              }}
            />
            <ReloadButton onClick={reload} loading={loading} />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label="Источник"
          value={source}
          onValueChange={(v) => setSource(v as "all" | Source)}
          className="w-44"
          options={[{ value: "all", label: "Все источники" }, ...api.sources.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))]}
        />
        <SearchInput value={searchText} onValueChange={setSearchText} placeholder="Название" label="Поиск по названию" className="w-64" />
        <Input value={categoryText} onChange={(e) => setCategoryText(e.target.value)} placeholder="Категория" aria-label="Категория источника" className="w-40" spellCheck={false} />
        <Checkbox checked={includeResolved} onCheckedChange={setIncludeResolved} label="С привязанными" />
      </div>
      {error && <LoadError error={error} onRetry={reload} />}
      {!data ? (
        !error && <LoadingRows />
      ) : !data.items.length ? (
        <Card>
          {filtered ? (
            <EmptyState icon={SearchX} title="Ничего не найдено">
              Измените фильтры.
            </EmptyState>
          ) : (
            <EmptyState icon={CircleCheck} title="Всё сопоставлено">
              Каждую строку источников нашли в справочнике.
            </EmptyState>
          )}
        </Card>
      ) : (
        <>
          <Card className={cx(loading && "opacity-70 transition-opacity")}>
            <ul className="flex flex-col">
              {data.items.map((line) => (
                <li key={`${line.source}/${line.externalId}`} className="flex items-center gap-3 border-b border-border-subtle px-4 py-2.5 last:border-b-0">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <Badge tone="muted">{SOURCE_LABEL[line.source] ?? line.source}</Badge>
                      <span className="truncate text-body text-text-primary">{line.name}</span>
                      {line.baseType && <span className="shrink-0 text-label text-text-secondary">{line.baseType}</span>}
                    </span>
                    <span className="truncate font-mono text-caption text-text-secondary" title={line.externalId}>
                      {line.category} · {line.externalId}
                    </span>
                    {line.resolvedItemId && (
                      <span className="flex min-w-0 items-center gap-2">
                        <StatusBadge status="success">привязана</StatusBadge>
                        <span className="truncate font-mono text-caption text-text-secondary" title={line.resolvedItemId}>
                          {line.resolvedItemId}
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="flex w-36 shrink-0 flex-col items-end gap-0.5 text-right">
                    <span className="text-label text-text-primary">{imports(line.seenCount)}</span>
                    <span className="text-caption text-text-secondary" title={`впервые ${fmtDateTime(line.firstSeenAt)} · последний раз ${fmtDateTime(line.lastSeenAt)}`}>
                      {fmtAgo(line.lastSeenAt)}
                    </span>
                  </div>
                  <Button variant="ghost" icon={Link2} disabled={!canEdit} onClick={() => setResolving(line)} className="w-40">
                    {line.resolvedItemId ? "Перепривязать" : "Привязать"}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
          {data.total > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPageChange={setPage} />}
        </>
      )}
      {resolving && <ResolveDialog game={game} line={resolving} onClose={() => setResolving(null)} onDone={reload} />}
    </>
  );
}

/** Поиск предмета в справочнике игры (английское или русское имя) и привязка к нему строки. */
function ResolveDialog({ game, line, onClose, onDone }: { game: Game; line: Line; onClose: () => void; onDone: () => void }) {
  const api = GAME_API[game];
  const [text, setText] = useState(line.name);
  const term = useDebounced(text.trim(), 300);
  const [found, setFound] = useState<{ term: string; items: Item[] | null; error: string | null }>({ term: "", items: null, error: null });
  const [picked, setPicked] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (term.length < 2) return;
    const id = ++seq.current;
    adminGet<Item[]>(api.items, { search: term, limit: 30 }).then(
      (items) => id === seq.current && setFound({ term, items, error: null }),
      (e: unknown) => id === seq.current && setFound({ term, items: null, error: e instanceof Error ? e.message : String(e) }),
    );
  }, [term, api.items]);

  const resolve = async () => {
    if (!picked) return;
    setBusy(true);
    const ok = await runAction(
      () => adminCall("POST", api.resolve, { body: { source: line.source, externalId: line.externalId, itemId: picked.id } }),
      `«${line.name}» → ${picked.nameEn}`,
      toast,
    );
    setBusy(false);
    if (ok) {
      onClose();
      onDone();
    }
  };

  const searching = term.length >= 2 && found.term !== term;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Привязать к предмету"
      description={
        <span className="flex flex-col gap-0.5">
          <span className="text-text-primary">
            {line.name}
            {line.baseType && <span className="text-text-secondary"> · {line.baseType}</span>}
          </span>
          <span className="truncate font-mono text-caption">
            {GAME_LABEL[game]} · {SOURCE_LABEL[line.source]} · {line.category} · {line.externalId}
          </span>
        </span>
      }
      className="w-160"
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="primary" icon={Link2} disabled={!picked || busy} onClick={() => void resolve()}>
            Привязать
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <SearchInput value={text} onValueChange={setText} placeholder="Имя предмета, по-английски или по-русски" label="Поиск в справочнике" autoFocus />
        <div className="flex h-60 flex-col overflow-y-auto rounded-md border border-border-subtle bg-bg-app">
          {term.length < 2 ? (
            <p className="p-4 text-label text-text-secondary">Минимум 2 символа.</p>
          ) : searching && !found.items ? (
            <div className="flex flex-col gap-2 p-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-11 w-full rounded-md" />
              ))}
            </div>
          ) : found.error ? (
            <p className="p-4 text-label text-status-danger-fg">{found.error}</p>
          ) : !found.items?.length ? (
            <EmptyState icon={SearchX} title="В справочнике не нашлось" />
          ) : (
            <ul className={cx("flex flex-col p-1", searching && "opacity-70")} role="listbox" aria-label="Предметы">
              {found.items.map((item) => {
                const selected = picked?.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => setPicked(item)}
                      className={cx(
                        "flex w-full flex-col gap-0.5 rounded-md px-3 py-2 text-left transition-colors",
                        selected ? "bg-bg-selected" : "hover:bg-bg-hover",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={cx("truncate text-body text-text-primary", selected && "font-semibold")}>{item.nameEn}</span>
                        {item.nameRu && <span className="truncate text-label text-text-secondary">{item.nameRu}</span>}
                        <span className="ml-auto flex shrink-0 items-center gap-1.5">
                          {item.unique && <Badge tone="muted">уникальный</Badge>}
                          {item.removed && <StatusBadge status="warning">нет в источниках</StatusBadge>}
                          <Badge tone="muted">{KIND_LABEL[item.kind] ?? item.kind}</Badge>
                        </span>
                      </span>
                      <span className="truncate font-mono text-caption text-text-secondary" title={item.id}>
                        {item.baseName ? `${item.baseName} · ` : ""}
                        {item.classId} · {item.id}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export const section: AdminSection = {
  id: "unmatched",
  label: "Несопоставленные",
  icon: Unlink,
  order: 60,
  permission: PERMISSION,
  keywords: "несопоставленные строки цены справочник привязать unmatched poe2 poe2scout",
  component: UnmatchedSection,
};
