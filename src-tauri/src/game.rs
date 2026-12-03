//! Слежение за окном Path of Exile (1 или 2): фоновый поток раз в 700 мс проверяет окно игры
//! и сообщает интерфейсу событием `game-status`, только когда что-то изменилось. Запущены обе
//! игры — работаем с той, что на переднем плане (`game_window::pick`).

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use game_window::{GameKind, GameStatus};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use ts_rs::TS;

/// Игра, к которой относятся данные: лиги, цены, справочник. В интерфейсе — переключатель в шапке.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Deserialize, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Game {
    /// Без указания — PoE1: так было до поддержки PoE2.
    #[default]
    Poe1,
    Poe2,
}

impl Game {
    pub const ALL: [Game; 2] = [Game::Poe1, Game::Poe2];
}

impl From<GameKind> for Game {
    fn from(kind: GameKind) -> Self {
        match kind {
            GameKind::Poe1 => Game::Poe1,
            GameKind::Poe2 => Game::Poe2,
        }
    }
}

/// Имя события, которое слушает интерфейс.
pub const EVENT: &str = "game-status";

const POLL_INTERVAL: Duration = Duration::from_millis(700);

/// Последнее известное состояние — для команды `game_status` при запуске интерфейса.
pub struct GameWatcher(Mutex<GameStatus>);

pub fn start(app: &AppHandle) {
    app.manage(GameWatcher(Mutex::new(game_window::detect())));
    let app = app.clone();
    thread::Builder::new()
        .name("game-window-watcher".into())
        .spawn(move || loop {
            thread::sleep(POLL_INTERVAL);
            let watcher = app.state::<GameWatcher>();
            let previous = watcher.0.lock().unwrap().window.as_ref().map(|w| w.kind);
            // Ни одно окно игры не на переднем плане — остаёмся с той игрой, что была.
            let status = game_window::detect_after(previous);
            let mut last = watcher.0.lock().unwrap();
            if *last != status {
                *last = status.clone();
                drop(last);
                crate::discord::on_game_status(&app, &status);
                crate::hotkeys::on_game_status(&app, &status);
                let _ = app.emit(EVENT, status);
            }
        })
        .expect("spawn game window watcher");
}

/// Последнее известное состояние для других частей ядра.
pub fn current(app: &AppHandle) -> GameStatus {
    app.state::<GameWatcher>().0.lock().unwrap().clone()
}

/// Текущее состояние окна игры: `invoke("game_status")`.
#[tauri::command]
pub fn game_status(watcher: State<GameWatcher>) -> GameStatus {
    watcher.0.lock().unwrap().clone()
}
