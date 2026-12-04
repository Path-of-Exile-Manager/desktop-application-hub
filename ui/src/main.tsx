import React from "react";
import ReactDOM from "react-dom/client";
import "./design-system/styles.css";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { useShell } from "./app/store";
import { inTauri } from "./app/window";
import { OverlayApp } from "./overlay/OverlayApp";

// Только для разработки: открыть нужное состояние по адресу, например
// http://localhost:1420/?module=craft&collapsed=1&panel=hidden&demo=problems
// или http://localhost:1420/?dev=1&module=developer
// (удобно для скриншотов и сверки с макетами — scripts/screenshots.ps1).
if (import.meta.env.DEV) {
  const q = new URLSearchParams(location.search);
  const s = useShell.getState();
  // dev=1 — включить режим разработчика (иначе «Режим разработки» и «Витрина» скрыты).
  if (q.has("dev")) s.setDeveloperMode(q.get("dev") === "1");
  const module = q.get("module");
  if (module) s.openModule(module);
  if (q.has("collapsed")) s.setSidebarCollapsed(q.get("collapsed") === "1");
  if (q.has("panel")) s.setPanelHidden(q.get("panel") === "hidden");
  if (q.get("demo") === "problems") s.setSim("game", "off");
  if (q.get("palette") === "1") s.setPaletteOpen(true);
  // demo=ancient — заменить учёт Ancient Orb демо-данными (затирает свои!).
  if (q.get("demo") === "ancient") {
    const [{ useAncientOrb }, { ancientDemoData }] = await Promise.all([
      import("./modules/ancient-orb/store"),
      import("./modules/ancient-orb/demo"),
    ]);
    useAncientOrb.getState().restore(ancientDemoData());
  }
  // demo=clusters — «Выгодные кластеры» с демо-целями (ядра в браузере нет).
  if (q.get("demo") === "clusters") {
    const [{ useClustersData }, { clustersDemo }] = await Promise.all([import("./modules/clusters/useClusters"), import("./modules/clusters/demo")]);
    useClustersData.setState(clustersDemo());
  }
  // demo=bosses — «Фарм → Боссы» с демо-боссами и расчётом в браузере (ядра нет), журнал убийств;
  // &tab=journal — вкладка «Журнал», &run=1 — идёт бой, &toast=run — тост после захода, &profile=log — «По логу».
  if (q.get("demo") === "bosses") {
    const [{ useBossesData }, { bossesDemo, installJournalDemo }, { useBossesView }] = await Promise.all([
      import("./modules/bosses/useBosses"),
      import("./modules/bosses/demo"),
      import("./modules/bosses/store"),
    ]);
    useBossesData.setState({ demo: bossesDemo() });
    installJournalDemo(q);
    const tab = q.get("tab");
    useBossesView.getState().set({ ...(tab === "journal" || tab === "calculator" ? { tab } : {}), ...(q.has("profile") ? { logProfile: q.get("profile") === "log" } : {}) });
  }
  // demo=profile — «Профиль» вошедшего, demo=profile-guest — гостя, demo=profile-signin — ждём вход (без ядра).
  const profileDemo = { profile: "signedIn", "profile-guest": "guest", "profile-signin": "signingIn" } as const;
  const profileKind = profileDemo[q.get("demo") as keyof typeof profileDemo];
  if (profileKind) {
    const { installProfileDemo } = await import("./modules/profile/demo");
    installProfileDemo(profileKind);
    if (!module) s.openModule("profile");
  }
  // changelog=1 — открыть «Историю изменений» (&version=0.8.1 — на этой версии; в браузере демо-релизы),
  // demo=whatsnew — окно «Обновлено до X».
  if (q.get("changelog") === "1" || q.get("demo") === "whatsnew") {
    const [{ openChangelog, DEMO_CHANGELOG }, { useUpdater }] = await Promise.all([import("./app/changelog"), import("./app/updater")]);
    if (q.get("changelog") === "1") openChangelog(q.get("version") ?? undefined);
    if (q.get("demo") === "whatsnew") {
      useUpdater.setState({
        status: {
          phase: "upToDate",
          currentVersion: DEMO_CHANGELOG[0].version,
          version: null,
          notes: null,
          pubDate: null,
          mandatory: false,
          downloaded: 0,
          total: null,
          error: null,
          checkedAt: null,
          settled: true,
          whatsNew: { version: DEMO_CHANGELOG[0].version, notes: DEMO_CHANGELOG[0].notes },
        },
      });
    }
  }
  // demo=admin — «Админка» с демо-ответами api-admin (&section=jobs — сразу на разделе).
  if (q.get("demo") === "admin") {
    const { installAdminDemo } = await import("./modules/admin/demo");
    installAdminDemo(q.get("section"));
    if (!module) s.openModule("admin");
  }
  // demo=stash — «Тайник» с демо-снапшотами (в tauri dev — настоящие цены и иконки), demo=stash-login — вход.
  if (q.get("demo") === "stash" || q.get("demo") === "stash-login") {
    const [{ useStash }, { stashDemo }] = await Promise.all([import("./modules/stash/stash"), import("./modules/stash/demo")]);
    const demo = await stashDemo();
    if (q.get("demo") === "stash-login") demo.status = { ...demo.status, connected: false, account: null, limits: [] };
    useStash.setState(demo);
  }
}

// Тот же фронтенд и для оверлея поверх игры (src-tauri/src/overlay.rs): какое окно — по его метке.
const isOverlay = inTauri && getCurrentWindow().label === "overlay";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isOverlay ? <OverlayApp /> : <App />}</React.StrictMode>,
);
