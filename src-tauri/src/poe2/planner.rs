//! Планировщик билдов PoE 2 (shared/docs/poe2-planner.md). Игра подсвечивает дерево пассивных умений
//! по файлам `.build` из `Документы\My Games\Path of Exile 2\BuildPlanner`; сайты выгружают билд
//! набором этапов, и список в игре разрастается. Приложение держит этапы у себя (синхронизируемая
//! коллекция `poe2PlannerBuilds`), а в папку кладёт только выбранное:
//!
//! - режим «один файл» — `poe-manager.build`, текущий этап активного билда;
//! - режим «этапы» — все этапы активного билда, `pm-01 lvl 1-14.build`…
//!
//! Файлы, которые положило приложение, помнятся по sha256 (`poe2-planner.json`): изменённые
//! пользователем не удаляются. Чужие файлы папки забирает только импорт — копия остаётся в папке
//! данных приложения (`poe2-planner-backup\<время>\`).
//!
//! Поток раз в секунду читает `Client.txt` PoE 2: уровень персонажа билда → «пора на этап X»
//! (событие `planner-suggestion`), и раз в несколько секунд сверяет папку с записями — так
//! правка этапа в интерфейсе или с другого устройства доходит до игры сама.

use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use game_log::{parse_line, path as log_path, LogEvent, Start, Tail};
use game_window::{GameKind, GameState};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;
use ts_rs::TS;

use crate::game::Game;
use crate::paths::{game_folder, write_atomic, AppPaths};

pub const COLLECTION: &str = "poe2PlannerBuilds";
pub const STATUS_EVENT: &str = "planner-status";
pub const SUGGESTION_EVENT: &str = "planner-suggestion";

const STATE_FILE: &str = "poe2-planner.json";
const BACKUP_DIR: &str = "poe2-planner-backup";
const SINGLE_FILE: &str = "poe-manager.build";
const STAGE_PREFIX: &str = "pm-";
const TICK: Duration = Duration::from_secs(1);
const RECONCILE_EVERY: Duration = Duration::from_secs(3);
const LOG_RECHECK: Duration = Duration::from_secs(30);
/// Хвост лога, из которого при запуске берутся последние уровни персонажей.
const RECENT_LOG_BYTES: u64 = 4 * 1024 * 1024;
const MAX_CHARACTERS: usize = 8;

