use std::sync::Arc;

use serde::Serialize;
use tauri::Manager;
use ts_rs::TS;
use uuid::Uuid;

mod account;
mod admin;
mod api;
mod appraise;
mod capture;
mod chat;
mod clicker;
/// Расчёт «Выгодных кластеров» без Tauri: открыт для примера `clusters_offline`.
pub mod cluster_plans;
mod clusters;
mod dataset;
mod device;
mod discord;
mod economy;
mod extension;
mod farm;
mod farm_log;
mod game;
mod hideout;
mod hotkeys;
mod icons;
mod item_mods;
mod kingsmarch;
mod leagues;
mod loot_filter;
mod market;
mod overlay;
mod paths;
mod poe2;
mod pob;
mod pob_stage;
mod prices;
mod server;
mod stash;
mod sync;
mod trade;
mod updater;

/// Что ядро сообщает интерфейсу о себе. `Serialize` позволяет отдать структуру в JS как JSON.
#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
struct AppInfo {
    name: String,
    version: String,
    parser_version: String,
    /// Id устройства (`X-Device-Id`), см. `device.rs`.
    device_id: Uuid,
    /// Папка данных приложения.
    data_dir: String,
}

/// Команда, которую интерфейс вызывает через `invoke("app_info")`.
/// Подробнее о командах: https://tauri.app/develop/calling-rust/
#[tauri::command]
fn app_info(app: tauri::AppHandle, api: tauri::State<Arc<api::Api>>, paths: tauri::State<paths::AppPaths>) -> AppInfo {
    let package = app.package_info();
    AppInfo {
        name: package.name.clone(),
        version: package.version.to_string(),
        parser_version: item_parser::VERSION.to_string(),
        device_id: api.device_id(),
        data_dir: paths.root().display().to_string(),
    }
}

/// Открыть инструменты разработчика WebView (кнопка на странице «Режим разработки»). Есть только в отладочной сборке.
#[tauri::command]
fn open_devtools(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(debug_assertions)]
    {
        window.open_devtools();
        Ok(())
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = window;
        Err("DevTools доступны только в отладочной сборке (pnpm tauri dev)".into())
    }
}

