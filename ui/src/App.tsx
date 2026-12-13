import { useEffect } from "react";
import { Coins, PanelRightClose, PanelRightOpen, ScrollText, Wrench } from "lucide-react";
import {
  AppShell,
  CommandPalette,
  CurrencyIconsProvider,
  CurrentItemPanel,
  DesignSystemProvider,
  IconButton,
  PRICE_MODES,
  Sidebar,
  SplashScreen,
  StatusBar,
  TitleBar,
  WindowControls,
  useHotkey,
  type PaletteItem,
  type PriceMode,
} from "@/design-system";
import { PriceDisplay, PriceModePicker, usePriceMode, usePriceModeSync } from "@/app/price-mode";
import { useEquippedWeaponSync } from "@/app/weapon";
import { usePoe2PoolSync } from "@/modules/poe2/item-pool/store";
import { useShell } from "@/app/store";
import { ADMIN_MODULE_ID, DEVELOPER_MODULE_ID, PROFILE_MODULE_ID, useModules } from "@/app/modules";
import { AccountNavButton } from "@/modules/profile/AccountNavButton";
import { useAdminAccessSync } from "@/modules/admin/access";
import { useWindowControls } from "@/app/window";
import { gameStatusItem, useGameStatus, useGameStatusSync } from "@/app/game";
import { serverStatusItem, useServerStatus, useServerStatusSync } from "@/app/server";
import { extensionStatusItem, useExtensionStatus, useExtensionStatusSync } from "@/app/extension";
import { useDiscordStatusSync } from "@/app/discord";
import { useMarketSync } from "@/app/market";
import { useBuildPriceEventsSync } from "@/app/build-tracking";
import { useLootFilterEvents } from "@/modules/loot-filter/api";
import { usePlannerSync } from "@/modules/pob-builds/planner";
import { datasetStatusItem, NeedConnection, useCurrentDatasetStatus, useDatasetStatusSync } from "@/app/dataset";
import { LeaguePicker, useLeaguesStatusSync } from "@/app/leagues";
import { GameSwitch, useCurrentGame, useGameAutoSwitch } from "@/app/current-game";
import { useCaptureSync } from "@/app/appraise";
import { useGameHotkeysSync } from "@/app/hotkeys";
import { useAccountStatusSync } from "@/app/account";
import { useSyncStatusSync } from "@/app/sync";
import { useWatchlistSync } from "@/app/watchlist";
import { pricesStatusItem, useGamePrices, usePricesSync, useCurrencyIcons } from "@/app/prices";
import { useStartup } from "@/app/startup";
import { splashVersion } from "@/app/SplashReplay";
import { DevBadge } from "@/app/DevBadge";
import { PageErrorBoundary } from "@/app/PageErrorBoundary";
import { MandatoryUpdateScreen, UpdateTitleAction, useUpdaterStatusSync, WhatsNewDialog } from "@/app/updater";
import { ChangelogDialog, openChangelog } from "@/app/changelog";
import { useFarmLogSync } from "@/modules/bosses/runs";
import { KillDialogHost } from "@/modules/bosses/KillDialog";

/** При ширине окна меньше 1360 правая панель скрывается автоматически (app-shell.md). */
const NARROW_QUERY = "(max-width: 1359px)";

/** В режиме разработки экран запуска можно пропустить: `?splash=0` (для скриншотов). */
const SKIP_SPLASH = import.meta.env.DEV && new URLSearchParams(location.search).get("splash") === "0";

