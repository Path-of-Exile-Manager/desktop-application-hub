import { useCallback, useEffect, useRef, useState } from "react";
import { Download, FolderOpen, Home, LoaderCircle, LogIn, Pencil, Search, Trash2, Upload, type LucideIcon } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardSection,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  ListRow,
  Page,
  SearchInput,
  SegmentedControl,
  Select,
  StatusBadge,
  cx,
  toast,
} from "@/design-system";
import { startLogin, useAccount } from "@/app/account";
import { useCurrentGame } from "@/app/current-game";
import { inTauri } from "@/app/window";
import type { Game } from "@/generated/Game";
import type { LocalHideoutFile } from "@/generated/LocalHideoutFile";
import * as api from "./api";
import type { Hideout, HideoutDetails } from "./api";

// Хайдауты (shared/docs/hideouts.md): свои — загрузить файл, выгруженный игрой, переименовать,
// сделать общим, удалить; общие — каталог других игроков. Скачанный файл кладётся в папку игры,
// откуда его берёт импорт хайдаута. Всё — со входом в аккаунт.

const NAME_MAX = 60;
const PAGE = 50;

type Tab = "mine" | "shared";
type Sort = "new" | "popular";

const fail = (title: string) => (e: unknown) => toast({ status: "danger", title, description: String(e) });

export function HideoutsPage() {
  const game = useCurrentGame();
  const signedIn = useAccount((a) => a.status?.state === "signedIn");
  const [tab, setTab] = useState<Tab>("mine");
  const [selected, setSelected] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // Список перечитывается после правок: свой счётчик, а не кэш.
  const [revision, setRevision] = useState(0);
  const changed = () => setRevision((r) => r + 1);

  useEffect(() => setSelected(null), [game, tab]);

  if (!inTauri) {
    return (
      <Page title="Хайдауты">
        <EmptyState icon={Home} title="Доступно в приложении">
          В браузере нет ядра приложения — откройте вкладку в PoE | Manager.
        </EmptyState>
      </Page>
    );
  }
  if (!signedIn) {
    return (
      <Page title="Хайдауты" subtitle={game === "poe2" ? "Path of Exile 2" : "Path of Exile"}>
        <EmptyState
          icon={LogIn}
          title="Нужен вход в аккаунт"
          action={
            <Button variant="primary" icon={LogIn} onClick={() => void startLogin().catch(fail("Вход не начат"))}>
              Войти через Discord
            </Button>
          }
        >
          Хайдауты хранятся на сервере: свои можно загрузить и забрать на другом компьютере, а общими — поделиться с другими игроками.
        </EmptyState>
      </Page>
    );
  }

  return (
    <Page
      title="Хайдауты"
      subtitle={game === "poe2" ? "Path of Exile 2 · файлы хайдаутов, свои и общие" : "Path of Exile · файлы хайдаутов, свои и общие"}
      actions={
        <>
          <Button icon={FolderOpen} onClick={() => void api.reveal(game, null).catch(fail("Папка не открылась"))}>
            Папка игры
          </Button>
          <Button variant="primary" icon={Upload} onClick={() => setUploading(true)}>
            Загрузить хайдаут
          </Button>
        </>
      }
    >
      <SegmentedControl<Tab>
        aria-label="Какие хайдауты"
        value={tab}
        onValueChange={setTab}
        options={[
          { value: "mine", label: "Мои" },
          { value: "shared", label: "Общие" },
        ]}
        className="self-start"
      />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        {tab === "mine" ? (
          <MineList game={game} revision={revision} selected={selected} onSelect={setSelected} onUpload={() => setUploading(true)} />
        ) : (
          <SharedList game={game} revision={revision} selected={selected} onSelect={setSelected} />
        )}
        <DetailsCard game={game} id={selected} revision={revision} onChanged={changed} onDeleted={() => (setSelected(null), changed())} />
      </div>
      {uploading && (
        <UploadDialog
          game={game}
          onClose={() => setUploading(false)}
          onUploaded={(h) => {
            setTab("mine");
            setSelected(h.id);
            changed();
          }}
        />
      )}
    </Page>
  );
}

function HideoutRow({ hideout, selected, onSelect, showAuthor }: { hideout: Hideout; selected: boolean; onSelect: () => void; showAuthor: boolean }) {
  return (
    <ListRow
      selected={selected}
      onClick={onSelect}
      title={hideout.name}
      subtitle={[hideout.hideoutName, `${hideout.doodadCount} декораций`, showAuthor ? hideout.author?.displayName : null, api.formatDate(hideout.createdAt)]
        .filter(Boolean)
        .join(" · ")}
      trailing={
        <span className="flex shrink-0 items-center gap-2">
          {hideout.hidden && <StatusBadge status="warning">скрыт</StatusBadge>}
          {!showAuthor && hideout.shared && <Badge>общий</Badge>}
          {(hideout.shared || showAuthor) && (
            <span className="flex items-center gap-1 text-label text-text-secondary" title="Скачиваний другими игроками">
              <Download size={14} aria-hidden />
              {hideout.downloads}
            </span>
          )}
        </span>
      }
    />
  );
}

