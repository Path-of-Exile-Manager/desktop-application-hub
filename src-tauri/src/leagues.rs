//! Лиги обеих игр: `GET /v1/leagues` (PoE1) и `GET /v1/poe2/leagues` (PoE2), кэш на диске
//! (`leagues.json`, `poe2/leagues.json`), обновление раз в час.
//!
//! Какая лига текущая, сервер не говорит — её выбирает интерфейс (`ui/src/app/leagues.tsx`):
//! по умолчанию по эвристике, дальше — выбор пользователя. Ядро только держит свежие списки.
//!
//! По потоку на игру (`leagues-sync`, `poe2-leagues-sync`): при запуске — список из кэша, затем
//! запрос; раз в час, после ошибки — раз в минуту, сразу — по `leagues_refresh` и когда сервер
//! снова на связи. Событие `leagues-status` (в нём `game`).

use std::fs;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use ts_rs::TS;

use crate::api::{Api, Call, Reply};
use crate::game::Game;
use crate::paths::write_atomic;

pub const EVENT: &str = "leagues-status";
const REFRESH: Duration = Duration::from_secs(60 * 60);
const RETRY: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum LeagueKind {
    /// Standard, Hardcore: не заканчиваются.
    Permanent,
    /// Сезонная лига испытаний.
    Challenge,
    /// Короткое событие.
    Event,
    #[serde(other)]
    Unknown,
}

/// Лига, как её отдаёт `GET /v1/leagues` (и `/v1/poe2/leagues` — в том же виде).
#[derive(Debug, Clone, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct League {
    /// Id GGG: `Allflame`, `Hardcore Allflame`. Его же ждут `/v1/prices/:league` и сайт торговли.
    pub id: String,
    pub name: String,
    pub kind: LeagueKind,
    pub hardcore: bool,
    /// ISO-время; `null` — неизвестно (у лиг PoE2 — всегда).
    pub start_at: Option<String>,
    /// ISO-время; `null` — конец не объявлен. У PoE2 — когда лига пропала из списка.
    pub end_at: Option<String>,
    /// Хотя бы один источник цен включён в админке.
    pub prices_tracked: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum LeaguesSource {
    /// С диска; сервер мог и не ответить.
    Cache,
    /// Получен в этом запуске.
    Network,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LeaguesStatus {
    pub game: Game,
    pub leagues: Vec<League>,
    pub source: Option<LeaguesSource>,
    pub syncing: bool,
    /// Конец последнего запроса, мс с 1970-01-01.
    pub checked_at: Option<u64>,
    /// Ошибка последнего запроса (список при этом может быть из кэша).
    pub error: Option<String>,
}

/// Список лиг одной игры и как его обновлять.
struct GameLeagues {
    status: Mutex<LeaguesStatus>,
    wake: Mutex<Sender<()>>,
}

pub struct LeaguesService {
    poe1: GameLeagues,
    poe2: GameLeagues,
}

impl LeaguesService {
    fn of(&self, game: Game) -> &GameLeagues {
        match game {
            Game::Poe1 => &self.poe1,
            Game::Poe2 => &self.poe2,
        }
    }

    pub fn status(&self, game: Game) -> LeaguesStatus {
        self.of(game).status.lock().unwrap().clone()
    }

    /// Обновить списки обеих игр сейчас.
    pub fn wake(&self) {
        for game in Game::ALL {
            self.wake_game(game);
        }
    }

    fn wake_game(&self, game: Game) {
        let _ = self.of(game).wake.lock().unwrap().send(());
    }
}

/// Путь API, файл кэша (от корня данных приложения) и имя потока.
fn source(game: Game) -> (&'static str, &'static str, &'static str) {
    match game {
        Game::Poe1 => ("/v1/leagues", "leagues.json", "leagues-sync"),
        Game::Poe2 => ("/v1/poe2/leagues", "poe2/leagues.json", "poe2-leagues-sync"),
    }
}

pub fn start(app: &AppHandle, app_root: &std::path::Path) {
    let mut receivers = Vec::new();
    let mut channel = |game: Game| {
        let (tx, rx) = mpsc::channel();
        receivers.push((game, rx));
        let status = LeaguesStatus { game, leagues: Vec::new(), source: None, syncing: false, checked_at: None, error: None };
        GameLeagues { status: Mutex::new(status), wake: Mutex::new(tx) }
    };
    let service = LeaguesService { poe1: channel(Game::Poe1), poe2: channel(Game::Poe2) };
    app.manage(service);

    for (game, rx) in receivers {
        let (_, file, thread_name) = source(game);
        let file = app_root.join(file);
        let app = app.clone();
        thread::Builder::new().name(thread_name.into()).spawn(move || run(app, game, file, rx)).expect("spawn leagues sync");
    }
}

fn run(app: AppHandle, game: Game, file: PathBuf, wake: Receiver<()>) {
    let service = app.state::<LeaguesService>();
    let leagues = service.of(game);
    let (path, _, _) = source(game);
    if let Some(cached) = fs::read(&file).ok().and_then(|bytes| serde_json::from_slice::<Vec<League>>(&bytes).ok()) {
        let mut status = leagues.status.lock().unwrap();
        status.leagues = cached;
        status.source = Some(LeaguesSource::Cache);
    }
    publish(&app, &service, game);

    loop {
        leagues.status.lock().unwrap().syncing = true;
        publish(&app, &service, game);

        let api = app.state::<Arc<Api>>().inner().clone();
        let result = match api.send::<Vec<League>>(Call::get(path)) {
            Ok(Reply::Fresh { value, .. }) => Ok(value),
            // Без If-None-Match сервер 304 не отвечает; на всякий случай — список прежний.
            Ok(Reply::NotModified { .. }) => Ok(service.status(game).leagues),
            Err(e) => Err(e.message),
        };
        let failed = result.is_err();
        {
            let mut status = leagues.status.lock().unwrap();
            status.syncing = false;
            status.checked_at = Some(now_ms());
            match result {
                Ok(list) => {
                    if let Some(dir) = file.parent() {
                        let _ = fs::create_dir_all(dir);
                    }
                    if let Ok(bytes) = serde_json::to_vec_pretty(&list) {
                        let _ = write_atomic(&file, &bytes);
                    }
                    status.leagues = list;
                    status.source = Some(LeaguesSource::Network);
                    status.error = None;
                }
                Err(e) => status.error = Some(e),
            }
        }
        publish(&app, &service, game);

        match wake.recv_timeout(if failed { RETRY } else { REFRESH }) {
            Ok(()) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

fn publish(app: &AppHandle, service: &LeaguesService, game: Game) {
    let _ = app.emit(EVENT, service.status(game));
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// `invoke("leagues_status", { game })`.
#[tauri::command]
pub fn leagues_status(service: State<LeaguesService>, game: Game) -> LeaguesStatus {
    service.status(game)
}

/// Обновить список лиг игры сейчас.
#[tauri::command]
pub fn leagues_refresh(service: State<LeaguesService>, game: Game) {
    service.wake_game(game);
}
