//! Админка в приложении (`shared/docs/admin-in-app.md`): запросы к api-admin, который админ поднимает сам
//! (обычно локально). Токен — тот же access-токен api-hub, с которым вошло приложение: api-admin проверяет
//! подпись открытым ключом api-hub и роль по базе, тип устройства не важен. Интерфейс токен не видит.
//!
//! - адрес api-admin задаёт интерфейс (настройки); принимаются только `http://127.0.0.1`, `http://localhost`
//!   (любой порт) и любой `https://` — токен не уходит открытым текстом по сети;
//! - путь — только `/v1/…`; на 401 — обмен токена и один повтор;
//! - ответ отдаётся как есть: статус, `result` (или всё тело у ответов без конверта, `/v1/health`), ошибки;
//! - последние 100 запросов (без токена) — журнал для раздела «Запросы».

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use ts_rs::TS;

const TIMEOUT: Duration = Duration::from_secs(20);
const LOG_LIMIT: usize = 100;
/// В журнал — не больше стольких символов тела ответа.
const LOG_BODY_LIMIT: usize = 20_000;
/// api-admin: «нужен вход» (токен не принят).
const SIGN_IN_REQUIRED: i64 = -800000;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AdminError {
    pub code: Option<i64>,
    pub message: String,
    pub field: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AdminReply {
    /// HTTP-статус; 0 — до сервера не достучались.
    pub status: u16,
    pub ok: bool,
    /// `result` конверта или всё тело, если конверта нет.
    pub result: serde_json::Value,
    pub errors: Vec<AdminError>,
    pub ms: u64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AdminLogEntry {
    /// мс с 1970-01-01.
    pub at: u64,
    pub method: String,
    pub path: String,
    pub request_body: Option<String>,
    pub status: u16,
    pub ms: u64,
    /// Тело ответа (обрезано до 20 000 символов).
    pub response: String,
}

#[derive(Default)]
pub struct AdminService {
    agent: Mutex<Option<ureq::Agent>>,
    log: Mutex<VecDeque<AdminLogEntry>>,
}

impl AdminService {
    fn agent(&self) -> ureq::Agent {
        self.agent
            .lock()
            .unwrap()
            .get_or_insert_with(|| {
                ureq::Agent::config_builder()
                    .http_status_as_error(false)
                    .user_agent(format!("poe-manager-desktop/{} (admin)", env!("CARGO_PKG_VERSION")))
                    .timeout_global(Some(TIMEOUT))
                    .build()
                    .into()
            })
            .clone()
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Адрес api-admin без «/» в конце; `Err` — адрес не годится.
fn check_base_url(raw: &str) -> Result<String, String> {
    let url = raw.trim().trim_end_matches('/').to_string();
    let lower = url.to_ascii_lowercase();
    let local = ["http://127.0.0.1", "http://localhost"].iter().any(|host| {
        lower.strip_prefix(host).is_some_and(|rest| rest.is_empty() || rest.starts_with(':') || rest.starts_with('/'))
    });
    let https = lower.starts_with("https://") && lower.len() > "https://".len();
    if !(local || https) || url.contains(char::is_whitespace) {
        return Err("адрес api-admin: только http://127.0.0.1, http://localhost или https://".into());
    }
    Ok(url)
}

fn check_path(path: &str) -> Result<(), String> {
    if !path.starts_with("/v1/") || path.contains("..") || path.contains(char::is_whitespace) {
        return Err("путь запроса — только /v1/…".into());
    }
    Ok(())
}

#[derive(Deserialize)]
struct RawError {
    code: Option<i64>,
    #[serde(default)]
    message: String,
    field: Option<String>,
}

fn parse_reply(status: u16, body: &[u8], ms: u64) -> AdminReply {
    let value: serde_json::Value = if body.is_empty() { serde_json::Value::Null } else { serde_json::from_slice(body).unwrap_or_else(|_| serde_json::Value::String(String::from_utf8_lossy(body).into_owned())) };
    let enveloped = value.as_object().is_some_and(|o| o.contains_key("result") || o.contains_key("errors"));
    let (result, errors) = if enveloped {
        let errors = value.get("errors").cloned().and_then(|e| serde_json::from_value::<Vec<RawError>>(e).ok()).unwrap_or_default();
        (value.get("result").cloned().unwrap_or(serde_json::Value::Null), errors)
    } else {
        (value, Vec::new())
    };
    let mut errors: Vec<AdminError> = errors.into_iter().map(|e| AdminError { code: e.code, message: e.message, field: e.field }).collect();
    let ok = (200..300).contains(&status);
    if !ok && errors.is_empty() {
        errors.push(AdminError { code: None, message: format!("сервер ответил HTTP {status}"), field: None });
    }
    AdminReply { status, ok, result, errors, ms }
}

fn exchange(agent: &ureq::Agent, method: &str, url: &str, query: &[(String, String)], body: Option<&serde_json::Value>, token: &str) -> Result<(u16, Vec<u8>), String> {
    let auth = format!("Bearer {token}");
    let response = match method {
        "GET" | "DELETE" => {
            let mut request = if method == "GET" { agent.get(url) } else { agent.delete(url) };
            request = request.header("Authorization", &auth);
            for (k, v) in query {
                request = request.query(k, v);
            }
            request.call()
        }
        "POST" | "PUT" | "PATCH" => {
            let mut request = match method {
                "POST" => agent.post(url),
                "PUT" => agent.put(url),
                _ => agent.patch(url),
            };
            request = request.header("Authorization", &auth);
            for (k, v) in query {
                request = request.query(k, v);
            }
            request.send_json(body.cloned().unwrap_or_else(|| serde_json::json!({})))
        }
        other => return Err(format!("метод {other} не поддерживается")),
    };
    let mut response = response.map_err(|e| match e {
        ureq::Error::Timeout(_) => "api-admin не ответил вовремя".to_string(),
        ureq::Error::ConnectionFailed | ureq::Error::Io(_) | ureq::Error::HostNotFound => "нет связи с api-admin — он запущен?".to_string(),
        other => other.to_string(),
    })?;
    let status = response.status().as_u16();
    let bytes = response.body_mut().with_config().limit(32 * 1024 * 1024).read_to_vec().map_err(|e| e.to_string())?;
    Ok((status, bytes))
}

fn is_sign_in_required(status: u16, body: &[u8]) -> bool {
    status == 401 && parse_reply(status, body, 0).errors.iter().any(|e| e.code == Some(SIGN_IN_REQUIRED))
}

/// Запрос к api-admin с токеном приложения. Ошибки сети и входа — тоже ответом (`status` 0 / 401),
/// чтобы интерфейс показывал их одинаково; `Err` — только неверный адрес или путь.
#[tauri::command]
pub async fn admin_request(
    app: AppHandle,
    base_url: String,
    method: String,
    path: String,
    query: Option<Vec<(String, String)>>,
    body: Option<serde_json::Value>,
) -> Result<AdminReply, String> {
    let base = check_base_url(&base_url)?;
    check_path(&path)?;
    let method = method.to_ascii_uppercase();
    let query = query.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let service = app.state::<AdminService>();
        let agent = service.agent();
        let url = format!("{base}{path}");
        let started = Instant::now();
        let reply = match crate::account::admin_access_token(&app) {
            Err(message) => AdminReply { status: 401, ok: false, result: serde_json::Value::Null, errors: vec![AdminError { code: None, message, field: None }], ms: 0 },
            Ok(token) => {
                let mut attempt = exchange(&agent, &method, &url, &query, body.as_ref(), &token);
                if let Ok((status, bytes)) = &attempt
                    && is_sign_in_required(*status, bytes)
                    && let Ok(fresh) = crate::account::admin_refresh_token(&app, &token)
                    && fresh != token
                {
                    attempt = exchange(&agent, &method, &url, &query, body.as_ref(), &fresh);
                }
                let ms = started.elapsed().as_millis() as u64;
                match attempt {
                    Ok((status, bytes)) => {
                        let reply = parse_reply(status, &bytes, ms);
                        let text = String::from_utf8_lossy(&bytes);
                        let response = if text.chars().count() > LOG_BODY_LIMIT { format!("{}…", text.chars().take(LOG_BODY_LIMIT).collect::<String>()) } else { text.into_owned() };
                        let mut log = service.log.lock().unwrap();
                        log.push_front(AdminLogEntry {
                            at: now_ms(),
                            method: method.clone(),
                            path: path.clone(),
                            request_body: body.as_ref().map(|b| b.to_string()),
                            status,
                            ms,
                            response,
                        });
                        log.truncate(LOG_LIMIT);
                        reply
                    }
                    Err(message) => {
                        let mut log = service.log.lock().unwrap();
                        log.push_front(AdminLogEntry { at: now_ms(), method: method.clone(), path: path.clone(), request_body: body.as_ref().map(|b| b.to_string()), status: 0, ms, response: message.clone() });
                        log.truncate(LOG_LIMIT);
                        AdminReply { status: 0, ok: false, result: serde_json::Value::Null, errors: vec![AdminError { code: None, message, field: None }], ms }
                    }
                }
            }
        };
        Ok(reply)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Журнал последних запросов к api-admin, новые сверху.
#[tauri::command]
pub fn admin_log(service: State<AdminService>) -> Vec<AdminLogEntry> {
    service.log.lock().unwrap().iter().cloned().collect()
}

#[tauri::command]
pub fn admin_log_clear(service: State<AdminService>) {
    service.log.lock().unwrap().clear();
}
