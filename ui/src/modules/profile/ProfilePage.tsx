import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Archive,
  Award,
  Bookmark,
  Check,
  Download,
  Eye,
  History,
  House,
  Library,
  ListOrdered,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  Pin,
  Puzzle,
  RefreshCw,
  Regex,
  Route,
  ShieldCheck,
  Skull,
  Trash2,
  TrendingUp,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Badge, Banner, Button, Card, CardHeader, CardSection, cx, Dialog, Input, Page, Skeleton, StatusBadge, Switch, toast } from "@/design-system";
import { cancelLogin, deleteAccount, exportAccount, logout, revokeDevice, startLogin, useAccount, type AccountStatus } from "@/app/account";
import { resolveFirstSync, syncNow, useSync } from "@/app/sync";
import { useShell } from "@/app/store";
import { GAME_LABEL, useCurrentGame, type Game } from "@/app/current-game";
import { useCurrentLeague } from "@/app/leagues";
import { useBuildTracking } from "@/app/build-tracking";
import { useDiscord } from "@/app/discord";
import { inTauri } from "@/app/window";
import { useStash, type StashStatus } from "@/modules/stash/stash";
import { Avatar } from "./Avatar";
import { CONTRIBUTION_LEVELS, levelProgress, percentileStep, percentText, useLevelLooks, type LevelLook } from "./levels";
import { count, dateTime, day, plural, reloadProfile, syncSummary, useProfileData } from "./profile";

/**
 * «Профиль» (shared/docs/profile.md): кто вошёл, данные, вклад в пул, аккаунт PoE, Discord, устройства.
 * Без входа — профиль гостя: что даёт аккаунт, кнопка входа, вклад этого компьютера.
 */
export function ProfilePage() {
  const status = useAccount((a) => a.status);
  const signedIn = status?.state === "signedIn";

  useEffect(() => reloadProfile(signedIn), [signedIn]);

  return (
    <Page title="Профиль" subtitle={signedIn ? "Аккаунт poe-manager через Discord" : "Вход не выполнен — данные хранятся только на этом компьютере"}>
      <div className="flex flex-col gap-4">
        {signedIn ? <SignedInHeader status={status} /> : <GuestHeader status={status} />}
        {signedIn && <FirstSyncBanner />}
        {!signedIn && <CapabilitiesCard signedIn={false} />}
        <MyDataCard />
        <div className="grid grid-cols-2 items-start gap-4">
          <div className="flex min-w-0 flex-col gap-4">
            <ContributionCard signedIn={signedIn} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <PoeAccountCard />
            <DiscordCard />
          </div>
        </div>
        {signedIn && <CapabilitiesCard signedIn />}
        {signedIn && <DevicesCard />}
        {signedIn && <DangerCard />}
      </div>
    </Page>
  );
}

function fail(title: string) {
  return (e: unknown) => toast({ status: "warning", title, description: String(e) });
}

const ROLE_LABEL: Record<string, string> = { ADMIN: "Админ", OWNER: "Владелец" };

