//! Хайдауты (shared/docs/hideouts.md): свои и общие файлы хайдаутов на сервере. Загрузка — файл,
//! выгруженный игрой (`Documents\My Games\Path of Exile[ 2]\*.hideout`); скачанный кладётся туда
//! же, откуда его берёт импорт хайдаута в игре. Все маршруты — со входом.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use crate::account::{send_signed_in_raw, SignedInError};
use crate::api::Call;
use crate::game::Game;

/// Наибольший файл, который примет сервер.
const FILE_MAX_BYTES: u64 = 5 * 1024 * 1024;
/// Загрузка 5 МБ по медленной сети — дольше обычного запроса.
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HideoutAuthor {
    pub id: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Hideout {
    pub id: String,
    pub name: String,
    /// Тип хайдаута из файла (`Atlas Hideout`), как его пишет игра.
    pub hideout_name: String,
    pub language: Option<String>,
    pub doodad_count: u32,
    pub file_size: u32,
    pub shared: bool,
    /// Скрыт админом из каталога.
    pub hidden: bool,
    pub downloads: u32,
    pub author: Option<HideoutAuthor>,
    pub mine: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HideoutDecoration {
    pub name: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HideoutDetails {
    #[serde(flatten)]
    #[ts(flatten)]
    pub hideout: Hideout,
    /// Больше копий — выше.
    pub decorations: Vec<HideoutDecoration>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HideoutKind {
    pub hideout_name: String,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HideoutCatalog {
    pub hideouts: Vec<Hideout>,
    pub total: u32,
    pub kinds: Vec<HideoutKind>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct HideoutCatalogQuery {
    pub search: Option<String>,
    /// Тип хайдаута (`Atlas Hideout`).
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub kind: Option<String>,
    /// `new` или `popular`.
    pub sort: Option<String>,
    pub offset: Option<u32>,
    pub limit: Option<u32>,
}

/// Файл хайдаута в папке игры.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LocalHideoutFile {
    pub file_name: String,
    pub size: u32,
    /// RFC 3339.
    pub modified_at: Option<String>,
}

/// Папка игры с файлами хайдаутов и что в ней лежит.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LocalHideouts {
    pub folder: Option<String>,
    /// Новые сверху.
    pub files: Vec<LocalHideoutFile>,
}

#[derive(Debug, Deserialize)]
struct FileReply {
    name: String,
    file: String,
}

#[derive(Debug, Deserialize)]
struct ListReply {
    hideouts: Vec<Hideout>,
}

fn prefix(game: Game) -> &'static str {
    match game {
        Game::Poe1 => "/v1/hideouts",
        Game::Poe2 => "/v1/poe2/hideouts",
    }
}

/// `Documents\My Games\Path of Exile[ 2]` — туда игра выгружает хайдауты и там их ищет импорт.
fn game_folder(game: Game) -> Option<PathBuf> {
    let documents = documents_dir()?;
    Some(documents.join("My Games").join(match game {
        Game::Poe1 => "Path of Exile",
        Game::Poe2 => "Path of Exile 2",
    }))
}

/// Папка «Документы» (у многих перенесена в OneDrive), по известной папке Windows.
#[cfg(windows)]
fn documents_dir() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_Documents, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    // SAFETY: the returned buffer is read once and freed with CoTaskMemFree, as the API requires.
    unsafe {
        let path = SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None).ok()?;
        let text = path.to_string().ok();
        CoTaskMemFree(Some(path.0 as *const core::ffi::c_void));
        text.map(PathBuf::from)
    }
}

#[cfg(not(windows))]
fn documents_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|home| PathBuf::from(home).join("Documents"))
}

/// Имя файла из названия: без символов, запрещённых Windows; занято — с номером.
fn free_file_name(folder: &Path, name: &str) -> PathBuf {
    let clean: String = name.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let stem = clean.trim().trim_end_matches('.').trim();
    let stem = if stem.is_empty() { "hideout" } else { stem };
    let mut path = folder.join(format!("{stem}.hideout"));
    let mut n = 2;
    while path.exists() {
        path = folder.join(format!("{stem} ({n}).hideout"));
        n += 1;
    }
    path
}

