import type { ComponentType } from "react";
import { Archive, BarChart3, Bookmark, Castle, Dices, Eye, Funnel, Gem, History, House, LayoutGrid, Library, Pin, Regex, Settings, ShieldCheck, Skull, Tag, UserRound, Wrench, type LucideIcon } from "lucide-react";
import type { NavGroup } from "@/design-system";
import { PriceCheckPage } from "@/modules/price-check/PriceCheckPage";
import { AncientOrbPage } from "@/modules/ancient-orb/AncientOrbPage";
import { MapRegexPage } from "@/modules/map-regex/MapRegexPage";
import { ClustersPage } from "@/modules/clusters/ClustersPage";
import { PobBuildsPage } from "@/modules/pob-builds/PobBuildsPage";
import { WatchlistPage } from "@/modules/watchlist/WatchlistPage";
import { EconomyPage } from "@/modules/economy/EconomyPage";
import { StashPage } from "@/modules/stash/StashPage";
import { KingsmarchPage } from "@/modules/kingsmarch/KingsmarchPage";
import { BossesPage } from "@/modules/bosses/BossesPage";
import { BookmarksPage } from "@/modules/user-data/BookmarksPage";
import { HistoryPage } from "@/modules/user-data/HistoryPage";
import { PinsPage } from "@/modules/user-data/PinsPage";
import { SettingsPage } from "@/modules/settings/SettingsPage";
import { HideoutsPage } from "@/modules/hideouts/HideoutsPage";
import { LootFilterPage } from "@/modules/loot-filter/LootFilterPage";
import { DeveloperPage } from "@/modules/developer/DeveloperPage";
import { ProfilePage } from "@/modules/profile/ProfilePage";
import { AdminPage } from "@/modules/admin/AdminPage";
import { useAdminAccess } from "@/modules/admin/store";
import { ShowcasePage } from "@/showcase/ShowcasePage";
import type { Game } from "@/generated/Game";
import { useCurrentGame } from "./current-game";
import { useShell } from "./store";

/**
 * Описание модуля. Чтобы добавить модуль: сделать страницу в `modules/<имя>/`
 * и одну запись в списке ниже — навигация, палитра Ctrl+K и «Передать в модуль» подхватят её сами.
 * В навигацию попадают только работающие модули: заглушек «в разработке» нет.
 */
export type ModuleDef = {
  id: string;
  /** Подпись в навигации ≤ 22 символов. */
  label: string;
  icon: LucideIcon;
  /**
   * Группа навигации; `footer` — внизу сайдбара; `dev` — только при включённом режиме разработчика;
   * `account` — не в навигации: открывается кнопкой аккаунта внизу сайдбара и из палитры;
   * `admin` — внизу сайдбара над кнопкой аккаунта, только у кого есть право на админку.
   */
  group: "check" | "builds" | "craft" | "farm" | "data" | "dev" | "footer" | "account" | "admin";
  component: ComponentType;
  /** Можно ли передать в модуль текущий предмет. */
  acceptsItem?: boolean;
  /** Доп. слова для поиска в палитре. */
  keywords?: string;
  /** Для каких игр модуль: навигация и Ctrl+K показывают модули текущей игры. Не указано — только PoE1. */
  games?: Game[];
};

const BOTH_GAMES: Game[] = ["poe1", "poe2"];

export const DEVELOPER_MODULE_ID = "developer";

/** Инструменты разработчика — только при включённом режиме разработчика (Настройки). */
const DEV_MODULES: ModuleDef[] = [
  {
    id: DEVELOPER_MODULE_ID,
    label: "Режим разработки",
    icon: Wrench,
    group: "dev",
    component: DeveloperPage,
    keywords: "разработчик разработка отладка devtools сервер симуляция",
    games: BOTH_GAMES,
  },
  { id: "showcase", label: "Витрина", icon: LayoutGrid, group: "dev", component: ShowcasePage, keywords: "дизайн-система компоненты экраны", games: BOTH_GAMES },
];

const PRICE_CHECK: ModuleDef = {
  id: "price-check",
  label: "Price check",
  icon: Tag,
  group: "check",
  component: PriceCheckPage,
  acceptsItem: true,
  keywords: "цена проверка",
  games: BOTH_GAMES,
};