function SignedInHeader({ status }: { status: AccountStatus | null }) {
  const profile = useProfileData((p) => p.profile);
  const error = useProfileData((p) => p.error);
  const sync = useSync((s) => s.status);
  const [busy, setBusy] = useState(false);
  const user = status?.user;
  const name = profile?.displayName ?? user?.displayName ?? "…";
  const summary = syncSummary(status, sync);
  const role = profile?.role ? ROLE_LABEL[profile.role] : undefined;

  return (
    <Card>
      <CardSection className="flex flex-wrap items-center gap-4">
        <Avatar url={profile?.avatarUrl ?? user?.avatarUrl} name={name} size="lg" dot={summary.tone} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-title font-semibold text-text-primary">{name}</p>
            {role && <Badge className="border-icon-accent text-text-accent">{role}</Badge>}
            {status?.offline && <StatusBadge status="warning">нет связи — данные из кэша</StatusBadge>}
          </div>
          <p className="text-label text-text-secondary">{profile ? `Discord · с нами с ${day(profile.createdAt)}` : "Discord"}</p>
          <p className={cx("flex items-center gap-1.5 text-label", summary.tone === "warning" ? "text-status-warning-fg" : "text-text-secondary")}>
            <RefreshCw aria-hidden className={cx("size-3.5 shrink-0", sync?.state === "syncing" && "animate-spin")} />
            {summary.text}
            {sync?.error && sync.state !== "idle" && ` · ${sync.error}`}
          </p>
          {error && <p className="text-label text-status-warning-fg">{error}</p>}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" icon={RefreshCw} disabled={!inTauri || sync?.state === "syncing"} onClick={() => void syncNow()}>
            Синхронизировать
          </Button>
          <Button
            icon={LogOut}
            disabled={busy || !inTauri}
            onClick={() => {
              setBusy(true);
              logout()
                .catch(fail("Выход не выполнен"))
                .finally(() => setBusy(false));
            }}
          >
            Выйти
          </Button>
        </div>
      </CardSection>
    </Card>
  );
}

function GuestHeader({ status }: { status: AccountStatus | null }) {
  const [busy, setBusy] = useState(false);
  const signingIn = status?.state === "signingIn";

  return (
    <Card>
      <CardSection className="flex flex-wrap items-start gap-4">
        <Avatar size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-title font-semibold text-text-primary">Гость</p>
          {signingIn ? (
            <>
              <p className="text-label text-text-secondary">В браузере открылась страница входа. Подтвердите вход в Discord — приложение подхватит его само.</p>
              {status?.signInUrl && (
                <p className="max-w-140 text-label text-text-secondary">
                  Браузер не открылся? Скопируйте ссылку:
                  <Input readOnly value={status.signInUrl} onFocus={(e) => e.currentTarget.select()} aria-label="Ссылка входа" className="mt-1.5 font-mono text-caption" />
                </p>
              )}
            </>
          ) : (
            <p className="max-w-160 text-body text-text-secondary">
              Войдите через Discord — данные станут общими с расширением браузера и другими компьютерами, а вклад в общие цены сохранится. Аккаунт не обязателен: всё
              остальное работает и без него.
            </p>
          )}
          {status?.message && <p className="text-label text-status-warning-fg">{status.message}</p>}
        </div>
        <div className="shrink-0">
          {signingIn ? (
            <Button onClick={() => void cancelLogin()}>Отмена</Button>
          ) : (
            <Button
              variant="primary"
              icon={LogIn}
              disabled={busy || !inTauri}
              onClick={() => {
                setBusy(true);
                startLogin()
                  .catch(fail("Вход не начат"))
                  .finally(() => setBusy(false));
              }}
            >
              Войти через Discord
            </Button>
          )}
        </div>
      </CardSection>
    </Card>
  );
}

/** Вопрос первого входа: в аккаунте и здесь уже есть записи. */
function FirstSyncBanner() {
  const sync = useSync((s) => s.status);
  if (sync?.state !== "needsChoice") return null;
  const total = Object.values(sync.counts).reduce((a, b) => a + b, 0);
  return (
    <Banner
      status="warning"
      title="Что сделать с данными на этом компьютере?"
      actions={
        <>
          <Button variant="primary" onClick={() => resolveFirstSync("merge").catch(fail("Не удалось"))}>
            Объединить
          </Button>
          <Button onClick={() => resolveFirstSync("replace").catch(fail("Не удалось"))}>Заменить данными аккаунта</Button>
        </>
      }
    >
      В аккаунте уже есть записи ({sync.accountRecords ?? 0}), и здесь тоже ({total}). «Заменить» удалит здешние записи, которых нет в аккаунте.
    </Banner>
  );
}