export default function App() {
  const s = useShell();
  const windowControls = useWindowControls();
  const { modules, navGroups, navFooter, navFooterTop, find } = useModules();
  const active = find(s.activeModule);
  const ActivePage = active.component;
  const startup = useStartup(SKIP_SPLASH);

  useGameStatusSync();
  useGameAutoSwitch();
  useServerStatusSync();
  useExtensionStatusSync();
  useDiscordStatusSync();
  useMarketSync();
  useBuildPriceEventsSync();
  useLootFilterEvents();
  usePlannerSync();
  useDatasetStatusSync();
  useLeaguesStatusSync();
  usePricesSync();
  usePriceModeSync();
  useEquippedWeaponSync();
  usePoe2PoolSync();
  useCaptureSync();
  useGameHotkeysSync();
  useAccountStatusSync();
  useAdminAccessSync();
  useSyncStatusSync();
  useWatchlistSync();
  useUpdaterStatusSync();
  // Лог игры для «Фарм → Боссы»: тост «Записать дроп?» после захода — на любой вкладке.
  useFarmLogSync();
  // Цены, курс, валюта и иконки валют — той игры, что выбрана в шапке.
  const currentGame = useCurrentGame();
  const currencyIcons = useCurrencyIcons(currentGame);
  const prices = useGamePrices(currentGame, (p) => p);
  const priceMode = usePriceMode((p) => p.mode);
  const setPriceMode = usePriceMode((p) => p.setMode);
  const game = useGameStatus();
  const server = useServerStatus();
  const extension = useExtensionStatus();
  // Справочник той игры, что выбрана в шапке: PoE2 без набора не должна закрывать модули PoE1 и наоборот.
  const dataset = useCurrentDatasetStatus();
  // Без справочника модули работать не могут; настройки, профиль и режим разработки — могут (там чинят адрес сервера).
  const needConnection = dataset?.state === "missing" && active.id !== DEVELOPER_MODULE_ID && active.id !== "settings" && active.id !== PROFILE_MODULE_ID && active.id !== ADMIN_MODULE_ID;

  useHotkey(s.hotkeys.palette.join("+"), () => s.setPaletteOpen(true), startup.phase === "done");

  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const apply = () => mq.matches && useShell.getState().setPanelHidden(true);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  // Панель «Текущий предмет» — только когда предмет есть.
  const item = s.currentItem;
  const showPanel = !!item && !s.panelHidden;

  const paletteItems: PaletteItem[] = [
    ...modules.map((m) => ({
      id: `module-${m.id}`,
      group: "Модули",
      label: m.label,
      icon: m.icon,
      keywords: m.keywords,
      onSelect: () => s.openModule(m.id),
    })),
    ...(item
      ? [
          {
            id: "cmd-panel",
            group: "Команды",
            label: s.panelHidden ? "Показать текущий предмет" : "Скрыть текущий предмет",
            icon: s.panelHidden ? PanelRightOpen : PanelRightClose,
            onSelect: () => s.setPanelHidden(!s.panelHidden),
          },
        ]
      : []),
    {
      id: "cmd-changelog",
      group: "Команды",
      label: "История изменений",
      icon: ScrollText,
      keywords: "changelog что нового версии релизы обновления",
      onSelect: () => openChangelog(),
    },
    ...(Object.keys(PRICE_MODES) as PriceMode[])
      .filter((mode) => mode !== priceMode)
      .map((mode) => ({
        id: `cmd-price-mode-${mode}`,
        group: "Команды",
        label: `Валюта цен: ${PRICE_MODES[mode].label}`,
        icon: Coins,
        keywords: `валюта цены chaos divine ${PRICE_MODES[mode].hint}`,
        onSelect: () => setPriceMode(mode),
      })),
  ];

  return (
    <DesignSystemProvider>
      <CurrencyIconsProvider icons={currencyIcons}>
      <PriceDisplay game={currentGame}>
      <AppShell
        titlebar={
          <TitleBar
            badge={s.developerMode && <DevBadge />}
            league={
              <>
                <GameSwitch />
                <LeaguePicker />
              </>
            }
            currency={<PriceModePicker game={currentGame} />}
            onSearchClick={() => s.setPaletteOpen(true)}
            actions={
              <>
                <UpdateTitleAction />
                {s.developerMode && (
                  <IconButton
                    icon={Wrench}
                    label="Режим разработки"
                    active={active.id === DEVELOPER_MODULE_ID}
                    onClick={() => s.openModule(DEVELOPER_MODULE_ID)}
                    className="size-7"
                  />
                )}
                {item && s.panelHidden && (
                  <IconButton icon={PanelRightOpen} label="Показать текущий предмет" onClick={() => s.setPanelHidden(false)} className="size-7" />
                )}
              </>
            }
            windowControls={windowControls && <WindowControls {...windowControls} />}
          />
        }
        sidebar={
          <Sidebar
            groups={navGroups}
            footerItems={navFooter}
            footerTopItems={navFooterTop}
            account={<AccountNavButton collapsed={s.sidebarCollapsed} active={active.id === PROFILE_MODULE_ID} onOpen={() => s.openModule(PROFILE_MODULE_ID)} />}
            activeId={active.id}
            onSelect={s.openModule}
            collapsed={s.sidebarCollapsed}
            onCollapsedChange={s.setSidebarCollapsed}
          />
        }
        panel={
          showPanel && (
            <CurrentItemPanel
              item={item}
              caught={s.caughtAt ? `пойман в ${s.caughtAt}` : undefined}
              targets={modules.filter((m) => m.acceptsItem).map((m) => ({ id: m.id, label: m.label, icon: m.icon }))}
              activeModuleId={active.id}
              onSend={s.openModule}
              onHide={() => s.setPanelHidden(true)}
              checkHotkey={s.hotkeys.check}
            />
          )
        }
        statusbar={<StatusBar items={[gameStatusItem(game), serverStatusItem(server), datasetStatusItem(dataset), pricesStatusItem(prices), extensionStatusItem(extension)].filter((i) => i !== null)} hint={`${s.hotkeys.palette.join(" + ")} — поиск и команды`} />}
      >
        {needConnection && dataset ? <NeedConnection status={dataset} /> : <PageErrorBoundary resetKey={active.id}><ActivePage key={active.id} /></PageErrorBoundary>}
      </AppShell>
      <MandatoryUpdateScreen />
      <WhatsNewDialog enabled={startup.phase === "done"} />
      <ChangelogDialog />
      <KillDialogHost />
      <CommandPalette open={s.paletteOpen} onOpenChange={s.setPaletteOpen} items={paletteItems} groups={["Модули", "Команды"]} />
      {startup.phase !== "done" && <SplashScreen steps={startup.steps} version={splashVersion(s.developerMode)} leaving={startup.phase === "leaving"} />}
      </PriceDisplay>
      </CurrencyIconsProvider>
    </DesignSystemProvider>
  );
}