/// Открыть ссылку из текста (описания релизов) в браузере. Только `https://` — другие схемы
/// (`file:`, протоколы приложений) из чужого markdown не открываем.
#[tauri::command]
fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if !url.starts_with("https://") {
        return Err("открываются только ссылки https://".into());
    }
    app.opener().open_url(&url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(hotkeys::plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .register_asynchronous_uri_scheme_protocol(icons::SCHEME, icons::handle)
        .setup(|app| {
            let paths = paths::AppPaths::resolve(app.handle())?;
            let device_id: Uuid = device::load_or_create(&paths);
            let app_root = paths.root().to_path_buf();
            app.manage(paths);
            game::start(app.handle());
            server::start(app.handle());
            let handle = app.handle().clone();
            app.manage(Arc::new(api::Api::new(device_id, move || handle.state::<server::ServerWatcher>().current_url())));
            dataset::start(app.handle(), &app_root);
            poe2::dataset::start(app.handle(), &app_root);
            leagues::start(app.handle(), &app_root);
            prices::start(app.handle(), &app_root);
            clusters::start(app.handle(), &app_root);
            farm::start(app.handle(), &app.state::<paths::AppPaths>());
            account::start(app.handle(), &app.state::<paths::AppPaths>());
            sync::start(app.handle(), &app.state::<paths::AppPaths>())?;
            // After the dataset, prices and sync it writes the boss journal through.
            farm_log::start(app.handle());
            stash::start(app.handle(), &app.state::<paths::AppPaths>());
            loot_filter::start(app.handle(), &app.state::<paths::AppPaths>());
            poe2::planner::start(app.handle(), &app.state::<paths::AppPaths>());
            market::start(app.handle());
            updater::start(app.handle(), &app_root);
            app.manage(admin::AdminService::default());
            app.manage(appraise::LastAppraisal::default());
            app.manage(poe2::appraise::LastPoe2Appraisal::default());
            capture::start(app.handle());
            app.manage(trade::live::LiveTradeService::new());
            hotkeys::start(app.handle(), &game::current(app.handle()));
            extension::start(app.handle());
            discord::start(app.handle(), &game::current(app.handle()));
            // Последним: создание окна крутит очередь сообщений, и главное окно уже вызывает
            // команды. Всё их состояние должно быть зарегистрировано до этого, иначе паника
            // внутри обработчика WebView2 роняет приложение (abort).
            overlay::create(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            open_devtools,
            open_link,
            game::game_status,
            server::server_status,
            account::account_status,
            account::account_login_start,
            account::account_login_cancel,
            account::account_logout,
            account::account_profile,
            account::account_devices,
            account::account_revoke_device,
            account::account_export,
            account::account_delete,
            account::account_contribution,
            admin::admin_request,
            admin::admin_log,
            admin::admin_log_clear,
            sync::sync_status,
            sync::sync_now,
            sync::sync_resolve,
            sync::sync_records,
            sync::sync_put,
            sync::sync_delete,
            sync::sync_sort_key_between,
            server::server_check_now,
            server::server_set_url,
            api::probe::api_probe,
            dataset::dataset_status,
            dataset::dataset_check_now,
            dataset::catalog_search,
            dataset::catalog_item,
            dataset::catalog_by_trade_ids,
            dataset::catalog_map_search,
            dataset::catalog_ascendancies,
            dataset::catalog_bosses,
            poe2::dataset::poe2_catalog_search,
            poe2::dataset::poe2_catalog_item,
            poe2::dataset::poe2_catalog_by_trade_ids,
            poe2::appraise::poe2_item_appraise,
            poe2::appraise::poe2_item_last_appraisal,
            poe2::trade::poe2_trade_variant_spec,
            poe2::map_search::poe2_catalog_map_search,
            trade::stats::trade_stats_lookup,
            trade::query::trade_query,
            economy::economy_overview,
            economy::economy_rows,
            kingsmarch::kingsmarch_dust,
            trade::item_search::trade_variant_spec,
            trade::live::trade_live_search,
            trade::live::trade_live_fetch,
            trade::estimate::trade_estimate,
            hideout::hideouts_local_files,
            hideout::hideouts_pick_file,
            hideout::hideouts_upload,
            hideout::hideouts_mine,
            hideout::hideouts_catalog,
            hideout::hideouts_get,
            hideout::hideouts_update,
            hideout::hideouts_delete,
            hideout::hideouts_download,
            hideout::hideouts_reveal,
            loot_filter::loot_filter_status,
            loot_filter::loot_filter_check,
            loot_filter::loot_filter_configure,
            loot_filter::loot_filter_plan,
            loot_filter::loot_filter_install,
            loot_filter::loot_filter_open_folder,
            loot_filter::loot_filter_open_filterblade,
            poe2::planner::planner_status,
            poe2::planner::planner_configure,
            poe2::planner::planner_scan,
            poe2::planner::planner_import,
            poe2::planner::planner_set_stage,
            poe2::planner::planner_next_stage,
            poe2::planner::planner_dismiss,
            poe2::planner::planner_refresh,
            poe2::planner::planner_open_folder,
            leagues::leagues_status,
            leagues::leagues_refresh,
            prices::prices_status,
            prices::prices_set_league,
            prices::prices_refresh,
            prices::price_get,
            prices::price_variants,
            prices::price_history,
            clusters::clusters_status,
            clusters::clusters_refresh,
            clusters::clusters_list,
            clusters::cluster_detail,
            clusters::cluster_base_check,
            clusters::clusters_set_own_prices,
            clusters::clusters_currency,
            farm::farm_bosses,
            farm::farm_boss,
            farm::farm_set_price_override,
            farm::farm_refresh_stats,
            farm::farm_kill_prices,
            farm::farm_expect_kills,
            farm_log::farm_log_configure,
            farm_log::farm_log_status,
            farm_log::farm_log_pick_file,
            farm_log::farm_drop_target,
            farm_log::farm_add_drop,
            appraise::item_appraise,
            appraise::item_last_appraisal,
            hotkeys::hotkeys_set,
            hotkeys::hotkeys_recording,
            capture::capture_from_clipboard,
            capture::poe2_capture_from_clipboard,
            overlay::overlay_show,
            overlay::overlay_hide,
            overlay::overlay_open_main,
            overlay::overlay_fit,
            extension::extension_status,
            extension::extension_open_trade,
            pob::pob_decode,
            pob::pob_fetch,
            pob::pob_open_page,
            pob::pob_share,
            pob::pob_open_in_pob,
            pob_stage::pob_stage,
            market::market_status,
            market::market_configure,
            market::tracking::build_tracking_enable,
            market::tracking::build_tracking_update,
            market::tracking::build_tracking_disable,
            market::tracking::build_tracking_refresh,
            market::tracking::build_price,
            market::tracking::build_prices,
            market::tracking::build_price_events,
            discord::discord_status,
            discord::discord_configure,
            discord::discord_reconnect,
            discord::discord_clear_log,
            stash::stash_status,
            stash::stash_connect,
            stash::stash_disconnect,
            stash::stash_refresh_tabs,
            stash::stash_select,
            stash::stash_cancel,
            stash::stash_take_snapshot,
            stash::stash_snapshots,
            stash::stash_snapshot_detail,
            stash::stash_snapshot_delete,
            stash::stash_debug_tab,
            stash::stash_debug_value,
            updater::updater_status,
            updater::updater_check,
            updater::updater_restart,
            updater::updater_dismiss_whats_new,
            updater::updater_changelog,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app, event| {
            // Hold-to-Click: не оставить кнопку мыши нажатой при выходе.
            if let tauri::RunEvent::Exit = event {
                clicker::shutdown();
            }
        });
}