/** Плитка «Моих данных»: всего по обеим играм и строка на каждую игру, где раздел есть. */
type Tile = { module: string; label: string; icon: LucideIcon; parts: Partial<Record<Game, string>> };

const TILES: Tile[] = [
  { module: "bookmarks", label: "Закладки", icon: Bookmark, parts: { poe1: "bookmarks", poe2: "poe2Bookmarks" } },
  { module: "history", label: "История", icon: History, parts: { poe1: "history", poe2: "poe2History" } },
  { module: "pins", label: "Закреплённые", icon: Pin, parts: { poe1: "pins", poe2: "poe2Pins" } },
  { module: "watchlist", label: "Watchlist", icon: Eye, parts: { poe1: "watchlist", poe2: "poe2Watchlist" } },
  { module: "pob-builds", label: "Билды", icon: Library, parts: { poe1: "pobBuilds", poe2: "poe2PobBuilds" } },
  { module: "map-regex", label: "Наборы RegEx", icon: Regex, parts: { poe1: "mapRegexPresets", poe2: "poe2MapRegexPresets" } },
  { module: "bosses", label: "Убийства боссов", icon: Skull, parts: { poe1: "bossKills" } },
  { module: "pob-builds", label: "Планировщик игры", icon: Route, parts: { poe2: "poe2PlannerBuilds" } },
];

const GAMES: Game[] = ["poe1", "poe2"];