// ---------- records (форма коллекции `poe2PlannerBuilds`) ----------

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlannerStage {
    pub id: String,
    pub name: String,
    pub min_level: Option<u32>,
    /// Файл `.build` как его читает игра.
    pub file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlannerBuild {
    pub id: String,
    pub name: String,
    pub pob_build_id: Option<String>,
    pub author: Option<String>,
    pub link: Option<String>,
    pub ascendancy: Option<String>,
    pub character: Option<String>,
    pub stages: Vec<PlannerStage>,
    pub active_stage_id: Option<String>,
    pub sort_key: String,
    pub created_at: String,
}

impl PlannerBuild {
    fn active_index(&self) -> usize {
        self.active_stage_id.as_ref().and_then(|id| self.stages.iter().position(|s| &s.id == id)).unwrap_or(0)
    }
}

fn builds(app: &AppHandle) -> Vec<PlannerBuild> {
    crate::sync::list_records(app, COLLECTION)
        .into_iter().filter_map(|r| serde_json::from_value(r).ok()).collect()
}

fn build(app: &AppHandle, id: &str) -> Option<PlannerBuild> {
    crate::sync::get_record(app, COLLECTION, id).and_then(|r| serde_json::from_value(r).ok())
}

fn save(app: &AppHandle, build: &PlannerBuild) -> Result<(), String> {
    crate::sync::put_record(app, COLLECTION, serde_json::to_value(build).map_err(|e| e.to_string())?).map(|_| ())
}

// ---------- local state ----------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum FolderMode {
    /// В папке один файл — текущий этап.
    #[default]
    Single,
    /// В папке все этапы активного билда.
    Stages,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SeenCharacter {
    pub name: String,
    pub class: String,
    pub level: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlannerSuggestion {
    pub build_id: String,
    pub build_name: String,
    pub stage_id: String,
    pub stage_name: String,
    pub character: String,
    pub level: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalState {
    #[serde(default)]
    mode: FolderMode,
    #[serde(default)]
    active_build_id: Option<String>,
    /// Файлы папки игры, записанные приложением: имя → sha256.
    #[serde(default)]
    owned: BTreeMap<String, String>,
    /// Последние уровни персонажей из лога, свежие сверху.
    #[serde(default)]
    characters: Vec<SeenCharacter>,
    /// Подсказка, которую закрыли: `build:stage`.
    #[serde(default)]
    dismissed: Option<String>,
}

pub struct PlannerService {
    path: PathBuf,
    backup: PathBuf,
    state: Mutex<LocalState>,
    suggestion: Mutex<Option<PlannerSuggestion>>,
    log: Mutex<Option<String>>,
    /// Сверка папки — по одной за раз.
    folder: Mutex<()>,
}

impl PlannerService {
    fn with<T>(&self, change: impl FnOnce(&mut LocalState) -> T) -> T {
        let mut state = self.state.lock().unwrap();
        let out = change(&mut state);
        if let Ok(bytes) = serde_json::to_vec_pretty(&*state) {
            let _ = write_atomic(&self.path, &bytes);
        }
        out
    }

    fn get(&self) -> LocalState {
        self.state.lock().unwrap().clone()
    }
}

pub fn start(app: &AppHandle, paths: &AppPaths) {
    let path = paths.file(STATE_FILE);
    let state: LocalState = fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    app.manage(PlannerService {
        path,
        backup: paths.file(BACKUP_DIR),
        state: Mutex::new(state),
        suggestion: Mutex::new(None),
        log: Mutex::new(None),
        folder: Mutex::new(()),
    });
    let app = app.clone();
    std::thread::spawn(move || Watcher::default().run(&app));
}

// ---------- folder ----------

/// `Документы\My Games\Path of Exile 2\BuildPlanner`.
fn planner_folder() -> Option<PathBuf> {
    game_folder(Game::Poe2).map(|f| f.join("BuildPlanner"))
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// Файл этапа с другим `name` — так он подписан в списке игры.
fn with_name(file: &str, name: &str) -> String {
    match serde_json::from_str::<Value>(file) {
        Ok(Value::Object(mut obj)) => {
            obj.insert("name".into(), Value::String(name.chars().take(80).collect()));
            serde_json::to_string(&Value::Object(obj)).unwrap_or_else(|_| file.to_string())
        }
        _ => file.to_string(),
    }
}

/// Имя файла из названия этапа: без символов, запрещённых Windows.
fn safe_file_name(name: &str) -> String {
    let clean: String = name.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { ' ' } else { c }).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let clean: String = clean.chars().take(60).collect();
    clean.trim_end_matches('.').trim().to_string()
}

/// Что должно лежать в папке: имя файла → содержимое.
fn desired(state: &LocalState, active: Option<&PlannerBuild>) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let Some(build) = active else { return out };
    match state.mode {
        FolderMode::Single => {
            if let Some(stage) = build.stages.get(build.active_index()) {
                out.insert(SINGLE_FILE.to_string(), with_name(&stage.file, &format!("{} · {}", stage.name, build.name)));
            }
        }
        FolderMode::Stages => {
            for (i, stage) in build.stages.iter().enumerate() {
                let file = format!("{STAGE_PREFIX}{:02} {}.build", i + 1, safe_file_name(&stage.name));
                out.insert(file, with_name(&stage.file, &format!("{:02} {}", i + 1, stage.name)));
            }
        }
    }
    out
}

/// Папка игры — как в записях: недостающее записать, лишнее своё (не изменённое) убрать.
fn reconcile(app: &AppHandle) -> Result<(), String> {
    let service = app.state::<PlannerService>();
    let _guard = service.folder.lock().unwrap();
    let state = service.get();
    let all = builds(app);
    let active = state.active_build_id.as_ref().and_then(|id| all.iter().find(|b| &b.id == id));
    let want = desired(&state, active);
    let folder = planner_folder().ok_or("Не нашли папку «Документы».")?;
    if want.is_empty() && state.owned.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(&folder).map_err(|e| format!("Папка планировщика не создана: {e}"))?;
    let mut owned = state.owned.clone();
    let mut changed = false;
    for (name, sha) in state.owned.iter() {
        if want.contains_key(name) {
            continue;
        }
        let path = folder.join(name);
        match fs::read(&path) {
            Ok(bytes) if &sha256_hex(&bytes) == sha => {
                let _ = fs::remove_file(&path);
            }
            // Изменён пользователем или уже удалён — больше не наш.
            _ => {}
        }
        owned.remove(name);
        changed = true;
    }
    for (name, content) in &want {
        let sha = sha256_hex(content.as_bytes());
        let path = folder.join(name);
        let on_disk = fs::read(&path).ok().map(|b| sha256_hex(&b));
        if on_disk.as_ref() != Some(&sha) {
            write_atomic(&path, content.as_bytes()).map_err(|e| format!("{name} не записан: {e}"))?;
        }
        if owned.get(name) != Some(&sha) {
            owned.insert(name.clone(), sha);
            changed = true;
        }
    }
    if changed {
        service.with(|s| s.owned = owned);
    }
    Ok(())
}

// ---------- import ----------

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ScanStage {
    pub file_name: String,
    pub name: String,
    pub min_level: Option<u32>,
    pub passives: u32,
}

/// Файлы папки, сложенные по билду: общий `link`, иначе автор и восхождение.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ScanGroup {
    pub name: String,
    pub author: Option<String>,
    pub link: Option<String>,
    pub ascendancy: Option<String>,
    /// По порядку прохождения: меньше узлов — раньше.
    pub stages: Vec<ScanStage>,
}

#[derive(Debug, Clone, Deserialize)]
struct BuildFile {
    #[serde(default)]
    name: String,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    link: Option<String>,
    #[serde(default)]
    ascendancy: Option<String>,
    #[serde(default)]
    passives: Vec<Value>,
}

/// `lvl 15-23 - 0.5 Ice Shot…` → (`lvl 15-23`, `0.5 Ice Shot…`).
fn split_name(name: &str) -> (String, Option<String>) {
    match name.split_once(" - ") {
        Some((stage, rest)) if !stage.trim().is_empty() => (stage.trim().to_string(), Some(rest.trim().to_string())),
        _ => (name.trim().to_string(), None),
    }
}

/// Уровень начала этапа из названия: `lvl 15-23` → 15, `23+ Unarmed` → 23; акты — не уровни.
fn min_level(stage: &str) -> Option<u32> {
    let lower = stage.to_lowercase();
    if lower.contains("act") || lower.contains("акт") {
        return None;
    }
    let bytes = lower.as_bytes();
    let start = bytes.iter().position(u8::is_ascii_digit)?;
    let end = bytes[start..].iter().position(|b| !b.is_ascii_digit()).map_or(bytes.len(), |n| start + n);
    let level: u32 = lower[start..end].parse().ok()?;
    let after = lower[end..].trim_start();
    ((after.starts_with('-') || after.starts_with('+') || after.starts_with('–')) && (1..=100).contains(&level)).then_some(level)
}

/// `…/builds/ice-shot-deadeye-leveling-guide` → `Ice Shot Deadeye Leveling Guide`.
fn name_from_link(link: &str) -> Option<String> {
    let slug = link.trim_end_matches('/').rsplit('/').next()?;
    let words: Vec<String> = slug
        .split(['-', '_'])
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut c = w.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
        })
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