const WATCHLIST: ModuleDef = {
  id: "watchlist",
  label: "Watchlist",
  icon: Eye,
  group: "check",
  component: WatchlistPage,
  keywords: "отслеживание избранное цены список",
  games: BOTH_GAMES,
};

/** Цены лиги по разделам, как Economy на poe.ninja. */
const ECONOMY: ModuleDef = {
  id: "economy",
  label: "Экономика",
  icon: BarChart3,
  group: "check",
  component: EconomyPage,
  keywords: "цены экономика poe.ninja валюта эссенции скарабеи карты уники камни базы economy руны омены",
  games: BOTH_GAMES,
};

/** Стоимость тайника аккаунта PoE и снапшоты (вход по POESESSID, хранение — локально). */
const STASH: ModuleDef = {
  id: "stash",
  label: "Тайник",
  icon: Archive,
  group: "check",
  component: StashPage,
  keywords: "тайник вкладки stash tabs снапшот snapshot стоимость доход в час net worth poesessid аккаунт",
};

/** Данные сайта торговли — общие с расширением браузера (Ф10). */
const TRADE_DATA: ModuleDef[] = [
  { id: "bookmarks", label: "Закладки", icon: Bookmark, group: "data", component: BookmarksPage, keywords: "папки поиски сайт торговли trade", games: BOTH_GAMES },
  { id: "history", label: "История", icon: History, group: "data", component: HistoryPage, keywords: "поиски сайт торговли trade", games: BOTH_GAMES },
  { id: "pins", label: "Закреплённые", icon: Pin, group: "data", component: PinsPage, keywords: "пины лоты сайт торговли trade", games: BOTH_GAMES },
];

const ANCIENT_ORB: ModuleDef = {
  id: "ancient-orb",
  label: "Ancient Orb",
  icon: Dices,
  group: "craft",
  component: AncientOrbPage,
  keywords: "ancient древняя сфера казино учёт headhunter mageblood пояса",
};

const MAP_REGEX: ModuleDef = {
  id: "map-regex",
  label: "RegEx карт",
  icon: Regex,
  group: "craft",
  component: MapRegexPage,
  keywords: "regex регекс карты атлас моды сундук поиск map mods stash путевые камни таблички waystone tablet",
  games: BOTH_GAMES,
};

const CLUSTERS: ModuleDef = {
  id: "clusters",
  label: "Выгодные кластеры",
  icon: Gem,
  group: "craft",
  component: ClustersPage,
  keywords: "кластер кластерный самоцвет cluster jewel крафт craft фоссил ископаемые fossil notable прибыль roi",
};

/** Город Kalguur: подвкладки по механикам, первая — «Пыль» (что выгодно купить на разбор). */
const KINGSMARCH: ModuleDef = {
  id: "kingsmarch",
  label: "Kingsmarch",
  icon: Castle,
  group: "craft",
  component: KingsmarchPage,
  keywords: "kingsmarch кингсмарч пыль dust thaumaturgic disenchant разбор rog уники settlers kalguur",
};

/** Доход с боссов: EV, прибыль в час и риск по живым ценам (план shared/docs/boss-farm.md). */
const BOSSES: ModuleDef = {
  id: "bosses",
  label: "Боссы",
  icon: Skull,
  group: "farm",
  component: BossesPage,
  keywords: "боссы босс фарм boss farm pinnacle uber shaper elder sirus maven доход в час ttk дроп",
};

/** Библиотека сборок Path of Building (план shared/docs/pob-trader.md). */
const POB_BUILDS: ModuleDef = {
  id: "pob-builds",
  label: "Билды",
  icon: Library,
  group: "builds",
  component: PobBuildsPage,
  keywords: "pob path of building билд сборка гайд библиотека группы pobb trade покупки pob2 maxroll poe2db",
  games: BOTH_GAMES,
};

/** Файлы хайдаутов: свои на сервере и общие других игроков (shared/docs/hideouts.md). */
const HIDEOUTS: ModuleDef = {
  id: "hideouts",
  label: "Хайдауты",
  icon: House,
  group: "data",
  component: HideoutsPage,
  keywords: "хайдаут убежище hideout декорации импорт экспорт поделиться",
  games: BOTH_GAMES,
};