/** Данные аккаунта сразу по обеим играм: переключать игру в шапке не нужно (решение пользователя 04.12.2026). */
function MyDataCard() {
  const currentGame = useCurrentGame();
  const counts = useSync((s) => s.status?.counts);
  const trackedPoe1 = useBuildTracking((t) => t.summaries.poe1);
  const trackedPoe2 = useBuildTracking((t) => t.summaries.poe2);
  const openModule = useShell((s) => s.openModule);
  const setGame = useShell((s) => s.setGame);
  const tracked: Record<Game, number> = { poe1: trackedPoe1 ? Object.keys(trackedPoe1).length : 0, poe2: trackedPoe2 ? Object.keys(trackedPoe2).length : 0 };

  /** Открыть раздел в нужной игре: в текущей, если раздел в ней есть. */
  const open = (module: string, game: Game) => {
    if (game !== currentGame) setGame(game);
    openModule(module);
  };

  return (
    <Card>
      <CardHeader title="Мои данные" aside="Path of Exile 1 и 2" />
      <CardSection className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {TILES.map((tile) => {
          const Icon = tile.icon;
          const games = GAMES.filter((g) => tile.parts[g]);
          const value = (g: Game) => counts?.[tile.parts[g] ?? ""];
          const total = counts ? games.reduce((sum, g) => sum + (value(g) ?? 0), 0) : undefined;
          const home = games.includes(currentGame) ? currentGame : games[0];
          const trackedTotal = tile.module === "pob-builds" && tile.parts.poe1 ? tracked.poe1 + tracked.poe2 : 0;
          return (
            <div key={tile.label} className="flex flex-col overflow-hidden rounded-md border border-border-subtle bg-bg-app transition-colors hover:border-border-default">
              <button type="button" onClick={() => open(tile.module, home)} className="flex flex-col gap-1 px-3 pt-2.5 pb-1.5 text-left hover:bg-bg-hover">
                <span className="flex items-center gap-1.5 text-label text-text-secondary">
                  <Icon aria-hidden className="size-4 shrink-0 text-icon-default" />
                  {tile.label}
                </span>
                <span className="flex items-baseline gap-2">
                  <span className="text-title font-semibold text-text-primary">{total === undefined ? "—" : count(total)}</span>
                  {trackedTotal > 0 && <span className="text-caption text-text-secondary">отслеживается {trackedTotal}</span>}
                </span>
              </button>
              <div className="mt-auto flex border-t border-border-subtle">
                {games.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => open(tile.module, g)}
                    className="flex flex-1 items-center justify-between gap-2 px-3 py-1.5 text-caption text-text-secondary transition-colors not-last:border-r not-last:border-border-subtle hover:bg-bg-hover hover:text-text-primary"
                  >
                    {GAME_LABEL[g]}
                    <span className="text-text-primary">{value(g) === undefined ? "—" : count(value(g) ?? 0)}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </CardSection>
    </Card>
  );
}

function ContributionCard({ signedIn }: { signedIn: boolean }) {
  const contribution = useProfileData((p) => p.contribution);
  const error = useProfileData((p) => p.contributionError);
  const helping = useShell((s) => s.marketHelp);
  const setHelping = useShell((s) => s.setMarketHelp);
  const look = useLevelLooks();
  // `?levels=1` (только разработка) — сразу открыть список уровней, для скриншотов.
  const [levelsOpen, setLevelsOpen] = useState(() => import.meta.env.DEV && new URLSearchParams(location.search).get("levels") === "1");

  let body: ReactNode;
  if (!contribution) {
    body = error ? (
      <p className="text-label text-text-secondary">Нет связи с сервером — вклад покажем позже.</p>
    ) : (
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-md" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
    );
  } else {
    const c = contribution;
    const current = look(c.level);
    const next = c.nextLevelAt === null ? null : look(c.level + 1);
    const progress = c.nextLevelAt === null ? 100 : Math.min(100, Math.max(0, ((c.total - c.levelFrom) / (c.nextLevelAt - c.levelFrom)) * 100));
    const step = signedIn && c.scope === "USER" ? percentileStep(c.percentile) : null;
    body = (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-bg-app">
            {current.icon ? <img src={current.icon} alt="" className="size-10 object-contain" /> : <span className="text-title-sm text-text-secondary">{c.level}</span>}
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-body-lg font-semibold text-text-primary">{current.name}</p>
            <p className="text-label text-text-secondary">Уровень {c.level} из 12</p>
          </div>
          {step !== null && (
            <span className="ml-auto shrink-0">
              <Badge className="border-icon-accent text-text-accent">топ-{step} % за месяц</Badge>
            </span>
          )}
        </div>
        <p className="text-body text-text-primary">
          <span className="text-title-sm font-semibold">{count(c.total)}</span> {plural(c.total, "поиск", "поиска", "поисков")} для общих цен
          <span className="text-text-secondary"> · за 7 дней {count(c.week)}</span>
        </p>
        <div className="flex flex-col gap-1">
          <div role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="До следующего уровня" className="h-1.5 overflow-hidden rounded-full bg-bg-active">
            <div className="h-full rounded-full bg-icon-accent transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <p className="flex justify-between gap-3 text-caption text-text-secondary">
            <span>{next && c.nextLevelAt !== null ? `ещё ${count(c.nextLevelAt - c.total)} до «${next.name}»` : "Высший уровень — спасибо!"}</span>
            {c.nextLevelAt !== null && <span className="shrink-0 text-text-primary">{percentText(progress)} уровня</span>}
          </p>
        </div>
        {c.scope === "DEVICE" && <p className="text-caption text-text-secondary">Вклад этого компьютера. Войдите, чтобы он сохранился в аккаунте.</p>}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Вклад в сообщество"
        aside={
          contribution && (
            <Button variant="ghost" icon={ListOrdered} className="-my-1 h-7 text-label" onClick={() => setLevelsOpen(true)}>
              Все уровни
            </Button>
          )
        }
      />
      <CardSection className="flex flex-col gap-3">
        <p className="text-label text-text-secondary">Приложение в фоне ищет цены для всех: билды, боссы, кластеры. Каждый поиск делает цены точнее.</p>
        {body}
        {contribution && <LevelsDialog open={levelsOpen} onOpenChange={setLevelsOpen} total={contribution.total} level={contribution.level} look={look} />}
        {!helping && (
          <div className="flex items-center gap-3 rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2">
            <p className="flex-1 text-label text-text-primary">Помощь в оценке цен выключена.</p>
            <Button variant="ghost" className="h-7 text-label" onClick={() => setHelping(true)}>
              Включить
            </Button>
          </div>
        )}
      </CardSection>
    </Card>
  );
}

/** Все 12 уровней: пройденные, текущий с процентом и сколько осталось до остальных. */
function LevelsDialog({ open, onOpenChange, total, level, look }: { open: boolean; onOpenChange: (open: boolean) => void; total: number; level: number; look: (level: number) => LevelLook }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Уровни вклада" description={`У вас ${count(total)} ${plural(total, "поиск", "поиска", "поисков")}. Уровень — по поискам за всё время.`} className="w-130">
      <ul className="flex flex-col gap-1">
        {CONTRIBUTION_LEVELS.map((def, i) => {
          const n = i + 1;
          const { name, icon } = look(n);
          const progress = levelProgress(n, total);
          const done = n < level || (n === level && n === CONTRIBUTION_LEVELS.length);
          const current = n === level;
          return (
            <li key={def.tradeId} className={cx("flex items-center gap-3 rounded-md px-2 py-1.5", current && "bg-bg-selected")}>
              <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-bg-app", n > level && "opacity-50")}>
                {icon ? <img src={icon} alt="" className="size-7 object-contain" /> : <span className="text-label text-text-secondary">{n}</span>}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className={cx("truncate text-body", current ? "font-semibold text-text-primary" : n > level ? "text-text-secondary" : "text-text-primary")}>{name}</span>
                <span className="text-caption text-text-secondary">
                  Уровень {n} · {def.from === 0 ? "с первого поиска" : `от ${count(def.from)} ${plural(def.from, "поиска", "поисков", "поисков")}`}
                </span>
              </div>
              <div className="flex w-32 shrink-0 flex-col items-end gap-1">
                {done ? (
                  <span className="flex items-center gap-1 text-label text-status-success-fg">
                    <Check aria-hidden className="size-3.5" />
                    {n === CONTRIBUTION_LEVELS.length ? "получен" : "пройден"}
                  </span>
                ) : (
                  <>
                    <span className={cx("text-label", current ? "text-text-primary" : "text-text-secondary")}>
                      {current ? `${percentText(progress)} взято` : `ещё ${count(def.from - total)}`}
                    </span>
                    {current && (
                      <span className="h-1 w-full overflow-hidden rounded-full bg-bg-active">
                        <span className="block h-full rounded-full bg-icon-accent" style={{ width: `${progress}%` }} />
                      </span>
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

function PoeAccountCard() {
  const poe1League = useCurrentLeague("poe1");
  const poe2League = useCurrentLeague("poe2");
  const stash = useStash((s) => s.status);
  const openModule = useShell((s) => s.openModule);
  const setGame = useShell((s) => s.setGame);
  // Тайник есть только в PoE 1.
  const openStash = () => {
    setGame("poe1");
    openModule("stash");
  };

  useEffect(() => {
    if (!inTauri || useStash.getState().demo) return;
    invoke<StashStatus>("stash_status").then((status) => useStash.setState({ status }), () => undefined);
  }, []);

  return (
    <Card>
      <CardHeader title="Аккаунт Path of Exile" />
      <CardSection className="flex flex-col gap-2">
        <Fact label="Лига PoE 1">{poe1League?.name ?? "—"}</Fact>
        <Fact label="Лига PoE 2">{poe2League?.name ?? "—"}</Fact>
        <Fact label="Тайник PoE 1">
          {stash?.connected && stash.account ? (
            <button type="button" onClick={openStash} className="text-text-accent hover:underline">
              {stash.account}
            </button>
          ) : (
            <Button variant="ghost" icon={Archive} className="-my-1 h-7 text-label" onClick={openStash}>
              Подключить тайник
            </Button>
          )}
        </Fact>
        <p className="text-caption text-text-secondary">Вход на сайт PoE (POESESSID) хранится только на этом компьютере и на наш сервер не отправляется.</p>
      </CardSection>
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3 text-body">
      <span className="text-text-secondary">{label}</span>
      <span className="min-w-0 truncate text-right text-text-primary">{children}</span>
    </div>
  );
}

/** `on` — доступно; `invite` — вошёл, но нужно право; `locked` — откроется после входа. */
type FeatureState = "on" | "invite" | "locked";
type Feature = { icon: LucideIcon; title: string; text: string; state: FeatureState };

/**
 * Что даёт аккаунт — плитками с иконкой и описанием. Вошедшему — что доступно и что по приглашению,
 * гостю — всё, что откроется после входа (сразу под шапкой). Во всю ширину страницы.
 */
function CapabilitiesCard({ signedIn }: { signedIn: boolean }) {
  const profile = useProfileData((p) => p.profile);
  const permissions = profile?.permissions ?? [];
  const admin = profile?.role === "ADMIN" || profile?.role === "OWNER";
  const base: FeatureState = signedIn ? "on" : "locked";
  const features: Feature[] = [
    {
      icon: RefreshCw,
      title: "Синхронизация",
      text: "Закладки, история, пины, Watchlist и билды — общие с расширением браузера и другими компьютерами.",
      state: base,
    },
    { icon: House, title: "Хайдауты на сервере", text: "Храните свои хайдауты и делитесь ими с другими игроками.", state: base },
    {
      icon: TrendingUp,
      title: "Цена билдов",
      text: "Цена каждого этапа билда, график и уведомления, когда она заметно меняется.",
      state: !signedIn ? "locked" : permissions.includes("builds.track") ? "on" : "invite",
    },
    { icon: Award, title: "Вклад в аккаунте", text: "Уровень и место среди пользователей сохраняются — и на другом компьютере, и после переустановки.", state: base },
    ...(admin ? [{ icon: ShieldCheck, title: "Панель администратора", text: "Лиги и цены, пользователи, релизы и модерация.", state: "on" as const }] : []),
  ];
  const available = features.filter((f) => f.state === "on").length;

  return (
    <Card>
      <CardHeader
        title={signedIn ? "Возможности аккаунта" : "Что даёт аккаунт"}
        aside={signedIn ? `доступно ${available} из ${features.length}` : "откроется после входа через Discord"}
      />
      <CardSection className={cx("grid grid-cols-2 gap-2", features.length > 4 ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
        {features.map((f) => (
          <FeatureTile key={f.title} feature={f} />
        ))}
      </CardSection>
    </Card>
  );
}

function FeatureTile({ feature }: { feature: Feature }) {
  const Icon = feature.icon;
  // Гостю плитки — реклама входа: яркие, с замком; приглушена только недоступная вошедшему.
  const on = feature.state !== "invite";
  return (
    <div className={cx("flex flex-col gap-2 rounded-md border p-3", on ? "border-border-subtle bg-bg-app" : "border-dashed border-border-default")}>
      <div className="flex items-start justify-between gap-2">
        <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-md", on ? "bg-bg-selected text-icon-accent" : "bg-bg-hover text-icon-default")}>
          <Icon aria-hidden className="size-4.5" />
        </span>
        {feature.state === "on" && <StatusBadge status="success">доступно</StatusBadge>}
        {feature.state === "invite" && <Badge tone="muted">по приглашению</Badge>}
        {feature.state === "locked" && (
          <Badge tone="muted">
            <Lock aria-hidden className="size-3" />
            после входа
          </Badge>
        )}
      </div>
      <p className={cx("text-body font-semibold", on ? "text-text-primary" : "text-text-secondary")}>{feature.title}</p>
      <p className="-mt-1 text-label text-text-secondary">{feature.text}</p>
    </div>
  );
}

function DiscordCard() {
  const enabled = useShell((s) => s.discordPresence);
  const setEnabled = useShell((s) => s.setDiscordPresence);
  const state = useDiscord((d) => d.status?.state);
  return (
    <Card>
      <CardHeader title="Discord" aside={state === "connected" ? <StatusBadge status="success">Discord на связи</StatusBadge> : state ? "Discord не запущен" : null} />
      <CardSection className="flex flex-col gap-2">
        <Switch checked={enabled} onCheckedChange={setEnabled} label="Показывать статус в Discord" />
        <p className="text-label text-text-secondary">«Торгует в Path of Exile» в вашем профиле Discord, пока открыто приложение. Нужен запущенный клиент Discord.</p>
      </CardSection>
    </Card>
  );
}

const KIND_ICON = { DESKTOP: Monitor, EXTENSION: Puzzle, ADMIN_PANEL: ShieldCheck } as const;
const KIND_LABEL: Record<string, string> = { DESKTOP: "приложение", EXTENSION: "расширение", ADMIN_PANEL: "админка" };

function DevicesCard() {
  const devices = useProfileData((p) => p.devices);
  const offline = useAccount((a) => a.status?.offline ?? false);
  return (
    <Card>
      <CardHeader title="Устройства, где выполнен вход" aside={devices ? count(devices.length) : null} />
      <CardSection>
        {devices === null ? (
          <p className="text-label text-text-secondary">{offline ? "нет связи с сервером" : "загрузка…"}</p>
        ) : (
          <ul className="flex flex-col">
            {devices.map((d) => {
              const Icon = KIND_ICON[d.kind as keyof typeof KIND_ICON] ?? Monitor;
              return (
                <li key={d.id} className="flex items-center gap-3 border-b border-border-subtle py-2 last:border-b-0">
                  <Icon aria-hidden className="size-4 shrink-0 text-text-secondary" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-body text-text-primary">
                      {d.name} {d.current && <StatusBadge status="info">это устройство</StatusBadge>}
                    </p>
                    <p className="text-caption text-text-secondary">
                      {KIND_LABEL[d.kind] ?? d.kind} · был в сети {dateTime(d.lastSeenAt)} · вход до {dateTime(d.signedInUntil)}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    className="h-7 text-label"
                    onClick={() =>
                      revokeDevice(d.id).then(() => {
                        if (!d.current) reloadProfile(true);
                      }, fail("Устройство не отключено"))
                    }
                  >
                    Выйти на нём
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardSection>
    </Card>
  );
}

function DangerCard() {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader title="Данные аккаунта" />
      <CardSection className="flex flex-wrap items-center gap-2">
        <Button
          icon={Download}
          onClick={() => exportAccount().then((path) => toast({ status: "success", title: "Данные выгружены", description: path }), fail("Выгрузка не удалась"))}
        >
          Выгрузить мои данные
        </Button>
        <Button variant="danger-ghost" icon={Trash2} onClick={() => setConfirmDelete(true)}>
          Удалить аккаунт
        </Button>
        <p className="ml-auto flex items-center gap-1.5 text-caption text-text-secondary">
          <UserRound aria-hidden className="size-3.5" />
          Выгрузка — JSON со всеми записями аккаунта в папку «Загрузки».
        </p>
      </CardSection>
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Удалить аккаунт?"
        description="Аккаунт, вход через Discord, вклад и все устройства удаляются на сервере сразу и навсегда. Данные на этом компьютере останутся."
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Отмена</Button>
            <Button
              variant="primary"
              icon={Trash2}
              disabled={busy}
              onClick={() => {
                setBusy(true);
                deleteAccount()
                  .then(() => setConfirmDelete(false), fail("Аккаунт не удалён"))
                  .finally(() => setBusy(false));
              }}
            >
              Удалить навсегда
            </Button>
          </>
        }
      />
    </Card>
  );
}