fn describe(error: SignedInError) -> String {
    if let SignedInError::Api(e) = &error {
        let text = match e.errors.first().map(|f| f.code) {
            Some(-1_200_000) => Some("Хайдаут не найден — его удалили, скрыли или сделали личным.".to_string()),
            Some(-1_200_001) => Some("Это не файл хайдаута — выберите файл, который выгрузила игра (меню хайдаута → «Экспорт»).".to_string()),
            Some(-1_200_002) => Some("Файл больше 5 МБ — сервер его не примет.".to_string()),
            Some(-1_200_003) => Some("Хайдаутов уже 100 — удалите ненужные.".to_string()),
            Some(-1_200_004) => Some("Название — от 1 до 60 символов.".to_string()),
            _ => None,
        };
        if let Some(text) = text {
            return text;
        }
    }
    error.message()
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Файлы хайдаутов в папке игры, новые сверху.
#[tauri::command]
pub fn hideouts_local_files(game: Game) -> LocalHideouts {
    let Some(folder) = game_folder(game) else { return LocalHideouts { folder: None, files: Vec::new() } };
    let mut files: Vec<(std::time::SystemTime, LocalHideoutFile)> = fs::read_dir(&folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.to_lowercase().ends_with(".hideout") {
                return None;
            }
            let meta = entry.metadata().ok().filter(|m| m.is_file())?;
            let modified = meta.modified().ok();
            let at = modified.map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339());
            Some((modified.unwrap_or(std::time::UNIX_EPOCH), LocalHideoutFile { file_name: name, size: meta.len().min(u32::MAX as u64) as u32, modified_at: at }))
        })
        .collect();
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    LocalHideouts { folder: Some(folder.display().to_string()), files: files.into_iter().map(|(_, f)| f).collect() }
}

/// Выбрать файл хайдаута окном Windows; `null` — отменили. Открывается в папке игры.
#[tauri::command]
pub async fn hideouts_pick_file(app: AppHandle, game: Game) -> Result<Option<String>, String> {
    let owner = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize);
    let folder = game_folder(game);
    tauri::async_runtime::spawn_blocking(move || pick_file(owner, folder.as_deref())).await.map_err(|e| e.to_string())
}

/// Загрузить файл хайдаута: из папки игры (`fileName`) или любой (`path` из окна выбора).
#[tauri::command]
pub async fn hideouts_upload(app: AppHandle, game: Game, name: String, shared: bool, file_name: Option<String>, path: Option<String>) -> Result<Hideout, String> {
    blocking(move || {
        let path = match (file_name, path) {
            (Some(file_name), _) => {
                // Только имя внутри папки игры: без путей и «..».
                if file_name.contains(['/', '\\']) || file_name.contains("..") {
                    return Err("Неверное имя файла.".into());
                }
                game_folder(game).ok_or("Не нашли папку «Документы».")?.join(file_name)
            }
            (None, Some(path)) => PathBuf::from(path),
            (None, None) => return Err("Не выбран файл.".into()),
        };
        let size = fs::metadata(&path).map_err(|e| format!("Файл не открылся: {e}"))?.len();
        if size > FILE_MAX_BYTES {
            return Err("Файл больше 5 МБ — сервер его не примет.".into());
        }
        let bytes = fs::read(&path).map_err(|e| format!("Файл не прочитан: {e}"))?;
        let text = String::from_utf8(bytes).map_err(|_| "Это не файл хайдаута: не текст UTF-8.".to_string())?;
        let body = json!({ "name": name, "shared": shared, "file": text });
        send_signed_in_raw::<Hideout>(&app, || Call::post(prefix(game), body.clone()).timeout(UPLOAD_TIMEOUT)).map_err(describe)
    })
    .await
}

#[tauri::command]
pub async fn hideouts_mine(app: AppHandle, game: Game) -> Result<Vec<Hideout>, String> {
    blocking(move || send_signed_in_raw::<ListReply>(&app, || Call::get(format!("{}/mine", prefix(game)))).map(|r| r.hideouts).map_err(describe)).await
}

#[tauri::command]
pub async fn hideouts_catalog(app: AppHandle, game: Game, query: HideoutCatalogQuery) -> Result<HideoutCatalog, String> {
    blocking(move || {
        send_signed_in_raw::<HideoutCatalog>(&app, || {
            let mut call = Call::get(prefix(game));
            if let Some(search) = query.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                call = call.query("search", search);
            }
            if let Some(kind) = query.kind.as_deref().filter(|s| !s.is_empty()) {
                call = call.query("type", kind);
            }
            if let Some(sort) = query.sort.as_deref() {
                call = call.query("sort", sort);
            }
            call.query("offset", query.offset.unwrap_or(0).to_string()).query("limit", query.limit.unwrap_or(50).to_string())
        })
        .map_err(describe)
    })
    .await
}