/** Лут-фильтр NeverSink: версия, стиль, автообновление (shared/docs/loot-filter.md). */
const LOOT_FILTER: ModuleDef = {
  id: "loot-filter",
  label: "Лут-фильтр",
  icon: Funnel,
  group: "data",
  component: LootFilterPage,
  keywords: "фильтр лута loot filter neversink фильтр предметов filterblade обновление строгость strict",
  games: BOTH_GAMES,
};

const SETTINGS: ModuleDef = {
  id: "settings",
  label: "Настройки",
  icon: Settings,
  group: "footer",
  component: SettingsPage,
  keywords: "горячие клавиши режим разработчика",
  games: BOTH_GAMES,
};

export const PROFILE_MODULE_ID = "profile";

/** Профиль: кнопка аккаунта внизу сайдбара, над «Настройками» (shared/docs/profile.md). */
const PROFILE: ModuleDef = {
  id: PROFILE_MODULE_ID,
  label: "Профиль",
  icon: UserRound,
  group: "account",
  component: ProfilePage,
  keywords: "аккаунт вход discord выйти устройства синхронизация вклад уровень",
  games: BOTH_GAMES,
};

export const ADMIN_MODULE_ID = "admin";

/** Админка: api-admin, который админ поднимает сам (shared/docs/admin-in-app.md). Видна по праву `admin.access`. */
const ADMIN: ModuleDef = {
  id: ADMIN_MODULE_ID,
  label: "Админка",
  icon: ShieldCheck,
  group: "admin",
  component: AdminPage,
  keywords: "админ администратор api-admin пользователи роли релизы лиги цены задачи воркер модерация",
  games: BOTH_GAMES,
};

const GROUP_LABELS: Record<Exclude<ModuleDef["group"], "footer" | "account" | "admin">, string> = {
  check: "Проверка",
  builds: "Билды",
  craft: "Крафт",
  farm: "Фарм",
  data: "Данные",
  dev: "Разработка",
};

const toNav = (m: ModuleDef) => ({ id: m.id, label: m.label, icon: m.icon });

export type ModuleSet = {
  modules: ModuleDef[];
  navGroups: NavGroup[];
  navFooter: ReturnType<typeof toNav>[];
  /** Над кнопкой аккаунта внизу сайдбара: «Админка». */
  navFooterTop: ReturnType<typeof toNav>[];
  /** Модуль по id; скрытый, неизвестный или другой игры — первый (в PoE1 — Price check). */
  find: (id: string) => ModuleDef;
};

function buildModuleSet(developerMode: boolean, game: Game, admin: boolean): ModuleSet {
  const modules = [
    PRICE_CHECK,
    WATCHLIST,
    ECONOMY,
    STASH,
    POB_BUILDS,
    ANCIENT_ORB,
    MAP_REGEX,
    CLUSTERS,
    KINGSMARCH,
    BOSSES,
    ...TRADE_DATA,
    HIDEOUTS,
    LOOT_FILTER,
    ...(developerMode ? DEV_MODULES : []),
    ...(admin ? [ADMIN] : []),
    PROFILE,
    SETTINGS,
  ].filter((m) => (m.games ?? ["poe1"]).includes(game));
  return {
    modules,
    navGroups: (Object.keys(GROUP_LABELS) as (keyof typeof GROUP_LABELS)[])
      .map((g) => ({ id: g, label: GROUP_LABELS[g], items: modules.filter((m) => m.group === g).map(toNav) }))
      .filter((g) => g.items.length > 0),
    navFooter: modules.filter((m) => m.group === "footer").map(toNav),
    navFooterTop: modules.filter((m) => m.group === "admin").map(toNav),
    find: (id) => modules.find((m) => m.id === id) ?? modules[0],
  };
}

/** Все сочетания заранее: селектор возвращает один и тот же объект (zustand не зациклит рендер). */
const SETS: Record<string, ModuleSet> = {};
for (const dev of [false, true])
  for (const admin of [false, true]) for (const game of ["poe1", "poe2"] as const) SETS[`${dev}|${admin}|${game}`] = buildModuleSet(dev, game, admin);

/** Модули с учётом режима разработчика, права на админку и текущей игры: переключатели сразу меняют навигацию. */
export function useModules(): ModuleSet {
  const game = useCurrentGame();
  const admin = useAdminAccess((a) => a.allowed);
  return useShell((s) => SETS[`${s.developerMode}|${admin}|${game}`]);
}