fn scan(state: &LocalState) -> Result<Vec<ScanGroup>, String> {
    let folder = planner_folder().ok_or("Не нашли папку «Документы».")?;
    let Ok(entries) = fs::read_dir(&folder) else { return Ok(Vec::new()) };
    let mut groups: BTreeMap<String, ScanGroup> = BTreeMap::new();
    let mut suffixes: BTreeMap<String, String> = BTreeMap::new();
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if !file_name.to_lowercase().ends_with(".build") || state.owned.contains_key(&file_name) {
            continue;
        }
        let Ok(text) = fs::read_to_string(entry.path()) else { continue };
        let Ok(file) = serde_json::from_str::<BuildFile>(text.trim_start_matches('\u{feff}')) else { continue };
        let link = file.link.filter(|l| l.starts_with("https://"));
        let key = link.clone().unwrap_or_else(|| format!("{}|{}", file.author.clone().unwrap_or_default(), file.ascendancy.clone().unwrap_or_default()));
        let (stage, suffix) = split_name(if file.name.is_empty() { &file_name } else { &file.name });
        if let Some(suffix) = suffix
            && suffixes.get(&key).is_none_or(|s| s.len() < suffix.len())
        {
            suffixes.insert(key.clone(), suffix);
        }
        let group = groups.entry(key).or_insert_with(|| ScanGroup {
            name: String::new(),
            author: file.author.clone().filter(|a| !a.is_empty()),
            link: link.clone(),
            ascendancy: file.ascendancy.clone().filter(|a| !a.is_empty()),
            stages: Vec::new(),
        });
        group.stages.push(ScanStage { file_name, min_level: min_level(&stage), name: stage, passives: file.passives.len() as u32 });
    }
    let mut out: Vec<ScanGroup> = groups
        .into_iter()
        .map(|(key, mut g)| {
            g.stages.sort_by(|a, b| a.passives.cmp(&b.passives).then_with(|| a.name.cmp(&b.name)));
            let base = g.link.as_deref().and_then(name_from_link).or_else(|| suffixes.get(&key).cloned()).unwrap_or_else(|| "Билд планировщика".into());
            g.name = match &g.author {
                Some(author) if !base.contains(author.as_str()) => format!("{base} · {author}"),
                _ => base,
            };
            g
        })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ImportGroup {
    pub name: String,
    /// Файлы папки в порядке этапов.
    pub files: Vec<String>,
    pub pob_build_id: Option<String>,
}

