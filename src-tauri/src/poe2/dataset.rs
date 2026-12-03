//! Набор данных PoE2: `GET /v1/poe2/bootstrap`, кэш в `poe2\datasets\`, справочник в памяти.
//!
//! Как набор PoE1 (`crate::dataset`) и на той же инфраструктуре — загрузка с проверкой sha256,
//! установка через `.part`, событие `dataset-status` (с `game: poe2`), — но свой поток
//! `poe2-dataset-sync` и свой справочник: модули PoE1 набора PoE2 не видят.

use std::path::Path;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager, State};

use super::catalog::{Poe2Catalog, Poe2CatalogItem};
use super::map_search;
use crate::api::Api;
use crate::dataset::model::{ItemClass, Manifest};
use crate::dataset::{
    download, file_of, has_file, parse_ascendancies, parse_item_mods, parse_trade_stats, DatasetSource, DatasetState, DatasetStatus, DatasetStore, ASCENDANCIES_FILE,
    ITEM_MODS, TRADE_STATS,
};
use crate::game::Game;

const BOOTSTRAP: &str = "/v1/poe2/bootstrap";
const REFRESH: Duration = Duration::from_secs(60 * 60);
const RETRY: Duration = Duration::from_secs(60);

struct Inner {
    status: DatasetStatus,
    catalog: Option<Arc<Poe2Catalog>>,
}

pub struct Poe2DatasetService {
    inner: Mutex<Inner>,
    wake: Mutex<Sender<()>>,
}

impl Poe2DatasetService {
    pub fn catalog(&self) -> Option<Arc<Poe2Catalog>> {
        self.inner.lock().unwrap().catalog.clone()
    }

    pub fn status(&self) -> DatasetStatus {
        self.inner.lock().unwrap().status.clone()
    }

    pub fn wake(&self) {
        let _ = self.wake.lock().unwrap().send(());
    }
}

pub fn start(app: &AppHandle, app_root: &Path) {
    let (tx, rx) = mpsc::channel();
    let status = DatasetStatus {
        game: Game::Poe2,
        state: DatasetState::Loading,
        syncing: false,
        dataset_id: None,
        generated_at: None,
        counts: None,
        source: None,
        checked_at: None,
        error: None,
    };
    app.manage(Poe2DatasetService { inner: Mutex::new(Inner { status, catalog: None }), wake: Mutex::new(tx) });

    let store = DatasetStore::at(app_root.join("poe2").join("datasets"));
    let app = app.clone();
    thread::Builder::new().name("poe2-dataset-sync".into()).spawn(move || run(app, store, rx)).expect("spawn poe2 dataset sync");
}