function ListCard({ title, aside, children, toolbar }: { title: string; aside?: React.ReactNode; toolbar?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="flex min-h-0 flex-col">
      <CardHeader title={title} aside={aside} />
      {toolbar && <CardSection className="flex shrink-0 flex-wrap items-center gap-2">{toolbar}</CardSection>}
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </Card>
  );
}

function Loading() {
  return (
    <p className="flex items-center gap-2 p-4 text-body text-text-secondary">
      <LoaderCircle size={16} className="animate-spin" aria-hidden />
      Загружаем…
    </p>
  );
}

function MineList({ game, revision, selected, onSelect, onUpload }: { game: Game; revision: number; selected: string | null; onSelect: (id: string) => void; onUpload: () => void }) {
  const [list, setList] = useState<Hideout[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setError(null);
    api.mine(game).then(
      (l) => alive && setList(l),
      (e: unknown) => alive && setError(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [game, revision]);

  return (
    <ListCard title="Мои хайдауты" aside={list && <span className="text-label text-text-secondary">{list.length} из 100</span>}>
      {error ? (
        <p className="p-4 text-body text-status-danger-fg">{error}</p>
      ) : !list ? (
        <Loading />
      ) : list.length === 0 ? (
        <EmptyState icon={Home} title="Здесь пока пусто" action={<Button icon={Upload} onClick={onUpload}>Загрузить хайдаут</Button>}>
          В игре: меню хайдаута → «Экспорт» сохраняет файл в «Документы\My Games». Загрузите его сюда — он будет и на другом компьютере.
        </EmptyState>
      ) : (
        list.map((h) => <HideoutRow key={h.id} hideout={h} selected={h.id === selected} onSelect={() => onSelect(h.id)} showAuthor={false} />)
      )}
    </ListCard>
  );
}

function SharedList({ game, revision, selected, onSelect }: { game: Game; revision: number; selected: string | null; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState<Sort>("popular");
  const [items, setItems] = useState<Hideout[] | null>(null);
  const [total, setTotal] = useState(0);
  const [kinds, setKinds] = useState<{ hideoutName: string; count: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  // Поиск — с паузой после ввода.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(
    (offset: number) => {
      const id = ++request.current;
      setLoading(true);
      setError(null);
      api.catalog(game, { search: query || null, type: kind || null, sort, offset, limit: PAGE }).then(
        (page) => {
          if (id !== request.current) return;
          setItems((prev) => (offset === 0 ? page.hideouts : [...(prev ?? []), ...page.hideouts]));
          setTotal(page.total);
          setKinds(page.kinds);
          setLoading(false);
        },
        (e: unknown) => {
          if (id !== request.current) return;
          setError(String(e));
          setLoading(false);
        },
      );
    },
    [game, query, kind, sort],
  );

  useEffect(() => load(0), [load, revision]);

  // Подгрузка при прокрутке к концу списка.
  const sentinel = useRef<HTMLDivElement>(null);
  const more = items !== null && items.length < total;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && !loading && load(items.length));
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, loading, items, load]);

  return (
    <ListCard
      title="Общие хайдауты"
      aside={items && <span className="text-label text-text-secondary">{total}</span>}
      toolbar={
        <>
          <SearchInput value={search} onValueChange={setSearch} label="Название, тип или автор" placeholder="Название, тип или автор" className="min-w-48 flex-1" />
          <Select
            aria-label="Тип хайдаута"
            value={kind || "all"}
            onValueChange={(v) => setKind(v === "all" ? "" : v)}
            options={[{ value: "all", label: "Все типы" }, ...kinds.map((k) => ({ value: k.hideoutName, label: `${k.hideoutName} · ${k.count}` }))]}
            className="w-56"
          />
          <SegmentedControl<Sort>
            aria-label="Сортировка"
            value={sort}
            onValueChange={setSort}
            options={[
              { value: "popular", label: "Популярные" },
              { value: "new", label: "Новые" },
            ]}
          />
        </>
      }
    >
      {error ? (
        <p className="p-4 text-body text-status-danger-fg">{error}</p>
      ) : !items ? (
        <Loading />
      ) : items.length === 0 ? (
        <EmptyState icon={Search} title={query || kind ? "Ничего не нашлось" : "Общих хайдаутов пока нет"}>
          {query || kind ? "Попробуйте другое название или тип." : "Сделайте свой хайдаут общим — его увидят другие игроки."}
        </EmptyState>
      ) : (
        <>
          {items.map((h) => (
            <HideoutRow key={h.id} hideout={h} selected={h.id === selected} onSelect={() => onSelect(h.id)} showAuthor />
          ))}
          {more && <div ref={sentinel}>{loading && <Loading />}</div>}
        </>
      )}
    </ListCard>
  );
}