fn stage_id() -> String {
    uuid::Uuid::now_v7().simple().to_string()
}

/// Забрать файлы папки в библиотеку: записи — в коллекцию, файлы — в копию, из папки — прочь.
fn import(app: &AppHandle, groups: Vec<ImportGroup>, sort_key: impl Fn(usize) -> String) -> Result<Vec<String>, String> {
    let service = app.state::<PlannerService>();
    let folder = planner_folder().ok_or("Не нашли папку «Документы».")?;
    let backup = service.backup.join(chrono::Local::now().format("%Y%m%d-%H%M%S").to_string());
    let mut ids = Vec::new();
    let mut moved = Vec::new();
    for (index, group) in groups.into_iter().enumerate() {
        let mut stages = Vec::new();
        let mut meta: Option<BuildFile> = None;
        for file_name in &group.files {
            if file_name.contains(['/', '\\']) || file_name.contains("..") {
                return Err("Неверное имя файла.".into());
            }
            let text = fs::read_to_string(folder.join(file_name)).map_err(|e| format!("{file_name} не прочитан: {e}"))?;
            let text = text.trim_start_matches('\u{feff}').to_string();
            let file: BuildFile = serde_json::from_str(&text).map_err(|_| format!("{file_name}: это не файл планировщика"))?;
            let (stage, _) = split_name(if file.name.is_empty() { file_name } else { &file.name });
            stages.push(PlannerStage { id: stage_id(), min_level: min_level(&stage), name: stage, file: text });
            meta.get_or_insert(file);
            moved.push(file_name.clone());
        }
        if stages.is_empty() {
            continue;
        }
        let meta = meta.expect("stage");
        let record = PlannerBuild {
            id: stage_id(),
            name: group.name.trim().chars().take(150).collect(),
            pob_build_id: group.pob_build_id,
            author: meta.author.filter(|a| !a.is_empty()).map(|a| a.chars().take(100).collect()),
            link: meta.link.filter(|l| l.starts_with("https://") && l.len() <= 500),
            ascendancy: meta.ascendancy.filter(|a| !a.is_empty()).map(|a| a.chars().take(40).collect()),
            character: None,
            active_stage_id: stages.first().map(|s| s.id.clone()),
            stages,
            sort_key: sort_key(index),
            created_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        };
        save(app, &record)?;
        ids.push(record.id);
    }
    // Копия — до удаления: файлы не теряются, даже если что-то пойдёт не так.
    if !moved.is_empty() {
        fs::create_dir_all(&backup).map_err(|e| format!("Копия не создана: {e}"))?;
        for name in &moved {
            let from = folder.join(name);
            if fs::copy(&from, backup.join(name)).is_ok() {
                let _ = fs::remove_file(&from);
            }
        }
    }
    if service.get().active_build_id.is_none()
        && let Some(first) = ids.first()
    {
        let first = first.clone();
        service.with(|s| s.active_build_id = Some(first));
    }
    reconcile(app)?;
    publish(app);
    Ok(ids)
}

