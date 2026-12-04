//! Лут-фильтр NeverSink (shared/docs/loot-filter.md): последняя версия — с нашего сервера
//! (`/v1/loot-filter`, `/v1/poe2/loot-filter`), файлы — с GitHub на коммите релиза, каждый
//! сверяется по git blob SHA-1. Ставятся 7 уровней строгости выбранного стиля в папку игры под
//! именами NeverSink: выбор фильтра в игре держится по имени файла и не сбивается.
//!
//! Чужое не трогаем: заменяется только файл, который мы записали и который с тех пор не менялся
//! (sha256 в `loot-filter.json`); остальное — по явному согласию в диалоге первой установки.
//! Файлы с другими именами (свои фильтры FilterBlade) не трогаются никогда.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use crate::api::{Api, Call, Reply};
use crate::game::Game;
use crate::paths::{game_folder, write_atomic, AppPaths};

pub const EVENT: &str = "loot-filter-updated";

const STATE_FILE: &str = "loot-filter.json";
/// Первая проверка — когда приложение уже поднялось, дальше — раз в 3 часа.
const FIRST_CHECK: Duration = Duration::from_secs(45);
const CHECK_EVERY: Duration = Duration::from_secs(3 * 60 * 60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(60);
const FILE_MAX_BYTES: u64 = 8 * 1024 * 1024;

// ---------- server ----------

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LootFilterFile {
    pub name: String,
    /// `filter` или `sound`.
    pub kind: String,
    pub url: String,
    /// Git blob SHA-1.
    pub sha: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LootFilterStyle {
    pub id: String,
    pub name: String,
    pub files: Vec<LootFilterFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LootFilterRelease {
    pub version: String,
    pub name: String,
    /// Что нового (Markdown).
    pub notes: String,
    pub published_at: String,
    pub repository: String,
    pub styles: Vec<LootFilterStyle>,
}

// ---------- state ----------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Installed {
    version: String,
    style: String,
    /// Имя файла в папке игры → sha256 того, что мы записали.
    files: BTreeMap<String, String>,
    at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GameState {
    style: String,
    auto_update: bool,
    installed: Option<Installed>,
    #[serde(default)]
    checked_at: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

impl Default for GameState {
    fn default() -> Self {
        Self { style: "default".into(), auto_update: true, installed: None, checked_at: None, error: None }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct State {
    #[serde(default)]
    poe1: GameState,
    #[serde(default)]
    poe2: GameState,
}

impl State {
    fn game(&mut self, game: Game) -> &mut GameState {
        match game {
            Game::Poe1 => &mut self.poe1,
            Game::Poe2 => &mut self.poe2,
        }
    }
}

pub struct LootFilterService {
    path: PathBuf,
    state: Mutex<State>,
    latest: Mutex<BTreeMap<String, LootFilterRelease>>,
    /// Одна установка за раз (и фоновая, и по кнопке).
    busy: Mutex<()>,
}

impl LootFilterService {
    fn save(&self, state: &State) {
        if let Ok(bytes) = serde_json::to_vec_pretty(state) {
            let _ = write_atomic(&self.path, &bytes);
        }
    }

    fn update(&self, game: Game, change: impl FnOnce(&mut GameState)) -> GameState {
        let mut state = self.state.lock().unwrap();
        change(state.game(game));
        self.save(&state);
        state.game(game).clone()
    }

    fn get(&self, game: Game) -> GameState {
        self.state.lock().unwrap().game(game).clone()
    }
}

fn key(game: Game) -> &'static str {
    match game {
        Game::Poe1 => "poe1",
        Game::Poe2 => "poe2",
    }
}

pub fn start(app: &AppHandle, paths: &AppPaths) {
    let path = paths.file(STATE_FILE);
    let state: State = fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    app.manage(LootFilterService { path, state: Mutex::new(state), latest: Mutex::new(BTreeMap::new()), busy: Mutex::new(()) });
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            for game in Game::ALL {
                auto_update(&app, game);
            }
            std::thread::sleep(CHECK_EVERY);
        }
    });
}

/// Автообновление: только где фильтр уже ставили и автообновление не выключено.
fn auto_update(app: &AppHandle, game: Game) {
    let service = app.state::<LootFilterService>();
    let state = service.get(game);
    let Some(installed) = state.installed.as_ref().filter(|_| state.auto_update) else { return };
    let Ok(latest) = fetch_latest(app, game) else { return };
    if latest.version == installed.version && state.style == installed.style {
        return;
    }
    match install(app, game, &[]) {
        Ok(result) => {
            let _ = app.emit(EVENT, LootFilterUpdated { game, version: result.version.clone(), skipped: result.skipped.iter().map(|s| s.name.clone()).collect() });
        }
        Err(e) => {
            service.update(game, |s| s.error = Some(e));
        }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LootFilterUpdated {
    pub game: Game,
    pub version: String,
    pub skipped: Vec<String>,
}

fn fetch_latest(app: &AppHandle, game: Game) -> Result<LootFilterRelease, String> {
    let service = app.state::<LootFilterService>();
    let api = app.state::<Arc<Api>>().inner().clone();
    let path = match game {
        Game::Poe1 => "/v1/loot-filter",
        Game::Poe2 => "/v1/poe2/loot-filter",
    };
    let result = match api.send::<LootFilterRelease>(Call::get(path)) {
        Ok(Reply::Fresh { value, .. }) => Ok(value),
        Ok(Reply::NotModified { .. }) => Err("сервер ответил 304 без запроса".to_string()),
        Err(e) if e.errors.first().map(|f| f.code) == Some(-1_300_000) => Err("Сервер ещё не знает версий фильтра — загляните позже.".to_string()),
        Err(e) => Err(format!("нет связи с сервером: {}", e.message)),
    };
    let now = chrono::Utc::now().to_rfc3339();
    match &result {
        Ok(release) => {
            service.latest.lock().unwrap().insert(key(game).into(), release.clone());
            service.update(game, |s| {
                s.checked_at = Some(now);
                s.error = None;
            });
        }
        Err(e) => {
            service.update(game, |s| s.error = Some(e.clone()));
        }
    }
    result
}

// ---------- files ----------

fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

fn git_blob_sha(bytes: &[u8]) -> String {
    let mut hasher = Sha1::new();
    hasher.update(format!("blob {}\0", bytes.len()).as_bytes());
    hasher.update(bytes);
    hex(&hasher.finalize())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// `# VERSION:` и `# AUTHOR:` из шапки фильтра.
fn header(path: &Path) -> (Option<String>, bool) {
    let Ok(text) = fs::read(path) else { return (None, false) };
    let head = String::from_utf8_lossy(&text[..text.len().min(4096)]).into_owned();
    let field = |name: &str| head.lines().find_map(|l| l.strip_prefix(&format!("# {name}:")).map(|v| v.trim().to_string()));
    (field("VERSION"), field("AUTHOR").is_some_and(|a| a.eq_ignore_ascii_case("NeverSink")))
}

/// `NeverSink's filter - 3-STRICT.filter` → `3-STRICT`.
fn strictness(name: &str) -> Option<String> {
    let at = name.find(" - ")? + 3;
    let rest = &name[at..];
    let end = rest.find([' ', '.']).unwrap_or(rest.len());
    let level = &rest[..end];
    (level.len() > 2 && level.as_bytes()[0].is_ascii_digit() && level.as_bytes()[1] == b'-').then(|| level.to_string())
}

/// Выбранный в игре фильтр: `item_filter=` конфига игры. Онлайн-фильтр с сайта — id без `.filter`.
fn active_filter(folder: &Path, game: Game) -> Option<String> {
    let config = folder.join(match game {
        Game::Poe1 => "production_Config.ini",
        Game::Poe2 => "poe2_production_Config.ini",
    });
    let text = fs::read(config).ok()?;
    let text = String::from_utf8_lossy(&text);
    text.lines().find_map(|l| l.trim().strip_prefix("item_filter=").map(str::trim).filter(|v| !v.is_empty()).map(str::to_string))
}

// ---------- plan ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum PlanAction {
    /// Файла нет — запишем.
    Write,
    /// Наш и не менялся — заменим.
    Replace,
    /// Уже та же версия байт в байт.
    Same,
    /// Есть файл не наш или изменённый — только с согласия.
    Confirm,
    /// Файл прежнего стиля, наш и не изменённый, — удалим.
    Remove,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlanEntry {
    pub name: String,
    pub action: PlanAction,
    /// Для `confirm`: версия из шапки лежащего файла и NeverSink ли это.
    pub current_version: Option<String>,
    pub neversink: bool,
    /// Мы его ставили, но его изменили.
    pub modified: bool,
}

struct Plan {
    release: LootFilterRelease,
    style: LootFilterStyle,
    folder: PathBuf,
    entries: Vec<PlanEntry>,
}

fn plan(app: &AppHandle, game: Game) -> Result<Plan, String> {
    let service = app.state::<LootFilterService>();
    let release = fetch_latest(app, game)?;
    let state = service.get(game);
    let style = release
        .styles
        .iter()
        .find(|s| s.id == state.style)
        .or_else(|| release.styles.iter().find(|s| s.id == "default"))
        .cloned()
        .ok_or("В версии нет стиля по умолчанию.")?;
    let folder = game_folder(game).ok_or("Не нашли папку «Документы».")?;
    let ours = state.installed.as_ref().map(|i| i.files.clone()).unwrap_or_default();
    let mut entries = Vec::new();
    for file in &style.files {
        let path = folder.join(&file.name);
        let entry = match fs::read(&path) {
            Err(_) => PlanEntry { name: file.name.clone(), action: PlanAction::Write, current_version: None, neversink: false, modified: false },
            Ok(bytes) if git_blob_sha(&bytes) == file.sha => PlanEntry { name: file.name.clone(), action: PlanAction::Same, current_version: None, neversink: true, modified: false },
            Ok(bytes) if ours.get(&file.name) == Some(&sha256_hex(&bytes)) => {
                PlanEntry { name: file.name.clone(), action: PlanAction::Replace, current_version: None, neversink: true, modified: false }
            }
            Ok(_) => {
                let (version, neversink) = header(&path);
                PlanEntry { name: file.name.clone(), action: PlanAction::Confirm, current_version: version, neversink, modified: ours.contains_key(&file.name) }
            }
        };
        entries.push(entry);
    }
    for (name, sha) in &ours {
        if style.files.iter().any(|f| &f.name == name) {
            continue;
        }
        let path = folder.join(name);
        if fs::read(&path).is_ok_and(|bytes| &sha256_hex(&bytes) == sha) {
            entries.push(PlanEntry { name: name.clone(), action: PlanAction::Remove, current_version: None, neversink: true, modified: false });
        }
    }
    Ok(Plan { release, style, folder, entries })
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SkippedFile {
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct InstallResult {
    pub version: String,
    pub style: String,
    pub written: Vec<String>,
    pub removed: Vec<String>,
    pub skipped: Vec<SkippedFile>,
    pub folder: String,
}

/// Поставить версию: `confirmed` — имена файлов `confirm`, которые пользователь разрешил заменить.
fn install(app: &AppHandle, game: Game, confirmed: &[String]) -> Result<InstallResult, String> {
    let service = app.state::<LootFilterService>();
    let _busy = service.busy.lock().unwrap();
    let plan = plan(app, game)?;
    fs::create_dir_all(&plan.folder).map_err(|e| format!("Папка игры не создана: {e}"))?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .user_agent(format!("poe-manager-desktop/{} (loot filter)", env!("CARGO_PKG_VERSION")))
        .timeout_global(Some(DOWNLOAD_TIMEOUT))
        .build()
        .into();

    let mut ours: BTreeMap<String, String> = BTreeMap::new();
    let mut result = InstallResult {
        version: plan.release.version.clone(),
        style: plan.style.id.clone(),
        written: Vec::new(),
        removed: Vec::new(),
        skipped: Vec::new(),
        folder: plan.folder.display().to_string(),
    };
    for entry in &plan.entries {
        let path = plan.folder.join(&entry.name);
        match entry.action {
            PlanAction::Remove => {
                if fs::remove_file(&path).is_ok() {
                    result.removed.push(entry.name.clone());
                }
                continue;
            }
            PlanAction::Same => {
                if let Ok(bytes) = fs::read(&path) {
                    ours.insert(entry.name.clone(), sha256_hex(&bytes));
                }
                continue;
            }
            PlanAction::Confirm if !confirmed.contains(&entry.name) => {
                // Своё изменённое мы больше не считаем своим: следующие обновления его тоже обойдут.
                let reason = if entry.modified { "изменён вручную" } else { "файл с таким именем уже был — не наш" };
                result.skipped.push(SkippedFile { name: entry.name.clone(), reason: reason.into() });
                continue;
            }
            _ => {}
        }
        let Some(file) = plan.style.files.iter().find(|f| f.name == entry.name) else { continue };
        let bytes = download(&agent, file)?;
        write_atomic(&path, &bytes).map_err(|e| format!("{} не записан: {e}", file.name))?;
        ours.insert(file.name.clone(), sha256_hex(&bytes));
        result.written.push(file.name.clone());
    }
    // Пропущенные и изменённые файлы прежнего стиля в `ours` не попадают: больше не наши.
    service.update(game, |s| {
        s.installed = Some(Installed { version: plan.release.version.clone(), style: plan.style.id.clone(), files: ours, at: chrono::Utc::now().to_rfc3339() });
        s.error = None;
    });
    Ok(result)
}

fn download(agent: &ureq::Agent, file: &LootFilterFile) -> Result<Vec<u8>, String> {
    let mut response = agent.get(&file.url).call().map_err(|e| format!("GitHub недоступен: {e}"))?;
    if response.status() != 200 {
        return Err(format!("{}: GitHub ответил {}", file.name, response.status()));
    }
    let bytes = response.body_mut().with_config().limit(FILE_MAX_BYTES).read_to_vec().map_err(|e| format!("{} не скачан: {e}", file.name))?;
    if git_blob_sha(&bytes) != file.sha {
        return Err(format!("{}: файл не совпал с версией на GitHub — установка прервана", file.name));
    }
    Ok(bytes)
}

// ---------- status ----------

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LootFilterFileState {
    pub name: String,
    /// `1-REGULAR`.
    pub strictness: Option<String>,
    pub present: bool,
    /// Записан нами и не менялся.
    pub ours: bool,
    /// Записан нами, но изменён.
    pub modified: bool,
    /// Выбран в игре.
    pub active: bool,
    /// `# VERSION:` из шапки лежащего файла.
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LootFilterStatus {
    pub folder: Option<String>,
    pub style: String,
    pub auto_update: bool,
    pub installed_version: Option<String>,
    pub installed_style: Option<String>,
    pub installed_at: Option<String>,
    pub latest: Option<LootFilterRelease>,
    pub update_available: bool,
    /// Файлы выбранного стиля (фильтры) в папке.
    pub files: Vec<LootFilterFileState>,
    /// Выбранный в игре фильтр (имя файла или id онлайн-фильтра).
    pub active_filter: Option<String>,
    pub active_online: bool,
    /// Фильтры папки не NeverSink по имени — их мы не трогаем.
    pub other_filters: Vec<String>,
    pub checked_at: Option<String>,
    pub error: Option<String>,
}

fn status(app: &AppHandle, game: Game) -> LootFilterStatus {
    let service = app.state::<LootFilterService>();
    let state = service.get(game);
    let latest = service.latest.lock().unwrap().get(key(game)).cloned();
    let folder = game_folder(game);
    let active = folder.as_deref().and_then(|f| active_filter(f, game));
    let ours = state.installed.as_ref().map(|i| i.files.clone()).unwrap_or_default();
    let names: Vec<String> = latest
        .as_ref()
        .and_then(|r| r.styles.iter().find(|s| s.id == state.style).or_else(|| r.styles.iter().find(|s| s.id == "default")))
        .map(|s| s.files.iter().filter(|f| f.kind == "filter").map(|f| f.name.clone()).collect())
        .unwrap_or_else(|| ours.keys().filter(|n| n.ends_with(".filter")).cloned().collect());
    let files = names
        .into_iter()
        .map(|name| {
            let bytes = folder.as_ref().and_then(|f| fs::read(f.join(&name)).ok());
            let sha = bytes.as_deref().map(sha256_hex);
            let recorded = ours.get(&name);
            let version = folder.as_ref().filter(|_| bytes.is_some()).and_then(|f| header(&f.join(&name)).0);
            LootFilterFileState {
                version,
                strictness: strictness(&name),
                present: bytes.is_some(),
                ours: recorded.is_some() && recorded == sha.as_ref(),
                modified: recorded.is_some() && sha.is_some() && recorded != sha.as_ref(),
                active: active.as_deref() == Some(name.as_str()),
                name,
            }
        })
        .collect();
    let other_filters = folder
        .as_ref()
        .and_then(|f| fs::read_dir(f).ok())
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.to_lowercase().ends_with(".filter") && !n.starts_with("NeverSink's filter"))
        .collect();
    let update_available = match (&state.installed, &latest) {
        (Some(installed), Some(latest)) => installed.version != latest.version || installed.style != state.style,
        _ => false,
    };
    LootFilterStatus {
        folder: folder.map(|f| f.display().to_string()),
        style: state.style.clone(),
        auto_update: state.auto_update,
        installed_version: state.installed.as_ref().map(|i| i.version.clone()),
        installed_style: state.installed.as_ref().map(|i| i.style.clone()),
        installed_at: state.installed.as_ref().map(|i| i.at.clone()),
        update_available,
        latest,
        files,
        active_online: active.as_deref().is_some_and(|a| !a.to_lowercase().ends_with(".filter")),
        active_filter: active,
        other_filters,
        checked_at: state.checked_at,
        error: state.error,
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

// ---------- commands ----------

/// Состояние без сети: последняя версия — из прошлой проверки.
#[tauri::command]
pub fn loot_filter_status(app: AppHandle, game: Game) -> LootFilterStatus {
    status(&app, game)
}

/// Спросить сервер о последней версии.
#[tauri::command]
pub async fn loot_filter_check(app: AppHandle, game: Game) -> Result<LootFilterStatus, String> {
    blocking(move || {
        let _ = fetch_latest(&app, game);
        Ok(status(&app, game))
    })
    .await
}

#[tauri::command]
pub fn loot_filter_configure(app: AppHandle, game: Game, style: Option<String>, auto_update: Option<bool>) -> LootFilterStatus {
    app.state::<LootFilterService>().update(game, |s| {
        if let Some(style) = style {
            s.style = style;
        }
        if let Some(auto) = auto_update {
            s.auto_update = auto;
        }
    });
    status(&app, game)
}

/// Что сделает установка: какие файлы запишутся, заменятся, требуют согласия, удалятся.
#[tauri::command]
pub async fn loot_filter_plan(app: AppHandle, game: Game) -> Result<Vec<PlanEntry>, String> {
    blocking(move || plan(&app, game).map(|p| p.entries)).await
}

#[tauri::command]
pub async fn loot_filter_install(app: AppHandle, game: Game, confirmed: Vec<String>) -> Result<InstallResult, String> {
    blocking(move || install(&app, game, &confirmed)).await
}

/// FilterBlade игры в браузере: настройка своего фильтра.
#[tauri::command]
pub fn loot_filter_open_filterblade(app: AppHandle, game: Game) -> Result<(), String> {
    let url = match game {
        Game::Poe1 => "https://www.filterblade.xyz/?game=Poe1",
        Game::Poe2 => "https://www.filterblade.xyz/?game=Poe2",
    };
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn loot_filter_open_folder(app: AppHandle, game: Game) -> Result<(), String> {
    let folder = game_folder(game).ok_or("Не нашли папку «Документы».")?;
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    app.opener().open_path(folder.display().to_string(), None::<&str>).map_err(|e| e.to_string())
}