function Fact({ icon: Icon, children }: { icon?: LucideIcon; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-label text-text-secondary">
      {Icon && <Icon size={14} aria-hidden />}
      {children}
    </span>
  );
}

function DetailsCard({ game, id, revision, onChanged, onDeleted }: { game: Game; id: string | null; revision: number; onChanged: () => void; onDeleted: () => void }) {
  const [details, setDetails] = useState<HideoutDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);

  useEffect(() => {
    if (!id) {
      setDetails(null);
      return;
    }
    let alive = true;
    setError(null);
    api.details(game, id).then(
      (d) => alive && setDetails(d),
      (e: unknown) => alive && setError(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [game, id, revision]);

  if (!id) {
    return (
      <Card className="flex min-h-0 flex-col">
        <EmptyState icon={Home} title="Выберите хайдаут">
          Здесь — его тип, автор и какие декорации нужны, чтобы его повторить.
        </EmptyState>
      </Card>
    );
  }
  if (error) {
    return (
      <Card>
        <CardSection>
          <p className="text-body text-status-danger-fg">{error}</p>
        </CardSection>
      </Card>
    );
  }
  if (!details || details.id !== id) {
    return (
      <Card>
        <Loading />
      </Card>
    );
  }

  const downloadIt = () => {
    setBusy(true);
    api
      .download(game, details.id)
      .then(
        (path) =>
          toast({
            status: "success",
            title: "Хайдаут в папке игры",
            description: `${api.baseName(path)}.hideout — в игре: меню хайдаута → «Импорт».`,
            actions: [{ label: "Показать файл", onClick: () => void api.reveal(game, path) }],
          }),
        fail("Хайдаут не скачан"),
      )
      .finally(() => {
        setBusy(false);
        if (!details.mine) onChanged();
      });
  };
  const share = (shared: boolean) =>
    void api.update(game, details.id, { shared }).then(onChanged, fail("Не сохранено"));

  return (
    <Card className="flex min-h-0 flex-col">
      <CardHeader
        title={details.name}
        aside={
          details.mine ? (
            <span className="flex items-center gap-1">
              <IconButton icon={Pencil} label="Переименовать" onClick={() => setDialog("rename")} />
              <IconButton icon={Trash2} label="Удалить" onClick={() => setDialog("delete")} />
            </span>
          ) : undefined
        }
      />
      <CardSection className="flex shrink-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Fact icon={Home}>{details.hideoutName}</Fact>
          {details.author && !details.mine && <Fact>автор: {details.author.displayName}</Fact>}
          <Fact>{details.doodadCount} декораций</Fact>
          <Fact>{api.formatSize(details.fileSize)}</Fact>
          {details.language && <Fact>клиент: {details.language}</Fact>}
          <Fact icon={Download}>{details.downloads}</Fact>
          <Fact>{api.formatDate(details.createdAt)}</Fact>
        </div>
        {details.mine && (
          <div className="flex flex-col gap-1">
            <Checkbox checked={details.shared} onCheckedChange={share} label="Общий — другие игроки найдут его и скачают" />
            {details.hidden && (
              <p className="text-label text-status-warning-fg">Администратор скрыл его из общих — другие игроки его не видят.</p>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={busy ? LoaderCircle : Download} disabled={busy} onClick={downloadIt}>
            Скачать в папку игры
          </Button>
        </div>
      </CardSection>
      <CardSection className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-2 text-label font-semibold text-text-secondary">Декорации · {details.decorations.length} видов</p>
        <ul className="flex flex-col">
          {details.decorations.map((d) => (
            <li key={d.name} className="flex items-baseline justify-between gap-3 border-b border-border-subtle py-1 text-body">
              <span className="min-w-0 truncate text-text-primary">{d.name}</span>
              <span className="shrink-0 font-mono text-text-secondary">×{d.count}</span>
            </li>
          ))}
        </ul>
      </CardSection>
      {dialog === "rename" && (
        <NameDialog
          title="Переименовать хайдаут"
          initial={details.name}
          confirm="Сохранить"
          onClose={() => setDialog(null)}
          onSave={(name) => api.update(game, details.id, { name }).then(onChanged)}
        />
      )}
      {dialog === "delete" && (
        <Dialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          title="Удалить хайдаут?"
          description={`«${details.name}» удалится с сервера${details.shared ? " и пропадёт из общих" : ""}. Скачанные файлы останутся.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDialog(null)}>
                Отмена
              </Button>
              <Button
                variant="danger-ghost"
                onClick={() => {
                  setDialog(null);
                  api.remove(game, details.id).then(onDeleted, fail("Не удалён"));
                }}
              >
                Удалить
              </Button>
            </>
          }
        />
      )}
    </Card>
  );
}

function NameDialog({ title, initial, confirm, onClose, onSave }: { title: string; initial: string; confirm: string; onClose: () => void; onSave: (name: string) => Promise<unknown> }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const clean = text.trim().replace(/\s+/g, " ");
  const error = !clean ? "Введите название" : clean.length > NAME_MAX ? `Не длиннее ${NAME_MAX} символов` : null;
  const save = () => {
    if (error) return;
    setSaving(true);
    onSave(clean).then(onClose, (e: unknown) => {
      setSaving(false);
      fail("Не сохранено")(e);
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button variant="primary" disabled={!!error || saving} onClick={save}>
            {confirm}
          </Button>
        </>
      }
    >
      <Field label="Название" error={text && error ? error : undefined}>
        {({ id }) => <Input id={id} autoFocus value={text} maxLength={NAME_MAX + 20} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />}
      </Field>
    </Dialog>
  );
}

type Source = { kind: "folder"; file: LocalHideoutFile } | { kind: "path"; path: string };

function UploadDialog({ game, onClose, onUploaded }: { game: Game; onClose: () => void; onUploaded: (h: Hideout) => void }) {
  const [local, setLocal] = useState<api.LocalHideouts | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.localFiles(game).then(setLocal, () => setLocal({ folder: null, files: [] }));
  }, [game]);

  const choose = (next: Source) => {
    setSource(next);
    setError(null);
    setName(api.baseName(next.kind === "folder" ? next.file.fileName : next.path).slice(0, NAME_MAX));
  };
  const pick = () => void api.pickFile(game).then((path) => path && choose({ kind: "path", path }), fail("Окно выбора не открылось"));

  const clean = name.trim().replace(/\s+/g, " ");
  const nameError = !clean ? "Введите название" : clean.length > NAME_MAX ? `Не длиннее ${NAME_MAX} символов` : null;
  const submit = () => {
    if (!source || nameError) return;
    setSaving(true);
    setError(null);
    api.upload(game, clean, shared, source.kind === "folder" ? { fileName: source.file.fileName } : { path: source.path }).then(
      (h) => {
        toast({ status: "success", title: "Хайдаут загружен", description: `${h.name} · ${h.hideoutName} · ${h.doodadCount} декораций` });
        onUploaded(h);
        onClose();
      },
      (e: unknown) => {
        setSaving(false);
        setError(String(e));
      },
    );
  };
  const isChosen = (f: LocalHideoutFile) => source?.kind === "folder" && source.file.fileName === f.fileName;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Загрузить хайдаут"
      description="Файл, который выгрузила игра: меню хайдаута → «Экспорт»."
      className="w-140"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button variant="primary" icon={saving ? LoaderCircle : Upload} disabled={!source || !!nameError || saving} onClick={submit}>
            Загрузить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label font-semibold text-text-secondary">Файлы в папке игры</span>
            <Button variant="ghost" icon={FolderOpen} onClick={pick}>
              Другой файл…
            </Button>
          </div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border-subtle">
            {!local ? (
              <Loading />
            ) : local.files.length === 0 ? (
              <p className="p-3 text-label text-text-secondary">
                В {local.folder ?? "папке игры"} нет файлов .hideout — выгрузите хайдаут в игре или выберите файл в другом месте.
              </p>
            ) : (
              local.files.map((f) => (
                <ListRow
                  key={f.fileName}
                  selected={isChosen(f)}
                  onClick={() => choose({ kind: "folder", file: f })}
                  title={f.fileName}
                  subtitle={[api.formatSize(f.size), f.modifiedAt ? api.formatDate(f.modifiedAt) : null].filter(Boolean).join(" · ")}
                />
              ))
            )}
          </div>
          {source?.kind === "path" && <p className={cx("truncate text-label text-text-secondary")}>Выбран: {source.path}</p>}
        </div>
        <Field label="Название" error={source && name && nameError ? nameError : undefined}>
          {({ id }) => <Input id={id} value={name} maxLength={NAME_MAX + 20} placeholder="Например: Атлас — устройство у тайника" onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Checkbox checked={shared} onCheckedChange={setShared} label="Общий — другие игроки найдут его и скачают" />
        {error && <p className="text-label text-status-danger-fg">{error}</p>}
      </div>
    </Dialog>
  );
}