// ---------- switching ----------

fn set_stage(app: &AppHandle, build_id: &str, stage_id: &str) -> Result<(), String> {
    let mut record = build(app, build_id).ok_or("Билд планировщика не найден.")?;
    if !record.stages.iter().any(|s| s.id == stage_id) {
        return Err("Этап не найден.".into());
    }
    let service = app.state::<PlannerService>();
    if record.active_stage_id.as_deref() != Some(stage_id) {
        record.active_stage_id = Some(stage_id.to_string());
        save(app, &record)?;
    }
    service.with(|s| s.active_build_id = Some(build_id.to_string()));
    let mut suggestion = service.suggestion.lock().unwrap();
    if suggestion.as_ref().is_some_and(|s| s.build_id == build_id) {
        *suggestion = None;
    }
    drop(suggestion);
    reconcile(app)?;
    publish(app);
    Ok(())
}

/// Следующий этап активного билда (кнопка оверлея, горячая клавиша).
pub fn next_stage(app: &AppHandle) -> Result<Option<String>, String> {
    let service = app.state::<PlannerService>();
    if let Some(s) = service.suggestion.lock().unwrap().clone() {
        set_stage(app, &s.build_id, &s.stage_id)?;
        return Ok(Some(s.stage_name));
    }
    let Some(id) = service.get().active_build_id else { return Ok(None) };
    let Some(record) = build(app, &id) else { return Ok(None) };
    let Some(next) = record.stages.get(record.active_index() + 1) else { return Ok(None) };
    let name = next.name.clone();
    set_stage(app, &id, &next.id.clone())?;
    Ok(Some(name))
}

// ---------- level suggestions ----------

/// Пора ли на следующий этап: последний этап с уровнем не выше текущего и дальше активного.
fn suggestion_for(record: &PlannerBuild, character: &str, level: u32) -> Option<PlannerSuggestion> {
    let active = record.active_index();
    let (index, stage) = record.stages.iter().enumerate().filter(|(_, s)| s.min_level.is_some_and(|m| m <= level)).next_back()?;
    (index > active).then(|| PlannerSuggestion {
        build_id: record.id.clone(),
        build_name: record.name.clone(),
        stage_id: stage.id.clone(),
        stage_name: stage.name.clone(),
        character: character.to_string(),
        level,
    })
}

fn on_level(app: &AppHandle, character: &str, class: &str, level: u32, live: bool) {
    let service = app.state::<PlannerService>();
    service.with(|s| {
        s.characters.retain(|c| c.name != character);
        s.characters.insert(0, SeenCharacter { name: character.to_string(), class: class.to_string(), level });
        s.characters.truncate(MAX_CHARACTERS);
    });
    if !live {
        return;
    }
    refresh_suggestion(app, true);
}