fn run(app: AppHandle, store: DatasetStore, wake: Receiver<()>) {
    let service = app.state::<Poe2DatasetService>();

    if let Some(id) = store.current_id() {
        match load(&store, &id) {
            Ok(catalog) => set_catalog(&service, catalog, DatasetSource::Cache),
            Err(e) => service.inner.lock().unwrap().status.error = Some(format!("кэш набора PoE2 {id} не прочитан: {e}")),
        }
    }
    publish(&app, &service);

    loop {
        service.inner.lock().unwrap().status.syncing = true;
        publish(&app, &service);

        let current = service.catalog().map(|c| c.manifest.dataset_id.clone());
        let api = app.state::<Arc<Api>>().inner().clone();
        let outcome = sync(&api, &store, current.as_deref());

        let updated = matches!(outcome, Ok(Some(_)));
        let failed = outcome.is_err();
        {
            let mut inner = service.inner.lock().unwrap();
            inner.status.error = outcome.as_ref().err().cloned();
            inner.status.syncing = false;
            inner.status.checked_at = Some(now_ms());
        }
        if let Ok(Some(catalog)) = outcome {
            set_catalog(&service, catalog, DatasetSource::Network);
        }
        {
            let mut inner = service.inner.lock().unwrap();
            inner.status.state = if inner.catalog.is_some() { DatasetState::Ready } else { DatasetState::Missing };
        }
        publish(&app, &service);
        if updated {
            store.cleanup();
        }

        let interval = if failed || service.catalog().is_none() { RETRY } else { REFRESH };
        match wake.recv_timeout(interval) {
            Ok(()) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

fn set_catalog(service: &Poe2DatasetService, catalog: Poe2Catalog, source: DatasetSource) {
    let mut inner = service.inner.lock().unwrap();
    inner.status.state = DatasetState::Ready;
    inner.status.dataset_id = Some(catalog.manifest.dataset_id.clone());
    inner.status.generated_at = Some(catalog.manifest.generated_at.clone());
    inner.status.counts = Some(catalog.manifest.counts.clone());
    inner.status.source = Some(source);
    inner.catalog = Some(Arc::new(catalog));
}

/// Одна проверка: `Ok(Some)` — скачан и поставлен новый набор, `Ok(None)` — текущий актуален.
fn sync(api: &Api, store: &DatasetStore, current: Option<&str>) -> Result<Option<Poe2Catalog>, String> {
    let Some((manifest, files)) = download(api, BOOTSTRAP, current)? else { return Ok(None) };
    // Разбираем до установки: битый JSON не должен стать текущим набором.
    let catalog = build(manifest.clone(), |name| file_of(&files, name).map(<[u8]>::to_vec))?;
    store.install(&manifest, &files).map_err(|e| format!("набор PoE2 не сохранён: {e}"))?;
    Ok(Some(catalog))
}

fn load(store: &DatasetStore, id: &str) -> Result<Poe2Catalog, String> {
    let manifest = store.read_manifest(id)?;
    build(manifest.clone(), |name| store.read_file(id, &manifest, name))
}

fn build(manifest: Manifest, file: impl Fn(&str) -> Result<Vec<u8>, String>) -> Result<Poe2Catalog, String> {
    let items: Vec<Poe2CatalogItem> = serde_json::from_slice(&file("items.json")?).map_err(|e| format!("items.json не разобран: {e}"))?;
    let classes: Vec<ItemClass> = serde_json::from_slice(&file("classes.json")?).map_err(|e| format!("classes.json не разобран: {e}"))?;
    // Необязательные файлы: не разобран — набор всё равно ставим.
    let trade_stats = has_file(&manifest, TRADE_STATS).then(|| file(TRADE_STATS).and_then(|b| parse_trade_stats(&b)));
    let item_mods = has_file(&manifest, ITEM_MODS).then(|| file(ITEM_MODS).and_then(|b| parse_item_mods(&b)));
    let map_search = has_file(&manifest, map_search::FILE).then(|| file(map_search::FILE).and_then(|b| map_search::parse(&b)));
    let ascendancies = has_file(&manifest, ASCENDANCIES_FILE).then(|| file(ASCENDANCIES_FILE).and_then(|b| parse_ascendancies(&b)));
    Ok(Poe2Catalog::new(manifest, items, classes, trade_stats, item_mods, map_search, ascendancies))
}

fn publish(app: &AppHandle, service: &Poe2DatasetService) {
    let _ = app.emit(crate::dataset::EVENT, service.status());
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Поиск по справочнику PoE2 (русские и английские названия). Пусто, пока справочника нет.
#[tauri::command]
pub fn poe2_catalog_search(service: State<Poe2DatasetService>, query: String, limit: Option<u32>) -> Vec<Poe2CatalogItem> {
    let limit = limit.unwrap_or(20).min(200) as usize;
    service.catalog().map(|c| c.search(&query, limit).into_iter().cloned().collect()).unwrap_or_default()
}

/// Запись справочника PoE2 по id.
#[tauri::command]
pub fn poe2_catalog_item(service: State<Poe2DatasetService>, id: String) -> Option<Poe2CatalogItem> {
    service.catalog().and_then(|c| c.get(&id).cloned())
}

/// Записи справочника PoE2 по id trade2 (`exalted`, `divine`…).
#[tauri::command]
pub fn poe2_catalog_by_trade_ids(service: State<Poe2DatasetService>, trade_ids: Vec<String>) -> Vec<Poe2CatalogItem> {
    let Some(catalog) = service.catalog() else { return Vec::new() };
    trade_ids.iter().filter_map(|id| catalog.by_trade_id(id).cloned()).collect()
}