#[tauri::command]
pub async fn hideouts_get(app: AppHandle, game: Game, id: String) -> Result<HideoutDetails, String> {
    blocking(move || send_signed_in_raw::<HideoutDetails>(&app, || Call::get(format!("{}/{}", prefix(game), id))).map_err(describe)).await
}

#[tauri::command]
pub async fn hideouts_update(app: AppHandle, game: Game, id: String, name: Option<String>, shared: Option<bool>) -> Result<Hideout, String> {
    blocking(move || {
        let mut body = serde_json::Map::new();
        if let Some(name) = name {
            body.insert("name".into(), Value::String(name));
        }
        if let Some(shared) = shared {
            body.insert("shared".into(), Value::Bool(shared));
        }
        let body = Value::Object(body);
        send_signed_in_raw::<Hideout>(&app, || Call::patch(format!("{}/{}", prefix(game), id), body.clone())).map_err(describe)
    })
    .await
}

#[tauri::command]
pub async fn hideouts_delete(app: AppHandle, game: Game, id: String) -> Result<(), String> {
    blocking(move || send_signed_in_raw::<Option<Value>>(&app, || Call::delete(format!("{}/{}", prefix(game), id))).map(|_| ()).map_err(describe)).await
}

/// Скачать хайдаут в папку игры; ответ — путь сохранённого файла.
#[tauri::command]
pub async fn hideouts_download(app: AppHandle, game: Game, id: String) -> Result<String, String> {
    blocking(move || {
        let reply = send_signed_in_raw::<FileReply>(&app, || Call::get(format!("{}/{}/file", prefix(game), id)).timeout(UPLOAD_TIMEOUT)).map_err(describe)?;
        let folder = game_folder(game).ok_or("Не нашли папку «Документы».")?;
        fs::create_dir_all(&folder).map_err(|e| format!("Папка игры не создана: {e}"))?;
        let path = free_file_name(&folder, &reply.name);
        fs::write(&path, reply.file.as_bytes()).map_err(|e| format!("Файл не записан: {e}"))?;
        Ok(path.display().to_string())
    })
    .await
}

/// Показать файл (или папку игры) в Проводнике.
#[tauri::command]
pub fn hideouts_reveal(app: AppHandle, game: Game, path: Option<String>) -> Result<(), String> {
    let target = match path {
        Some(path) => PathBuf::from(path),
        None => {
            let folder = game_folder(game).ok_or("Не нашли папку «Документы».")?;
            fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
            return app.opener().open_path(folder.display().to_string(), None::<&str>).map_err(|e| e.to_string());
        }
    };
    app.opener().reveal_item_in_dir(&target).map_err(|e| e.to_string())
}

/// Окно Windows «Открыть» для `.hideout`. `None` — отменили.
#[cfg(windows)]
fn pick_file(owner: Option<isize>, folder: Option<&Path>) -> Option<String> {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Controls::Dialogs::{GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_HIDEREADONLY, OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST, OPENFILENAMEW};

    let wide = |s: &str| s.encode_utf16().collect::<Vec<u16>>();
    let filter = wide("Хайдаут (*.hideout)\0*.hideout\0Все файлы\0*.*\0\0");
    let mut title = wide("Файл хайдаута");
    title.push(0);
    let mut initial_dir: Vec<u16> = folder.map(|p| wide(&p.display().to_string())).unwrap_or_default();
    initial_dir.push(0);
    let mut file = vec![0u16; 2048];
    let mut ofn = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: HWND(owner.unwrap_or(0) as *mut core::ffi::c_void),
        lpstrFilter: PCWSTR(filter.as_ptr()),
        lpstrFile: PWSTR(file.as_mut_ptr()),
        nMaxFile: file.len() as u32,
        lpstrInitialDir: if initial_dir.len() > 1 { PCWSTR(initial_dir.as_ptr()) } else { PCWSTR::null() },
        lpstrTitle: PCWSTR(title.as_ptr()),
        Flags: OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_HIDEREADONLY | OFN_NOCHANGEDIR,
        ..Default::default()
    };
    // SAFETY: every pointer in `ofn` points into buffers that outlive the call.
    let ok = unsafe { GetOpenFileNameW(&mut ofn) }.as_bool();
    if !ok {
        return None;
    }
    let len = file.iter().position(|&c| c == 0).unwrap_or(file.len());
    Some(String::from_utf16_lossy(&file[..len]))
}

#[cfg(not(windows))]
fn pick_file(_owner: Option<isize>, _folder: Option<&Path>) -> Option<String> {
    None
}