/// Подсказка для активного билда по последнему известному уровню его персонажа.
fn refresh_suggestion(app: &AppHandle, announce: bool) {
    let service = app.state::<PlannerService>();
    let state = service.get();
    let found = state.active_build_id.as_ref().and_then(|id| build(app, id)).and_then(|record| {
        let character = record.character.clone()?;
        let seen = state.characters.iter().find(|c| c.name == character)?;
        suggestion_for(&record, &character, seen.level)
    });
    let found = found.filter(|s| state.dismissed.as_deref() != Some(&format!("{}:{}", s.build_id, s.stage_id)));
    let mut current = service.suggestion.lock().unwrap();
    let new = found.as_ref().map(|s| (&s.build_id, &s.stage_id)) != current.as_ref().map(|s| (&s.build_id, &s.stage_id));
    *current = found.clone();
    drop(current);
    if new {
        if announce && let Some(s) = found {
            let _ = app.emit(SUGGESTION_EVENT, s);
        }
        publish(app);
    }
}

/// Последние уровни персонажей из хвоста лога: при запуске подсказка уже знает уровень.
fn recent_levels(path: &Path) -> Vec<(String, String, u32)> {
    let Ok(mut file) = fs::File::open(path) else { return Vec::new() };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(len.saturating_sub(RECENT_LOG_BYTES)));
    let mut bytes = Vec::new();
    let _ = file.read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes)
        .lines()
        .filter_map(parse_line)
        .filter_map(|e| match e.event {
            LogEvent::LevelUp { character, class, level } => Some((character, class, level)),
            _ => None,
        })
        .collect()
}

#[derive(Default)]
struct Watcher {
    tail: Option<Tail>,
    path: Option<PathBuf>,
    checked: Option<Instant>,
    reconciled: Option<Instant>,
}

impl Watcher {
    fn run(mut self, app: &AppHandle) {
        // Записи синхронизации готовы не сразу после запуска.
        std::thread::sleep(Duration::from_secs(3));
        loop {
            self.step(app);
            std::thread::sleep(TICK);
        }
    }

    fn step(&mut self, app: &AppHandle) {
        if self.reconciled.is_none_or(|at| at.elapsed() >= RECONCILE_EVERY) {
            self.reconciled = Some(Instant::now());
            let _ = reconcile(app);
            refresh_suggestion(app, false);
        }
        if self.path.is_none() || self.checked.is_none_or(|at| at.elapsed() >= LOG_RECHECK) {
            self.checked = Some(Instant::now());
            let path = log_of_running_game(app).or_else(log_path::find_installed_poe2_log);
            if path != self.path {
                if let Some(path) = &path {
                    for (character, class, level) in recent_levels(path) {
                        on_level(app, &character, &class, level, false);
                    }
                    self.tail = Some(Tail::new(path, Start::End));
                    refresh_suggestion(app, false);
                } else {
                    self.tail = None;
                }
                *app.state::<PlannerService>().log.lock().unwrap() = path.as_ref().map(|p| p.display().to_string());
                self.path = path;
                publish(app);
            }
        }
        let Some(tail) = self.tail.as_mut() else { return };
        if let Ok(lines) = tail.poll() {
            for line in lines {
                if let Some(entry) = parse_line(&line)
                    && let LogEvent::LevelUp { character, class, level } = entry.event
                {
                    on_level(app, &character, &class, level, true);
                    publish(app);
                }
            }
        }
    }
}

/// Лог рядом с запущенной PoE 2.
fn log_of_running_game(app: &AppHandle) -> Option<PathBuf> {
    let game = crate::game::current(app);
    let window = game.window.filter(|w| game.state == GameState::Running && w.kind == GameKind::Poe2)?;
    let exe = game_window::exe_path(window.pid)?;
    log_path::find_log_for_exe(&exe).or_else(|| log_path::log_path_for_exe(&exe))
}

// ---------- status ----------

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlannerStatus {
    pub folder: Option<String>,
    pub mode: FolderMode,
    pub active_build_id: Option<String>,
    /// Файлы папки, которые положило приложение.
    pub files: Vec<String>,
    /// Чужие `.build` в папке — их можно импортировать.
    pub foreign_files: u32,
    pub characters: Vec<SeenCharacter>,
    pub suggestion: Option<PlannerSuggestion>,
    pub log: Option<String>,
}

fn status(app: &AppHandle) -> PlannerStatus {
    let service = app.state::<PlannerService>();
    let state = service.get();
    let folder = planner_folder();
    let foreign = folder
        .as_ref()
        .and_then(|f| fs::read_dir(f).ok())
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.to_lowercase().ends_with(".build") && !state.owned.contains_key(n))
        .count() as u32;
    PlannerStatus {
        folder: folder.map(|f| f.display().to_string()),
        mode: state.mode,
        active_build_id: state.active_build_id.clone(),
        files: state.owned.keys().cloned().collect(),
        foreign_files: foreign,
        characters: state.characters.clone(),
        suggestion: service.suggestion.lock().unwrap().clone(),
        log: service.log.lock().unwrap().clone(),
    }
}

fn publish(app: &AppHandle) {
    let _ = app.emit(STATUS_EVENT, status(app));
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

// ---------- commands ----------

#[tauri::command]
pub fn planner_status(app: AppHandle) -> PlannerStatus {
    status(&app)
}

/// Режим папки и активный билд; `clear_active` — ни одного: папка пустеет.
#[tauri::command]
pub async fn planner_configure(app: AppHandle, mode: Option<FolderMode>, active_build_id: Option<String>, clear_active: Option<bool>) -> Result<PlannerStatus, String> {
    blocking(move || {
        let service = app.state::<PlannerService>();
        service.with(|s| {
            if let Some(mode) = mode {
                s.mode = mode;
            }
            if let Some(active) = active_build_id {
                s.active_build_id = Some(active);
            } else if clear_active == Some(true) {
                s.active_build_id = None;
            }
        });
        reconcile(&app)?;
        refresh_suggestion(&app, false);
        publish(&app);
        Ok(status(&app))
    })
    .await
}

#[tauri::command]
pub async fn planner_scan(app: AppHandle) -> Result<Vec<ScanGroup>, String> {
    blocking(move || scan(&app.state::<PlannerService>().get())).await
}

#[tauri::command]
pub async fn planner_import(app: AppHandle, groups: Vec<ImportGroup>, sort_keys: Vec<String>) -> Result<Vec<String>, String> {
    blocking(move || import(&app, groups, |i| sort_keys.get(i).cloned().unwrap_or_else(|| format!("z{i:04}")))).await
}

#[tauri::command]
pub async fn planner_set_stage(app: AppHandle, build_id: String, stage_id: String) -> Result<(), String> {
    blocking(move || set_stage(&app, &build_id, &stage_id)).await
}

/// «Переключить» в оверлее: следующий этап (или подсказанный). Ответ — название этапа.
#[tauri::command]
pub async fn planner_next_stage(app: AppHandle) -> Result<Option<String>, String> {
    blocking(move || next_stage(&app)).await
}

/// «Не сейчас»: подсказка про этот этап больше не показывается.
#[tauri::command]
pub fn planner_dismiss(app: AppHandle) {
    let service = app.state::<PlannerService>();
    if let Some(s) = service.suggestion.lock().unwrap().take() {
        service.with(|state| state.dismissed = Some(format!("{}:{}", s.build_id, s.stage_id)));
    }
    publish(&app);
}

/// Записи изменились в интерфейсе (этапы, персонаж): сверить папку и подсказку сейчас.
#[tauri::command]
pub async fn planner_refresh(app: AppHandle) -> Result<PlannerStatus, String> {
    blocking(move || {
        reconcile(&app)?;
        refresh_suggestion(&app, false);
        publish(&app);
        Ok(status(&app))
    })
    .await
}

#[tauri::command]
pub fn planner_open_folder(app: AppHandle) -> Result<(), String> {
    let folder = planner_folder().ok_or("Не нашли папку «Документы».")?;
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    app.opener().open_path(folder.display().to_string(), None::<&str>).map_err(|e| e.to_string())
}

